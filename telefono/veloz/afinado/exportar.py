"""De un Parakeet afinado (state_dict de entrena.py) a los ONNX que carga onnx-asr. Por CPU.

python exportar.py <salida> [pesos.pt]      (sin pesos: el modelo original, como control)

NeMo exporta el codificador y el decodificador por separado. Deja en <salida> lo mismo que trae
el modelo publicado: encoder-model.onnx (fp32, con sus datos fuera), decoder_joint-model.onnx,
vocab.txt y config.json. Después, cuantizar.py.
"""
import json
import pathlib
import sys

import onnx
import torch
import nemo.collections.asr as na

torch.set_num_threads(3)
salida = pathlib.Path(sys.argv[1])
bruto = salida / "bruto"
bruto.mkdir(parents=True, exist_ok=True)

m = na.models.ASRModel.restore_from("/w/parakeet.nemo", map_location="cpu")
if len(sys.argv) > 2:
    pesos = torch.load(sys.argv[2], map_location="cpu", mmap=True)
    pesos = {k: v.float() if v.is_floating_point() else v for k, v in pesos.items()}
    print(m.load_state_dict(pesos, strict=True), flush=True)
    del pesos
m = m.float().eval()
m.preprocessor.featurizer.dither = 0.0

with open(salida / "vocab.txt", "w", encoding="utf-8") as f:
    for i, pieza in enumerate([*m.tokenizer.vocab, "<blk>"]):
        f.write(f"{pieza} {i}\n")
(salida / "config.json").write_text(json.dumps(
    {"model_type": "nemo-conformer-tdt", "features_size": 128, "subsampling_factor": 8}, indent=4))

with torch.no_grad():
    m.export(str(bruto / "model.onnx"), check_trace=False)
del m

# NeMo deja cada peso en un fichero: se juntan en uno
e = onnx.load(str(bruto / "encoder-model.onnx"))
onnx.save_model(e, str(salida / "encoder-model.onnx"), save_as_external_data=True,
                all_tensors_to_one_file=True, location="encoder-model.onnx.data")
del e
onnx.save_model(onnx.load(str(bruto / "decoder_joint-model.onnx")), str(salida / "decoder_joint-model.onnx"))
print("EXPORTADO", sorted((p.name, p.stat().st_size >> 20) for p in salida.iterdir() if p.is_file()), flush=True)
