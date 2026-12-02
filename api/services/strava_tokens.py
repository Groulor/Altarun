"""Délivrance des jetons Strava aux workers d'ingestion (ADR 0007).

Un worker demande le jeton d'accès d'**un** athlète au moment de l'appeler. Si le jeton
expire bientôt, il est rafraîchi auprès de Strava sous verrou de ligne
(``SELECT … FOR UPDATE`` sur Postgres) : deux workers qui demandent le même athlète
au même instant ne déclenchent qu'un seul rafraîchissement, le second attend puis
reçoit le jeton tout neuf.

Les jetons ne sont jamais journalisés.
"""

from __future__ import annotations

import logging
import os
import time

import requests
from sqlalchemy import select

from database.extensions import db
from database.models import User

log = logging.getLogger("altarun.strava_tokens")

STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token"
MARGE_S = 300  # un jeton qui expire dans moins de 5 min est rafraîchi d'avance
TIMEOUT_S = 10
_post = requests.post  # remplacé dans les tests


class JetonIndisponible(Exception):
    """Jeton impossible à délivrer ; ``status`` est le code HTTP à renvoyer au worker."""

    status = 500

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class AthleteInconnu(JetonIndisponible):
    status = 404


class ReconnexionNecessaire(JetonIndisponible):
    """Strava refuse le jeton de rafraîchissement : l'athlète a révoqué l'accès."""

    status = 409


class StravaIndisponible(JetonIndisponible):
    status = 502


class ConfigurationManquante(JetonIndisponible):
    status = 503


def jeton_valide(strava_id: int, maintenant: float | None = None) -> dict:
    """Renvoie ``{"access_token", "expires_at"}`` valable au moins ``MARGE_S`` secondes."""
    user = db.session.execute(
        select(User).where(User.strava_id == strava_id, User.is_strava_connected.is_(True)).with_for_update()
    ).scalar_one_or_none()
    if user is None:
        db.session.rollback()
        raise AthleteInconnu(f"Aucun athlète Strava connecté avec l'identifiant {strava_id}")

    now = time.time() if maintenant is None else maintenant
    if user.strava_access_token and user.strava_expires_at and user.strava_expires_at - now > MARGE_S:
        reponse = {"access_token": user.strava_access_token, "expires_at": user.strava_expires_at}
        db.session.commit()  # libère le verrou
        return reponse
    try:
        return _rafraichir(user)
    except Exception:
        db.session.rollback()
        raise


def _rafraichir(user: User) -> dict:
    client_id, secret = os.getenv("STRAVA_CLIENT_ID"), os.getenv("STRAVA_CLIENT_SECRET")
    if not client_id or not secret:
        raise ConfigurationManquante("STRAVA_CLIENT_ID et STRAVA_CLIENT_SECRET doivent être définis dans api/.env")
    if not user.strava_refresh_token:
        raise ReconnexionNecessaire("Aucun jeton de rafraîchissement enregistré : reconnexion Strava nécessaire")
    try:
        r = _post(
            STRAVA_TOKEN_URL,
            data={"client_id": client_id, "client_secret": secret, "grant_type": "refresh_token",
                  "refresh_token": user.strava_refresh_token},
            timeout=TIMEOUT_S,
        )
    except requests.RequestException as e:
        raise StravaIndisponible(f"Strava injoignable pendant le rafraîchissement : {type(e).__name__}") from None

    if r.status_code in (400, 401):
        # Jeton de rafraîchissement refusé : accès révoqué ou application désautorisée
        strava_id = user.strava_id
        user.is_strava_connected = False
        user.strava_access_token = None
        user.strava_refresh_token = None
        user.strava_expires_at = None
        db.session.commit()
        log.warning("Rafraîchissement refusé par Strava pour l'athlète %s : connexion désactivée", strava_id)
        raise ReconnexionNecessaire("Strava a refusé le rafraîchissement : l'utilisateur doit reconnecter Strava")
    if r.status_code != 200:
        raise StravaIndisponible(f"Strava a répondu {r.status_code} au rafraîchissement")

    data = r.json()
    user.strava_access_token = data["access_token"]
    # Strava peut faire tourner le jeton de rafraîchissement : on garde toujours le dernier
    user.strava_refresh_token = data.get("refresh_token", user.strava_refresh_token)
    user.strava_expires_at = int(data["expires_at"])
    reponse = {"access_token": user.strava_access_token, "expires_at": user.strava_expires_at}
    db.session.commit()
    log.info("Jeton rafraîchi pour l'athlète %s", user.strava_id)
    return reponse
