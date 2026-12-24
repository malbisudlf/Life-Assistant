"""La receta del modelo en uso (cuant_nbits.py 4 32 asim 0), con las carpetas por argumento.

python cuantizar.py <carpeta fp32> <carpeta destino>
"""
import pathlib
import shutil
import sys

import onnx
from onnxruntime.quantization.matmul_nbits_quantizer import DefaultWeightOnlyQuantConfig, MatMulNBitsQuantizer

origen, destino = map(pathlib.Path, sys.argv[1:3])
destino.mkdir(parents=True, exist_ok=False)
for f in ("config.json", "vocab.txt", "decoder_joint-model.onnx"):
    shutil.copyfile(origen / f, destino / f)
q = MatMulNBitsQuantizer(onnx.load(str(origen / "encoder-model.onnx")), algo_config=DefaultWeightOnlyQuantConfig(
    block_size=32, is_symmetric=False, bits=4, accuracy_level=0))
q.process()
onnx.save_model(q.model.model, str(destino / "encoder-model.onnx"), save_as_external_data=True,
                all_tensors_to_one_file=True, location="encoder-model.onnx.data")
print("CUANTIZADO", sorted((p.name, p.stat().st_size >> 20) for p in destino.iterdir()), flush=True)
