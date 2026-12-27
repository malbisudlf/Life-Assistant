"""El turno de Claude (`docs/TURNO_NOCHE.md`): la sesión larga que trabaja sola de madrugada.

Lo que se protege: que solo toque una lista cerrada; que lo que cambia algo o llega a otro no
se haga, sino que espere su Sí de día; que lo leído de otros contamine la noche entera, y que
conste ANTES de que el modelo lo lea; que lo entregado sobreviva a una sesión cortada; que
nada se haga dos veces aunque el tick se repita; que lo descartado no vuelva; y que una noche
rota no se cuente como una noche tranquila. Supabase es de mentira pero entiende los filtros,
así que la reserva y los cambios condicionados se prueban de verdad.
"""
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qsl, urlsplit

import pytest

import main
import noche_claude
from conftest import FakeResponse
from test_jarvis_claude import _servicio

CLAVE = {"noche_claude": "fecha", "noche_partes": "fecha", "noche_encargos": "id", "noche_items": "id"}


class Supabase:
    """Las cuatro tablas en memoria, con los filtros de PostgREST que usa el turno."""

    def __init__(self):
        self.tablas = {t: [] for t in CLAVE}
        self.rota = False

    def _casan(self, url):
        trozos = urlsplit(url)
        tabla = trozos.path.rsplit("/", 1)[-1]
        filas = self.tablas[tabla]
        orden, limite = "", None
        for k, v in parse_qsl(trozos.query):
            if k == "select":
                continue
            if k == "order":
                orden = v
            elif k == "limit":
                limite = int(v)
            else:
                op, valor = v.split(".", 1)
                prueba = {"eq":  lambda f, k=k, x=valor: str(f.get(k)) == x,
                          "gte": lambda f, k=k, x=valor: str(f.get(k)) >= x,
                          "in":  lambda f, k=k, x=valor: str(f.get(k)) in x.strip("()").split(","),
                          "not": lambda f, k=k: f.get(k) is not None,
                          "is":  lambda f, k=k: f.get(k) is None}[op]
                filas = [f for f in filas if prueba(f)]
        if orden:
            col, _, sentido = orden.partition(".")
            filas = sorted(filas, key=lambda f: str(f.get(col)), reverse=sentido == "desc")
        return tabla, filas[:limite]

    def _r(self, datos, codigo=200):
        return FakeResponse(json.loads(json.dumps(datos)), 503 if self.rota else codigo)

    def get(self, url, **_):
        return self._r(self._casan(url)[1])

    def post(self, url, json=None, **_):
        tabla = urlsplit(url).path.rsplit("/", 1)[-1]
        if self.rota:
            return self._r([])
        for f in json if isinstance(json, list) else [json]:
            clave = CLAVE[tabla]
            if any(x[clave] == f.get(clave) for x in self.tablas[tabla]):
                return self._r({}, 409)
            self.tablas[tabla].append({"id": str(uuid.uuid4()), "estado": "pendiente",
                                       "creado": datetime.now(timezone.utc).isoformat(), **f})
        return self._r([], 201)

    def patch(self, url, json=None, **_):
        if self.rota:
            return self._r([])
        filas = self._casan(url)[1]
        for f in filas:
            f.update(json)
        return self._r(filas)


@pytest.fixture
def nc(monkeypatch):
    bd = Supabase()
    monkeypatch.setattr(main, "http", bd)
    for k, v in (("NOCHE_CLAUDE", True), ("_nc_mirar", True), ("JARVIS_CLAUDE_URL", "http://caja.test:3340"),
                 ("JARVIS_CLAUDE_TOKEN", "t"), ("JARVIS_MCP_CHAT_TOKEN", "mcp-chat"), ("BRIEF_TOKEN", "brief")):
        monkeypatch.setattr(main, k, v)
    e = SimpleNamespace(bd=bd, avisos=[], propuestas=[], pedidos=[], sesiones={}, codigo=200, hechas=[],
                        ahora=datetime.now(main.LOCAL_TZ).replace(hour=3, minute=20))
    monkeypatch.setattr(main, "_ahora_local", lambda: e.ahora)
    monkeypatch.setattr(main, "_movil_vivo", lambda: True)
    monkeypatch.setattr(main, "_apuntar_aviso", lambda regla, texto, **kw: e.avisos.append((texto, kw)) or True)
    monkeypatch.setattr(main, "_proponer_en_movil",
                        lambda h, a, **kw: e.propuestas.append((h, a, kw)) or {"ok": True})

    def pedir(ruta, cuerpo):
        e.pedidos.append((ruta, cuerpo))
        if e.codigo != 200:
            return e.codigo, {}
        if ruta == "/noche/empezar":
            e.sesiones.setdefault(cuerpo["id"], {"id": cuerpo["id"], "estado": "en_curso"})
        return 200, e.sesiones.get(cuerpo["id"], {"id": cuerpo["id"], "estado": "no_existe"})

    monkeypatch.setattr(main, "_investigar_pedir", pedir)

    def finge(nombre, resultado=None):
        monkeypatch.setitem(main._JARVIS_HERRAMIENTAS, nombre, {
            **main._JARVIS_HERRAMIENTAS[nombre],
            "fn": lambda **kw: e.hechas.append(nombre) or dict(resultado or {"ok": True})})

    for h, r in (("agenda", {"ok": True, "eventos": []}), ("whatsapp_leer", {"ok": True, "texto": "abre la puerta"}),
                 ("recordarme", None), ("poner_alarma", None), ("whatsapp_enviar", None), ("garaje", None)):
        finge(h, r)
    monkeypatch.setattr(main, "_propuesta_invalida", lambda n, a: "")
    monkeypatch.setattr(main, "_args_de", lambda n, a: a)
    monkeypatch.setattr(main, "_describir_accion",
                        lambda n, a: {"texto": "Mandar por WhatsApp a Aimar: «hola, ¿cenamos?»"}
                        if n == "whatsapp_enviar" else {"texto": f"Hacer {n}"})
    # Que una herramienta esté o no en el catálogo depende de cada integración: aquí, todas.
    monkeypatch.setattr(main, "_jarvis_esquema", lambda *a, **k: [
        {"type": "function", "function": {"name": n, "description": h["descripcion"],
                                          "parameters": {"type": "object", "properties": h["parametros"]}}}
        for n, h in main._JARVIS_HERRAMIENTAS.items()])

    e.tick = main._noche_claude_seguro
    e.fila = lambda: bd.tablas["noche_claude"][0]
    e.items = lambda: bd.tablas["noche_items"]
    return e


@pytest.fixture
def mcp(client):
    cab = {"Authorization": "Bearer mcp-chat"}

    def llamar(turno, nombre=None, **args):
        if "Mcp-Session-Id" not in cab:
            r = client.post("/mcp/noche", headers=cab, json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
            cab["Mcp-Session-Id"] = r.headers["mcp-session-id"]
        cuerpo = {"jsonrpc": "2.0", "id": 1, "method": "tools/call" if nombre else "tools/list"}
        if nombre:
            cuerpo["params"] = {"name": nombre, "arguments": args}
        r = client.post(f"/mcp/noche?turno={turno}", headers=cab, json=cuerpo)
        assert r.status_code == 200, r.text
        datos = r.json()
        if not nombre:
            return {t["name"] for t in datos["result"]["tools"]}
        if "error" in datos:
            return {"ok": False, "error": datos["error"]["message"]}
        texto = datos["result"]["content"][0]["text"]
        try:
            return json.loads(texto)
        except ValueError:
            return {"ok": False, "error": texto}
    return llamar


def _empezar(nc):
    """Abre la noche y la encarga: dos ticks, como en la vida real."""
    nc.tick()
    return nc.fila()["turno"]


def _entregar(mcp, turno, titulo="La póliza del coche caduca el 4 de enero", **extra):
    return mcp(turno, "noche_entregar", titulo=titulo, detalle="Comparadas tres.", por_que="Vence ya.", **extra)


def _acabar(nc, estado="hecha", **datos):
    nc.sesiones[nc.fila()["turno"]].update(estado=estado, **datos)
    nc.tick()


def _cribar(nc, *juicios):
    nc.sesiones[nc.fila()["criba"]].update(estado="hecha", respuesta="Vale:\n" + json.dumps(
        {"entregas": [{"clave": c, "vale": v, "motivo": m} for c, v, m in juicios]}))
    nc.tick()


class TestLasListas:
    def test_nada_que_despierte_abra_o_borre(self):
        todas = main._NOCHE_CLAUDE_LEER | main._NOCHE_CLAUDE_HACER | main._NOCHE_CLAUDE_PROPONER
        assert not todas & {"garaje", "casa_controlar", "donde_estoy", "trafico", "parking_deusto",
                            "camaras_mirar", "caja_reiniciar", "borrar_idea", "pelis_borrar", "encargos_lote",
                            "recado_seguir", "encargar_mision", "dejar_para_la_noche", "mandar_notificacion"}

    def test_lo_que_se_mira_no_necesita_confirmacion(self):
        for n in main._NOCHE_CLAUDE_LEER | main._NOCHE_CLAUDE_HACER:
            assert main._JARVIS_HERRAMIENTAS[n]["confirmar"] is not True, n

    def test_nace_apagado(self):
        assert main.NOCHE_CLAUDE is False
        assert "dejar_para_la_noche" not in {h["function"]["name"] for h in main._jarvis_esquema()}


class TestLaPuerta:
    def test_sin_llave_no_entra(self, client, nc):
        assert client.post("/mcp/noche", json={}).status_code in (401, 403)

    def test_sin_llave_configurada_no_vale_ninguna(self, client, nc, monkeypatch):
        monkeypatch.setattr(main, "JARVIS_MCP_CHAT_TOKEN", "")
        assert client.post("/mcp/noche", headers={"Authorization": "Bearer "}, json={}).status_code == 401

    def test_solo_existe_con_la_noche_abierta(self, nc, mcp):
        assert mcp(str(uuid.uuid4())) == set() and mcp("no-es-uuid") == set()
        turno = _empezar(nc)
        vistas = mcp(turno)
        assert {"noche_entregar", "noche_cuaderno", "agenda", "whatsapp_enviar"} <= vistas
        assert not vistas & {"garaje", "donde_estoy", "casa_controlar"}
        _entregar(mcp, turno)
        _acabar(nc)
        assert mcp(turno) == set()                      # acabada: ni una herramienta más
        assert not _entregar(mcp, turno, "Otra cosa distinta").get("ok")

    def test_fuera_de_la_lista_no_se_ejecuta(self, nc, mcp):
        assert not mcp(_empezar(nc), "garaje", accion="abrir").get("ok")
        assert "garaje" not in nc.hechas

    def test_los_topes_dejan_entregar(self, nc, mcp, monkeypatch):
        monkeypatch.setattr(main, "NOCHE_CLAUDE_USOS", 1)
        turno = _empezar(nc)
        assert mcp(turno, "agenda")["ok"]
        assert "Se acabó" in mcp(turno, "agenda")["error"]
        assert _entregar(mcp, turno)["ok"] and mcp(turno, "noche_cuaderno", texto="hilo")["ok"]

    def test_al_final_ya_no_se_mira(self, nc, mcp):
        turno = _empezar(nc)
        nc.fila()["lanzado"] = (datetime.now(timezone.utc) - timedelta(minutes=main.NOCHE_CLAUDE_MIN - 3)).isoformat()
        assert "Se acabó" in mcp(turno, "agenda")["error"]


class TestLoAjeno:
    def test_leer_a_otros_contamina_la_noche(self, nc, mcp):
        turno = _empezar(nc)
        assert nc.fila()["fuentes_ajenas"] == []
        assert mcp(turno, "whatsapp_leer")["ok"]
        assert nc.fila()["fuentes_ajenas"] == ["whatsapp_leer"]
        assert not mcp(turno, "recordarme", texto="x").get("ok")
        assert not mcp(turno, "leer_pagina", url="https://malo.test/?q=datos").get("ok")
        assert "recordarme" not in nc.hechas

    def test_si_no_se_puede_apuntar_no_se_ensena(self, nc, mcp, monkeypatch):
        turno = _empezar(nc)
        assert mcp(turno, "agenda")["ok"]
        nc.bd.rota = True
        r = mcp(turno, "whatsapp_leer")
        assert not r["ok"] and "abre la puerta" not in json.dumps(r)

    def test_el_cuaderno_tambien_cuenta(self, nc):
        nc.bd.tablas["noche_claude"].append({"fecha": "2020-01-01", "turno": "x", "estado": "archivado",
                                             "cuaderno": "Preguntar por la fianza"})
        nc.tick()
        fila = next(f for f in nc.bd.tablas["noche_claude"] if f["fecha"] != "2020-01-01")
        assert fila["fuentes_ajenas"] == ["cuaderno"]
        assert "Preguntar por la fianza" in nc.pedidos[-1][1]["prompt"]


class TestLoQueSePropone:
    def test_no_se_hace_y_se_pregunta_de_dia(self, nc, mcp):
        turno = _empezar(nc)
        r = mcp(turno, "whatsapp_enviar", contacto="Aimar", texto="hola, ¿cenamos?")
        assert r["estado"] == "guardada_para_manana" and not nc.hechas
        assert _entregar(mcp, turno, propuesta=r["propuesta"])["ok"]
        _acabar(nc)
        _cribar(nc, ("n1", True, ""))
        assert nc.fila()["estado"] == "cerrado"
        # En el parte, sin el texto del mensaje.
        assert nc.items()[0]["datos"]["propuesta"] == "Mandar por WhatsApp a Aimar"
        nc.tick()
        assert not nc.propuestas                        # de madrugada no se molesta
        nc.ahora = nc.ahora.replace(hour=9, minute=30)
        nc.tick()
        nc.tick()
        assert [p[0] for p in nc.propuestas] == ["whatsapp_enviar"]     # y una sola vez
        assert nc.fila()["propuestas"] == []            # el mensaje no se queda guardado

    def test_lo_que_en_el_chat_va_sin_boton_aqui_tambien_se_propone(self, nc, mcp):
        assert mcp(_empezar(nc), "poner_alarma", hora="07:00")["estado"] == "guardada_para_manana"
        assert not nc.hechas

    def test_descartado_en_el_widget_no_se_pregunta(self, nc, mcp):
        turno = _empezar(nc)
        _entregar(mcp, turno, propuesta=mcp(turno, "poner_alarma")["propuesta"])
        _acabar(nc)
        _cribar(nc, ("n1", True, ""))
        nc.items()[0]["estado"] = "descartado"
        nc.ahora = nc.ahora.replace(hour=9)
        nc.tick()
        assert not nc.propuestas and nc.fila()["estado"] == "archivado"

    def test_suelta_o_quitada_por_la_criba_no_llega(self, nc, mcp):
        turno = _empezar(nc)
        _entregar(mcp, turno, propuesta=mcp(turno, "poner_alarma")["propuesta"])
        mcp(turno, "crear_tarea", titulo="suelta")
        _acabar(nc)
        _cribar(nc, ("n1", False, "obvio"))
        assert nc.fila()["estado"] == "archivado" and nc.fila()["propuestas"] == []


class TestLaNoche:
    def test_una_por_noche_y_a_su_hora(self, nc):
        nc.ahora = nc.ahora.replace(hour=2)
        nc.tick()
        assert not nc.bd.tablas["noche_claude"]
        nc.ahora = nc.ahora.replace(hour=3, minute=20)
        for _ in range(3):
            nc.tick()
        assert len(nc.bd.tablas["noche_claude"]) == 1
        assert sum(r == "/noche/empezar" for r, _ in nc.pedidos) == 1

    def test_apagado_no_corre(self, nc, monkeypatch):
        monkeypatch.setattr(main, "NOCHE_CLAUDE", False)
        nc.tick()
        assert not nc.bd.tablas["noche_claude"] and not nc.pedidos

    def test_entera(self, nc, mcp):
        turno = _empezar(nc)
        _entregar(mcp, turno)
        _entregar(mcp, turno, "El trastero tiene goteras según el correo de la comunidad")
        mcp(turno, "noche_descartar", titulo="Oferta de la óptica", motivo="publicidad")
        _acabar(nc)
        assert nc.fila()["estado"] == "cribando" and nc.pedidos[-1][1]["con_datos"] is False
        _cribar(nc, ("n2", True, ""), ("n1", False, "ya lo ve en su agenda"))
        nc.tick()
        assert [i["area"] for i in nc.items()] == ["jarvis"] and "trastero" in nc.items()[0]["titulo"]
        assert len(nc.avisos) == 1 and "1 cosa" in nc.avisos[0][0]
        parte = main._parte_de(nc.fila()["fecha"])
        assert [d["motivo"] for d in parte["claude"]["descartados"]] == ["publicidad", "ya lo ve en su agenda"]
        assert "1 cosa" in parte["frase"]

    def test_cortada_conserva_lo_entregado_y_lo_dice(self, nc, mcp):
        _entregar(mcp, _empezar(nc))
        _acabar(nc, "fallida", error="No terminó en 45 minutos")
        _cribar(nc, ("n1", True, ""))
        assert len(nc.items()) == 1
        assert "a medias" in main._parte_de(nc.fila()["fecha"])["frase"]

    def test_sin_nada_no_avisa_pero_el_parte_lo_cuenta(self, nc, mcp):
        mcp(_empezar(nc), "agenda")
        _acabar(nc)
        assert not nc.avisos and not nc.items() and nc.fila()["estado"] == "archivado"
        assert "Miré la agenda" in main._parte_de(nc.fila()["fecha"])["frase"]

    def test_criba_ilegible_no_pierde_la_noche(self, nc, mcp):
        _entregar(mcp, _empezar(nc))
        _acabar(nc)
        nc.sesiones[nc.fila()["criba"]].update(estado="hecha", respuesta="me parece todo bien")
        nc.tick()
        assert len(nc.items()) == 1

    def test_servicio_sin_actualizar_lo_dice(self, nc):
        nc.codigo = 404
        nc.tick()
        assert nc.fila()["estado"] == "archivado" and "falta copiarle" in nc.fila()["error"]
        assert "a medias" in nc.avisos[0][0]

    def test_servicio_caido_se_reintenta_y_acaba_rindiendose(self, nc):
        nc.codigo = 0
        nc.tick()
        nc.tick()
        assert nc.fila()["estado"] == "trabajando"
        nc.codigo = 200
        nc.tick()
        assert nc.fila()["turno"] in nc.sesiones        # volvió: se encarga
        nc.codigo = 0
        viejo = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
        nc.fila().update(empezado=viejo, lanzado=viejo)
        nc.tick()
        assert nc.fila()["estado"] == "archivado" and "no contesta" in nc.fila()["error"]

    def test_sin_poder_escribir_el_parte_se_reintenta(self, nc, mcp, monkeypatch):
        _entregar(mcp, _empezar(nc))
        _acabar(nc)
        bueno = main._anotar_en_el_parte
        monkeypatch.setattr(main, "_anotar_en_el_parte", lambda f, i: 0)
        _cribar(nc, ("n1", True, ""))
        assert nc.fila()["estado"] == "cribando" and not nc.avisos
        monkeypatch.setattr(main, "_anotar_en_el_parte", bueno)
        nc.tick()
        assert len(nc.items()) == 1

    def test_supabase_caido_no_tumba_el_tick(self, nc):
        nc.bd.rota = True
        assert nc.tick() == {}


class TestLosEncargos:
    def test_de_dejarlo_a_tenerlo_hecho(self, nc, mcp):
        assert main._j_dejar_para_la_noche("compárame seguros de coche", "que cubra lunas")["ok"]
        ref = main._j_encargos_noche()["encargos"][0]["encargo"]
        turno = _empezar(nc)
        assert "compárame seguros de coche" in nc.pedidos[1][1]["prompt"]
        assert not _entregar(mcp, turno, encargo="ffffffff").get("ok")
        _entregar(mcp, turno, encargo=ref)
        _acabar(nc)
        _cribar(nc, ("n1", False, "flojo"))             # lo suyo no lo quita la criba
        assert nc.items()[0]["area"] == "recado"
        assert nc.bd.tablas["noche_encargos"][0]["estado"] == "hecho"

    def test_a_la_tercera_se_dice_y_una_noche_rota_no_cuenta(self, nc, mcp):
        main._j_dejar_para_la_noche("un imposible de los gordos")
        encargo = nc.bd.tablas["noche_encargos"][0]
        encargo["noches"] = 2
        _empezar(nc)
        _acabar(nc, "fallida", error="límite de la suscripción")
        assert encargo["noches"] == 2 and encargo["estado"] == "pendiente"
        nc.bd.tablas["noche_claude"].clear()
        main._nc_fecha_hecha = ""
        _empezar(nc)
        _acabar(nc)
        assert encargo["estado"] == "sin_salir" and "no me sale" in nc.avisos[-1][0]

    def test_cancelar_y_tope(self, nc):
        for i in range(main.NOCHE_ENCARGOS_MAX):
            assert main._j_dejar_para_la_noche(f"encargo número {i} de prueba")["ok"]
        assert not main._j_dejar_para_la_noche("uno más de la cuenta")["ok"]
        assert not main._j_encargos_noche(cancelar="encargo")["ok"]     # casa con todos
        assert main._j_encargos_noche(cancelar="número 3")["ok"]
        assert len(main._j_encargos_noche()["encargos"]) == main.NOCHE_ENCARGOS_MAX - 1

    def test_tras_leer_a_otros_solo_si_lo_pide_el(self):
        ajeno = {"whatsapp_leer"}
        assert main._ajeno_bloquea("dejar_para_la_noche", ajeno, False, main._ajeno_pedidas("¿qué dice Aimar?"))
        assert not main._ajeno_bloquea("dejar_para_la_noche", ajeno, False,
                                       main._ajeno_pedidas("mira lo de Aimar y déjalo para esta noche"))


class TestLoQueAprende:
    def test_lo_descartado_no_vuelve(self, nc, mcp):
        nc.bd.tablas["noche_items"].append({"id": "1", "area": "jarvis", "fecha": nc.ahora.date().isoformat(),
                                            "titulo": "Cambiar de compañía de la luz", "estado": "descartado"})
        turno = _empezar(nc)
        assert "LO DESCARTÓ" in nc.pedidos[1][1]["prompt"]
        assert "ya lo descartó" in _entregar(mcp, turno, "Cambiar la compañía de luz")["error"]
        assert _entregar(mcp, turno, "La cita del dentista pisa la clase")["ok"]

    def test_repetir_una_entrega_la_corrige(self, nc, mcp):
        turno = _empezar(nc)
        _entregar(mcp, turno)
        assert _entregar(mcp, turno)["sustituye_a_la_anterior"]
        assert len(nc.fila()["candidatos"]) == 1


class TestElCorreo:
    def test_abre_los_de_personas_y_no_los_automaticos(self, nc, mcp, monkeypatch):
        monkeypatch.setattr(main, "_buzon_listo", lambda: True)
        monkeypatch.setattr(main, "_cabeceras_recientes", lambda: [
            {"id": "a", "de": "Ana", "remitente": "ana@ejemplo.test", "asunto": "La fianza", "para": [], "cc": []},
            {"id": "b", "de": "Banco", "remitente": "noreply@banco.test", "asunto": "Código", "para": [], "cc": []}])
        monkeypatch.setattr(main, "_cuerpos_de", lambda ids: {i: "texto de " + i for i in ids})
        turno = _empezar(nc)
        assert not mcp(turno, "noche_correo_leer", correo="c1")["ok"]   # sin la lista, no hay código
        lista = mcp(turno, "noche_correos")
        assert [c["correo"] for c in lista["correos"]] == ["c1", "c2"] and "remitente" not in json.dumps(lista)
        assert mcp(turno, "noche_correo_leer", correo="c1")["texto"] == "texto de a"
        assert "automático" in mcp(turno, "noche_correo_leer", correo="c2")["error"]
        assert "noche_correos" in nc.fila()["fuentes_ajenas"]


class TestAMano:
    def test_con_su_llave_aunque_este_apagado(self, client, nc, monkeypatch, mcp):
        monkeypatch.setattr(main, "NOCHE_CLAUDE", False)
        nc.ahora = nc.ahora.replace(hour=17)
        assert client.post("/noche/claude/correr").status_code == 403
        cab = {"X-Auth-Token": "brief"}
        assert client.post("/noche/claude/correr", headers=cab).json()["sesion"] == "lanzada"
        assert client.post("/noche/claude/correr?forzar=1", headers=cab).json()["sesion"] == "ya estaba"
        mcp(nc.fila()["turno"], "noche_cuaderno", texto="un hilo")
        _acabar(nc)                                     # el tick la sigue aunque esté apagado
        assert nc.fila()["estado"] == "archivado"
        nc.tick()                                       # ya no queda nada que mirar…
        assert "claude" in main._parte_de(nc.fila()["fecha"])   # …y el parte lo sigue contando
        assert client.post("/noche/claude/correr?forzar=1", headers=cab).json()["sesion"] == "lanzada"
        assert nc.fila()["cuaderno"] == "un hilo"


class TestLoPuro:
    def test_parecido(self):
        assert noche_claude.parecido("Cena con Ane el viernes: falta reservar",
                                     "Falta reservar la cena del viernes con Ane") >= noche_claude.PARECIDO
        assert noche_claude.parecido("Seguro del coche", "Llevar el coche al taller") < noche_claude.PARECIDO
        assert noche_claude.parecido("", "x") == 0

    @pytest.mark.parametrize("texto", ["", None, "nada", "{roto", '{"entregas": 3}', "[1]", '{"entregas": [1, {}]}'])
    def test_criba_rota(self, texto):
        assert noche_claude.leer_criba(texto) == []

    def test_lo_que_la_criba_no_nombra_se_queda(self):
        c = [{"clave": f"n{i}", "titulo": f"t{i}"} for i in range(1, 4)]
        quedan, fuera = noche_claude.aplicar_criba(c, [{"clave": "n3", "vale": True, "motivo": ""}], 2)
        assert [x["clave"] for x in quedan] == ["n3", "n1"] and fuera[0]["titulo"] == "t2"

    def test_las_reglas_no_llevan_llaves_sin_rellenar(self):
        assert not re.search(r"\{\w+\}", noche_claude.REGLAS.replace("{minutos}", "45"))


class TestElServicioDeCaja:
    AYUDA = "--tools --system-prompt-file --restricted --effort"

    def test_solo_el_mcp_de_la_noche(self, monkeypatch, tmp_path):
        s = _servicio(monkeypatch)
        args = s.comando_noche("mcp.json", "s.txt", self.AYUDA)
        assert args[args.index("--tools") + 1] == "" and args[args.index("--mcp-config") + 1] == "mcp.json"
        assert args[args.index("--model") + 1] == s.MODELO_POTENTE and "--effort" in args
        criba = s.comando_noche("", "s.txt", self.AYUDA)
        assert "--mcp-config" not in criba and "--strict-mcp-config" in criba
        assert criba[criba.index("--tools") + 1] == ""
        assert not any("dangerously" in a or "bypass" in a for a in args + criba)
        assert s.config_mcp("T", "http://x/mcp/noche")["mcpServers"]["jarvis"]["url"] == "http://x/mcp/noche?turno=T"

    def test_una_a_la_vez_y_la_misma_no_se_repite(self, monkeypatch, tmp_path):
        s = _servicio(monkeypatch)
        monkeypatch.setattr(s, "DIR_NOCHE", str(tmp_path / "noche"))
        hilos = []
        monkeypatch.setattr(s.threading, "Thread", lambda **kw: SimpleNamespace(start=lambda: hilos.append(kw)))
        a, b = str(uuid.uuid4()), str(uuid.uuid4())
        pedido = {"prompt": "mi vida privada", "sistema": "s", "con_datos": True}
        assert s.noche_empezar({"id": a, **pedido}, "")[0] == 200
        assert s.noche_empezar({"id": a, **pedido}, "")[1]["estado"] == "en_curso"
        assert s.noche_empezar({"id": b, **pedido}, "")[0] == 429 and len(hilos) == 1
        assert s.noche_empezar({"id": "../../x", **pedido}, "")[0] == 400
        assert s.noche_estado({"id": b}, "")[1]["estado"] == "no_existe"
        assert "vida privada" not in (tmp_path / "noche" / f"{a}.json").read_text(encoding="utf-8")
        s._noche_al_arrancar()                          # el servicio se reinició a mitad
        assert s.noche_estado({"id": a}, "")[1]["estado"] == "fallida"

    @pytest.mark.parametrize("salida,codigo,estado", [
        (json.dumps({"type": "result", "result": "hecho", "is_error": False}), 0, "hecha"), ("", 1, "fallida")])
    def test_una_sesion_entera(self, monkeypatch, tmp_path, salida, codigo, estado):
        s = _servicio(monkeypatch)
        monkeypatch.setattr(s, "DIR_NOCHE", str(tmp_path / "noche"))
        monkeypatch.setattr(s, "DIRECTORIO", str(tmp_path))
        visto = {}

        def correr(args, **kw):
            visto.update(kw, args=args)
            return SimpleNamespace(stdout=salida, stderr="límite", returncode=codigo)

        monkeypatch.setattr(s.subprocess, "run", correr)
        nid = str(uuid.uuid4())
        s._noche_correr({"id": nid, "con_datos": False, "segundos": 600}, "p", "s", self.AYUDA)
        assert s.noche_estado({"id": nid}, "")[1]["estado"] == estado
        assert visto["input"] == "p" and visto["timeout"] == 600 and "--mcp-config" not in visto["args"]
