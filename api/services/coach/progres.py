"""Progrès à effort égal : le cœur travaille-t-il moins qu'avant pour la même séance ?

Comparer deux moyennes brutes trompe : si les sorties récentes sont plus lentes, le cœur bat moins
vite sans qu'il y ait de progrès. On apparie donc chaque séance récente avec une ancienne séance
**semblable** (distance de Mahalanobis, même type), puis on étudie les écarts au sein des paires.

- Appariement sans remise, des paires les plus proches aux plus lointaines, jusqu'à un écart maximal :
  une séance ne sert qu'une fois, les paires restent donc indépendantes entre elles.
- Écart moyen avec son intervalle de confiance à 95 % (Student sur les différences).
- Si l'intervalle contient 0, on ne conclut pas : le hasard suffit à expliquer l'écart.

Limite à garder en tête : la chaleur, la fatigue ou un changement de capteur modifient aussi le cardio.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from services.coach.carnet import Seance
from services.coach.semblables import MINIMUM, precision, vecteur

ECART_MAX = 0.5  # un cinquième environ de l'écart entre deux séances prises au hasard (√6 pour 3 grandeurs)
PAIRES_MIN = 6


@dataclass(frozen=True)
class Progres:
    paires: list[tuple[Seance, Seance, float]]  # (récente, ancienne, écart d'effort), des plus proches aux moins proches
    ecart_fc: float  # récente moins ancienne, en battements par minute
    ic_fc: tuple[float, float]
    ecart_brut_fc: float  # sans appariement, pour montrer ce que l'appariement corrige

    @property
    def verdict(self) -> str:
        bas, haut = self.ic_fc
        if haut < 0:
            return "progrès"
        return "recul" if bas > 0 else "non concluant"


def student_975(ddl: int) -> float:
    """Quantile à 97,5 % de la loi de Student (développement de Cornish-Fisher, exact au centième dès 5 ddl)."""
    z = 1.959963985
    return (z + (z**3 + z) / (4 * ddl) + (5 * z**5 + 16 * z**3 + 3 * z) / (96 * ddl**2)
            + (3 * z**7 + 19 * z**5 + 17 * z**3 - 15 * z) / (384 * ddl**3))


def intervalle(ecarts: list[float]) -> tuple[float, tuple[float, float]]:
    x = np.asarray(ecarts, dtype=float)
    moyenne = float(x.mean())
    marge = student_975(len(x) - 1) * float(x.std(ddof=1)) / math.sqrt(len(x))
    return moyenne, (moyenne - marge, moyenne + marge)


def efficience(s: Seance) -> float | None:
    """Mètres parcourus par battement de cœur : même formule que ``efficiency`` de metrics.js."""
    return s.distance_km * 1000 / s.duree_min / s.fc_moy if s.distance_km and s.fc_moy else None


def apparier(anciennes: list[Seance], recentes: list[Seance]) -> list[tuple[Seance, Seance, float]]:
    toutes = anciennes + recentes
    if len(toutes) < MINIMUM or not anciennes or not recentes:
        return []
    avec_denivele = any(s.denivele_m for s in toutes)
    x = np.array([vecteur(s, avec_denivele) for s in toutes])
    p = precision(x)
    a, r = x[:len(anciennes)], x[len(anciennes):]
    d = r[:, None, :] - a[None, :, :]
    distances = np.sqrt(np.maximum(0, np.einsum("rai,ij,raj->ra", d, p, d)))
    candidates = sorted((float(distances[i, j]), i, j) for i, j in zip(*np.nonzero(distances <= ECART_MAX), strict=True)
                        if recentes[i].type == anciennes[j].type)
    prises_r, prises_a, paires = set(), set(), []
    for ecart, i, j in candidates:
        if i not in prises_r and j not in prises_a:
            prises_r.add(i)
            prises_a.add(j)
            paires.append((recentes[i], anciennes[j], ecart))
    return paires


def mesurer(anciennes: list[Seance], recentes: list[Seance]) -> Progres | int:
    """Le progrès mesuré, ou le nombre de paires trouvées s'il y en a trop peu pour conclure."""
    anciennes = [s for s in anciennes if s.fc_moy and s.distance_km and s.duree_min > 0]
    recentes = [s for s in recentes if s.fc_moy and s.distance_km and s.duree_min > 0]
    paires = apparier(anciennes, recentes)
    if len(paires) < PAIRES_MIN:
        return len(paires)
    moyenne, ic = intervalle([r.fc_moy - a.fc_moy for r, a, _ in paires])
    brut = float(np.mean([s.fc_moy for s in recentes]) - np.mean([s.fc_moy for s in anciennes]))
    return Progres(paires, moyenne, ic, brut)
