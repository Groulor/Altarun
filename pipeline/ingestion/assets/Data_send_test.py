import os
import json
from datetime import datetime, timezone
from google.cloud import bigquery
from google.oauth2 import service_account

# --- CONFIGURATION ---
CREDENTIALS_FILE = "Credentials.json"
DATASET_ID = "dashboardstrava-grafana.strava_data"
TABLE_NAME = "test_table_louis"

def get_client():
    if not os.path.exists(CREDENTIALS_FILE):
        print(f"Erreur : Le fichier {CREDENTIALS_FILE} est introuvable.")
        return None

    try:
        credentials = service_account.Credentials.from_service_account_file(CREDENTIALS_FILE)
        client = bigquery.Client(credentials=credentials, project=credentials.project_id)
        print(f"Connexion reussie au projet : {credentials.project_id}")
        return client
    except Exception as e:
        print(f"ECHEC DE LA CONNEXION : {e}")
        return None

def list_my_tables(client):
    print(f"Recherche des tables dans le dataset : {DATASET_ID} ...")
    try:
        tables = list(client.list_tables(DATASET_ID))
        if tables:
            print("\n--- TABLES TROUVÉES ---")
            for table in tables:
                print(f" - {table.table_id}")
            print("-----------------------")
        else:
            print(f"Aucune table trouvée.")
    except Exception as e:
        print(f"Erreur lors du listing : {e}")

def insert_test_data(client):
    full_table_id = f"{DATASET_ID}.{TABLE_NAME}"
    print(f"\n--- INSERTION DE DONNEES (BATCH LOAD) ---")
    print(f"Cible : {full_table_id}")

    # Correction du warning datetime : utilisation de timezone aware
    current_time = datetime.now(timezone.utc).isoformat()

    rows_to_insert = [
        {
            "activity_id": 202,
            "athlete_name": "Louis Batch Load",
            "ingestion_datetime": current_time,
            "raw_data": {
                "test_run": True,
                "method": "load_job",
                "details": {
                    "vitesse": 25.0,
                    "status": "ok"
                }
            }
        }
    ]

    # Configuration du Job pour le chargement
    job_config = bigquery.LoadJobConfig(
        # Indique que le format source est JSON ligne par ligne (Newline Delimited JSON)
        source_format=bigquery.SourceFormat.NEWLINE_DELIMITED_JSON,
        # Si la table existe deja, on ajoute les donnees a la suite
        write_disposition=bigquery.WriteDisposition.WRITE_APPEND,
    )

    try:
        # On utilise load_table_from_json au lieu de insert_rows_json
        job = client.load_table_from_json(
            rows_to_insert, 
            full_table_id, 
            job_config=job_config
        )
        
        # On attend la fin du job (bloquant, mais necessaire pour savoir si ca a marche)
        print("Envoi en cours...")
        job.result() 

        print(f"Succes : {job.output_rows} ligne(s) ajoutee(s).")

    except Exception as e:
        print(f"Erreur lors du chargement : {e}")
        # Si erreur, on affiche les erreurs specifiques du job s'il y en a
        if hasattr(e, 'errors'):
            print(f"Details : {e.errors}")

if __name__ == "__main__":
    bq_client = get_client()

    if bq_client:
        list_my_tables(bq_client)
        insert_test_data(bq_client)