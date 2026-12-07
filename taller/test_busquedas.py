"""«Se busca como»: los resúmenes del catálogo dicen cómo los buscaría Mikel (2026-12-06).
El índice de jacobo es por palabras, y su CV no dice «currículum»."""
import taller


def test_va_antes_de_los_temas():
    r = taller.con_busquedas("CV de Mikel, estudiante en Deusto. Temas: cv, deusto.",
                             "Se busca como: currículum, hoja de vida, resume")
    assert r == ("CV de Mikel, estudiante en Deusto. Se busca como: currículum, hoja de vida, resume. "
                 "Temas: cv, deusto.")


def test_sin_temas_y_sin_marca():
    assert taller.con_busquedas("Póliza del coche.", "seguro, vehículo") == \
        "Póliza del coche. Se busca como: seguro, vehículo."


def test_lo_que_qwen_ponga_delante_se_quita():
    r = taller.con_busquedas("Algo.", "Claro: Se busca como: factura, recibo.")
    assert r == "Algo. Se busca como: factura, recibo."


def test_cabe_en_vida_recortando_el_cuerpo_nunca_la_linea():
    r = taller.con_busquedas("x" * 3000 + " Temas: a, b.", "uno, dos", tope=2400)
    assert len(r) <= 2400 and r.endswith(" Se busca como: uno, dos. Temas: a, b.")


def test_completar_es_otra_clave():
    assert taller._clave_hecho({"id": "od:1"}) == "od:1"
    assert taller._clave_hecho({"id": "od:1", "resumen_actual": "r"}) == "od:1#busquedas"


def test_completar_no_relee_el_documento(tmp_path, monkeypatch):
    e = taller.Estado(tmp_path / "estado.json")
    e.d.setdefault("documentos", {})
    pedidos, mandados = [], []
    monkeypatch.setattr(taller, "_backend", lambda ruta, cuerpo=None: (pedidos.append(ruta), mandados.append(cuerpo))[0] or {})
    monkeypatch.setattr(taller.qwen, "pedir", lambda m, **k: ("Se busca como: currículum, hoja de vida",
                                                             {"leidos": 1, "escritos": 1, "segundos": 1}))
    d = taller.Documentos(e)
    d.lista = [{"id": "od:1", "nombre": "Mikel_Albisu_CV.pdf", "modificado": "v1", "donde": "OneDrive/CV",
                "resumen_actual": "CV de Mikel. Temas: cv."}]
    d.una()
    assert pedidos == ["/taller/resumen"]                      # nada de /taller/documento
    assert mandados[0]["resumen"] == "CV de Mikel. Se busca como: currículum, hoja de vida. Temas: cv."
    assert e.d["documentos"]["od:1#busquedas"] == "v1"
