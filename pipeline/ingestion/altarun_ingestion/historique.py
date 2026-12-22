"""Import d'historique d'un athlète, phase par phase (ADR 0008 et 0010).

Règle d'or : **écrire d'abord, avancer ensuite**. Les lignes brutes d'une page sont écrites
avant que le curseur soit enregistré dans l'API. Un arrêt entre les deux fait au pire
réimporter la page (doublons exacts, éliminés par dbt), jamais sauter une activité.

Phase ``resumes`` : pages de 200 résumés, de la plus ancienne activité à la plus récente
(``after`` = curseur). Phase ``enrichissement`` : zones cardio des N dernières semaines,
de la plus récente à la plus ancienne (``before`` = curseur), uniquement pour les activités
enregistrées avec un cardio (``has_heartrate``) : les autres n'ont pas de zones.

Un worker rend la tâche au bout de ``budget_s`` pour que tous les athlètes avancent en
parallèle, et dès que le quota de sa priorité est atteint.
"""

from __future__ import annotations

import contextlib
import logging
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from . import api as api_mod
from . import strava as strava_mod
from .brut import ligne, nouvel_ingestion_id

log = logging.getLogger("altarun.ingestion.historique")
APPLICATION_INACTIVE = "application_inactive"  # code lu par l'API (services/strava_sync.py)
ATTENTE_APPLICATION_INACTIVE_S = 900.0

PAGE_RESUMES = 200
PAGE_ENRICHISSEMENT = 50
LOT_ENRICHISSEMENT = 10  # zones écrites et curseur avancé toutes les 10 activités


@dataclass
class Resultat:
    """Ce que le worker doit faire ensuite."""

    attente_s: float = 0.0  # > 0 : quota atteint ou erreur passagère, patienter avant la tâche suivante
    pages: int = 0
    lignes: int = 0


def epoch(date_iso: str) -> int:
    return int(datetime.fromisoformat(date_iso.replace("Z", "+00:00")).timestamp())


class TacheInterrompue(Exception):
    """Fin anticipée propre : quota, budget de temps ou arrêt demandé."""

    def __init__(self, attente_s: float = 0.0):
        super().__init__()
        self.attente_s = attente_s


class ImportHistorique:
    def __init__(self, api, strava, limiteur, ecrivain, *, worker_id: str, semaines_enrichies: int = 26,
                 duree_reservation_s: int = 300, budget_s: float = 120, horloge=time.time, arret=None):
        self.api, self.strava, self.limiteur, self.ecrivain = api, strava, limiteur, ecrivain
        self.worker_id = worker_id
        self.semaines = semaines_enrichies
        self.duree_reservation_s = duree_reservation_s
        self.budget_s = budget_s
        self.horloge = horloge
        self.arret = arret  # threading.Event : arrêt propre demandé (SIGTERM)

    # --- outils -------------------------------------------------------------------------

    def _appel(self, priorite: str, fonction, *args, **kw):
        """Un appel Strava, après accord du limiteur ; recale le limiteur sur la réponse."""
        decision = self.limiteur.acquerir(priorite)
        if not decision.autorise:
            raise TacheInterrompue(decision.attente_s)
        try:
            return fonction(*args, **kw)
        finally:
            u = self.strava.dernier_usage
            if u is not None:
                self.limiteur.recaler(u.quinze_min, u.jour)

    def _verifier_arret(self) -> None:
        if self.arret is not None and self.arret.is_set():
            raise TacheInterrompue(0.0)

    def _verifier_budget(self, debut: float) -> None:
        """Appelé APRÈS chaque page : une réservation fait toujours avancer l'import d'au moins
        une page, même avec un budget très court (sinon les workers se passeraient la tâche
        sans jamais progresser)."""
        self._verifier_arret()
        if self.horloge() - debut > self.budget_s:
            raise TacheInterrompue(0.0)  # on rend la main pour que les autres athlètes avancent

    def _avancer(self, athlete: int, **donnees) -> dict:
        return self.api.avancer(athlete, self.worker_id, prolonger_s=self.duree_reservation_s, erreur=None, **donnees)

    # --- point d'entrée -------------------------------------------------------------------

    def traiter(self, tache: dict) -> Resultat:
        athlete = tache["athlete_id"]
        res = Resultat()
        debut = self.horloge()
        try:
            jeton = self.api.jeton(athlete)
            statut = tache["statut"]
            if statut == "resumes":
                statut = self._resumes(athlete, jeton, tache, res, debut)
            if statut == "enrichissement":
                self._enrichissement(athlete, jeton, tache, res, debut)
            self.api.avancer(athlete, self.worker_id, liberer=True, erreur=None)
        except TacheInterrompue as e:
            res.attente_s = e.attente_s
            self._liberer(athlete)
        except api_mod.ReservationPerdue:
            log.warning("athlete=%s réservation perdue : tâche abandonnée", athlete)
        except (api_mod.ReconnexionNecessaire, strava_mod.AccesRefuse) as e:
            log.warning("athlete=%s accès Strava refusé : reconnexion nécessaire (%s)", athlete, e)
            self._liberer(athlete, statut="reconnexion", erreur=str(e)[:300])
        except strava_mod.ApplicationInactive:
            # Toute l'application est suspendue : l'import reste en place et reprendra tout seul
            log.error("Strava a désactivé l'application : voir https://www.strava.com/settings/api")
            res.attente_s = ATTENTE_APPLICATION_INACTIVE_S
            self._liberer(athlete, erreur=APPLICATION_INACTIVE)
        except strava_mod.QuotaStravaDepasse:
            self.limiteur.epuiser_fenetre()
            res.attente_s = 60.0
            self._liberer(athlete, erreur="Quota Strava dépassé (429)")
        except (strava_mod.StravaErreur, api_mod.ApiErreur) as e:
            res.attente_s = 30.0
            self._liberer(athlete, erreur=str(e)[:300])
        log.info("athlete=%s pages=%d lignes=%d attente=%.0fs", athlete, res.pages, res.lignes, res.attente_s)
        return res

    def _liberer(self, athlete: int, **donnees) -> None:
        # En cas d'échec, la réservation expirera d'elle-même
        with contextlib.suppress(api_mod.ReservationPerdue, api_mod.ApiErreur):
            self.api.avancer(athlete, self.worker_id, liberer=True, **donnees)

    # --- phase 1 : résumés --------------------------------------------------------------------

    def _resumes(self, athlete: int, jeton: str, tache: dict, res: Resultat, debut: float) -> str:
        curseur = int(tache["curseur_resumes"])
        vus: set[int] = set()  # activités déjà écrites qui partagent la seconde du curseur
        while True:
            self._verifier_arret()
            # ``after`` est strict : on repart une seconde avant le curseur pour ne jamais perdre
            # une activité qui partagerait la seconde de la dernière importée (doublon exact sinon)
            page = self._appel("historique", self.strava.activites, jeton,
                               apres=max(curseur - 1, 0), par_page=PAGE_RESUMES)
            lot = nouvel_ingestion_id()
            maintenant = datetime.now(timezone.utc)
            nouvelles = [a for a in page if a["id"] not in vus]
            if nouvelles:
                self.ecrivain.ecrire([
                    ligne(athlete_id=athlete, activity_id=a["id"], version_kind="summary", source="historique",
                          payload=a, fetched_at=maintenant, ingestion_id=lot)
                    for a in nouvelles
                ])
            res.pages += 1
            res.lignes += len(nouvelles)
            if page:
                dernier = max(epoch(a["start_date"]) for a in page)
                deja = vus if dernier == curseur else set()
                vus = deja | {a["id"] for a in page if epoch(a["start_date"]) == dernier}
                curseur = max(curseur, dernier)
            if len(page) < PAGE_RESUMES:
                # Dernière page : l'enrichissement part du moment présent et remonte le temps
                self._avancer(athlete, curseur_resumes=curseur, ajout_importees=len(nouvelles),
                              statut="enrichissement", curseur_enrichissement=int(self.horloge()) + 1)
                tache["curseur_enrichissement"] = int(self.horloge()) + 1
                return "enrichissement"
            self._avancer(athlete, curseur_resumes=curseur, ajout_importees=len(nouvelles))
            self._verifier_budget(debut)

    # --- phase 2 : zones cardio récentes ----------------------------------------------------

    def _enrichissement(self, athlete: int, jeton: str, tache: dict, res: Resultat, debut: float) -> None:
        curseur = int(tache.get("curseur_enrichissement") or self.horloge())
        limite = int(self.horloge()) - self.semaines * 7 * 86400
        while True:
            self._verifier_arret()
            page = self._appel("enrichissement", self.strava.activites, jeton, avant=curseur, par_page=PAGE_ENRICHISSEMENT)
            res.pages += 1
            recentes = [a for a in page if epoch(a["start_date"]) >= limite]
            for i in range(0, len(recentes), LOT_ENRICHISSEMENT):
                curseur = self._enrichir_lot(athlete, jeton, recentes[i:i + LOT_ENRICHISSEMENT], curseur, res, debut)
            if len(recentes) < len(page) or len(page) < PAGE_ENRICHISSEMENT:
                self._avancer(athlete, curseur_enrichissement=curseur, statut="termine")
                return

    def _enrichir_lot(self, athlete, jeton, lot_activites, curseur, res, debut) -> int:
        lignes, enrichies, nouveau_curseur = [], 0, curseur
        lot = nouvel_ingestion_id()
        try:
            for a in lot_activites:
                if a.get("has_heartrate"):
                    try:
                        zones = self._appel("enrichissement", self.strava.zones, jeton, a["id"])
                    except strava_mod.ActiviteIntrouvable:
                        zones = None  # supprimée ou devenue privée entre-temps : rien à enrichir
                    if zones is not None:
                        lignes.append(ligne(athlete_id=athlete, activity_id=a["id"], version_kind="zones",
                                            source="enrichissement", payload=zones, ingestion_id=lot))
                        enrichies += 1
                nouveau_curseur = epoch(a["start_date"])
        finally:
            # Même interrompu (quota), ce qui a été récupéré est écrit puis le curseur avance
            if lignes:
                self.ecrivain.ecrire(lignes)
                res.lignes += len(lignes)
            if nouveau_curseur != curseur:
                self._avancer(athlete, curseur_enrichissement=nouveau_curseur, ajout_enrichies=enrichies)
        self._verifier_budget(debut)
        return nouveau_curseur
