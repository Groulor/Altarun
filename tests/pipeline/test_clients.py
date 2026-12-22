"""Clients Strava et API : en-têtes de quota, erreurs traduites, paramètres envoyés."""

from __future__ import annotations

import json

import pytest
import requests
from altarun_ingestion import api, strava


class FausseSession:
    """Session HTTP minimale : renvoie les réponses prévues et garde les requêtes faites."""

    def __init__(self, *reponses):
        self.reponses = list(reponses)
        self.requetes = []
        self.headers = {}

    def _rep(self, status, corps=None, entetes=None):
        r = requests.Response()
        r.status_code = status
        r._content = b"" if corps is None else json.dumps(corps).encode()
        r.headers.update(entetes or {})
        return r

    def request(self, methode, url, **kw):
        self.requetes.append((methode, url, kw))
        rep = self.reponses.pop(0)
        if isinstance(rep, Exception):
            raise rep
        return self._rep(*rep)

    def get(self, url, **kw):
        return self.request("GET", url, **kw)


def test_strava_page_params_and_quota_usage() -> None:
    s = FausseSession((200, [{"id": 1}], {"X-ReadRateLimit-Usage": "12,345"}))
    c = strava.ClientStrava(session=s)
    assert c.activites("jeton", apres=1_600_000_000) == [{"id": 1}]
    _, url, kw = s.requetes[0]
    assert url.endswith("/athlete/activities")
    assert kw["params"] == {"per_page": 200, "page": 1, "after": 1_600_000_000}
    assert kw["headers"]["Authorization"] == "Bearer jeton"
    assert c.dernier_usage == strava.Usage(12, 345)


@pytest.mark.parametrize("reponse, erreur", [
    ((429, {}), strava.QuotaStravaDepasse),
    ((401, {}), strava.AccesRefuse),
    ((403, {"errors": [{"resource": "Application", "field": "Status", "code": "Inactive"}]}), strava.ApplicationInactive),
    ((403, {"errors": [{"resource": "Athlete", "field": "access_token", "code": "invalid"}]}), strava.AccesRefuse),
    ((404, {}), strava.ActiviteIntrouvable),
    ((502, {}), strava.StravaErreur),
    (requests.ConnectionError("coupé"), strava.StravaErreur),
])
def test_strava_errors_are_translated(reponse, erreur) -> None:
    c = strava.ClientStrava(session=FausseSession(reponse))
    with pytest.raises(erreur):
        c.zones("jeton", 42)


def test_api_client_maps_statuses() -> None:
    s = FausseSession((200, {"access_token": "t"}), (409, {"error": "révoqué"}), (204,), (409, {"error": "expirée"}))
    c = api.ClientApi("http://api", "interne", session=s)
    assert c.jeton(7) == "t"
    with pytest.raises(api.ReconnexionNecessaire):
        c.jeton(7)
    assert c.reserver("w1", 300) is None
    with pytest.raises(api.ReservationPerdue):
        c.avancer(7, "w1", ajout_importees=1)
    assert s.headers["Authorization"] == "Bearer interne"
    assert s.requetes[3][2]["json"] == {"worker": "w1", "ajout_importees": 1}
