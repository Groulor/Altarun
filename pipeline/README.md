# Pipeline de données Altarun

Récupération des activités Strava des athlètes (ingestion) et leur mise en forme dans BigQuery (transformation dbt). L'architecture complète et ses justifications : [`docs/architecture`](../docs/architecture/README.md) et [`docs/adr`](../docs/adr/README.md).

```
pipeline/
├── ingestion/
│   ├── altarun_ingestion/     # workers d'ingestion (étape M3)
│   │   ├── worker.py          # boucle : réserver un import, le faire avancer, recommencer
│   │   ├── historique.py      # import d'historique : résumés puis zones cardio (26 semaines)
│   │   ├── quota.py           # limiteur de quota Strava partagé (Redis)
│   │   ├── brut.py            # écriture de la table brute (local NDJSON ou BigQuery)
│   │   ├── strava.py, api.py  # clients Strava et API interne d'Altarun
│   │   └── config.py          # variables d'environnement
│   ├── schemas/               # schéma de raw.strava_activity_versions (fait foi)
│   └── Dockerfile
├── simulateur/                # faux Strava en HTTP (tests de bout en bout, charge à l'étape M7)
└── transformation/            # modèles dbt (refonte à l'étape M5)
```

## Lancer les workers

Avec Docker, depuis la racine du dépôt : `docker compose up -d altarun_ingestion`. Ajouter `--scale altarun_ingestion=3` pour en faire tourner trois. Variables dans `pipeline/ingestion/.env` : voir la section INGESTION de `.env.example`.

En local, contre le simulateur :

```bash
cd pipeline/simulateur && SIM_QUOTA_15MIN=300 SIM_QUOTA_JOUR=3000 flask --app strava_simule run -p 5050
cd pipeline/ingestion && STRAVA_API_URL=http://localhost:5050/api/v3 API_URL=http://localhost:5000 \
    INTERNAL_API_TOKEN=... REDIS_URL=redis://localhost:6379/0 ECRIVAIN_BRUT=local python -m altarun_ingestion.worker
```

Côté simulateur, le jeton d'accès d'un athlète est `sim-<identifiant Strava>`.

## Garanties (testées)

- **Rien n'est perdu.** Les données brutes sont écrites avant que le curseur avance. Un worker tué en plein import est remplacé à l'expiration de sa réservation, au même curseur.
- **Pas deux fois le même athlète.** Les workers concurrents obtiennent des athlètes différents (`SKIP LOCKED`), sans s'attendre.
- **Jamais au-delà du quota Strava.** Tous les workers passent par un compteur Redis atomique. L'historique laisse 40 % du quota libre, les zones cardio 20 %.
- **Des zones cardio sans appels inutiles** : seulement pour les séances enregistrées avec un cardio, sur 26 semaines.

Tests : `pytest tests/pipeline` (dont l'import de bout en bout avec arrêt brutal), et `pytest tests/api` pour la réservation et les curseurs.
