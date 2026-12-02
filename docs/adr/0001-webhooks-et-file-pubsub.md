# 0001. Webhooks Strava et file Pub/Sub plutôt qu'un script planifié

- **Statut** : Proposée
- **Date** : 2026-12-02

## Contexte
Le script actuel (`pipeline/ingestion/main.py`) est lancé périodiquement et interroge Strava pour chaque utilisateur, qu'il ait fait du sport ou non.
- **Il gaspille du quota.** Avec 1 000 utilisateurs et un passage par heure, il faut 24 000 appels par jour pour ne trouver, la plupart du temps, rien de nouveau. Le quota de lecture accordé à Altarun est de 3 000 appels par jour.
- **Il ralentit avec le nombre d'utilisateurs**, car il les traite un par un.
- **Il ignore les modifications et les suppressions.**

Strava propose des webhooks : un seul abonnement par application, qui reçoit un événement (création, modification, suppression d'activité, révocation d'un athlète) peu après qu'il se produit. Le message ne contient que des identifiants. Il doit être acquitté par un 200 en moins de 2 secondes, sinon Strava réessaie, 3 tentatives au total.

## Décision
Un **récepteur** dédié valide l'événement et le publie dans **Google Pub/Sub**, puis répond immédiatement. Des **workers** consomment la file et appellent Strava.
- Le récepteur ne fait aucun appel externe autre que la publication.
- Chaque message porte une clé d'idempotence `object_id:aspect_type:event_time`.
- Les workers sont sans état : on en ajoute ou on en retire sans coordination.
- Un rattrapage couvre les événements perdus quand notre serveur est indisponible plus longtemps que les tentatives de Strava. Il est lancé après chaque indisponibilité détectée, et une fois par semaine par sécurité.

## Alternatives écartées
- **Garder un script planifié, plus fréquent ou parallélisé.** Le coût en quota croît avec le nombre d'utilisateurs, pas avec le nombre de séances, et le délai reste celui de la période.
- **Traiter l'événement directement dans la requête du webhook.** L'appel à Strava et l'écriture BigQuery dépassent régulièrement 2 s, ce qui déclenche des renvois et des doublons. De plus, un pic d'événements saturerait le serveur web.
- **Redis Streams ou RabbitMQ sur notre serveur.** C'est viable, mais il faudrait assurer nous-mêmes la durabilité, la rétention et la supervision. Pub/Sub est géré, conserve les messages 7 jours, gère les messages non traitables (dead-letter) et ne coûte presque rien à notre volume. On est déjà sur GCP pour BigQuery.

## Conséquences
- **Délai réduit** : une séance est collectée quelques secondes après sa création, et le délai d'affichage dépend désormais de dbt (voir 0004).
- **Débit absorbé** : les pics (dimanche matin) sont absorbés par la file au lieu de saturer quoi que ce soit.
- **Adresse publique requise** : il faut une URL HTTPS publique pour le récepteur, avant de pouvoir tester de bout en bout. En local, on passe par le simulateur Strava.
- **Événements non signés** : Strava ne signe pas ses événements. Ils restent donc de simples déclencheurs, et la donnée est toujours relue chez Strava avec le jeton de l'athlète.
