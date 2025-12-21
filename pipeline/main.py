import os
import requests
import json
import time
from dotenv import load_dotenv

load_dotenv()

# --- Configuration ---
api_config = {
    "auth_url": "https://www.strava.com/oauth/token",
    "activities_url": "https://www.strava.com/api/v3/athlete/activities",
    "client_id": os.getenv("Louis_CLIENT_ID"),
    "client_secret": os.getenv("Louis_CLIENT_SECRET"),
    "refresh_token": os.getenv("Louis_REFRESH_TOKEN"),
    "timeout": 15
}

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
    per_page = 200  # Maximum autorise par Strava par requete
    
    print("Debut de l'extraction de TOUTES les activites...")

    while True:
        params = {
            'per_page': per_page,
            'page': page
        }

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
            
            # Si la liste est vide, c'est qu'on a tout recupere
            if not data:
                print("Fin de la pagination (page vide recue).")
                break
            
            # On ajoute les activites de cette page a notre liste totale
            all_activities.extend(data)
            print(f" -> {len(data)} activites recuperees sur cette page.")
            
            # On passe a la page suivante
            page += 1
            
            # Petite pause pour etre gentil avec l'API (evite les erreurs 429 Too Many Requests)
            time.sleep(0.1)

        except requests.exceptions.RequestException as e:
            print(f"Erreur lors de la recuperation de la page {page}: {e}")
            break
            
    return all_activities

# --- Execution ---
if __name__ == "__main__":
    token = get_access_token(api_config)
    
    if token:
        activities = get_all_activities(token, api_config)
        
        if activities:
            total = len(activities)
            print(f"\nTERMINE : {total} activites au total ont ete extraites.")
            
            # Affichage des dates de la premiere et derniere activite recuperee pour verif
            if total > 0:
                print(f"Plus recente : {activities[0].get('start_date_local')}")
                print(f"Plus ancienne : {activities[-1].get('start_date_local')}")