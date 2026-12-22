"""Client de l'API Strava v3, limité aux lectures utiles à l'ingestion.

Chaque réponse porte l'usage du quota (``X-ReadRateLimit-Usage`` : « 15 min,jour »).
Il est remonté à l'appelant pour recaler le compteur partagé (ADR 0002).
"""

from __future__ import annotations

from dataclasses import dataclass

import requests

BASE_URL = "https://www.strava.com/api/v3"
TIMEOUT_S = 20


class StravaErreur(Exception):
    """Réponse inattendue de Strava (5xx, réseau) : on réessaiera plus tard."""


class QuotaStravaDepasse(StravaErreur):
    """429 : le quota de l'application est épuisé jusqu'à la prochaine fenêtre."""


class AccesRefuse(StravaErreur):
    """401 / 403 : jeton refusé ou accès retiré par l'athlète."""


class ApplicationInactive(StravaErreur):
    """403 « Application / Status / Inactive » : Strava a suspendu Altarun tout entier.

    Aucun athlète n'y peut rien (abonnement ou niveau d'accès du propriétaire de l'application).
    """


class ActiviteIntrouvable(StravaErreur):
    """404 : activité supprimée ou devenue privée entre-temps."""


@dataclass(frozen=True)
class Usage:
    """Usage du quota de lecture annoncé par Strava, ou None si l'en-tête est absent."""

    quinze_min: int
    jour: int

    @classmethod
    def depuis_entetes(cls, entetes) -> Usage | None:
        brut = entetes.get("X-ReadRateLimit-Usage") or entetes.get("X-RateLimit-Usage")
        try:
            a, b = (int(x) for x in brut.split(","))
        except (AttributeError, ValueError):
            return None
        return cls(a, b)


def _raisons(r) -> list[tuple[str, str, str]]:
    """Erreurs détaillées d'une réponse Strava, en triplets (ressource, champ, code)."""
    try:
        return [(str(e.get("resource")), str(e.get("field")), str(e.get("code"))) for e in r.json()["errors"]]
    except (ValueError, KeyError, TypeError, AttributeError):
        return []


class ClientStrava:
    def __init__(self, session: requests.Session | None = None, base_url: str = BASE_URL):
        self.session = session or requests.Session()
        self.base_url = base_url.rstrip("/")
        self.dernier_usage: Usage | None = None

    def _get(self, chemin: str, jeton: str, params: dict | None = None):
        try:
            r = self.session.get(f"{self.base_url}{chemin}", params=params, timeout=TIMEOUT_S,
                                 headers={"Authorization": f"Bearer {jeton}"})
        except requests.RequestException as e:
            raise StravaErreur(f"Strava injoignable : {type(e).__name__}") from None
        self.dernier_usage = Usage.depuis_entetes(r.headers) or self.dernier_usage
        if r.status_code == 429:
            raise QuotaStravaDepasse("Quota Strava épuisé")
        if r.status_code in (401, 403):
            raisons = _raisons(r)
            if ("Application", "Status", "Inactive") in raisons:
                raise ApplicationInactive("Application désactivée par Strava")
            detail = ", ".join(" ".join(x) for x in raisons) or "sans précision"
            raise AccesRefuse(f"Strava refuse l'accès ({r.status_code} : {detail})")
        if r.status_code == 404:
            raise ActiviteIntrouvable(chemin)
        if r.status_code != 200:
            raise StravaErreur(f"Strava a répondu {r.status_code} sur {chemin}")
        return r.json()

    def activites(self, jeton: str, *, apres: int | None = None, avant: int | None = None,
                  par_page: int = 200) -> list[dict]:
        """Une page de résumés. Avec ``apres`` seul : ordre chronologique ; avec ``avant`` : antichronologique."""
        params = {"per_page": par_page, "page": 1}
        if apres is not None:
            params["after"] = apres
        if avant is not None:
            params["before"] = avant
        return self._get("/athlete/activities", jeton, params)

    def zones(self, jeton: str, activite_id: int) -> list[dict]:
        return self._get(f"/activities/{activite_id}/zones", jeton)

    def detail(self, jeton: str, activite_id: int) -> dict:
        return self._get(f"/activities/{activite_id}", jeton)
