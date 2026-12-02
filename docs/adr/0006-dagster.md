# 0006. Dagster pour orchestrer dbt et la copie vers Postgres

- **Statut** : Proposée
- **Date** : 2026-12-02

## Contexte
Plusieurs traitements par lots doivent s'enchaîner :
- `dbt build` quand de nouvelles données brutes sont arrivées ;
- la copie vers Postgres seulement si les tests dbt passent ;
- le rattrapage (hebdomadaire, et après une indisponibilité du récepteur) ;
- les contrôles de cohérence.

Aujourd'hui, dbt est lancé par un conteneur `dbt run`, sans dépendances explicites, sans historique d'exécution ni lignage visible.

## Décision
**Dagster**, en conteneur sur le serveur, avec l'intégration `dagster-dbt` :
- chaque modèle dbt devient un *asset*, et le lignage brut → staging → marts → Postgres est visible dans l'interface ;
- un *sensor* déclenche le build incrémental quand de nouvelles lignes brutes existent, au plus toutes les 5 minutes ;
- les *asset checks* bloquent la copie vers Postgres si un test échoue ;
- un *schedule* lance le rattrapage hebdomadaire, et un *sensor* le déclenche après une indisponibilité du récepteur.

## Alternatives écartées
- **Airflow.** C'est la référence historique, mais il est plus lourd à opérer (planificateur, base de métadonnées, workers) et pensé en tâches plutôt qu'en données. Le lignage des modèles dbt y est moins naturel.
- **Cron + scripts.** Pas de dépendances, pas de reprise, pas d'historique ni d'alertes : c'est justement ce qu'on veut quitter.
- **dbt Cloud.** Il orchestre dbt seul, pas la copie vers Postgres ni le rattrapage. Il est payant au-delà d'un développeur.
- **Cloud Composer (Airflow géré par GCP).** Son coût fixe est disproportionné pour notre volume.

## Conséquences
- **Un service de plus à opérer** (le webserver et le démon Dagster, avec une base Postgres pour ses métadonnées, qui peut être la même instance).
- **Le lignage et l'historique des exécutions** sont directement montrables au jury, et remplacent la table maison `elt_executions`.
- **DataHub** (catalogue de données) reste une option ultérieure. Dagster et la documentation dbt couvrent déjà le lignage à notre échelle.
