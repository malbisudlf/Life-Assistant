#!/bin/bash
cd /mnt/media/oido-es/onnx
V="--rm --memory 3g --user 1000:1000 -e HOME=/tmp -v /mnt/media/oido-es:/w -v $HOME/oido/datos:/banco:ro -v $HOME/oido/pk/smartturn/smart-turn-v3.2-cpu.onnx:/modelos/smart-turn-v3.2-cpu.onnx:ro"
P=$HOME/oido/pk/modelo-w4-b32-asim-a0
while ! grep -q BANCO_HECHO banco.log || [ ! -e graba/juez.fin ]; do [ -z "$(pgrep -f banco.sh)" ] && ! grep -q BANCO_HECHO banco.log && exit 1; sleep 5; done
for v in 1 2 3; do for k in prod nuevo; do m=/mnt/media/oido-es/onnx/w4-$k; [ $k = prod ] && m=$P
  docker run --name oido-nav-lat --cpus 3 $V -v $m:/modelos/parakeet:ro veloz:local python3 /w/onnx/pasa2.py $k lat; done; done
for k in prod nuevo; do m=/mnt/media/oido-es/onnx/w4-$k; [ $k = prod ] && m=$P
  docker run --name oido-nav-seg --cpus 2.5 $V -v $m:/modelos/parakeet:ro veloz:local nice -n 15 python3 /w/onnx/pasa2.py $k seg; done
echo FIN_HECHO
