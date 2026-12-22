# Plan de travail

Deux personnes avancent en parallèle, chacune sur des parties du code différentes, pour ne pas se gêner. Chaque tâche a son issue GitHub ; une PR qui la termine écrit `Closes #<numéro>` dans sa description.

Mis à jour le 22 décembre 2026 (répartition revue : l'entrepôt de données pour Aurélien).

## Où on en est

| Étape | État |
|---|---|
| Interface (refonte « liquid glass », météo, décors par sport, plan de Troyes) | ✅ |
| Architecture cible et notes de décision (`docs/architecture`, `docs/adr`) | ✅ |
| M1 : Postgres et migrations Alembic | ✅ PR #1 |
| M2 : jetons Strava chiffrés, délivrés un par un | ✅ PR #2 |
| M3 : ingestion sans perte, quota partagé, reprise après arrêt | ✅ PR #3 |

## Qui fait quoi

### Aurélien : l'entrepôt de données, de BigQuery jusqu'à l'app

| Ordre | Tâche | Issue | Dépend de |
|---|---|---|---|
| 1 | M5 : dbt sous contrat et Dagster | #9 | #8 pour l'accès à BigQuery (le projet dbt se prépare avant) |
| 2 | M6 : couche de service (copie vers Postgres, cache, route des activités) | #10 | #9 |

Périmètre : `pipeline/transformation/`, orchestration Dagster, `api/` pour la route des activités et la copie vers Postgres. **Responsable du contrat `fct_activities`.**

### Louis : infrastructure, ingestion, production, Coach IA et rapport

| Ordre | Tâche | Issue | Dépend de |
|---|---|---|---|
| 1 | Terraform Google Cloud (BigQuery, comptes de service, accès d'Aurélien, protections contre les coûts) | #8 | rien, **débloque #9** |
| 2 | CI GitHub Actions : tests, lint, images Docker | #4 | rien |
| 3 | Serveur et mise en ligne : HTTPS, domaine, déploiement, sauvegardes | #5 | rien |
| 4 | M4 : webhooks Strava, Pub/Sub, rattrapage | #11 | #5 |
| 5 | Front : progression de l'import Strava | #7 | rien |
| 6 | Supervision : Prometheus, Grafana, Sentry | #6 | #5 |
| 7 | Coach IA : vrai modèle de langage | #13 | rien |
| 8 | M7 : tests de charge avec le simulateur | #12 | #10, #11 |
| 9 | Rapport LaTeX | #14 | tout le reste |

Périmètre : `infra/`, `.github/`, `docker-compose.yml`, `docs/exploitation/`, `pipeline/ingestion/`, `frontend/`.

Deux chemins critiques : **#8 → #9 → #10** (l'entrepôt, d'où le Terraform en premier) et **#5 → #11** (les webhooks ne se testent qu'avec le serveur en ligne en HTTPS).

## Règles de coordination

- **Une branche par tâche**, nommée d'après elle. `git pull` sur `main` avant de commencer.
- **Chaque PR est relue par l'autre** avant d'être fusionnée. Quand c'est bloquant et que l'autre n'est pas disponible, on fusionne et on le signale dans la PR.
- **Migrations de base de données** : se prévenir avant d'en créer une. Deux branches qui créent chacune une révision `0005` entrent en conflit : celui qui fusionne en second renumérote la sienne (`down_revision` compris).
- **Le contrat `fct_activities`** (colonnes servies au tableau de bord) est sous la responsabilité d'Aurélien. S'il doit changer, on en parle d'abord. La modification se fait en une seule PR qui touche dbt, l'API et le front.
- **Un fichier modifié par les deux** (`docker-compose.yml`, `.env.example`, `CONTRIBUTING.md`) : petites PR, fusionnées vite, pour limiter les conflits.
- **Interface** : tout écran nouveau ou modifié respecte `docs/direction-artistique.md`.
- **Un choix structurant** (outil, architecture) : une note de décision dans `docs/adr/`, relue par l'autre.
