import requests
import os

# Remplacer par le code que tu viens de copier à l'étape 2
AUTHORIZATION_CODE = "edf2d23cdaf04aa8e3ee89e481585a1e3dddb306"

def get_initial_tokens():
    url = "https://www.strava.com/oauth/token"
    
    payload = {
        'client_id': '191253',
        'client_secret': '0aa3ec3d583afbf538a4143780dfc1f4b6a22c93',
        'code': AUTHORIZATION_CODE,
        'grant_type': 'authorization_code'
    }
    
    response = requests.post(url, data=payload)
    
    if response.status_code == 200:
        data = response.json()
        print("✅ Succès !")
        print(f"Ton REFRESH_TOKEN (à garder précieusement) : {data['refresh_token']}")
        print(f"Ton Access Token actuel : {data['access_token']}")
    else:
        print("❌ Erreur :", response.json())

if __name__ == "__main__":
    get_initial_tokens()