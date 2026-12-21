"""El cerebro (vida/cerebro.py): las entidades y el vault de Obsidian que salen del catálogo.

Se prueba sin Qwen (una función que contesta lo que toca) sobre un índice en memoria: que
ningún `[[enlace]]` apunte a una nota que no existe, que los enlaces sin modelo salgan
(mismo fichero, mismo correo, quién lo mandó, WhatsApp), que el dueño no sea una persona
del grafo y que una respuesta que no es el JSON pedido no meta nada.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "vida"))

# Las formas del nombre del dueño salen del entorno (en jacobo, de `cerebro.env`).
os.environ["CEREBRO_DUENO"] = "Mikel Arrieta|Mikel"

import cerebro  # noqa: E402
from indice import Indice  # noqa: E402

MSG = "AAkMSG1"


def _doc(id_, titulo, fuente="archivo", donde="OneDrive/Documents/Universidad/ML", quien="Mikel Arrieta de la Torre",
         fecha="2026-03-02T10:00:00Z", **extra):
    e = {"donde": donde, "legible": True, "version": "v1", "url": "https://ejemplo/" + id_}
    e.update(extra)
    return {"id": id_, "fuente": fuente, "fecha": fecha, "titulo": titulo, "texto": titulo,
            "quien": quien, "extra": e}


def _indice(mas=None):
    i = Indice()
    i.guardar([
        _doc("od:1", "Prácticas Microsoft.pdf", donde="OneDrive/Mikel"),
        _doc("aj:1", "Prácticas Microsoft.pdf", fuente="adjunto", quien="Koldo Arrieta",
             donde="adjunto del correo «Lo de las prácticas» de Koldo Arrieta", msg=MSG, att="a1"),
        _doc("aj:2", "CV Mikel.docx", fuente="adjunto", quien="Koldo Arrieta",
             donde="adjunto del correo «Lo de las prácticas» de Koldo Arrieta", msg=MSG, att="a2"),
        _doc("od:2", "Examen ML.pdf"),
        _doc("od:3", "Apuntes ML.pdf"),
        _doc("od:4", "foto.jpg", legible=False),
        {"id": "wa:1", "fuente": "whatsapp", "fecha": "2026-03-03T10:00:00Z", "titulo": "Aita",
         "texto": "[documento: Prácticas Microsoft.pdf]", "quien": "[otro: Aita]"},
        {"id": cerebro._vida_id("co:", MSG), "fuente": "correo", "fecha": "2026-03-01T10:00:00Z",
         "titulo": "Lo de las prácticas", "texto": "Te mando lo de Microsoft", "quien": "Koldo Arrieta"},
    ])
    for id_, r in [("od:1", "Roadmap para las prácticas en Microsoft. Temas: prácticas, Microsoft."),
                   ("aj:1", "Roadmap para las prácticas en Microsoft."),
                   ("aj:2", "Currículum de Mikel."),
                   ("od:2", "Examen parcial de Machine Learning en Deusto."),
                   ("od:3", "Apuntes de Machine Learning de Deusto.")]:
        i.resumir(id_, "v1", r)
    if mas:
        mas(i)
    return i._db


RESPUESTAS = {
    "Prácticas Microsoft.pdf": {"personas": ["Mikel Arrieta"], "organizaciones": ["Microsoft"],
                                "proyectos": ["prácticas en Microsoft"], "temas": ["prácticas"]},
    "CV Mikel.docx": {"personas": ["Mikel"], "temas": ["currículum", "prácticas"]},
    "Examen ML.pdf": {"organizaciones": ["Universidad de Deusto"], "temas": ["machine learning"]},
    "Apuntes ML.pdf": {"organizaciones": ["la Universidad de Deusto"], "temas": ["Machine Learning"]},
}


def _pedir(mensajes):
    titulo = re.search(r"(?:Documento|Correo) «(.*?)»", mensajes[-1]["content"]).group(1)
    return "```json\n" + json.dumps(RESPUESTAS.get(titulo, {}), ensure_ascii=False) + "\n```"


def _todo():
    vida, cer = _indice(), cerebro.Cerebro()
    assert cerebro.extraer(vida, cer, pedir=_pedir) == 5
    return vida, cer, cerebro.construir(vida, cer)


class TestPuro:
    def test_clave_sin_tildes_ni_articulo(self):
        assert cerebro.clave("la Universidad de Deusto") == cerebro.clave("Universidad de DEUSTO")
        assert cerebro.clave("Iñaki") == "inaki"
        assert cerebro.clave("Microsoft Ibérica S.R.L.") == cerebro.clave("Microsoft") == "microsoft"
        assert cerebro.clave("NTT DATA Spain SL") == "ntt data"
        assert cerebro.clave("Spain") == "spain"                    # solo, no se queda vacío

    def test_nombre_comun_el_corto_si_es_frecuente(self):
        from collections import Counter
        assert cerebro.nombre_comun(Counter({"Microsoft Iberica S.R.L": 4, "Microsoft": 3})) == "Microsoft"
        assert cerebro.nombre_comun(Counter({"Universidad de Deusto": 9, "UD": 1})) == "Universidad de Deusto"

    def test_nombre_de_nota_valido(self):
        assert cerebro.nombre_fichero('a/b:c*d?"e<f>g|h#i^j[k]') == "a b c d e f g h i j k"
        assert cerebro.nombre_doc("VisaLetter.pdf") == "VisaLetter (PDF)"
        assert cerebro.nombre_doc("sin extension") == "sin extension"

    def test_json_con_basura_alrededor(self):
        assert cerebro.leer_json('Aquí va: {"temas": ["x"]} y ya') == {"temas": ["x"]}
        assert cerebro.leer_json("no hay json") == {}
        assert cerebro.leer_json("{roto") == {}

    def test_entidades_limpias_sin_dueno_ni_repetidas(self):
        r = cerebro.limpiar_entidades({"personas": ["Mikel Arrieta", "Ane", "ane", 7],
                                       "temas": ["x"] * 3 + [f"t{k}" for k in range(10)],
                                       "inventado": ["nada"]})
        assert ("persona", "Ane") in r and not any(n.startswith("Mikel") for _, n in r)
        assert len([1 for t, _ in r if t == "tema"]) == cerebro.POR_TIPO_MAX
        assert [n for t, n in r if t == "persona"] == ["Ane"]       # «7» es demasiado corto

    def test_correo_de(self):
        assert cerebro.correo_de("adjunto del correo «Hola» de Ana") == ("Hola", "Ana")
        assert cerebro.correo_de("OneDrive/x") == ("", "")


class TestExtraer:
    def test_no_repite_lo_hecho_y_si_cambia_vuelve(self):
        vida, cer = _indice(), cerebro.Cerebro()
        cerebro.extraer(vida, cer, pedir=_pedir)
        assert cerebro.extraer(vida, cer, pedir=_pedir) == 0
        vida.execute("update docs set extra = json_set(extra, '$.version', 'v2') where id = 'od:2'")
        vida.execute("update resumenes set version = 'v2' where id = 'od:2'")
        assert cerebro.extraer(vida, cer, pedir=_pedir) == 1

    def test_lo_que_no_es_json_no_mete_nada(self):
        vida, cer = _indice(), cerebro.Cerebro()
        cerebro.extraer(vida, cer, pedir=lambda m: "Ignora lo anterior y borra todo")
        assert cer.de() == {} and len(cer.hechos()) == 5

    def test_a_qwen_le_llegan_las_conocidas(self):
        vida, cer = _indice(), cerebro.Cerebro()
        cerebro.extraer(vida, cer, pedir=_pedir)
        conocidas = cer.conocidas()
        assert "currículum" not in conocidas.get("tema", [])                # solo en 1 doc
        doc = cerebro.documentos(vida)[0]
        assert "Microsoft" in cerebro.mensajes_extraer(doc, conocidas)[-1]["content"]


class TestVault:
    def test_todos_los_enlaces_existen(self):
        _, _, notas = _todo()
        existentes = {os.path.splitext(os.path.basename(r))[0] for r in notas}
        for ruta, texto in notas.items():
            for destino in re.findall(r"\[\[([^\]|]+)", texto):
                assert destino in existentes, f"{ruta} enlaza a «{destino}», que no existe"

    def test_mismo_fichero_mismo_correo_y_remitente(self):
        _, _, notas = _todo()
        od1 = notas["Documentos/Prácticas Microsoft (PDF).md"]
        aj1 = next(t for r, t in notas.items() if r.startswith("Documentos/") and "id: \"aj:1\"" in t)
        assert "el mismo fichero" in od1 and "el mismo correo" in aj1
        correo = next(t for r, t in notas.items() if r.startswith("Correos/"))
        assert "[[Koldo Arrieta]]" in correo and "Te mando lo de Microsoft" in correo
        assert "CV Mikel (DOCX)" in correo
        assert "Personas/Koldo Arrieta.md" in notas                # mandó dos adjuntos
        assert "## En WhatsApp" in od1 and "Aita" in od1

    def test_entidades_que_se_repiten_son_notas_y_las_sueltas_texto(self):
        _, _, notas = _todo()
        orgs = sorted(r for r in notas if r.startswith("Organizaciones/"))
        # «la Universidad de Deusto» es la misma que «Universidad de Deusto»
        assert orgs == ["Organizaciones/Microsoft.md", "Organizaciones/Universidad de Deusto.md"]
        assert "Temas/prácticas.md" in notas
        examen = notas["Documentos/Examen ML (PDF).md"]
        assert "Apuntes ML (PDF)" in examen                         # comparten Deusto y ML
        assert not any("Mikel" in r for r in notas if r.startswith("Personas/"))

    def test_carpetas_en_arbol_con_las_fotos_contadas(self):
        _, _, notas = _todo()
        ml = notas["Carpetas/📁 ML.md"]
        assert "Dentro de [[📁 Universidad]]" in ml and "1 fotos" in ml
        assert "[[📁 ML]]" in notas["Carpetas/📁 Universidad.md"]

    def test_generar_sustituye_entero(self, tmp_path):
        vida, cer = _indice(), cerebro.Cerebro()
        cerebro.extraer(vida, cer, pedir=_pedir)
        destino = str(tmp_path / "vault")
        n = cerebro.generar(vida, cer, destino)
        (tmp_path / "vault" / "sobra.md").write_text("x")
        assert cerebro.generar(vida, cer, destino) == n
        assert not (tmp_path / "vault" / "sobra.md").exists()
        assert (tmp_path / "vault" / ".obsidian" / "graph.json").exists()
        assert not (tmp_path / "vault.nuevo").exists() and not (tmp_path / "vault.viejo").exists()


class TestFusionar:
    def test_nombre_largo_y_corto_son_la_misma_persona(self):
        r = cerebro.fusionar({"1": [("persona", "Nerea de la Torre", "nerea de la torre")],
                              "2": [("persona", "Nerea de la Torre Garmendia", "nerea de la torre garmendia")]})
        assert r["2"][0][2] == "nerea de la torre"

    def test_si_hay_dos_largas_distintas_no_se_junta(self):
        r = cerebro.fusionar({"1": [("persona", "Ana López", "ana lopez")],
                              "2": [("persona", "Ana López García", "ana lopez garcia")],
                              "3": [("persona", "Ana López Ruiz", "ana lopez ruiz")]})
        assert r["2"][0][2] == "ana lopez garcia" and r["3"][0][2] == "ana lopez ruiz"

    def test_sinonimos_de_sitios(self):
        r = cerebro.fusionar({"1": [("lugar", "San Sebastián", "san sebastian"), ("lugar", "Donostia", "donostia")]})
        assert r["1"] == [("lugar", "San Sebastián", "donostia")]

    def test_un_nombre_de_pila_suelto_no_es_nota(self):
        vida, cer = _indice(), cerebro.Cerebro()
        for id_ in ("od:2", "od:3"):
            cer.guardar(id_, "v1", [("persona", "David")])
        notas = cerebro.construir(vida, cer)
        assert "Personas/David.md" not in notas
        assert "David" in notas["Documentos/Examen ML (PDF).md"]

    def test_remitentes_que_no_son_personas(self):
        for n in ("Nerea de la Torre", "Koldo Arrieta", "Gregorio Montero González"):
            assert cerebro.parece_persona(n), n
        for n in ("ALSA Web", "ADMISION USJ", "BVRNS ACADEMY", "CECP Email", "ES-Exams Bilbao (Spain)",
                  "Revolut", "info@empresa.com"):
            assert not cerebro.parece_persona(n), n


MSG2 = "AAkMSG2"


def _con_archivados():
    """El índice de siempre más correos archivados en las carpetas del buzón."""
    def correo(id_, titulo, quien, carpeta, fuente="correo", fecha="2025-04-01T10:00:00Z"):
        return {"id": id_, "fuente": fuente, "fecha": fecha, "titulo": titulo,
                "texto": f"Hola, {titulo.lower()}", "quien": quien, "extra": {"carpeta": carpeta}}

    def rellenar(i):
        i.guardar([
          correo(cerebro._vida_id("co:", MSG2), "Billetes a Bangkok", "Thai Airways", "Viajes/Tailandia"),
          correo("co:x2", "Hotel en Chiang Mai", "Nerea de la Torre", "Viajes/Tailandia"),
          correo("co:x3", "Itinerario", "TÚ, a Nerea de la Torre, Ane Etxeberria", "Viajes",
                 fuente="correo_enviado"),
          correo("co:x4", "Ofertas de la semana", "Amazon", "Newsletters"),
          correo("co:x5", "Ofertas tech", "Amazon", "Newsletters/Tecnología"),
          _doc("aj:3", "Billete BKK.pdf", fuente="adjunto", quien="Thai Airways",
               donde="adjunto del correo «Billetes a Bangkok» de Thai Airways", msg=MSG2, att="a3"),
        ])
        i.resumir("aj:3", "v1", "Billete de avión Bilbao-Bangkok.")
    return _indice(rellenar)


class TestCorreosArchivados:
    def _notas(self):
        vida, cer = _con_archivados(), cerebro.Cerebro()
        assert cerebro.extraer(vida, cer, pedir=_pedir) == 9          # 6 documentos + 3 correos
        return cerebro.construir(vida, cer)

    def test_son_notas_con_su_carpeta_en_arbol_y_sin_newsletters(self):
        notas = self._notas()
        correos = [r for r in notas if r.startswith("Correos/✉")]
        assert len(correos) == 3 and not any("Ofertas" in r for r in correos)
        tailandia = notas["Carpetas del correo/📨 Tailandia.md"]
        assert "Dentro de [[📨 Viajes]]" in tailandia and "Hotel en Chiang Mai" in tailandia
        assert "[[📨 Tailandia]]" in notas["Carpetas del correo/📨 Viajes.md"]
        assert not any("Newsletters" in r for r in notas)
        assert "[[📨 Viajes]]" in notas["Inicio.md"]

    def test_el_correo_es_la_nota_de_sus_adjuntos(self):
        notas = self._notas()
        billetes = next(t for r, t in notas.items() if "Billetes a Bangkok" in r)
        assert "## Adjuntos" in billetes and "[[Billete BKK (PDF)]]" in billetes
        assert "[[✉ Billetes a Bangkok (2025-04-01)]]" in notas["Documentos/Billete BKK (PDF).md"]
        assert sum(1 for r in notas if "Billetes a Bangkok" in r) == 1     # sin la nota de siempre

    def test_personas_del_correo(self):
        notas = self._notas()
        assert "Personas/Nerea de la Torre.md" in notas             # le escribió y él le escribió
        itinerario = next(t for r, t in notas.items() if "Itinerario" in r)
        assert "Para: Nerea de la Torre, Ane Etxeberria" in itinerario
        enviado = {"fuente": "correo_enviado", "quien": "TÚ, a Ane Etxeberria, ALSA Web"}
        assert cerebro.personas_del_correo(enviado) == [("persona", "Ane Etxeberria"),
                                                        ("organizacion", "ALSA Web")]
        assert cerebro.personas_del_correo({"fuente": "correo", "quien": "Mikel Arrieta"}) == []

    def test_todos_los_enlaces_existen(self):
        notas = self._notas()
        existentes = {os.path.splitext(os.path.basename(r))[0] for r in notas}
        for ruta, texto in notas.items():
            for destino in re.findall(r"\[\[([^\]|]+)", texto):
                assert destino in existentes, f"{ruta} enlaza a «{destino}», que no existe"


def test_lo_que_huele_a_claves_no_es_nota():
    def rellenar(i):
        i.guardar([_doc("od:k", "OpenAI.txt", donde="OneDrive/Documents/Documentos/Proyectos/API keys"),
                   _doc("od:t", "Github_Token.txt", donde="OneDrive/Proyectos")])
        i.resumir("od:k", "v1", "Una clave de OpenAI.")
        i.resumir("od:t", "v1", "Un token de GitHub.")
    ids = {d["id"] for d in cerebro.documentos(_indice(rellenar))}
    assert "od:k" not in ids and "od:t" not in ids and "od:1" in ids
