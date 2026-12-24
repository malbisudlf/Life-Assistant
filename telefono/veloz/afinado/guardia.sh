#!/bin/bash
# mata SOLO los contenedores oido-nav* si la RAM disponible baja de 4 GB
while [ ! -e /mnt/media/oido-es/onnx/FIN_GUARDIA ]; do
  a=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
  echo "$(date +%T) $a" >> /mnt/media/oido-es/onnx/ram.log
  if [ $a -lt 4096 ]; then echo "$(date) ABORTO $a MB" >> /mnt/media/oido-es/onnx/guardia.log; docker ps -q --filter name=oido-nav | xargs -r docker kill; fi
  sleep 3
done
