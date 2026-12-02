# Altarun : architecture cible

> Statut : **proposition à valider en équipe** (PR « Architecture cible »).
> Les choix structurants sont détaillés et justifiés dans les notes de décision de [`docs/adr/`](../adr/README.md).

## 1. Objectif et contraintes

Altarun récupère les activités Strava de ses utilisateurs, les transforme dans un entrepôt de données et les restitue dans une application web : tableau de bord, Coach IA, clubs.

Le projet est pédagogique, mais l'architecture est conçue **comme pour plusieurs milliers d'utilisateurs**. La montée en charge fait partie du sujet et sera démontrée par des tests de charge (section 12).

### Principes

1. **Strava n'est jamais appelé quand un utilisateur ouvre l'app.** Tout ce qu'il voit vient de nos serveurs.
2. **L'historique est récupéré une seule fois**, puis seules les nouveautés arrivent, poussées par Strava (webhooks).
3. **Une donnée reçue n'est jamais perdue ni comptée deux fois.** On peut rejouer n'importe quelle étape sans rien casser (idempotence).
4. **Chaque outil fait ce pour quoi il est fait** : BigQuery pour l'analyse, Postgres pour servir l'app, Redis pour le cache et les compteurs.
5. **Le quota de l'API Strava est la ressource rare.** Toute l'ingestion est organisée autour de lui.

### Objectifs de service

Ce sont les cibles mesurées pendant les tests de charge, à faire figurer dans le rapport.

| Indicateur | Cible |
|---|---|
| Accusé de réception d'un webhook Strava | p99 < 300 ms (Strava exige moins de 2 s) |
| Délai entre la fin d'une séance et son affichage dans l'app | p95 < 10 min |
| Chargement des données du tableau de bord (`/dashboard/data`) | p95 < 300 ms en cache, < 800 ms hors cache |
| Perte d'événements Strava | 0 (rejeu possible pendant 7 jours) |
| Import d'un historique complet | borné par le quota Strava, progression visible par l'utilisateur |

## 2. L'existant

```mermaid
flowchart LR
    U[Utilisateur] -->|OAuth Strava| APP[Front Flask]
    APP -->|jetons| API[(API Flask + SQLite)]
    CRON[Script ingestion<br/>pipeline/ingestion] -->|GET /etl/stravausers<br/>tous les jetons| API
    CRON -->|/athlete/activities<br/>utilisateur par utilisateur| STRAVA[(API Strava)]
    CRON -->|load job WRITE_APPEND| RAW[(BigQuery<br/>strava_data.raw_activities)]
    RAW --> DBT[dbt : vue all_activities]
    DBT --> GRAF[Grafana]
    APP -. démo .-> MOCK[fct_activities.json]
```

Le script `pipeline/ingestion/main.py` (ex-dépôt StravaProject-ELT, regroupé ici, voir [ADR 0009](../adr/0009-un-seul-depot.md)) est lancé périodiquement :
1. il récupère tous les utilisateurs et leurs jetons ;
2. pour chacun, il lit la date de sa dernière activité dans BigQuery ;
3. il demande à Strava les activités plus récentes et les ajoute à `raw_activities`.

Ensuite, dbt expose la vue `all_activities`, lue par Grafana. L'app, elle, n'est pas encore branchée sur ces données : elle sert le jeu de démo.

### Failles constatées

Elles sont relevées dans le code actuel et justifient la refonte.

| # | Faille | Où | Conséquence |
|---|---|---|---|
| F1 | Import initial interrompu = historique perdu définitivement | `get_strava_activities` s'arrête à la première erreur ; l'import suivant repart de la date **la plus récente** déjà chargée | Les séances les plus anciennes ne sont jamais rattrapées |
| F2 | Aucune gestion du quota Strava | pagination sans lecture des en-têtes `X-RateLimit-*`, erreur 429 traitée comme une fin de page | Imports partiels silencieux dès quelques utilisateurs |
| F3 | Jetons de tous les utilisateurs transmis en un seul appel | `GET /etl/stravausers` | Fuite massive en cas de compromission du script ou du réseau |
| F4 | Variable `token` non définie si l'utilisateur n'a pas encore de jeton d'accès, échec du rafraîchissement mal géré | `process_user` | Plantage de tout le script pour un seul utilisateur |
| F5 | Ni modification ni suppression prises en compte | ajout seul (`WRITE_APPEND`) | Une séance renommée ou supprimée sur Strava reste fausse chez nous |
| F6 | Doublons possibles | aucune clé d'unicité à l'écriture | Le test dbt `unique` sur `activity_id` échoue, mais rien ne corrige |
| F7 | Traitement séquentiel, un load job par utilisateur | boucle `for user in USERS_TO_SYNC` | Ne passe pas à l'échelle : durée linéaire, quota de modifications de table BigQuery |
| F8 | Zones cardio et calories absentes | seul `/athlete/activities` (résumés) est appelé | Le contrat `fct_activities` attendu par l'app (`hr_zones_min`, `calories`) ne peut pas être rempli |
| F9 | Données utilisateur dans SQLite | `api/instance/Altarun-api.db` | Un seul processus écrivain, pas de montée en charge horizontale |

## 3. Vue d'ensemble de la cible

```mermaid
flowchart LR
    SH[Webhooks Strava] -->|événement| RECV[Récepteur<br/>de webhooks]
    RECV -->|publie| PS[[Pub/Sub<br/>4 files par priorité]]
    PS --> WORK[Workers × N]
    WORK <-->|détail, zones,<br/>historique| SAPI[(API Strava)]
    WORK -.->|quota partagé| REDIS[(Redis)]
    WORK -.->|jeton d'un athlète| API
    WORK -->|Storage Write API| RAW[(BigQuery<br/>brut versionné)]
    RAW --> DBT[dbt incrémental<br/>piloté par Dagster]
    DBT --> MART[(BigQuery<br/>marts)]
    MART -->|lignes modifiées| PG[(Postgres<br/>app + serving)]
    PG --> API[API Flask × N]
    REDIS -.->|cache| API
    API --> FRONT[Front Flask × N]
    FRONT --> U((Utilisateur))

    classDef strava fill:#fde3d6,stroke:#fc4c02,color:#5a1d00
    classDef gcp fill:#dbe8fd,stroke:#4285f4,color:#0b2b5c
    classDef srv fill:#e4f2e1,stroke:#3b8a3a,color:#123d12
    class SH,SAPI strava
    class PS,RAW,MART gcp
    class RECV,WORK,REDIS,DBT,PG,API,FRONT srv
```

Orange : Strava. Bleu : Google Cloud (services gérés). Vert : notre serveur (Docker). Les traits pointillés sont des appels de contrôle (quota, jeton, cache), pas des flux de données.

| Composant | Rôle | Où |
|---|---|---|
| Récepteur de webhooks | Valide l'événement, le publie dans Pub/Sub, répond 200 immédiatement. Aucun appel à Strava. | Serveur, service dédié |
| Pub/Sub | File durable entre la réception et le traitement. Absorbe les pics, rejoue pendant 7 jours. | GCP (géré) |
| Workers de synchronisation | Appellent Strava sous contrôle du quota, écrivent le brut dans BigQuery. Sans état, on en ajoute autant que nécessaire. | Serveur |
| Limiteur de quota | Compteurs partagés par tous les workers, recalés sur les en-têtes renvoyés par Strava. | Redis |
| BigQuery | Système de référence analytique : brut immuable, puis modèles dbt. | GCP |
| Dagster | Lance dbt quand de nouvelles données sont arrivées, puis copie les tables modifiées vers Postgres. Lignage visible. | Serveur |
| Postgres | Données de l'app (comptes, clubs, profils, jetons chiffrés, état de synchronisation) et tables servies au tableau de bord. | Serveur |
| Redis | Cache des réponses de l'API, compteurs de quota. | Serveur |
| API Flask | Seul point d'accès aux données pour le front. Gère les jetons Strava. | Serveur |

## 4. Les flux

### 4.1 Connexion Strava et import de l'historique

```mermaid
sequenceDiagram
    autonumber
    actor U as Utilisateur
    participant F as Front
    participant A as API
    participant W as Worker
    participant S as Strava
    participant BQ as BigQuery

    U->>F: « Lier mon compte Strava »
    F->>S: OAuth (scope activity:read_all)
    S-->>F: code
    F->>A: échange du code, jetons chiffrés en base
    A->>A: ligne strava_sync créée (phase résumés, curseur 0)
    A-->>U: « Import en cours »
    W->>A: réserver un import (SKIP LOCKED, durée limitée)
    W->>A: jeton valide pour athlete_id
    loop page par page, de la plus ancienne à la plus récente
        W->>S: GET /athlete/activities?after=curseur&per_page=200
        W->>BQ: lignes brutes (version résumé)
        W->>A: curseur enregistré, réservation prolongée
    end
    loop zones cardio, des 26 dernières semaines vers le passé
        W->>S: GET /activities/{id}/zones (activités avec cardio seulement)
        W->>BQ: lignes brutes (version zones)
        W->>A: curseur d'enrichissement enregistré
    end
    W->>A: import terminé, réservation libérée
```

- **Plus d'historique perdu (corrige F1).** La ligne `strava_sync` de l'athlète est à la fois son état et la tâche ([ADR 0010](../adr/0010-import-historique-pilote-par-la-base.md)). Les données brutes sont écrites avant que le curseur avance. Une interruption (panne, quota épuisé, worker tué) reprend exactement là où elle s'était arrêtée. Mesuré : 4 036 activités sur 4 036 après un `kill -9` en plein import.
- **Import progressif** ([ADR 0008](../adr/0008-historique-progressif.md)). Tout l'historique arrive en version résumé (3 appels pour 600 séances). Les zones cardio ne sont demandées que pour les 26 dernières semaines (1 appel par séance), en priorité basse. Le détail des séances plus anciennes (calories, records d'entraînement) est récupéré le soir sur le quota inutilisé. Le tableau de bord est utilisable dès la fin de la première phase.

### 4.2 Nouvelle séance

```mermaid
sequenceDiagram
    autonumber
    participant S as Strava
    participant R as Récepteur
    participant PS as Pub/Sub
    participant W as Worker
    participant BQ as BigQuery
    participant D as Dagster
    participant PG as Postgres

    S->>R: POST {object_type: activity, aspect_type: create, object_id, owner_id}
    R->>R: subscription_id attendu ? athlète connu ?
    R->>PS: publie (clé d'idempotence : object_id + aspect_type + event_time)
    R-->>S: 200 (moins de 300 ms)
    PS->>W: événement (priorité haute)
    W->>S: GET /activities/{id}
    W->>BQ: ligne brute (version détail)
    W->>PS: enrich_requested (zones cardio, priorité moyenne)
    D->>BQ: dbt build incrémental (toutes les 5 min s'il y a du nouveau)
    D->>PG: upsert des lignes modifiées, version de données +1
```

L'activité est visible dans l'app après le prochain cycle Dagster, sans attendre les zones cardio. Celles-ci arrivent au cycle suivant.

### 4.3 Modification, suppression, révocation (corrige F5)

| Événement Strava | Traitement | Appels Strava |
|---|---|---|
| `activity` / `update` | Le champ `updates` contient déjà le nouveau titre, type ou visibilité : on écrit une nouvelle version brute à partir de ces valeurs. | 0 |
| `activity` / `delete` | On écrit une version « supprimée » (tombstone) ; dbt la retire des marts. | 0 |
| `athlete` / `update` avec `authorized: false` | Révocation : jetons effacés, suppression des données de l'athlète dans BigQuery et Postgres (RGPD). | 0 |

### 4.4 Rattrapage

Strava réessaie un webhook 3 fois au maximum. Si notre serveur est indisponible plus longtemps, l'événement est perdu. Dagster lance donc un rattrapage, qui pour chaque athlète concerné fait un appel `GET /athlete/activities?after=<dernière séance connue − 48 h>`. Les activités manquantes sont publiées comme des créations, et l'idempotence évite les doublons.

Il est déclenché dans deux cas :
- **après une indisponibilité détectée du récepteur** (trou dans ses battements de cœur), pour les seuls athlètes actifs pendant la fenêtre ;
- **une fois par semaine** pour tous, par sécurité.

Un rattrapage quotidien coûterait 1 appel par athlète et par jour, soit autant que les séances elles-mêmes. La version hebdomadaire coûte 7 fois moins.

## 5. Le quota Strava, ressource rare

### Limites accordées à Altarun par Strava

| Limite | Par 15 minutes | Par jour |
|---|---|---|
| Toutes requêtes | 600 | 6 000 |
| Lecture (non-upload), celle qui nous concerne | **300** | **3 000** |
| Capacité | **999 athlètes** | |

Pour comparaison, une application Strava standard a droit à 100 lectures par 15 min et 1 000 par jour.
- Les fenêtres se réinitialisent à 0, 15, 30 et 45 minutes de chaque heure, et à minuit UTC pour le jour.
- L'usage courant est renvoyé dans les en-têtes `X-ReadRateLimit-Usage` et `X-RateLimit-Usage`.
- Le quota non consommé dans la journée est perdu.

### Coût par opération

| Opération | Appels lecture |
|---|---|
| Nouvelle séance (détail + zones cardio) | 2 |
| Modification, suppression, révocation | 0 |
| Historique d'un nouvel utilisateur (600 séances, dont 100 sur 26 semaines) | 3 pages + 100 enrichissements ≈ **103** |
| Rattrapage hebdomadaire | 1 par athlète et par semaine, soit 0,14 par jour |

### Besoin selon le nombre d'utilisateurs

Hypothèses : 0,6 séance par jour et par utilisateur, et 2 % de nouveaux utilisateurs par jour.

| Utilisateurs | Appels par jour (séances + historiques + rattrapage) | Part du quota accordé (3 000/j) |
|---|---|---|
| 100 | 120 + 206 + 14 ≈ **340** | 11 % |
| 999 (capacité maximale) | 1 199 + 2 060 + 143 ≈ **3 400** | 113 % les jours d'arrivées, 45 % sans arrivées |
| 5 000 (simulé, au-delà de la capacité) | 6 000 + 10 300 + 714 ≈ **17 000** | 570 % |

Ce que ces chiffres disent :
- **Jusqu'à la capacité de 999 athlètes, le régime courant tient** avec plus de la moitié du quota libre. Seuls les jours de nombreuses arrivées dépassent, et ce sont les historiques qui attendent.
- **Arrivée massive** (les 999 athlètes en une fois) :
  - les résumés de tout l'historique coûtent 999 × 3 ≈ 3 000 appels, donc tous les tableaux de bord sont utilisables en un jour ;
  - l'enrichissement des 26 semaines, environ 100 000 appels, s'étale sur le quota restant, environ 1 650 par jour. Les 6 dernières semaines, celles qui comptent pour la fatigue, sont enrichies en premier, en environ 2 semaines pour tout le monde. Les 26 semaines complètes prennent environ 2 mois.
- **À 5 000 utilisateurs**, scénario joué par le simulateur, le quota est dépassé de 5,7 fois. C'est la démonstration que le système se dégrade sans rien perdre, et la base chiffrée d'une demande de hausse à Strava.

Conséquences sur la conception ([ADR 0002](../adr/0002-limiteur-de-quota-partage.md)) :

- **Un seul compteur pour toute l'application.** Il est partagé par tous les workers dans Redis et recalé sur les en-têtes de chaque réponse Strava. Ajouter des workers n'augmente pas le débit vers Strava, cela augmente seulement la vitesse de traitement du reste.
- **Quatre priorités** :
  1. séances du jour (file `strava-events`, étape M4) ;
  2. zones cardio ;
  3. historiques ;
  4. détail des anciennes séances, uniquement sur le quota inutilisé du soir ([ADR 0008](../adr/0008-historique-progressif.md)).

  Les priorités 2 et 3 sont pilotées par la table `strava_sync` ([ADR 0010](../adr/0010-import-historique-pilote-par-la-base.md)) ; seules les séances du jour passent par une file.

  Quand le quota est bas, seule la file prioritaire est servie. Les historiques attendent, mais les séances du jour passent toujours.
- **Le système se dégrade sans rien perdre.** Une saturation allonge les délais mais ne perd rien : Pub/Sub conserve les messages, et l'interface affiche « import en cours, x % ».
- **Les limites ne sont pas codées en dur**, elles sont lues dans la configuration. Le même code tourne avec les limites accordées (300 / 3 000), avec des limites réduites en recette, et avec le simulateur des tests de charge.

## 6. Stockage et modèle de données

### 6.1 BigQuery

```mermaid
flowchart LR
    RAW[raw.strava_activity_versions<br/>brut immuable, une ligne par version] --> STG[staging.stg_strava__activities<br/>dernière version, typage, tombstones retirés]
    STG --> INT[intermediate.int_activities__normalized<br/>sports Altarun, zones en minutes]
    INT --> FCT[marts.fct_activities<br/>contrat de l'app, incrémental]
    INT --> AGG[marts.agg_athlete_week<br/>agrégats hebdomadaires]
```

**`raw.strava_activity_versions`**, écrite par les workers via la Storage Write API ([ADR 0003](../adr/0003-ecriture-bigquery.md)) :
- **colonnes** : `athlete_id`, `activity_id`, `version_kind` (`summary` | `detail` | `zones` | `update` | `delete`), `event_time`, `fetched_at`, `payload` JSON, `ingestion_id` ;
- **organisation** : partitionnée par jour de `fetched_at`, regroupée par `athlete_id` ;
- **règle** : jamais de mise à jour en place. On ajoute une nouvelle version, ce qui permet de tout rejouer.

**`staging.stg_strava__activities`** :
- garde la dernière version de chaque élément (`QUALIFY ROW_NUMBER() OVER (PARTITION BY activity_id, version_kind ORDER BY event_time DESC, fetched_at DESC) = 1`) ;
- fusionne résumé, détail et zones, et retire les activités supprimées.

Cela corrige les doublons (F6) et les modifications ignorées (F5).

**`marts.fct_activities`** porte le contrat exact attendu par l'app :
- c'est le même contrat que `REQUIRED_COLUMNS` dans `frontend/services/dashboard_data.py` ;
- il est imposé par un **contrat de modèle dbt** (`contract: enforced: true`) ;
- le modèle est incrémental (`merge` sur `activity_id`), partitionné par mois de `start_date_local` et regroupé par `athlete_id`.

**Tests dbt** :
- unicité et non-nullité des clés ;
- `accepted_values` sur les sports ;
- bornes physiologiques (FC entre 30 et 230) ;
- fraîcheur de la source (alerte si rien n'est arrivé depuis 24 h alors que des athlètes sont actifs).

### 6.2 Postgres (remplace SQLite, corrige F9)

| Schéma | Tables | Écrit par |
|---|---|---|
| `app` | `user`, `club`, `team`, adhésions, `sport_profile`, `strava_connection` (jetons chiffrés), `sync_state` (curseur d'historique, progression) | API |
| `serving` | `activities` (copie de `fct_activities` pour l'athlète), `athlete_week`, `data_version` | Dagster, après dbt |

- Les migrations sont versionnées avec Alembic.
- Le passage de SQLite à Postgres est un script de migration unique, testé sur une copie de la base de production.

## 7. Couche de service

- **`GET /dashboard/data`** (front) appelle **`GET /athletes/<id>/activities`** (API), qui lit `serving.activities`. BigQuery n'est jamais interrogé à l'ouverture d'une page ([ADR 0004](../adr/0004-postgres-pour-servir.md)).
- **Le cache Redis** est indexé par `(athlete_id, data_version)`. Quand Dagster copie de nouvelles lignes, il incrémente `data_version` : l'ancien cache n'est plus jamais lu, sans invalidation à gérer.
- **Les indicateurs qui dépendent du profil restent calculés dans le navigateur** (TRIMP, forme, fatigue, fraîcheur), à partir d'une seule source de formules, `metrics.js` ([ADR 0005](../adr/0005-indicateurs-calcules-dans-le-navigateur.md)). Le serveur sert des faits et ne recalcule rien quand un utilisateur modifie sa FC max. Ce calcul est réparti naturellement sur les clients.
- **La réponse est compressée (gzip)** et limitée aux 24 derniers mois par défaut.

## 8. Orchestration

Dagster ([ADR 0006](../adr/0006-dagster.md)) pilote la partie « lots » :

| Tâche | Déclenchement |
|---|---|
| `dbt build` incrémental (`fct_activities+`) | Capteur : nouvelles lignes brutes depuis le dernier passage, au plus toutes les 5 min |
| Copie des marts modifiés vers Postgres | Après chaque `dbt build` réussi |
| Rattrapage | Chaque dimanche à 3 h, et après une indisponibilité détectée du récepteur |
| Contrôles de qualité (tests dbt, cohérence BigQuery / Postgres) | Après chaque build ; une alerte bloque la copie si un test échoue |

La partie « temps réel » (webhooks, workers) ne dépend pas de Dagster : une panne de l'orchestrateur retarde l'affichage, mais n'empêche pas la collecte.

## 9. Sécurité et RGPD

- **Jetons Strava chiffrés en base** (Fernet, clé hors du dépôt). Ils ne sont jamais transmis en lot : un worker demande à l'API le jeton d'un seul athlète au moment de l'appel, et l'API le rafraîchit si besoin, avec un verrou pour éviter deux rafraîchissements simultanés ([ADR 0007](../adr/0007-jetons-strava.md)). Cela corrige F3.
- **Les webhooks Strava ne sont pas signés.** Ils sont donc traités comme de simples déclencheurs :
  - l'identifiant d'abonnement doit être le bon ;
  - l'athlète doit être connu ;
  - la donnée est toujours relue chez Strava avec le jeton de l'athlète.

  Un faux événement ne peut rien injecter.
- **Les routes internes** (workers vers API) sont protégées par jeton Bearer et ne sont pas exposées par le reverse proxy.
- **Droit à l'effacement.** La révocation sur Strava ou la suppression du compte efface les jetons, les lignes `serving`, et les lignes BigQuery de l'athlète (`DELETE` ciblé sur la table regroupée par `athlete_id`). L'effacement est tracé dans un journal d'audit.
- **Les secrets sont hors du dépôt**, injectés par variables d'environnement, avec un fichier d'exemple documenté.

## 10. Observabilité

| Mesure | Source |
|---|---|
| Événements reçus, publiés, rejetés | récepteur |
| Âge du plus vieux message par file (retard) | Pub/Sub |
| Quota consommé et restant, nombre de 429 | limiteur |
| Délai fin de séance → visible dans l'app | horodatages `event_time` → `data_version` |
| Temps de réponse de l'API par route, taux de réussite du cache | API |
| Durée et coût (octets traités) de chaque `dbt build` | Dagster, `INFORMATION_SCHEMA.JOBS` |

Les métriques sont collectées par Prometheus et affichées dans Grafana, que l'équipe utilise déjà. Les erreurs remontent dans Sentry. Ces mêmes séries alimenteront les figures du rapport.

## 11. Déploiement

Tout le calcul tourne sur le serveur Altarun en Docker Compose, ce qui prolonge l'existant. Les services gérés (Pub/Sub, BigQuery) sont sur GCP.

- **CI (GitHub Actions)**, à chaque PR : lint, tests Python, `dbt build` sur un jeu réduit, construction des images.
- **CD**, sur `main` : images publiées, puis déploiement sur le serveur.
- **Infrastructure GCP décrite en Terraform** (sujets Pub/Sub, datasets BigQuery, comptes de service avec droits minimaux).
- **Deux environnements** : `recette` et `prod`, avec des datasets et sujets suffixés.

## 12. Tests de charge

Il est impossible de tester avec l'API Strava réelle à 5 000 utilisateurs. On construit donc un **simulateur Strava** :
- un petit service qui imite les routes utilisées, les webhooks et les en-têtes de quota, et renvoie des 429 ;
- il est alimenté par le générateur de données de démo, étendu à 5 000 athlètes.

Scénarios :
1. **Arrivée massive** : 5 000 utilisateurs lient Strava en une heure. On mesure la progression des imports et la priorité des séances du jour.
2. **Dimanche matin** : 30 % des séances de la journée arrivent en 2 h. On mesure le retard des files et le délai jusqu'à l'affichage.
3. **Lecture** : 2 000 utilisateurs simultanés sur le tableau de bord (k6). On mesure les temps de réponse et le taux de cache.
4. **Panne** : arrêt des workers pendant 30 min, puis reprise. On vérifie qu'aucun événement n'est perdu.

Les résultats, les coûts BigQuery et les graphiques sont versionnés dans `docs/mesures/` et alimentent le rapport.

## 13. Plan de migration

Chaque étape est livrable seule et ne casse pas la précédente.

| Étape | Contenu | Corrige |
|---|---|---|
| M1 | Postgres + Alembic, migration des données SQLite ([procédure de bascule](../exploitation/bascule-postgres.md)) | F9 |
| M2 | Jetons chiffrés, route interne « jeton d'un athlète » ([clés de chiffrement](../exploitation/cles-de-chiffrement.md)), `GET /etl/stravausers` obsolète puis supprimée en M3 | F3, F4 |
| M3 | Table brute versionnée, workers + limiteur de quota, import d'historique avec curseur piloté par `strava_sync` ([ADR 0010](../adr/0010-import-historique-pilote-par-la-base.md)), retrait de l'ancien script et de `/etl/stravausers` | F1, F2, F7 |
| M4 | Récepteur de webhooks + abonnement Strava, files Pub/Sub, rattrapage | F5 |
| M5 | dbt : staging dédoublonné, `fct_activities` sous contrat, tests ; Dagster | F6, F8 |
| M6 | Copie vers Postgres, route `/athletes/<id>/activities`, cache Redis, `DASHBOARD_SOURCE=bigquery` en recette | |
| M7 | Simulateur Strava, tests de charge, tableaux de bord Grafana | |

## 14. Décisions de l'équipe

Toutes les questions ouvertes sont tranchées.

| # | Question | Décision (2 décembre 2026) |
|---|---|---|
| 1 | Où vit le code d'ingestion ? | **Un seul dépôt.** Le pipeline rejoint l'app dans `pipeline/`, historique conservé ([ADR 0009](../adr/0009-un-seul-depot.md)). |
| 2 | Délai d'affichage cible | **10 min acceptées.** Pas de chemin rapide vers Postgres ([ADR 0004](../adr/0004-postgres-pour-servir.md) acceptée). |
| 3 | Profondeur de l'enrichissement | **Zones cardio sur 26 semaines.** L'historique complet (résumés) sert au Coach IA ; les records sur l'entraînement viennent d'un enrichissement d'appoint des courses à pied, sur le quota inutilisé ([ADR 0008](../adr/0008-historique-progressif.md) acceptée). |
| 4 | Limites Strava | **Déjà accordées** : 300 lectures par 15 min, 3 000 par jour, 999 athlètes. Suffisant jusqu'à la capacité maximale (section 5). Au-delà, les milliers d'utilisateurs sont joués par le simulateur. |
| 5 | Grafana sur BigQuery | **Non.** Grafana sert uniquement à la supervision (Prometheus). La vue `all_activities` et les tableaux de bord Grafana sur BigQuery sont retirés à l'étape M5. |
