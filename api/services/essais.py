"""Limite les essais ratés (mot de passe, code à 6 chiffres) pour empêcher de les deviner.

Chaque essai est compté AVANT la vérification, par une opération atomique : des requêtes
envoyées en parallèle ne peuvent donc pas passer sous la limite. Un essai réussi est décompté.

Compteurs dans Redis (``REDIS_URL``), partagés par tous les processus de l'API. Sans Redis
(développement), ils restent dans la mémoire du processus. Si Redis tombe, on laisse passer :
une panne ne doit pas empêcher tout le monde de se connecter.
"""

from __future__ import annotations

import hashlib
import logging
import os
import threading
import time

import redis

log = logging.getLogger("altarun.essais")
FENETRE_S = 900

# Incrémente, et pose l'expiration au premier essai : la fenêtre ne se prolonge pas à chaque essai
_COMPTER = """
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {n, redis.call('TTL', KEYS[1])}
"""


class TropDEssais(Exception):
    def __init__(self, attente_s: int):
        super().__init__("trop d'essais")
        self.attente_s = max(1, attente_s)
        minutes = -(-self.attente_s // 60)
        self.message = f"Trop d'essais. Réessaie dans {minutes} minute{'s' if minutes > 1 else ''}."


class _Memoire:
    def __init__(self):
        self._verrou = threading.Lock()
        self._compteurs: dict[str, tuple[int, float]] = {}

    def compter(self, cle: str) -> tuple[int, int]:
        with self._verrou:
            now = time.monotonic()
            n, fin = self._compteurs.get(cle, (0, 0.0))
            if fin <= now:
                n, fin = 0, now + FENETRE_S
            self._compteurs[cle] = (n + 1, fin)
            return n + 1, int(fin - now)

    def decompter(self, cle: str) -> None:
        with self._verrou:
            if cle in self._compteurs:
                n, fin = self._compteurs[cle]
                self._compteurs[cle] = (max(0, n - 1), fin)

    def effacer(self, cle: str) -> None:
        with self._verrou:
            self._compteurs.pop(cle, None)


class _Redis:
    def __init__(self, client):
        self._client = client

    def compter(self, cle: str) -> tuple[int, int]:
        n, ttl = self._client.eval(_COMPTER, 1, cle, FENETRE_S)
        return int(n), int(ttl)

    def decompter(self, cle: str) -> None:
        # Seulement si la clé existe encore : DECR en créerait une négative et sans expiration
        self._client.eval("if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('DECR', KEYS[1]) end", 1, cle)

    def effacer(self, cle: str) -> None:
        self._client.delete(cle)


def _stockage():
    url = os.environ.get("REDIS_URL", "").strip()
    if not url:
        return _Memoire()
    return _Redis(redis.Redis.from_url(url, socket_timeout=1, socket_connect_timeout=1))


stockage = _stockage()


def _cle(genre: str, *parties: str) -> str:
    # Haché : ni nom d'utilisateur ni adresse IP en clair dans Redis, et longueur fixe
    empreinte = hashlib.sha256("\0".join(parties).encode()).hexdigest()[:32]
    return f"altarun:essais:{genre}:{empreinte}"


class Tentative:
    """Un essai en cours. ``limites`` : liste de (clé, maximum d'échecs par fenêtre)."""

    def __init__(self, limites: list[tuple[str, int]]):
        self.cles = [c for c, _ in limites]
        attente = 0
        try:
            for cle, maximum in limites:
                n, ttl = stockage.compter(cle)
                if n > maximum:
                    attente = max(attente, ttl)
        except redis.RedisError as e:
            log.warning("Redis indisponible, essais non limités : %s", type(e).__name__)
            return
        if attente:
            raise TropDEssais(attente)

    def reussie(self) -> None:
        """Le premier compteur (compte et adresse) repart de zéro, les autres oublient cet essai."""
        try:
            stockage.effacer(self.cles[0])
            for cle in self.cles[1:]:
                stockage.decompter(cle)
        except redis.RedisError as e:
            log.warning("Redis indisponible, essais non limités : %s", type(e).__name__)


def connexion(compte: str, ip: str) -> Tentative:
    compte = compte.strip().lower()
    return Tentative([
        (_cle("compte-ip", compte, ip), 5),
        (_cle("ip", ip), 30),  # une adresse qui essaie beaucoup de comptes ; large pour un réseau d'école
        (_cle("compte", compte), 100),  # attaque répartie sur beaucoup d'adresses
    ])


def code_2fa(compte: str) -> Tentative:
    # Il faut déjà le bon mot de passe pour arriver ici : on compte par compte, toutes adresses confondues
    return Tentative([(_cle("2fa", compte.strip().lower()), 5)])
