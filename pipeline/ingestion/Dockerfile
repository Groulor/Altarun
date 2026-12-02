# Worker d'ingestion Strava (étape M3). Plusieurs exemplaires peuvent tourner en parallèle :
#   docker compose up -d --scale altarun_ingestion=3
FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY altarun_ingestion ./altarun_ingestion
COPY schemas ./schemas

# Pas de droits root dans le conteneur
RUN useradd --create-home altarun && mkdir -p /app/donnees && chown altarun /app/donnees
USER altarun

# SIGTERM (docker stop) : la page en cours se termine, la tâche est libérée
STOPSIGNAL SIGTERM
CMD ["python", "-m", "altarun_ingestion.worker"]
