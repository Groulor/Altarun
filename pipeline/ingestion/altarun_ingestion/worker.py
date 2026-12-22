"""Worker d'ingestion : réserve un import, le fait avancer, recommence.

Lancement : ``python -m altarun_ingestion.worker`` (variables : voir config.py).
Arrêt propre sur SIGTERM / SIGINT : la page en cours se termine, la tâche est libérée.
Plusieurs workers peuvent tourner en parallèle : ils se répartissent les athlètes
(réservation en base) et partagent le quota Strava (limiteur Redis).
"""

from __future__ import annotations

import logging
import signal
import threading

from .api import ApiErreur, ClientApi
from .brut import creer_ecrivain
from .config import Config
from .historique import ImportHistorique
from .quota import Limiteur
from .strava import ClientStrava

log = logging.getLogger("altarun.ingestion.worker")
ATTENTE_SANS_TRAVAIL_S = 30
ATTENTE_MAX_S = 900


def boucle(importeur: ImportHistorique, api: ClientApi, cfg: Config, arret: threading.Event,
           max_taches: int | None = None, sortir_si_vide: bool = False) -> int:
    """Traite des tâches jusqu'à l'arrêt. Pour les tests : ``max_taches`` et ``sortir_si_vide``
    (rendre la main dès qu'il n'y a plus rien à faire). Renvoie le nombre de tâches traitées."""
    traitees = 0
    while not arret.is_set() and (max_taches is None or traitees < max_taches):
        try:
            tache = api.reserver(cfg.worker_id, cfg.duree_reservation_s, ["resumes", "enrichissement"])
        except ApiErreur as e:
            log.warning("API indisponible : %s", e)
            arret.wait(ATTENTE_SANS_TRAVAIL_S)
            continue
        if tache is None:
            if sortir_si_vide:
                break
            arret.wait(ATTENTE_SANS_TRAVAIL_S)
            continue
        resultat = importeur.traiter(tache)
        traitees += 1
        if resultat.attente_s > 0:
            arret.wait(min(resultat.attente_s, ATTENTE_MAX_S))
    return traitees


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s : %(message)s")
    cfg = Config.depuis_env()
    import redis

    arret = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: arret.set())
    api = ClientApi(cfg.api_url, cfg.internal_token)
    importeur = ImportHistorique(
        api, ClientStrava(base_url=cfg.strava_api_url), Limiteur(redis.Redis.from_url(cfg.redis_url), cfg.quota_15min, cfg.quota_jour),
        creer_ecrivain(cfg), worker_id=cfg.worker_id, semaines_enrichies=cfg.semaines_enrichies,
        duree_reservation_s=cfg.duree_reservation_s, arret=arret,
    )
    log.info("Worker %s démarré (Strava : %s, écriture : %s, quota lecture %d / 15 min, %d / jour)",
             cfg.worker_id, cfg.strava_api_url, cfg.ecrivain, cfg.quota_15min, cfg.quota_jour)
    boucle(importeur, api, cfg, arret)
    log.info("Worker %s arrêté proprement", cfg.worker_id)


if __name__ == "__main__":
    main()
