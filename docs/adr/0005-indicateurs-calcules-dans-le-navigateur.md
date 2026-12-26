# 0005. Les indicateurs dépendant du profil restent calculés dans le navigateur

- **Statut** : Acceptée (module Python et test de parité ajoutés le 2026-12-26)
- **Date** : 2026-12-02

## Contexte
La charge (TRIMP), la forme de fond (CTL), la fatigue (ATL), la fraîcheur (TSB) et le ratio aigu / chronique dépendent de la FC max et de la FC de repos du profil sportif. Ces valeurs peuvent changer à tout moment. Aujourd'hui, ces indicateurs sont calculés dans le navigateur par `frontend/static/js/metrics.js`, à partir des activités brutes.

Les précalculer dans dbt obligerait à copier les profils dans BigQuery et à tout recalculer à chaque modification d'un profil.

## Décision
- **Le serveur sert des faits** : les activités au contrat `fct_activities`, et les agrégats hebdomadaires qui ne dépendent pas du profil.
- **Les indicateurs dépendant du profil restent calculés dans le navigateur**, avec une seule source de formules : `metrics.js`.
- **Pour le Coach IA** (étape suivante, côté serveur), ces formules seront portées dans un module Python partagé, avec des **tests de parité** : mêmes entrées, mêmes résultats que `metrics.js` sur le jeu de démo.

## Alternatives écartées
- **Tout précalculer dans dbt.** Il faudrait copier les profils dans BigQuery et recalculer les séries quotidiennes de chaque athlète à chaque changement de FC, pour un gain nul à l'affichage.
- **Calculer côté API à chaque requête.** C'est du calcul serveur proportionnel au nombre d'ouvertures de page, alors que le navigateur le fait en quelques millisecondes sur environ 1 000 lignes.

## Conséquences
- **Le calcul est réparti sur les clients** et le coût serveur d'une ouverture de page se réduit à une lecture en cache. C'est un argument de montée en charge à mesurer : temps de calcul côté navigateur, taille de la réponse compressée.
- **La réponse est bornée** : 24 mois par défaut, compressée. Au-delà, il faudra paginer ou envoyer des agrégats.
- **Il y aura deux implémentations des formules** (JS et Python) quand le coach passera côté serveur. Les tests de parité sont obligatoires.
