#!/usr/bin/env bash
# Instala (o actualiza) el asistente de cuentas en `caja`. Ver docs/CUENTAS.md.
#
#   cuentas/instalar-panel.sh
#
# Servicio de usuario en 127.0.0.1:3360, y `tailscale serve` lo saca en HTTPS solo a la
# tailnet, en el 8443 (el 443 es de otro). Para quitarlo del todo:
#   tailscale serve --https=8443 off; systemctl --user disable --now jarvis-cuentas
set -euo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$HOME/.config/systemd/user" "$HOME/cuentas"
chmod 700 "$HOME/cuentas"
install -m 644 "$AQUI/jarvis-cuentas.service" "$HOME/.config/systemd/user/jarvis-cuentas.service"
systemctl --user daemon-reload
systemctl --user enable jarvis-cuentas >/dev/null 2>&1
systemctl --user restart jarvis-cuentas
sleep 1
curl -fsS -o /dev/null http://127.0.0.1:3360/ && echo "Asistente en marcha en 127.0.0.1:3360"

if tailscale serve --bg --https=8443 http://127.0.0.1:3360 >/dev/null 2>&1; then
  echo "Ábralo en https://$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))'):8443"
else
  echo "Falta sacarlo a la tailnet (pide permisos):"
  echo "  sudo tailscale serve --bg --https=8443 http://127.0.0.1:3360"
fi
