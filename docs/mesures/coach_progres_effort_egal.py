"""Fiabilité de la mesure de progrès à effort égal, sur des coureurs simulés dont le progrès est connu.

Dans chaque simulation, la fréquence cardiaque dépend de l'allure, du dénivelé et du hasard, plus le
progrès choisi. Les sorties récentes sont aussi plus LENTES : une comparaison brute s'y trompe.

Lancement, depuis la racine du dépôt : ``python docs/mesures/coach_progres_effort_egal.py``.
"""

from __future__ import annotations

import json
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np

RACINE = Path(__file__).resolve().parents[2]
SIMULATIONS = 1000


def coureur(rng, progres_bpm: float, n: int = 60, ralentissement: float = 0.4) -> tuple[list[dict], list[dict]]:
    """Séances (contrat fct_activities) d'une période ancienne et d'une période récente."""
    periodes = []
    for debut, effet, lent in ((date(2025, 1, 1), 0.0, 0.0), (date(2026, 1, 1), progres_bpm, ralentissement)):
        km = rng.uniform(6, 18, n)
        allure = 5.0 + 0.04 * km + lent + rng.normal(0, 0.35, n)
        montee = rng.uniform(0, 15, n)
        fc = 150 - 14 * (allure - 5.5) + 0.4 * montee + rng.normal(0, 4, n) + effet
        periodes.append([{
            "activity_id": int(debut.year * 1000 + i), "start_date_local": f"{debut + timedelta(days=5 * i)}T08:00", "sport_type": "Run",
            "workout_type": "easy", "moving_time_min": float(km[i] * allure[i]), "distance_km": float(km[i]),
            "elevation_gain_m": float(km[i] * montee[i]), "avg_hr": float(fc[i])} for i in range(n)])
    return periodes[0], periodes[1]


def essai(progres_bpm: float, simulations: int = SIMULATIONS, graine: int = 2026) -> dict:
    from services.coach.carnet import Carnet
    from services.coach.progres import mesurer

    rng = np.random.default_rng(graine)
    lire = lambda s: list(Carnet.depuis_contrat(s, 50, 190, date(2026, 12, 31)).seances)  # noqa: E731
    r = [mesurer(*map(lire, coureur(rng, progres_bpm))) for _ in range(simulations)]
    return {
        "progres_reel_bpm": progres_bpm,
        "ecart_brut_moyen": round(float(np.mean([p.ecart_brut_fc for p in r])), 2),
        "ecart_effort_egal_moyen": round(float(np.mean([p.ecart_fc for p in r])), 2),
        "intervalles_contenant_la_verite_pct": round(100 * float(np.mean([p.ic_fc[0] <= progres_bpm <= p.ic_fc[1] for p in r])), 1),
        "verdicts_pct": {v: round(100 * sum(p.verdict == v for p in r) / len(r), 1) for v in ("progrès", "non concluant", "recul")},
        "paires_moyennes": round(float(np.mean([len(p.paires) for p in r])), 1),
    }


if __name__ == "__main__":
    sys.path.insert(0, str(RACINE / "api"))
    resultat = {"simulations_par_cas": SIMULATIONS, "sorties_recentes_plus_lentes_de_min_km": 0.4,
                "cas": [essai(p) for p in (0.0, -2.0, -4.0, 3.0)]}
    sortie = Path(__file__).with_suffix(".json")
    sortie.write_text(json.dumps(resultat, ensure_ascii=False, indent=2) + "\n")
    print(sortie.read_text())
