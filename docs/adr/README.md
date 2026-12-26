# Notes de décision d'architecture (ADR)

Une note par choix structurant : le contexte, la décision, les alternatives écartées et leurs conséquences. Une note acceptée ne se modifie plus. Si une décision change, on écrit une nouvelle note qui remplace l'ancienne et on l'indique dans les deux.

| N° | Décision | Statut |
|---|---|---|
| [0001](0001-webhooks-et-file-pubsub.md) | Webhooks Strava et file Pub/Sub plutôt qu'un script planifié | Proposée |
| [0002](0002-limiteur-de-quota-partage.md) | Un limiteur de quota Strava partagé, trois files par priorité | Acceptée, files d'historique remplacées par 0010 |
| [0003](0003-ecriture-bigquery.md) | Table brute versionnée, écrite par la Storage Write API | Proposée |
| [0004](0004-postgres-pour-servir.md) | Postgres pour servir l'app, BigQuery pour l'analyse | Acceptée |
| [0005](0005-indicateurs-calcules-dans-le-navigateur.md) | Les indicateurs dépendant du profil restent calculés dans le navigateur | Acceptée |
| [0006](0006-dagster.md) | Dagster pour orchestrer dbt et la copie vers Postgres | Proposée |
| [0007](0007-jetons-strava.md) | Jetons Strava chiffrés et délivrés un par un | Acceptée |
| [0008](0008-historique-progressif.md) | Import de l'historique en deux temps : résumé complet, détail récent | Acceptée |
| [0009](0009-un-seul-depot.md) | Un seul dépôt pour l'application et le pipeline de données | Acceptée |
| [0010](0010-import-historique-pilote-par-la-base.md) | L'import d'historique est piloté par une table en base, pas par une file | Acceptée |
| [0011](0011-coach-ia-outils-et-rag.md) | Coach IA : modèle généraliste, outils pour les chiffres, RAG pour les conseils | Acceptée |

Modèle pour une nouvelle note : [`modele.md`](modele.md).
