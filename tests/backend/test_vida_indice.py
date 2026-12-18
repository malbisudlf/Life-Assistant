"""El índice del buscador de la vida (vida/indice.py), el que corre en jacobo.

Se prueba la lógica pura: que encuentre lo que se dijo con otras formas de la misma palabra
(plurales, tildes), que una palabra de más no deje sin resultados, que mandar dos veces lo
mismo no lo duplique, y que lo mal formado no entre.
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))

from indice import DocumentoMalo, Indice, consulta_fts, palabras, raiz  # noqa: E402


def _doc(id_, texto, fuente="whatsapp", fecha="2025-11-02T18:20:00Z", **extra):
    return {"id": id_, "fuente": fuente, "fecha": fecha, "texto": texto, **extra}


class TestPalabras:
    def test_quita_las_vacias_y_los_plurales(self):
        assert palabras("¿Qué le regalé a mi madre el año pasado?") == ["regal", "madre"]
        # «regalé», «regalos» y «regalo» acaban igual: se encuentran entre sí
        assert raiz("regalos") == raiz("regalo") == raiz("regale") == "regal"
        assert raiz("canciones") == "cancion"
        assert raiz("clases") == "clas"

    def test_un_tiempo_verbal_encuentra_al_sustantivo(self):
        i = Indice()
        i.guardar([_doc("1", "Le regalo a mi madre unos pendientes")])
        assert i.buscar("qué le regalé a mi madre")["resultados"][0]["id"] == "1"

    def test_la_consulta_no_deja_colar_operadores(self):
        assert consulta_fts(["dune", "or", "near"]) == '"dune"* "or" "near"*'
        assert consulta_fts(["perfume", "madre"], todas=False) == '"perfume"* OR "madre"*'
        assert palabras('NEAR("x" OR y) -*') == ["near", "or"]


class TestBuscar:
    def test_encuentra_con_tildes_y_plurales(self):
        i = Indice()
        i.guardar([_doc("1", "Al final le compré a mi madre el perfume de Loewe por su cumpleaños"),
                   _doc("2", "Mañana pádel a las 19:00", fecha="2025-11-03")])
        r = i.buscar("cumpleanos perfumes")
        assert r["modo"] == "todas"
        assert [x["id"] for x in r["resultados"]] == ["1"]
        assert "«perfume»" in r["resultados"][0]["fragmento"]

    def test_si_no_salen_todas_busca_alguna(self):
        i = Indice()
        i.guardar([_doc("1", "Cena en el Asador Etxebarri con Ane")])
        r = i.buscar("cena restaurante Bilbao Ane")
        assert r["modo"] == "alguna" and r["resultados"][0]["id"] == "1"

    def test_filtra_por_fuente_y_fecha(self):
        i = Indice()
        i.guardar([_doc("w", "dentista revisión"),
                   _doc("c", "Cita dentista", fuente="agenda", fecha="2026-03-10T09:00:00Z"),
                   _doc("v", "dentista otra vez", fuente="agenda", fecha="2024-01-01")])
        assert [x["id"] for x in i.buscar("dentista", fuentes=["agenda"], desde="2025-01-01")["resultados"]] == ["c"]
        assert {x["id"] for x in i.buscar("dentista", hasta="2025-11-02")["resultados"]} == {"w", "v"}

    def test_el_titulo_pesa_mas(self):
        i = Indice()
        i.guardar([_doc("a", "hablamos de la reunión y de otras cosas largas y más cosas", fuente="correo"),
                   _doc("b", "nada", titulo="Reunión de tutoría", fuente="correo")])
        assert i.buscar("reunion")["resultados"][0]["id"] == "b"

    def test_sin_palabras_no_busca(self):
        assert Indice().buscar("¿qué?")["resultados"] == []


class TestGuardar:
    def test_dos_veces_lo_mismo_no_duplica_y_reescribe(self):
        i = Indice()
        i.guardar([_doc("1", "primera versión")])
        i.guardar([_doc("1", "segunda versión")])
        assert i.estado() == {"whatsapp": {"n": 1, "ultimo": "2025-11-02T18:20:00Z",
                                         "primero": "2025-11-02T18:20:00Z"}}
        assert i.buscar("segunda")["resultados"] and not i.buscar("primera")["resultados"]

    def test_lo_mal_formado_no_entra(self):
        r = Indice().guardar([_doc("", "x"), _doc("1", "x", fuente="Mal; drop"),
                              _doc("2", "x", fecha="ayer"), _doc("3", "   "), "basura",
                              _doc("4", "bien")])
        assert r == {"guardados": 1, "rechazados": 5}

    def test_olvidar_una_fuente(self):
        i = Indice()
        i.guardar([_doc("1", "hola"), _doc("2", "hola", fuente="correo")])
        assert i.olvidar("whatsapp") == 1
        assert set(i.estado()) == {"correo"}
        assert i.olvidar("") == 0


def _archivo(id_, nombre, version="v1", legible=True, fecha="2026-05-16T09:37:00Z", **extra):
    return {"id": id_, "fuente": "archivo", "fecha": fecha, "titulo": nombre,
            "texto": f"PDF «{nombre}» en OneDrive, carpeta Mikel.",
            "extra": {"donde": "OneDrive/Mikel", "version": version, "legible": legible, **extra}}


class TestCatalogo:
    """Archivos y adjuntos: el «qué es y dónde está», con el resumen que pone Qwen."""

    def test_el_resumen_hace_que_se_encuentre_por_lo_que_dice(self):
        i = Indice()
        i.guardar([_archivo("od:1", "Mikel - trabajos becario y roadmap cv y github v2.pdf")])
        assert not i.buscar("microsoft practicas")["resultados"]
        assert i.resumir("od:1", "v1", "Prácticas en Microsoft para estudiantes de IA") == \
            {"guardado": True, "aplicado": True}
        r = i.buscar("microsoft practicas")["resultados"]
        assert r[0]["id"] == "od:1" and r[0]["extra"]["donde"] == "OneDrive/Mikel"

    def test_volver_a_mandarlo_no_pierde_el_resumen(self):
        i = Indice()
        i.guardar([_archivo("od:1", "informe.pdf")])
        i.resumir("od:1", "v1", "póliza del coche")
        i.guardar([_archivo("od:1", "informe.pdf")])      # la pasada de cada día
        assert i.buscar("poliza")["resultados"]
        assert i.pendientes(["archivo"])["total"] == 0

    def test_otra_version_vuelve_a_estar_pendiente_y_sin_el_resumen_viejo(self):
        i = Indice()
        i.guardar([_archivo("od:1", "informe.pdf")])
        i.resumir("od:1", "v1", "póliza del coche")
        i.guardar([_archivo("od:1", "informe.pdf", version="v2")])
        assert not i.buscar("poliza")["resultados"]
        assert [d["id"] for d in i.pendientes(["archivo"])["documentos"]] == ["od:1"]

    def test_un_resumen_que_llega_antes_que_el_documento_se_pega_al_llegar(self):
        i = Indice()
        assert i.resumir("od:1", "v1", "póliza del coche")["aplicado"] is False
        i.guardar([_archivo("od:1", "informe.pdf")])
        assert i.buscar("poliza")["resultados"]

    def test_un_resumen_vacio_lo_quita_de_pendientes(self):
        i = Indice()
        i.guardar([_archivo("od:1", "escaneo.pdf")])
        i.resumir("od:1", "v1", "")
        assert i.pendientes(["archivo"])["total"] == 0

    def test_pendientes_solo_lo_legible_y_lo_nuevo_antes(self):
        i = Indice()
        i.guardar([_archivo("od:a", "viejo.pdf", fecha="2024-01-01"),
                   _archivo("od:b", "nuevo.pdf", fecha="2026-11-01"),
                   _archivo("od:c", "foto.jpg", legible=False),
                   _doc("w", "hola")])
        r = i.pendientes(["archivo", "adjunto"])
        assert r["total"] == 2 and [d["id"] for d in r["documentos"]] == ["od:b", "od:a"]
        assert r["documentos"][0]["extra"]["version"] == "v1"
        assert i.pendientes([])["documentos"] == []

    def test_resumir_sin_version_no_vale(self):
        with pytest.raises(DocumentoMalo):
            Indice().resumir("od:1", "", "x")

    def test_podar_borra_lo_que_no_se_vio_en_la_pasada(self):
        i = Indice()
        i.guardar([_archivo("od:1", "sigue.pdf", pasada="P2"), _archivo("od:2", "borrado.pdf", pasada="P1"),
                   _archivo("od:3", "sin_marca.pdf"), _doc("w", "hola")])
        assert i.podar("archivo", "P2") == 2
        assert set(i.estado()) == {"archivo", "whatsapp"} and i.estado()["archivo"]["n"] == 1
        assert i.podar("archivo", "") == 0

    def test_obtener_devuelve_donde_esta(self):
        i = Indice()
        i.guardar([_archivo("aj:1", "factura.pdf", msg="M", att="A")])
        (d,) = i.obtener(["aj:1", "no-existe"])["documentos"]
        assert d["extra"]["msg"] == "M" and d["extra"]["att"] == "A"
        assert i.obtener([])["documentos"] == []

    def test_un_extra_demasiado_largo_no_entra_recortado(self):
        r = Indice().guardar([_archivo("od:1", "x.pdf", url="https://" + "x" * 3000)])
        assert r == {"guardados": 0, "rechazados": 1}

    def test_estado_dice_el_mas_antiguo(self):
        i = Indice()
        i.guardar([_doc("1", "a", fecha="2020-01-01"), _doc("2", "b", fecha="2026-01-01")])
        assert i.estado()["whatsapp"]["primero"] == "2020-01-01"


def test_un_sinonimo_que_no_sale_no_esconde_lo_demas():
    """«cv curriculum»: el PDF del CV no dice «currículum», y tiene que salir igual."""
    i = Indice()
    i.guardar([_archivo("od:1", "Mikel_Albisu_CV.pdf"), _archivo("od:2", "CV_latex.pdf"),
               _doc("a", "Actualizar el currículum y el CV", fuente="agenda")])
    r = i.buscar("cv curriculum")
    assert r["modo"] == "todas+alguna"
    assert r["resultados"][0]["id"] == "a"                     # el que tiene las dos, primero
    assert {x["id"] for x in r["resultados"]} == {"a", "od:1", "od:2"}


def test_pendientes_sin_marca_da_los_resumenes_por_completar():
    i = Indice()
    i.guardar([_archivo("od:1", "cv.pdf"), _archivo("od:2", "poliza.pdf"), _archivo("od:3", "nuevo.pdf")])
    i.resumir("od:1", "v1", "CV de Mikel. Temas: cv.")
    i.resumir("od:2", "v1", "Póliza. Se busca como: seguro. Temas: coche.")
    assert [d["id"] for d in i.pendientes(["archivo"])["documentos"]] == ["od:3"]
    r = i.pendientes(["archivo"], sin="Se busca como:")
    assert r["total"] == 1 and r["documentos"][0]["id"] == "od:1"
    assert r["documentos"][0]["fragmento"] == "CV de Mikel. Temas: cv."


class TestContexto:
    def _chat(self, ix, chat, n=12):
        ix.guardar([_doc(f"{chat}-{k}", f"mensaje {k}", fecha=f"2026-12-15T20:{k:02d}:00Z",
                         extra={"chat": chat}) for k in range(n)])

    def test_los_de_antes_y_despues_del_mismo_chat_en_orden(self):
        ix = Indice()
        self._chat(ix, "a")
        self._chat(ix, "b")
        r = ix.contexto(["a-5"], alrededor=2)["contextos"]["a-5"]
        assert [d["id"] for d in r] == ["a-3", "a-4", "a-5", "a-6", "a-7"]

    def test_en_los_bordes_no_se_inventa_nada(self):
        ix = Indice()
        self._chat(ix, "a", n=3)
        assert [d["id"] for d in ix.contexto(["a-0"], 4)["contextos"]["a-0"]] == ["a-0", "a-1", "a-2"]

    def test_un_correo_no_tiene_vecinos_y_lo_que_no_esta_tampoco(self):
        ix = Indice()
        ix.guardar([_doc("c", "un correo", fuente="correo")])
        assert ix.contexto(["c", "no-existe"])["contextos"] == {}

    def test_el_tope_manda(self):
        ix = Indice()
        self._chat(ix, "a", n=40)
        assert len(ix.contexto(["a-20"], 500)["contextos"]["a-20"]) == 21
