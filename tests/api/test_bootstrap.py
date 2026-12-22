"""Démarrage de l'API : base neuve, et base créée avant Alembic (cas de la production)."""

from __future__ import annotations

import sqlite3

from sqlalchemy import create_engine, inspect

from tests.conftest import API_DIR


def _bootstrap():
    import sys

    if str(API_DIR) not in sys.path:
        sys.path.append(str(API_DIR))
    from database.bootstrap import prepare_database

    return prepare_database


def _head() -> str:
    """Dernière révision Alembic connue (ne dépend pas du nombre de migrations)."""
    from alembic.script import ScriptDirectory

    from database.bootstrap import alembic_config

    return ScriptDirectory.from_config(alembic_config("sqlite://")).get_current_head()


def _version(path) -> str:
    with sqlite3.connect(path) as c:
        return c.execute("select version_num from alembic_version").fetchone()[0]


def test_new_database_is_migrated(tmp_path) -> None:
    db = tmp_path / "neuve.db"
    action = _bootstrap()(f"sqlite:///{db}")
    assert action == "migrations appliquées"
    assert _version(db) == _head()
    assert "user" in inspect(create_engine(f"sqlite:///{db}")).get_table_names()


def test_legacy_database_is_stamped_without_losing_data(tmp_path, api_app) -> None:
    """Une base créée par db.create_all(), avec des données, est rattachée sans rien recréer."""
    from database.extensions import db as sqla

    db = tmp_path / "ancienne.db"
    engine = create_engine(f"sqlite:///{db}")
    # Uniquement les tables qui existaient avant Alembic (révision 0001)
    anciennes = ["user", "club", "team", "club_membership", "team_membership", "sport_profile"]
    sqla.metadata.create_all(engine, tables=[sqla.metadata.tables[t] for t in anciennes])
    with engine.begin() as c:
        c.exec_driver_sql(
            "insert into user (username, email, password_hash) values ('louis', 'l@t.fr', 'x')"
        )
    engine.dispose()

    action = _bootstrap()(f"sqlite:///{db}")
    assert "rattachée à la révision 0001" in action
    assert _version(db) == _head()
    with sqlite3.connect(db) as c:
        assert c.execute("select username from user").fetchall() == [("louis",)]
    # Deuxième démarrage : rien à faire de spécial
    assert _bootstrap()(f"sqlite:///{db}") == "migrations appliquées"
