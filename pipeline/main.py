import os
import datetime
from dotenv import load_dotenv

# Import de TOUTES nos fonctions
from assets.strava_ELT_functions import (
    get_access_token, 
    get_all_activities, 
    get_bigquery_client, 
    load_json_data
)

# Chargement du .env
load_dotenv()

# --- CONFIGURATION ---
CREDENTIALS_FILE = "Credentials.json"
DATASET_ID = "dashboardstrava-grafana.strava_data"
TABLE_TARGET = "test_table_louis"

API_CONFIG = {
    "auth_url": "https://www.strava.com/oauth/token",
    "activities_url": "https://www.strava.com/api/v3/athlete/activities",
    "client_id": os.getenv("Louis_CLIENT_ID"),
    "client_secret": os.getenv("Louis_CLIENT_SECRET"),
    "refresh_token": os.getenv("Louis_REFRESH_TOKEN"),
    "timeout": 15
}

def main():
    # 1. Connexion BigQuery
    bq_client = get_bigquery_client(CREDENTIALS_FILE)
    if not bq_client:
        return

    # 2. Connexion Strava
    print("\n--- AUTHENTIFICATION STRAVA ---")
    token = get_access_token(API_CONFIG)
    
    if not token:
        print("Impossible d'obtenir le token Strava. Arret.")
        return

    # 3. Recuperation des activites
    activities_strava = get_all_activities(token, API_CONFIG)
    
    if not activities_strava:
        print("Aucune activite recuperee.")
        return

    # 4. Preparation des donnees pour BigQuery
    # On doit transformer le format Strava pour qu'il colle a notre schema de table
    print("\n--- TRANSFORMATION DES DONNEES ---")
    rows_to_insert = []
    current_time = datetime.datetime.now(datetime.timezone.utc).isoformat()
    
    # Pour l'exemple, on prend juste les 5 dernieres activites pour ne pas saturer
    # Si tu veux tout envoyer, retire le [:5]
    activities_to_process = activities_strava[:5] 

    for activity in activities_to_process:
        row = {
            "activity_id": activity.get("id"),
            "athlete_name": "Louis", # Tu pourras rendre ca dynamique plus tard
            "ingestion_datetime": current_time,
            "raw_data": activity # On met tout le JSON Strava ici
        }
        rows_to_insert.append(row)

    # 5. Envoi vers BigQuery
    load_json_data(bq_client, DATASET_ID, TABLE_TARGET, rows_to_insert)

if __name__ == "__main__":
    main()