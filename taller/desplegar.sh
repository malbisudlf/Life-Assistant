#!/bin/bash
# Monta (o actualiza) el taller de Qwen. Idempotente. Ver README.md.
#   bash taller/desplegar.sh            # desde caja: construye y (re)arranca el taller en jacobo
#
# Se lanza en caja, que es donde están las claves (`backend.env`), pero el taller CORRE EN
# JACOBO desde el 2026-12-07: los mutantes pasan miles de tests y caja se calienta
# (thinkfan, 85 °C). Allí habla con Qwen sin salir de la máquina y con el backend de caja
# por Tailscale. La primera vez se lleva `~/taller-datos` de caja para no repetir lo hecho.
# Necesita en ~/stack/backend.env: JACOBO_CLAVE, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID y
# TALLER_TOKEN (el mismo que pide el backend en /taller/*).
set -eu
HOST=${TALLER_HOST:-jacobo}
DATOS=${TALLER_DIR:-$HOME/taller-datos}
ENV_BACKEND=${BACKEND_ENV:-$HOME/stack/backend.env}
REPO=$(cd "$(dirname "$0")/.." && pwd)
BACKEND_URL=${TALLER_BACKEND_URL:-http://$(tailscale ip -4 | head -1):8080}

umask 077
ENV_TMP=$(mktemp)
trap 'rm -f "$ENV_TMP"' EXIT
{
  grep -E '^(JACOBO_CLAVE|JACOBO_MODELO|JACOBO_NUCLEO|TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID|TALLER_TOKEN)=' "$ENV_BACKEND"
  grep -E '^DEPLOY_GITHUB_TOKEN=' "$ENV_BACKEND" | sed 's/^DEPLOY_GITHUB_TOKEN=/TALLER_GITHUB_TOKEN=/'
  # Qwen está en la misma máquina: por la puerta del anfitrión, sin dar la vuelta por la red.
  echo "JACOBO_URL=http://host.docker.internal:8092/v1"
  echo "TALLER_REPO_URL=$(git -C "$REPO" remote get-url origin)"
  echo "TALLER_REPOS=${TALLER_REPOS:-$(git -C "$REPO" remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"
  echo "TALLER_BACKEND_URL=$BACKEND_URL"
} > "$ENV_TMP"

# El de caja se para antes de copiar nada: dos talleres a la vez se pisarían el estado.
docker rm -f taller >/dev/null 2>&1 || true
ssh "$HOST" 'docker rm -f taller >/dev/null 2>&1 || true; mkdir -p ~/taller-datos'
if [ -f "$DATOS/estado.json" ] && ! ssh "$HOST" test -f taller-datos/estado.json; then
  echo "== llevando $DATOS a $HOST"
  # Los ficheros son de root (los escribe el contenedor): se leen y escriben con docker.
  docker run --rm -v "$DATOS:/d:ro" alpine tar -C /d -cf - . \
    | ssh "$HOST" 'docker run --rm -i -v "$HOME/taller-datos:/d" alpine tar -C /d -xf -'
fi

scp -q "$ENV_TMP" "$HOST:taller.env"
ssh "$HOST" chmod 600 taller.env
tar -C "$REPO" -cf - taller/Dockerfile backend/requirements.txt \
  | ssh "$HOST" docker build -q -t taller -f taller/Dockerfile - >/dev/null
# Topes: jacobo también transcodifica, mira las cámaras y sirve a Qwen.
ssh "$HOST" 'docker run -d --name taller --restart unless-stopped \
  --add-host host.docker.internal:host-gateway --cpus 2 --memory 1500m \
  --env-file "$HOME/taller.env" -v "$HOME/taller-datos:/datos" \
  --log-opt max-size=20m --log-opt max-file=2 taller >/dev/null; sleep 8; docker logs --tail 5 taller'
