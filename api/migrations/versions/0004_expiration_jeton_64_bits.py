"""Expiration du jeton Strava en entier 64 bits (bug de l'an 2038).

Un epoch en entier 32 bits plafonne à 2 147 483 647, soit le 19 janvier 2038 à 03:14:07 UTC.
Postgres refusait déjà toute date au-delà ; SQLite, qui ne borne pas ses entiers, laissait passer.

Révision : 0004
Précédente : 0003
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("user") as batch:
        batch.alter_column("strava_expires_at", type_=sa.BigInteger(), existing_type=sa.Integer())


def downgrade() -> None:
    # Une expiration au-delà de 2038 ne tient pas sur 32 bits : on l'efface. Le jeton est alors
    # vu comme expiré et sera simplement rafraîchi au prochain usage (aucune perte).
    op.execute('UPDATE "user" SET strava_expires_at = NULL WHERE strava_expires_at > 2147483647')
    with op.batch_alter_table("user") as batch:
        batch.alter_column("strava_expires_at", type_=sa.Integer(), existing_type=sa.BigInteger())
