#!/bin/bash
# Lleva a jacobo lo que la llamada ha guardado de la voz de Mikel (parche 59, lib/corpus.js) y
# lo borra de caja. EN caja, cada noche antes de que jacobo se apague (oido-corpus.timer).
#
#   - Solo se borra de aquí lo que ha llegado entero (`tar` sale bien a los dos lados y allí
#     cuadran los tamaños): con jacobo apagado no se pierde nada, se lleva mañana.
#   - Un .wav a medias se llama .tmp: no viaja nada incompleto.
#   - Lo que pase de CORPUS_DIAS (60) sin poder llevarse se borra: es su voz, no un archivo.
#   - `tar` por ssh y no rsync, porque jacobo no tiene rsync.
set -euo pipefail
ORIGEN="${CORPUS_ORIGEN:-$HOME/telefono-oido}"
MAQUINA="${CORPUS_MAQUINA:-jacobo}"
DESTINO="${CORPUS_DESTINO:-/mnt/media/oido-mikel}"
DIAS="${CORPUS_DIAS:-60}"
[[ "$DESTINO" =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "CORPUS_DESTINO raro: $DESTINO" >&2; exit 1; }
[ -d "$ORIGEN" ] || { echo "no existe $ORIGEN: nada que llevar"; exit 0; }
cd "$ORIGEN"
find . -maxdepth 1 -type f \( -name '*.wav' -o -name '*.json' -o -name '*.tmp' \) -mtime +"$DIAS" -delete
lista=$(mktemp); trap 'rm -f "$lista"' EXIT
find . -maxdepth 1 -type f -name '*.wav' -printf '%f\n' | sort | while read -r f; do
  echo "$f"; [ -f "${f%.wav}.json" ] && echo "${f%.wav}.json" || true
done > "$lista"
n=$(grep -c '\.wav$' "$lista" || true)
[ "$n" -gt 0 ] || { echo "nada nuevo"; exit 0; }
bytes=$(xargs -d '\n' stat -c %s < "$lista" | awk '{s+=$1} END {print s}')
ssh_=(ssh -o BatchMode=yes -o ConnectTimeout=10 "$MAQUINA")
tar -cf - -T "$lista" | "${ssh_[@]}" "mkdir -p -m 700 '$DESTINO' && tar -xf - --no-same-owner -C '$DESTINO'"
alli=$("${ssh_[@]}" "cd '$DESTINO' && xargs -d '\n' stat -c %s | awk '{s+=\$1} END {print s}'" < "$lista")
[ "$alli" = "$bytes" ] || { echo "allí hay $alli bytes y aquí $bytes: no borro nada" >&2; exit 1; }
xargs -d '\n' rm -f -- < "$lista"
echo "$n frases llevadas a $MAQUINA"
