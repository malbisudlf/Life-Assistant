# El taller de Qwen (ver README.md). La imagen solo trae las dependencias: el código lo lee
# de /datos/codigo, el clon de main que el propio taller mantiene al día.
FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt pytest
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /datos
CMD ["sh", "-c", "test -d /datos/codigo/.git || git clone -q \"$TALLER_REPO_URL\" /datos/codigo; git -C /datos/codigo pull -q --ff-only; exec python /datos/codigo/taller/taller.py"]
