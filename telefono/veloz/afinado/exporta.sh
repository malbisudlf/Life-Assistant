#!/bin/bash
cd /mnt/media/oido-es/onnx
D="docker run --rm --cpus 3 --memory 11g --memory-swap 11g --cpu-shares 128 --user 1000:1000 -e HOME=/w -e USER=mikel -e LOGNAME=mikel -e NUMBA_CACHE_DIR=/w/cache/numba -e MPLCONFIGDIR=/w/cache/mpl -e CUDA_VISIBLE_DEVICES= -e PYTHONPATH=/w/onnx/lib -v /mnt/media/oido-es:/w piper-base:local nice -n 15 /w/venv/bin/python -W ignore"
[ -d lib/onnxruntime ] || docker run --rm --name oido-nav-pip --cpus 2 --memory 3g --user 1000:1000 -e HOME=/tmp -v /mnt/media/oido-es/onnx:/o piper-base:local pip install --no-cache-dir --no-deps --target /o/lib onnxruntime==1.32.0 onnx_ir
for k in original:"" nuevo:/w/salida/noche/mejor.pt; do n=${k%%:*}; p=${k#*:}
  [ -f fp32-$n/encoder-model.onnx.data ] || ${D/--rm/--rm --name oido-nav-$n} /w/onnx/exportar.py /w/onnx/fp32-$n $p || { echo FALLO exportar $n; exit 1; }
  [ -d w4-$n ] || ${D/--rm/--rm --name oido-nav-$n} /w/onnx/cuantizar.py /w/onnx/fp32-$n /w/onnx/w4-$n || { echo FALLO cuantizar $n; exit 1; }
done
echo TODO_HECHO
