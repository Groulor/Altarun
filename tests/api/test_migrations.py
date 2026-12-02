"""Migrations Alembic : le schéma obtenu par les migrations doit être celui des modèles.

Échoue si quelqu'un modifie un modèle sans écrire la migration correspondante.
Tourne toujours sur SQLite ; aussi sur Postgres si ``TEST_DATABASE_URL`` est défini
(c'est le cas en CI).
"""

from __future__ import annotations

import os

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, inspect

from tests.conftest import API_DIR

PG_URL = os.environ.get("TEST_DATABASE_URL")


def _config(url: str) -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "migrations"))
    # Le dossier api/ n'est ajouté au chemin d'import qu'à l'exécution d'Alembic :
    # l'ajouter au chargement du module masquerait le paquet services du frontend.
    cfg.set_main_option("prepend_sys_path", str(API_DIR))
    cfg.attributes["url"] = url
    return cfg


@pytest.fixture(params=["sqlite", "postgres"])
def url(request, tmp_path):
    if request.param == "postgres":
        if not PG_URL:
            pytest.skip("TEST_DATABASE_URL non défini : test Postgres ignoré")
        u = PG_URL.replace("postgresql://", "postgresql+psycopg://", 1)
    else:
        u = f"sqlite:///{tmp_path / 'migrations.db'}"
    cfg = _config(u)
    command.downgrade(cfg, "base")  # base propre, même si un test précédent a échoué
    yield u
    command.downgrade(cfg, "base")


def test_migrations_match_models(url) -> None:
    from database import models  # noqa: F401
    from database.extensions import db

    command.upgrade(_config(url), "head")
    engine = create_engine(url)
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}), db.metadata)
    engine.dispose()
    assert diff == [], f"Modèles et migrations divergent, écrire une migration : {diff}"


def test_downgrade_removes_everything(url) -> None:
    cfg = _config(url)
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "base")
    engine = create_engine(url)
    tables = set(inspect(engine).get_table_names()) - {"alembic_version"}
    engine.dispose()
    assert tables == set()
