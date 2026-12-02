"""Connexion Strava d'un utilisateur : jamais de jeton dans les réponses de l'API publique."""

from __future__ import annotations

import pytest


@pytest.fixture
def louis(api_client, auth_headers):
    api_client.post("/users", json={"username": "louis", "email": "l@t.fr", "password": "Motdepasse1!"}, headers=auth_headers)
    r = api_client.put(
        "/users/louis/strava",
        json={"strava_id": 123456, "access_token": "acces-secret", "expires_at": 2_000_000_000, "refresh_token": "refresh-secret"},
        headers=auth_headers,
    )
    assert r.status_code == 200
    return "louis"


def test_tokens_are_never_returned(api_client, auth_headers, louis) -> None:
    body = api_client.get(f"/users/{louis}/strava", headers=auth_headers).get_data(as_text=True)
    assert "secret" not in body
    data = api_client.get(f"/users/{louis}/strava", headers=auth_headers).get_json()
    assert data == {
        "is_strava_connected": True, "strava_id": 123456, "strava_expires_at": 2_000_000_000,
        # La connexion lance l'import d'historique ; sa progression est visible
        "import": {"statut": "resumes", "activites_importees": 0, "activites_enrichies": 0},
    }


def test_tokens_are_stored_encrypted(api_app, louis) -> None:
    from database.chiffrement import est_chiffre
    from database.extensions import db

    with api_app.app_context():
        brut = db.session.execute(db.text('select strava_access_token, strava_refresh_token from "user"')).one()
    assert all(est_chiffre(v) for v in brut)
    assert not any("secret" in v for v in brut)


def test_disconnect_clears_tokens(api_client, auth_headers, louis) -> None:
    assert api_client.delete(f"/users/{louis}/strava", headers=auth_headers).status_code == 200
    data = api_client.get(f"/users/{louis}/strava", headers=auth_headers).get_json()
    assert data["is_strava_connected"] is False and data["strava_id"] is None


def test_legacy_etl_route_still_works_but_is_deprecated(api_client, auth_headers, louis) -> None:
    """Gardée pour l'ancien script d'ingestion jusqu'à M3 : jetons lisibles, route signalée obsolète."""
    r = api_client.get("/etl/stravausers", headers=auth_headers)
    assert r.status_code == 200
    assert r.headers["Deprecation"] == "true"
    assert r.get_json()[0]["access_token"] == "acces-secret"


def test_token_expiry_after_2038_is_stored(api_app_pg) -> None:
    """Un epoch au-delà du 19 janvier 2038 ne tient pas sur 32 bits : Postgres le refusait."""
    client = api_app_pg.test_client()
    front = {"Authorization": "Bearer test-bearer-token"}
    client.post("/users", headers=front, json={"username": "louis", "email": "l@t.fr", "password": "Motdepasse1!"})
    r = client.put("/users/louis/strava", headers=front,
                   json={"strava_id": 1, "access_token": "a", "expires_at": 4_102_444_800, "refresh_token": "r"})
    assert r.status_code == 200
    assert client.get("/users/louis/strava", headers=front).get_json()["strava_expires_at"] == 4_102_444_800
