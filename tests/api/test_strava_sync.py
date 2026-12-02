"""Import d'historique : la ligne strava_sync est l'état et la tâche (ADR 0010)."""

from __future__ import annotations

import threading
from datetime import datetime, timedelta

import pytest


def _connecter(client, headers, username, strava_id):
    """Crée le compte s'il n'existe pas (201, ou 409 s'il existe déjà), puis connecte Strava."""
    r = client.post("/users", json={"username": username, "email": f"{username}@t.fr", "password": "Motdepasse1!"},
                    headers=headers)
    assert r.status_code in (201, 409)
    r = client.put(f"/users/{username}/strava", headers=headers, json={
        "strava_id": strava_id, "access_token": "a", "expires_at": 2_000_000_000, "refresh_token": "r"})
    assert r.status_code == 200


def _reserver(client, headers, worker="w1", duree_s=300, **kw):
    return client.post("/internal/strava/sync/reserver", headers=headers, json={"worker": worker, "duree_s": duree_s, **kw})


def _import(client, headers, username):
    return client.get(f"/users/{username}/strava", headers=headers).get_json()["import"]


# --- cycle de vie ----------------------------------------------------------------------

def test_connection_creates_the_task_and_disconnection_removes_it(api_client, auth_headers) -> None:
    _connecter(api_client, auth_headers, "louis", 111)
    assert _import(api_client, auth_headers, "louis")["statut"] == "resumes"
    api_client.delete("/users/louis/strava", headers=auth_headers)
    assert _import(api_client, auth_headers, "louis") is None


def test_reconnecting_the_same_account_resumes_instead_of_restarting(api_client, auth_headers, internal_headers) -> None:
    _connecter(api_client, auth_headers, "louis", 111)
    _reserver(api_client, internal_headers)
    api_client.put("/internal/strava/sync/111", headers=internal_headers,
                   json={"worker": "w1", "curseur_resumes": 1_600_000_000, "ajout_importees": 200})
    # Reconnexion (jetons renouvelés) : la progression est conservée
    _connecter(api_client, auth_headers, "louis", 111)
    assert _import(api_client, auth_headers, "louis")["activites_importees"] == 200


def test_another_strava_account_restarts_from_zero(api_client, auth_headers, internal_headers) -> None:
    _connecter(api_client, auth_headers, "louis", 111)
    _reserver(api_client, internal_headers)
    api_client.put("/internal/strava/sync/111", headers=internal_headers, json={"worker": "w1", "ajout_importees": 50})
    _connecter(api_client, auth_headers, "louis", 222)
    assert _import(api_client, auth_headers, "louis") == {"statut": "resumes", "activites_importees": 0,
                                                          "activites_enrichies": 0}


# --- réservation ----------------------------------------------------------------------

def test_a_task_is_reserved_once_until_its_lease_expires(api_app, api_client, auth_headers, internal_headers) -> None:
    _connecter(api_client, auth_headers, "louis", 111)
    tache = _reserver(api_client, internal_headers, worker="w1").get_json()
    assert tache["athlete_id"] == 111 and tache["curseur_resumes"] == 0
    # Déjà réservée : rien pour un second worker
    assert _reserver(api_client, internal_headers, worker="w2").status_code == 204

    # Le premier worker s'arrête sans rien dire : sa réservation expire, un autre reprend
    from database.extensions import db
    from database.models import StravaSync

    with api_app.app_context():
        db.session.get(StravaSync, 1).reserve_jusqu_a = datetime.utcnow() - timedelta(seconds=1)
        db.session.commit()
    assert _reserver(api_client, internal_headers, worker="w2").get_json()["athlete_id"] == 111
    # L'ancien worker ne peut plus écrire
    r = api_client.put("/internal/strava/sync/111", headers=internal_headers, json={"worker": "w1", "ajout_importees": 1})
    assert r.status_code == 409


def test_released_task_can_be_reserved_again_and_phases_filter(api_client, auth_headers, internal_headers) -> None:
    _connecter(api_client, auth_headers, "louis", 111)
    _reserver(api_client, internal_headers)
    api_client.put("/internal/strava/sync/111", headers=internal_headers,
                   json={"worker": "w1", "statut": "enrichissement", "liberer": True})
    assert _reserver(api_client, internal_headers, phases=["resumes"]).status_code == 204
    assert _reserver(api_client, internal_headers, phases=["enrichissement"]).get_json()["statut"] == "enrichissement"


def test_finished_and_disconnected_athletes_are_never_reserved(api_client, auth_headers, internal_headers) -> None:
    _connecter(api_client, auth_headers, "louis", 111)
    _reserver(api_client, internal_headers)
    api_client.put("/internal/strava/sync/111", headers=internal_headers,
                   json={"worker": "w1", "statut": "termine", "liberer": True})
    assert _reserver(api_client, internal_headers).status_code == 204


# --- garde-fous sur la progression ----------------------------------------------------------

@pytest.mark.parametrize("corps, message", [
    ({"curseur_resumes": 10}, "ne peut pas reculer"),
    ({"curseur_enrichissement": 1_700_000_100}, "vers le passé"),
    ({"statut": "n_importe_quoi"}, "Statut inconnu"),
    ({"curseur_resumes": "abc"}, "Valeurs numériques"),
])
def test_invalid_progress_is_rejected_and_nothing_changes(api_client, auth_headers, internal_headers, corps, message) -> None:
    _connecter(api_client, auth_headers, "louis", 111)
    _reserver(api_client, internal_headers)
    api_client.put("/internal/strava/sync/111", headers=internal_headers,
                   json={"worker": "w1", "curseur_resumes": 100, "curseur_enrichissement": 1_700_000_000, "ajout_importees": 3})
    r = api_client.put("/internal/strava/sync/111", headers=internal_headers, json={"worker": "w1", "ajout_importees": 5, **corps})
    assert r.status_code == 400 and message in r.get_json()["error"]
    assert _import(api_client, auth_headers, "louis")["activites_importees"] == 3


@pytest.mark.parametrize("corps", [{"worker": "", "duree_s": 300}, {"worker": "w", "duree_s": 5},
                                   {"worker": "w", "duree_s": 300, "phases": ["termine"]}])
def test_invalid_reservation_requests(api_client, internal_headers, corps) -> None:
    assert api_client.post("/internal/strava/sync/reserver", headers=internal_headers, json=corps).status_code == 400


def test_front_token_cannot_drive_imports(api_client, auth_headers) -> None:
    assert _reserver(api_client, auth_headers).status_code == 401


# --- concurrence (Postgres) --------------------------------------------------------------

def test_concurrent_workers_get_different_athletes(api_app_pg) -> None:
    """SKIP LOCKED : des workers qui réservent au même instant ne se bloquent pas
    et n'obtiennent jamais le même athlète."""
    client = api_app_pg.test_client()
    front = {"Authorization": "Bearer test-bearer-token"}
    for i in range(6):
        _connecter(client, front, f"a{i}", 1000 + i)

    from services.strava_sync import reserver

    obtenus, depart = [], threading.Barrier(8)

    def worker(n):
        with api_app_pg.app_context():
            depart.wait()
            t = reserver(f"w{n}", 300)
            obtenus.append(t["athlete_id"] if t else None)

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    athletes = [a for a in obtenus if a is not None]
    assert sorted(athletes) == list(range(1000, 1006))  # chacun une seule fois
    assert obtenus.count(None) == 2                      # deux workers sans travail, pas bloqués


def test_a_locked_task_never_makes_other_workers_wait(api_app_pg) -> None:
    """Pendant qu'une transaction garde la première tâche verrouillée, un autre worker
    obtient tout de suite la suivante. Sans SKIP LOCKED, il attendrait la fin de la transaction."""
    import time

    from sqlalchemy import text

    client = api_app_pg.test_client()
    front = {"Authorization": "Bearer test-bearer-token"}
    for i in range(2):
        _connecter(client, front, f"a{i}", 2000 + i)

    from database.extensions import db
    from services.strava_sync import reserver

    verrou_pose, fin = threading.Event(), threading.Event()

    def transaction_longue():
        with api_app_pg.app_context():
            with db.engine.connect() as c:
                tx = c.begin()
                c.execute(text("select 1 from strava_sync order by maj_le limit 1 for update"))
                verrou_pose.set()
                fin.wait(timeout=5)
                tx.rollback()

    t = threading.Thread(target=transaction_longue)
    t.start()
    verrou_pose.wait(timeout=5)
    try:
        with api_app_pg.app_context():
            debut = time.monotonic()
            tache = reserver("w-rapide", 300)
            duree = time.monotonic() - debut
    finally:
        fin.set()
        t.join(timeout=10)
    assert tache is not None and tache["athlete_id"] == 2001  # la tâche verrouillée est sautée
    assert duree < 0.5, f"le worker a attendu {duree:.2f} s"
