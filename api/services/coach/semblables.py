"""Séances semblables : distance de Mahalanobis entre les efforts réalisés.

Chaque séance devient un vecteur construit à la main (distance, allure, dénivelé…). Une distance
euclidienne compterait deux fois les grandeurs liées entre elles (plus c'est long, plus c'est lent) ;
celle de Mahalanobis, d(u, v)² = (u - v)ᵀ Σ⁻¹ (u - v), en tient compte par la covariance Σ. Elle
équivaut à la distance euclidienne après blanchiment, et ne dépend pas des unités choisies.

La fréquence cardiaque n'entre PAS dans le vecteur : c'est ce qu'on veut comparer ensuite, à effort
égal (« même sortie, 8 battements de moins »).
"""

from __future__ import annotations

import math

import numpy as np

from services.coach.carnet import Seance

MINIMUM = 8  # en dessous, la covariance ne veut rien dire
RETRECISSEMENT = 0.05  # part de la covariance ramenée à sa diagonale : évite une matrice non inversible


def vecteur(s: Seance, avec_denivele: bool) -> list[float]:
    if not s.distance_km:
        return [math.log(s.duree_min)]
    # Logarithme : 5 et 10 km sont aussi éloignés que 10 et 20 km
    v = [math.log(s.distance_km), s.duree_min / s.distance_km]
    if avec_denivele:
        v.append((s.denivele_m or 0.0) / s.distance_km)
    return v


def _comparables(ref: Seance, seances) -> list[Seance]:
    """Même sport. Sans distance (tennis, escalade), même type de séance : la durée seule dit trop peu."""
    memes = [s for s in seances if s.sport == ref.sport and s.duree_min > 0 and bool(s.distance_km) == bool(ref.distance_km)]
    return memes if ref.distance_km else [s for s in memes if s.type == ref.type]


def precision(x: np.ndarray) -> np.ndarray:
    """Inverse de la covariance rétrécie. Une grandeur constante est ignorée."""
    cov = np.atleast_2d(np.cov(x, rowvar=False))
    cov = (1 - RETRECISSEMENT) * cov + RETRECISSEMENT * np.diag(np.diag(cov))
    utiles = np.diag(cov) > 1e-12
    p = np.zeros_like(cov)
    if utiles.any():
        p[np.ix_(utiles, utiles)] = np.linalg.inv(cov[np.ix_(utiles, utiles)])
    return p


def trouver_semblables(ref: Seance, seances, limite: int = 3) -> tuple[list[tuple[Seance, float]], float] | None:
    """Les séances les plus proches de ``ref`` avec leur distance, puis l'écart typique au hasard.

    Pour deux séances u et v tirées au hasard, E[d(u, v)²] = 2k avec k grandeurs indépendantes après
    blanchiment : √(2k) sert donc de repère pour juger une distance. ``None`` s'il y a trop peu de séances.
    """
    groupe = _comparables(ref, seances)
    if len(groupe) < MINIMUM:
        return None
    avec_denivele = any(s.denivele_m for s in groupe)
    x = np.array([vecteur(s, avec_denivele) for s in groupe])
    ecarts = x - np.array(vecteur(ref, avec_denivele))
    carres = np.einsum("ij,jk,ik->i", ecarts, precision(x), ecarts)
    # À distance égale, la plus récente d'abord
    ordre = sorted(range(len(groupe)), key=lambda i: (round(float(carres[i]), 12), -groupe[i].debut.timestamp()))
    proches = [i for i in ordre if groupe[i].id != ref.id][:limite]
    return [(groupe[i], math.sqrt(max(0.0, float(carres[i])))) for i in proches], math.sqrt(2 * x.shape[1])
