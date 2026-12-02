"""Migration 0002 : les jetons Strava déjà en base sont chiffrés, et déchiffrés à la descente."""

from __future__ import annotations

import os

import pytest
from alembic import command
from sqlalchemy import create_engine, text

PG_URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture(params=["sqlite", "postgres"])
def url(request, tmp_path, api_app):
    if request.param == "postgres":
        if not PG_URL:
            pytest.skip("TEST_DATABASE_URL non défini : test Postgres ignoré")
        u = PG_URL.replace("postgresql://", "postgresql+psycopg://", 1)
    else:
        u = f"sqlite:///{tmp_path / 'm0002.db'}"
    from database.bootstrap import alembic_config

    command.downgrade(alembic_config(u), "base")
    yield u
    command.downgrade(alembic_config(u), "base")


def _jetons(engine):
    with engine.connect() as c:
        return c.execute(text('select strava_access_token, strava_refresh_token from "user"')).one()


def test_existing_tokens_are_encrypted_then_decrypted(url) -> None:
    from database.bootstrap import alembic_config
    from database.chiffrement import dechiffrer, est_chiffre

    cfg = alembic_config(url)
    command.upgrade(cfg, "0001")
    engine = create_engine(url)
    with engine.begin() as c:
        c.execute(text(
            "insert into \"user\" (username, email, password_hash, strava_access_token, strava_refresh_token) "
            "values ('louis', 'l@t.fr', 'h', 'acces-en-clair', 'rafraichissement-en-clair')"
        ))

    command.upgrade(cfg, "0002")
    acces, rafraichissement = _jetons(engine)
    assert est_chiffre(acces) and est_chiffre(rafraichissement)
    assert dechiffrer(acces) == "acces-en-clair"
    assert dechiffrer(rafraichissement) == "rafraichissement-en-clair"

    command.downgrade(cfg, "0001")
    assert tuple(_jetons(engine)) == ("acces-en-clair", "rafraichissement-en-clair")
    engine.dispose()
