#!/bin/bash
cd /mnt/media/oido-es/onnx
V="--rm --cpus 2.5 --memory 3g --cpu-shares 128 --user 1000:1000 -e HOME=/tmp -v /mnt/media/oido-es:/w -v $HOME/oido/pk/smartturn/smart-turn-v3.2-cpu.onnx:/modelos/smart-turn-v3.2-cpu.onnx:ro"
P=$HOME/oido/pk/modelo-w4-b32-asim-a0
while docker ps --format '{{.Names}}' | grep -q oido-nav-p2; do sleep 2; done
docker run --name oido-nav-marcas $V -v $P:/prod:ro veloz:local nice -n 15 python3 /w/onnx/marcas.py || exit 1
docker run --name oido-nav-monta --rm --cpus 2 --memory 4g --user 1000:1000 -e HOME=/tmp -v /mnt/media/oido-es:/w -v $HOME/oido/datos:/banco:ro -v /mnt/media/oido-mikel:/mikel:ro piper-base:local nice -n 15 /w/venv/bin/python -W ignore /w/onnx/monta.py || exit 1
while [ ! -d w4-nuevo ] || docker ps --format '{{.Names}}' | grep -q oido-nav-nuevo; do grep -q FALLO exporta.log && exit 1; sleep 3; done
for k in prod nuevo original; do
  m=/mnt/media/oido-es/onnx/w4-$k; [ $k = prod ] && m=$P
  docker run --name oido-nav-pasa $V -v $m:/modelos/parakeet:ro veloz:local nice -n 15 python3 /w/onnx/pasa.py $k || exit 1
done
echo BANCO_HECHO
