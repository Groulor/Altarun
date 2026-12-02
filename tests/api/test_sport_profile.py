"""Profil sportif : stockage côté serveur et validation des bornes."""

from __future__ import annotations

import pytest

VALID = {
    "hrMax": 192,
    "hrRest": 50,
    "targets": {"Run": 50, "Tennis": 7, "Swim": 1, "Golf": 2, "RockClimbing": 1},
    "race": {"name": "Semi-marathon de Troyes", "date": "2027-04-11", "distanceKm": 21.0975, "targetSec": 5160},
    "golf": {"rating": 71.2, "slope": 128},
}


@pytest.fixture
def user(api_client, auth_headers):
    r = api_client.post(
        "/users",
        json={"username": "louis", "email": "louis@test.fr", "password": "Motdepasse1!"},
        headers=auth_headers,
    )
    assert r.status_code == 201
    return "louis"


def test_new_user_has_no_sport_profile(api_client, auth_headers, user) -> None:
    assert api_client.get(f"/users/{user}/sport-profile", headers=auth_headers).status_code == 404
    assert api_client.get(f"/users/{user}", headers=auth_headers).get_json()["sport_profile"] is None


def test_sport_profile_roundtrip(api_client, auth_headers, user) -> None:
    r = api_client.put(f"/users/{user}/sport-profile", json=VALID, headers=auth_headers)
    assert r.status_code == 200
    saved = api_client.get(f"/users/{user}", headers=auth_headers).get_json()["sport_profile"]
    assert saved["race"]["name"] == "Semi-marathon de Troyes"
    assert saved["targets"]["Run"] == 50
    assert "updatedAt" in saved


def test_race_is_optional(api_client, auth_headers, user) -> None:
    r = api_client.put(f"/users/{user}/sport-profile", json={**VALID, "race": None}, headers=auth_headers)
    assert r.status_code == 200
    assert r.get_json()["race"] is None


@pytest.mark.parametrize(
    "patch, message",
    [
        ({"hrMax": 300}, "FC max"),
        ({"hrRest": 200}, "FC de repos"),
        ({"targets": {"Run": -5}}, "Objectif Run"),
        ({"race": {**VALID["race"], "date": "11/04/2027"}}, "AAAA-MM-JJ"),
        ({"race": {**VALID["race"], "name": ""}}, "nom de la course"),
        ({"hrMax": "192"}, "nombre"),
    ],
)
def test_invalid_profiles_are_rejected(api_client, auth_headers, user, patch, message) -> None:
    r = api_client.put(f"/users/{user}/sport-profile", json={**VALID, **patch}, headers=auth_headers)
    assert r.status_code == 400
    assert message in r.get_json()["error"]


def test_profile_is_deleted_with_user(api_client, auth_headers, user) -> None:
    api_client.put(f"/users/{user}/sport-profile", json=VALID, headers=auth_headers)
    assert api_client.delete(f"/users/{user}", headers=auth_headers).status_code == 200
    from database.models import SportProfile  # type: ignore[import-not-found]

    assert SportProfile.query.count() == 0
