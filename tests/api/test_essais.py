"""Limite des essais de mot de passe et de code à 6 chiffres."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import fakeredis
import pyotp
import pytest
import redis


@pytest.fixture(params=["memoire", "redis"])
def limite(api_app, request, monkeypatch):
    """Les mêmes tests sur les deux stockages."""
    from services import essais

    stockage = essais._Memoire() if request.param == "memoire" else essais._Redis(fakeredis.FakeRedis())
    monkeypatch.setattr(essais, "stockage", stockage)
    return essais


@pytest.fixture
def louis(limite, api_client, auth_headers):
    api_client.post("/users", headers=auth_headers, json={"username": "louis", "email": "l@t.fr", "password": "bon"})

    def connecter(mdp, ip="1.1.1.1", compte="louis"):
        return api_client.post("/auth", headers={**auth_headers, "X-Client-IP": ip}, json={"username": compte, "password": mdp})

    return connecter


def test_blocked_after_five_failures_even_with_the_right_password(louis) -> None:
    assert [louis("faux").status_code for _ in range(5)] == [401] * 5
    r = louis("bon")
    assert r.status_code == 429
    assert "15 minutes" in r.get_json()["error"]
    assert 0 < int(r.headers["Retry-After"]) <= 900


def test_attacker_does_not_lock_the_owner_out(louis) -> None:
    for _ in range(8):
        louis("faux", ip="6.6.6.6")
    assert louis("bon", ip="1.1.1.1").status_code == 200


def test_success_resets_the_counter(louis) -> None:
    for _ in range(4):
        louis("faux")
    assert louis("bon").status_code == 200
    assert [louis("faux").status_code for _ in range(5)] == [401] * 5


def test_one_address_trying_many_accounts_is_blocked(louis) -> None:
    codes = [louis("faux", ip="6.6.6.6", compte=f"inconnu{i}").status_code for i in range(31)]
    assert codes == [401] * 30 + [429]
    assert louis("bon", ip="1.1.1.1").status_code == 200


def test_shared_address_with_successful_logins_is_not_blocked(louis) -> None:
    """Toute une école derrière la même adresse : seuls les échecs comptent."""
    assert all(louis("bon").status_code == 200 for _ in range(40))


def test_username_case_does_not_give_extra_tries(louis) -> None:
    for i in range(5):
        louis("faux", compte="louis" if i % 2 else "LOUIS")
    assert louis("bon").status_code == 429


def test_parallel_requests_cannot_slip_under_the_limit(limite) -> None:
    def essai(_):
        try:
            limite.connexion("louis", "6.6.6.6")
            return True
        except limite.TropDEssais:
            return False

    with ThreadPoolExecutor(20) as pool:
        assert sum(pool.map(essai, range(40))) == 5


def test_two_factor_code_is_limited(limite, api_client, auth_headers, louis) -> None:
    secret = api_client.post("/users/louis/2fa/enable", headers=auth_headers).get_json()["secret"]

    def verifier(code):
        return api_client.post("/users/louis/2fa/verify", headers=auth_headers, json={"token": code})

    bon = pyotp.TOTP(secret).now()
    faux = "000000" if bon != "000000" else "111111"
    assert verifier(bon).get_json() == {"valid": True}
    assert [verifier(faux).status_code for _ in range(5)] == [200] * 5
    assert verifier(pyotp.TOTP(secret).now()).status_code == 429


def test_redis_counters_expire_and_hide_identity(api_app, monkeypatch) -> None:
    from services import essais

    r = fakeredis.FakeRedis()
    monkeypatch.setattr(essais, "stockage", essais._Redis(r))
    essais.connexion("louis", "1.2.3.4")
    cles = r.keys("*")
    assert len(cles) == 3
    assert all(0 < r.ttl(c) <= 900 for c in cles)
    assert not any(b"louis" in c or b"1.2.3.4" in c for c in cles)


def test_redis_down_does_not_prevent_login(api_app, api_client, auth_headers, monkeypatch) -> None:
    from services import essais

    hs = redis.Redis(host="127.0.0.1", port=1, socket_connect_timeout=0.2)
    monkeypatch.setattr(essais, "stockage", essais._Redis(hs))
    api_client.post("/users", headers=auth_headers, json={"username": "louis", "email": "l@t.fr", "password": "bon"})
    assert api_client.post("/auth", headers=auth_headers, json={"username": "louis", "password": "bon"}).status_code == 200
    assert api_client.post("/auth", headers=auth_headers, json={"username": "louis", "password": "faux"}).status_code == 401
