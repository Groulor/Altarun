"""Configuration du worker, lue dans l'environnement (voir .env.example, section INGESTION)."""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass, field


def _int(nom: str, defaut: int) -> int:
    return int(os.environ.get(nom, defaut))


@dataclass(frozen=True)
class Config:
    api_url: str
    internal_token: str
    redis_url: str
    strava_api_url: str = "https://www.strava.com/api/v3"  # le simulateur de test en remplace l'adresse
    # Limites de lecture accordées par Strava à l'application (pas codées en dur : ADR 0002)
    quota_15min: int = 300
    quota_jour: int = 3000
    ecrivain: str = "local"  # local | bigquery
    dossier_local: str = "donnees/raw"
    bigquery_projet: str = ""
    bigquery_dataset: str = "altarun_raw"
    semaines_enrichies: int = 26
    duree_reservation_s: int = 300
    worker_id: str = field(default_factory=lambda: f"{socket.gethostname()}-{os.getpid()}")

    @classmethod
    def depuis_env(cls) -> Config:
        manquantes = [v for v in ("API_URL", "INTERNAL_API_TOKEN") if not os.environ.get(v)]
        if manquantes:
            raise RuntimeError(f"Variables manquantes : {', '.join(manquantes)}")
        return cls(
            api_url=os.environ["API_URL"].rstrip("/"),
            internal_token=os.environ["INTERNAL_API_TOKEN"],
            redis_url=os.environ.get("REDIS_URL", "redis://localhost:6379/0"),
            strava_api_url=os.environ.get("STRAVA_API_URL", "https://www.strava.com/api/v3"),
            quota_15min=_int("STRAVA_QUOTA_LECTURE_15MIN", 300),
            quota_jour=_int("STRAVA_QUOTA_LECTURE_JOUR", 3000),
            ecrivain=os.environ.get("ECRIVAIN_BRUT", "local"),
            dossier_local=os.environ.get("DOSSIER_BRUT_LOCAL", "donnees/raw"),
            bigquery_projet=os.environ.get("BIGQUERY_PROJET", ""),
            bigquery_dataset=os.environ.get("BIGQUERY_DATASET_BRUT", "altarun_raw"),
            semaines_enrichies=_int("SEMAINES_ENRICHIES", 26),
            duree_reservation_s=_int("DUREE_RESERVATION_S", 300),
        )
