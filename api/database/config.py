"""Adresse de la base de données de l'API.

Production : Postgres, via ``DATABASE_URL`` (``postgresql://user:mdp@hôte:5432/base``).
Développement local sans variable : fichier SQLite dans ``api/instance/``.
"""

from __future__ import annotations

import os

API_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), os.pardir))
SQLITE_PATH = os.path.join(API_DIR, "instance", "Altarun-api.db")


def database_url() -> str:
    """Renvoie l'URL SQLAlchemy de la base, en forçant le pilote psycopg 3 pour Postgres."""
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        os.makedirs(os.path.dirname(SQLITE_PATH), exist_ok=True)
        return "sqlite:///" + SQLITE_PATH
    # Les hébergeurs fournissent souvent postgres:// ou postgresql:// : on précise le pilote
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def is_sqlite(url: str) -> bool:
    return url.startswith("sqlite")
