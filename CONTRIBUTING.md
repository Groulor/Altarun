# Contribuer à Altarun

Architecture du code, conventions et règles à respecter. L'architecture cible du pipeline de données est décrite dans [`docs/architecture`](docs/architecture/README.md), et chaque choix structurant dans [`docs/adr`](docs/adr/README.md).

## Présentation du projet

**Altarun** est une application web autour de la course à pied basée sur l'API Strava. Elle est construite en trois grandes parties :

1. **Pipeline de données (Modern Data Stack)** : récupération et traitement des données Strava des utilisateurs (les exécutions ETL sont tracées dans BigQuery).
2. **Web app communautaire** : affichage de dashboards sur les activités Strava, création de clubs, équipes, défis entre coureurs.
3. **Module IA (à venir)** : génération de séances de course à pied personnalisées à partir des données Strava de l'utilisateur.

L'app est en français (UI, commentaires, messages d'erreur). Toute nouvelle fonctionnalité doit conserver cette langue côté utilisateur.

## Architecture

Le dépôt regroupe deux services Flask indépendants, qui communiquent en HTTP avec un jeton Bearer, et le pipeline de données.

```
Altarun-app/
├── api/                          # Service backend (Flask + SQLAlchemy)
│   ├── main.py                   # Point d'entrée léger : config Flask/DB, middleware Bearer, routage
│   ├── services/                 # Coeur de la logique data/API (Service Layer)
│   │   ├── __init__.py
│   │   ├── bigquery_service.py   # Client BigQuery + requêtes SQL (auth GCP)
│   │   └── strava_service.py     # Lecture/écriture des tokens Strava sur User
│   ├── database/
│   │   ├── extensions.py         # Instance SQLAlchemy (db)
│   │   └── models.py             # Modèles : User, Club, Team + tables d'association
│   ├── migrations/               # Migrations Alembic du schéma (versions/0001_schema_initial.py, ...)
│   ├── instance/                 # Base SQLite de développement (générée, ignorée par git)
│   ├── static/avatars/           # Avatars par défaut
│   ├── requirements.txt
│   └── Dockerfile                # Expose le port 5000, gunicorn
│
├── frontend/                     # Service frontend (Flask + Jinja2)
│   ├── app.py                    # Routes web, intégration Strava OAuth, sessions
│   ├── services/
│   │   ├── config.py             # Wrappers HTTP vers l'API + utilitaires (2FA, QR code)
│   │   ├── big_query_requests.py
│   │   └── dashboard_data.py     # Source du dashboard (mock|bigquery) + validation du contrat fct_activities
│   ├── data/mock/                # Jeu de démo fct_activities.json (généré par scripts/)
│   ├── templates/                # Templates Jinja2 (_app.html = coque commune ; index, coach, clubs, settings, login, admin, ...)
│   ├── static/css|images/
│   ├── static/js/                # metrics.js (KPI), charts.js (SVG), dashboard.js (page d'accueil), studio.js (Studio KPI), coach.js (chat Coach IA),
│   │                             # theme.js (ambiances), weather.js (météo Open-Meteo -> ambiance auto), backdrop.js (fond carte + pluie/neige/feuilles), scenery.js (décors par sport : golf, tennis, piscine, bloc),
│   │                             # shell.js (barre du haut, popovers, pastille météo, mode cadre iPad)
│   │                             # page.js + pagebg.js (pages Coach / Clubs / Compte : coque commune, fonds aurore, plan de Troyes, verre dépoli)
│   ├── requirements.txt
│   └── Dockerfile                # Expose le port 5001, gunicorn
│
├── pipeline/                     # Pipeline de données (ex-dépôt StravaProject-ELT, historique conservé)
│   ├── ingestion/                # Collecte Strava → BigQuery (Python)
│   ├── transformation/           # Modèles dbt (BigQuery)
│   └── docker-compose.yml        # Conteneurs du pipeline
├── infra/                        # Google Cloud en Terraform : BigQuery, comptes de service, protections contre les coûts
├── docs/
│   ├── architecture/             # Architecture cible (schémas Mermaid)
│   └── adr/                      # Notes de décision d'architecture
├── docker-compose.yml            # Orchestre les deux services sur le réseau docker-stack_local-network
├── pyproject.toml                # Config Ruff + pytest (racine partagée)
├── scripts/                      # generate_mock_activities.py (jeu de démo calibré, seed fixe)
├── tests/                        # Tests pytest (api/ et frontend/)
├── .env.example                  # Modèle de variables d'environnement
└── CONTRIBUTING.md               # Ce fichier
```

### Architecture en couches côté API

`api/main.py` reste un point d'entrée volontairement fin : il configure Flask/SQLAlchemy, déclare le middleware Bearer (`@app.before_request`) et expose les routes REST. Toute la logique data/API externe vit dans `api/services/` :

- `services/bigquery_service.py` : configuration des credentials GCP, client BigQuery (singleton paresseux), requêtes SQL contre l'entrepôt Strava. Les fonctions retournent des structures Python prêtes pour `jsonify()`.
- `services/strava_service.py` : lecture/écriture des tokens Strava sur le modèle `User`, listing des utilisateurs connectés pour l'ETL, déconnexion. Aucune logique HTTP, manipule directement les objets SQLAlchemy.

Quand tu ajoutes ou modifies une route qui touche à BigQuery ou aux tokens Strava, **passe toujours par les services** plutôt que d'écrire la logique directement dans `main.py`. Si une nouvelle source de données externe arrive (Pydantic schemas, webhooks Strava, autres entrepôts), créer un nouveau fichier dans `api/services/` plutôt que de gonfler les existants.

### Flux d'authentification

- Toute requête vers l'API doit porter un header `Authorization: Bearer <API_TOKEN>` (vérifié dans `@app.before_request`).
- Le frontend gère les sessions utilisateur avec **Flask-Login** + protection CSRF (**Flask-WTF**).
- 2FA optionnel via TOTP (**pyotp**) : secret stocké en base, QR code généré côté frontend.
- Reset de mot de passe par email (Flask-Mail / Gmail SMTP) avec token expirant en 1 h.
- OAuth Strava : redirection vers `https://www.strava.com/oauth/authorize`, callback sur `/exchange_token`.

### Modèles de données (api/database/models.py)

- `User` : id, username, email, password_hash, photo (LargeBinary), 2FA, tokens Strava, reset_token.
- `Club` : id, name, code (6 caractères unique), is_private, password_hash, admin_id (FK User).
- `Team` : id, name, color, photo, club_id (FK Club, cascade).
- `club_membership` : table d'association User ↔ Club (Many-to-Many).
- `team_membership` : table d'association User ↔ Team (Many-to-Many).
- `SportProfile` : profil sportif d'un utilisateur (user_id PK/FK cascade, data JSON validé par `api/services/sport_profile.py`, updated_at). Table séparée : le JSON évolue sans migration de schéma.

## Stack technique

| Couche | Technologies |
|---|---|
| Langage | Python 3.10 |
| Backend | Flask, Flask-SQLAlchemy, Flask-Mail, gunicorn |
| Frontend | Flask, Jinja2, Flask-Login, Flask-WTF (CSRF), requests |
| Base de données | Postgres 16 (Docker) ; SQLite en développement local. Schéma versionné par Alembic |
| Auth | Bearer token API + Flask-Login + 2FA (pyotp) |
| Intégrations | Strava OAuth, Google BigQuery, Gmail SMTP |
| Infra | Docker, docker-compose |
| Qualité | Ruff (lint + format), pytest |

## Commandes utiles

### Lancer l'application

```bash
# Tout via Docker (recommandé) : nécessite le réseau externe docker-stack_local-network
docker-compose up --build

# En local sans Docker (deux terminaux séparés)
cd api && pip install -r requirements.txt && python -m database.bootstrap && python main.py   # API sur :5000
cd frontend && pip install -r requirements.txt && python app.py        # Frontend sur :5001
```

### Base de données (depuis `api/`)

```bash
python -m database.bootstrap                          # applique les migrations (fait aussi au démarrage du conteneur)
alembic revision --autogenerate -m "description"      # nouvelle migration après modification d'un modèle
alembic downgrade -1                                  # annuler la dernière migration
python -m database.transfert --source chemin.db       # copier une base SQLite vers DATABASE_URL (bascule)
```

Pour lancer aussi les tests sur Postgres : `TEST_DATABASE_URL=postgresql://user:mdp@localhost:5432/base pytest` (base dédiée aux tests : elle est vidée).

Toutes les dépendances de test : `pip install -r requirements-dev.txt`. Le test de concurrence du limiteur de quota utilise un Redis local s'il y en a un (`redis-server`), sinon il est ignoré.

### Qualité de code

```bash
# Lint + format avec Ruff (configuré dans pyproject.toml)
ruff check .                  # voir les erreurs
ruff check . --fix            # corriger ce qui est auto-corrigeable
ruff format .                 # formater le code

# Tests
pytest                        # tous les tests
pytest tests/api              # uniquement les tests de l'API
pytest -v                     # mode verbeux
pytest -k "club"              # filtrer par nom
```

### Git

#### Branches
- `main` est toujours stable et déployable. On n'y pousse jamais directement : tout passe par une **pull request**.
- **Une branche par sujet**, nommée d'après lui : `m1-postgres-alembic`, `ingestion-webhooks`, `fix-compte-en-double`.
- Si une étape dépend d'une autre pas encore fusionnée, la nouvelle branche part de la précédente et sa PR la cible. Après la fusion de la première, on recible la seconde vers `main`.

#### Quand faire un commit
- **Un commit = un changement logique complet.** Par exemple : le modèle et sa migration, puis la logique, puis ses tests, puis la documentation. Jamais « fin de journée » ni « WIP ».
- **On commit quand c'est fini et testé**, pas avant.
- **Un bug trouvé en route a son propre commit**, séparé de la fonctionnalité en cours. Il se relit, se comprend et s'annule indépendamment.
- On ne mélange pas un refactoring et une fonctionnalité dans le même commit.
- **Chaque commit doit passer les tests à lui seul**, pas seulement le dernier de la branche. C'est ce qui permet de retrouver l'origine d'un bug avec `git bisect`.
- Tant que ce n'est pas poussé, on peut corriger son dernier commit (`git commit --amend`) ou réorganiser les commits. Une fois poussé sur `main`, on ne réécrit plus l'historique.
- Les dates sont toujours les vraies.

#### Messages de commit
Format : `Zone : ce qui change, et pourquoi si ce n'est pas évident`.

```
API : création de compte avec un e-mail déjà pris → 409 au lieu d'une erreur 500
Ingestion : limiteur de quota partagé (Redis, deux fenêtres, réserves par priorité)
Tests : base en mémoire fixée avant l'import (les tests vidaient la base locale)
Docs : procédure de bascule SQLite vers Postgres
UI : accueil une page format tablette, analyses détaillées en panneaux latéraux
```

Les zones sont toujours les mêmes : `API`, `Front`, `UI`, `Ingestion`, `Tests`, `Docs`, `Docker`, `CI`, `Infra`. Le message dit l'effet et la raison, jamais seulement « fix » ou « update ». Messages en français, sans tiret long.

#### Avant chaque commit
1. `git diff` relu en entier.
2. Tests lancés, sur la vraie base si possible (Postgres plutôt que SQLite, qui cache des bugs).
3. `git status` vérifié : jamais de `.env`, de clé, de base de données ni de fichier généré.
4. Lint et formatage.

#### Vérifier chaque commit de la branche avant d'ouvrir la PR

```bash
for c in $(git rev-list --reverse main..HEAD); do
  git worktree add -q /tmp/verif $c
  (cd /tmp/verif && echo "$(git log -1 --format='%h %s')" && pytest -q | tail -1)
  git worktree remove --force /tmp/verif
done
```

#### Pull requests
- **Une PR par étape**, avec une description qui suit toujours le même plan :
  - **Objet** : quoi et pourquoi, avec un lien vers la note de décision s'il y en a une.
  - **Changements** : groupés par partie du code.
  - **Bugs trouvés en route.**
  - **Tests** : ce qui est couvert, et les vérifications faites à la main.
  - **À faire au déploiement** : nouvelles variables, migrations, précautions.
- **Fusion en « merge commit »**, pas en « squash » : on garde les petits commits lisibles dans l'historique.
- Une PR se relit par quelqu'un d'autre quand c'est possible.

#### Ce qui va avec le code
- **Une modification de modèle s'accompagne de sa migration**, dans la même PR, et elle est réversible.
- **Un choix d'architecture s'accompagne d'une note de décision** (`docs/adr/NNNN-titre.md`) : contexte, décision, alternatives écartées, conséquences.
- **Les mesures** (performances, tests de charge) sont versionnées dans `docs/mesures/`.

#### Identité
Configurée une fois par dépôt, pour que tous les commits portent le même nom :

```bash
git config user.name "Prénom Nom"
git config user.email "adresse@exemple.fr"
```

Aucune mention d'outil ou d'assistant dans les commits, les messages, les PR ou les fichiers.

Deux personnes travaillent en parallèle : voir aussi les règles de coordination dans `docs/plan-de-travail.md`.

### Dashboard (page d'accueil)

- Toute définition de KPI vit dans `frontend/static/js/metrics.js` (une formule = un endroit). Ne pas recalculer un KPI dans `dashboard.js`.
- Les couleurs de sport sont fixes (ordre de `SPORTS`) à l'intérieur d'un thème (`theme.js`) : ne jamais les réattribuer selon le filtre. Un thème = une ambiance de carte, un verre, un seul accent.
- L'accueil est une seule page sans défilement (format tablette) : les analyses détaillées vivent dans les panneaux coulissants (`SHEETS` de `dashboard.js`). Une carte ajoutée à un renderer de sport doit être rangée dans un panneau, sinon elle n'apparaît nulle part.
- Le front ne lit que le contrat `fct_activities` via `GET /dashboard/data`. Pour brancher la vraie donnée : `DASHBOARD_SOURCE=bigquery` + route API `GET /bigquery-data/activities/<username>` (à implémenter dans `api/services/bigquery_service.py`).
- Studio KPI : ajouter une mesure ou une dimension = une entrée dans `MEASURES` / `DIMS` de `studio.js` (fonction JS + expression SQL BigQuery équivalente). Les dimensions croisées sont calculées dans `enrich()` de `dashboard.js`.
- Après modification du générateur : `python scripts/generate_mock_activities.py && pytest tests/frontend`.
- Mode démo (`DASHBOARD_SOURCE=mock`, exposé aux templates par `demo_mode` et au JS par `#app[data-demo]`) : conversation d'exemple du coach, séances prévues et messages de club calés sur le jeu de démo. Hors démo, rien d'inventé : conseil du coach fondé sur la fraîcheur, éléments masqués quand la donnée manque.
- Le profil sportif vient du serveur (`GET /users/<username>` → `sport_profile`, injecté dans `#sport-profile-data`) et s'enregistre par `POST /profile/sport` (jeton CSRF en en-tête). L'objectif de course est facultatif (`race: null`) : tout code qui lit `prof.race` doit gérer son absence.
- Un compte sans activité doit rester utilisable : accueil en étapes (`renderEmptyHome`), coach en état vide (`renderEmpty`). Tester avec un payload `activities: []`.

## Variables d'environnement

Voir `.env.example` à la racine pour la liste complète. Les services lisent leur propre `.env` :

- `api/.env` : `API_TOKEN`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `APP_URL`
- `frontend/.env` : `API_TOKEN`, `API_URL`, `APP_URL`, `APP_PUBLIC_URL`, `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `SECRET_KEY_FRONT` (auto-généré), `DASHBOARD_SOURCE` (`mock` par défaut)

Le fichier `api/gcp-key.json` (clé de service Google Cloud pour BigQuery) doit être placé manuellement, il est gitignoré.

## Conventions de code

- **Langue** : code en Python, commentaires et messages utilisateur en **français**. Garder ce parti pris.
- **Style** : Ruff fait foi (PEP 8, longueur de ligne 100, double quotes). Lance `ruff format .` avant de committer.
- **Routes** : déclarées en plat dans `main.py` (api) et `app.py` (frontend). Pas (encore) de blueprints. Si un fichier dépasse 1000 lignes, c'est le moment de découper.
- **DB** : toujours passer par `db.session.commit()` après une modification. Utiliser `try/except` + `rollback()` pour les contraintes d'unicité.
- **API responses** : retourner `({...}, status_code)`. Privilégier `jsonify()` pour les listes.
- **Sécurité** : ne jamais logger un token Strava, un mot de passe, une `API_TOKEN` ni le contenu de `gcp-key.json`. Hasher tous les mots de passe avec `werkzeug.security`. Les jetons Strava sont chiffrés en base (`TexteChiffre`, clés dans `STRAVA_TOKEN_KEYS`) et ne sortent de l'API que par `/internal/strava/athletes/<id>/token`, réservée au jeton `INTERNAL_API_TOKEN`. Ne jamais les ajouter à une autre réponse.
- **Photos utilisateurs** : stockées en `LargeBinary` directement en base (pas de filesystem).

## Avant de modifier

1. **L'API** : lire `api/main.py`, `api/database/models.py`, et le module concerné dans `api/services/` si la demande touche BigQuery ou Strava. La plupart des routes sont protégées par le contrôle `@app.before_request`.
2. **La logique BigQuery ou Strava côté API** : toujours passer par `api/services/`. Ne jamais réintroduire d'appels `bigquery.Client()` ni d'écritures de jetons dans `main.py`.
3. **Le frontend** : lire le template Jinja concerné dans `frontend/templates/` et la fonction de service correspondante dans `frontend/services/config.py`, qui appelle l'API.
4. **Les modèles** : toute modification d'un modèle s'accompagne d'une migration Alembic, dans la même PR. Depuis `api/` : `alembic revision --autogenerate -m "description"`, relire le fichier généré dans `migrations/versions/`, puis `alembic upgrade head`. Le test `tests/api/test_migrations.py` échoue si un modèle et les migrations divergent. Ne jamais appeler `db.create_all()` dans le code de l'application.
5. **Le contrat `fct_activities`** : il est partagé par dbt (`pipeline/transformation`), l'API et le front (`REQUIRED_COLUMNS`, `metrics.js`). Toute modification se fait dans une seule PR qui touche les trois.
6. **Toujours** : `ruff check . --fix && ruff format .` et `pytest` avant de proposer une PR, et ajouter ou mettre à jour les tests.

## Choses à NE PAS faire

- Ne jamais committer `api/gcp-key.json`, `api/.env`, `frontend/.env`, `pipeline/ingestion/.env`, `pipeline/ingestion/credentials.json`, `api/instance/*.db` (déjà dans `.gitignore`).
- Ne jamais committer d'état Terraform (`*.tfstate`), de `terraform.tfvars` ni de clé de compte de service (déjà dans `infra/.gitignore`).
- Ne jamais hardcoder l'`API_TOKEN`, les credentials Strava ou le mot de passe Gmail.
- Ne pas désactiver le check Bearer du `before_request` même temporairement : c'est la seule barrière entre l'API et l'extérieur.
- Ne pas casser la rétro-compatibilité des routes existantes (le frontend tape dessus en HTTP).
- Ne pas ajouter de dépendances JS lourdes côté frontend sans en discuter : l'app est volontairement légère (Jinja + CSS + un peu de JS vanilla).
