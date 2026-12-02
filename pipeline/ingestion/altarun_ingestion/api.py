"""Client des routes internes de l'API Altarun (jeton INTERNAL_API_TOKEN, ADR 0007 et 0010)."""

from __future__ import annotations

import requests

TIMEOUT_S = 15


class ApiErreur(Exception):
    pass


class ReconnexionNecessaire(ApiErreur):
    """L'athlète a révoqué l'accès : arrêter son import."""


class ReservationPerdue(ApiErreur):
    """Notre réservation a expiré : abandonner la tâche sans rien écrire de plus."""


class ClientApi:
    def __init__(self, base_url: str, jeton: str, session: requests.Session | None = None):
        self.base_url = base_url.rstrip("/")
        self.session = session or requests.Session()
        self.session.headers["Authorization"] = f"Bearer {jeton}"

    def _appel(self, methode: str, chemin: str, **kw):
        try:
            r = self.session.request(methode, f"{self.base_url}{chemin}", timeout=TIMEOUT_S, **kw)
        except requests.RequestException as e:
            raise ApiErreur(f"API Altarun injoignable : {type(e).__name__}") from None
        return r

    def jeton(self, athlete_id: int) -> str:
        r = self._appel("POST", f"/internal/strava/athletes/{athlete_id}/token")
        if r.status_code == 200:
            return r.json()["access_token"]
        if r.status_code in (404, 409):
            raise ReconnexionNecessaire(r.json().get("error", ""))
        raise ApiErreur(f"Jeton indisponible ({r.status_code}) : {r.text[:200]}")

    def reserver(self, worker: str, duree_s: int, phases: list[str] | None = None) -> dict | None:
        r = self._appel("POST", "/internal/strava/sync/reserver",
                        json={"worker": worker, "duree_s": duree_s, "phases": phases})
        if r.status_code == 204:
            return None
        if r.status_code == 200:
            return r.json()
        raise ApiErreur(f"Réservation impossible ({r.status_code}) : {r.text[:200]}")

    def avancer(self, athlete_id: int, worker: str, **donnees) -> dict:
        r = self._appel("PUT", f"/internal/strava/sync/{athlete_id}", json={"worker": worker, **donnees})
        if r.status_code == 200:
            return r.json()
        if r.status_code in (404, 409):
            raise ReservationPerdue(r.json().get("error", ""))
        raise ApiErreur(f"Progression refusée ({r.status_code}) : {r.text[:200]}")
