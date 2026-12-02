"""Création de compte : doublons et champs manquants refusés proprement (plus d'erreur 500)."""

from __future__ import annotations

import pytest

LOUIS = {"username": "louis", "email": "l@t.fr", "password": "Motdepasse1!"}


def test_duplicate_username_or_email_returns_409(api_client, auth_headers) -> None:
    assert api_client.post("/users", json=LOUIS, headers=auth_headers).status_code == 201
    assert api_client.post("/users", json=LOUIS, headers=auth_headers).status_code == 409
    assert api_client.post("/users", json={**LOUIS, "username": "autre"}, headers=auth_headers).status_code == 409
    assert api_client.post("/users", json={**LOUIS, "email": "autre@t.fr"}, headers=auth_headers).status_code == 409


@pytest.mark.parametrize("champ", ["username", "email", "password"])
def test_missing_field_returns_400(api_client, auth_headers, champ) -> None:
    corps = {k: v for k, v in LOUIS.items() if k != champ}
    assert api_client.post("/users", json=corps, headers=auth_headers).status_code == 400
