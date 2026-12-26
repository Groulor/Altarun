"""Temps estimés, préparation d'une course et prochaine séance."""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
from datetime import date, timedelta

import pytest

from tests.conftest import FRONTEND_DIR

JOUR = date(2026, 9, 30)
DEMO = json.loads((FRONTEND_DIR / "data" / "mock" / "fct_activities.json").read_text())["activities"]
MESURE = FRONTEND_DIR.parent / "docs" / "mesures" / "coach_prochaine_seance.py"


@pytest.fixture
def executer(api_app):
    """``executer(outil, paramètres, activités, jour, course)``"""
    from services.coach.carnet import Carnet
    from services.coach.outils import executer

    def lancer(nom, arguments=None, activites=DEMO, jour=JOUR, course=None):
        r = executer(nom, arguments or {}, Carnet.depuis_contrat(activites, 50, 190, jour, course))
        json.dumps(r, allow_nan=False)
        return r

    return lancer


def _sortie(i, avant, km=8.0, type_="easy", allure=6.0, fc=135, jour=JOUR):
    """Une sortie ``avant`` jours avant ``jour``."""
    duree = km * allure
    z4 = duree * 0.5 if type_ in ("intervals", "race") else 0
    return {"activity_id": i, "start_date_local": f"{jour - timedelta(days=avant)}T08:00", "sport_type": "Run", "name": type_, "workout_type": type_,
            "moving_time_min": duree, "distance_km": km, "elevation_gain_m": 0, "avg_hr": fc, "hr_zones_min": [0, duree - z4, 0, z4, 0]}


def _regulier(semaines=10, **kw):
    """Quatre sorties par semaine : fractionné, facile, facile, longue. La dernière date de 2 jours."""
    s = []
    for n in range(semaines):
        for avant, km, type_ in ((8, 8, "intervals"), (6, 8, "easy"), (4, 8, "easy"), (2, 14, "long")):
            s.append(_sortie(len(s) + 1, 7 * n + avant, km, type_, **kw))
    return s


def _course(jours, km=21.1, objectif=None):
    return {"name": "Semi", "date": (JOUR + timedelta(days=jours)).isoformat(), "distanceKm": km, "targetSec": objectif}


# --- temps estimés ----------------------------------------------------------------------------


def _secondes(texte):
    h, reste = texte.split(" h ") if " h " in texte else ("0", texte)
    m, s = reste.split(" min ")
    return int(h) * 3600 + int(m) * 60 + int(s.removesuffix(" s"))


def test_estimates_are_ordered_and_uncertainty_grows_with_distance(executer) -> None:
    r = executer("estimer_temps", {"distances_km": [5, 10, 21.0975, 42.195]})
    largeurs = []
    for e in r["estimations"]:
        bas, haut = map(_secondes, e["fourchette"])
        assert bas < _secondes(e["temps_estime"]) < haut
        largeurs.append((haut - bas) / _secondes(e["temps_estime"]))
    assert largeurs == sorted(largeurs)
    assert "avertissement_marathon" in r


def test_past_races_are_predicted_without_looking_ahead(executer) -> None:
    passees = executer("estimer_temps", {"distances_km": [10]})["verification_sur_tes_courses_passees"]
    assert len(passees) == 5  # six courses : la première n'a aucune course avant elle
    assert all(abs(p["erreur_pct"]) < 5 for p in passees)


def test_marathon_is_slower_than_plain_riegel(api_app) -> None:
    from services.coach.predictions import temps

    semi, riegel = 5400, 5400 * 2**1.06
    assert temps(semi, 21.0975, 42.195) - riegel > 7 * 60
    assert temps(1200, 5, 10) == pytest.approx(1200 * 2**1.06)
    assert temps(temps(1200, 5, 42.195), 42.195, 5) == pytest.approx(1200)


@pytest.mark.skipif(not shutil.which("node"), reason="Node absent")
def test_same_race_times_as_the_browser(api_app) -> None:
    from services.coach.predictions import temps

    cas = [(1200, 5, 10), (1200, 5, 21.0975), (1200, 5, 42.195), (5400, 21.0975, 42.195), (12000, 42.195, 10)]
    script = """global.window = global; (0, eval)(require("fs").readFileSync(process.argv[1], "utf8"));
      console.log(JSON.stringify(JSON.parse(process.argv[2]).map((c) => global.AltarunMetrics.raceTime(...c))));"""
    r = subprocess.run(["node", "-e", script, str(FRONTEND_DIR / "static/js/metrics.js"), json.dumps(cas)],
                       capture_output=True, text=True, check=True)
    assert json.loads(r.stdout) == pytest.approx([temps(*c) for c in cas], rel=1e-12)


def test_estimates_without_race_or_without_running(executer) -> None:
    r = executer("estimer_temps", {"distances_km": [10]}, _regulier())
    assert "trop prudente" in r["avertissement"]
    assert executer("estimer_temps", {"distances_km": [10]}, [])["estimations"] is None


@pytest.mark.parametrize("distances", [[], [0], [100], ["10"], "10", [5] * 7])
def test_wrong_distances_are_explained(executer, distances) -> None:
    assert "distances_km" in executer("estimer_temps", {"distances_km": distances})["erreur"]


# --- préparation d'une course ---------------------------------------------------------------------


@pytest.mark.parametrize(("jours", "km", "verdict"), [
    (15, 10, "oui"),  # déjà au niveau
    (150, 42.195, "oui"),
    (28, 42.195, "trop court"),
])
def test_readiness_verdict(executer, jours, km, verdict) -> None:
    r = executer("preparation_course", {"distance_km": km, "jour_course": (JOUR + timedelta(days=jours)).isoformat()}, _regulier())
    assert r["verdict"] == verdict


def test_weeks_needed_include_recovery_weeks(api_app) -> None:
    from services.coach.preparation import semaines_pour

    assert semaines_pour(30, 30) == 0
    assert semaines_pour(30, 33) == 1
    assert semaines_pour(10, 10 * 1.1**3) == 3
    assert semaines_pour(10, 10 * 1.1**4) == 5  # quatre semaines de progression, une relâche


def test_race_from_the_profile_and_goal_reading(executer) -> None:
    def avis(objectif):
        return executer("preparation_course", course=_course(40, objectif=objectif))["objectif"]["avis"]

    assert avis(5700) == "réaliste"
    assert avis(5100) == "ambitieux"
    assert avis(4200) == "au-delà de ton niveau actuel"


def test_readiness_says_when_it_cannot_answer(executer) -> None:
    assert "demander la distance" in executer("preparation_course")["raison"]
    assert "passée" in executer("preparation_course", course=_course(-3))["raison"]
    assert "pas de repère" in executer("preparation_course", course=_course(60, km=100))["raison"]
    assert "ensemble" in executer("preparation_course", {"distance_km": 10})["erreur"]
    assert executer("preparation_course", activites=[], course=_course(300))["verdict"] == "oui"


# --- prochaine séance ------------------------------------------------------------------------------


@pytest.mark.parametrize(("activites", "course", "type_", "raison"), [
    ([], None, "facile", "Aucune course à pied depuis 30 jours"),
    ([_sortie(1, 45)], None, "facile", "Aucune course à pied depuis 30 jours"),
    ([*_regulier(), _sortie(99, 0, 8, "intervals")], None, "facile", "jamais deux jours durs"),
    ([*_regulier(), _sortie(99, 1, 21.1, "race")], None, "repos", "jours de récupération"),
    ([_sortie(i, i, 6) for i in range(30)], None, "repos", "d'entraînement de suite"),
    (_regulier(), _course(1), "course", "est demain"),
    (_regulier(), _course(2), "repos", "dans 2 jours"),
    (_regulier(), None, "qualite", "Dernière séance difficile"),
])
def test_each_rule_gives_its_reason(executer, activites, course, type_, raison) -> None:
    r = executer("prochaine_seance", activites=activites, course=course)
    assert (r["type"], r["date"]) == (type_, "2026-10-01")
    assert any(raison in x for x in r["raisons"]), r["raisons"]


def test_volume_goes_down_before_a_race(executer) -> None:
    normal = executer("prochaine_seance", activites=_regulier())
    avant = executer("prochaine_seance", activites=_regulier(), course=_course(7, km=10))
    assert "réduit le volume" in " ".join(avant["raisons"])
    assert avant.get("distance_km", 0) < normal["distance_km"]


def test_unrealistic_goal_does_not_set_the_pace(executer) -> None:
    """Objectif hors de portée : le fractionné se cale sur le niveau estimé, pas sur le rêve."""
    activites = [*_regulier(), _sortie(99, 60, 10, "race", allure=5)]
    raisonnable = executer("prochaine_seance", activites=activites, course=_course(60, km=10))
    impossible = executer("prochaine_seance", activites=activites, course=_course(60, km=10, objectif=1800))
    assert raisonnable["type"] == "qualite"
    assert impossible["allure"] == raisonnable["allure"]


def test_following_the_coach_every_day_stays_safe(api_app) -> None:
    spec = importlib.util.spec_from_file_location("mesure_prochaine", MESURE)
    mesure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mesure)
    r = mesure.simuler(coureurs=40, graine=7)
    assert r["propositions"] > 2000
    assert r["infractions"].pop("charge à plus de 1,5 fois l'habitude") <= 5
    assert set(r["infractions"].values()) == {0}
    assert r["frais_le_jour_de_la_course_pct"] >= 95
