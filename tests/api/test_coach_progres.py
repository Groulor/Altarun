"""Progrès à effort égal : la méthode retrouve un progrès connu et n'en invente pas."""

from __future__ import annotations

import importlib.util
import json

import pytest

from tests.conftest import FRONTEND_DIR

MESURE = FRONTEND_DIR.parent / "docs" / "mesures" / "coach_progres_effort_egal.py"


@pytest.fixture
def progres(api_app):
    from services.coach import progres

    return progres


@pytest.fixture
def mesure(progres):
    spec = importlib.util.spec_from_file_location("mesure_progres", MESURE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _carnet(activites):
    from datetime import date

    from services.coach.carnet import Carnet

    return Carnet.depuis_contrat(activites, 50, 190, date(2026, 12, 31))


def test_no_progress_is_not_mistaken_for_progress(mesure) -> None:
    """Des sorties plus lentes font baisser le cardio : la comparaison brute s'y trompe, pas la nôtre."""
    r = mesure.essai(0.0, simulations=200)
    assert r["ecart_brut_moyen"] < -4
    assert abs(r["ecart_effort_egal_moyen"]) < 0.6
    assert r["verdicts_pct"]["non concluant"] >= 90


@pytest.mark.parametrize("reel", [-4.0, 3.0])
def test_known_change_is_recovered(mesure, reel) -> None:
    r = mesure.essai(reel, simulations=200)
    assert r["ecart_effort_egal_moyen"] == pytest.approx(reel, abs=0.6)
    assert r["intervalles_contenant_la_verite_pct"] >= 90
    assert r["verdicts_pct"]["recul" if reel < 0 else "progrès"] <= 1


@pytest.mark.parametrize(("ddl", "attendu"), [(5, 2.571), (9, 2.262), (30, 2.042), (1000, 1.962)])
def test_student_quantile_matches_the_tables(progres, ddl, attendu) -> None:
    assert progres.student_975(ddl) == pytest.approx(attendu, abs=0.01)


def test_pairs_are_close_same_type_and_never_reused(progres) -> None:
    demo = json.loads((FRONTEND_DIR / "data" / "mock" / "fct_activities.json").read_text())["activities"]
    courses = [s for s in _carnet(demo).seances if s.sport == "Run"]
    paires = progres.apparier(courses[:200], courses[200:])
    assert len(paires) > 50
    assert len({r.id for r, _, _ in paires}) == len({a.id for _, a, _ in paires}) == len(paires)
    assert all(r.type == a.type and e <= progres.ECART_MAX and a.debut < r.debut for r, a, e in paires)
    assert [e for _, _, e in paires] == sorted(e for _, _, e in paires)


def test_tool_answers_and_refuses_to_conclude_without_enough_pairs(api_app, mesure) -> None:
    import numpy as np
    from services.coach.outils import executer

    avant, apres = mesure.coureur(np.random.default_rng(3), -8.0)
    dates = {"sport": "Run", "debut_a": "2025-01-01", "fin_a": "2025-12-31", "debut_b": "2026-01-01", "fin_b": "2026-12-31"}
    r = executer("progres_effort_egal", dates, _carnet(avant + apres))
    assert r["verdict"] == "progrès"
    assert r["intervalle_95"][0] < r["ecart_fc_effort_egal"] < r["intervalle_95"][1] < 0
    json.dumps(r, allow_nan=False)

    peu = executer("progres_effort_egal", dates, _carnet(avant[:5] + apres[:5]))
    assert peu["verdict"] is None
    assert "Trop peu" in peu["raison"]
    assert executer("progres_effort_egal", dates, _carnet([]))["verdict"] is None
    chevauche = executer("progres_effort_egal", {**dates, "debut_b": "2025-06-01"}, _carnet(avant + apres))
    assert "avant le début" in chevauche["erreur"]
