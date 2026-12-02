"""Fixtures pytest partagées pour les tests Altarun."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
API_DIR = ROOT_DIR / "api"
FRONTEND_DIR = ROOT_DIR / "frontend"


@pytest.fixture(scope="session", autouse=True)
def _set_env_for_tests(tmp_path_factory: pytest.TempPathFactory) -> None:
    """Variables d'environnement minimales pour faire booter l'API et le frontend en test.

    On utilise une base SQLite temporaire et un token bidon pour ne jamais toucher
    à la base réelle ni aux secrets de prod.
    """
    os.environ.setdefault("API_TOKEN", "test-bearer-token")
    os.environ.setdefault("INTERNAL_API_TOKEN", "test-internal-token")
    # Clé Fernet de test (jamais utilisée ailleurs)
    os.environ.setdefault("STRAVA_TOKEN_KEYS", "ZmFrZS10ZXN0LWtleS0zMi1ieXRlcy1sb25nLWtleSE=")
    os.environ.setdefault("APP_URL", "http://localhost:5001")
    os.environ.setdefault("API_URL", "http://localhost:5000")
    os.environ.setdefault("APP_PUBLIC_URL", "http://localhost:5001")
    os.environ.setdefault("MAIL_USERNAME", "test@example.com")
    os.environ.setdefault("MAIL_PASSWORD", "fake")
    os.environ.setdefault("STRAVA_CLIENT_ID", "0")
    os.environ.setdefault("STRAVA_CLIENT_SECRET", "fake")
    os.environ.setdefault("SECRET_KEY_FRONT", "test-secret-key")


def _import_api(database_url: str):
    """Importe ``api/main.py`` (qui crée l'app à l'import) branché sur ``database_url``.

    L'API et le frontend ont chacun un paquet ``services`` : on vide le cache d'imports
    pour ne pas récupérer celui du frontend chargé par d'autres tests. La base est fixée
    AVANT l'import : Flask-SQLAlchemy crée son moteur à l'initialisation de l'app, une
    modification de la config après coup est ignorée (les tests écrivaient alors dans la
    base locale api/instance/ et la vidaient).
    """
    for name in list(sys.modules):
        if name in ("main", "app") or name.split(".")[0] in ("services", "database"):
            del sys.modules[name]
    if str(API_DIR) in sys.path:
        sys.path.remove(str(API_DIR))
    sys.path.insert(0, str(API_DIR))
    os.environ["DATABASE_URL"] = database_url
    import main as api_main  # type: ignore[import-not-found]

    api_main.app.config["TESTING"] = True
    return api_main


@pytest.fixture
def api_app():
    """App Flask de l'API sur une base SQLite en mémoire."""
    api_main = _import_api("sqlite://")

    with api_main.app.app_context():
        assert str(api_main.db.engine.url) == "sqlite://", "les tests ne doivent jamais toucher une vraie base"
        api_main.db.create_all()
        yield api_main.app
        api_main.db.session.remove()
        api_main.db.drop_all()
    os.environ.pop("DATABASE_URL", None)


@pytest.fixture
def api_app_pg():
    """App Flask de l'API sur un vrai Postgres (``TEST_DATABASE_URL``), schéma par migrations.

    Pour les tests qui dépendent du comportement de Postgres (verrous de ligne, types).
    La base de test est vidée avant et après.
    """
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL non défini : test Postgres ignoré")
    api_main = _import_api(url)
    from alembic import command
    from database.bootstrap import alembic_config, prepare_database

    cfg = alembic_config(api_main.app.config["SQLALCHEMY_DATABASE_URI"])
    command.downgrade(cfg, "base")
    prepare_database(api_main.app.config["SQLALCHEMY_DATABASE_URI"])
    yield api_main.app
    with api_main.app.app_context():
        api_main.db.session.remove()
        api_main.db.engine.dispose()
    command.downgrade(cfg, "base")
    os.environ.pop("DATABASE_URL", None)


@pytest.fixture
def api_client(api_app):
    """Test client Flask pour taper sur l'API."""
    return api_app.test_client()


@pytest.fixture
def auth_headers() -> dict[str, str]:
    """Headers d'auth valides à passer à toutes les requêtes API protégées."""
    return {"Authorization": f"Bearer {os.environ['API_TOKEN']}"}


@pytest.fixture
def internal_headers() -> dict[str, str]:
    """En-têtes des workers d'ingestion (routes /internal/ seulement)."""
    return {"Authorization": f"Bearer {os.environ['INTERNAL_API_TOKEN']}"}
