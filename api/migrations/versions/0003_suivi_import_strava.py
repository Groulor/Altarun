"""Suivi de l'import d'historique Strava (table strava_sync, ADR 0010).

Révision : 0003
Précédente : 0002
Créée le : 2026-12-02 15:57:46.414817
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('strava_sync',
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('statut', sa.String(length=20), nullable=False),
    sa.Column('curseur_resumes', sa.BigInteger(), nullable=False),
    sa.Column('curseur_enrichissement', sa.BigInteger(), nullable=True),
    sa.Column('activites_importees', sa.Integer(), nullable=False),
    sa.Column('activites_enrichies', sa.Integer(), nullable=False),
    sa.Column('reserve_par', sa.String(length=64), nullable=True),
    sa.Column('reserve_jusqu_a', sa.DateTime(), nullable=True),
    sa.Column('derniere_erreur', sa.String(length=300), nullable=True),
    sa.Column('cree_le', sa.DateTime(), nullable=False),
    sa.Column('maj_le', sa.DateTime(), nullable=False),
    sa.CheckConstraint("statut IN ('resumes', 'enrichissement', 'termine', 'reconnexion')", name=op.f('ck_strava_sync_statut_valide')),
    sa.ForeignKeyConstraint(['user_id'], ['user.id'], name=op.f('fk_strava_sync_user_id_user'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', name=op.f('pk_strava_sync'))
    )
    op.create_index('ix_strava_sync_a_traiter', 'strava_sync', ['statut', 'reserve_jusqu_a'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_strava_sync_a_traiter', table_name='strava_sync')
    op.drop_table('strava_sync')
