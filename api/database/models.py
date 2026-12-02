from .chiffrement import TexteChiffre
from .extensions import db
from datetime import datetime

# Table pour lier les membres aux clubs
club_membership = db.Table('club_membership',
    db.Column('user_id', db.Integer, db.ForeignKey('user.id', ondelete='CASCADE'), primary_key=True),
    db.Column('club_id', db.Integer, db.ForeignKey('club.id', ondelete='CASCADE'), primary_key=True),
    db.Column('joined_at', db.DateTime, default=datetime.utcnow)
)

# Table pour lier les membres aux équipes
team_membership = db.Table('team_membership',
    db.Column('user_id', db.Integer, db.ForeignKey('user.id', ondelete='CASCADE'), primary_key=True),
    db.Column('team_id', db.Integer, db.ForeignKey('team.id', ondelete='CASCADE'), primary_key=True),
    db.Column('joined_at', db.DateTime, default=datetime.utcnow)
)

# Table pour les utilisateurs
class User(db.Model):
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    username = db.Column(db.String(80), unique=True, nullable=False)
    first_name = db.Column(db.String(80))
    last_name = db.Column(db.String(80))
    password_hash = db.Column(db.String(200), nullable=False)
    is_2fa_enabled = db.Column(db.Boolean, default=False)
    two_fa_secret = db.Column(db.String(100))
    photo = db.Column(db.LargeBinary)
    is_admin = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    is_strava_connected = db.Column(db.Boolean, default=False)
    strava_id = db.Column(db.BigInteger, unique=True)
    # Jetons Strava chiffrés au repos (Fernet, clés dans STRAVA_TOKEN_KEYS) : l'application
    # lit et écrit du clair, la base ne contient que du chiffré. Voir database/chiffrement.py.
    strava_access_token = db.Column(TexteChiffre())
    strava_expires_at = db.Column(db.BigInteger)  # epoch d'expiration du jeton (64 bits : au-delà de 2038)
    strava_refresh_token = db.Column(TexteChiffre())
    email = db.Column(db.String(120), unique=True, nullable=False)
    
    # Champs pour le reset de mot de passe
    reset_token = db.Column(db.String(100), nullable=True)
    reset_token_expiration = db.Column(db.DateTime, nullable=True)
    
    # Relations d'administration
    managed_clubs = db.relationship('Club', backref='admin', lazy=True)

    # Relations d'adhésion (Many-to-Many)
    clubs = db.relationship('Club', secondary=club_membership, backref=db.backref('members', lazy='dynamic'))
    teams = db.relationship('Team', secondary=team_membership, backref=db.backref('members', lazy='dynamic'))

    # Profil sportif (objectifs, FC, course visée) : une ligne par utilisateur
    sport_profile = db.relationship('SportProfile', uselist=False, backref='user', cascade='all, delete-orphan')
    # Suivi de l'import d'historique Strava (une ligne par athlète connecté)
    strava_sync = db.relationship('StravaSync', uselist=False, backref='user', cascade='all, delete-orphan')


class SportProfile(db.Model):
    """Profil sportif saisi par l'utilisateur, stocké en JSON validé (voir services/sport_profile.py).

    Table séparée plutôt que colonnes sur User : le contenu JSON peut évoluer librement
    sans migration de schéma.
    """
    user_id = db.Column(db.Integer, db.ForeignKey('user.id', ondelete='CASCADE'), primary_key=True)
    data = db.Column(db.Text, nullable=False)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
class Club(db.Model):
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    name = db.Column(db.String(100), nullable=False, unique=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    code= db.Column(db.String(10), unique=True, nullable=False)
    photo= db.Column(db.LargeBinary)
    is_private = db.Column(db.Boolean, default=False)
    password_hash = db.Column(db.String(200))
    
    # L'admin (créateur) du club
    admin_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)

    # Relation One-to-Many vers les équipes
    teams = db.relationship(
        'Team',
        backref=db.backref('club', passive_deletes=True),
        lazy=True,
        cascade='all, delete-orphan',
        passive_deletes=True
    )


class Team(db.Model):
    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    name = db.Column(db.String(100), nullable=False)
    color = db.Column(db.String(50))
    photo= db.Column(db.LargeBinary)
    # L'ID du club parent
    club_id = db.Column(db.Integer, db.ForeignKey('club.id', ondelete='CASCADE'), nullable=False)
    
    # Contrainte d'unicité : un club ne peut pas avoir deux équipes avec le même nom
    __table_args__ = (db.UniqueConstraint('name', 'club_id', name='unique_team_name_per_club'),)


class StravaSync(db.Model):
    """Import d'historique Strava d'un athlète : la ligne est à la fois l'état et la tâche (ADR 0010).

    Un worker *réserve* la ligne pour une durée limitée (``reserve_par``, ``reserve_jusqu_a``),
    avance page par page en enregistrant sa position, puis la libère. Si le worker s'arrête,
    la réservation expire et un autre reprend exactement au même curseur.

    Phases (``statut``) :
      - ``resumes`` : résumés de tout l'historique, de la plus ancienne activité à la plus récente ;
      - ``enrichissement`` : zones cardio des 26 dernières semaines, de la plus récente à la plus ancienne ;
      - ``termine`` : rien à faire (les nouvelles séances arrivent par webhook, étape M4) ;
      - ``reconnexion`` : Strava refuse les jetons, l'utilisateur doit reconnecter son compte.
    """

    __tablename__ = 'strava_sync'
    STATUTS = ('resumes', 'enrichissement', 'termine', 'reconnexion')

    user_id = db.Column(db.Integer, db.ForeignKey('user.id', ondelete='CASCADE'), primary_key=True)
    statut = db.Column(db.String(20), nullable=False, default='resumes')
    # Date de début (epoch) de la dernière activité importée : la page suivante commence après
    curseur_resumes = db.Column(db.BigInteger, nullable=False, default=0)
    # Date de début (epoch) de la dernière activité enrichie : on remonte le temps à partir d'ici
    curseur_enrichissement = db.Column(db.BigInteger)
    activites_importees = db.Column(db.Integer, nullable=False, default=0)
    activites_enrichies = db.Column(db.Integer, nullable=False, default=0)
    reserve_par = db.Column(db.String(64))
    reserve_jusqu_a = db.Column(db.DateTime)
    derniere_erreur = db.Column(db.String(300))
    cree_le = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)
    maj_le = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    __table_args__ = (
        db.CheckConstraint(
            "statut IN ('resumes', 'enrichissement', 'termine', 'reconnexion')", name='statut_valide'
        ),
        # La réservation cherche une ligne à traiter par statut et fin de réservation
        db.Index('ix_strava_sync_a_traiter', 'statut', 'reserve_jusqu_a'),
    )
