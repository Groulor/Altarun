"""Chiffrement des jetons : aller-retour, rotation de clé, erreurs claires."""

from __future__ import annotations

import pytest
from cryptography.fernet import Fernet


@pytest.fixture
def ch(api_app):
    import database.chiffrement as ch

    return ch


def test_roundtrip_and_ciphertext_hides_value(ch) -> None:
    jeton = ch.chiffrer("a1b2c3-jeton-strava")
    assert ch.est_chiffre(jeton)
    assert "jeton-strava" not in jeton
    assert ch.chiffrer("a1b2c3-jeton-strava") != jeton  # chiffré aléatoire
    assert ch.dechiffrer(jeton) == "a1b2c3-jeton-strava"


def test_key_rotation(ch, monkeypatch) -> None:
    ancienne = Fernet.generate_key().decode()
    nouvelle = Fernet.generate_key().decode()
    monkeypatch.setenv(ch.ENV_KEYS, ancienne)
    jeton = ch.chiffrer("secret")
    # Nouvelle clé en tête, ancienne gardée : on lit encore l'ancien chiffré
    monkeypatch.setenv(ch.ENV_KEYS, f"{nouvelle},{ancienne}")
    assert ch.dechiffrer(jeton) == "secret"
    rechiffre = ch.rechiffrer(jeton)
    # L'ancienne clé retirée : seul le rechiffré reste lisible
    monkeypatch.setenv(ch.ENV_KEYS, nouvelle)
    assert ch.dechiffrer(rechiffre) == "secret"
    with pytest.raises(ch.ChiffrementError, match="impossible à déchiffrer"):
        ch.dechiffrer(jeton)


def test_missing_or_invalid_key(ch, monkeypatch) -> None:
    monkeypatch.setenv(ch.ENV_KEYS, "")
    with pytest.raises(ch.ChiffrementError, match="manquant"):
        ch.chiffrer("x")
    monkeypatch.setenv(ch.ENV_KEYS, "pas-une-cle")
    with pytest.raises(ch.ChiffrementError, match="clé invalide"):
        ch.chiffrer("x")


def test_tampered_value_is_rejected(ch) -> None:
    jeton = ch.chiffrer("secret")
    altere = jeton[:-6] + ("A" if jeton[-6] != "A" else "B") + jeton[-5:]
    with pytest.raises(ch.ChiffrementError):
        ch.dechiffrer(altere)
