import os
import time
import requests
from google.cloud import bigquery
from google.oauth2 import service_account

import logging
logger = logging.getLogger(__name__)

# --- FONCTIONS STRAVA ---

def get_access_token(config):
    payload = {
        'grant_type': 'refresh_token',
        'refresh_token': config["refresh_token"],
        'client_id': config["client_id"],
        'client_secret': config["client_secret"]
    }
    
    try:
        response = requests.post(config["auth_url"], data=payload, timeout=config["timeout"])
        response.raise_for_status()
        return response.json().get("access_token"), response.json().get("expires_at")
    except Exception as e:
        logger.error(f"Erreur Auth : {e}")
        return None

def get_strava_activities(token, config, after_timestamp=None):
    headers = {'Authorization': f"Bearer {token}"}
    all_activities = []
    page = 1
    per_page = 200
    
    params = {'per_page': per_page}
    
    if after_timestamp:
        logger.info(f"Filtre actif : Recuperation des activites apres le timestamp {after_timestamp}")
        params['after'] = after_timestamp
    else:
        logger.info("Aucun filtre de date : Recuperation complete (Full Load).")

    while True:
        params['page'] = page
        
        try:
            logger.info(f"Demande de la page {page} ...")
            response = requests.get(
                config["activities_url"], 
                headers=headers, 
                params=params, 
                timeout=config["timeout"]
            )
            response.raise_for_status()
            
            data = response.json()
            
            if not data:
                logger.info("Fin de la pagination.")
                break
            
            all_activities.extend(data)
            logger.info(f" -> {len(data)} activites recuperees sur cette page.")
            
            page += 1
            time.sleep(0.1)

        except requests.exceptions.RequestException as e:
            logger.error(f"Erreur lors de la recuperation de la page {page}: {e}")
            break
            
    return all_activities

# --- FONCTIONS BIGQUERY ---

def get_bigquery_client(credentials_path):
    if not os.path.exists(credentials_path):
        logger.error(f"Erreur : Le fichier {credentials_path} est introuvable.")
        return None

    try:
        credentials = service_account.Credentials.from_service_account_file(credentials_path)
        client = bigquery.Client(credentials=credentials, project=credentials.project_id)
        return client
    except Exception as e:
        logger.error(f"ECHEC DE LA CONNEXION BQ : {e}")
        return None

def get_last_activity_date(client, dataset_id, table_name, athlete_name):
    """
    Cherche la date de l'activite la plus recente POUR UN ATHLETE DONNE.
    """
    full_table_id = f"{dataset_id}.{table_name}"
    
    # AJOUT DU WHERE clause pour filtrer par nom
    query = f"""
        SELECT MAX(activity_datetime) as max_date
        FROM `{full_table_id}`
        WHERE athlete_id = {athlete_name}
    """
    
    try:
        query_job = client.query(query)
        results = query_job.result()
        
        for row in results:
            if row.max_date:
                return row.max_date.isoformat()
            return None
            
    except Exception as e:
        # Si la table n'existe pas ou erreur, on renvoie None
        return None

def load_json_data(client, dataset_id, table_name, data_rows):
    full_table_id = f"{dataset_id}.{table_name}"
    logger.info(f"--- ENVOI VERS BIGQUERY ---")
    logger.info(f"Cible : {full_table_id}")
    logger.info(f"Nombre de lignes a inserer : {len(data_rows)}")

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
        logger.info(f"Succes : Chargement termine.")
        return True

    except Exception as e:
        logger.error(f"Erreur lors du chargement : {e}")
        return False

def inject_timestamp(client, dataset_id, table_name, data_rows):
    full_table_id = f"{dataset_id}.{table_name}"
    logger.info(f"--- INSCRIPTION DU TIMESTAMP D'EXECUTION---")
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
        logger.info(f"Succes : Chargement termine.")
        return True

    except Exception as e:
        logger.error(f"Erreur lors du chargement : {e}")
        return False
    