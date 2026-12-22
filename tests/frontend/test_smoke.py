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


@pytest.mark.parametrize("page", ["/", "/coach", "/clubs", "/settings", "/strava/import"])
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


class ReponseApi:
    def __init__(self, corps, status=200):
        self.corps, self.status_code = corps, status

    def json(self):
        return self.corps

    def raise_for_status(self):
        if self.status_code >= 400:
            import requests

            raise requests.HTTPError(str(self.status_code))


@pytest.fixture
def connecte(client, monkeypatch):
    app_mod = sys.modules["app"]
    monkeypatch.setattr(app_mod, "check_password", lambda u, p: True)
    monkeypatch.setattr(app_mod, "is_2fa_enabled", lambda u: False)
    client.post("/login", data={"action": "login", "username": "louis", "password": "x"})
    return client


def test_import_progress_of_the_logged_in_user(connecte, monkeypatch) -> None:
    import services.config as config

    appels = []
    progression = {"statut": "resumes", "activites_importees": 230, "activites_enrichies": 0}

    def get(url, **_):
        appels.append(url)
        return ReponseApi({"is_strava_connected": True, "strava_id": 7, "import": progression})

    monkeypatch.setattr(config.requests, "get", get)
    r = connecte.get("/strava/import")
    assert r.get_json() == {"connecte": True, "import": progression}
    assert r.headers["Cache-Control"] == "no-store"
    assert appels == ["http://api.invalid/users/louis/strava"]


def test_import_progress_when_the_api_fails(connecte, monkeypatch) -> None:
    import services.config as config

    monkeypatch.setattr(config.requests, "get", lambda url, **_: ReponseApi({}, 500))
    assert connecte.get("/strava/import").status_code == 503


@pytest.mark.parametrize(("params", "message"), [
    ("error=access_denied", "annul"),
    ("code=abc&scope=read", "cases"),
])
def test_strava_connection_refused_without_calling_strava(connecte, monkeypatch, params, message) -> None:
    app_mod = sys.modules["app"]
    monkeypatch.setattr(app_mod.requests, "post", lambda *a, **k: pytest.fail("Strava ne doit pas être appelé"))
    r = connecte.get(f"/exchange_token?{params}")
    assert r.status_code == 302
    assert message in r.headers["Location"]


def test_too_many_tries_shows_the_waiting_time(client, monkeypatch) -> None:
    import services.config as config

    envois = []

    def post(url, **kw):
        envois.append(kw["headers"])
        return ReponseApi({"error": "Trop d'essais. Réessaie dans 15 minutes."}, 429)

    monkeypatch.setattr(config.requests, "post", post)
    r = client.post("/login", data={"action": "login", "username": "louis", "password": "x"},
                    headers={"CF-Connecting-IP": "9.9.9.9"})
    assert r.status_code == 429
    assert "Réessaie dans 15 minutes" in r.get_data(as_text=True)
    assert envois[0]["X-Client-IP"] == "9.9.9.9"

    with client.session_transaction() as s:
        s["pre_2fa_user"] = "louis"
    r = client.post("/two_fa", data={"action": "loginUser", "2fa_code": "000000"})
    assert r.status_code == 429
    assert "Réessaie dans 15 minutes" in r.get_data(as_text=True)


def test_oversized_photo_gives_a_message(connecte, monkeypatch) -> None:
    import io

    monkeypatch.setattr(sys.modules["app"], "get_profile_info", lambda u: {})
    r = connecte.post("/settings", data={"action": "update_settings", "profile_picture": (io.BytesIO(b"0" * (16 * 1024 * 1024)), "p.jpg")})
    assert r.status_code == 302
    assert "15+Mo" in r.headers["Location"] or "15%20Mo" in r.headers["Location"]
