"""Transfert SQLite → nouvelle base : données identiques, identifiants qui continuent, refus si non vide."""

from __future__ import annotations

import os
from datetime import datetime

import pytest
from sqlalchemy import create_engine, select, text

PG_URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture
def modules(api_app):
    from database.extensions import db
    from database.transfert import TransfertError, transfer

    return db, transfer, TransfertError


@pytest.fixture(params=["sqlite", "postgres"])
def target(request, tmp_path, modules):
    if request.param == "postgres":
        if not PG_URL:
            pytest.skip("TEST_DATABASE_URL non défini : test Postgres ignoré")
        url = PG_URL.replace("postgresql://", "postgresql+psycopg://", 1)
    else:
        url = f"sqlite:///{tmp_path / 'cible.db'}"
    from database.bootstrap import alembic_config
    from alembic import command

    command.downgrade(alembic_config(url), "base")
    yield url
    command.downgrade(alembic_config(url), "base")


@pytest.fixture
def source(tmp_path, modules):
    """Une base « de production » créée par l'ancien db.create_all(), avec des données variées."""
    db = modules[0]
    path = tmp_path / "Altarun-api.db"
    engine = create_engine(f"sqlite:///{path}")
    db.metadata.create_all(engine)
    t = db.metadata.tables
    with engine.begin() as c:
        c.execute(t["user"].insert(), {"id": 1, "username": "louis", "email": "l@t.fr", "password_hash": "h", "is_admin": True,
                                       "photo": b"\x89PNG\x00\xff", "strava_id": 12345678901,
                                       "created_at": datetime(2026, 1, 2, 3, 4, 5)})
        c.execute(t["user"].insert(), {"id": 7, "username": "aurelien", "email": "a@t.fr", "password_hash": "h",
                                       "is_2fa_enabled": True})
        c.execute(t["club"].insert(), [{"id": 3, "name": "UTT Running", "code": "UTT26R", "admin_id": 1, "is_private": False}])
        c.execute(t["team"].insert(), [{"id": 5, "name": "Semi", "club_id": 3}])
        c.execute(t["club_membership"].insert(), [{"user_id": 1, "club_id": 3}, {"user_id": 7, "club_id": 3}])
        c.execute(t["team_membership"].insert(), [{"user_id": 7, "team_id": 5}])
        c.execute(t["sport_profile"].insert(), [{"user_id": 1, "data": '{"hrMax": 192}', "updated_at": datetime(2026, 12, 1)}])
    engine.dispose()
    return path


def test_transfer_copies_everything(modules, source, target) -> None:
    db, transfer, _ = modules
    counts = transfer(str(source), target)
    assert counts == {"user": 2, "club": 1, "sport_profile": 1, "club_membership": 2, "team": 1, "team_membership": 1}
    users = db.metadata.tables["user"]
    engine = create_engine(target)
    with engine.begin() as c:
        louis = c.execute(select(users).where(users.c.id == 1)).one()
        assert louis.is_admin is True
        assert louis.is_2fa_enabled is None or louis.is_2fa_enabled is False
        assert bytes(louis.photo) == b"\x89PNG\x00\xff"
        assert louis.strava_id == 12345678901
        assert louis.created_at == datetime(2026, 1, 2, 3, 4, 5)
        # Les identifiants continuent après le plus grand copié (compteurs Postgres recalés)
        new_id = c.execute(text(
            "insert into \"user\" (username, email, password_hash) values ('nouveau', 'n@t.fr', 'h') returning id"
        )).scalar()
        assert new_id == 8
    engine.dispose()


def test_transfer_refuses_non_empty_target(modules, source, target) -> None:
    _, transfer, TransfertError = modules
    transfer(str(source), target)
    with pytest.raises(TransfertError, match="déjà des utilisateurs"):
        transfer(str(source), target)


def test_missing_source_is_rejected(modules, tmp_path) -> None:
    _, transfer, TransfertError = modules
    with pytest.raises(TransfertError, match="introuvable"):
        transfer(str(tmp_path / "absente.db"), f"sqlite:///{tmp_path / 'cible.db'}")
