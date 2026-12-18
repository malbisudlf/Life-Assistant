"""Los reflejos que se aprenden y «le nota el día» (2026-12-18, docs/REFLEJOS.md).

Lo que se comprueba es lo que hace que algo aprendido de sus llamadas pueda ejecutarse sin
Claude sin abrir un hueco:

- un candidato solo entra si su herramienta es de la lista y no tocaría nada delicado;
- ninguno hace nada hasta su «sí», y lo olvidado no vuelve a proponerse;
- al cumplirlo, la frontera se mira OTRA VEZ (la lista o la casa pueden haber cambiado);
- la voz se compara con la suya, no opina sin datos, y no dice «cargado» sola salvo que se
  salga mucho; el volumen no cuenta.
"""
from datetime import date, datetime, timedelta

import pytest

import animo
import main
import reflejos_aprendidos as ra

TOKEN = {"Authorization": "Bearer mcp-telefono-token"}
AHORA = datetime(2026, 12, 18, 9, 0, tzinfo=main.LOCAL_TZ)
JARDIN = {"servicio": "switch.turn_on", "entidad": "switch.jardin"}


def _candidato(**extra):
    c = {"tipo": "accion", "frases": ["enciende el jardin", "pon las luces de fuera"],
         "veces": 5, "dias": 4, "voz": "Hecho, señor.", "herramienta": "casa_ordenar",
         "entrada": dict(JARDIN), "ultima": "2026-12-17T20:00:00Z"}
    c.update(extra)
    return c


# ── Lo puro: reflejos_aprendidos ──────────────────────────────────────────────

class TestValidar:
    def test_acepta_lo_que_se_puede_repetir(self):
        c, motivo = ra.validar(_candidato())
        assert motivo == "" and c["firma"] == 'accion:casa_ordenar:{"entidad":"switch.jardin","servicio":"switch.turn_on"}'

    @pytest.mark.parametrize("cambio, motivo", [
        ({"herramienta": "whatsapp_enviar"}, "herramienta no permitida"),
        ({"herramienta": "poner_alarma"}, "herramienta no permitida"),
        ({"veces": 2}, "pocas veces"),
        ({"dias": 1}, "pocas veces"),
        ({"frases": ["Enciende el JARDÍN!"]}, "sin frases válidas"),   # sin limpiar: no viene del repaso
        ({"frases": ["x" * 71]}, "sin frases válidas"),
        ({"entrada": "no es un dict"}, "argumentos raros"),
        ({"tipo": "otro"}, "tipo desconocido"),
    ])
    def test_rechaza(self, cambio, motivo):
        c, m = ra.validar(_candidato(**cambio))
        assert c is None and m.startswith(motivo)

    def test_lectura_solo_de_las_que_lee_la_llamada(self):
        assert ra.validar({"tipo": "lectura", "que": "semana", "frases": ["que tengo esta semana"],
                           "veces": 3, "dias": 3})[0]["firma"] == "lectura:semana"
        assert ra.validar({"tipo": "lectura", "que": "internet", "frases": ["busca algo"],
                           "veces": 3, "dias": 3})[0] is None

    def test_lo_delicado_de_la_casa_no(self):
        c, m = ra.validar(_candidato(entrada={"servicio": "cover.open_cover", "entidad": "cover.garaje"}),
                          casa_delicado=lambda h, e: e["entidad"].startswith("cover."))
        assert c is None and "delicado" in m


class TestCicloDeVida:
    def test_proponer_preguntar_activar_usar_olvidar(self):
        e, preguntar, cuentas = ra.proponer(ra.vacio(), [_candidato()], "2026-12-18T05:10:00")
        rid = preguntar[0]
        assert cuentas["propuestos"] == 1 and rid.startswith("r") and len(rid) == 11
        assert ra.activos(e) == [], "propuesto no es activo"
        assert ra.usar(e, rid, "x")[0] is None, "sin su sí no se cumple"
        ra.preguntado(e, rid, "2026-12-18T05:10:00")

        # La noche siguiente no se le vuelve a preguntar, pero aprende otra manera de decirlo
        e, preguntar, cuentas = ra.proponer(e, [_candidato(frases=["enciende el jardin", "luces del jardin"])],
                                            "2026-12-19T05:10:00")
        assert preguntar == [] and cuentas["ya"] == 1
        assert e["reflejos"][rid]["frases"] == ["enciende el jardin", "pon las luces de fuera", "luces del jardin"]

        # A las dos semanas, otra vez; y después de dos, ya no
        _, preguntar, _ = ra.proponer(e, [_candidato()], "2027-01-02T05:10:00")
        assert preguntar == [rid]
        ra.preguntado(e, rid, "2027-01-02T05:10:00")
        assert ra.proponer(e, [_candidato()], "2027-02-02T05:10:00")[1] == []

        r, _ = ra.activar(e, rid, "2027-01-02T09:00:00")
        assert r["estado"] == "activo"
        assert ra.activos(e) == [{"id": rid, "tipo": "accion", "frases": r["frases"],
                                  "resumen": "casa_ordenar switch.turn_on switch.jardin",
                                  "herramienta": "casa_ordenar"}]
        assert "entrada" not in ra.activos(e)[0], "los argumentos no salen del backend"
        assert ra.usar(e, rid, "t")[0]["usos"] == 1

        assert ra.buscar(e, frase="luces del jardin") == rid
        assert ra.buscar(e, numero=1) == rid
        ra.olvidar(e, rid, "t")
        assert ra.activos(e) == [] and ra.listar(e) == []
        # Lo olvidado no vuelve aunque lo siga pidiendo igual
        _, preguntar, _ = ra.proponer(e, [_candidato()], "2027-06-01T05:10:00")
        assert preguntar == []
        assert ra.activar(e, rid, "t")[0] is None

    def test_pocas_preguntas_por_noche(self):
        cands = [_candidato(entrada={"servicio": "switch.turn_on", "entidad": f"switch.luz_{i}"},
                            frases=[f"enciende la luz {i}"]) for i in range(6)]
        _, preguntar, cuentas = ra.proponer(ra.vacio(), cands, "2026-12-18T05:10:00")
        assert len(preguntar) == ra.PREGUNTAS_POR_NOCHE == cuentas["propuestos"]

    def test_la_pregunta_dice_que_y_por_que(self):
        e, preguntar, _ = ra.proponer(ra.vacio(), [_candidato()], "2026-12-18T05:10:00")
        texto = ra.pregunta(e["reflejos"][preguntar[0]])
        assert "«enciende el jardin» (o «pon las luces de fuera»)" in texto
        assert "casa_ordenar switch.turn_on switch.jardin" in texto
        assert "5 veces en 4 días" in texto


# ── Lo puro: animo ────────────────────────────────────────────────────────────

def _turno(tono=120.0, tono_var=3.0, ritmo=5.0, pausas=0.2, habla=4.0, volumen=-20.0):
    return {"tono": tono, "tono_var": tono_var, "ritmo": ritmo, "pausas": pausas,
            "habla": habla, "volumen": volumen}


def _historial(hoy="2026-12-18", dias=14, n=8, **hoy_rasgos):
    """`dias` días normales con un poco de ruido, y hoy con lo que se pida."""
    e = {"dias": {}}
    d0 = date.fromisoformat(hoy)
    for i in range(1, dias + 1):
        dia = (d0 - timedelta(days=i)).isoformat()
        for j in range(n):
            ruido = ((i * 7 + j * 3) % 5 - 2) / 10
            e = animo.anotar(e, dia, f"c{i}", _turno(tono=120 + ruido * 4, tono_var=3 + ruido,
                                                      ritmo=5 + ruido, pausas=0.2 + ruido / 20))
    for j in range(n):
        e = animo.anotar(e, hoy, "hoy", _turno(**hoy_rasgos))
    return e


class TestVoz:
    def test_limpiar_rasgos(self):
        assert animo.limpiar_rasgos(_turno())["tono"] == 120.0
        assert animo.limpiar_rasgos({**_turno(), "tono": 900}) is None
        assert animo.limpiar_rasgos({**_turno(), "ritmo": float("nan")}) is None
        assert animo.limpiar_rasgos({"tono": 120}) is None, "sin cuánto habló no sirve"
        assert "texto" not in animo.limpiar_rasgos({**_turno(), "texto": "hola"})

    def test_un_dia_normal_no_se_sale(self):
        v = animo.voz_del_dia(_historial(), "2026-12-18")
        assert v["opina"] and v["dias_base"] == 14
        assert max(v["apagado"], v["acelerado"]) < 1

    def test_cansado_suena_apagado(self):
        v = animo.voz_del_dia(_historial(ritmo=3.6, tono_var=1.6, pausas=0.35, tono=114), "2026-12-18")
        assert v["apagado"] >= 1.8 and v["acelerado"] < 0

    def test_tenso_suena_acelerado(self):
        v = animo.voz_del_dia(_historial(ritmo=6.5, tono=135, pausas=0.08), "2026-12-18")
        assert v["acelerado"] >= 1.8 and v["apagado"] < 0

    def test_el_volumen_no_cuenta(self):
        v = animo.voz_del_dia(_historial(volumen=-45), "2026-12-18")
        assert max(v["apagado"], v["acelerado"]) < 1

    def test_sin_datos_no_opina_y_lo_dice(self):
        assert "días de base" in animo.voz_del_dia(_historial(dias=4), "2026-12-18")["motivo"]
        assert "frases" in animo.voz_del_dia(_historial(n=3), "2026-12-18")["motivo"]

    def test_se_guarda_poco(self):
        e = {"dias": {}}
        for i in range(130):
            e = animo.anotar(e, (date(2026, 1, 1) + timedelta(days=i)).isoformat(), "x", _turno())
        assert len(e["dias"]) == 120


SALUD_MAL = {"hrv": {"ultimo": 40, "media_30d": 55, "n_30d": 25, "dias_atras": 0},
             "fc_reposo": {"ultimo": 60, "media_30d": 58, "n_30d": 25, "dias_atras": 0}}
SALUD_BIEN = {"hrv": {"ultimo": 62, "media_30d": 55, "n_30d": 25, "dias_atras": 0}}


class TestVeredicto:
    def _est(self, voz_hoy, salud=None, sueno=None):
        return animo.estado_del_dia(animo.voz_del_dia(_historial(**voz_hoy), "2026-12-18"),
                                    animo.cuerpo(salud, sueno))

    def test_voz_algo_apagada_y_cuerpo_que_lo_confirma(self):
        e = self._est({"ritmo": 4.4, "tono_var": 2.3, "pausas": 0.26}, SALUD_MAL)
        assert e["nivel"] == "cargado" and e["como"] == "cansado"
        assert "HRV -27 % frente a su mes" in e["senales"]
        linea = animo.linea_contexto(e)
        assert linea.startswith("HOY LE NOTO CANSADO") and "más corto" in linea

    def test_la_voz_algo_apagada_sola_no_basta(self):
        e = self._est({"ritmo": 4.4, "tono_var": 2.3, "pausas": 0.26})
        assert e["nivel"] == "normal" and animo.linea_contexto(e) == ""

    def test_la_voz_muy_fuera_basta(self):
        assert self._est({"ritmo": 6.5, "tono": 135, "pausas": 0.08})["como"] == "tenso"

    def test_el_cuerpo_solo_con_dos_senales(self):
        e = self._est({}, SALUD_MAL, sueno=5.2)
        assert e["nivel"] == "cargado" and "ha dormido 5 h 12" in e["senales"]
        assert self._est({}, SALUD_MAL)["nivel"] == "normal"

    def test_en_forma(self):
        e = self._est({}, SALUD_BIEN, sueno=7.6)
        assert e["nivel"] == "en_forma" and e["bien"] == ["HRV +13 %", "ha dormido 7 h 36"]

    def test_datos_de_otro_dia_no_cuentan(self):
        viejo = {"hrv": {**SALUD_MAL["hrv"], "dias_atras": 2}}
        assert animo.cuerpo(viejo, None)["mirado"] == []

    def test_termometro(self):
        semana = animo.termometro(_historial(ritmo=3.6, tono_var=1.6, pausas=0.35), "2026-12-18")
        assert len(semana) == 7 and semana[-1][1] == "cansado"
        assert {e for _d, e, _n in semana[:-1]} == {"normal"}


# ── El enganche en main ───────────────────────────────────────────────────────

@pytest.fixture
def ficheros(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "JARVIS_MCP_TELEFONO_TOKEN", "mcp-telefono-token")
    monkeypatch.setattr(main, "REFLEJOS_FICHERO", str(tmp_path / "reflejos.json"))
    monkeypatch.setattr(main, "VOZ_RASGOS_FICHERO", str(tmp_path / "voz.json"))
    monkeypatch.setattr(main, "_ahora_local", lambda: AHORA)
    monkeypatch.setattr(main, "_animo_cuerpo_cache", {})
    return tmp_path


@pytest.fixture
def preguntas(monkeypatch):
    hechas = []

    def _proponer(herramienta, argumentos, caduca_min=None, titulo=None):
        hechas.append((herramienta, argumentos, caduca_min, titulo))
        return {"ok": True, "canal": "ntfy"}
    monkeypatch.setattr(main, "_proponer_en_movil", _proponer)
    return hechas


@pytest.fixture
def casa(monkeypatch):
    hechas = []

    def _fn(**kw):
        hechas.append(kw)
        return {"ok": True}
    monkeypatch.setitem(main._JARVIS_HERRAMIENTAS, "casa_ordenar",
                        {**main._JARVIS_HERRAMIENTAS["casa_ordenar"], "fn": _fn})
    return hechas


class TestEndpointsReflejos:
    def test_sin_token_no(self, client, ficheros):
        assert client.post("/telefono/reflejos/proponer", json={"candidatos": []}).status_code == 401
        assert client.get("/telefono/reflejos").status_code == 401
        assert client.post("/telefono/reflejo/r0123456789").status_code == 401
        assert client.post("/telefono/voz-rasgos", json={"rasgos": {}}).status_code == 401

    def test_de_la_noche_al_si_y_a_la_llamada(self, client, ficheros, preguntas, casa):
        r = client.post("/telefono/reflejos/proponer", headers=TOKEN,
                        json={"candidatos": [_candidato(), _candidato(herramienta="whatsapp_enviar"),
                                             _candidato(entrada={"servicio": "alarm_control_panel.alarm_disarm",
                                                                 "entidad": "alarm_control_panel.casa"})]}).json()
        assert r == {"ok": True, "propuestos": 1, "ya": 0, "rechazados": 2}
        herramienta, args, caduca, titulo = preguntas[0]
        assert herramienta == "reflejo_activar" and caduca == main.REFLEJOS_PREGUNTA_MIN
        assert titulo == "⚡ ¿Aprendo este reflejo?"
        rid = args["id"]
        # La frase del móvil sale del backend
        assert "enciende el jardin" in main._describir_accion("reflejo_activar", {"id": rid})["texto"]

        # Sin su sí, la llamada no lo ve ni lo puede cumplir
        assert client.get("/telefono/reflejos", headers=TOKEN).json()["reflejos"] == []
        assert client.post(f"/telefono/reflejo/{rid}", headers=TOKEN).json()["ok"] is False
        assert casa == []

        # Su sí: lo que hace el botón del móvil
        hecho = main._jarvis_despachar("reflejo_activar", {"id": rid})
        assert hecho["ok"] and main._lo_hecho("reflejo_activar", {"id": rid}, hecho).startswith("Aprendido")
        activos = client.get("/telefono/reflejos", headers=TOKEN).json()["reflejos"]
        assert [a["id"] for a in activos] == [rid]

        r = client.post(f"/telefono/reflejo/{rid}", headers=TOKEN).json()
        assert r == {"ok": True, "frase": "Hecho, señor."}
        assert casa == [JARDIN]
        assert main._j_mis_reflejos()["reflejos"][0]["usos"] == 1

        # Olvidarlo lo devuelve a Claude
        assert main._j_olvidar_reflejo(numero=1)["ok"]
        assert client.post(f"/telefono/reflejo/{rid}", headers=TOKEN).json()["ok"] is False

    def test_la_frontera_se_mira_otra_vez_al_cumplirlo(self, client, ficheros, preguntas, casa, monkeypatch):
        client.post("/telefono/reflejos/proponer", headers=TOKEN, json={"candidatos": [_candidato()]})
        rid = preguntas[0][1]["id"]
        main._j_reflejo_activar(rid)
        # Si mañana esa entidad pasa a ser delicada, el reflejo deja de cumplirse solo
        monkeypatch.setattr(main, "_reflejo_pide_confirmar", lambda h, e: True)
        r = client.post(f"/telefono/reflejo/{rid}", headers=TOKEN).json()
        assert r["ok"] is False and "confirmarlo" in r["motivo"]
        assert casa == []

    def test_id_raro(self, client, ficheros):
        assert client.post("/telefono/reflejo/..%2Fetc", headers=TOKEN).status_code in (400, 404)
        assert client.post("/telefono/reflejo/rZZZZZZZZZZ", headers=TOKEN).status_code == 400

    def test_un_fallo_de_la_herramienta_se_dice(self, client, ficheros, preguntas, monkeypatch):
        monkeypatch.setitem(main._JARVIS_HERRAMIENTAS, "casa_ordenar",
                            {**main._JARVIS_HERRAMIENTAS["casa_ordenar"],
                             "fn": lambda **kw: {"error": "Home Assistant no contesta"}})
        client.post("/telefono/reflejos/proponer", headers=TOKEN, json={"candidatos": [_candidato()]})
        rid = preguntas[0][1]["id"]
        main._j_reflejo_activar(rid)
        r = client.post(f"/telefono/reflejo/{rid}", headers=TOKEN).json()
        assert r == {"ok": False, "motivo": "Home Assistant no contesta"}

    def test_el_telefono_ve_las_herramientas(self):
        assert {"mis_reflejos", "como_me_notas"} <= main._MCP_SERVIDOR_SOLO_LECTURA
        assert "olvidar_reflejo" in main._MCP_SERVIDOR_ACCIONES
        assert "reflejo_activar" in main.PREGUNTAS_ACCIONES
        assert "reflejo_activar" not in main._MCP_SERVIDOR_ACCIONES, "encenderlo se confirma en el móvil"


class TestEndpointsVoz:
    def test_guarda_rasgos_sin_texto(self, client, ficheros):
        r = client.post("/telefono/voz-rasgos", headers=TOKEN,
                        json={"llamada": "abc-123", "rasgos": {**_turno(), "texto": "secreto"}}).json()
        assert r == {"ok": True}
        guardado = (ficheros / "voz.json").read_text(encoding="utf-8")
        assert "secreto" not in guardado and "2026-12-18" in guardado and "abc-123" in guardado

    def test_rasgos_raros_no(self, client, ficheros):
        r = client.post("/telefono/voz-rasgos", headers=TOKEN, json={"rasgos": {"tono": 9000, "habla": 3}}).json()
        assert r["ok"] is False and not (ficheros / "voz.json").exists()

    def test_apagado(self, client, ficheros, monkeypatch):
        monkeypatch.setattr(main, "LE_NOTA_EL_DIA", False)
        assert client.post("/telefono/voz-rasgos", headers=TOKEN, json={"rasgos": _turno()}).json()["ok"] is False
        assert main._contexto_animo() == ""

    def test_el_telefono_lo_sabe_al_descolgar(self, ficheros, monkeypatch):
        import json
        (ficheros / "voz.json").write_text(json.dumps(_historial(ritmo=3.6, tono_var=1.6, pausas=0.35, tono=114)),
                                           encoding="utf-8")
        monkeypatch.setattr(main, "_brief_salud", lambda: SALUD_MAL)
        monkeypatch.setattr(main, "_j_sueno", lambda n=7: {"noches": [{"fecha": "2026-12-18", "horas": 5.5}]})
        linea = main._contexto_animo()
        assert linea.startswith("HOY LE NOTO CANSADO")
        assert "habla más lento de lo normal" in linea and "ha dormido 5 h 30" in linea
        notas = main._j_como_me_notas()
        assert notas["nivel"] == "cargado" and len(notas["semana_voz"]) == 7
        # El cuerpo se guarda media hora: la segunda llamada no vuelve a Supabase
        monkeypatch.setattr(main, "_brief_salud", lambda: pytest.fail("otra vez a Supabase"))
        assert main._contexto_animo() == linea

    def test_sin_salud_ni_voz_no_rompe(self, ficheros, monkeypatch):
        def _rompe(*a, **k):
            raise RuntimeError("sin red")
        monkeypatch.setattr(main, "_brief_salud", _rompe)
        monkeypatch.setattr(main, "_j_sueno", _rompe)
        assert main._contexto_animo() == ""
        assert main._j_como_me_notas()["nivel"] == "sin_datos"
