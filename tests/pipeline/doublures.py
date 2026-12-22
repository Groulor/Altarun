"""Doublures pour tester l'ingestion de bout en bout sans Strava ni réseau.

- ``FauxStrava`` : même interface que ``ClientStrava``, mêmes règles de tri que l'API Strava
  (``after`` : chronologique ; ``before`` : antichronologique), usage du quota annoncé,
  pannes injectables.
- ``SessionFlask`` : branche ``ClientApi`` sur l'app Flask de test de l'API Altarun.
"""

from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

import requests

from altarun_ingestion import strava


class Crash(BaseException):
    """Simule l'arrêt brutal du worker (processus tué) : rien n'est libéré ni rattrapé."""


def activites(n: int, fin: datetime, graine: int = 7) -> list[dict]:
    """``n`` activités sur environ trois ans jusqu'à ``fin``, triées. Les activités n° 199 et 200
    partagent la même seconde : elles tombent de part et d'autre de la première page de 200."""
    rnd = random.Random(graine)
    debut = fin - timedelta(days=3 * 365)
    pas = (fin - debut) / n
    sortie = []
    for i in range(n):
        t = debut + pas * i + timedelta(minutes=rnd.randint(0, 600))
        sortie.append({"id": 10_000 + i, "start_date": t.replace(microsecond=0).isoformat().replace("+00:00", "Z"),
                       "has_heartrate": rnd.random() < 0.7, "name": f"Séance {i}", "distance": 8000 + i})
    sortie.sort(key=lambda a: a["start_date"])
    sortie[200]["start_date"] = sortie[199]["start_date"]
    return sortie


def _epoch(a):
    return int(datetime.fromisoformat(a["start_date"].replace("Z", "+00:00")).timestamp())


class FauxStrava:
    def __init__(self, par_athlete: dict[int, list[dict]]):
        self.jetons = {}  # jeton → athlète, renseigné par le test
        self.par_athlete = par_athlete
        self.appels = 0
        self.dernier_usage = None
        self.panne = None  # (numéro d'appel, exception) : lève l'exception à cet appel

    def _compter(self):
        self.appels += 1
        self.dernier_usage = strava.Usage(self.appels % 300, self.appels)
        if self.panne and self.appels == self.panne[0]:
            raise self.panne[1]

    def _athlete(self, jeton):
        return self.jetons.get(jeton, next(iter(self.par_athlete)))

    def activites(self, jeton, *, apres=None, avant=None, par_page=200):
        self._compter()
        acts = self.par_athlete[self._athlete(jeton)]
        if avant is not None:
            choix = [a for a in acts if _epoch(a) < avant]
            return list(reversed(choix))[:par_page]
        return [a for a in acts if _epoch(a) > (apres or 0)][:par_page]

    def zones(self, jeton, activite_id):
        self._compter()
        return [{"type": "heartrate", "distribution_buckets": [{"min": 0, "max": 140, "time": 1800}]}]


class SessionFlask:
    """Session HTTP qui envoie les requêtes de ClientApi au client de test Flask de l'API."""

    def __init__(self, client_flask):
        self.client = client_flask
        self.headers = {}

    def request(self, methode, url, timeout=None, json=None, **kw):
        chemin = url.split("://", 1)[1].split("/", 1)[1]
        r = self.client.open("/" + chemin, method=methode, json=json, headers=self.headers)
        rep = requests.Response()
        rep.status_code = r.status_code
        rep._content = r.data
        rep.headers.update(dict(r.headers))
        return rep


def maintenant():
    return datetime.now(timezone.utc)
