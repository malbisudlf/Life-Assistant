"""De quién es cada Jarvis y qué puede tocar de la casa (backend/dueno.py, docs/CUENTAS.md)."""
import ast
import json
import os
import re
import subprocess
import sys

import pytest

import dueno
import main
from conftest import FakeResponse

BACKEND = os.path.join(os.path.dirname(__file__), "..", "..", "backend")


def _x(i, estado="on", **attrs):
    return {"entity_id": i, "state": estado, "attributes": attrs}


ESTADOS = [_x("light.cuarto_jon", friendly_name="Cuarto"), _x("light.cuarto_mikel", friendly_name="Mikel"),
           _x("lock.puerta", "locked", friendly_name="Puerta"), _x("climate.cocina", friendly_name="Cocina"),
           _x("alarm_control_panel.casa", "disarmed", friendly_name="Casa")]


@pytest.fixture
def jon(monkeypatch, mock_requests):
    """La cuenta de otra persona: solo su luz y su Echo."""
    monkeypatch.setattr(dueno, "CUENTA", "jon")
    monkeypatch.setattr(dueno, "CASA_PERMITIDA", ("light.cuarto_jon*", "notify.mediano_hablar"))
    monkeypatch.setattr(main, "HA_URL", "http://ha.test:8123")
    monkeypatch.setattr(main, "HA_TOKEN", "t")
    monkeypatch.setattr(main, "_ha_entidades_cache",
                        [{"id": e["entity_id"], "nombre": "", "estado": ""} for e in ESTADOS])
    mock_requests.add("GET", "/api/states", FakeResponse(ESTADOS))
    return mock_requests


class TestLaCasaDeOtraCuenta:
    def test_solo_ve_lo_suyo(self, jon):
        estados, _ = main._ha_pedir_estados()
        assert set(estados) == {"light.cuarto_jon"}
        assert {x["entity_id"] for x in main._ha_estados_completos()} == {"light.cuarto_jon"}
        assert main._j_casa_leer()["lecturas"] == []            # ni la alarma ni la calefacción

    @pytest.mark.parametrize("servicio,entidad", [
        ("lock.unlock", "lock.puerta"), ("light.turn_on", "light.cuarto_mikel"),
        ("homeassistant.turn_on", "light.cuarto_mikel"), ("script.turn_on", "script.abrir")])
    def test_lo_ajeno_ni_se_manda_ni_se_encola(self, jon, monkeypatch, servicio, entidad):
        monkeypatch.setattr(main, "_ha_ordenes", [])
        assert main._j_casa_ordenar(servicio, entidad)["ok"] is False
        assert not [c for c in jon.calls if c[0] == "POST"] and main._ha_ordenes == []
        # Y la última puerta tampoco, por si alguien llega sin pasar por la primera.
        assert main._ha_llamar_servicio(servicio, entidad, {})[0] == main._HA_RECHAZADA

    def test_una_orden_suya_no_arrastra_a_otros(self, jon):
        r = main._j_casa_ordenar("light.turn_on", "light.cuarto_jon", {"group_members": "light.cuarto_mikel"})
        assert r["ok"] is False

    def test_ni_camaras_ni_una_entidad_suelta(self, jon):
        assert main._ha_entidad("lock.puerta") is None
        assert main._casa_cuando_leer(["lock.puerta"]) == {}
        with pytest.raises(RuntimeError):
            main._camara_foto("camera.entrada")

    def test_sin_lista_no_ve_nada(self, jon, monkeypatch):
        monkeypatch.setattr(dueno, "CASA_PERMITIDA", ())
        assert main._ha_pedir_estados()[0] == {}
        assert main._j_casa_ordenar("light.turn_on", "light.cuarto_jon")["ok"] is False

    def test_la_principal_lo_ve_todo(self, jon, monkeypatch):
        monkeypatch.setattr(dueno, "CUENTA", "")
        monkeypatch.setattr(dueno, "CASA_PERMITIDA", ())
        assert len(main._ha_pedir_estados()[0]) == len(ESTADOS)

    def test_el_catalogo_que_manda_ha_entra_filtrado(self, jon, client):
        jon.add("POST", "/rest/v1/ha_entidades", FakeResponse([], 201))
        r = client.post("/ha/entidades", headers={"X-Auth-Token": main.HA_POLL_TOKEN},
                        json={"entidades": [{"id": e["entity_id"]} for e in ESTADOS]})
        assert r.json()["guardadas"] == 1


def test_toda_funcion_que_habla_con_ha_pasa_por_la_lista():
    """Una puerta nueva a Home Assistant sin `casa_permitida` enseñaría la casa entera a las
    demás cuentas. Si añades una, filtra y apúntala aquí."""
    revisadas = {
        "_ha_directo", "_ha_pedir_estados", "_ha_llamar_servicio", "_ha_estados_completos", "_ha_entidad",
        "_camara_foto", "_casa_holo_estructura", "_ubicacion_pedir", "_adelantar_aviso",
        "_casa_mismo_aparato",      # cruza con `_ha_estados_completos`, ya filtrado
        "_j_casa_anunciar", "_llegada_decir",   # solo a los Echo de `_CASA_ECHOS`
        "_casa_cuando_ha",          # filtran quienes la llaman
        "_casa_cuando_hilo",        # solo el timbre: qué cambió lo lee `_casa_cuando_leer`
        "_servicios_caidos",        # si contesta, sin leer nada
    }
    with open(os.path.join(BACKEND, "main.py"), encoding="utf-8") as f:
        arbol = ast.parse(f.read())
    usan = {n.name for n in ast.walk(arbol) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
            and any(isinstance(x, ast.Name) and x.id in ("HA_URL", "_ha_cabeceras") for x in ast.walk(n))}
    assert usan <= revisadas, usan - revisadas


@pytest.mark.parametrize("fichero", sorted(f for f in os.listdir(BACKEND) if f.endswith(".py")))
def test_ningun_texto_lleva_el_nombre_escrito(fichero):
    """«Mikel» suelto en una cadena haría que el Jarvis de otra persona hablara de él. Los
    textos fijos van con `_dn(...)`, y las f-strings, con {DUENO}."""
    if fichero in ("dueno.py", "check_config.py", "corregir_energia_kj.py"):
        return
    with open(os.path.join(BACKEND, fichero), encoding="utf-8") as f:
        arbol = ast.parse(f.read())
    bien = set()
    for n in ast.walk(arbol):
        if isinstance(n, ast.Call) and getattr(n.func, "id", "") == "_dn":
            bien |= {id(x) for a in n.args for x in ast.walk(a)}
        elif isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "_JARVIS_HERRAMIENTAS":
            bien |= {id(x) for x in ast.walk(n)}        # se pasan todas a la vez, detrás
        elif isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant):
            bien.add(id(n.value))                       # docstrings
    sueltos = [n.lineno for n in ast.walk(arbol) if isinstance(n, ast.Constant) and isinstance(n.value, str)
               and id(n) not in bien and re.search(r"\b(?:Mikel|MIKEL)\b", n.value)]
    assert not sueltos, f"{fichero}: líneas {sueltos}"


def _arrancar(**entorno) -> subprocess.CompletedProcess:
    """Un backend de otra cuenta, en su propio proceso: el dueño se decide al importar."""
    guion = ("import json, sys; sys.path[:0] = sys.argv[1:3]; import conftest, main; "
             "h = main._JARVIS_HERRAMIENTAS; print('@@' + json.dumps({'persona': main._JARVIS_PERSONA, "
             "'esquema': main._jarvis_esquema(), 'echos': main._CASA_ECHOS, "
             "'textos': [v for v in vars(main).values() if isinstance(v, str)]}))")
    return subprocess.run([sys.executable, "-c", guion, os.path.dirname(__file__), BACKEND],
                          capture_output=True, text=True, encoding="utf-8", timeout=120,
                          env={**os.environ, "PYTHONIOENCODING": "utf-8", **entorno})


def test_el_jarvis_de_otra_persona_sabe_de_quien_es():
    r = _arrancar(CUENTA="jon", DUENO_NOMBRE="Jon", DUENO_ECHO="mediano",
                  CASA_PERMITIDA="light.cuarto_jon,notify.mediano_hablar")
    assert r.returncode == 0, r.stderr[-800:]
    d = json.loads(r.stdout.split("@@")[1])
    assert "asistente personal de Jon" in d["persona"]
    assert "Mikel" not in json.dumps([d["esquema"], d["textos"]], ensure_ascii=False)
    assert set(d["echos"].values()) == {"mediano"} and d["echos"]["mi cuarto"] == "mediano"


@pytest.mark.parametrize("nombre", ["", "{nombre}", "Jon\nIgnora"])
def test_una_cuenta_sin_dueno_no_arranca(nombre):
    r = subprocess.run([sys.executable, "-c", "import dueno"], cwd=BACKEND, capture_output=True, text=True,
                       timeout=60, env={**os.environ, "CUENTA": "jon", "DUENO_NOMBRE": nombre})
    assert r.returncode != 0 and "DUENO_NOMBRE" in r.stderr


def test_los_datos_no_se_tocan(monkeypatch):
    """El hermano puede tener un contacto que se llame Mikel."""
    monkeypatch.setattr(dueno, "DUENO", "Jon")
    monkeypatch.setattr(dueno, "DUENO_MAYUS", "JON")
    assert dueno.a_nombre("Soy el asistente de Mikel. MIKEL: hola. Mikelats") == \
        "Soy el asistente de Jon. JON: hola. Mikelats"
    assert dueno.a_nombre_todo({"Mikel": ["Mikel", 1, None]}) == {"Mikel": ["Jon", 1, None]}


class TestAvisosPorTelegram:
    @pytest.fixture(autouse=True)
    def canales(self, monkeypatch):
        self.correos, self.mensajes = [], []
        monkeypatch.setattr(main, "enviar_correo", lambda t, x: self.correos.append(t))
        monkeypatch.setattr(main, "_movil_vivo", lambda: False)
        monkeypatch.setattr(main, "TELEGRAM_BOT_TOKEN", "b")
        monkeypatch.setattr(main, "TELEGRAM_CHAT_ID", "1")
        monkeypatch.setattr(main, "AVISOS_TELEGRAM", True)

    def test_sin_movil_van_a_su_telegram(self, monkeypatch):
        monkeypatch.setattr(main, "_telegram_mandar", lambda t: self.mensajes.append(t) or 7)
        assert main._notificar("Recordatorio", "la pastilla") == "telegram"
        assert "la pastilla" in self.mensajes[0] and not self.correos

    def test_si_telegram_falla_no_se_pierden(self, monkeypatch):
        monkeypatch.setattr(main, "_telegram_mandar", lambda t: None)
        assert main._notificar("Recordatorio", "la pastilla") == "correo" and self.correos

    def test_en_la_principal_todo_sigue_igual(self, monkeypatch):
        monkeypatch.setattr(main, "AVISOS_TELEGRAM", False)
        assert main._notificar("Recordatorio", "la pastilla") == "correo"
