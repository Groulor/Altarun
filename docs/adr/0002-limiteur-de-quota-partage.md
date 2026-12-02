# 0002. Un limiteur de quota Strava partagé, trois files par priorité

- **Statut** : Acceptée (limiteur mis en œuvre à M3). Les files `strava-backfill` et `strava-enrich` sont remplacées par la table `strava_sync` : voir [0010](0010-import-historique-pilote-par-la-base.md).
- **Date** : 2026-12-02

## Contexte
Le quota de l'API Strava est compté **par application** :
- limites accordées à Altarun : 300 lectures par 15 minutes et 3 000 par jour, pour 999 athlètes au maximum (contre 100 et 1 000 pour une application standard) ;
- les fenêtres se réinitialisent à 0, 15, 30 et 45 minutes, et à minuit UTC ;
- l'usage est renvoyé dans les en-têtes `X-ReadRateLimit-Usage` ;
- un dépassement renvoie une erreur 429.

Le script actuel ignore ces en-têtes et confond un 429 avec la fin de la pagination (faille F2). Avec plusieurs workers en parallèle, chacun ignore ce que consomment les autres.

Tous les appels ne se valent pas. Une séance faite ce matin doit apparaître vite. L'historique d'un nouvel utilisateur peut attendre quelques heures.

## Décision
- **Un compteur unique dans Redis**, partagé par tous les workers : un jeton est consommé avant chaque appel, via un script Lua atomique par fenêtre de 15 min et par jour. Après chaque réponse, le compteur est **recalé** sur les en-têtes de Strava, qui fait foi.
- **Trois files Pub/Sub** : `strava-events` (séances du jour), `strava-enrich` (zones cardio), `strava-backfill` (historiques).
- Une quatrième file, `strava-backfill-detail`, n'est servie que sur le quota inutilisé du soir ([ADR 0008](0008-historique-progressif.md)).
- **Une réserve par priorité** dans chaque fenêtre de 15 min. La file d'historique s'arrête quand il reste moins de 40 % du quota de la fenêtre, et la file d'enrichissement sous 20 %. La file des séances du jour peut tout consommer.
- **Sur un 429**, le message est rendu à la file avec un délai jusqu'à la prochaine fenêtre (`modifyAckDeadline`), sans compter comme un échec.
- **Les limites viennent de la configuration**, pas du code. Le même code tourne avec les limites accordées, avec des limites réduites en recette, et avec le simulateur.

## Alternatives écartées
- **Une limite fixe par worker** (exemple : 1 appel par seconde). Elle sous-utilise le quota quand un seul worker tourne, et le dépasse quand on en ajoute.
- **Un seul worker, pour éviter la coordination.** Le débit de traitement (écriture BigQuery, rafraîchissement des jetons) devient le goulot, et c'est un point de panne unique.
- **Une file unique triée par priorité.** Pub/Sub ne garantit pas d'ordre de priorité. Des files séparées avec réserves donnent le même résultat de façon explicite et mesurable.

## Conséquences
- **On garde la main sur la saturation** : elle allonge les délais de l'historique, jamais ceux des séances du jour. C'est ce que démontre le scénario « arrivée massive » des tests de charge.
- **Les mesures du quota** (consommé, restant, nombre de 429) deviennent des indicateurs de premier plan dans Grafana.
- **Redis devient une dépendance de l'ingestion.** S'il est indisponible, les workers se mettent en pause plutôt que d'appeler Strava sans contrôle.
