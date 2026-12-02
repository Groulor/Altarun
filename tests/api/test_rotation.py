"""Rotation de clé : après rechiffrement, l'ancienne clé peut être retirée sans rien perdre."""

from __future__ import annotations

from cryptography.fernet import Fernet
from sqlalchemy import create_engine, select


def test_rotation_then_old_key_can_be_removed(api_app, tmp_path, monkeypatch) -> None:
    from database.bootstrap import prepare_database
    from database.chiffrement import ENV_KEYS
    from database.extensions import db
    from database.rotation import rotation

    url = f"sqlite:///{tmp_path / 'rotation.db'}"
    ancienne, nouvelle = Fernet.generate_key().decode(), Fernet.generate_key().decode()
    monkeypatch.setenv(ENV_KEYS, ancienne)
    prepare_database(url)
    users = db.metadata.tables["user"]
    engine = create_engine(url)
    with engine.begin() as c:
        c.execute(users.insert(), [
            {"id": 1, "username": "a", "email": "a@t.fr", "password_hash": "h",
             "strava_access_token": "acces-a", "strava_refresh_token": "refresh-a"},
            {"id": 2, "username": "b", "email": "b@t.fr", "password_hash": "h",
             "strava_access_token": None, "strava_refresh_token": None},
        ])

    monkeypatch.setenv(ENV_KEYS, f"{nouvelle},{ancienne}")
    assert rotation(url) == 2

    monkeypatch.setenv(ENV_KEYS, nouvelle)  # ancienne clé retirée
    with engine.connect() as c:
        lignes = c.execute(select(users.c.id, users.c.strava_access_token, users.c.strava_refresh_token)
                           .order_by(users.c.id)).all()
    engine.dispose()
    assert [tuple(r) for r in lignes] == [(1, "acces-a", "refresh-a"), (2, None, None)]
