"""La crónica (vida/cronica.py): capítulos por mes y por año, que no se reescriben sin motivo."""
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))
sys.path.insert(0, os.path.dirname(__file__))

import cerebro  # noqa: E402
import cronica  # noqa: E402
from test_cerebro import _doc, _indice, _pedir  # noqa: E402


def _mas(i):
    i.guardar([
        {"id": f"ag:{k}", "fuente": "agenda", "fecha": f"2026-03-{10 + k}T09:00:00Z",
         "titulo": f"Clase de ML {k}", "texto": "Deusto", "quien": ""} for k in range(3)
    ] + [
        {"id": "wa:2", "fuente": "whatsapp", "fecha": "2026-03-04T10:00:00Z", "titulo": "Ane",
         "texto": "¿Vamos a Bilbao el sábado?", "quien": "TÚ"},
        _doc("od:9", "IMG_001.jpg", donde="OneDrive/Imagenes/Bilbao", legible=False,
             fecha="2026-03-07T10:00:00Z"),
        {"id": "ag:x", "fuente": "agenda", "fecha": "2025-01-05T09:00:00Z", "titulo": "Dentista",
         "texto": "", "quien": ""},
    ])
    i.resumir("od:9", "v1", "Foto: Ane en la ría de Bilbao. Etiquetas: ría, Bilbao.")


class Qwen:
    def __init__(self):
        self.pedidos = []

    def __call__(self, mensajes, max_tokens=0):
        self.pedidos.append(mensajes[-1]["content"])
        if mensajes[0]["content"] == cronica.ANUAL:
            return "Título: Un año de Machine Learning\nMikel estudió Machine Learning en Deusto todo el año."
        return "**Título:** Marzo en Deusto\n\nMikel fue a clase de Machine Learning y preparó las prácticas."


def test_datos_del_mes_con_todo():
    vida = _indice(_mas)
    por_mes = cronica.datos_por_mes(vida, cerebro.documentos(vida))
    marzo = por_mes["2026-03"]
    assert len(marzo["documentos"]) == 5 and len(marzo["calendario"]) == 3
    assert "1 foto o vídeo en OneDrive/Imagenes/Bilbao" in marzo["fotos"]
    assert "una foto: Ane en la ría de Bilbao." in marzo["fotos"]
    assert "[Ane, 1 mensajes] Mikel: ¿Vamos a Bilbao el sábado?" in marzo["whatsapp"]
    assert any(w.startswith("[Aita, 1 mensajes] Aita: [documento:") for w in marzo["whatsapp"])
    assert cronica.cuantas(por_mes["2025-01"]) == 1          # muy poco: sin capítulo
    texto = cronica.texto_del_mes(marzo)
    assert "## Calendario (3)" in texto and "Temas:" not in texto


def test_capitulos_notas_y_que_no_se_reescriben():
    vida, cer, q = _indice(_mas), cerebro.Cerebro(), Qwen()
    cerebro.extraer(vida, cer, pedir=_pedir)
    cron = cronica.Cronica(cer.db)
    assert cron.actualizar(vida, cerebro.documentos(vida), q) == 2      # marzo y 2026
    assert "Mes: marzo de 2026" in q.pedidos[0]
    todos = cron.todos()
    assert todos["2026-03"]["titulo"] == "Marzo en Deusto" and todos["2026"]["titulo"] == "Un año de Machine Learning"
    assert "2025-01" not in todos
    q.pedidos.clear()
    assert cron.actualizar(vida, cerebro.documentos(vida), q) == 0 and q.pedidos == []
    notas = cerebro.construir(vida, cer)
    marzo = notas["Crónica/2026/Crónica 2026-03.md"]
    assert "# Marzo de 2026: Marzo en Deusto" in marzo and "[[Examen ML (PDF)]]" in marzo
    assert "[[Crónica 2026-03|Marzo de 2026]]: Marzo en Deusto" in notas["Crónica/Crónica 2026.md"]
    assert "[[Crónica 2026|2026]]" in notas["Inicio.md"]
    existentes = {os.path.splitext(os.path.basename(r))[0] for r in notas}
    for ruta, texto in notas.items():
        for destino in re.findall(r"\[\[([^\]|]+)", texto):
            assert destino in existentes, f"{ruta} enlaza a «{destino}», que no existe"


def test_un_mes_que_cambia_espera_su_turno(monkeypatch):
    vida, cer, q = _indice(_mas), cerebro.Cerebro(), Qwen()
    cron = cronica.Cronica(cer.db)
    cron.actualizar(vida, cerebro.documentos(vida), q)
    vida.execute("insert into docs (id, fuente, fecha, titulo, texto, quien, extra) values "
                 "('ag:9', 'agenda', '2026-03-28T09:00:00Z', 'Cena', '', '', '{}')")
    q.pedidos.clear()
    assert cron.actualizar(vida, cerebro.documentos(vida), q) == 0      # hecho hace nada
    monkeypatch.setattr(cronica, "REHACER_H", -1)
    assert cron.actualizar(vida, cerebro.documentos(vida), q) == 1      # el mes (el año, si su capítulo cambia)


def test_titulo_y_sin_llave_no_indexa():
    assert cronica._separar("Título: «Viaje a Tailandia»\nTexto.") == ("Viaje a Tailandia", "Texto.")
    assert cronica._separar("Sin título") == ("", "Sin título")
    cron = cronica.Cronica(cerebro.Cerebro().db)
    assert cronica.indexar(cron) == 0
