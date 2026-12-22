"""Import d'historique Strava : création, réservation et avancement des tâches (ADR 0010).

La ligne ``strava_sync`` d'un athlète est à la fois son état d'import et la tâche à
exécuter. Les workers la *réservent* pour une durée limitée :

- ``SELECT … FOR UPDATE SKIP LOCKED`` : deux workers qui réservent en même temps
  obtiennent deux athlètes différents, sans s'attendre ;
- une réservation expirée (worker arrêté) est reprise par un autre, au même curseur ;
- un worker dont la réservation a expiré ne peut plus écrire : sa progression est refusée.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from database.extensions import db
from database.models import StravaSync, User
from sqlalchemy import or_, select

PHASES_ACTIVES = ("resumes", "enrichissement")
DUREE_MIN_S, DUREE_MAX_S = 30, 900
APPLICATION_INACTIVE = "application_inactive"  # erreur posée par les workers


class SyncErreur(Exception):
    status = 400

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class AthleteInconnu(SyncErreur):
    status = 404


class ReservationPerdue(SyncErreur):
    """La réservation a expiré ou appartient à un autre worker : il faut abandonner cette tâche."""

    status = 409


def maintenant() -> datetime:
    return datetime.utcnow()


# --- cycle de vie, appelé par la connexion / déconnexion Strava -------------------------

def demarrer_import(user: User, ancien_strava_id: int | None) -> None:
    """À la connexion Strava : crée la tâche, la relance après une reconnexion,
    ou repart de zéro si c'est un autre compte Strava. Ne fait pas de commit."""
    sync = user.strava_sync
    if sync is None:
        user.strava_sync = StravaSync(statut="resumes", curseur_resumes=0)
    elif ancien_strava_id is not None and ancien_strava_id != user.strava_id:
        db.session.delete(sync)
        db.session.flush()
        user.strava_sync = StravaSync(statut="resumes", curseur_resumes=0)
    elif sync.statut == "reconnexion":
        # Même compte : on reprend là où l'import s'était arrêté
        sync.statut = "resumes"
        sync.derniere_erreur = None


def arreter_import(user: User) -> None:
    """À la déconnexion Strava : la tâche disparaît. Ne fait pas de commit."""
    if user.strava_sync is not None:
        db.session.delete(user.strava_sync)


def etat_public(user: User) -> dict | None:
    """Progression affichable à l'utilisateur (« import en cours »)."""
    s = user.strava_sync
    if s is None:
        return None
    return {
        "statut": s.statut,
        "activites_importees": s.activites_importees,
        "activites_enrichies": s.activites_enrichies,
        # Strava a suspendu l'application : l'utilisateur n'a rien à faire
        "suspendu": s.statut in PHASES_ACTIVES and s.derniere_erreur == APPLICATION_INACTIVE,
    }


# --- côté workers -----------------------------------------------------------------------

def _tache(sync: StravaSync, strava_id: int) -> dict:
    return {
        "athlete_id": strava_id,
        "statut": sync.statut,
        "curseur_resumes": sync.curseur_resumes,
        "curseur_enrichissement": sync.curseur_enrichissement,
        "activites_importees": sync.activites_importees,
        "activites_enrichies": sync.activites_enrichies,
        "reserve_jusqu_a": sync.reserve_jusqu_a.isoformat() + "Z" if sync.reserve_jusqu_a else None,
    }


def reserver(worker: str, duree_s: int, phases: list[str] | None = None) -> dict | None:
    """Réserve la tâche la plus anciennement mise à jour parmi ``phases``. ``None`` s'il n'y en a pas."""
    if not worker or len(worker) > 64:
        raise SyncErreur("Identifiant de worker requis (64 caractères maximum)")
    if not DUREE_MIN_S <= int(duree_s) <= DUREE_MAX_S:
        raise SyncErreur(f"Durée de réservation entre {DUREE_MIN_S} et {DUREE_MAX_S} s")
    phases = phases or list(PHASES_ACTIVES)
    if any(p not in PHASES_ACTIVES for p in phases):
        raise SyncErreur(f"Phases possibles : {', '.join(PHASES_ACTIVES)}")

    now = maintenant()
    row = db.session.execute(
        select(StravaSync, User.strava_id)
        .join(User, User.id == StravaSync.user_id)
        .where(
            StravaSync.statut.in_(phases),
            User.is_strava_connected.is_(True),
            or_(StravaSync.reserve_jusqu_a.is_(None), StravaSync.reserve_jusqu_a < now),
        )
        .order_by(StravaSync.maj_le)
        .limit(1)
        .with_for_update(skip_locked=True, of=StravaSync)
    ).first()
    if row is None:
        db.session.commit()
        return None
    sync, strava_id = row
    sync.reserve_par = worker
    sync.reserve_jusqu_a = now + timedelta(seconds=int(duree_s))
    db.session.commit()
    return _tache(sync, strava_id)


def avancer(strava_id: int, worker: str, data: dict) -> dict:
    """Enregistre la progression d'une tâche réservée par ``worker``."""
    row = db.session.execute(
        select(StravaSync).join(User, User.id == StravaSync.user_id).where(User.strava_id == strava_id).with_for_update()
    ).scalar_one_or_none()
    if row is None:
        db.session.rollback()
        raise AthleteInconnu(f"Aucun import en cours pour l'athlète {strava_id}")
    if row.reserve_par != worker or row.reserve_jusqu_a is None or row.reserve_jusqu_a < maintenant():
        db.session.rollback()
        raise ReservationPerdue("Réservation expirée ou détenue par un autre worker : abandonner cette tâche")

    try:
        if "curseur_resumes" in data:
            c = int(data["curseur_resumes"])
            if c < row.curseur_resumes:
                raise SyncErreur("Le curseur des résumés ne peut pas reculer")
            row.curseur_resumes = c
        if "curseur_enrichissement" in data:
            c = int(data["curseur_enrichissement"])
            if row.curseur_enrichissement is not None and c > row.curseur_enrichissement:
                raise SyncErreur("Le curseur d'enrichissement ne peut qu'aller vers le passé")
            row.curseur_enrichissement = c
        row.activites_importees += max(0, int(data.get("ajout_importees", 0)))
        row.activites_enrichies += max(0, int(data.get("ajout_enrichies", 0)))
        if "statut" in data:
            if data["statut"] not in StravaSync.STATUTS:
                raise SyncErreur(f"Statut inconnu : {data['statut']}")
            row.statut = data["statut"]
        if "erreur" in data:
            row.derniere_erreur = (str(data["erreur"])[:300]) if data["erreur"] else None
        if data.get("prolonger_s"):
            row.reserve_jusqu_a = maintenant() + timedelta(seconds=min(int(data["prolonger_s"]), DUREE_MAX_S))
        if data.get("liberer"):
            row.reserve_par = None
            row.reserve_jusqu_a = None
    except (TypeError, ValueError):
        db.session.rollback()
        raise SyncErreur("Valeurs numériques attendues pour les curseurs et compteurs") from None
    except SyncErreur:
        db.session.rollback()
        raise
    row.maj_le = maintenant()
    db.session.commit()
    return _tache(row, strava_id)
