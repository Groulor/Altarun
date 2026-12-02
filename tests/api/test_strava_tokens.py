"""Délivrance des jetons Strava aux workers : cache, rafraîchissement, révocation, concurrence."""

from __future__ import annotations

import threading
import time

import pytest
import requests

ATHLETE = 424242
MAINTENANT = 1_900_000_000


class FauxStrava:
    """Remplace l'appel HTTP à Strava et compte les rafraîchissements."""

    def __init__(self, status=200, delai=0.0, erreur=None):
        self.status, self.delai, self.erreur = status, delai, erreur
        self.appels = []
        self.verrou = threading.Lock()

    def __call__(self, url, data, timeout):
        with self.verrou:
            self.appels.append(data)
            n = len(self.appels)
        time.sleep(self.delai)
        if self.erreur:
            raise self.erreur
        reponse = requests.Response()
        reponse.status_code = self.status
        reponse._content = (
            b'{"access_token": "acces-%d", "refresh_token": "refresh-%d", "expires_at": %d}'
            % (n, n, MAINTENANT + 21600)
        )
        return reponse


def _athlete(app, expire_dans: int):
    from database.extensions import db
    from database.models import User

    with app.app_context():
        db.session.add(User(
            username="louis", email="l@t.fr", password_hash="h", is_strava_connected=True, strava_id=ATHLETE,
            strava_access_token="acces-0", strava_refresh_token="refresh-0",
            strava_expires_at=int(time.time()) + expire_dans,
        ))
        db.session.commit()


@pytest.fixture
def faux(monkeypatch):
    def installer(**kw):
        import services.strava_tokens as st

        f = FauxStrava(**kw)
        monkeypatch.setattr(st, "_post", f)
        return f

    return installer


def _demander(client, headers, athlete=ATHLETE):
    return client.post(f"/internal/strava/athletes/{athlete}/token", headers=headers)


def test_valid_token_is_returned_without_calling_strava(api_app, api_client, internal_headers, faux) -> None:
    _athlete(api_app, expire_dans=3600)
    f = faux()
    r = _demander(api_client, internal_headers)
    assert r.status_code == 200
    assert r.get_json()["access_token"] == "acces-0"
    assert r.headers["Cache-Control"] == "no-store"
    assert f.appels == []


def test_expiring_token_is_refreshed_and_stored(api_app, api_client, internal_headers, faux) -> None:
    _athlete(api_app, expire_dans=60)  # moins que la marge de 5 min
    f = faux()
    r = _demander(api_client, internal_headers)
    assert r.status_code == 200 and r.get_json()["access_token"] == "acces-1"
    assert f.appels[0]["grant_type"] == "refresh_token" and f.appels[0]["refresh_token"] == "refresh-0"
    # Le nouveau jeton (et le nouveau jeton de rafraîchissement) est conservé : pas de second appel
    assert _demander(api_client, internal_headers).get_json()["access_token"] == "acces-1"
    assert len(f.appels) == 1


def test_revoked_access_disconnects_the_athlete(api_app, api_client, internal_headers, auth_headers, faux) -> None:
    _athlete(api_app, expire_dans=0)
    faux(status=400)
    r = _demander(api_client, internal_headers)
    assert r.status_code == 409 and "reconnecter" in r.get_json()["error"]
    etat = api_client.get("/users/louis/strava", headers=auth_headers).get_json()
    assert etat["is_strava_connected"] is False
    assert _demander(api_client, internal_headers).status_code == 404


def test_strava_unreachable_keeps_tokens(api_app, api_client, internal_headers, faux) -> None:
    _athlete(api_app, expire_dans=0)
    faux(erreur=requests.ConnectionError("réseau coupé"))
    assert _demander(api_client, internal_headers).status_code == 502
    faux(status=503)
    assert _demander(api_client, internal_headers).status_code == 502
    # Rien n'est perdu : un nouvel essai, Strava revenu, réussit
    faux()
    assert _demander(api_client, internal_headers).get_json()["access_token"] == "acces-1"


def test_unknown_athlete_and_missing_config(api_app, api_client, internal_headers, faux, monkeypatch) -> None:
    assert _demander(api_client, internal_headers, athlete=1).status_code == 404
    _athlete(api_app, expire_dans=0)
    monkeypatch.delenv("STRAVA_CLIENT_SECRET")
    r = _demander(api_client, internal_headers)
    assert r.status_code == 503 and "STRAVA_CLIENT_SECRET" in r.get_json()["error"]


def test_concurrent_workers_trigger_a_single_refresh(api_app_pg, faux) -> None:
    """Deux workers demandent en même temps le jeton expiré du même athlète.

    Sans verrou, chacun rafraîchirait : le second appel invaliderait le jeton du premier.
    Avec ``SELECT … FOR UPDATE``, le second attend puis reçoit le jeton tout neuf.
    """
    from services.strava_tokens import jeton_valide

    _athlete(api_app_pg, expire_dans=0)
    f = faux(delai=0.5)
    resultats, depart = [], threading.Barrier(2)

    def worker():
        with api_app_pg.app_context():
            depart.wait()
            resultats.append(jeton_valide(ATHLETE)["access_token"])

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    assert len(f.appels) == 1
    assert resultats == ["acces-1", "acces-1"]
