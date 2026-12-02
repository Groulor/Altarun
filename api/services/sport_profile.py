"""Validation du profil sportif.

Le profil est saisi dans le navigateur mais validé ici : l'API ne stocke jamais
une valeur hors bornes, quel que soit le client qui l'envoie.
"""

from __future__ import annotations

import re
from datetime import date

SPORTS = ("Run", "Tennis", "Swim", "Golf", "RockClimbing")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class ProfileError(ValueError):
    """Profil invalide ; le message est affichable tel quel."""


def _number(value, name: str, lo: float, hi: float, integer: bool = False) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ProfileError(f"{name} doit être un nombre")
    if not lo <= value <= hi:
        raise ProfileError(f"{name} doit être compris entre {lo:g} et {hi:g}")
    return int(round(value)) if integer else float(value)


def validate(payload: dict) -> dict:
    """Renvoie un profil normalisé ou lève ``ProfileError``."""
    if not isinstance(payload, dict):
        raise ProfileError("Profil attendu au format JSON objet")

    hr_max = _number(payload.get("hrMax"), "FC max", 120, 230, integer=True)
    hr_rest = _number(payload.get("hrRest"), "FC de repos", 30, 110, integer=True)
    if hr_rest >= hr_max:
        raise ProfileError("La FC de repos doit être inférieure à la FC max")

    targets_in = payload.get("targets")
    if not isinstance(targets_in, dict):
        raise ProfileError("Objectifs hebdomadaires manquants")
    targets = {s: _number(targets_in.get(s, 0), f"Objectif {s}", 0, 300) for s in SPORTS}

    race = payload.get("race")
    if race is not None:
        if not isinstance(race, dict):
            raise ProfileError("Course visée invalide")
        name = str(race.get("name", "")).strip()
        if not 1 <= len(name) <= 80:
            raise ProfileError("Le nom de la course doit faire entre 1 et 80 caractères")
        day = str(race.get("date", ""))
        if not DATE_RE.match(day):
            raise ProfileError("Date de course attendue au format AAAA-MM-JJ")
        try:
            date.fromisoformat(day)
        except ValueError as exc:
            raise ProfileError("Date de course invalide") from exc
        race = {
            "name": name,
            "date": day,
            "distanceKm": _number(race.get("distanceKm"), "Distance", 1, 250),
            "targetSec": _number(race.get("targetSec"), "Chrono visé", 60, 7 * 86400, integer=True),
        }

    golf_in = payload.get("golf") or {}
    golf = {
        "rating": _number(golf_in.get("rating", 72), "SR du parcours", 50, 85),
        "slope": _number(golf_in.get("slope", 113), "Slope du parcours", 55, 155, integer=True),
    }
    return {"hrMax": hr_max, "hrRest": hr_rest, "targets": targets, "race": race, "golf": golf}
