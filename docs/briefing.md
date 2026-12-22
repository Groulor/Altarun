# Briefing pour reprendre le projet

À lire en premier, par une nouvelle personne ou un assistant IA, avant toute modification. Il donne le contexte, les règles et les documents de référence.

## Le projet en bref

**Altarun** est une application web d'entraînement multisport connectée à Strava. C'est un projet d'école d'ingénieur, utilisé pour de vrai par l'équipe et quelques professeurs, mais **conçu comme pour des milliers d'utilisateurs** : la montée en charge fait partie du sujet. Le rendu final est un rapport très détaillé, évalué par un jury exigeant. La qualité du code, des tests, des commits et de la documentation compte autant que les fonctionnalités.

Trois parties :
1. **L'application** : Flask, en deux services. `frontend/` pour l'interface et `api/` pour l'API, protégée par jeton Bearer. Postgres, avec des migrations Alembic.
2. **Le pipeline de données** (`pipeline/`) : des workers récupèrent l'historique Strava des athlètes, sous contrôle d'un quota partagé dans Redis, et l'écrivent dans BigQuery. Ensuite, dbt et Dagster mettent les données en forme (étape M5, à venir).
3. **Le Coach IA** : aujourd'hui des réponses préparées, demain un vrai modèle de langage.

Accès Strava : la capacité de l'application est de 999 athlètes, avec 300 lectures par 15 minutes et 3 000 par jour. Strava a donné son accord écrit pour le Coach IA et pour l'affichage aux membres d'un club.

## À lire, dans cet ordre

1. `docs/plan-de-travail.md` : qui fait quoi, l'ordre des tâches, les règles de coordination à deux.
2. `CONTRIBUTING.md` : la carte du code, les commandes, les conventions, et la **méthode Git** (section « Git »), à suivre strictement.
3. `docs/architecture/README.md` : l'architecture cible et le plan de migration (étapes M1 à M7).
4. `docs/adr/` : une note par décision, avec ses raisons et les alternatives écartées. Ne pas revenir sur une décision acceptée sans écrire une nouvelle note.
5. `docs/direction-artistique.md` : à respecter pour tout écran.
6. L'issue GitHub de la tâche à faire : elle a ses critères de fin.

## Les règles qui ne se discutent pas

- **Tout passe par une PR** relue par l'autre membre de l'équipe. Jamais de commit direct sur `main`.
- **Petits commits logiques**, chacun avec ses tests verts **pris isolément**. Messages en français au format `Zone : quoi et pourquoi`. Les dates sont toujours les vraies.
- **Aucune mention d'outil ou d'assistant** dans les commits, les messages, les PR ou les fichiers. Chaque commit est signé du nom de la personne qui le pousse.
- **Pas de tiret long** dans les textes : utiliser deux-points, virgules ou parenthèses.
- **Interface en français.** Code en Python et JavaScript ; commentaires et messages en français.
- **Secrets** : ne jamais committer `.env`, de clé (`gcp-key.json`, clé de compte de service) ni de base de données. Ne jamais journaliser un jeton ni un mot de passe. Les routes `/internal/` de l'API ne sont jamais exposées publiquement.
- **Une modification de modèle s'accompagne de sa migration Alembic**, dans la même PR, réversible. Le test `tests/api/test_migrations.py` échoue sinon.
- **Tester sur Postgres**, pas seulement sur SQLite : `TEST_DATABASE_URL=postgresql://... pytest`. SQLite a déjà caché deux bugs, dont celui de l'an 2038.
- **Un bug trouvé en route** a son propre commit, avec un test qui le prouve.

## Mettre en place son poste

```bash
git clone https://github.com/Groulor/Altarun && cd Altarun
pip install -r requirements-dev.txt
pytest                                   # tests sur SQLite et faux Redis
# Avec un Postgres et un Redis locaux :
TEST_DATABASE_URL=postgresql://user:mdp@localhost:5432/altarun_test pytest
```

Lancer l'app : voir « Commandes utiles » dans `CONTRIBUTING.md`, et `.env.example` pour les variables. Sans Strava réel, le simulateur `pipeline/simulateur/` imite son API.

## Comment travailler une tâche

1. Lire l'issue et les documents ci-dessus. En cas de doute sur l'interprétation, poser la question dans l'issue avant de coder.
2. Créer la branche, puis faire de petits commits testés.
3. Avant d'ouvrir la PR, vérifier chaque commit de la branche (commande dans `CONTRIBUTING.md`), relire le diff complet, et contrôler `git status` (aucun secret).
4. Écrire la PR avec le plan habituel : **Objet**, **Changements**, **Bugs trouvés en route**, **Tests**, **À faire au déploiement**, puis `Closes #<issue>`.
5. Demander la relecture à l'autre membre de l'équipe.
