# StravaProject-ELT

## Structure du fichier .env

Le fichier `.env` contient les variables d'environnement nécessaires au fonctionnement du projet :

- **AURELIEN_CLIENT_ID** : Identifiant client de l'application Strava d'Aurélien
- **AURELIEN_CLIENT_SECRET** : Clé secrète pour l'authentification Strava
- **AURELIEN_REFRESH_TOKEN** : Token de rafraîchissement pour l'API Strava (Obtenu en executrant le code `assets/exchange.py`)
- De meme pour les autres athletes

## Fichier credentials.json
Ce fichier doit être placé à la racine du projet. Il contient les credentials de Google Cloud nécessaires pour l'authentification et l'accès aux services Google Cloud utilisés par le projet.
