"""Prueba A MANO contra el Qwen real de jacobo (no entra en la suite: se salta sin
JACOBO_PRUEBA_REAL=1). Las herramientas están simuladas: nada se ejecuta de verdad."""
import os
import time

import pytest

pytestmark = pytest.mark.skipif(os.getenv("JACOBO_PRUEBA_REAL") != "1", reason="solo a mano")

CASOS = [
    ("¿Qué tengo mañana en la agenda?", "agenda"),
    ("Enciende la luz del salón", "casa_ordenar"),
    ("Pon una alarma a las 7:30 para mañana", "poner_alarma"),
    ("¿Qué se ve ahora en las cámaras de fuera?", "camaras_mirar"),
    ("¿Qué me ha escrito Asier por WhatsApp?", "whatsapp_leer"),
    ("Ponme música tranquila para estudiar", "musica_poner"),
    ("Pídeme la peli Dune parte dos", "pelis_pedir"),
    ("Hola Jacobo, ¿qué tal estás?", None),
]


@pytest.mark.parametrize("mensaje,esperada", CASOS)
def test_jacobo_real(mensaje, esperada, monkeypatch):
    import main
    import jacobo
    monkeypatch.setattr(jacobo, "JACOBO_URL", os.environ["JACOBO_URL"])
    monkeypatch.setattr(jacobo, "JACOBO_CLAVE", os.environ["JACOBO_CLAVE"])
    # El catálogo ENTERO: en los tests no hay Home Assistant, Frigate… y el backend quita
    # sus herramientas del esquema; en caja sí están.
    todas = [{"type": "function", "function": {"name": n, "description": h["descripcion"],
              "parameters": {"type": "object", "properties": h["parametros"],
                             "required": h.get("obligatorios", [])}}}
             for n, h in main._JARVIS_HERRAMIENTAS.items() if not h.get("interna")]
    monkeypatch.setattr(main, "_jarvis_esquema", lambda: todas)
    llamadas = []
    busquedas = []
    buscar_real = jacobo.buscar

    def buscar(esq, consulta, maximo=8):
        r = buscar_real(esq, consulta, maximo)
        busquedas.append((consulta, [x["nombre"] for x in r["herramientas"]]))
        return r
    monkeypatch.setattr(jacobo, "buscar", buscar)

    def despachar(nombre, argumentos, **k):
        llamadas.append((nombre, argumentos))
        # Como en la realidad: lo que no hay, no viene.
        return {"whatsapp_leer": {"ok": True, "mensajes": []},
                "camaras_mirar": {"ok": False, "error": "La cámara del jardín no responde"},
                "whatsapp_chats": {"ok": True, "chats": [{"nombre": "Asier", "id": "asier"}]},
                }.get(nombre, {"ok": True, "hecho": True})
    monkeypatch.setattr(main, "_jarvis_despachar", despachar)
    t0 = time.time()
    r = main._jarvis_resultado(main.JarvisIn(mensaje=mensaje, motor="jacobo"))
    seg = time.time() - t0
    print(f"\n### {mensaje}\n  {seg:.1f} s · usadas={r.get('herramientas')} · pendiente={r.get('pendiente')} · "
          f"despachadas={llamadas}\n  busquedas={busquedas}\n  → {r['respuesta'][:300]}")
    if esperada:
        tocadas = [n for n, _ in llamadas] + ([r["pendiente"]["herramienta"]] if r.get("pendiente") else [])
        assert esperada in tocadas
