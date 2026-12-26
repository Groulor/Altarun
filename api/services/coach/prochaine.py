"""« Quelle est ma prochaine séance, et pourquoi ? »

La séance est choisie ici, par des règles lisibles et testées, jamais par le modèle de langage : il
ne fait qu'expliquer. Chaque règle qui s'applique laisse une raison, avec le fait chiffré qui la
déclenche. Les règles sont examinées dans l'ordre, de la plus prudente à la plus ambitieuse.

Deux limites ne sont jamais dépassées, quelle que soit la séance :
- aucune sortie de plus de 110 % de la plus longue des 30 derniers jours (voir preparation.py) ;
- jamais deux jours difficiles de suite.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta

from services.coach import indicateurs
from services.coach.carnet import Carnet, Seance
from services.coach.predictions import estimer
from services.coach.preparation import PROGRESSION, reperes

TYPES_DURS = {"intervals", "tempo", "race"}
MINUTES_INTENSES = 15  # en zones 4 et 5 : au-delà, la séance compte comme difficile, quel que soit le sport
CHARGE_JOUR_LEGER = 30  # en dessous (marche, golf tranquille), la journée ne compte pas comme un entraînement
PART_LONGUE = 0.4  # sortie longue sans course visée : part du volume hebdomadaire
KM_MIN, KM_REPRISE = 3.0, 4.0


@dataclass
class Proposition:
    type: str  # repos | facile | longue | qualite | course
    titre: str
    raisons: list[str]
    km: float | None = None
    allure_s_km: tuple[float, float] | None = None
    contenu: list[str] = field(default_factory=list)


def est_dure(s: Seance) -> bool:
    return s.type in TYPES_DURS or (s.zones_min is not None and sum(s.zones_min[3:5]) >= MINUTES_INTENSES)


def allure_facile(carnet: Carnet) -> float | None:
    """Allure moyenne des sorties tranquilles des 6 dernières semaines."""
    fin = carnet.aujourd_hui
    s = [x for x in carnet.entre(fin - timedelta(days=41), fin, "Run") if x.distance_km and not est_dure(x)]
    return sum(x.duree_min for x in s) * 60 / sum(x.distance_km for x in s) if s else None


def _km(v: float) -> str:
    return f"{v:.1f}".replace(".", ",") + " km"


def proposer(carnet: Carnet) -> Proposition:
    """Séance de course proposée pour demain."""
    jour = carnet.aujourd_hui
    demain = jour + timedelta(days=1)
    toutes = [s for s in carnet.seances if s.jour <= jour]
    courses = [s for s in toutes if s.sport == "Run" and s.distance_km]
    recentes = [s for s in courses if s.jour > jour - timedelta(days=30)]

    # Course visée : ses tout derniers jours passent avant le reste
    visee = carnet.course if carnet.course and carnet.course.jour > jour else None
    reste = (visee.jour - demain).days if visee else None
    if visee and reste == 0:
        return Proposition("course", f"Jour J : {visee.nom}", [f"Ta course de {_km(visee.distance_km)} est demain"], visee.distance_km)
    if visee and reste == 1:
        return Proposition("repos", "Repos, ou 15 à 20 min de footing très souple", [f"Ta course « {visee.nom} » est dans 2 jours"])

    if not recentes:
        return Proposition("facile", "Reprise : footing facile, en marchant si besoin",
                           ["Aucune course à pied depuis 30 jours : on reprend court et facile"], KM_REPRISE)

    # --- faits ---
    serie = indicateurs.forme(indicateurs.charge_quotidienne(toutes, toutes[0].jour, jour))[-1]
    fraicheur, ratio = serie["fraicheur"], serie["ratio"]
    dures = [s for s in toutes if est_dure(s)]
    depuis_dure = (demain - dures[-1].jour).days if dures else None
    charge_du_jour: dict = {}
    for s in toutes:
        charge_du_jour[s.jour] = charge_du_jour.get(s.jour, 0) + s.charge
    actifs = {j for j, c in charge_du_jour.items() if c >= CHARGE_JOUR_LEGER}
    suite = 0
    while jour - timedelta(days=suite) in actifs:
        suite += 1
    longue_30 = max(s.distance_km for s in recentes)
    volume = sum(s.distance_km for s in courses if s.jour > jour - timedelta(days=28)) / 4
    six_jours = [s for s in courses if s.jour > jour - timedelta(days=6)]  # avec demain : 7 jours glissants
    fait = sum(s.distance_km for s in six_jours)
    frequence = min(6, max(2, round(sum(s.jour > jour - timedelta(days=28) for s in courses) / 4)))

    # --- repos ---
    derniere_course = next((s for s in reversed(courses) if s.type == "race"), None)
    if derniere_course:
        recup, depuis = max(2, round(derniere_course.distance_km / 5)), (demain - derniere_course.jour).days
        if depuis <= recup:
            return Proposition("repos", "Repos, marche ou vélo tranquille",
                               [f"Course de {_km(derniere_course.distance_km)} il y a {depuis} jour{'s' if depuis > 1 else ''} : "
                                f"compte {recup} jours de récupération"])
    if fraicheur < -30:
        return Proposition("repos", "Repos complet", [f"Ta fraîcheur est à {fraicheur:.0f} : la fatigue domine nettement"])
    if ratio is not None and ratio > 1.5:
        return Proposition("repos", "Repos complet",
                           [f"Ta charge des 7 derniers jours vaut {ratio:.2f} fois ton habitude : le corps doit l'absorber".replace(".", ",")])
    if suite >= 6:
        return Proposition("repos", "Repos complet", [f"{suite} jours d'entraînement de suite, tous sports confondus"])
    if len(six_jours) >= frequence:
        return Proposition("repos", "Repos, ou un autre sport tranquille",
                           [f"Déjà {len(six_jours)} sorties en 6 jours, pour une habitude de {frequence} par semaine"])

    # --- volume permis ---
    raisons, facteur = [], PROGRESSION
    affutage = None
    if visee and visee.distance_km <= 42.195:
        affutage = reperes(visee.distance_km)[2] * 7
    en_affutage = affutage is not None and reste <= affutage
    if en_affutage:
        facteur = 0.5 if reste <= 7 else 0.75 if reste <= 14 else 0.9
        raisons.append(f"Ta course est dans {reste + 1} jours : on réduit le volume pour arriver frais")
    plafond = PROGRESSION * longue_30
    km_restants = min(facteur * volume - fait, plafond)
    if km_restants < KM_MIN:
        return Proposition("repos", "Repos, ou un autre sport tranquille",
                           [*raisons, f"Déjà {_km(fait)} en 6 jours, pour une moyenne de {_km(volume)} par semaine"])
    facile = allure_facile(carnet)
    allure = (facile - 10, facile + 20) if facile else None
    sorties_restantes = max(1, frequence - len(six_jours))
    km_facile = max(KM_MIN, min(km_restants / sorties_restantes, 0.7 * longue_30, km_restants))

    # --- choix ---
    if depuis_dure is not None and depuis_dure <= 1:
        return Proposition("facile", "Footing facile", [*raisons, "Séance difficile aujourd'hui : jamais deux jours durs de suite"],
                           km_facile, allure)
    if fraicheur < -10 or (ratio is not None and ratio > 1.3):
        cause = f"fraîcheur à {fraicheur:.0f}" if fraicheur < -10 else f"charge à {ratio:.2f} fois ton habitude".replace(".", ",")
        return Proposition("facile", "Footing facile", [*raisons, f"Fatigue présente ({cause}) : on entretient sans en rajouter"], km_facile, allure)

    seuil_longue = 0.8 * longue_30
    depuis_longue = min((demain - s.jour).days for s in recentes if s.distance_km >= seuil_longue)
    # On vise le repère de la course (ou une part du volume), sans allonger pour le plaisir d'allonger
    visee_longue = reperes(visee.distance_km)[1] if affutage is not None else PART_LONGUE * volume
    km_longue = min(km_restants, plafond, max(visee_longue, seuil_longue))
    if depuis_longue >= 7 and km_longue >= seuil_longue and not (en_affutage and reste <= 10):
        return Proposition("longue", "Sortie longue, à allure facile",
                           [*raisons, f"Dernière sortie longue il y a {depuis_longue} jours",
                            f"Ta plus longue sortie des 30 derniers jours fait {_km(longue_30)} : on ne dépasse jamais 110 % de cette distance"],
                           km_longue, allure)

    if (depuis_dure is None or depuis_dure >= 3) and km_restants >= 6 and not (en_affutage and reste <= 3):
        qualite = _qualite(carnet, visee, km_restants, en_affutage)
        if qualite:
            titre, km, allure_q, contenu = qualite
            quand = f"Dernière séance difficile il y a {depuis_dure} jours" if depuis_dure else "Aucune séance difficile récente"
            return Proposition("qualite", titre, [*raisons, quand, f"Fraîcheur à {fraicheur:.0f} : tu es prêt à accélérer"], km, allure_q, contenu)
    return Proposition("facile", "Footing facile", [*raisons, "La base de l'entraînement : du volume sans fatigue"], km_facile, allure)


def _qualite(carnet: Carnet, visee, km_restants: float, en_affutage: bool):
    """Fractionné calé sur l'allure de la course visée, ou sur l'allure 10 km sans objectif."""
    cible = visee.distance_km if visee and 5 <= visee.distance_km <= 21.1 else 10.0
    e = estimer(carnet, cible)
    if e is None:
        return None
    # Objectif de l'athlète seulement s'il est crédible aujourd'hui ; sinon, l'allure estimée
    secondes = visee.objectif_s if visee and cible == visee.distance_km and visee.objectif_s and e.bas <= visee.objectif_s else e.secondes
    allure = secondes / cible
    # Échauffement et retour au calme : 3 à 5 km ; le rapide ne dépasse pas la moitié de la séance
    repetitions = max(3, min(3 if en_affutage else 6, int(km_restants / 2 // 1)))
    km = min(km_restants, repetitions * 1.25 + 4)
    nom = {5.0: "5 km", 10.0: "10 km"}.get(cible, "semi" if cible > 21 else _km(cible))
    return (f"Fractionné : {repetitions} × 1 000 m à allure {nom}", km, (allure - 2, allure + 2),  # noqa: RUF001
            ["15 à 20 min de footing facile", f"{repetitions} × 1 000 m, 2 min de trot entre chaque", "10 min très souples"])  # noqa: RUF001
