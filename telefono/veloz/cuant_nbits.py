import pathlib, shutil, sys, onnx
from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer, DefaultWeightOnlyQuantConfig
bits = int(sys.argv[1]); bloque = int(sys.argv[2]); sim = sys.argv[3] == "sim"; nivel = int(sys.argv[4])
base = pathlib.Path.home()/"oido/pk"
dst = base/f"modelo-w{bits}-b{bloque}-{sys.argv[3]}-a{nivel}"; dst.mkdir(exist_ok=True)
for f in ("config.json", "vocab.txt", "decoder_joint-model.onnx"):
    shutil.copyfile(base/"modelo-q8canal"/f, dst/f)
m = onnx.load(str(base/"enc-fp32/encoder-model.onnx"))
cfg = DefaultWeightOnlyQuantConfig(block_size=bloque, is_symmetric=sim, bits=bits, accuracy_level=nivel)
q = MatMulNBitsQuantizer(m, algo_config=cfg)
q.process()
onnx.save_model(q.model.model, str(dst/"encoder-model.onnx"), save_as_external_data=True,
                all_tensors_to_one_file=True, location="encoder-model.onnx.data")
print(sorted((p.name, p.stat().st_size//2**20) for p in dst.iterdir()))
