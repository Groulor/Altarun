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
    strava_expires_at = db.Column(db.Integer) # Timestamp d'expiration du token d'accès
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

