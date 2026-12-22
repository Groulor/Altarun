#!/usr/bin/env bash
# Installe ou met à jour Altarun sur le serveur. Peut être relancé sans risque.
#   1er lancement : crée .env avec des secrets aléatoires, à compléter avec les clés Strava
#   suivants      : construit les images et démarre tout
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  (umask 077 && cat > .env <<FIN
# Secrets d'Altarun. Ne jamais partager ni committer ce fichier.
# À COMPLÉTER : https://www.strava.com/settings/api
STRAVA_CLIENT_ID=
STRAVA_CLIENT_SECRET=

# Facultatif : envoi des mails « mot de passe oublié » (mot de passe d'application Gmail, entre apostrophes)
MAIL_USERNAME=
MAIL_PASSWORD=

APP_PUBLIC_URL=https://altarun.louisbutin.fr
RESEAU_PROXY=services_net

# Générés automatiquement. STRAVA_TOKEN_KEYS est à SAUVEGARDER hors du serveur.
POSTGRES_PASSWORD=$(openssl rand -hex 24)
API_TOKEN=$(openssl rand -hex 32)
INTERNAL_API_TOKEN=$(openssl rand -hex 32)
SECRET_KEY_FRONT=$(openssl rand -hex 32)
STRAVA_TOKEN_KEYS=$(openssl rand -base64 32 | tr '+/' '-_')
FIN
  )
  echo "Fichier .env créé. Complète STRAVA_CLIENT_ID et STRAVA_CLIENT_SECRET (nano .env), puis relance ce script."
  exit 0
fi

for v in STRAVA_CLIENT_ID STRAVA_CLIENT_SECRET; do
  grep -Eq "^$v=.+" .env || { echo "Il manque $v dans .env (nano .env)."; exit 1; }
done

reseau=$(sed -n 's/^RESEAU_PROXY=//p' .env)
docker network inspect "${reseau:-services_net}" >/dev/null 2>&1 \
  || { echo "Le réseau Docker « ${reseau:-services_net} » n'existe pas : corrige RESEAU_PROXY dans .env."; exit 1; }

mkdir -p -m 700 sauvegardes
export COMPOSE_PARALLEL_LIMIT=1 # une image à la fois : ménage la mémoire du serveur
docker compose build
docker compose up -d --wait --wait-timeout 240
docker compose ps --format 'table {{.Name}}\t{{.Status}}'
echo "Altarun tourne. Dans Nginx Proxy Manager : http://altarun:5001"
