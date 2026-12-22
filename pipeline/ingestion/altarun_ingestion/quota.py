"""Limiteur du quota Strava partagé par tous les workers (ADR 0002).

Strava compte les appels de **toute l'application**, dans deux fenêtres : 15 minutes
(remises à zéro à 0, 15, 30, 45 de chaque heure) et la journée (minuit UTC). Chaque
worker demande ici l'autorisation avant chaque appel. La vérification et l'incrément
se font en une seule opération Redis (script Lua, atomique) : deux workers ne peuvent
pas prendre la dernière place en même temps.

Priorités : chaque type de travail doit laisser une part du quota libre, pour que les
séances du jour passent toujours.

| priorité         | part à laisser libre                   | file (ADR 0002 / 0008)    |
|------------------|----------------------------------------|---------------------------|
| seances          | 0 %                                    | strava-events             |
| enrichissement   | 20 %                                   | strava-enrich             |
| historique       | 40 %                                   | strava-backfill           |
| detail_soir      | 40 % (15 min) et 30 % du jour, après 20 h UTC | strava-backfill-detail |

Les compteurs sont recalés sur l'usage annoncé par Strava à chaque réponse : Strava fait foi.
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from datetime import datetime, timezone

FENETRE_S = 900
JOUR_S = 86400

RESERVES = {
    # priorité : (part libre sur 15 min, part libre sur le jour)
    "seances": (0.0, 0.0),
    "enrichissement": (0.20, 0.20),
    "historique": (0.40, 0.40),
    "detail_soir": (0.40, 0.30),
}
HEURE_DEBUT_DETAIL_SOIR = 20  # UTC

# KEYS : compteur 15 min, compteur jour
# ARGV : plafond 15 min, plafond jour, ttl 15 min, ttl jour
_PRENDRE = """
local c15 = tonumber(redis.call('GET', KEYS[1]) or '0')
local cj = tonumber(redis.call('GET', KEYS[2]) or '0')
if c15 + 1 > tonumber(ARGV[1]) or cj + 1 > tonumber(ARGV[2]) then
  return {0, c15, cj}
end
c15 = redis.call('INCR', KEYS[1])
cj = redis.call('INCR', KEYS[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
redis.call('EXPIRE', KEYS[2], ARGV[4])
return {1, c15, cj}
"""

# Fixe chaque compteur au maximum de sa valeur et de celle annoncée par Strava
_RECALER = """
for i = 1, 2 do
  local actuel = tonumber(redis.call('GET', KEYS[i]) or '0')
  local annonce = tonumber(ARGV[i])
  if annonce > actuel then
    redis.call('SET', KEYS[i], annonce, 'EX', ARGV[i + 2])
  end
end
return 1
"""


@dataclass(frozen=True)
class Decision:
    autorise: bool
    attente_s: float = 0.0  # si refusé : temps conseillé avant de redemander
    utilise_15min: int = 0
    utilise_jour: int = 0


class Limiteur:
    def __init__(self, redis, limite_15min: int, limite_jour: int, horloge=time.time, prefixe="altarun:quota"):
        self.redis = redis
        self.limite_15min = limite_15min
        self.limite_jour = limite_jour
        self.horloge = horloge
        self.prefixe = prefixe
        self._prendre = redis.register_script(_PRENDRE)
        self._recaler = redis.register_script(_RECALER)

    def _cles(self, maintenant: float) -> tuple[str, str]:
        fenetre = int(maintenant // FENETRE_S)
        jour = datetime.fromtimestamp(maintenant, tz=timezone.utc).strftime("%Y%m%d")
        return f"{self.prefixe}:15min:{fenetre}", f"{self.prefixe}:jour:{jour}"

    def _attente(self, maintenant: float, jour_epuise: bool) -> float:
        if jour_epuise:
            return JOUR_S - (maintenant % JOUR_S) + 1
        return FENETRE_S - (maintenant % FENETRE_S) + 1

    def acquerir(self, priorite: str) -> Decision:
        """Réserve un appel Strava pour ``priorite``. Ne bloque jamais : renvoie le temps d'attente si refusé."""
        if priorite not in RESERVES:
            raise ValueError(f"Priorité inconnue : {priorite}")
        maintenant = self.horloge()
        if priorite == "detail_soir":
            heure = datetime.fromtimestamp(maintenant, tz=timezone.utc).hour
            if heure < HEURE_DEBUT_DETAIL_SOIR:
                debut_soir = (maintenant // JOUR_S) * JOUR_S + HEURE_DEBUT_DETAIL_SOIR * 3600
                return Decision(False, debut_soir - maintenant)
        part15, partj = RESERVES[priorite]
        plafond15 = self.limite_15min - math.ceil(self.limite_15min * part15)
        plafondj = self.limite_jour - math.ceil(self.limite_jour * partj)
        k15, kj = self._cles(maintenant)
        ok, c15, cj = self._prendre(keys=[k15, kj], args=[plafond15, plafondj, FENETRE_S + 60, JOUR_S + 3600])
        if ok:
            return Decision(True, 0.0, int(c15), int(cj))
        return Decision(False, self._attente(maintenant, int(cj) + 1 > plafondj), int(c15), int(cj))

    def recaler(self, usage_15min: int, usage_jour: int) -> None:
        """Strava fait foi : on adopte son décompte s'il est supérieur au nôtre (autres processus, autres outils)."""
        k15, kj = self._cles(self.horloge())
        self._recaler(keys=[k15, kj], args=[usage_15min, usage_jour, FENETRE_S + 60, JOUR_S + 3600])

    def epuiser_fenetre(self) -> None:
        """Après un 429 : plus personne n'appelle Strava avant la prochaine fenêtre de 15 min."""
        self.recaler(self.limite_15min, 0)

    def etat(self) -> dict:
        k15, kj = self._cles(self.horloge())
        return {"utilise_15min": int(self.redis.get(k15) or 0), "limite_15min": self.limite_15min,
                "utilise_jour": int(self.redis.get(kj) or 0), "limite_jour": self.limite_jour}
