"""Que se passe-t-il si un coureur suit le coach tous les jours, pendant des semaines ?

Coureurs simulés, de 2 à 6 sorties et de 12 à 70 km par semaine, avec ou sans course visée (5 km au
marathon). Chacun a 10 semaines d'historique irrégulier, puis fait exactement ce que le coach propose.
On compte les propositions qui enfreindraient une règle de prudence.

Lancement, depuis la racine du dépôt : ``python docs/mesures/coach_prochaine_seance.py``.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np

RACINE = Path(__file__).resolve().parents[2]
COUREURS = 300
DEBUT = date(2026, 1, 5)
# type : (part de la réserve cardiaque, part du temps en zones 4 et 5)
EFFORT = {"easy": (0.62, 0.0), "long": (0.65, 0.02), "intervals": (0.76, 0.45), "race": (0.88, 0.95)}


def _seance(i: int, jour: date, type_: str, km: float, allure_min: float):
    from services.coach.carnet import Seance
    from services.coach.indicateurs import trimp

    reserve, intense = EFFORT[type_]
    duree, fc = km * allure_min, 50 + reserve * 140
    zones = (0.0, duree * (1 - intense), 0.0, duree * intense, 0.0)
    return Seance(i, datetime.combine(jour, datetime.min.time()), "Run", type_, type_, duree, km, 0.0, fc, fc + 10, zones, None, None,
                  trimp(duree, fc, 50, 190))


def _historique(rng, sorties: int, volume: float, facile: float) -> list:
    seances, i = [], 0
    for semaine in range(10):
        jours = sorted(rng.choice(7, sorties, replace=False))
        parts = rng.dirichlet(np.full(sorties, 8.0)) * volume * rng.uniform(0.75, 1.2)
        for n, j in enumerate(jours):
            type_ = "long" if parts[n] == parts.max() else "intervals" if n == 0 and sorties > 2 else "easy"
            seances.append(_seance(i, DEBUT + timedelta(days=int(7 * semaine + j)), type_, float(parts[n]), facile))
            i += 1
    seances.append(_seance(i, DEBUT + timedelta(days=20), "race", 10.0, facile * 0.78))
    return sorted(seances, key=lambda s: s.debut)


def simuler(coureurs: int = COUREURS, graine: int = 2026) -> dict:
    from services.coach.carnet import Carnet, CourseVisee
    from services.coach.indicateurs import charge_quotidienne, forme
    from services.coach.prochaine import est_dure, proposer

    rng = np.random.default_rng(graine)
    propositions, infractions, types, fraicheurs, km_types = 0, Counter(), Counter(), [], Counter()
    evolution = []
    for _ in range(coureurs):
        sorties, facile = int(rng.integers(2, 7)), float(rng.uniform(4.8, 7.0))
        volume = float(sorties * rng.uniform(6, 12))
        seances, jour = _historique(rng, sorties, volume, facile), DEBUT + timedelta(days=69)
        course = None
        if rng.random() < 0.7:
            km = float(rng.choice([5.0, 10.0, 21.0975, 42.195]))
            course = CourseVisee("Course", jour + timedelta(days=int(rng.integers(21, 100))), km)
        fin = course.jour if course else jour + timedelta(days=84)
        depart, suite = jour, 0
        while jour < fin:
            p = proposer(Carnet(tuple(seances), jour, course))
            jour += timedelta(days=1)
            propositions += 1
            types[p.type] += 1
            suite = 0 if p.type == "repos" else suite + 1
            infractions["plus de 7 jours sans repos"] += suite > 7
            if p.type == "repos":
                continue
            if p.type == "course":
                f = forme(charge_quotidienne(seances, seances[0].jour, jour))[-1]
                fraicheurs.append(f["fraicheur"])
                continue
            mois = [s.distance_km for s in seances if s.jour >= jour - timedelta(days=30)]
            infractions["sortie de plus de 110 % de la plus longue du mois"] += bool(mois) and p.km > 1.1 * max(mois) + 1e-6
            nouvelle = _seance(len(seances) + 1, jour, {"facile": "easy", "longue": "long", "qualite": "intervals"}[p.type], p.km, facile)
            infractions["deux jours durs de suite"] += est_dure(nouvelle) and any(est_dure(s) for s in seances if s.jour == jour - timedelta(days=1))
            seances.append(nouvelle)
            km_types[p.type] += p.km
            f = forme(charge_quotidienne(seances, seances[0].jour, jour))[-1]
            infractions["charge à plus de 1,5 fois l'habitude"] += (f["ratio"] or 0) > 1.5
        if not course:
            dernieres = sum(s.distance_km for s in seances if s.jour > fin - timedelta(days=28)) / 4
            avant = sum(s.distance_km for s in seances if depart - timedelta(days=28) < s.jour <= depart) / 4
            evolution.append(100 * (dernieres / avant - 1))
    noms = ("sortie de plus de 110 % de la plus longue du mois", "deux jours durs de suite", "charge à plus de 1,5 fois l'habitude",
            "plus de 7 jours sans repos")
    total_km = sum(km_types.values())
    return {
        "coureurs": coureurs, "propositions": propositions, "infractions": {n: int(infractions[n]) for n in noms},
        "types_pct": {t: round(100 * n / propositions, 1) for t, n in types.most_common()},
        "kilometres_faciles_pct": round(100 * (km_types["facile"] + km_types["longue"]) / total_km, 1),
        "courses_preparees": len(fraicheurs),
        "frais_le_jour_de_la_course_pct": round(100 * float(np.mean([f > 0 for f in fraicheurs])), 1),
        "fraicheur_mediane_le_jour_de_la_course": round(float(np.median(fraicheurs)), 1),
        "evolution_mediane_du_volume_en_12_semaines_sans_course_pct": round(float(np.median(evolution)), 1),
    }


if __name__ == "__main__":
    sys.path.insert(0, str(RACINE / "api"))
    sortie = Path(__file__).with_suffix(".json")
    sortie.write_text(json.dumps(simuler(), ensure_ascii=False, indent=2) + "\n")
    print(sortie.read_text())
