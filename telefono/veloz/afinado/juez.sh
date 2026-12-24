#!/bin/bash
cd /mnt/media/oido-es/onnx/graba/seg; W=$HOME/oido/whisper.cpp/build; [ -x $W/bin/whisper-cli ] || W=$(dirname $(dirname $(ls $HOME/oido/whisper.cpp/build*/bin/whisper-cli | head -1)))
for f in *.wav; do [ -s $f.txt ] && continue; nice -n 15 $W/bin/whisper-cli -ng -t 2 -l es -nt -np -m $HOME/oido/modelos/ggml-large-v3-turbo-q5_0.bin -f $f 2>/dev/null | tr '\n' ' ' > $f.txt; done; echo JUEZ_HECHO > ../juez.fin
