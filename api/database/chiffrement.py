"""Chiffrement au repos des secrets stockés en base (jetons Strava).

Les clés viennent de ``STRAVA_TOKEN_KEYS`` : une ou plusieurs clés Fernet séparées par
des virgules. La première chiffre ; toutes savent déchiffrer, ce qui permet de changer
de clé sans interruption (voir ``docs/exploitation/cles-de-chiffrement.md``).

Générer une clé :
    python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

Fernet = AES-128-CBC + HMAC-SHA256 : un jeton modifié ou chiffré avec une autre clé est
détecté et refusé, jamais déchiffré en une valeur fausse.
"""

from __future__ import annotations

import os

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from sqlalchemy import Text
from sqlalchemy.types import TypeDecorator

ENV_KEYS = "STRAVA_TOKEN_KEYS"
_cache: tuple[str, MultiFernet] | None = None


class ChiffrementError(RuntimeError):
    """Clé absente ou invalide, ou valeur impossible à déchiffrer."""


def _fernet() -> MultiFernet:
    """MultiFernet construit depuis l'environnement (recalculé si la variable change)."""
    global _cache
    raw = os.environ.get(ENV_KEYS, "").strip()
    if _cache and _cache[0] == raw:
        return _cache[1]
    keys = [k.strip() for k in raw.split(",") if k.strip()]
    if not keys:
        raise ChiffrementError(
            f"{ENV_KEYS} manquant : impossible de lire ou d'écrire un jeton Strava. "
            "Générer une clé (voir database/chiffrement.py) et la placer dans api/.env."
        )
    try:
        multi = MultiFernet([Fernet(k) for k in keys])
    except ValueError as e:
        raise ChiffrementError(f"{ENV_KEYS} contient une clé invalide : {e}") from None
    _cache = (raw, multi)
    return multi


def chiffrer(valeur: str) -> str:
    return _fernet().encrypt(valeur.encode()).decode()


def dechiffrer(jeton: str) -> str:
    try:
        return _fernet().decrypt(jeton.encode()).decode()
    except InvalidToken:
        raise ChiffrementError(
            "Valeur impossible à déchiffrer : clé absente de STRAVA_TOKEN_KEYS ou donnée altérée"
        ) from None


def rechiffrer(jeton: str) -> str:
    """Rechiffre avec la première clé (rotation). Lève une erreur si aucune clé ne convient."""
    try:
        return _fernet().rotate(jeton.encode()).decode()
    except InvalidToken:
        raise ChiffrementError("Valeur impossible à rechiffrer : aucune clé connue ne la déchiffre") from None


def est_chiffre(valeur: str) -> bool:
    """Vrai si la valeur ressemble à un jeton Fernet (préfixe de version 0x80 en base64)."""
    return valeur.startswith("gAAAAA")


class TexteChiffre(TypeDecorator):
    """Colonne texte chiffrée de façon transparente : l'application lit et écrit du clair,
    la base ne voit que le chiffré.

    Le chiffré est aléatoire (deux chiffrements d'une même valeur diffèrent) : on ne peut
    donc pas filtrer une requête sur une colonne chiffrée, ce qui n'est jamais utile ici.
    """

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else chiffrer(value)

    def process_result_value(self, value, dialect):
        return None if value is None else dechiffrer(value)
