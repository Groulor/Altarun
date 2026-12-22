"""Import d'historique de bout en bout : worker + vraie API (test) + faux Strava + écriture locale.

La preuve centrale de M3 (faille F1 de l'architecture) : un import interrompu reprend
au bon endroit, et à la fin chaque activité est présente, aucune n'est perdue.
"""

from __future__ import annotations

import threading
from collections import Counter
from datetime import datetime, timedelta

import fakeredis
import pytest
from altarun_ingestion import api, brut, historique, quota, worker
from altarun_ingestion.config import Config

from .doublures import Crash, FauxStrava, SessionFlask, activites, maintenant

N = 650
ATHLETE = 555


@pytest.fixture
def monde(api_app, tmp_path):
    """Un athlète connecté avec 650 activités, et tout ce qu'il faut pour faire tourner des workers."""
    client = api_app.test_client()
    front = {"Authorization": "Bearer test-bearer-token"}
    client.post("/users", headers=front, json={"username": "louis", "email": "l@t.fr", "password": "Motdepasse1!"})
    client.put("/users/louis/strava", headers=front, json={
        "strava_id": ATHLETE, "access_token": "jeton-louis", "expires_at": 4_000_000_000, "refresh_token": "r"})
    acts = activites(N, maintenant())
    faux = FauxStrava({ATHLETE: acts})
    ecrivain = brut.EcrivainLocal(tmp_path / "raw", "w")
    redis = fakeredis.FakeRedis()

    def nouveau_worker(nom, *, l15=10_000, lj=100_000, budget_s=3600):
        cfg = Config(api_url="http://api", internal_token="test-internal-token", redis_url="", worker_id=nom,
                     duree_reservation_s=300)
        client_api = api.ClientApi(cfg.api_url, cfg.internal_token, session=SessionFlask(client))
        imp = historique.ImportHistorique(client_api, faux, quota.Limiteur(redis, l15, lj), ecrivain,
                                          worker_id=nom, budget_s=budget_s)
        return imp, client_api, cfg

    def etat():
        return client.get("/users/louis/strava", headers=front).get_json()["import"]

    return {"acts": acts, "faux": faux, "ecrivain": ecrivain, "worker": nouveau_worker, "etat": etat, "app": api_app}


def _lignes(monde, sorte):
    return [lg for lg in monde["ecrivain"].lire_tout() if lg["version_kind"] == sorte]


def _recentes_avec_cardio(monde, semaines=26):
    limite = (maintenant() - timedelta(weeks=semaines)).timestamp()
    return {a["id"] for a in monde["acts"]
            if a["has_heartrate"] and datetime.fromisoformat(a["start_date"].replace("Z", "+00:00")).timestamp() >= limite}


def _tourner(monde, nom="w1", taches=20, **kw):
    imp, client_api, cfg = monde["worker"](nom, **kw)
    return worker.boucle(imp, client_api, cfg, threading.Event(), max_taches=taches, sortir_si_vide=True)


def test_full_import_then_recent_heart_rate_zones(monde) -> None:
    _tourner(monde)
    resumes = Counter(lg["activity_id"] for lg in _lignes(monde, "summary"))
    assert set(resumes) == {a["id"] for a in monde["acts"]}
    assert max(resumes.values()) == 1, "aucun doublon sans interruption, même à la frontière de page"
    assert {lg["activity_id"] for lg in _lignes(monde, "zones")} == _recentes_avec_cardio(monde)
    assert monde["etat"]() == {"statut": "termine", "activites_importees": N,
                               "activites_enrichies": len(_recentes_avec_cardio(monde)), "suspendu": False}
    # 4 pages de résumés + pages d'enrichissement + un appel de zones par activité récente avec cardio
    assert monde["faux"].appels < 4 + 10 + len(_recentes_avec_cardio(monde))


def test_worker_killed_mid_import_resumes_without_loss(monde) -> None:
    """Le worker meurt au 3e appel Strava (page 3), sans rien libérer. Un autre reprend après
    expiration de la réservation. À la fin : toutes les activités, au pire une page en double."""
    monde["faux"].panne = (3, Crash())
    with pytest.raises(Crash):
        _tourner(monde, "w1")
    # Pages 1 et 2 écrites et validées. Chaque page reprend la dernière activité de la
    # précédente (curseur moins 1 s), écartée car déjà écrite : 200 + 199 activités distinctes.
    ecrites = {lg["activity_id"] for lg in _lignes(monde, "summary")}
    assert monde["etat"]()["activites_importees"] == len(ecrites) == 399

    from database.extensions import db
    from database.models import StravaSync

    with monde["app"].app_context():
        db.session.get(StravaSync, 1).reserve_jusqu_a = datetime.utcnow() - timedelta(seconds=1)
        db.session.commit()
    monde["faux"].panne = None
    _tourner(monde, "w2")

    resumes = Counter(lg["activity_id"] for lg in _lignes(monde, "summary"))
    assert set(resumes) == {a["id"] for a in monde["acts"]}, "aucune activité perdue"
    assert monde["etat"]()["statut"] == "termine"


def test_crash_after_writing_but_before_saving_cursor_only_duplicates(monde, monkeypatch) -> None:
    """Le cas le plus délicat : la page est écrite, puis le worker meurt avant d'enregistrer le
    curseur. La page est réimportée : des doublons exacts (même empreinte), aucune perte."""
    imp, client_api, cfg = monde["worker"]("w1")
    vrai_avancer = client_api.avancer
    appels = {"n": 0}

    def avancer_qui_meurt(*a, **kw):
        appels["n"] += 1
        if appels["n"] == 2:
            raise Crash()
        return vrai_avancer(*a, **kw)

    monkeypatch.setattr(client_api, "avancer", avancer_qui_meurt)
    with pytest.raises(Crash):
        worker.boucle(imp, client_api, cfg, threading.Event(), max_taches=1, sortir_si_vide=True)

    from database.extensions import db
    from database.models import StravaSync

    with monde["app"].app_context():
        db.session.get(StravaSync, 1).reserve_jusqu_a = datetime.utcnow() - timedelta(seconds=1)
        db.session.commit()
    _tourner(monde, "w2")
    lignes = _lignes(monde, "summary")
    assert {lg["activity_id"] for lg in lignes} == {a["id"] for a in monde["acts"]}
    doublons = [lg for lg, n in Counter(lg["empreinte"] for lg in lignes).items() if n > 1]
    assert 0 < len(doublons) <= 200, "seule la page non validée est réimportée"
    assert len({lg["empreinte"] for lg in lignes}) == N, "les doublons sont exacts : dbt les élimine"


def test_quota_reached_releases_the_task_and_keeps_progress(monde) -> None:
    imp, client_api, _cfg = monde["worker"]("w1", l15=5)  # historique : 3 appels sur 5 (40 % libres)
    tache = client_api.reserver("w1", 300)
    res = imp.traiter(tache)
    assert res.attente_s > 0
    ecrites = {lg["activity_id"] for lg in _lignes(monde, "summary")}
    assert monde["etat"]()["activites_importees"] == len(ecrites) == 598  # 3 pages : 200 + 199 + 199
    # Tâche libérée : un autre worker peut la reprendre (à la prochaine fenêtre)
    assert client_api.reserver("w2", 300)["curseur_resumes"] > 0


def test_revoked_access_stops_the_import(monde) -> None:
    from altarun_ingestion import strava

    monde["faux"].panne = (2, strava.AccesRefuse("401"))
    _tourner(monde, taches=1)
    assert monde["etat"]()["statut"] == "reconnexion"
    _imp, client_api, _cfg = monde["worker"]("w2")
    assert client_api.reserver("w2", 300) is None


def test_budget_makes_workers_take_turns(monde) -> None:
    """Budget de temps dépassé : la tâche est rendue après la page en cours, la progression est gardée."""
    import itertools

    imp, client_api, _cfg = monde["worker"]("w1", budget_s=0)
    t = itertools.count(1_800_000_000, 10)
    imp.horloge = lambda: next(t)
    imp.traiter(client_api.reserver("w1", 300))
    assert monde["etat"]()["activites_importees"] == 200
    assert client_api.reserver("w2", 300) is not None


def test_inactive_application_pauses_the_import_then_resumes_alone(monde) -> None:
    """403 « Application Inactive » : ce n'est pas à l'athlète de se reconnecter."""
    from altarun_ingestion import strava

    monde["faux"].panne = (2, strava.ApplicationInactive("suspendue"))
    imp, client_api, cfg = monde["worker"]("w1")
    res = imp.traiter(client_api.reserver(cfg.worker_id, 300, ["resumes"]))
    assert res.attente_s == historique.ATTENTE_APPLICATION_INACTIVE_S
    etat = monde["etat"]()
    assert (etat["statut"], etat["activites_importees"], etat["suspendu"]) == ("resumes", 200, True)

    _tourner(monde)  # Strava a rétabli l'accès : aucune reconnexion nécessaire
    etat = monde["etat"]()
    assert (etat["statut"], etat["suspendu"]) == ("termine", False)
    # À la reprise, la frontière de page est relue (doublon exact possible) : rien ne doit manquer
    assert {lg["activity_id"] for lg in _lignes(monde, "summary")} == {a["id"] for a in monde["acts"]}
