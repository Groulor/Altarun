"""Le carnet d'entraînement d'un seul athlète, en mémoire : la seule source des outils du coach."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from services.coach.indicateurs import trimp

SPORTS = {"Run": "course", "Swim": "natation", "Tennis": "tennis", "RockClimbing": "escalade", "Golf": "golf"}


@dataclass(frozen=True)
class Seance:
    id: int
    debut: datetime
    sport: str
    nom: str
    type: str | None
    duree_min: float
    distance_km: float | None
    denivele_m: float | None
    fc_moy: float | None
    fc_max: float | None
    zones_min: tuple[float, ...] | None
    resultat: str | None
    score: str | None
    charge: float

    @property
    def jour(self) -> date:
        return self.debut.date()

    @property
    def allure_s_km(self) -> float | None:
        return self.duree_min * 60 / self.distance_km if self.distance_km else None


@dataclass(frozen=True)
class CourseVisee:
    nom: str
    jour: date
    distance_km: float
    objectif_s: int | None = None


@dataclass(frozen=True)
class Carnet:
    """``aujourd_hui`` est fourni par l'appelant : les outils ne lisent jamais l'horloge."""

    seances: tuple[Seance, ...]
    aujourd_hui: date
    course: CourseVisee | None = None

    @classmethod
    def depuis_contrat(cls, activites: list[dict], fc_repos: float, fc_max: float, aujourd_hui: date,
                       course: dict | None = None) -> Carnet:
        """Construit le carnet depuis des lignes au contrat ``fct_activities``.

        ``course`` : objectif du profil sportif (``name``, ``date``, ``distanceKm``, ``targetSec``).
        """
        seances = [
            Seance(
                id=int(a["activity_id"]), debut=datetime.fromisoformat(a["start_date_local"]), sport=a["sport_type"],
                nom=a.get("name") or "", type=a.get("workout_type"), duree_min=float(a["moving_time_min"]),
                distance_km=a.get("distance_km"), denivele_m=a.get("elevation_gain_m"), fc_moy=a.get("avg_hr"),
                fc_max=a.get("max_hr"), zones_min=tuple(a["hr_zones_min"]) if a.get("hr_zones_min") else None,
                resultat=a.get("result"), score=a.get("score"),
                charge=trimp(float(a["moving_time_min"]), a.get("avg_hr"), fc_repos, fc_max),
            )
            for a in activites
        ]
        visee = CourseVisee(course["name"], date.fromisoformat(course["date"]), float(course["distanceKm"]),
                            course.get("targetSec")) if course else None
        return cls(tuple(sorted(seances, key=lambda s: (s.debut, s.id))), aujourd_hui, visee)

    def entre(self, debut: date, fin: date, sport: str | None = None) -> list[Seance]:
        """Séances du ``debut`` à la ``fin`` incluses."""
        return [s for s in self.seances if debut <= s.jour <= fin and sport in (None, s.sport)]

    def trouver(self, id_: int) -> Seance | None:
        return next((s for s in self.seances if s.id == id_), None)
