"""Jetons Bearer : chaque jeton n'ouvre que son périmètre."""

from __future__ import annotations

import pytest


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer mauvais"}, {"Authorization": "test-bearer-token"}])
def test_missing_or_wrong_token_is_rejected(api_client, headers) -> None:
    assert api_client.get("/users", headers=headers).status_code == 401


def test_front_token_opens_public_routes_only(api_client, auth_headers) -> None:
    assert api_client.get("/users", headers=auth_headers).status_code == 200
    # Le jeton du frontend ne doit jamais permettre d'obtenir un jeton Strava
    assert api_client.post("/internal/strava/athletes/1/token", headers=auth_headers).status_code == 401


def test_internal_token_opens_internal_routes_only(api_client, internal_headers) -> None:
    assert api_client.get("/users", headers=internal_headers).status_code == 401
    # Authentifié (404 et non 401) : la route n'existe pas ou l'athlète est inconnu
    assert api_client.get("/internal/inexistante", headers=internal_headers).status_code == 404
