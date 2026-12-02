# 0007. Jetons Strava chiffrés et délivrés un par un

- **Statut** : Acceptée, mise en œuvre à l'étape M2 (procédure : [`docs/exploitation/cles-de-chiffrement.md`](../exploitation/cles-de-chiffrement.md))
- **Date** : 2026-12-02

## Contexte
Aujourd'hui, les jetons Strava (accès et rafraîchissement) sont stockés en clair dans la base de l'app. La route `GET /etl/stravausers` renvoie ceux de **tous** les utilisateurs en une seule réponse (faille F3).
- **Fuite** : une compromission du script d'ingestion, de son `.env` ou du réseau expose tous les comptes.
- **Rafraîchissement concurrent** : avec plusieurs workers, deux rafraîchissements simultanés du même jeton peuvent s'invalider mutuellement.

## Décision
- **Chiffrement au repos** avec Fernet (AES-128 + HMAC). La clé est fournie par variable d'environnement, jamais dans le dépôt ni dans les journaux, et sa rotation est possible grâce à `MultiFernet`.
- **Une route interne `POST /internal/strava/athletes/<athlete_id>/token`** renvoie un jeton d'accès **valide pour un seul athlète**. Elle le rafraîchit si besoin, sous verrou de ligne (`SELECT … FOR UPDATE`). Elle n'accepte qu'un jeton Bearer dédié (`INTERNAL_API_TOKEN`), distinct de celui du frontend.
- **La route `GET /etl/stravausers` est marquée obsolète** (en-tête `Deprecation`) et supprimée à l'étape M3, quand les workers remplacent l'ancien script.
- **Le jeton n'est jamais journalisé**, conformément aux règles de sécurité de `CONTRIBUTING.md`.

## Alternatives écartées
- **Donner aux workers un accès direct à la base des jetons.** Cela multiplie les composants qui détiennent la clé de chiffrement.
- **Google Secret Manager, un secret par athlète.** C'est inadapté à des milliers de secrets qui changent toutes les 6 heures, et il y a un coût par accès.
- **Garder la route en lot, sur réseau privé.** Elle reste un point unique de fuite massive, et ne règle pas le rafraîchissement concurrent.

## Conséquences
- **Une compromission d'un worker** n'expose que les jetons des athlètes en cours de traitement.
- **L'API devient un intermédiaire obligatoire de l'ingestion.** Elle doit être disponible pour que les workers avancent, ce qu'on surveille comme le reste.
- **Migration** : un script chiffre les jetons existants lors de la bascule vers Postgres (M1-M2).
