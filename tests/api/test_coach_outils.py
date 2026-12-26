"""Outils du coach : chiffres exacts, valeurs absentes signalées, appels incorrects expliqués."""

from __future__ import annotations

import json
import shutil
import subprocess
from datetime import date, datetime

import numpy as np
import pytest

from tests.conftest import FRONTEND_DIR

JOUR = date(2026, 9, 30)
DEMO = json.loads((FRONTEND_DIR / "data" / "mock" / "fct_activities.json").read_text())


@pytest.fixture
def coach(api_app):
    """Les modules du coach, importés une fois le chemin de l'API en place."""
    from types import SimpleNamespace

    from services.coach import carnet, indicateurs, outils, semblables

    return SimpleNamespace(carnet=carnet, indicateurs=indicateurs, outils=outils, semblables=semblables)


@pytest.fixture
def demo(coach):
    c = coach.carnet.Carnet.depuis_contrat(DEMO["activities"], 50, 192, JOUR)
    return lambda nom, **kw: coach.outils.executer(nom, kw, c)


def _lignes(debut, fin, sport=None):
    """Recalcul indépendant, directement depuis le fichier JSON."""
    return [a for a in DEMO["activities"] if debut <= a["start_date_local"][:10] <= fin and sport in (None, a["sport_type"])]


def _seance(i, jour, **kw):
    return {"activity_id": i, "start_date_local": f"{jour}T10:00", "sport_type": "Run", "name": "x", "moving_time_min": 50,
            "distance_km": 10, "elevation_gain_m": 50, "avg_hr": 140, "hr_zones_min": [10, 20, 10, 5, 5], **kw}


def _petit(coach, *seances, jour=JOUR):
    return coach.carnet.Carnet.depuis_contrat(list(seances), 50, 192, jour)


# --- exactitude -----------------------------------------------------------------------------


@pytest.mark.parametrize("sport", [None, "Run", "Swim", "Tennis"])
@pytest.mark.parametrize(("debut", "fin"), [("2026-09-01", "2026-09-30"), ("2025-01-01", "2025-12-31"), ("2026-02-11", "2026-02-11")])
def test_totals_match_an_independent_computation(demo, debut, fin, sport) -> None:
    r = demo("resume_periode", debut=debut, fin=fin, **({"sport": sport} if sport else {}))
    lignes = _lignes(debut, fin, sport)
    assert r["seances"] == len(lignes)
    assert r["duree_h"] == round(sum(a["moving_time_min"] for a in lignes) / 60, 1)
    km = [a["distance_km"] for a in lignes if a["distance_km"]]
    assert r["distance_km"] == (round(sum(km), 1) if km else None)


def test_groups_add_up_to_the_total_and_show_empty_weeks(coach) -> None:
    c = _petit(coach, _seance(1, "2026-09-01"), _seance(2, "2026-09-22"))
    r = coach.outils.executer("repartition", {"debut": "2026-09-01", "fin": "2026-09-28", "par": "semaine"}, c)
    assert [(x["semaine"], x["seances"]) for x in r["lignes"]] == [
        ("semaine du 2026-08-31", 1), ("semaine du 2026-09-07", 0), ("semaine du 2026-09-14", 0),
        ("semaine du 2026-09-21", 1), ("semaine du 2026-09-28", 0)]


def test_comparison_gives_ready_made_differences(coach) -> None:
    c = _petit(coach, _seance(1, "2026-08-10"), _seance(2, "2026-09-10"), _seance(3, "2026-09-12", distance_km=5))
    r = coach.outils.executer("comparer_periodes", {"debut_a": "2026-08-01", "fin_a": "2026-08-31",
                                                    "debut_b": "2026-09-01", "fin_b": "2026-09-30"}, c)
    assert r["ecarts_b_moins_a"]["distance_km"] == {"difference": 5, "pourcentage": 50}
    vide = coach.outils.executer("comparer_periodes", {"debut_a": "2020-01-01", "fin_a": "2020-01-31",
                                                       "debut_b": "2026-09-01", "fin_b": "2026-09-30"}, c)
    assert vide["ecarts_b_moins_a"]["seances"] == {"difference": 2, "pourcentage": None}
    assert "distance_km" not in vide["ecarts_b_moins_a"]


def test_fastest_run_over_a_distance(demo) -> None:
    r = demo("lister_seances", debut="2024-10-01", fin="2026-09-30", sport="Run", tri="plus_rapide", distance_min_km=10, limite=1)
    attendu = min((a for a in _lignes("2024-10-01", "2026-09-30", "Run") if a["distance_km"] >= 10),
                  key=lambda a: a["moving_time_min"] / a["distance_km"])
    assert r["seances"][0]["id"] == str(attendu["activity_id"])


# --- savoir dire « je ne sais pas » ------------------------------------------------------------


def test_missing_values_are_none_not_zero(demo, coach) -> None:
    vide = demo("resume_periode", debut="2020-01-01", fin="2020-12-31")
    assert (vide["seances"], vide["distance_km"], vide["fc_moyenne"]) == (0, None, None)
    assert demo("resume_periode", debut="2026-09-01", fin="2026-09-30", sport="Tennis")["distance_km"] is None
    assert demo("etat_de_forme", jour="2020-01-01")["disponible"] is False
    assert demo("zones_cardio", debut="2020-01-01", fin="2020-12-31")["zones"] is None
    sans = _petit(coach, _seance(1, "2026-09-10"), _seance(2, "2026-09-11", avg_hr=None, hr_zones_min=None))
    r = coach.outils.executer("resume_periode", {"debut": "2026-09-01", "fin": "2026-09-30"}, sans)
    assert (r["seances_sans_cardio"], r["fc_moyenne"]) == (1, 140)


@pytest.mark.parametrize(("nom", "arguments", "message"), [
    ("inconnu", {}, "Outil inconnu"),
    ("resume_periode", {"debut": "2026-09-01"}, "manquants : fin"),
    ("resume_periode", {"debut": "hier", "fin": "2026-09-30"}, "AAAA-MM-JJ"),
    ("resume_periode", {"debut": "2026-09-30", "fin": "2026-09-01"}, "avant"),
    ("resume_periode", {"debut": "0001-01-01", "fin": "9999-12-31"}, "trop longue"),
    ("resume_periode", {"debut": "2026-09-01", "fin": "2026-09-30", "sport": "Ski"}, "valeurs possibles"),
    ("resume_periode", {"debut": "2026-09-01", "fin": "2026-09-30", "athlete_id": 7}, "inconnus : athlete_id"),
    ("lister_seances", {"debut": "2026-09-01", "fin": "2026-09-30", "limite": 5000}, "hors limites"),
    ("lister_seances", {"debut": "2026-09-01", "fin": "2026-09-30", "tri": "plus_rapide"}, "préciser le sport"),
    ("repartition", {"debut": "2020-01-01", "fin": "2026-09-30", "par": "semaine"}, "Trop de lignes"),
    ("etat_de_forme", {"jour": "2027-01-01"}, "futur"),
    ("seances_semblables", {"seance_id": "42"}, "introuvable"),
    ("seances_semblables", "pas un objet", "objet JSON"),
])
def test_wrong_calls_return_an_explanation(coach, nom, arguments, message) -> None:
    c = coach.carnet.Carnet.depuis_contrat(DEMO["activities"], 50, 192, JOUR)
    assert message in coach.outils.executer(nom, arguments, c)["erreur"]


def test_no_tool_can_target_another_athlete(coach) -> None:
    for d in coach.outils.DECLARATIONS:
        noms = " ".join(d["function"]["parameters"]["properties"])
        assert not any(mot in noms for mot in ("athlete", "user", "utilisateur", "compte"))
        assert d["function"]["parameters"]["additionalProperties"] is False


def test_declarations_and_results_are_json(coach, demo) -> None:
    json.dumps(coach.outils.DECLARATIONS)
    ref = demo("lister_seances", debut="2026-09-01", fin="2026-09-30", sport="Run", limite=1)["seances"][0]["id"]
    for r in (demo("etat_de_forme"), demo("seances_semblables", seance_id=ref),
              demo("repartition", debut="2026-01-01", fin="2026-09-30", par="sport")):
        json.dumps(r, allow_nan=False)


# --- séances semblables ------------------------------------------------------------------------


def _nuage(coach, n=60, graine=1):
    rng = np.random.default_rng(graine)
    km = rng.uniform(5, 25, n)
    minutes = km * (5 + 0.04 * km + rng.normal(0, 0.2, n))  # plus c'est long, plus c'est lent
    return _petit(coach, *(_seance(i, f"2026-0{1 + i % 9}-1{i % 9}", distance_km=float(km[i]), moving_time_min=float(minutes[i]),
                                   elevation_gain_m=float(rng.uniform(0, 300))) for i in range(n)))


def test_twin_session_comes_first_with_its_heart_rate_gap(coach) -> None:
    c = _nuage(coach)
    s = c.seances[30]
    jumelle = _seance(999, "2025-05-05", distance_km=s.distance_km, moving_time_min=s.duree_min, elevation_gain_m=s.denivele_m, avg_hr=148)
    complet = coach.carnet.Carnet(c.seances + _petit(coach, jumelle).seances, JOUR)
    r = coach.outils.executer("seances_semblables", {"seance_id": str(s.id)}, complet)
    assert (r["semblables"][0]["id"], r["semblables"][0]["ecart_effort"]) == ("999", 0)
    assert r["semblables"][0]["fc_reference_moins_celle_ci"] == -8
    assert str(s.id) not in [x["id"] for x in r["semblables"]]


def test_distance_equals_euclidean_distance_after_whitening(coach) -> None:
    m = coach.semblables
    c = _nuage(coach)
    x = np.array([m.vecteur(s, True) for s in c.seances])
    p = m.precision(x)
    blanchi = x @ np.linalg.cholesky(p)
    voisins, _ = m.trouver_semblables(c.seances[0], c.seances, 59)
    rang = {s.id: i for i, s in enumerate(c.seances)}
    for s, d in voisins:
        assert d == pytest.approx(np.linalg.norm(blanchi[0] - blanchi[rang[s.id]]))


def test_units_do_not_change_the_neighbours(coach) -> None:
    m = coach.semblables
    x = np.array([m.vecteur(s, True) for s in _nuage(coach).seances])
    unites = np.diag([1.0, 60.0, 1000.0])  # min/km en s/km, m/km en mm/km
    d = x - x[0]
    avant = np.einsum("ij,jk,ik->i", d, m.precision(x), d)
    d2 = d @ unites
    assert np.allclose(avant, np.einsum("ij,jk,ik->i", d2, m.precision(x @ unites), d2))


def test_typical_gap_between_random_sessions(coach) -> None:
    """E[d²] = 2k : le repère donné au coach correspond bien à deux séances prises au hasard."""
    m = coach.semblables
    c = _nuage(coach, n=300)
    x = np.array([m.vecteur(s, True) for s in c.seances])
    p = m.precision(x)
    d = x[:, None, :] - x[None, :, :]
    moyenne = np.einsum("abi,ij,abj->ab", d, p, d)[~np.eye(len(x), dtype=bool)].mean()
    _, repere = m.trouver_semblables(c.seances[0], c.seances)
    assert np.sqrt(moyenne) == pytest.approx(repere, rel=0.05)


def test_too_few_or_identical_sessions(coach) -> None:
    peu = _petit(coach, *(_seance(i, "2026-09-10") for i in range(4)))
    assert coach.outils.executer("seances_semblables", {"seance_id": "0"}, peu)["semblables"] is None
    pareilles = _petit(coach, *(_seance(i, "2026-09-10") for i in range(12)))
    r = coach.outils.executer("seances_semblables", {"seance_id": "0"}, pareilles)
    assert [x["ecart_effort"] for x in r["semblables"]] == [0, 0, 0]


def test_tennis_matches_are_compared_with_matches(demo) -> None:
    joues = demo("lister_seances", debut="2026-01-01", fin="2026-09-30", sport="Tennis", limite=20)["seances"]
    match = next(s for s in joues if s["type"] == "match")
    assert {s["type"] for s in demo("seances_semblables", seance_id=match["id"], limite=10)["semblables"]} == {"match"}


# --- parité avec metrics.js (ADR 0005) -------------------------------------------------------------


@pytest.mark.skipif(not shutil.which("node"), reason="Node absent")
def test_same_indicators_as_the_browser(coach) -> None:
    script = """
      const fs = require("fs"); global.window = global;
      const [chemin, donnees] = process.argv.slice(1);
      (0, eval)(fs.readFileSync(chemin, "utf8"));
      const M = global.AltarunMetrics;
      const p = M.prepare(JSON.parse(fs.readFileSync(donnees, "utf8")));
      const s = M.pmc(M.dailyLoad(p.acts, p.first, p.last));
      console.log(JSON.stringify({charges: p.acts.map(a => [String(a.activity_id), a.load]),
        jours: s.map(x => [x.load, x.ctl, x.atl, x.tsb, x.acwr, M.acwrStatus(x.acwr).label, M.tsbStatus(x.tsb).label])}));"""
    r = subprocess.run(["node", "-e", script, str(FRONTEND_DIR / "static/js/metrics.js"),
                        str(FRONTEND_DIR / "data/mock/fct_activities.json")], capture_output=True, text=True, check=True)
    navigateur = json.loads(r.stdout)
    athlete = DEMO["meta"]["athlete"]
    c = coach.carnet.Carnet.depuis_contrat(DEMO["activities"], athlete["hr_rest"], athlete["hr_max"], JOUR)
    charges = dict(navigateur["charges"])
    assert len(charges) == len(c.seances) == DEMO["meta"]["row_count"]
    assert all(s.charge == pytest.approx(charges[str(s.id)], rel=1e-12) for s in c.seances)

    i = coach.indicateurs
    serie = i.forme(i.charge_quotidienne(c.seances, c.seances[0].jour, c.seances[-1].jour))
    assert len(serie) == len(navigateur["jours"])
    for ici, la_bas in zip(serie, navigateur["jours"], strict=True):
        nombres = [ici[k] for k in ("charge", "forme", "fatigue", "fraicheur", "ratio")]
        assert nombres == pytest.approx(la_bas[:5], rel=1e-9, abs=1e-9)
        assert [i.lire_ratio(ici["ratio"]), i.lire_fraicheur(ici["fraicheur"])] == la_bas[5:]


def test_contract_dates_are_local(coach) -> None:
    c = _petit(coach, _seance(1, "2026-09-10") | {"start_date_local": "2026-09-10T23:50"})
    assert c.seances[0].debut == datetime(2026, 9, 10, 23, 50)
    assert c.seances[0].jour == date(2026, 9, 10)
