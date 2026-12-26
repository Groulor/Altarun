"""« Est-ce que j'ai assez de temps pour préparer cette course ? »

On compare les semaines disponibles à celles qu'il faut pour amener, sans brûler les étapes, la sortie
la plus longue et le volume hebdomadaire au niveau conseillé pour la distance.

- **Sortie longue** : au plus 10 % de plus que la plus longue des 30 derniers jours. C'est le seuil au-delà
  duquel le risque de blessure augmente dans une cohorte de 5 200 coureurs (PMC12421110).
- **Volume** : 10 % par semaine, par prudence. C'est une convention d'entraîneur, pas un seuil démontré
  (PMC9528699).
- **Repères par distance** : ordres de grandeur pour un coureur amateur, à discuter avec un entraîneur.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import timedelta
from itertools import pairwise

from services.coach.carnet import Carnet

PROGRESSION = 1.10
SEMAINES_DE_RELACHE = 4  # une semaine sur quatre est plus légère : elle ne fait pas progresser
# distance (km) : (volume hebdomadaire, sortie longue, semaines d'affûtage)
REPERES = {5.0: (20, 8, 1), 10.0: (30, 12, 1), 21.0975: (40, 17, 2), 42.195: (55, 30, 3)}


@dataclass(frozen=True)
class Preparation:
    jours: int
    semaines_utiles: int
    affutage: int
    volume: float
    volume_vise: float
    longue: float
    longue_visee: float
    semaines_volume: int
    semaines_longue: int

    @property
    def semaines_necessaires(self) -> int:
        return max(self.semaines_volume, self.semaines_longue)

    @property
    def verdict(self) -> str:
        if self.semaines_necessaires == 0:
            return "oui"  # déjà au niveau : il ne reste qu'à l'entretenir
        marge = self.semaines_utiles - self.semaines_necessaires
        if marge >= 2:
            return "oui"
        return "juste" if marge >= 0 else "trop court"


def reperes(km: float) -> tuple[float, float, int]:
    """Repères pour une distance quelconque, interpolés sur le logarithme de la distance."""
    points = sorted(REPERES.items())
    if km <= points[0][0]:
        return points[0][1]
    for (d0, r0), (d1, r1) in pairwise(points):
        if km <= d1 * 1.01:  # 21,1 km est un semi, pas le début du marathon
            p = min(1.0, math.log(km / d0) / math.log(d1 / d0))
            return r0[0] + p * (r1[0] - r0[0]), r0[1] + p * (r1[1] - r0[1]), r1[2]
    raise ValueError("distance au-delà du marathon")


def semaines_pour(actuel: float, vise: float) -> int:
    """Semaines pour passer d'un niveau à l'autre à 10 % par semaine, relâches comprises."""
    if actuel >= vise:
        return 0
    utiles = math.ceil(math.log(vise / actuel) / math.log(PROGRESSION) - 1e-9)
    return utiles + (utiles - 1) // (SEMAINES_DE_RELACHE - 1)


def volume_et_longue(carnet: Carnet) -> tuple[float, float]:
    """Volume hebdomadaire moyen des 28 derniers jours et plus longue sortie des 30 derniers jours."""
    fin = carnet.aujourd_hui
    volume = sum(s.distance_km or 0 for s in carnet.entre(fin - timedelta(days=27), fin, "Run")) / 4
    longue = max((s.distance_km or 0 for s in carnet.entre(fin - timedelta(days=29), fin, "Run")), default=0.0)
    return volume, longue


def evaluer(carnet: Carnet, km: float, jours: int) -> Preparation:
    volume, longue = volume_et_longue(carnet)
    volume_vise, longue_visee, affutage = reperes(km)
    return Preparation(
        jours, max(0, jours // 7 - affutage), affutage, volume, volume_vise, longue, longue_visee,
        # Un coureur à l'arrêt repart de 8 km par semaine et de sorties de 3 km
        semaines_pour(max(volume, 8.0), volume_vise), semaines_pour(max(longue, 3.0), longue_visee),
    )
