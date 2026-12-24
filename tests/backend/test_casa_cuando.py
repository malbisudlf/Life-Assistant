"""«Cuando pase X en casa, haz Y» (2026-12-23): órdenes que esperan a un cambio en Home Assistant.

El caso real es del 2026-12-12, por teléfono: «según se abra la puerta de garaje, quiero que
me recuerdes que tome la pastilla». Lo que se protege: que salte una sola vez, que un reinicio
del backend a medias ni la pierda ni la repita, que un sensor que se reconecta no cuente como
una puerta que se abre, y que una orden sobre un sensor mudo no se arme en silencio.

La casa es inventada: el repositorio es público.
"""
import json
import time
from datetime import datetime, timezone

import pytest

import casa_cuando as cc
import main
from conftest import FakeResponse

FRASE_REAL = "según se abra la puerta de garaje, quiero que me recuerdes que tome la pastilla"
PUERTA = "binary_sensor.garaje_puerta_contacto"


def _iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).isoformat()


class Casa:
    """Un Home Assistant de mentira: estados, histórico y un reloj que se mueve a mano."""

    def __init__(self):
        self.t = time.time()
        self.estados, self.pasado, self.cae = {}, {}, False
        self.pon(PUERTA, "off", "Puerta", device_class="door", hace=3600)
        self.pon("switch.garaje_puerta_rele", "off", "Puerta garaje")
        self.pon("sensor.garaje_puerta_bateria", "80", "Batería", device_class="battery",
                 unit_of_measurement="%")
        self.pon("light.salon", "off", "Luz del salón")
        self.pon("climate.salon", "auto", "Salón", current_temperature=21)
        self.pon("sensor.enchufe_lavadora_potencia", "0.4", "Enchufe lavadora Potencia",
                 device_class="power", unit_of_measurement="W")
        self.pon("sensor.lavadora", "in_use", "Lavadora", device_class="enum",
                 options=["off", "in_use", "program_ended"])
        self.pon("media_player.tv_salon", "off", "TV Salón", device_class="tv")
        self.pon("media_player.eco_salon", "idle", "Eco Salón", device_class="speaker")
        self.pon("sensor.iphone_de_alguien_bateria", "50", "iPhone", unit_of_measurement="%")
        # Hace dos días se abrió y se cerró: el sensor informa.
        self.pasado[PUERTA] = [(self.t - 172800, "on"), (self.t - 172700, "off")]

    def pon(self, entidad, estado, nombre=None, hace=0.0, **atributos):
        ts = self.t - hace
        previo = self.estados.get(entidad)
        if previo:
            atributos = {**previo["attributes"], **atributos}
            cambio = previo["last_changed"] if previo["state"] == estado else _iso(ts)
        else:
            atributos["friendly_name"], cambio = nombre, _iso(ts)
        self.estados[entidad] = {"entity_id": entidad, "state": estado, "attributes": atributos,
                                 "last_changed": cambio, "last_updated": _iso(ts)}
        self.pasado.setdefault(entidad, []).append((ts, estado))

    def get(self, url, **k):
        if self.cae:
            raise main.requests.ConnectionError("caído")
        if "/api/history/" in url:
            entidad = k["params"]["filter_entity_id"]
            assert k["params"]["end_time"], "sin end_time HA solo da un día"
            desde = cc.epoch(url.rsplit("/", 1)[1])
            return FakeResponse([[{"state": e, "last_changed": _iso(ts)}
                                  for ts, e in self.pasado.get(entidad, []) if ts >= desde]])
        trozo = url.split("/api/states")[1].strip("/")
        if not trozo:
            return FakeResponse(list(self.estados.values()))
        return FakeResponse(self.estados[trozo]) if trozo in self.estados else FakeResponse({}, 404)


class Tabla:
    """`reglas_usuario`, en memoria, con los filtros que usa esto."""

    def __init__(self):
        self.filas, self.cae = {}, False

    def _es(self, url):
        clave = url.split("clave=eq.")[1].split("&")[0]
        f = self.filas.get(clave)
        if f and "desde=eq." in url and str(f["parametros"]["desde"]) != url.split("desde=eq.")[1]:
            return clave, None
        return clave, f

    def get(self, url, **k):
        if self.cae:
            return FakeResponse({}, 500)
        return FakeResponse(json.loads(json.dumps([f for f in self.filas.values() if f["activa"]])))

    def post(self, url, json=None, **k):
        self.filas[json["clave"]] = json
        return FakeResponse([], 201)

    def patch(self, url, json=None, **k):
        if self.cae:
            return FakeResponse({}, 500)
        clave, f = self._es(url)
        if f:
            self.filas[clave] = {**f, **json}
        return FakeResponse([], 204)

    def delete(self, url, **k):
        if self.cae:
            return FakeResponse({}, 500)
        clave, f = self._es(url)
        if f:
            del self.filas[clave]
        return FakeResponse([], 204)


def _reiniciar(monkeypatch):
    """Lo que le pasa a la memoria cuando el backend se reinicia."""
    monkeypatch.setattr(main, "_casa_cuando_cache", {"hasta": 0.0, "reglas": None})
    v = main._casa_cuando_vigia
    monkeypatch.setattr(main, "_casa_cuando_vigia", cc.Vigia(
        reglas=v._reglas, leer=v._leer, historia=v._historia, guardar=v._guardar,
        borrar=v._borrar, actuar=v._actuar))


@pytest.fixture
def casa(monkeypatch, mock_requests):
    c, tabla = Casa(), Tabla()
    monkeypatch.setattr(main, "HA_URL", "http://ha.test:8123")
    monkeypatch.setattr(main, "HA_TOKEN", "token-ha")
    monkeypatch.setattr(time, "time", lambda: c.t)
    monkeypatch.setattr(main, "_casa_cuando_lanzar", lambda: None)
    c.avisos, c.entregados, c.ordenes, c.llamadas, c.tabla = [], [], [], [], tabla
    monkeypatch.setattr(main, "_apuntar_aviso",
                        lambda regla, texto, **k: c.avisos.append(texto) or True)
    monkeypatch.setattr(main, "_entregar_aviso_ya", lambda rid: c.entregados.append(rid) or "movil")
    monkeypatch.setattr(main, "_j_casa_ordenar",
                        lambda s, e, d=None: c.ordenes.append((s, e, d)) or {"ok": True})
    monkeypatch.setattr(main, "_llamar", lambda texto, **k: c.llamadas.append(texto) or True)
    monkeypatch.setattr(main, "_telefono_configurado", lambda: True)
    mock_requests.add("GET", "ha.test", c.get)
    for metodo in ("get", "post", "patch", "delete"):
        mock_requests.add(metodo, "reglas_usuario", getattr(tabla, metodo))
    _reiniciar(monkeypatch)

    def pasa(segundos=5.0):
        c.t += segundos
        return main._casa_cuando_vigia.pasada()
    c.pasa = pasa
    return c


def _pastilla(**k):
    return main._j_casa_cuando(**{"entidad": "la puerta de garaje", "pasa_a": "abierta",
                                  "texto": "Tómese la pastilla", **k})


# ── La frase real, de punta a punta ─────────────────────────────────────────

def test_la_frase_real(casa):
    r = _pastilla()
    assert r["ok"] is True and r["entidad"] == PUERTA      # ni el relé, ni la pila
    assert r["frase"].startswith("Hecho. Cuando se abra la puerta de garaje, le aviso al móvil: "
                                 "«Tómese la pastilla». Una sola vez, hasta el ")
    assert casa.pasa() is True and not casa.avisos
    casa.pon(PUERTA, "on")
    casa.pasa(0.2)
    assert len(casa.avisos) == 1 and len(casa.entregados) == 1
    assert casa.avisos[0].startswith("🏠 Tómese la pastilla. Se ha abierto la puerta de garaje, a las ")


def test_llega_al_telefono_y_se_elige_con_su_frase(client, monkeypatch, casa):
    assert "casa_cuando" in main._MCP_SERVIDOR_ACCIONES
    ficha = next(t for t in main._mcp_servidor_tools_list(sin_shell=True) if t["name"] == "casa_cuando")
    assert "Según se abra la puerta de garaje, recuérdame que tome la pastilla" in ficha["description"]
    assert ficha["inputSchema"]["required"] == ["entidad"]
    # Y por el mismo camino que la llamada, sin botón ni confirmación de por medio.
    monkeypatch.setattr(main, "JARVIS_MCP_TELEFONO_TOKEN", "tel-token")
    cab = {"X-Auth-Token": "tel-token"}
    ini = client.post("/mcp/telefono", headers=cab, json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    cab["Mcp-Session-Id"] = ini.headers["mcp-session-id"]
    r = client.post("/mcp/telefono", headers=cab, json={
        "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "casa_cuando", "arguments": {
            "entidad": "puerta de garaje", "pasa_a": "abra", "texto": "Tómese la pastilla"}}}).json()
    assert json.loads(r["result"]["content"][0]["text"])["ok"] is True
    assert len(casa.tabla.filas) == 1


def test_sin_ha_en_directo_ni_se_anuncia():
    assert main._JARVIS_HERRAMIENTAS["casa_cuando"]["requiere_ha_directo"] is True
    assert main._j_casa_cuando("la puerta", "abierta")["ok"] is False


# ── Una vez es una vez ──────────────────────────────────────────────────────

def test_salta_una_sola_vez_y_se_borra(casa):
    _pastilla()
    casa.pasa()
    for estado in ("on", "off", "on", "off"):
        casa.pon(PUERTA, estado)
        casa.pasa(400)
    assert len(casa.avisos) == 1
    assert casa.tabla.filas == {} and casa.pasa() is False


def test_si_no_se_puede_borrar_tampoco_repite(casa):
    _pastilla()
    casa.pasa()
    casa.tabla.cae = True
    casa.pon(PUERTA, "on")
    casa.pasa()
    casa.pon(PUERTA, "off")
    casa.pasa(400)
    casa.pon(PUERTA, "on")
    casa.pasa(400)
    assert len(casa.avisos) == 1
    casa.tabla.cae = False
    casa.pasa(400)
    assert casa.tabla.filas == {}


def test_siempre_vuelve_a_saltar_con_su_pausa(casa):
    r = _pastilla(veces="siempre")
    assert r["hasta"] == "sin fecha" and "Cada vez." in r["frase"]
    casa.pasa()
    for espera in (10, 10, 600, 600):       # rebota enseguida; luego, de verdad
        casa.pon(PUERTA, "on")
        casa.pasa(espera)
        casa.pon(PUERTA, "off")
        casa.pasa(espera)
    assert len(casa.avisos) == 2 and len(casa.tabla.filas) == 1


def test_si_ya_estaba_abierta_espera_a_la_siguiente(casa):
    casa.pon(PUERTA, "on")
    r = _pastilla()
    assert "ya está así" in r["frase"]
    casa.pasa()
    casa.pasa()
    assert not casa.avisos
    casa.pon(PUERTA, "off")
    casa.pasa()
    casa.pon(PUERTA, "on")
    casa.pasa()
    assert len(casa.avisos) == 1


def test_un_sensor_que_se_reconecta_no_ha_abierto_nada(casa):
    casa.pon(PUERTA, "on")
    _pastilla()
    casa.pasa()
    for estado in ("unavailable", "on", "unknown", "on"):   # HA reiniciado con la puerta abierta
        casa.pon(PUERTA, estado)
        casa.pasa(20)
    assert not casa.avisos and len(casa.tabla.filas) == 1


def test_pedida_con_el_sensor_sin_senal_no_salta_por_lo_de_antes(casa):
    """La puerta se abrió hace dos días. Pedida con el sensor caído, al volver cerrada
    contaba aquella apertura (y mandaba la orden a la casa si era de hace un momento)."""
    casa.pon(PUERTA, "unavailable")
    assert "no da señal" in _pastilla()["frase"]
    casa.pasa(60)
    casa.pon(PUERTA, "off")
    casa.pasa(60)
    assert not casa.avisos and len(casa.tabla.filas) == 1
    casa.pon(PUERTA, "on")
    casa.pasa(60)
    assert len(casa.avisos) == 1


def test_pedida_sin_senal_y_vuelve_ya_abierta_espera_a_la_siguiente(casa, monkeypatch):
    casa.pon(PUERTA, "unavailable")
    _pastilla()
    casa.pasa(60)
    casa.pon(PUERTA, "on")
    casa.pasa(60)
    _reiniciar(monkeypatch)
    casa.pasa(60)
    assert not casa.avisos
    casa.pon(PUERTA, "off")
    casa.pasa(60)
    casa.pon(PUERTA, "on")
    casa.pasa(60)
    assert len(casa.avisos) == 1


def test_lleva_un_rato_abierta_pedida_sin_senal_cuenta_desde_que_vuelve(casa):
    casa.pon(PUERTA, "unavailable")
    _pastilla(minutos=10)
    casa.pasa(60)
    casa.pon(PUERTA, "on")
    casa.pasa(300)
    assert not casa.avisos
    casa.pasa(301)
    assert len(casa.avisos) == 1


def test_abrir_y_cerrar_entre_dos_miradas_tambien_cuenta(casa):
    _pastilla()
    casa.pasa()
    casa.t += 1
    casa.pon(PUERTA, "on")
    casa.t += 1
    casa.pon(PUERTA, "off")
    casa.pasa(1)                 # el histórico de HA aún no lo tiene: se espera
    assert not casa.avisos
    casa.pasa(10)
    assert len(casa.avisos) == 1


# ── Caducidad ───────────────────────────────────────────────────────────────

def test_caduca_sin_avisar_y_se_quita(casa):
    _pastilla(horas=1)
    assert casa.pasa(1800) is True
    assert casa.pasa(1900) is False
    casa.pon(PUERTA, "on")
    assert casa.pasa() is False
    assert not casa.avisos and casa.tabla.filas == {}


def test_la_de_una_vez_dura_una_semana_y_no_mas_de_un_ano(casa):
    _pastilla()
    assert next(iter(casa.tabla.filas.values()))["parametros"]["hasta"] == int(casa.t + 7 * 86400)
    _pastilla(horas=10 ** 6)
    assert next(iter(casa.tabla.filas.values()))["parametros"]["hasta"] == int(casa.t + 365 * 86400)


# ── El backend se reinicia a medias ─────────────────────────────────────────

def test_reinicio_con_la_puerta_abierta_mientras_tanto(casa, monkeypatch):
    _pastilla()
    casa.pasa()
    casa.t += 30
    casa.pon(PUERTA, "on")
    casa.t += 30
    casa.pon(PUERTA, "off")       # se abrió y se cerró con el backend caído
    _reiniciar(monkeypatch)
    casa.pasa(30)
    assert len(casa.avisos) == 1 and casa.tabla.filas == {}
    _reiniciar(monkeypatch)
    casa.pasa(30)
    assert len(casa.avisos) == 1


def test_reinicio_sin_que_pase_nada_no_dispara(casa, monkeypatch):
    casa.pon(PUERTA, "on")
    _pastilla()
    _reiniciar(monkeypatch)
    casa.pasa(60)
    casa.pon(PUERTA, "off")
    casa.pasa(60)
    _reiniciar(monkeypatch)
    casa.pasa(60)
    assert not casa.avisos
    casa.pon(PUERTA, "on")
    casa.pasa(60)
    assert len(casa.avisos) == 1


def test_enterarse_tarde_avisa_pero_no_mueve_la_casa(casa, monkeypatch):
    main._j_casa_cuando("la puerta del garaje", "abierta", servicio="light.turn_on",
                        entidad_orden="light.salon")
    casa.pasa()
    casa.t += 60
    casa.pon(PUERTA, "on")
    _reiniciar(monkeypatch)
    casa.pasa(3 * 3600)
    assert casa.ordenes == [] and "Me he enterado tarde" in casa.avisos[0]


def test_quitarla_y_volver_a_pedirla_no_borra_la_nueva(casa):
    _pastilla()
    casa.pasa()
    clave = next(iter(casa.tabla.filas))
    viejo = casa.tabla.filas[clave]["parametros"]["desde"]
    casa.t += 5
    _pastilla()
    main._casa_cuando_borrar(clave, viejo)
    assert clave in casa.tabla.filas


# ── Números, ratos, tele y lavadora ─────────────────────────────────────────

def test_temperatura_de_una_zona(casa):
    r = main._j_casa_cuando("la temperatura del salón", baja_de=19, hacer="llamar")
    assert r["ok"] is True and r["entidad"] == "climate.salon"
    casa.pasa()
    casa.pon("climate.salon", "auto", current_temperature=18.5)
    casa.pasa()
    assert casa.llamadas and "ha bajado de 19 °C (está en 18,5)" in casa.llamadas[0]
    assert not casa.avisos


def test_la_lavadora_por_consumo_tiene_que_volver_a_bajar(casa):
    lav = "sensor.enchufe_lavadora_potencia"
    r = main._j_casa_cuando("enchufe de la lavadora", baja_de=5, minutos=3, texto="Tienda la ropa")
    assert r["entidad"] == lav and "ya está así" in r["frase"]
    for vatios, espera in (("0.4", 600), ("400", 60), ("2", 60), ("300", 60), ("1", 60)):
        casa.pon(lav, vatios)
        casa.pasa(espera)
        assert not casa.avisos
    casa.pasa(130)
    assert len(casa.avisos) == 1 and "lleva así 3 min" in casa.avisos[0]


def test_cuando_acabe_la_lavadora(casa):
    casa.pasado["sensor.lavadora"].insert(0, (casa.t - 90000, "program_ended"))
    r = main._j_casa_cuando("la lavadora", "terminada")
    assert r["entidad"] == "sensor.lavadora" and "Cuando la lavadora termine" in r["frase"]
    casa.pasa()
    casa.pon("sensor.lavadora", "program_ended")
    casa.pasa()
    assert "La lavadora ha terminado" in casa.avisos[0]


def test_lleva_diez_minutos_abierta_cuenta_lo_que_ya_lleva(casa):
    casa.pon(PUERTA, "on")
    casa.t += 300
    _pastilla(minutos=10)
    casa.pasa(200)
    assert not casa.avisos
    casa.pasa(150)
    assert len(casa.avisos) == 1


def test_la_tele_enciende_y_manda_la_orden_con_sus_datos(casa):
    r = main._j_casa_cuando("la tele del salón", "encendida", servicio="light.turn_on",
                            entidad_orden="light.salon", datos={"brightness_pct": 20, "entity_id": "x"})
    assert r["ok"] is True and r["entidad"] == "media_player.tv_salon" and r["hacer"] == "casa"
    casa.pasa()
    casa.pon("media_player.tv_salon", "playing")
    casa.pasa()
    assert casa.ordenes == [("light.turn_on", "light.salon", {"brightness_pct": 20})]
    assert "He mandado light.turn_on a light.salon" in casa.avisos[0]


# ── Lo que no se deja puesto ────────────────────────────────────────────────

@pytest.mark.parametrize("servicio,entidad", [
    ("script.turn_on", "script.abrir_puerta_garaje"), ("cover.open_cover", "cover.persiana"),
    ("lock.unlock", "lock.entrada"), ("alarm_control_panel.alarm_disarm", "alarm_control_panel.casa"),
    ("homeassistant.toggle", "cover.persiana"), ("homeassistant.restart", "light.salon"),
    ("light.turn_on", "switch.fuente"), ("light.turn_on", "light.no_existe")])
def test_accion_prohibida_o_imposible(casa, servicio, entidad):
    r = main._j_casa_cuando("la puerta del garaje", "abierta", servicio=servicio, entidad_orden=entidad)
    assert r["ok"] is False and casa.tabla.filas == {}


def test_lo_que_se_volvio_delicado_no_se_hace_al_saltar(casa, monkeypatch):
    main._j_casa_cuando("la puerta del garaje", "abierta", servicio="light.turn_on",
                        entidad_orden="light.salon")
    casa.pasa()
    monkeypatch.setattr(main, "_casa_pide_confirmar", lambda a: True)
    casa.pon(PUERTA, "on")
    casa.pasa()
    assert casa.ordenes == [] and "No he podido mandar" in casa.avisos[0]


def test_entidad_desconocida_familia_y_altavoces(casa):
    for nombre in ("la puerta del trastero", "binary_sensor.inventada", "el iphone",
                   "sensor.iphone_de_alguien_bateria", "media_player.eco_salon", ""):
        r = main._j_casa_cuando(nombre, "encendida")
        assert r["ok"] is False and "No encuentro" in r["motivo"], nombre
    assert casa.tabla.filas == {}


def test_existe_pero_no_puede_estar_asi(casa):
    r = main._j_casa_cuando("la lavadora", "abierta")
    assert r["ok"] is False
    assert {"off", "in_use", "program_ended"} <= {
        e for c in r["candidatos"] for e in c.get("estados_posibles", [])}


def test_varias_que_encajan_devuelve_candidatos(casa):
    casa.pon("light.mesa_uno", "off", "Lámpara mesa uno")
    casa.pon("light.mesa_dos", "off", "Lámpara mesa dos")
    r = main._j_casa_cuando("lámpara de la mesa", "encendida")
    assert r["ok"] is False and len(r["candidatos"]) == 2
    assert main._j_casa_cuando("light.mesa_dos", "encendida")["ok"] is True


@pytest.mark.parametrize("k", [{}, {"pasa_a": "abierta", "supera": 3}, {"supera": 1, "baja_de": 2}])
def test_una_condicion_y_solo_una(casa, k):
    assert "UNA condición" in main._j_casa_cuando("la puerta del garaje", **k)["motivo"]


def test_el_tope_de_reglas(casa):
    for i in range(main.REGLAS_USUARIO_MAX):
        casa.tabla.filas[f"r{i}"] = {"clave": f"r{i}", "plantilla": "dia_semana", "activa": True,
                                     "parametros": {}}
    assert "el máximo" in _pastilla()["motivo"]


# ── Un sensor que no informa ────────────────────────────────────────────────

def test_el_sensor_mudo_no_se_arma_y_ofrece_otra_senal(casa):
    casa.pasado[PUERTA] = [(casa.t - 86400 * d, "off") for d in range(1, 10)]
    r = _pastilla()
    assert r["ok"] is False and r["no_informa"] is True and casa.tabla.filas == {}
    assert "ni una vez en 14 días" in r["motivo"]
    assert any("recordarme_en_un_lugar" in s for s in r["otras_senales"])
    # Con otra puerta del garaje que sí informa, esa.
    casa.pon("cover.garaje_grande", "closed", "Portón")
    casa.pasado["cover.garaje_grande"] = [(casa.t - 5000, "open"), (casa.t - 4000, "closed")]
    assert _pastilla(entidad=PUERTA)["sensores_que_si_informan"] == [
        {"id": "cover.garaje_grande", "nombre": "Portón"}]
    # Y si aun así la quiere, se pone, avisando.
    r = _pastilla(entidad=PUERTA, aunque_no_informe=True)
    assert r["ok"] is True and "ni una vez" in r["frase"]


def test_un_detector_que_nunca_salta_si_se_arma(casa):
    casa.pon("binary_sensor.humo_cocina", "off", "Humo cocina", device_class="smoke")
    r = main._j_casa_cuando("humo de la cocina", "on", hacer="llamar")
    assert r["ok"] is True and "ni una vez" in r["frase"]


def test_sin_historico_se_arma_igual_y_la_pila_baja_se_dice(casa, monkeypatch):
    monkeypatch.setattr(main, "_casa_cuando_historia", lambda e, d: None)
    casa.pon("sensor.garaje_puerta_bateria", "12")
    r = _pastilla()
    assert r["ok"] is True and "le queda un 12 %" in r["frase"]


# ── Convivencia con las demás reglas ────────────────────────────────────────

def test_se_ve_en_mis_reglas_y_se_quita(casa):
    clave = _pastilla()["clave"]
    regla = main._j_mis_reglas()["reglas"][0]
    assert regla["clave"] == clave and "marca" not in regla["parametros"]
    assert regla["parametros"]["que_es"].startswith("Cuando se abra la puerta de garaje")
    casa.pasa()
    assert main._j_quitar_regla(clave)["ok"] is True
    casa.pon(PUERTA, "on")
    assert casa.pasa() is False and not casa.avisos


def test_dos_recordatorios_en_la_misma_puerta_y_ninguno_repetido(casa):
    a, b, c = _pastilla(), _pastilla(texto="Saque la basura"), _pastilla()
    assert a["clave"] == c["clave"] != b["clave"] and len(casa.tabla.filas) == 2
    casa.pasa()
    casa.pon(PUERTA, "on")
    casa.pasa()
    assert len(casa.avisos) == 2


def test_no_se_crea_con_proponer_regla(casa):
    assert main._j_proponer_regla("x", "casa", {"entidad": PUERTA})["ok"] is False


def test_una_orden_rota_no_se_lleva_a_las_demas(casa):
    for clave, extra in (("rota", {"cond": {"tipo": "estado"}}),
                         ("rota2", {"marca": {"cumple": False},
                                    "cond": {"tipo": "estado", "estados": ["on"]}})):
        casa.tabla.filas[clave] = {"clave": clave, "activa": True, "plantilla": "casa", "parametros": {
            "entidad": PUERTA, "desde": 1, "hasta": 0, "hacer": "avisar", **extra}}
    _pastilla()
    casa.pasa()
    casa.pon(PUERTA, "on")
    casa.pasa()
    assert any("Tómese la pastilla" in a for a in casa.avisos)


def test_con_supabase_caido_el_aviso_sale_directo(casa, monkeypatch):
    directos = []
    monkeypatch.setattr(main, "_apuntar_aviso", lambda *a, **k: False)
    monkeypatch.setattr(main, "_acusar_recibo", lambda t, x, **k: directos.append(x))
    _pastilla()
    casa.pasa()
    casa.pon(PUERTA, "on")
    casa.pasa()
    assert directos and directos[0].startswith("Tómese la pastilla")


# ── Lo ajeno no crea órdenes ────────────────────────────────────────────────

def test_lo_ajeno_no_crea_ordenes():
    pide = main._AJENO_SI_LO_PIDES["casa_cuando"]
    for suya in (FRASE_REAL, "cuando acabe la lavadora avísame", "si el salón baja de 19 grados llámame",
                 "cada vez que se encienda la tele apaga la luz"):
        assert pide.search(main._sin_acentos(suya)), suya
        assert main._ajeno_bloquea("casa_cuando", {"whatsapp_leer"}, False, main._ajeno_pedidas(suya)) is None
    for otra in ("léeme el mensaje de Erik", "cuando puedas dime qué pone", "qué me ha escrito"):
        assert main._ajeno_bloquea("casa_cuando", {"whatsapp_leer"}, False, main._ajeno_pedidas(otra))
    assert "casa_cuando" not in main._MISION_HACER and "casa_cuando" not in main._TRAS_AJENO_SE_PUEDE


# ── El hilo y el timbre ─────────────────────────────────────────────────────

class _Ws:
    def __init__(self, *mensajes):
        self.mensajes, self.mandado, self.cerrado = list(mensajes), [], False

    def recv(self, timeout=None):
        if not self.mensajes:
            raise TimeoutError
        return json.dumps(self.mensajes.pop(0))

    def send(self, texto):
        self.mandado.append(json.loads(texto))

    def close(self):
        self.cerrado = True


def test_el_timbre_se_suscribe_a_lo_suyo_y_suena():
    ws, urls = _Ws({"type": "auth_required"}, {"type": "auth_ok"}, {"type": "result"}, {"type": "event"},
                   {"type": "event"}), []
    t = cc.Timbre("http://ha.test:8123", "secreto", lambda url, **k: urls.append(url) or ws, lambda s: None)
    assert t.esperar((PUERTA,), 5) is True
    assert urls == ["ws://ha.test:8123/api/websocket"]      # el token, nunca en la URL
    assert ws.mandado[1] == {"id": 1, "type": "subscribe_entities", "entity_ids": [PUERTA]}
    assert ws.mensajes == [] and t.esperar((PUERTA,), 5) is False and len(urls) == 1


def test_con_el_token_rechazado_no_insiste(caplog):
    veces = []
    t = cc.Timbre("http://ha.test", "secreto", lambda url, **k: veces.append(1) or _Ws(
        {"type": "auth_required"}, {"type": "auth_invalid"}), lambda s: None)
    for _ in range(5):
        assert t.esperar((PUERTA,), 0.01) is False
    assert len(veces) == 1 and "secreto" not in caplog.text


def test_el_bucle_aguanta_a_ha_caido_y_acaba_sin_ordenes(casa, caplog):
    _pastilla()
    esperas = []

    class Reloj:
        def esperar(self, entidades, segundos):
            esperas.append(segundos)
            casa.t += segundos
            if len(esperas) == 4:
                casa.cae = False
                casa.pon(PUERTA, "on")

        def cerrar(self):
            esperas.append("cerrado")
    casa.cae = True
    cc.bucle(main._casa_cuando_vigia, Reloj(), 5)
    assert esperas[:4] == [10, 20, 40, 60] and esperas[-1] == "cerrado"
    assert len(casa.avisos) == 1
    assert caplog.text.count("no se pudo mirar la casa") == 1


def test_el_tick_lo_levanta_y_sin_ordenes_no(monkeypatch):
    lanzados = []

    class Hilo:
        def __init__(self, target=None, **k):
            lanzados.append(k.get("name"))

        def start(self):
            pass
    monkeypatch.setattr(main.threading, "Thread", Hilo)
    monkeypatch.setattr(main, "_casa_cuando_corriendo", False)
    main._casa_cuando_lanzar()
    assert lanzados == []                       # sin HA en directo
    monkeypatch.setattr(main, "HA_URL", "http://ha.test")
    monkeypatch.setattr(main, "HA_TOKEN", "t")
    monkeypatch.setattr(main, "_casa_cuando_cache", {"hasta": time.time() + 60, "reglas": []})
    main._casa_cuando_lanzar()
    assert lanzados == []                       # se sabe que no hay ninguna
    monkeypatch.setattr(main, "_casa_cuando_cache", {"hasta": 0.0, "reglas": None})
    main._casa_cuando_lanzar()
    main._casa_cuando_lanzar()
    assert lanzados == ["casa-cuando"]          # y nunca dos


@pytest.mark.parametrize("dicho,espera", [
    ("se abra", "abierto"), ("abierta", "abierto"), ("se cierre", "cerrado"), ("desbloqueada", "abierto"),
    ("bloqueada", "cerrado"), ("encendida", "encendido"), ("se apague", "apagado"), ("acabe", "terminado"),
    ("sin movimiento", "vacio"), ("movimiento", "presencia"), ("en marcha", "marcha"), ("verde", "")])
def test_sentidos(dicho, espera):
    assert cc.sentido(dicho) == espera


def test_lo_de_ayer_se_dice_bien():
    cond = {"tipo": "estado", "estados": ["on"], "sentido": "abierto"}
    assert cc.suceso_hablado(cond, "la puerta", "12:15") == "Se ha abierto la puerta, a las 12:15"
    assert cc.suceso_hablado(cond, "la puerta", "ayer a las 23:50") == "Se ha abierto la puerta, ayer a las 23:50"


def test_cifras():
    assert [cc.cifra(n) for n in (19, 18.5, 1234567, 0.004, 100)] == ["19", "18,5", "1234567", "0", "100"]
    assert cc.numero("nan") is None and cc.numero("21,5") == 21.5 and cc.numero(None) is None
