# 1. Python déjà installé. On utilise la version "slim-bullseye" pour compatibilité avec OpenSSL
FROM python:3.10-slim-bullseye

# 2. On crée un dossier de travail dans le conteneur (comme un "cd /app")
WORKDIR /app

# 3. On copie le fichier des dépendances de votre PC vers le conteneur
COPY requirements.txt .

# 4. On installe les librairies nécessaires DANS le conteneur
RUN pip install -r requirements.txt

# 5. On copie tout le reste de votre code (le script python) dans le conteneur
COPY . .

# 6. Exposition du port 5000
EXPOSE 5000

# 7. Au démarrage : migrations de la base (une seule fois), puis Gunicorn
CMD ["sh", "-c", "python -m database.bootstrap && exec gunicorn -w 4 -b 0.0.0.0:5000 main:app"]