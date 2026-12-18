#!/bin/bash
# La fricción de cada noche (`evals/friccion_noche.py`) y su aviso de la mañana.
#
# Corre en caja, desde su crontab, en dos tiempos:
#   friccion_noche.sh noche    a las 23:10: antes del examen de Jacobo (23:40) y con jacobo
#                              encendido (se apaga a las 00:30), porque reproduce los casos
#                              nuevos con su Qwen y le pregunta por los dudosos
#   friccion_noche.sh manana   a las 07:50: manda por Telegram la frase que dejó la noche
#                              («Ayer tropecé 4 veces: …»). Solo cuentas y nombres de
#                              herramientas: lo que se dijo se queda en $DIR
#
# Mismo esquema que `noche_jacobo.sh`: su propio clon del repositorio, la imagen del
# backend (que ya trae las dependencias) y del backend.env solo lo que hace falta. Las
# llamadas las mira `repasar.js --json` aquí fuera, porque sus transcripciones son de
# este usuario y no se montan en ningún contenedor. Ver «Fricción» en docs/EVALS.md.
set -u
MODO=${1:-noche}
DIR=${FRICCION_DIR:-$HOME/friccion}
ENV_BACKEND=${BACKEND_ENV:-$HOME/stack/backend.env}
IMAGEN=${IMAGEN:-stack-backend}
EXAMENES=${EVALS_DIR:-$HOME/evals-jacobo}
REPO=${FRICCION_REPO:-$(git -C "$HOME/stack/Life-Assistant" remote get-url origin 2>/dev/null)}
umask 077
mkdir -p "$DIR"

mandar_telegram() {
  python3 - "$DIR" "$1" <<'PY'
import sys, urllib.parse, urllib.request
d, texto = sys.argv[1:3]
env = dict(l.strip().split("=", 1) for l in open(f"{d}/telegram.env") if "=" in l)
if env.get("TELEGRAM_BOT_TOKEN") and env.get("TELEGRAM_CHAT_ID"):
    datos = urllib.parse.urlencode({"chat_id": env["TELEGRAM_CHAT_ID"], "text": texto}).encode()
    urllib.request.urlopen(f"https://api.telegram.org/bot{env['TELEGRAM_BOT_TOKEN']}/sendMessage",
                           datos, timeout=15)
PY
}

if [ "$MODO" = "manana" ]; then
  [ -s "$DIR/por-avisar.txt" ] || exit 0
  grep -E '^TELEGRAM_(BOT_TOKEN|CHAT_ID)=' "$ENV_BACKEND" > "$DIR/telegram.env"
  mandar_telegram "🧭 $(cat "$DIR/por-avisar.txt") Informe en caja." && mv "$DIR/por-avisar.txt" "$DIR/avisado.txt"
  exit 0
fi

if [ -d "$DIR/repo/.git" ]; then
  git -C "$DIR/repo" pull -q --ff-only || exit 1
else
  git clone -q --depth 1 "$REPO" "$DIR/repo" || exit 1
fi

grep -E '^(JACOBO_(URL|CLAVE|MODELO|RANURA_FONDO|TIMEOUT_FONDO)|SUPABASE_(URL|KEY))=' "$ENV_BACKEND" > "$DIR/friccion.env"

# Los roces del teléfono, con el criterio de friccion.js. Si no hay node o no hay
# llamadas, un array vacío: la noche sigue con el chat y Telegram.
node "$DIR/repo/telefono/simulador/repasar.js" --json --horas 24 > "$DIR/llamadas.json" 2>> "$DIR/cron.log" \
  || echo '[]' > "$DIR/llamadas.json"

examen=$(ls -1 "$EXAMENES"/2*.json 2>/dev/null | grep -v resultado | tail -1)
args=(--salida /salida --llamadas /salida/llamadas.json --reproducir --pensar)
montajes=(-v "$DIR/repo:/repo:ro" -v "$DIR:/salida")
if [ -n "$examen" ]; then
  args+=(--examen /examen.json)
  montajes+=(-v "$examen:/examen.json:ro")
fi

docker run --rm --user "$(id -u):$(id -g)" --env-file "$DIR/friccion.env" -e PYTHONDONTWRITEBYTECODE=1 \
  -e TZ=Europe/Madrid "${montajes[@]}" -w /repo "$IMAGEN" \
  python evals/friccion_noche.py "${args[@]}"
