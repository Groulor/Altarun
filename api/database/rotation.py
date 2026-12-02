"""Rotation de la clé de chiffrement des jetons Strava.

Procédure complète : ``docs/exploitation/cles-de-chiffrement.md``. En résumé :
1. ajouter la nouvelle clé EN TÊTE de STRAVA_TOKEN_KEYS (l'ancienne reste derrière) ;
2. redémarrer l'API ;
3. lancer ``python -m database.rotation`` depuis api/ : tout est rechiffré avec la nouvelle clé ;
4. retirer l'ancienne clé de STRAVA_TOKEN_KEYS et redémarrer.
"""

from __future__ import annotations

import logging

from sqlalchemy import Text, create_engine, select, type_coerce

from database import models  # noqa: F401  (enregistre les tables)
from database.chiffrement import TexteChiffre, rechiffrer
from database.config import database_url
from database.extensions import db

log = logging.getLogger("altarun.rotation")


def rotation(url: str | None = None) -> int:
    """Rechiffre toutes les colonnes chiffrées avec la première clé. Renvoie le nombre de valeurs."""
    engine = create_engine(url or database_url())
    total = 0
    try:
        with engine.begin() as conn:  # tout ou rien
            for table in db.metadata.sorted_tables:
                cols = [c for c in table.columns if isinstance(c.type, TexteChiffre)]
                if not cols:
                    continue
                pk = list(table.primary_key.columns)
                brut = [type_coerce(c, Text).label(c.name) for c in cols]
                for row in conn.execute(select(*pk, *brut)).mappings().all():
                    valeurs = {c.name: rechiffrer(row[c.name]) for c in cols if row[c.name] is not None}
                    if valeurs:
                        cond = [k == row[k.name] for k in pk]
                        conn.execute(
                            table.update().where(*cond).values(**{k: type_coerce(v, Text) for k, v in valeurs.items()})
                        )
                        total += len(valeurs)
    finally:
        engine.dispose()
    return total


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s : %(message)s")
    log.info("Rotation terminée : %d valeurs rechiffrées avec la première clé de STRAVA_TOKEN_KEYS", rotation())
