#!/usr/bin/env bash
# Sauvegarde la base d'Altarun dans sauvegardes/ et garde les 14 plus récentes.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p sauvegardes
f="sauvegardes/altarun_$(date +%Y-%m-%d_%H%M%S).sql.gz"
# Écrite sous un nom temporaire : une sauvegarde interrompue ne passe jamais pour une bonne
docker compose exec -T altarun_db pg_dump -U altarun altarun | gzip > "$f.partiel"
mv "$f.partiel" "$f"
ls -1t sauvegardes/altarun_*.sql.gz | tail -n +15 | xargs -r rm --
echo "Sauvegarde : $f ($(du -h "$f" | cut -f1))"
