# 0010. L'import d'historique est piloté par une table en base, pas par une file

- **Statut** : Acceptée, mise en œuvre à l'étape M3
- **Date** : 2026-12-02
- **Remplace en partie** : [0002](0002-limiteur-de-quota-partage.md) pour les files `strava-backfill` et `strava-enrich`, et [0001](0001-webhooks-et-file-pubsub.md) pour la demande d'import publiée par l'API

## Contexte
Les notes 0001 et 0002 prévoyaient que l'API publie une demande `backfill_requested` dans Pub/Sub, puis que les workers enchaînent des messages d'historique et d'enrichissement.

En construisant M3, il est apparu que l'état d'un import (jusqu'où on en est, combien d'activités) **doit de toute façon vivre en base**, pour reprendre après une coupure et afficher la progression à l'utilisateur. Avec une file en plus, chaque import aurait deux registres à garder cohérents : le message et la ligne en base. Que faire, par exemple, d'un message rejoué alors que la base dit l'import terminé ?

## Décision
La ligne `strava_sync` d'un athlète **est** la tâche d'import.
- **Création** : la connexion Strava crée la ligne (phase `resumes`, curseur à 0). Une reconnexion du même compte reprend là où on en était. Un autre compte Strava repart de zéro.
- **Réservation** : un worker réserve une ligne pour une durée limitée (`POST /internal/strava/sync/reserver`), avec `SELECT … FOR UPDATE SKIP LOCKED`. Des workers simultanés obtiennent des athlètes différents, sans s'attendre.
- **Progression** : après chaque page, le worker enregistre son curseur (`PUT /internal/strava/sync/<id>`), qui ne peut jamais reculer. Un worker dont la réservation a expiré ne peut plus rien écrire.
- **Reprise** : un worker arrêté brutalement laisse sa réservation expirer, et un autre reprend au même curseur.
- **Partage du temps** : un worker rend la tâche après environ 2 minutes, et toujours après au moins une page, pour que tous les athlètes avancent en parallèle.
- **Règle d'or** : écrire les données brutes d'abord, avancer le curseur ensuite. Un arrêt entre les deux produit au pire des doublons exacts (même empreinte, éliminés par dbt), jamais une perte.

Les files Pub/Sub restent pour ce qui arrive de l'extérieur : les webhooks Strava (étape M4). Le limiteur de quota et ses réserves par priorité (0002) sont inchangés.

## Alternatives écartées
- **Une file Pub/Sub d'historique, l'état en base à côté** : deux sources de vérité à synchroniser, et le rejeu d'un message périmé à gérer.
- **Un message par page dans la file** : le curseur voyage dans le message. Mais l'utilisateur ne peut plus voir sa progression, et une page perdue (message expiré) ne se voit nulle part.
- **Un planificateur central qui distribue le travail** : un point unique de panne, alors que Postgres sait déjà distribuer les lignes entre workers concurrents.

## Conséquences
- **Mesuré à l'étape M3** ([`docs/mesures/m3_reprise_apres_arret_brutal.json`](../mesures/m3_reprise_apres_arret_brutal.json)) : 3 workers, 8 athlètes, un worker tué par `kill -9` en plein import. Résultat : 4 036 activités sur 4 036, aucune perdue, aucun doublon, zones cardio exactes.
- **Testé** : sans `SKIP LOCKED`, un worker attend la fin de la transaction d'un autre. Un test le détecte.
- **L'API devient un intermédiaire de l'ingestion** (réservation, curseurs) : sa disponibilité est surveillée comme celle de Redis.
- **Postgres porte un peu plus de charge** : une écriture par page de 200 activités, soit très peu.
