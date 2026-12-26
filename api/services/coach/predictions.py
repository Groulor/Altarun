"""Temps de course estimés, toujours sous forme de fourchette.

Formule de Riegel (T2 = T1 * (D2 / D1)^1,06) jusqu'au semi-marathon. Au-delà, elle est trop
optimiste : sur 2 303 coureurs amateurs, elle annonce au moins 10 minutes de moins que le temps réel
de marathon pour la moitié d'entre eux (Vickers et Vertosick, 2016, doi:10.1186/s13102-016-0052-y).
L'exposant passe donc à 1,12 après le semi. Même formule dans ``metrics.js`` (``raceTime``).

La fourchette est une hypothèse de travail, pas un intervalle de confiance : l'exposant varie d'un
coureur à l'autre, et le jour de la course (forme, météo, parcours) compte pour environ 2 %.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from services.coach.carnet import Carnet, Seance

SEMI_KM = 21.0975
EXPOSANT, EXPOSANT_LONG = 1.06, 1.12
MARGE_EXPOSANT, MARGE_EXPOSANT_LONG, MARGE_JOUR = 0.03, 0.06, 0.02
FENETRE_J = 365
DISTANCE_MIN, DISTANCE_MAX = 1.0, 42.195


@dataclass(frozen=True)
class Estimation:
    distance_km: float
    secondes: float
    bas: float
    haut: float
    reference: Seance
    en_course: bool  # référence courue en compétition, donc à fond


def _echelle(km: float, exposant: float, exposant_long: float) -> float:
    if km <= SEMI_KM:
        return km**exposant
    return SEMI_KM**exposant * (km / SEMI_KM) ** exposant_long


def temps(secondes: float, km_ref: float, km: float, exposant=EXPOSANT, exposant_long=EXPOSANT_LONG) -> float:
    return secondes * _echelle(km, exposant, exposant_long) / _echelle(km_ref, exposant, exposant_long)


def reference(carnet: Carnet, jour: date | None = None) -> tuple[Seance, bool] | None:
    """Meilleure performance de l'année, ramenée au semi : une course si possible, sinon une sortie d'au moins 5 km."""
    jour = jour or carnet.aujourd_hui
    sorties = [s for s in carnet.entre(jour - timedelta(days=FENETRE_J), jour, "Run") if (s.distance_km or 0) >= 4.9]
    courses = [s for s in sorties if s.type == "race"]
    choix = courses or sorties
    if not choix:
        return None
    return min(choix, key=lambda s: temps(s.duree_min * 60, s.distance_km, SEMI_KM)), bool(courses)


def estimer(carnet: Carnet, km: float, jour: date | None = None) -> Estimation | None:
    trouvee = reference(carnet, jour)
    if trouvee is None:
        return None
    ref, en_course = trouvee
    t = ref.duree_min * 60
    bornes = [temps(t, ref.distance_km, km, EXPOSANT + s * MARGE_EXPOSANT, EXPOSANT_LONG + s * MARGE_EXPOSANT_LONG) for s in (-1, 1)]
    return Estimation(km, temps(t, ref.distance_km, km), min(bornes) * (1 - MARGE_JOUR), max(bornes) * (1 + MARGE_JOUR), ref, en_course)


def erreurs_passees(carnet: Carnet) -> list[dict]:
    """Chaque course passée, comparée à ce qu'on aurait prédit la veille avec les courses d'avant."""
    lignes = []
    for s in carnet.seances:
        if s.sport != "Run" or s.type != "race" or not s.distance_km or not DISTANCE_MIN <= s.distance_km <= DISTANCE_MAX:
            continue
        e = estimer(carnet, s.distance_km, s.jour - timedelta(days=1))
        if e and e.en_course:
            reel = s.duree_min * 60
            lignes.append({"seance": s, "prevu": e.secondes, "reel": reel, "erreur_pct": 100 * (e.secondes - reel) / reel,
                           "dans_la_fourchette": e.bas <= reel <= e.haut})
    return lignes
