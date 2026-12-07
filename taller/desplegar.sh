#!/bin/bash
# Monta (o actualiza) el taller de Qwen en caja. Idempotente. Ver README.md.
#   bash taller/desplegar.sh            # construye la imagen y (re)arranca el contenedor
# Necesita en ~/stack/backend.env: JACOBO_URL, JACOBO_CLAVE, TELEGRAM_BOT_TOKEN,
# TELEGRAM_CHAT_ID y TALLER_TOKEN (el mismo que pide el backend en /taller/*).
set -eu
DATOS=${TALLER_DIR:-$HOME/taller-datos}
ENV_BACKEND=${BACKEND_ENV:-$HOME/stack/backend.env}
REPO=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$DATOS/resumenes"
umask 077
{
  grep -E '^(JACOBO_URL|JACOBO_CLAVE|JACOBO_MODELO|JACOBO_NUCLEO|TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID|TALLER_TOKEN)=' "$ENV_BACKEND"
  grep -E '^DEPLOY_GITHUB_TOKEN=' "$ENV_BACKEND" | sed 's/^DEPLOY_GITHUB_TOKEN=/TALLER_GITHUB_TOKEN=/'
  echo "TALLER_REPO_URL=$(git -C "$REPO" remote get-url origin)"
  echo "TALLER_REPOS=${TALLER_REPOS:-$(git -C "$REPO" remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"
  echo "TALLER_BACKEND_URL=${TALLER_BACKEND_URL:-http://backend:8080}"
} > "$HOME/taller.env"
docker build -q -t taller -f "$REPO/taller/Dockerfile" "$REPO"
docker rm -f taller >/dev/null 2>&1 || true
RED=$(docker inspect backend --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')
# Los mutantes pasan miles de tests: con un tope de CPU, que caja se calienta.
docker run -d --name taller --restart unless-stopped --network "$RED" --cpus 1.5 \
  --env-file "$HOME/taller.env" -v "$DATOS:/datos" \
  --log-opt max-size=20m --log-opt max-file=2 taller >/dev/null
sleep 5
docker logs --tail 5 taller
