"""Prépare la base au démarrage de l'API : applique les migrations Alembic.

Lancé par le conteneur avant Gunicorn (``python -m database.bootstrap``), une seule
fois, et non par chaque processus Gunicorn qui se ferait concurrence.

Une base créée avant Alembic (par ``db.create_all()``) a déjà les tables de la révision
0001 mais pas de table ``alembic_version`` : on la rattache à 0001 (``stamp``) sans
rien recréer, puis on applique les migrations suivantes.
"""

from __future__ import annotations

import logging
import os

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

from database.config import API_DIR, database_url

log = logging.getLogger("altarun.bootstrap")
BASELINE = "0001"


def alembic_config(url: str) -> Config:
    cfg = Config(os.path.join(API_DIR, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(API_DIR, "migrations"))
    cfg.attributes["url"] = url
    return cfg


def prepare_database(url: str | None = None) -> str:
    """Amène la base à la dernière révision. Renvoie ce qui a été fait (pour les journaux)."""
    url = url or database_url()
    engine = create_engine(url)
    tables = set(inspect(engine).get_table_names())
    engine.dispose()
    cfg = alembic_config(url)
    action = "migrations appliquées"
    if "user" in tables and "alembic_version" not in tables:
        command.stamp(cfg, BASELINE)
        action = f"base existante rattachée à la révision {BASELINE}, puis migrations appliquées"
    command.upgrade(cfg, "head")
    return action


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
    log.setLevel(logging.INFO)  # Alembic remonte le niveau du journal racine à WARNING
    log.info(prepare_database())
