"""Tests de base du frontend : l'app démarre et ses pages publiques s'affichent, sans API."""

from __future__ import annotations

import sys

import pytest

from tests.conftest import FRONTEND_DIR


@pytest.fixture
def client(monkeypatch):
    """Importe ``frontend/app.py`` avec une configuration de test.

    ``SECRET_KEY_FRONT`` est défini avant l'import : sinon l'app en génère une et l'écrit
    dans un fichier ``.env``.
    """
    monkeypatch.setenv("SECRET_KEY_FRONT", "cle-de-test")
    monkeypatch.setenv("API_URL", "http://api.invalid")
    monkeypatch.setenv("API_TOKEN", "test")
    monkeypatch.setenv("DASHBOARD_SOURCE", "mock")
    for nom in list(sys.modules):
        if nom in ("main", "app") or nom.split(".")[0] in ("services", "database"):
            monkeypatch.delitem(sys.modules, nom)
    monkeypatch.syspath_prepend(str(FRONTEND_DIR))
    import app as frontend

    frontend.app.config.update(TESTING=True, WTF_CSRF_ENABLED=False)
    yield frontend.app.test_client()
    for nom in list(sys.modules):
        if nom == "app" or nom.split(".")[0] == "services":
            sys.modules.pop(nom)


@pytest.mark.parametrize("page", ["/login", "/signup", "/forgot-password"])
def test_public_pages_render(client, page) -> None:
    r = client.get(page)
    assert r.status_code == 200
    assert "<form" in r.get_data(as_text=True)


@pytest.mark.parametrize("page", ["/", "/coach", "/clubs", "/settings"])
def test_private_pages_redirect_to_login(client, page) -> None:
    r = client.get(page)
    assert r.status_code == 302
    assert "/login" in r.headers["Location"]


def test_login_then_home_page(client, monkeypatch) -> None:
    """Connexion avec une API simulée, puis affichage de l'accueil."""
    app_mod = sys.modules["app"]
    monkeypatch.setattr(app_mod, "check_password", lambda u, p: p == "bon")
    monkeypatch.setattr(app_mod, "is_2fa_enabled", lambda u: False)
    monkeypatch.setattr(app_mod, "get_profile_info", lambda u: {"first_name": "Louis"})
    refus = client.post("/login", data={"action": "login", "username": "louis", "password": "faux"})
    assert "incorrect" in refus.get_data(as_text=True)
    ok = client.post("/login", data={"action": "login", "username": "louis", "password": "bon"})
    assert ok.status_code == 302
    accueil = client.get("/")
    assert accueil.status_code == 200
    assert "Louis" in accueil.get_data(as_text=True)
