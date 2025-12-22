# 1. L'ingrédient de base (L'OS avec Python déjà installé)
FROM python:3.10-slim

# 2. On crée un dossier de travail dans le conteneur (comme un "cd /app")
WORKDIR /app

# 3. On copie le fichier des dépendances de votre PC vers le conteneur
COPY requirements.txt .

# 4. On installe les librairies nécessaires DANS le conteneur
RUN pip install -r requirements.txt

# 5. On copie tout le reste de votre code (le script python) dans le conteneur
COPY . .

# 6. La commande finale : ce que le conteneur fait quand il démarre
CMD ["python", "main.py"]