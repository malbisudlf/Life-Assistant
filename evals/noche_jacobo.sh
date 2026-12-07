#!/bin/bash
# El examen de cada noche del Qwen de jacobo (`evals/correr.py --motor jacobo`).
#
# Corre en caja (lo lanza su crontab): clona o actualiza el repositorio en $DIR/repo, corre
# los casos con la imagen del backend (que ya trae las dependencias) y deja:
#   $DIR/AAAA-MM-DD.json   el detalle de cada caso
#   $DIR/AAAA-MM-DD.txt    la tabla legible
#   $DIR/historial.tsv     una línea por noche: fecha, commit, aciertos, total, %, mediana
# Si baja del umbral o pierde 5 puntos o más frente a la noche anterior, avisa por Telegram.
# Por qué cada noche y no a mano como las de OpenAI: aquí no cuesta dinero, y así cada
# cambio en el prompt, el núcleo o el modelo se mide con una cifra. Ver docs/EVALS.md.
set -u
DIR=${EVALS_DIR:-$HOME/evals-jacobo}
ENV_BACKEND=${BACKEND_ENV:-$HOME/stack/backend.env}
IMAGEN=${IMAGEN:-stack-backend}
REPO=${EVALS_REPO:-$(git -C "$HOME/stack/Life-Assistant" remote get-url origin 2>/dev/null)}
hoy=$(date +%F)
mkdir -p "$DIR"

if [ -d "$DIR/repo/.git" ]; then
  git -C "$DIR/repo" pull -q --ff-only || exit 1
else
  git clone -q --depth 1 "$REPO" "$DIR/repo" || exit 1
fi

# Solo lo de jacobo: el resto del backend.env (Supabase, OpenAI…) no pinta nada aquí.
umask 077
grep -E '^JACOBO_(URL|CLAVE|MODELO|RANURA_FONDO)=' "$ENV_BACKEND" > "$DIR/jacobo.env"
grep -E '^TELEGRAM_(BOT_TOKEN|CHAT_ID)=' "$ENV_BACKEND" > "$DIR/telegram.env"

docker run --rm --user "$(id -u):$(id -g)" --env-file "$DIR/jacobo.env" -e PYTHONDONTWRITEBYTECODE=1 \
  -v "$DIR/repo:/repo:ro" -v "$DIR:/salida" -w /repo "$IMAGEN" \
  python evals/correr.py --motor jacobo --salida "/salida/$hoy.json" > "$DIR/$hoy.txt" 2>&1

commit=$(git -C "$DIR/repo" rev-parse --short HEAD)
python3 - "$DIR" "$hoy" "$commit" <<'PY'
import json, os, statistics, sys, urllib.parse, urllib.request
d, hoy, commit = sys.argv[1:4]
try:
    informe = json.load(open(f"{d}/{hoy}.json", encoding="utf-8"))
except (OSError, ValueError):
    informe = None
hist = f"{d}/historial.tsv"
previas = [l.split("\t") for l in open(hist, encoding="utf-8")] if os.path.exists(hist) else []
aviso = None
if not informe:
    aviso = f"Examen de Jacobo ({hoy}): no ha llegado a correr. Mira {d}/{hoy}.txt en caja."
else:
    m = next(iter(informe["modelos"].values()))
    segs = [r["segundos"] for r in m["detalle"] if r["segundos"]]
    mediana = statistics.median(segs) if segs else 0
    pct = m["ratio"] * 100
    with open(hist, "a", encoding="utf-8") as f:
        f.write(f"{hoy}\t{commit}\t{m['aciertos']}\t{m['total']}\t{pct:.1f}\t{mediana:.1f}\n")
    antes = float(previas[-1][4]) if previas else None
    if m["total"] == 0:
        aviso = f"Examen de Jacobo ({hoy}): ningún caso medido (¿jacobo apagado?)."
    elif pct < informe["umbral"] * 100 or (antes is not None and pct <= antes - 5):
        aviso = (f"Examen de Jacobo ({hoy}, {commit}): {m['aciertos']}/{m['total']} "
                 f"({pct:.1f} %)" + (f", antes {antes:.1f} %" if antes is not None else "")
                 + f". Detalle en {d}/{hoy}.txt en caja.")
if aviso:
    env = dict(l.strip().split("=", 1) for l in open(f"{d}/telegram.env") if "=" in l)
    if env.get("TELEGRAM_BOT_TOKEN") and env.get("TELEGRAM_CHAT_ID"):
        datos = urllib.parse.urlencode({"chat_id": env["TELEGRAM_CHAT_ID"], "text": aviso}).encode()
        urllib.request.urlopen(f"https://api.telegram.org/bot{env['TELEGRAM_BOT_TOKEN']}/sendMessage",
                               datos, timeout=15)
    print(aviso)
PY
