import logging
import sys
import os
import datetime
from dotenv import load_dotenv
from datetime import datetime

# Configuration du Logger
# Cela force les logs à sortir sur stdout (ce que Docker écoute)
logging.basicConfig(
    level=logging.INFO, # Capture tout ce qui est INFO, WARNING, ERROR
    format='%(asctime)s - %(levelname)s - %(message)s', # Format : 2023-10-25 10:00:00 - INFO - Message
    handlers=[
        logging.StreamHandler(sys.stdout)
    ]
)

logger = logging.getLogger()

logger.info("Démarrage du script ELT Strava.")

# Import des fonctions
from assets.strava_ELT_functions import (
    get_access_token, 
    get_strava_activities, 
    get_bigquery_client, 
    get_last_activity_date,
    load_json_data,
    inject_timestamp
)

load_dotenv()


# On récupère le chemin du dossier où se trouve CE fichier (main.py)
# Que tu lances le script depuis la racine, le dossier ingestion ou la lune, ça sera toujours bon.
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

#On construit le chemin complet vers le JSON
CREDENTIALS_FILE = os.path.join(BASE_DIR, "credentials.json")


# --- CONFIGURATION GLOBALE ---
DATASET_ID = "dashboardstrava-grafana.strava_data"
TABLE_TARGET = "raw_activities_copy"

# Liste des utilisateurs a traiter
# On associe le "Nom" qui ira dans la BDD avec le "Prefixe" des variables .env
USERS_TO_SYNC = [
    {"name": "Louis", "env_prefix": "LOUIS"},
    {"name": "Aurelien", "env_prefix": "AURELIEN"}
]

BASE_API_CONFIG = {
    "auth_url": "https://www.strava.com/oauth/token",
    "activities_url": "https://www.strava.com/api/v3/athlete/activities",
    "timeout": 15
}

def to_epoch(date_str):
    """Convertit une string ISO en timestamp int."""
    if not date_str:
        return None
    dt = datetime.fromisoformat(date_str.replace('Z', '+00:00'))
    return int(dt.timestamp())

def process_user(bq_client, user_config):
    """Traite le pipeline pour un utilisateur specifique."""
    athlete_name = user_config["name"]
    prefix = user_config["env_prefix"]
    
    logger.info(f"--- TRAITEMENT DE L'UTILISATEUR : {athlete_name} ---")

    # 1. Construction de la config specifique a l'utilisateur
    user_api_config = BASE_API_CONFIG.copy()
    user_api_config["client_id"] = os.getenv(f"{prefix}_CLIENT_ID")
    user_api_config["client_secret"] = os.getenv(f"{prefix}_CLIENT_SECRET")
    user_api_config["refresh_token"] = os.getenv(f"{prefix}_REFRESH_TOKEN")

    # Verif des cles
    if not user_api_config["client_id"] or not user_api_config["refresh_token"]:
        logger.error(f"Erreur : Identifiants manquants dans le .env pour {prefix}")
        return

    # 2. Analyse Incrementale (Specifique a cet athlete)
    logger.info("ANALYSE INCREMENTALE")
    # Note: on passe athlete_name a la fonction maintenant
    last_date_str = get_last_activity_date(bq_client, DATASET_ID, TABLE_TARGET, athlete_name)
    
    last_epoch = None
    if last_date_str:
        logger.info(f"Mode : Recuperation des activites apres le {last_date_str}")
        last_epoch = to_epoch(last_date_str)
    else:
        logger.info(f"Aucune donnee pour {athlete_name}. Mode : Chargement INITIAL.")
    # 3. Authentification
    token = get_access_token(user_api_config)
    if not token:
        logger.error(f"Echec authentification pour {athlete_name}")
        return

    # 4. Recuperation
    activities = get_strava_activities(token, user_api_config, after_timestamp=last_epoch)
    
    if not activities:
        logger.info(f"Rien de nouveau a importer pour {athlete_name}.")
        return

    # 5. Transformation
    logger.info("Creation des lignes a inserer dans BigQuery")
    rows_to_insert = []
    
    for activity in activities:
        row = {
            "activity_id": activity.get("id"),
            "athlete_name": athlete_name,  # On met le bon nom ici
            "ingestion_datetime": activity.get("start_date"), 
            "raw_data": activity,
            "created_at": datetime.utcnow().isoformat()
        }
        rows_to_insert.append(row)

    # 6. Envoi
    logger.info(f"Insertion de {len(rows_to_insert)} lignes dans BigQuery.")
    load_json_data(bq_client, DATASET_ID, TABLE_TARGET, rows_to_insert)
    logger.info(f"Import termine pour {athlete_name}.")

def main():
    # Connexion BigQuery unique pour tout le script
    bq_client = get_bigquery_client(CREDENTIALS_FILE)
    if not bq_client:
        return

    # Boucle sur chaque utilisateur defini en haut
    for user in USERS_TO_SYNC:
        process_user(bq_client, user)
    inject_timestamp(bq_client, DATASET_ID, "elt_executions", [{"execution_ts": datetime.utcnow().isoformat()}])
    

if __name__ == "__main__":
    main()