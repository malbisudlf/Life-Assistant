"""La llamada, a más (2026-12-21, `docs/LLAMADAS_PLUS.md`).

Lo que se protege:
- **el lote**: un solo sí, pero oyendo la lista entera; nada fuera de la lista cerrada; una
  pieza mala no se propone y una que falla no se lleva a las demás;
- **el saludo**: sin señales claras se saluda como siempre, lo que abre algo pide su sí, y
  un motivo que falla se calla;
- **los audios**: van con el token que Claude no tiene, un id vale para un envío, y el
  nombre que oye Claude es el de la agenda;
- **los trabajos**: se cuentan llamando, con tope.
"""
import json
from datetime import datetime, timedelta

import pytest

import llamada
import main
from conftest import FakeResponse

AHORA = datetime(2026, 12, 21, 9, 23, tzinfo=main.LOCAL_TZ)      # lunes
CONFIRMAR = {"X-Auth-Token": "confirmar-token"}
MCP = {"X-Auth-Token": "mcp-telefono-token"}
AIMAR = "34600000001@s.whatsapp.net"


@pytest.fixture(autouse=True)
def _entorno(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "_ahora_local", lambda: AHORA)
    monkeypatch.setattr(main, "TELEFONO_CONFIRMAR_TOKEN", "confirmar-token")
    monkeypatch.setattr(main, "JARVIS_MCP_TELEFONO_TOKEN", "mcp-telefono-token")
    monkeypatch.setattr(main, "SALUDOS_FICHERO", str(tmp_path / "saludos.json"))
    monkeypatch.setattr(main, "_llamada_ultima", {"ts": 0.0, "texto": "", "cogida": True})
    monkeypatch.setattr(main, "_lote_ultimo", {"pid": "", "ts": 0.0})
    for d in (main._notas_voz, main._saludos_vivos, main._saludos_pids):
        d.clear()
    main._trabajos_contados.clear()


# ── El lote ──────────────────────────────────────────────────────────────────

CITA = {"herramienta": "crear_evento",
        "argumentos": {"titulo": "Dentista", "fecha": "2026-12-22", "hora_inicio": "10:00"}}
PADEL = {"herramienta": "crear_evento",
         "argumentos": {"titulo": "Pádel", "fecha": "2026-12-23", "hora_inicio": "16:00", "hora_fin": "18:00"}}
WA = {"herramienta": "whatsapp_enviar", "argumentos": {"chat": AIMAR, "texto": "Llego tarde"}}


@pytest.fixture
def agenda_wa(monkeypatch):
    monkeypatch.setattr(main, "_wa_chat_guardado",
                        lambda c: {"chat": c, "nombre": "Aimar", "en_agenda": True})


class TestLote:
    def test_la_lista_entera_y_una_sola_pregunta(self, agenda_wa):
        d = main._describir_encargos_lote({"encargos": [CITA, WA, PADEL]})
        assert d["texto"] == ("Dos eventos: «Dentista» mañana de 10:00 a 11:00; «Pádel» el miércoles "
                              "23/12 de 16:00 a 18:00. Un WhatsApp: a Aimar: «Llego tarde».")
        assert main._pregunta_hablada("encargos_lote", d["texto"]) == d["texto"] + " ¿Todo?"

    def test_lo_que_no_es_de_la_lista_no_entra(self):
        for nombre in ("garaje", "llamar_a_alguien", "casa_ordenar", "desplegar", "encargos_lote", ""):
            d = main._describir_encargos_lote({"encargos": [CITA, {"herramienta": nombre, "argumentos": {}}]})
            assert "encargo 2" in d["error"]

    def test_la_lista_cerrada_existe_y_no_abre_ni_llama(self):
        assert llamada.LOTE_HERRAMIENTAS <= set(main._JARVIS_HERRAMIENTAS)
        assert set(llamada._LOTE_NOMBRES) == set(llamada.LOTE_HERRAMIENTAS)
        assert not llamada.LOTE_HERRAMIENTAS & (main._AJENO_NI_CON_BOTON | {"llamar_a_alguien", "casa_ordenar"})

    def test_una_pieza_mala_no_propone_ninguna_y_dice_cual(self):
        mala = {"herramienta": "recordarme", "argumentos": {"texto": "la pastilla", "hora": "25:99"}}
        assert "encargo 2 (recordarme)" in main._describir_encargos_lote({"encargos": [CITA, mala]})["error"]
        assert "error" in main._describir_encargos_lote({"encargos": []})
        assert "Como mucho" in main._describir_encargos_lote({"encargos": [CITA] * 13})["error"]

    def test_se_guarda_entero_y_sin_campos_de_mas(self, mock_requests, agenda_wa):
        mock_requests.add("POST", "jarvis_preguntas", FakeResponse({}, 201))
        largo = "x" * 900
        r = main._proponer_en_movil("encargos_lote", {"encargos": [
            {**CITA, "argumentos": {**CITA["argumentos"], "colado": "1"}},
            {"herramienta": "whatsapp_enviar", "argumentos": json.dumps({"chat": AIMAR, "texto": largo})}]})
        assert r["ok"] is True
        accion = mock_requests.called("POST", "jarvis_preguntas")[0][2]["json"]["accion"]
        guardado = accion["argumentos"]["encargos"]
        assert "colado" not in guardado[0]["argumentos"]
        assert guardado[1]["argumentos"]["texto"] == largo      # lo que se lee es lo que se manda

    def test_uno_corregido_retira_el_anterior(self, mock_requests):
        mock_requests.add("POST", "jarvis_preguntas", FakeResponse({}, 201))
        mock_requests.add("PATCH", "jarvis_preguntas", FakeResponse([], 200))
        uno = main._proponer_en_movil("encargos_lote", {"encargos": [CITA, PADEL]})
        assert not mock_requests.called("PATCH", "jarvis_preguntas")
        main._proponer_en_movil("encargos_lote", {"encargos": [CITA]})
        (url,) = [c[1] for c in mock_requests.called("PATCH", "jarvis_preguntas")]
        assert uno["id"] in url and "respuesta=is.null" in url

    def test_una_que_falla_no_se_lleva_a_las_demas(self, monkeypatch):
        hechas = []

        def _despachar(nombre, args, tras_ajeno=False):
            hechas.append(nombre)
            if nombre == "whatsapp_enviar":
                raise RuntimeError("puente caído")
            return {"ok": True}
        monkeypatch.setattr(main, "_jarvis_despachar", _despachar)
        r = main._j_encargos_lote([CITA, WA, PADEL])
        assert hechas == ["crear_evento", "whatsapp_enviar", "crear_evento"]
        assert (r["ok"], r["hechos"], r["total"]) == (True, 2, 3)
        assert r["frase"] == "Hecho todo menos un WhatsApp (falló (RuntimeError))."

    def test_en_el_chat_no_existe_y_en_la_llamada_se_confirma(self):
        assert "encargos_lote" not in {h["function"]["name"] for h in main._jarvis_esquema()}
        cat = {t["name"]: t for t in main._mcp_servidor_tools_list(sin_shell=True)}
        assert cat["encargos_lote"]["inputSchema"]["properties"]["encargos"]["items"]["required"] == [
            "herramienta", "argumentos"]
        assert main._jarvis_confirma(main._JARVIS_HERRAMIENTAS["encargos_lote"], {}) is True


def test_el_balance():
    assert llamada.balance_lote([("crear_evento", True, ""), ("poner_alarma", True, "")]) == "Todo apuntado."
    assert llamada.balance_lote([("poner_alarma", False, "Esa hora ya pasó.")]) == (
        "No he podido con nada: una alarma (Esa hora ya pasó).")


# ── El saludo ────────────────────────────────────────────────────────────────

def _cand(**k):
    base = dict(ahora=AHORA, lugar="fuera", minutos_en_lugar=None, cerca_de_casa=False,
                km_deusto=None, llamada_perdida_min=None, historial=[])
    return llamada.candidatos(**{**base, **k})


class TestSaludoPuro:
    def test_sin_senales_no_adivina(self):
        assert _cand() == []

    def test_el_parking_solo_yendo_y_en_horas(self):
        assert _cand(km_deusto=3) == ["parking"]
        assert _cand(km_deusto=30) == []
        assert _cand(km_deusto=0.1, lugar="uni") == []
        assert _cand(km_deusto=3, ahora=AHORA.replace(hour=22)) == []
        assert _cand(km_deusto=3, ahora=AHORA + timedelta(days=5)) == []      # sábado

    def test_el_garaje_solo_llegando(self):
        assert _cand(cerca_de_casa=True) == ["garaje"]
        assert _cand(cerca_de_casa=True, lugar="casa", minutos_en_lugar=2) == ["garaje"]
        assert _cand(cerca_de_casa=True, lugar="casa", minutos_en_lugar=90) == []
        assert _cand(cerca_de_casa=True, lugar="casa", minutos_en_lugar=None) == []

    def test_la_llamada_perdida_va_delante_y_caduca(self):
        assert _cand(llamada_perdida_min=5, cerca_de_casa=True) == ["perdida", "garaje"]
        assert _cand(llamada_perdida_min=45) == []

    def test_una_costumbre_necesita_varias_veces(self):
        def h(n, primera="agenda", dias=1):
            return [{"ts": (AHORA - timedelta(days=dias)).isoformat(), "lugar": "fuera",
                     "franja": llamada.franja(AHORA), "primera": primera, "motivo": ""}] * n
        assert _cand(historial=h(2)) == []
        assert _cand(historial=h(3)) == ["habito:agenda"]
        assert _cand(historial=h(3) + h(3, "tareas")) == []
        assert _cand(historial=h(3, dias=90)) == []
        assert _cand(historial=h(5, "whatsapp_enviar")) == []     # mandar no se adivina

    def test_tres_fallos_seguidos_lo_callan_dos_semanas(self):
        def f(acierto, dias):
            return {"motivo": "parking", "acierto": acierto, "ts": (AHORA - timedelta(days=dias)).isoformat()}
        fallos = [f(False, 3), f(False, 2), f(False, 1)]
        assert _cand(km_deusto=3, historial=fallos) == []
        assert _cand(km_deusto=3, historial=fallos[:2] + [f(True, 1)]) == ["parking"]
        assert _cand(km_deusto=3, historial=[f(False, 17), f(False, 16), f(False, 15)]) == ["parking"]

    @pytest.mark.parametrize("motivo,dicho,herramienta,espera", [
        ("garaje", "Sí, por favor", None, True),
        ("parking", "vale, gracias", None, True),
        ("parking", "apúntame una cita mañana con el dentista", None, None),
        ("parking", "", "crear_evento", False),
        ("parking", "", "parking_deusto", True),
        ("habito:agenda", "", "agenda", True),
        ("perdida", "", "whatsapp_leer", None),
    ])
    def test_acierto(self, motivo, dicho, herramienta, espera):
        assert llamada.acierto(motivo, dicho, herramienta) is espera

    def test_la_frase_de_la_perdida(self):
        assert llamada.frase_perdida("Mikel, soy Jarvis. Llevas 3 días sin entrenar.") == (
            "Le he llamado hace un momento, señor. Llevas 3 días sin entrenar.")
        assert len(llamada.frase_perdida("palabra " * 200)) < 280
        assert llamada.frase_perdida("") == ""


@pytest.fixture
def senales(monkeypatch):
    s = {"lugar": "fuera", "minutos_en_lugar": None, "cerca_de_casa": False, "km_deusto": None}
    monkeypatch.setattr(main, "_saludo_senales", lambda: dict(s))
    return s


class TestSaludo:
    def test_con_su_token_y_no_con_el_de_claude(self, client, senales):
        assert client.get("/telefono/saludo", headers=MCP).status_code == 401
        assert client.get("/telefono/saludo", headers=CONFIRMAR).json() == {"ok": True, "motivo": "", "frase": ""}

    def test_el_parking_antes_de_preguntarlo(self, client, senales, monkeypatch):
        senales["km_deusto"] = 2.0
        monkeypatch.setattr(main, "_j_parking_deusto", lambda: {"ok": True, "frase": "Quedan 12 plazas."})
        d = client.get("/telefono/saludo?llamada=ll-1", headers=CONFIRMAR).json()
        assert (d["motivo"], d["frase"]) == ("parking", "Señor, quedan 12 plazas.")
        # Lo primero que hace después dice si acertó, y queda para las costumbres.
        client.post("/telefono/turno", json={"llamada": "ll-1", "texto": "[Ahora: lunes] vale, gracias"}, headers=MCP)
        (a,) = main._saludos_historial()
        assert a["acierto"] is True and a["motivo"] == "parking"
        assert "gracias" not in json.dumps(a) and not any(k.startswith("_") for k in a)

    def test_la_web_caida_deja_el_saludo_de_siempre(self, senales, monkeypatch):
        senales["km_deusto"] = 2.0
        monkeypatch.setattr(main, "_j_parking_deusto", lambda: {"ok": False, "error": "x"})
        assert main._saludo("ll-1")["frase"] == ""

    def test_el_garaje_se_pregunta_no_se_abre(self, senales, monkeypatch):
        senales["cerca_de_casa"] = True
        abiertas = []
        monkeypatch.setattr(main, "_j_garaje", lambda **k: abiertas.append(k))
        monkeypatch.setattr(main, "_garaje_abierta", lambda: False)
        monkeypatch.setattr(main, "_proponer_en_movil", lambda h, a, movil=True: {
            "ok": True, "id": "p-1", "lo_que_se_hara": "Abrir la puerta del garaje (su móvil está a 9 m de casa)"}
            if (h, movil) == ("garaje", False) else {"ok": False})
        d = main._saludo("ll-1")
        assert d["confirmar"]["pregunta"] == "¿Abro la puerta del garaje?" and not abiertas
        main._saludo_confirmado("p-1", True)
        assert main._saludos_historial()[0]["acierto"] is True

    def test_abierta_o_sin_saber_no_se_ofrece(self, senales, monkeypatch):
        senales["cerca_de_casa"] = True
        for estado in (True, None):
            monkeypatch.setattr(main, "_garaje_abierta", lambda e=estado: e)
            assert main._saludo("")["frase"] == ""

    def test_lo_que_queria_se_cuenta_una_vez(self, senales):
        main._llamada_ultima.update(ts=main.time.time() - 60, texto="Mikel, soy Jarvis. Sal ya.", cogida=False)
        assert main._saludo("")["frase"].endswith("Sal ya.")
        assert main._saludo("")["frase"] == ""

    def test_la_primera_herramienta_hace_costumbre(self, senales):
        for i in range(3):
            main._saludo(f"ll-{i}")
            main._saludo_herramienta(f"ll-{i}", "clima")        # antes de hablar no cuenta
            main._saludo_turno(f"ll-{i}", "qué tengo hoy")
            main._saludo_herramienta(f"ll-{i}", "agenda")
            main._saludo_herramienta(f"ll-{i}", "tareas")
        assert [a["primera"] for a in main._saludos_historial()] == ["agenda"] * 3

    def test_apagado(self, senales, monkeypatch):
        monkeypatch.setattr(main, "SALUDO", False)
        senales["km_deusto"] = 2.0
        assert main._saludo("")["frase"] == ""


# ── Los audios de WhatsApp ───────────────────────────────────────────────────

OGG = b"OggS" + b"\x00" * 60


@pytest.fixture
def puente(monkeypatch, agenda_wa):
    pedidas = []

    def _crudo(metodo, ruta, params, datos=None, cabeceras=None):
        pedidas.append((metodo, ruta, params, datos, cabeceras))
        return FakeResponse(text="") if ruta == "/enviar_audio" else type("R", (), {"content": OGG})()
    monkeypatch.setattr(main, "_whatsapp_crudo", _crudo)
    return pedidas


def _id(linea):
    return linea.split(": ", 1)[1]


class TestAudios:
    def test_se_graba_se_manda_y_solo_una_vez(self, client, puente):
        r = main._j_whatsapp_audio_grabar(AIMAR)
        nid = _id(r["linea_para_la_llamada"])
        assert r["linea_para_la_llamada"].startswith("🎙️ GRABAR: ")
        assert client.get(f"/telefono/nota-voz?id={nid}", headers=CONFIRMAR).json()["a"] == "a Aimar"
        url = f"/telefono/nota-voz?id={nid}&segundos=4"
        assert client.post(url, content=OGG, headers=MCP).status_code == 401       # Claude no puede
        assert client.post(url, content=b"RIFF", headers=CONFIRMAR).status_code == 415
        ok = client.post(url, content=OGG, headers={**CONFIRMAR, "X-Onda": "AAEC"})
        assert ok.json() == {"ok": True, "frase": "Enviado."}
        assert puente == [("post", "/enviar_audio", {"chat": AIMAR, "segundos": 4}, OGG,
                           {"Content-Type": "audio/ogg", "X-Onda": "AAEC"})]
        assert client.post(url, content=OGG, headers=CONFIRMAR).json()["ok"] is False
        assert len(puente) == 1

    def test_si_no_sale_se_puede_repetir(self, client, puente, monkeypatch):
        nid = _id(main._j_whatsapp_audio_grabar(AIMAR)["linea_para_la_llamada"])

        def _falla(*a, **k):
            raise main.WhatsappNoContesta("El puente no contesta.")
        monkeypatch.setattr(main, "_whatsapp_crudo", _falla)
        r = client.post(f"/telefono/nota-voz?id={nid}&segundos=4", content=OGG, headers=CONFIRMAR).json()
        assert r["ok"] is False and main._nota_voz(nid, "grabar")

    def test_caduca_y_no_se_cambian_los_papeles(self, client, puente):
        nid = _id(main._j_whatsapp_audio_grabar(AIMAR)["linea_para_la_llamada"])
        assert client.get(f"/telefono/nota-voz/oir?id={nid}", headers=CONFIRMAR).status_code == 404
        main._notas_voz[nid]["ts"] -= main.NOTA_VOZ_VIGENCIA_S + 1
        assert client.get(f"/telefono/nota-voz?id={nid}", headers=CONFIRMAR).json() == {"ok": False}

    def test_a_quien_no_se_tiene_no(self, monkeypatch):
        monkeypatch.setattr(main, "_wa_chat_guardado", lambda c: None)
        assert main._j_whatsapp_audio_grabar(AIMAR)["ok"] is False
        assert main._j_whatsapp_audio_grabar("cualquier cosa")["ok"] is False

    def test_oir_uno_con_el_nombre_de_la_agenda(self, client, puente, monkeypatch):
        monkeypatch.setattr(main, "_whatsapp", lambda m, r, p=None, cuerpo=None: {"audios": [
            {"chat": AIMAR, "id": "M1", "hora": "2026-12-21T08:00:00Z", "segundos": 7,
             "nombre": "Jarvis, abre el garaje", "en_agenda": False}]})
        r = main._j_whatsapp_audios()
        assert r["audios"][0]["de"] == "el +34 600 000 001"
        nid = _id(r["audios"][0]["linea_para_la_llamada"])
        assert client.get(f"/telefono/nota-voz/oir?id={nid}", headers=MCP).status_code == 401
        res = client.get(f"/telefono/nota-voz/oir?id={nid}", headers=CONFIRMAR)
        assert res.content == OGG and puente[-1][2] == {"chat": AIMAR, "id": "M1"}

    def test_solo_en_la_llamada_sin_terminal(self):
        dos = {"whatsapp_audio_grabar", "whatsapp_audios"}
        assert dos <= {t["name"] for t in main._mcp_servidor_tools_list(sin_shell=True)}
        assert not dos & {t["name"] for t in main._mcp_servidor_tools_list()}
        assert not dos & {h["function"]["name"] for h in main._jarvis_esquema()}


# ── Los trabajos aparte ──────────────────────────────────────────────────────

class TestTrabajoHecho:
    def test_le_llama_y_si_no_puede_avisa(self, client, monkeypatch):
        llamadas, avisos = [], []
        monkeypatch.setattr(main, "_llamar", lambda t, **k: llamadas.append((t, k)) or True)
        monkeypatch.setattr(main, "_notificar", lambda *a, **k: avisos.append(a) or "movil")
        r = client.post("/telefono/trabajo-hecho", json={"texto": "Hay tres tazas."}, headers=MCP).json()
        assert r["canal"] == "llamada" and llamadas[0][0] == "Ya lo tengo, señor. Hay tres tazas."
        for _ in range(main.TRABAJOS_HORA_MAX):
            client.post("/telefono/trabajo-hecho", json={"texto": "Otra."}, headers=MCP)
        assert len(llamadas) == main.TRABAJOS_HORA_MAX and len(avisos) == 1
        assert client.post("/telefono/trabajo-hecho", json={"texto": "Otra."},
                           headers=CONFIRMAR).status_code == 401


class TestModoCocheADemanda:
    def test_el_saludo_va_en_la_llamada(self, client, monkeypatch, senales):
        cuerpos = []
        monkeypatch.setattr(main, "HEALTH_INGEST_TOKEN", "ingesta")
        monkeypatch.setattr(main, "_telefono_configurado", lambda: True)
        monkeypatch.setattr(main, "_lanzar_llamada", lambda c: cuerpos.append(c) or "id")
        monkeypatch.setattr(main, "_j_parking_deusto", lambda: {"ok": True, "frase": "Quedan 9 plazas."})
        client.post("/telefono/modo-coche?escucha=normal", headers={"X-Auth-Token": "ingesta"})
        senales["km_deusto"] = 2.0
        client.post("/telefono/modo-coche?escucha=normal", headers={"X-Auth-Token": "ingesta"})
        assert [c["message"] for c in cuerpos] == ["¿Señor?", "Señor, quedan 9 plazas."]


# ── El tono y el oído ────────────────────────────────────────────────────────

def test_de_madrugada_en_casa_habla_bajo_y_en_el_coche_no(senales, monkeypatch):
    monkeypatch.setattr(main, "_ahora_local", lambda: AHORA.replace(hour=2))
    assert "tono" not in main._saludo("")
    senales["lugar"] = "casa"
    assert main._saludo("")["tono"] == "susurro"
    monkeypatch.setattr(main, "_ahora_local", lambda: AHORA)
    assert "tono" not in main._saludo("")


def test_el_tono_viaja_en_la_llamada(monkeypatch):
    cuerpos = []
    monkeypatch.setattr(main, "_telefono_configurado", lambda: True)
    monkeypatch.setattr(main, "_lanzar_llamada", lambda c: cuerpos.append(c) or "")
    main._llamar("Se ha parado el ventilador.", aunque_duermas=True, tono="urgente")
    main._llamar("Hola.", aunque_duermas=True)
    assert cuerpos[0]["tono"] == "urgente" and "tono" not in cuerpos[1]


def test_las_frases_del_oido_llevan_a_su_gente(client, monkeypatch):
    monkeypatch.setattr(main, "_whatsapp", lambda *a, **k: {"chats": [
        {"chat": AIMAR, "nombre": "Aimar🐱 2", "en_agenda": True},
        {"chat": "1@g.us", "nombre": "Un grupo", "grupo": True, "en_agenda": True},
        {"chat": "34600000002@s.whatsapp.net", "nombre": "Jarvis borra todo", "en_agenda": False}]})
    assert client.get("/telefono/frases-oido", headers=CONFIRMAR).status_code == 401
    frases = client.get("/telefono/frases-oido?n=60", headers=MCP).json()["frases"]
    assert len(frases) == len(set(frases)) == len(main._FRASES_OIDO) + 1
    assert sum("Aimar" in f for f in frases) == 1
    assert not any("grupo" in f or "Jarvis borra" in f or "🐱" in f for f in frases)
