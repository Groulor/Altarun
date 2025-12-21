import os
import time
import requests
from google.cloud import bigquery
from google.oauth2 import service_account

# --- FONCTIONS STRAVA ---

def get_access_token(config):
    """
    Recuperation du token via Refresh Token
    """
    payload = {
        'grant_type': 'refresh_token',
        'refresh_token': config["refresh_token"],
        'client_id': config["client_id"],
        'client_secret': config["client_secret"]
    }
    
    try:
        response = requests.post(config["auth_url"], data=payload, timeout=config["timeout"])
        response.raise_for_status()
        return response.json().get("access_token")
    except Exception as e:
        print(f"Erreur Auth : {e}")
        return None

def get_all_activities(token, config):
    """
    Boucle sur toutes les pages pour recuperer l'historique complet.
    """
    headers = {'Authorization': f"Bearer {token}"}
    all_activities = []
    page = 1
    per_page = 200
    
    print("Debut de l'extraction de TOUTES les activites...")

    while True:
        params = {'per_page': per_page, 'page': page}

        try:
            print(f"Demande de la page {page} ...")
            response = requests.get(
                config["activities_url"], 
                headers=headers, 
                params=params, 
                timeout=config["timeout"]
            )
            response.raise_for_status()
            
            data = response.json()
            
            if not data:
                print("Fin de la pagination.")
                break
            
            all_activities.extend(data)
            print(f" -> {len(data)} activites recuperees sur cette page.")
            
            page += 1
            time.sleep(0.1)

        except requests.exceptions.RequestException as e:
            print(f"Erreur lors de la recuperation de la page {page}: {e}")
            break
            
    return all_activities

# --- FONCTIONS BIGQUERY ---

def get_bigquery_client(credentials_path):
    if not os.path.exists(credentials_path):
        print(f"Erreur : Le fichier {credentials_path} est introuvable.")
        return None

    try:
        credentials = service_account.Credentials.from_service_account_file(credentials_path)
        client = bigquery.Client(credentials=credentials, project=credentials.project_id)
        print(f"Connexion BigQuery reussie : {credentials.project_id}")
        return client
    except Exception as e:
        print(f"ECHEC DE LA CONNEXION BQ : {e}")
        return None

def list_tables(client, dataset_id):
    print(f"Recherche des tables dans le dataset : {dataset_id} ...")
    try:
        tables = list(client.list_tables(dataset_id))
        if tables:
            print("--- TABLES TROUVÉES ---")
            for table in tables:
                print(f" - {table.table_id}")
            print("-----------------------")
        else:
            print(f"Aucune table trouvée.")
    except Exception as e:
        print(f"Erreur lors du listing : {e}")

def load_json_data(client, dataset_id, table_name, data_rows):
    full_table_id = f"{dataset_id}.{table_name}"
    print(f"--- ENVOI VERS BIGQUERY ---")
    print(f"Cible : {full_table_id}")
    print(f"Nombre de lignes a inserer : {len(data_rows)}")

    job_config = bigquery.LoadJobConfig(
        source_format=bigquery.SourceFormat.NEWLINE_DELIMITED_JSON,
        write_disposition=bigquery.WriteDisposition.WRITE_APPEND,
    )

    try:
        job = client.load_table_from_json(
            data_rows, 
            full_table_id, 
            job_config=job_config
        )
        job.result() 
        print(f"Succes : Chargement termine.")
        return True

    except Exception as e:
        print(f"Erreur lors du chargement : {e}")
        if hasattr(e, 'errors'):
            print(f"Details : {e.errors}")
        return False