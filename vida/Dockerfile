# El buscador de la vida en jacobo (servidor.py + indice.py + vectores.py + fichas.py) y el
# cerebro (cerebro.py, la misma imagen con otra orden). aiohttp y numpy: el índice es SQLite
# con FTS5, que ya trae el Python de la imagen, y los vectores se multiplican con numpy.
# Ver docs/VIDA.md.
FROM python:3.12-slim
RUN pip install --no-cache-dir --root-user-action=ignore aiohttp==3.12.15 "numpy>=2,<3"
COPY indice.py servidor.py vectores.py fichas.py cerebro.py examen.py cronica.py /app/
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp
EXPOSE 8773
CMD ["python3", "servidor.py"]
