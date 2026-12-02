# 0004. Postgres pour servir l'app, BigQuery pour l'analyse

- **Statut** : Acceptée (2 décembre 2026 : délai d'affichage de 10 min validé par l'équipe)
- **Date** : 2026-12-02

## Contexte
Le front charge les activités d'un utilisateur à chaque ouverture du tableau de bord. La première idée (`DASHBOARD_SOURCE=bigquery` qui interroge BigQuery à chaque fois) pose trois problèmes à l'échelle visée :
- **Latence** : une requête BigQuery prend de l'ordre d'une seconde, même sur peu de données.
- **Coût** : il est facturé au volume lu et grandit avec le nombre d'ouvertures de page, pas avec le nombre de données.
- **Concurrence** : BigQuery n'est pas fait pour des milliers de petites requêtes par minute.

La base de l'app est en SQLite, qui n'accepte qu'un seul écrivain à la fois.

## Décision
- **Postgres remplace SQLite.** Il porte les données de l'app (schéma `app`) et une copie des marts utiles à l'affichage (schéma `serving`).
- Après chaque `dbt build`, Dagster **copie les lignes modifiées** de `fct_activities` et `agg_athlete_week` vers `serving`, par upsert, puis incrémente une `data_version` par athlète.
- L'API lit `serving` et met la réponse en cache dans Redis, indexée par `(athlete_id, data_version)`.

## Alternatives écartées
- **Interroger BigQuery directement, avec un cache.** Le premier chargement de chaque utilisateur reste lent et facturé, et le cache doit être invalidé à chaque nouvelle séance.
- **BI Engine (accélérateur en mémoire de BigQuery).** Il réduit la latence mais pas le modèle de coût ni la limite de concurrence, et il est payant en continu.
- **Un chemin rapide** : le worker écrit directement dans Postgres en plus de BigQuery. L'affichage serait quasi instantané, mais la transformation existerait en deux exemplaires (Python et SQL), avec un risque de divergence. Écarté : l'équipe a validé un délai d'affichage de 10 min (un cycle dbt).

## Conséquences
- **L'app tient la charge comme une app web classique** : lectures indexées, temps de réponse en millisecondes, montée en charge par réplicas de lecture si besoin.
- **BigQuery reste le système de référence.** `serving` peut toujours être reconstruit depuis les marts.
- **Il faut migrer de SQLite**, avec Alembic et un script testé sur une copie de la base. C'est l'étape M1 du plan de migration.
- **Un contrôle de cohérence** (nombre de lignes et somme des distances par athlète, BigQuery contre Postgres) est lancé après chaque copie.
