"""Outils du coach : tout chiffre d'une réponse vient d'ici, jamais du modèle de langage.

``DECLARATIONS`` décrit les outils au modèle (format « function calling », commun à Mistral et à la
plupart des fournisseurs). ``executer`` lance celui qu'il a choisi, avec ses paramètres vérifiés.

Aucun outil n'accepte d'identifiant d'athlète : le carnet est celui de la personne connectée, fixé
par le serveur. Une question piégée ne peut donc pas faire lire les données de quelqu'un d'autre.

Les résultats sont déjà arrondis et comparés (écarts, pourcentages) : le modèle n'a rien à calculer.
Une valeur absente vaut ``None``, jamais 0 : le coach doit pouvoir dire qu'il ne sait pas.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta

from services.coach import indicateurs
from services.coach.carnet import SPORTS, Carnet, Seance
from services.coach.progres import efficience, mesurer
from services.coach.semblables import trouver_semblables

LIMITE_MAX = 20
LIGNES_MAX = 60


class ParametreInvalide(ValueError):
    """Message renvoyé au modèle pour qu'il corrige son appel."""


# --- mise en forme -----------------------------------------------------------------------------


def _arrondi(v: float | None, n: int = 1) -> float | None:
    if v is None:
        return None
    return round(v, n) if n else round(v)


def _allure(s_km: float | None) -> str | None:
    if s_km is None:
        return None
    total = round(s_km)
    return f"{total // 60}:{total % 60:02d} min/km"


def _fiche(s: Seance) -> dict:
    f = {
        "id": str(s.id), "date": s.jour.isoformat(), "sport": SPORTS.get(s.sport, s.sport), "nom": s.nom, "type": s.type,
        "duree_min": _arrondi(s.duree_min), "distance_km": _arrondi(s.distance_km, 2), "denivele_m": _arrondi(s.denivele_m, 0),
        "fc_moyenne": _arrondi(s.fc_moy, 0), "charge": _arrondi(s.charge, 0),
    }
    if s.sport == "Run":
        f["allure"] = _allure(s.allure_s_km)
    if s.resultat:
        f["resultat"], f["score"] = {"W": "victoire", "L": "défaite"}.get(s.resultat, s.resultat), s.score
    return f


def _bilan(seances: list[Seance]) -> dict:
    avec_km = [s for s in seances if s.distance_km]
    avec_dplus = [s for s in seances if s.denivele_m is not None]
    avec_fc = [s for s in seances if s.fc_moy is not None]
    duree_fc = sum(s.duree_min for s in avec_fc)
    b = {
        "seances": len(seances),
        "duree_h": _arrondi(sum(s.duree_min for s in seances) / 60),
        "distance_km": _arrondi(sum(s.distance_km for s in avec_km)) if avec_km else None,
        "denivele_m": _arrondi(sum(s.denivele_m for s in avec_dplus), 0) if avec_dplus else None,
        # Pondérée par la durée : une séance de 2 h compte plus qu'une de 20 min
        "fc_moyenne": _arrondi(sum(s.fc_moy * s.duree_min for s in avec_fc) / duree_fc, 0) if duree_fc else None,
        "charge": _arrondi(sum(s.charge for s in seances), 0),
    }
    if len(avec_fc) < len(seances):
        b["seances_sans_cardio"] = len(seances) - len(avec_fc)  # leur charge est inconnue
    courses = [s for s in avec_km if s.sport == "Run"]
    if courses and len(courses) == len(seances):
        b["allure_moyenne"] = _allure(sum(s.duree_min for s in courses) * 60 / sum(s.distance_km for s in courses))
    joues = [s for s in seances if s.resultat in ("W", "L")]
    if joues:
        b["victoires"] = sum(s.resultat == "W" for s in joues)
        b["defaites"] = len(joues) - b["victoires"]
    return b


def _periode(debut: date, fin: date) -> dict:
    return {"debut": debut.isoformat(), "fin": fin.isoformat()}


# --- outils --------------------------------------------------------------------------------------


def resume_periode(carnet: Carnet, debut: date, fin: date, sport: str | None = None) -> dict:
    return {"periode": _periode(debut, fin), **_bilan(carnet.entre(debut, fin, sport))}


def comparer_periodes(carnet: Carnet, debut_a: date, fin_a: date, debut_b: date, fin_b: date, sport: str | None = None) -> dict:
    a, b = _bilan(carnet.entre(debut_a, fin_a, sport)), _bilan(carnet.entre(debut_b, fin_b, sport))
    ecarts = {}
    for cle in ("seances", "duree_h", "distance_km", "denivele_m", "fc_moyenne", "charge"):
        if a[cle] is not None and b[cle] is not None:
            ecarts[cle] = {"difference": _arrondi(b[cle] - a[cle]),
                           "pourcentage": _arrondi(100 * (b[cle] - a[cle]) / a[cle]) if a[cle] else None}
    return {"periode_a": {**_periode(debut_a, fin_a), **a}, "periode_b": {**_periode(debut_b, fin_b), **b},
            "ecarts_b_moins_a": ecarts, "durees_en_jours": [(fin_a - debut_a).days + 1, (fin_b - debut_b).days + 1]}


def repartition(carnet: Carnet, debut: date, fin: date, par: str, sport: str | None = None) -> dict:
    seances = carnet.entre(debut, fin, sport)
    if par == "sport":
        groupes: dict[str, list[Seance]] = {}
        for s in seances:
            groupes.setdefault(SPORTS.get(s.sport, s.sport), []).append(s)
    else:
        # Semaines et mois sans séance compris : une coupure doit se voir
        groupes, jour = {}, debut
        while jour <= fin:
            groupes.setdefault(_groupe(jour, par), [])
            jour += timedelta(days=1)
        for s in seances:
            groupes[_groupe(s.jour, par)].append(s)
    if len(groupes) > LIGNES_MAX:
        raise ParametreInvalide(f"Trop de lignes ({len(groupes)}, {LIGNES_MAX} au maximum) : réduire la période ou grouper par mois")
    return {"periode": _periode(debut, fin), "par": par, "lignes": [{par: nom, **_bilan(g)} for nom, g in groupes.items()]}


def _groupe(jour: date, par: str) -> str:
    if par == "mois":
        return jour.strftime("%Y-%m")
    return "semaine du " + (jour - timedelta(days=jour.weekday())).isoformat()


_TRIS: dict[str, tuple[Callable[[Seance], bool], Callable[[Seance], float]]] = {
    # tri : (séances concernées, clé croissante)
    "plus_recente": (lambda s: True, lambda s: -s.debut.timestamp()),
    "plus_ancienne": (lambda s: True, lambda s: s.debut.timestamp()),
    "plus_longue_distance": (lambda s: bool(s.distance_km), lambda s: -s.distance_km),
    "plus_longue_duree": (lambda s: True, lambda s: -s.duree_min),
    "plus_rapide": (lambda s: bool(s.distance_km), lambda s: s.allure_s_km),
    "plus_de_denivele": (lambda s: bool(s.denivele_m), lambda s: -s.denivele_m),
    "plus_dure": (lambda s: s.fc_moy is not None, lambda s: -s.charge),
}


def lister_seances(carnet: Carnet, debut: date, fin: date, sport: str | None = None, tri: str = "plus_recente",
                   distance_min_km: float | None = None, limite: int = 5) -> dict:
    if tri == "plus_rapide" and sport is None:
        raise ParametreInvalide("Pour « plus_rapide », préciser le sport : les vitesses ne se comparent pas d'un sport à l'autre")
    garder, cle = _TRIS[tri]
    trouvees = [s for s in carnet.entre(debut, fin, sport) if garder(s) and (s.distance_km or 0) >= (distance_min_km or 0)]
    trouvees.sort(key=cle)
    return {"periode": _periode(debut, fin), "tri": tri, "total_correspondant": len(trouvees),
            "seances": [_fiche(s) for s in trouvees[:limite]]}


def zones_cardio(carnet: Carnet, debut: date, fin: date, sport: str | None = None) -> dict:
    seances = carnet.entre(debut, fin, sport)
    avec = [s for s in seances if s.zones_min]
    minutes = [sum(s.zones_min[i] for s in avec if i < len(s.zones_min)) for i in range(5)]
    total = sum(minutes)
    return {"periode": _periode(debut, fin), "seances_avec_zones": len(avec), "seances_sans_zones": len(seances) - len(avec),
            "zones": [{"zone": i + 1, "minutes": _arrondi(m, 0), "pourcentage": _arrondi(100 * m / total)}
                      for i, m in enumerate(minutes)] if total else None}


def etat_de_forme(carnet: Carnet, jour: date | None = None) -> dict:
    jour = jour or carnet.aujourd_hui
    if not carnet.seances or jour < carnet.seances[0].jour:
        return {"date": jour.isoformat(), "disponible": False, "raison": "Aucune séance enregistrée avant cette date"}
    debut = carnet.seances[0].jour
    serie = indicateurs.forme(indicateurs.charge_quotidienne(carnet.seances, debut, jour))
    p, avant = serie[-1], serie[-8] if len(serie) > 7 else None
    r = {"date": jour.isoformat(), "disponible": True,
         "forme_de_fond": _arrondi(p["forme"]), "fatigue": _arrondi(p["fatigue"]),
         "fraicheur": _arrondi(p["fraicheur"]), "lecture_fraicheur": indicateurs.lire_fraicheur(p["fraicheur"]),
         "ratio_charge_7j_28j": _arrondi(p["ratio"], 2), "lecture_ratio": indicateurs.lire_ratio(p["ratio"]),
         "forme_de_fond_il_y_a_7_jours": _arrondi(avant["forme"]) if avant else None,
         "derniere_seance": max(s.jour for s in carnet.seances if s.jour <= jour).isoformat()}
    if len(serie) < 3 * indicateurs.CONSTANTE_FORME_J:
        r["avertissement"] = "Moins de 126 jours d'historique : la forme de fond est encore sous-estimée"
    return r


def seances_semblables(carnet: Carnet, seance_id: int, limite: int = 3) -> dict:
    ref = carnet.trouver(seance_id)
    if ref is None:
        raise ParametreInvalide("Séance introuvable : utiliser un id renvoyé par lister_seances")
    trouve = trouver_semblables(ref, carnet.seances, limite)
    if trouve is None:
        return {"reference": _fiche(ref), "semblables": None, "raison": "Trop peu de séances comparables"}
    proches, au_hasard = trouve
    lignes = []
    for s, distance in proches:
        ligne = {**_fiche(s), "ecart_effort": _arrondi(distance, 2)}
        if s.fc_moy is not None and ref.fc_moy is not None:
            ligne["fc_reference_moins_celle_ci"] = _arrondi(ref.fc_moy - s.fc_moy, 0)
            if ref.distance_km:
                # Positif : la séance de référence avance plus à chaque battement
                ligne["efficience_reference_vs_celle_ci_pct"] = _arrondi(100 * (efficience(ref) / efficience(s) - 1))
        lignes.append(ligne)
    return {"reference": _fiche(ref), "semblables": lignes, "ecart_au_hasard": _arrondi(au_hasard),
            "lecture": "ecart_effort vaut 0 pour un effort identique, et ecart_au_hasard pour deux séances sans rapport"}


def progres_effort_egal(carnet: Carnet, sport: str, debut_a: date, fin_a: date, debut_b: date, fin_b: date) -> dict:
    if fin_a >= debut_b:
        raise ParametreInvalide("La période A doit se terminer avant le début de la période B")
    p = mesurer(carnet.entre(debut_a, fin_a, sport), carnet.entre(debut_b, fin_b, sport))
    r = {"sport": SPORTS[sport], "periode_a": _periode(debut_a, fin_a), "periode_b": _periode(debut_b, fin_b)}
    if isinstance(p, int):
        return {**r, "verdict": None, "paires_comparees": p, "raison": "Trop peu de séances semblables entre les deux périodes"}
    exemples = [{"recente": _fiche(b), "ancienne": _fiche(a), "fc_recente_moins_ancienne": _arrondi(b.fc_moy - a.fc_moy, 0)}
                for b, a, _ in p.paires[:3]]
    return {**r, "verdict": p.verdict, "paires_comparees": len(p.paires),
            "ecart_fc_effort_egal": _arrondi(p.ecart_fc), "intervalle_95": [_arrondi(v) for v in p.ic_fc],
            "ecart_fc_brut_non_corrige": _arrondi(p.ecart_brut_fc), "paires_les_plus_proches": exemples,
            "lecture": "Battements par minute, B moins A : négatif = le cœur travaille moins pour le même effort. "
                       "« non concluant » = l'écart peut venir du hasard. Chaleur, fatigue et capteur jouent aussi"}


# --- déclaration au modèle -------------------------------------------------------------------------

_DATE = {"type": "string", "description": "AAAA-MM-JJ, jour compris"}
_SPORT = {"type": "string", "enum": list(SPORTS), "description": "Omettre pour tous les sports"}
_BORNES = {"debut": _DATE, "fin": _DATE}


def _limite(defaut: int) -> dict:
    return {"type": "integer", "minimum": 1, "maximum": LIMITE_MAX, "description": f"{defaut} par défaut"}


# nom : (fonction, description, paramètres, obligatoires)
_OUTILS: dict[str, tuple[Callable[..., dict], str, dict, list[str]]] = {
    "resume_periode": (
        resume_periode,
        "Totaux d'une période : séances, durée, distance, dénivelé, cardio, charge, allure moyenne en course, "
        "victoires et défaites en tennis.",
        {**_BORNES, "sport": _SPORT}, ["debut", "fin"]),
    "comparer_periodes": (
        comparer_periodes,
        "Compare deux périodes (A puis B) et donne les écarts, B moins A, déjà calculés. À utiliser pour toute "
        "progression ou évolution entre deux dates.",
        {"debut_a": _DATE, "fin_a": _DATE, "debut_b": _DATE, "fin_b": _DATE, "sport": _SPORT},
        ["debut_a", "fin_a", "debut_b", "fin_b"]),
    "repartition": (
        repartition,
        "Totaux ligne par ligne, par semaine, par mois ou par sport. Pour une tendance, la meilleure semaine, une coupure.",
        {**_BORNES, "par": {"type": "string", "enum": ["semaine", "mois", "sport"]}, "sport": _SPORT}, ["debut", "fin", "par"]),
    "lister_seances": (
        lister_seances,
        "Séances d'une période, triées : dernière, plus longue, plus rapide, plus dure… Donne leur id.",
        {**_BORNES, "sport": _SPORT, "tri": {"type": "string", "enum": list(_TRIS), "description": "plus_recente par défaut"},
         "distance_min_km": {"type": "number", "minimum": 0}, "limite": _limite(5)}, ["debut", "fin"]),
    "zones_cardio": (
        zones_cardio, "Temps passé dans chaque zone cardiaque, de 1 (très facile) à 5 (maximale), en minutes et en pourcentage.",
        {**_BORNES, "sport": _SPORT}, ["debut", "fin"]),
    "etat_de_forme": (
        etat_de_forme,
        "Forme de fond, fatigue, fraîcheur et ratio de charge à une date (aujourd'hui par défaut), avec leur lecture.",
        {"jour": _DATE}, []),
    "seances_semblables": (
        seances_semblables,
        "Séances passées dont l'effort (distance, allure, dénivelé) ressemble le plus à une séance donnée, avec l'écart "
        "de fréquence cardiaque. Pour savoir si un même effort devient plus facile.",
        {"seance_id": {"type": "string", "description": "id renvoyé par lister_seances"}, "limite": _limite(3)}, ["seance_id"]),
    "progres_effort_egal": (
        progres_effort_egal,
        "Mesure le progrès entre une période ancienne (A) et une récente (B) en comparant des séances semblables deux à deux : "
        "verdict, écart de fréquence cardiaque et marge d'erreur. À utiliser pour « est-ce que je progresse ? » en course ou natation.",
        {"sport": {"type": "string", "enum": ["Run", "Swim"]}, "debut_a": _DATE, "fin_a": _DATE, "debut_b": _DATE, "fin_b": _DATE},
        ["sport", "debut_a", "fin_a", "debut_b", "fin_b"]),
}

DECLARATIONS = [
    {"type": "function", "function": {
        "name": nom, "description": description,
        "parameters": {"type": "object", "properties": proprietes, "required": requis, "additionalProperties": False}}}
    for nom, (_, description, proprietes, requis) in _OUTILS.items()
]


# --- exécution ---------------------------------------------------------------------------------------


def _convertir(nom: str, valeur, schema: dict):
    if schema is _DATE:
        try:
            return date.fromisoformat(valeur)
        except (TypeError, ValueError):
            raise ParametreInvalide(f"{nom} : date attendue au format AAAA-MM-JJ") from None
    if nom == "seance_id":
        try:
            return int(valeur)
        except (TypeError, ValueError):
            raise ParametreInvalide("seance_id : utiliser un id renvoyé par lister_seances") from None
    if "enum" in schema:
        if valeur not in schema["enum"]:
            raise ParametreInvalide(f"{nom} : valeurs possibles {', '.join(schema['enum'])}")
        return valeur
    attendu = int if schema["type"] == "integer" else (int, float)
    if isinstance(valeur, bool) or not isinstance(valeur, attendu):
        raise ParametreInvalide(f"{nom} : nombre attendu")
    if not schema.get("minimum", valeur) <= valeur <= schema.get("maximum", valeur):
        raise ParametreInvalide(f"{nom} : hors limites ({schema.get('minimum', '-')} à {schema.get('maximum', '-')})")
    return valeur


def executer(nom: str, arguments: dict, carnet: Carnet) -> dict:
    """Lance un outil. Un appel incorrect renvoie ``{"erreur": …}``, que le modèle peut lire et corriger."""
    try:
        if nom not in _OUTILS:
            raise ParametreInvalide(f"Outil inconnu. Outils possibles : {', '.join(_OUTILS)}")
        if not isinstance(arguments, dict):
            raise ParametreInvalide("Les paramètres doivent former un objet JSON")
        fonction, _, proprietes, requis = _OUTILS[nom]
        if inconnus := set(arguments) - set(proprietes):
            raise ParametreInvalide(f"Paramètres inconnus : {', '.join(sorted(inconnus))}")
        donnes = {k: _convertir(k, v, proprietes[k]) for k, v in arguments.items() if v is not None}
        if manquants := [r for r in requis if r not in donnes]:
            raise ParametreInvalide(f"Paramètres manquants : {', '.join(manquants)}")
        for d, f in (("debut", "fin"), ("debut_a", "fin_a"), ("debut_b", "fin_b")):
            if d in donnes and donnes[f] < donnes[d]:
                raise ParametreInvalide(f"{f} est avant {d}")
            if d in donnes and (donnes[f] - donnes[d]).days > 366 * 20:
                raise ParametreInvalide(f"Période trop longue entre {d} et {f} (20 ans au maximum)")
        if "jour" in donnes and donnes["jour"] > carnet.aujourd_hui:
            raise ParametreInvalide("jour est dans le futur : l'état de forme à venir n'est pas calculable")
        return fonction(carnet, **donnes)
    except ParametreInvalide as e:
        return {"erreur": str(e)}
