# 0003. Table brute versionnée, écrite par la Storage Write API

- **Statut** : Proposée
- **Date** : 2026-12-02

## Contexte
L'existant écrit dans `raw_activities` par un load job par utilisateur, en ajout seul (`WRITE_APPEND`).
- **Pas de doublons évités** (F6), **pas de modifications ni de suppressions** (F5).
- **Quota de modifications de table** : BigQuery limite le nombre de modifications d'une table par jour. Cette limite est fixe et ne peut pas être augmentée. Les load jobs y comptent, même en échec. Un load job par événement ne tiendrait pas à l'échelle visée.

## Décision
- Une table **`raw.strava_activity_versions`** en ajout seul, où chaque ligne est une *version* d'un élément : `summary`, `detail`, `zones`, `update` ou `delete`. Elle contient l'identifiant de l'athlète et de l'activité, `event_time`, `fetched_at`, la réponse Strava complète en JSON et un `ingestion_id`.
- **Partitionnée** par jour de `fetched_at`, **regroupée** par `athlete_id`.
- **Écriture** par la **Storage Write API**, flux par défaut : écriture en continu, faible latence, et elle n'entre pas dans le quota des load jobs.
- **Dédoublonnage et choix de la dernière version dans dbt** (`QUALIFY ROW_NUMBER()`), pas à l'écriture. La garantie est « au moins une fois » à l'écriture, « exactement une fois » dans les modèles.

## Alternatives écartées
- **`MERGE` à chaque événement dans une table « à jour ».** C'est une requête par événement, chère et lente. On perd aussi l'historique des versions, donc la possibilité de rejouer.
- **Micro-lots en fichiers sur Cloud Storage puis un load job toutes les N minutes.** C'est viable et peu coûteux, mais ajoute un composant (le bucket, le chargeur) et du délai. C'est la solution de repli si la Storage Write API pose problème.
- **Insertions en continu historiques (`insertAll`).** C'est l'API plus ancienne et plus chère que la Storage Write API, sans avantage ici.

## Conséquences
- **Tout est rejouable** : on peut reconstruire `fct_activities` depuis le brut, par exemple après une correction de la logique de transformation.
- **Le brut grossit à chaque version.** Le partitionnement permet d'expirer les versions intermédiaires anciennes si le coût le justifie (à mesurer).
- **L'effacement RGPD** passe par un `DELETE` ciblé par `athlete_id`. Les requêtes DML ne comptent pas dans le quota de modifications de table.
