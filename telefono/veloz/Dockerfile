# Veloz (parche 55): Parakeet + Smart Turn por CPU. Ver servidor.py.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp HF_HUB_OFFLINE=1
RUN pip install --no-cache-dir "onnx-asr[cpu]==0.12.0" "onnxruntime==1.32.0" "numpy<3" "aiohttp<4" "transformers<6"
COPY servidor.py /app/
WORKDIR /app
EXPOSE 8775
CMD ["python3", "servidor.py"]
