"""Réduit les photos de profil enregistrées avant la réduction automatique.

Lancement, une seule fois et sans risque à relancer : ``python -m database.photos``.
"""

from __future__ import annotations

import logging

from services.photos import PhotoInvalide, reduire
from sqlalchemy import create_engine, func, select

from database.config import database_url
from database.models import User

log = logging.getLogger("altarun.photos")
SEUIL_OCTETS = 200_000  # une photo déjà réduite pèse bien moins


def reduire_existantes(url: str | None = None) -> tuple[int, int]:
    """Renvoie le nombre de photos réduites et les octets gagnés."""
    table = User.__table__
    engine = create_engine(url or database_url())
    nombre = gagne = 0
    try:
        with engine.connect() as conn:
            ids = conn.scalars(select(table.c.id).where(func.length(table.c.photo) > SEUIL_OCTETS)).all()
        for id_ in ids:  # une transaction par photo : jamais plus d'une en mémoire
            with engine.begin() as conn:
                photo = conn.scalar(select(table.c.photo).where(table.c.id == id_).with_for_update())
                try:
                    petite = reduire(photo)
                except PhotoInvalide:
                    log.warning("Photo de l'utilisateur %s illisible : laissée telle quelle", id_)
                    continue
                conn.execute(table.update().where(table.c.id == id_).values(photo=petite))
                nombre, gagne = nombre + 1, gagne + len(photo) - len(petite)
    finally:
        engine.dispose()
    return nombre, gagne


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
    n, octets = reduire_existantes()
    log.info("%d photo(s) réduite(s), %.1f Mo gagnés", n, octets / 1e6)
