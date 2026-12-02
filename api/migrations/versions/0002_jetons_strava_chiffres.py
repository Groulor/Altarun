"""Jetons Strava chiffrés au repos.

Les colonnes passent en texte (un jeton chiffré fait environ 180 caractères) et les
jetons déjà enregistrés en clair sont chiffrés avec la clé de STRAVA_TOKEN_KEYS.
La descente les déchiffre et rétablit les colonnes d'origine.

Révision : 0002
Précédente : 0001
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

from database.chiffrement import chiffrer, dechiffrer, est_chiffre

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

COLONNES = ("strava_access_token", "strava_refresh_token")
user = sa.table("user", sa.column("id", sa.Integer), *(sa.column(c, sa.Text) for c in COLONNES))


def _convertir(fonction, garder) -> None:
    """Applique ``fonction`` aux jetons de chaque utilisateur, sauf ceux pour qui ``garder`` est vrai."""
    bind = op.get_bind()
    for row in bind.execute(sa.select(user)).mappings().all():
        valeurs = {c: fonction(row[c]) for c in COLONNES if row[c] is not None and not garder(row[c])}
        if valeurs:
            bind.execute(user.update().where(user.c.id == row["id"]).values(**valeurs))


def upgrade() -> None:
    with op.batch_alter_table("user") as batch:
        batch.alter_column("strava_access_token", type_=sa.Text(), existing_type=sa.String(length=100))
        batch.alter_column("strava_refresh_token", type_=sa.Text(), existing_type=sa.String(length=200))
    # Une valeur déjà chiffrée (migration rejouée) n'est pas chiffrée une seconde fois
    _convertir(chiffrer, garder=est_chiffre)


def downgrade() -> None:
    _convertir(dechiffrer, garder=lambda v: not est_chiffre(v))
    with op.batch_alter_table("user") as batch:
        batch.alter_column("strava_access_token", type_=sa.String(length=100), existing_type=sa.Text())
        batch.alter_column("strava_refresh_token", type_=sa.String(length=200), existing_type=sa.Text())
