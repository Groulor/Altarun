"""Environnement Alembic : branche les migrations sur les modèles SQLAlchemy de l'API.

N'importe pas ``main.py`` (qui démarre l'application Flask) : seuls les modèles et
l'adresse de la base sont nécessaires.
"""

from __future__ import annotations

from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from database import models  # noqa: F401  (enregistre les tables dans la métadonnée)
from database.config import database_url, is_sqlite
from database.extensions import db

config = context.config
if config.config_file_name is not None:
    # Garde les journaux de l'application (bootstrap, transfert) actifs
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = db.metadata


def _url() -> str:
    # Une URL passée par le code (tests) l'emporte sur DATABASE_URL
    return config.attributes.get("url") or database_url()


def run_migrations_offline() -> None:
    """Génère le SQL sans se connecter (``alembic upgrade head --sql``)."""
    url = _url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        render_as_batch=is_sqlite(url),
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    url = _url()
    connectable = config.attributes.get("connection") or create_engine(url, poolclass=pool.NullPool)
    if hasattr(connectable, "connect"):
        with connectable.connect() as connection:
            _run(connection, url)
    else:
        _run(connectable, url)


def _run(connection, url: str) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        # SQLite ne sait pas modifier une colonne en place : Alembic recrée la table
        render_as_batch=is_sqlite(url),
    )
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
