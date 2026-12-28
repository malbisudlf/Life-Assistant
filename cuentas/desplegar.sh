#!/usr/bin/env bash
# Levanta o actualiza las cuentas de Jarvis en `caja`, con el código que ya haya en el disco.
#
#   cuentas/desplegar.sh            todas
#   cuentas/desplegar.sh jon        solo esa
#
# No hace `git pull`: el código lo trae el `desplegar.sh` de la cuenta principal, y así las
# dos corren lo mismo. Una cuenta que no pase la comprobación no se toca: se queda como
# estaba, y las demás siguen.
set -uo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export REPO="$(dirname "$AQUI")"
export WHATSAPP_CODIGO="${WHATSAPP_CODIGO:-$HOME/stack/whatsapp}"
RAIZ="${CUENTAS_DIR:-$HOME/cuentas}"

if [ $# -gt 0 ]; then cuentas=("$@"); else
  cuentas=(); for d in "$RAIZ"/*/cuenta.env; do [ -f "$d" ] && cuentas+=("$(basename "$(dirname "$d")")"); done
fi
[ ${#cuentas[@]} -eq 0 ] && { echo "No hay cuentas en $RAIZ"; exit 0; }

fallos=0
for c in "${cuentas[@]}"; do
  if ! python3 "$AQUI/cuentas.py" comprobar "$c"; then
    echo "== $c: NO se despliega"; fallos=$((fallos + 1)); continue
  fi
  # El puente solo si ya está vinculado: su sesión vive en ~/cuentas/<cuenta>/whatsapp.
  perfil=(); [ -n "$(ls -A "$RAIZ/$c/whatsapp" 2>/dev/null)" ] && perfil=(--profile whatsapp)
  if ! docker compose --env-file "$RAIZ/$c/cuenta.env" -f "$AQUI/compose.yaml" "${perfil[@]}" up -d --build; then
    echo "== $c: no ha arrancado"; fallos=$((fallos + 1)); continue
  fi
  estado=desconocido
  for _ in $(seq 1 30); do
    estado=$(docker inspect -f '{{.State.Health.Status}}' "backend-$c" 2>/dev/null || echo desconocido)
    [ "$estado" = "healthy" ] && break
    sleep 2
  done
  echo "== $c: $estado"
  [ "$estado" = "healthy" ] || fallos=$((fallos + 1))
  systemctl --user try-restart "jarvis-claude@$c" 2>/dev/null || true
done
exit $((fallos > 0))
