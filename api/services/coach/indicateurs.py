"""Indicateurs d'entraînement côté serveur, mêmes formules que ``metrics.js`` (ADR 0005).

``tests/api/test_coach_parite.py`` compare les deux implémentations sur le jeu de démo.
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import date, timedelta

CONSTANTE_FORME_J, CONSTANTE_FATIGUE_J = 42, 7


def trimp(duree_min: float, fc_moy: float | None, fc_repos: float, fc_max: float) -> float:
    """TRIMP de Banister (1991). Sans fréquence cardiaque, la charge est inconnue et comptée à 0."""
    if fc_moy is None or fc_max <= fc_repos:
        return 0.0
    reserve = max(0.0, min(1.0, (fc_moy - fc_repos) / (fc_max - fc_repos)))
    return duree_min * reserve * 0.64 * math.exp(1.92 * reserve)


def charge_quotidienne(seances, debut: date, fin: date) -> list[tuple[date, float]]:
    """Charge de chaque jour, 0 compris. ``seances`` : objets avec ``jour`` et ``charge``."""
    par_jour: dict[date, float] = defaultdict(float)
    for s in seances:
        par_jour[s.jour] += s.charge
    return [(j, par_jour.get(j, 0.0)) for j in (debut + timedelta(n) for n in range((fin - debut).days + 1))]


def forme(quotidien: list[tuple[date, float]]) -> list[dict]:
    """Forme de fond (CTL, 42 j), fatigue (ATL, 7 j), fraîcheur (CTL - ATL) et ratio 7 j / 28 j."""
    k_forme, k_fatigue = 1 - math.exp(-1 / CONSTANTE_FORME_J), 1 - math.exp(-1 / CONSTANTE_FATIGUE_J)
    ctl = atl = 0.0
    charges = [c for _, c in quotidien]
    sortie = []
    for i, (jour, charge) in enumerate(quotidien):
        ctl += (charge - ctl) * k_forme
        atl += (charge - atl) * k_fatigue
        moy7 = sum(charges[max(0, i - 6):i + 1]) / 7
        moy28 = sum(charges[max(0, i - 27):i + 1]) / 28
        sortie.append({"jour": jour, "charge": charge, "forme": ctl, "fatigue": atl, "fraicheur": ctl - atl,
                       "ratio": moy7 / moy28 if moy28 > 0 else None})
    return sortie


def lire_ratio(ratio: float | None) -> str:
    if ratio is None:
        return "-"
    if ratio < 0.8:
        return "Sous-charge"
    if ratio <= 1.3:
        return "Zone optimale"
    return "Vigilance" if ratio <= 1.5 else "Risque de blessure"


def lire_fraicheur(fraicheur: float) -> str:
    if fraicheur > 5:
        return "Frais"
    if fraicheur >= -10:
        return "Équilibré"
    return "Zone productive" if fraicheur >= -30 else "Surcharge"
