"""Limiteur de quota partagé : fenêtres, priorités, recalage sur Strava, concurrence."""

from __future__ import annotations

import threading
from datetime import datetime, timezone

import fakeredis
import pytest

from altarun_ingestion.quota import Limiteur


class Horloge:
    def __init__(self, iso: str):
        self.t = datetime.fromisoformat(iso).replace(tzinfo=timezone.utc).timestamp()

    def __call__(self) -> float:
        return self.t


@pytest.fixture
def redis():
    return fakeredis.FakeRedis()


def _limiteur(redis, horloge, l15=10, lj=100):
    return Limiteur(redis, l15, lj, horloge=horloge)


def test_window_limit_then_reset_at_next_quarter_hour(redis) -> None:
    h = Horloge("2026-12-02T10:07:00")
    lim = _limiteur(redis, h)
    assert all(lim.acquerir("seances").autorise for _ in range(10))
    refus = lim.acquerir("seances")
    assert not refus.autorise
    assert refus.attente_s == pytest.approx(8 * 60 + 1)  # jusqu'à 10:15
    h.t += 8 * 60 + 1
    assert lim.acquerir("seances").autorise


def test_priorities_keep_room_for_todays_sessions(redis) -> None:
    lim = _limiteur(redis, Horloge("2026-12-02T10:00:00"))
    historique = sum(lim.acquerir("historique").autorise for _ in range(20))
    enrichissement = sum(lim.acquerir("enrichissement").autorise for _ in range(20))
    seances = sum(lim.acquerir("seances").autorise for _ in range(20))
    # 10 par fenêtre : l'historique s'arrête à 6 (40 % libres), l'enrichissement à 8 (20 %),
    # les séances du jour prennent le reste
    assert (historique, enrichissement, seances) == (6, 2, 2)


def test_daily_limit_waits_until_midnight_utc(redis) -> None:
    h = Horloge("2026-12-02T23:50:00")
    lim = _limiteur(redis, h, l15=1000, lj=5)
    assert sum(lim.acquerir("seances").autorise for _ in range(10)) == 5
    refus = lim.acquerir("seances")
    assert refus.attente_s == pytest.approx(10 * 60 + 1)
    h.t += 10 * 60 + 1
    assert lim.acquerir("seances").autorise


def test_evening_detail_only_after_20h_utc(redis) -> None:
    h = Horloge("2026-12-02T18:30:00")
    lim = _limiteur(redis, h)
    refus = lim.acquerir("detail_soir")
    assert not refus.autorise and refus.attente_s == pytest.approx(90 * 60)
    h.t += 90 * 60
    assert lim.acquerir("detail_soir").autorise


def test_strava_usage_overrides_our_count(redis) -> None:
    """Un autre outil a consommé du quota : Strava l'annonce, on s'aligne."""
    lim = _limiteur(redis, Horloge("2026-12-02T10:00:00"))
    lim.acquerir("seances")
    lim.recaler(9, 40)
    assert lim.etat()["utilise_15min"] == 9 and lim.etat()["utilise_jour"] == 40
    assert lim.acquerir("seances").autorise
    assert not lim.acquerir("seances").autorise
    lim.recaler(1, 1)  # un décompte plus bas que le nôtre ne fait jamais baisser le compteur
    assert lim.etat()["utilise_15min"] == 10


def test_429_blocks_everyone_until_next_window(redis) -> None:
    lim = _limiteur(redis, Horloge("2026-12-02T10:00:00"))
    lim.epuiser_fenetre()
    assert not lim.acquerir("seances").autorise


def test_many_workers_never_exceed_the_limit() -> None:
    """Vrai Redis : 20 workers tirent 50 fois chacun au même instant, jamais plus que la limite."""
    redis_mod = pytest.importorskip("redis")
    r = redis_mod.Redis()
    try:
        r.ping()
    except redis_mod.exceptions.ConnectionError:
        pytest.skip("Redis local absent")
    prefixe = f"test:quota:{datetime.now().timestamp()}"
    h = Horloge("2026-12-02T10:00:00")
    lim = Limiteur(r, 300, 3000, horloge=h, prefixe=prefixe)
    accordes, depart = [], threading.Barrier(20)

    def worker():
        depart.wait()
        n = sum(lim.acquerir("seances").autorise for _ in range(50))
        accordes.append(n)

    threads = [threading.Thread(target=worker) for _ in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    for k in r.scan_iter(f"{prefixe}:*"):
        r.delete(k)
    assert sum(accordes) == 300
