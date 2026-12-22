"""Faux Strava en HTTP, pour tester l'ingestion sans toucher à l'API réelle (base du simulateur de M7).

Mêmes routes que l'API Strava v3 utilisées par les workers, mêmes règles :
- ``GET /api/v3/athlete/activities`` : ``after`` → ordre chronologique, ``before`` → antichronologique ;
- ``GET /api/v3/activities/<id>/zones`` ;
- quota de lecture par fenêtre de 15 min et par jour, annoncé dans ``X-ReadRateLimit-Usage``,
  et 429 au-delà, comme Strava.

Chaque athlète a un historique déterministe (même graine → mêmes activités). Le jeton
d'accès attendu est ``sim-<athlete_id>``.

Lancement : ``SIM_QUOTA_15MIN=300 SIM_QUOTA_JOUR=3000 flask --app strava_simule run -p 5050``
"""

from __future__ import annotations

import os
import random
import threading
import time
from datetime import datetime, timedelta, timezone
from functools import lru_cache

from flask import Flask, jsonify, request

app = Flask(__name__)
QUOTA_15MIN = int(os.environ.get("SIM_QUOTA_15MIN", 300))
QUOTA_JOUR = int(os.environ.get("SIM_QUOTA_JOUR", 3000))
LATENCE_S = float(os.environ.get("SIM_LATENCE_MS", 0)) / 1000
FIN = datetime(2026, 12, 1, tzinfo=timezone.utc)

_verrou = threading.Lock()
_compteurs: dict[str, int] = {}
STATS = {"appels": 0, "refus_429": 0}


@lru_cache(maxsize=10_000)
def historique(athlete_id: int) -> list[dict]:
    rnd = random.Random(athlete_id)
    n = 300 + athlete_id % 500
    debut = FIN - timedelta(days=3 * 365)
    acts = []
    for i in range(n):
        t = debut + (FIN - debut) * rnd.random()
        acts.append({
            "id": athlete_id * 100_000 + i, "athlete": {"id": athlete_id},
            "start_date": t.replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "sport_type": rnd.choice(["Run", "Run", "Run", "Ride", "Swim", "Tennis"]),
            "distance": round(rnd.uniform(3000, 25000), 1), "moving_time": rnd.randint(1200, 7200),
            "has_heartrate": rnd.random() < 0.75, "average_heartrate": rnd.randint(120, 165),
        })
    acts.sort(key=lambda a: a["start_date"])
    return acts


def _epoch(a) -> int:
    return int(datetime.fromisoformat(a["start_date"].replace("Z", "+00:00")).timestamp())


def _compter():
    """Décompte du quota ; renvoie (autorisé, usage 15 min, usage jour)."""
    maintenant = time.time()
    k15, kj = f"15:{int(maintenant // 900)}", f"j:{int(maintenant // 86400)}"
    with _verrou:
        STATS["appels"] += 1
        u15, uj = _compteurs.get(k15, 0), _compteurs.get(kj, 0)
        if u15 >= QUOTA_15MIN or uj >= QUOTA_JOUR:
            STATS["refus_429"] += 1
            return False, u15, uj
        _compteurs[k15], _compteurs[kj] = u15 + 1, uj + 1
        return True, u15 + 1, uj + 1


def _repondre(corps, statut=200, usage=(0, 0)):
    r = jsonify(corps)
    r.status_code = statut
    r.headers["X-ReadRateLimit-Limit"] = f"{QUOTA_15MIN},{QUOTA_JOUR}"
    r.headers["X-ReadRateLimit-Usage"] = f"{usage[0]},{usage[1]}"
    return r


def _athlete():
    jeton = request.headers.get("Authorization", "").removeprefix("Bearer ")
    if not jeton.startswith("sim-"):
        return None
    try:
        return int(jeton[4:])
    except ValueError:
        return None


@app.get("/api/v3/athlete/activities")
def activites():
    athlete = _athlete()
    if athlete is None:
        return _repondre({"message": "Authorization Error"}, 401)
    ok, u15, uj = _compter()
    if not ok:
        return _repondre({"message": "Rate Limit Exceeded"}, 429, (u15, uj))
    time.sleep(LATENCE_S)
    acts = historique(athlete)
    par_page = min(int(request.args.get("per_page", 30)), 200)
    page = max(int(request.args.get("page", 1)), 1)
    if "before" in request.args:
        choix = [a for a in reversed(acts) if _epoch(a) < int(request.args["before"])]
    else:
        choix = [a for a in acts if _epoch(a) > int(request.args.get("after", 0))]
    return _repondre(choix[(page - 1) * par_page: page * par_page], usage=(u15, uj))


@app.get("/api/v3/activities/<int:activite_id>/zones")
def zones(activite_id):
    if _athlete() is None:
        return _repondre({"message": "Authorization Error"}, 401)
    ok, u15, uj = _compter()
    if not ok:
        return _repondre({"message": "Rate Limit Exceeded"}, 429, (u15, uj))
    time.sleep(LATENCE_S)
    return _repondre([{"type": "heartrate", "distribution_buckets": [
        {"min": 0, "max": 123, "time": 600}, {"min": 123, "max": 153, "time": 1800}, {"min": 153, "max": -1, "time": 300}]}],
        usage=(u15, uj))


@app.get("/stats")
def stats():
    return jsonify(STATS)
