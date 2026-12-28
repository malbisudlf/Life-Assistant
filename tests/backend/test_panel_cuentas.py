"""El asistente de alta (cuentas/panel.py) y el PC que se enlaza él (backend/enlace_pc.py)."""
import asyncio
import importlib.util
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request

import pytest
from starlette.websockets import WebSocketDisconnect

import enlace_pc
import main
from conftest import FakeResponse

RAIZ = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(RAIZ, "cuentas"))
_spec = importlib.util.spec_from_file_location("panel_cuentas", os.path.join(RAIZ, "cuentas", "panel.py"))
panel = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(panel)
c = panel.c

PRINCIPAL = {"SUPABASE_URL": "https://uno.supabase.co", "SUPABASE_KEY": "llave-de-la-principal",
             "SECRET_KEY": "secreto-principal-largo", "DASHBOARD_PASSWORD": "246810",
             "HA_URL": "http://ha.test", "HA_TOKEN": "h" * 60, "CLIENT_ID": "11111111-2222-3333-4444-555555555555",
             "CLIENT_SECRET": "secreto-azure", "TENANT_ID": "common", "VIDA_URL": "http://10.0.0.9:8773"}
TUNEL = """tunnel: 01234567-89ab-cdef-0123-456789abcdef
ingress:
  - hostname: api.ejemplo.test
    service: http://backend:8080

  # Todo lo demás, 404.
  - service: http_status:404
"""


@pytest.fixture
def casa(tmp_path, monkeypatch):
    monkeypatch.setattr(c, "RAIZ", tmp_path / "cuentas")
    monkeypatch.setattr(c, "STACK", tmp_path / "stack")
    (tmp_path / "stack" / "cloudflared").mkdir(parents=True)
    (tmp_path / "stack" / "cloudflared" / "config.yml").write_text(TUNEL, encoding="utf-8")
    (tmp_path / "stack" / "backend.env").write_text("\n".join(f"{k}={v}" for k, v in PRINCIPAL.items()), encoding="utf-8")
    monkeypatch.setattr(panel, "correr", lambda *a, **k: (1, ""))          # ni Docker ni nada
    monkeypatch.setattr(panel, "pedir", lambda *a, **k: (0, None))         # ni red
    monkeypatch.setattr(panel.trabajo, "lanzar", lambda *a: None)
    monkeypatch.setattr(panel, "puerta", panel.Puerta())
    c.crear("jon", "Jon", [])
    return tmp_path


def _env(cuenta="jon"):
    return c.leer_env(c.RAIZ / cuenta / "backend.env")


class TestGuardar:
    def test_cambia_solo_lo_suyo_y_no_duplica(self, casa):
        antes = _env()
        panel.guardar("jon", {"SUPABASE_URL": "https://dos.supabase.co", "NUEVA": "1"})
        panel.guardar("jon", {"SUPABASE_URL": "https://tres.supabase.co"})
        assert _env() == {**antes, "SUPABASE_URL": "https://tres.supabase.co", "NUEVA": "1"}
        assert (c.RAIZ / "jon" / "backend.env").read_text(encoding="utf-8").count("SUPABASE_URL=https") == 1

    @pytest.mark.parametrize("cambio", [{"SUPABASE_URL": "https://uno.supabase.co"}, {"HA_TOKEN": "h" * 60},
                                        {"CASA_PERMITIDA": "*"}, {"PC_DIR": "/pc"}])
    def test_lo_que_mezclaria_dos_cuentas_no_se_guarda(self, casa, cambio):
        antes = _env()
        with pytest.raises(panel.Mal):
            panel.guardar("jon", cambio)
        assert _env() == antes

    @pytest.mark.parametrize("valor", ["a\nHA_TOKEN=x", "a b", 'a"b', "a$HOME", "a#b"])
    def test_nada_que_compose_lea_de_otra_forma(self, casa, valor):
        with pytest.raises(panel.Mal):
            panel.guardar("jon", {"SUPABASE_KEY": valor})

    @pytest.mark.parametrize("cuenta", ["", "otra", "../stack", "principal"])
    def test_solo_cuentas_que_existen(self, casa, cuenta):
        for paso in panel.PASOS.values():
            with pytest.raises(panel.Mal):
                paso(cuenta, {"url": "https://dos.supabase.co", "llave": "x" * 40, "token": "123456:" + "a" * 35,
                              "id": "12345", "codigo": "x" * 20, "ids": ["light.a"], "que": "DASHBOARD_PASSWORD",
                              "grupo": "outlook", "direccion": "Calle Falsa 1"})


class TestClave:
    def test_la_cambia_y_reinicia_solo_esa_cuenta(self, casa, monkeypatch):
        lanzados = []
        monkeypatch.setattr(panel, "_desplegar", lanzados.append)
        antes = _env()
        assert panel.PASOS["clave"]("jon", {"clave": "48213790", "otra": "48213790"})["ok"]
        assert _env() == {**antes, "DASHBOARD_PASSWORD": "48213790"} and lanzados == ["jon"]

    @pytest.mark.parametrize("clave,otra", [
        ("4821379", "4821379"), ("cuatro-ocho-dos", "cuatro-ocho-dos"), ("48213790", "48213791"),
        ("11111111", "11111111"), ("12345678", "12345678"), ("", "")])
    def test_la_que_no_vale_no_se_guarda(self, casa, clave, otra):
        antes = _env()
        with pytest.raises(panel.Mal):
            panel.PASOS["clave"]("jon", {"clave": clave, "otra": otra})
        assert _env() == antes

    def test_ni_la_de_otra_cuenta_ni_con_algo_en_marcha(self, casa, monkeypatch):
        antes = _env()
        ruta = casa / "stack" / "backend.env"
        ruta.write_text("\n".join(f"{k}={v}" for k, v in {**PRINCIPAL, "DASHBOARD_PASSWORD": "90317264"}.items()), encoding="utf-8")
        with pytest.raises(panel.Mal, match="mezclaría"):
            panel.PASOS["clave"]("jon", {"clave": "90317264", "otra": "90317264"})
        monkeypatch.setattr(panel.trabajo, "activo", True)
        with pytest.raises(panel.Mal, match="Espere"):
            panel.PASOS["clave"]("jon", {"clave": "48213790", "otra": "48213790"})
        assert _env() == antes


class TestPelis:
    SUYO = {**PRINCIPAL, "JELLYFIN_URL": "http://jf.test", "JELLYFIN_API_KEY": "clave-de-casa-123", "JELLYFIN_USER_ID": "a" * 32,
            "RADARR_URL": "http://radarr.test", "RADARR_API_KEY": "clave-radarr-123", "RADARR_PERFIL": "4K o 1080p"}

    def _prestar(self, casa, monkeypatch, usuarios):
        (casa / "stack" / "backend.env").write_text("\n".join(f"{k}={v}" for k, v in self.SUYO.items()), encoding="utf-8")
        monkeypatch.setattr(panel, "pedir", lambda *a, **k: (200, usuarios))
        panel.prestar("jon", "pelis")

    def test_la_misma_biblioteca_con_su_usuario(self, casa, monkeypatch):
        self._prestar(casa, monkeypatch, [{"Name": "Mikel", "Id": "a" * 32}, {"Name": "jon", "Id": "b" * 32}])
        e = _env()
        assert e["JELLYFIN_API_KEY"] == "clave-de-casa-123" and e["RADARR_PERFIL"] == "4K o 1080p"
        assert e["JELLYFIN_USER_ID"] == "b" * 32

    def test_sin_usuario_suyo_no_se_presta_a_medias(self, casa, monkeypatch):
        antes = _env()
        with pytest.raises(panel.Mal, match="Cree antes en Jellyfin"):
            self._prestar(casa, monkeypatch, [{"Name": "Mikel", "Id": "a" * 32}])
        assert _env() == antes


class TestLargo:
    def test_cabe_la_casa_entera(self, casa):
        ids = ",".join(f"switch.camara_del_cuarto_de_invitados_{i}" for i in range(400))
        panel.guardar("jon", {"CASA_PERMITIDA": ids})
        assert c.leer_env(c.RAIZ / "jon" / "backend.env")["CASA_PERMITIDA"] == ids

    def test_lo_largo_no_se_confunde_con_un_signo(self, casa):
        with pytest.raises(panel.Mal, match="demasiados aparatos"):
            panel.guardar("jon", {"CASA_PERMITIDA": "x" * 50_000})
        with pytest.raises(panel.Mal, match="demasiado largo"):
            panel.guardar("jon", {"HA_TOKEN": "x" * 50_000})
        with pytest.raises(panel.Mal, match="un signo"):
            panel.guardar("jon", {"HA_TOKEN": "a b"})


class TestSupabase:
    @pytest.mark.parametrize("respuesta,trozo", [
        ((0, None), "no contesta"), ((401, None), "llave"), ((404, None), "esquema"), ((200, []), "service_role")])
    def test_dice_que_pasa(self, casa, monkeypatch, respuesta, trozo):
        monkeypatch.setattr(panel, "pedir", lambda *a, **k: respuesta)
        r = panel.mirar_supabase("https://dos.supabase.co", "x")
        assert not r["ok"] and trozo in r["motivo"]

    def test_sin_permisos_no_culpa_a_la_llave(self, casa, monkeypatch):
        # Lo que contesta un proyecto nuevo de Supabase con la llave buena y las tablas sin permisos.
        monkeypatch.setattr(panel, "pedir", lambda *a, **k: (403, {"code": "42501", "message": "permission denied"}))
        r = panel.mirar_supabase("https://dos.supabase.co", "sb_secret_" + "x" * 31)
        assert not r["ok"] and "La llave vale" in r["motivo"] and r["permisos"] == c.PERMISOS
        r = panel.mirar_supabase("https://dos.supabase.co", "sb_publishable_" + "x" * 31)
        assert not r["ok"] and "pública" in r["motivo"] and "permisos" not in r

    def test_verde_solo_con_todas_las_migraciones(self, casa, monkeypatch):
        todas = [{"nombre": f.stem} for f in c.migraciones()]
        monkeypatch.setattr(panel, "pedir", lambda *a, **k: (200, todas))
        assert panel.mirar_supabase("https://dos.supabase.co", "x")["ok"]
        monkeypatch.setattr(panel, "pedir", lambda *a, **k: (200, todas[:-1]))
        assert panel.mirar_supabase("https://dos.supabase.co", "x")["faltan"] == 1


class TestTunel:
    def test_la_ruta_va_delante_de_la_final_y_una_vez(self):
        una = panel.poner_ruta(TUNEL, "jon.ejemplo.test", 8101)
        assert una.index("jon.ejemplo.test") < una.index("# Todo lo demás") < una.index("http_status:404")
        assert "api.ejemplo.test" in una and panel.poner_ruta(una, "jon.ejemplo.test", 8101) == una

    def test_sin_regla_final_no_se_toca(self):
        with pytest.raises(panel.Mal):
            panel.poner_ruta("ingress:\n", "jon.ejemplo.test", 8101)

    def test_si_cloudflared_no_la_acepta_queda_como_estaba(self, casa):
        with pytest.raises(panel.Mal):       # `correr` falla siempre en estos tests
            panel.p_direccion("jon", {})
        assert panel.tunel_config().read_text(encoding="utf-8") == TUNEL


class TestCosasDeLosPasos:
    def test_el_qr_es_el_ultimo_y_desaparece_al_vincular(self):
        qr = "\n".join(["█▀▀▀█ ▄▀ █▀▀▀█ ▄▄▄▄▄▄"] * 3)
        log = f"x\nEscanea este QR desde WhatsApp:\n{qr}\nEscanea este QR desde WhatsApp:\n{qr.replace('▄▀', '▀▀')}\n"
        assert panel.leer_qr(log) == ("esperando", qr.replace("▄▀", "▀▀"))
        assert panel.leer_qr(log + "2026-12-28 vinculado\n") == ("vinculado", "")
        assert panel.leer_qr(log + "QR: timeout\n") == ("caducado", "")
        # Lo dice el propio aviso del QR, y no es estar vinculado.
        assert panel.leer_qr("Escanea este QR desde WhatsApp → Dispositivos vinculados:\n")[0] == "esperando"

    def test_la_casa_se_elige_de_una_en_una(self, casa, monkeypatch):
        estados = [{"entity_id": e} for e in ("light.cuarto", "notify.mediano_hablar", "notify.mobile_app_x",
                                              "person.ane", "sensor.movil", "light.")]
        monkeypatch.setattr(panel, "pedir", lambda *a, **k: (200, estados))
        assert {x["id"] for x in panel.p_casa_lista("jon", {})["cosas"]} == {"light.cuarto", "notify.mediano_hablar"}
        panel.p_casa("jon", {"ids": ["light.cuarto"], "echo": "mediano", "token": "j" * 60})
        env = _env()
        assert env["CASA_PERMITIDA"] == "light.cuarto,notify.mediano_hablar" and env["DUENO_ECHO"] == "mediano"
        for malo in ([], ["*"], ["light.*"], "light.cuarto"):
            with pytest.raises(panel.Mal):
                panel.p_casa("jon", {"ids": malo})

    def test_el_token_de_la_casa_de_la_principal_no_vale(self, casa, monkeypatch):
        monkeypatch.setattr(panel, "pedir", lambda *a, **k: (200, {}))
        with pytest.raises(panel.Mal):
            panel.p_casa("jon", {"ids": ["light.cuarto"], "token": "h" * 60})

    def test_prestar_la_app_de_azure_no_da_nada_mas(self, casa):
        panel.p_prestar("jon", {"grupo": "outlook"})
        assert _env()["CLIENT_ID"] == PRINCIPAL["CLIENT_ID"] and "HA_TOKEN" not in _env()
        with pytest.raises(panel.Mal):
            panel.p_prestar("jon", {"grupo": "HA_TOKEN"})

    def test_entrar_con_la_claude_de_la_principal_se_deshace(self, casa, monkeypatch):
        class Login:
            p = type("P", (), {"poll": staticmethod(lambda: None)})
            codigo = matar = staticmethod(lambda *_: None)
        ordenes = []
        monkeypatch.setitem(panel._logins, "jon", Login())
        monkeypatch.setattr(panel, "mirar_claude", lambda cuenta="": {"dentro": True, "correo": "yo@ejemplo.test"})
        monkeypatch.setattr(panel, "correr", lambda a, *x, **k: ordenes.append((a, k)) or (0, ""))
        with pytest.raises(panel.Mal):
            panel.p_claude_codigo("jon", {"codigo": "abcdefghijkl"})
        assert ordenes[0][0][1:] == ["auth", "logout"] and "jon" in ordenes[0][1]["env"]["CLAUDE_CONFIG_DIR"]
        assert "JARVIS_MOTOR_CHAT" not in _env()


class TestPuerta:
    def test_a_la_quinta_hay_que_esperar_cada_vez_mas(self, casa):
        p = panel.Puerta()
        for _ in range(5):
            with pytest.raises(panel.Mal):
                p.entrar("0000", ahora=1000)
        with pytest.raises(panel.Mal, match="espere"):
            p.entrar("246810", ahora=1100)          # ni con la buena
        assert p.entrar("246810", ahora=1301)

    @pytest.mark.parametrize("host,vale", [("127.0.0.1:3360", True), ("caja.red.ts.net:8443", True),
                                           ("malo.test", False), ("ts.net.malo.test", False), ("", False)])
    def test_solo_por_sus_nombres(self, host, vale):
        assert panel.host_bueno(host) is vale


@pytest.fixture
def web(casa):
    servidor = panel.ThreadingHTTPServer(("127.0.0.1", 0), panel.Manejador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()

    def pide(ruta, cuerpo=None, **cabeceras):
        r = urllib.request.Request(f"http://127.0.0.1:{servidor.server_port}{ruta}",
                                   data=json.dumps(cuerpo).encode() if cuerpo is not None else None,
                                   headers={"X-Panel": "1", **{k.replace("_", "-"): v for k, v in cabeceras.items()}})
        try:
            with urllib.request.urlopen(r, timeout=20) as x:
                return x.status, x.read().decode(), x.headers
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode(), e.headers
    yield pide
    servidor.shutdown()


class TestPorHttp:
    def test_sin_entrar_solo_se_ve_la_puerta(self, web):
        assert web("/")[0] == 200
        for ruta in ("/api/cuentas", "/api/estado?cuenta=jon", "/api/trabajo", "/api/esquema"):
            assert web(ruta)[0] == 401
        assert web("/api/paso", {"cuenta": "jon", "paso": "ver", "datos": {"que": "DASHBOARD_PASSWORD"}})[0] == 401
        assert web("/api/crear", {"cuenta": "ane", "nombre": "Ane"})[0] == 401

    def test_dentro_no_sale_ningun_secreto_sin_pedirlo(self, web):
        assert web("/api/entrar", {"clave": "1"})[0] == 400
        codigo, _, cab = web("/api/entrar", {"clave": "246810"})
        galleta = cab["Set-Cookie"]
        assert codigo == 200 and "HttpOnly" in galleta and "SameSite=Strict" in galleta
        yo = {"Cookie": galleta.split(";")[0]}
        codigo, texto, _ = web("/api/estado?cuenta=jon", **yo)
        assert codigo == 200 and json.loads(texto)["nombre"] == "Jon"
        for k, v in {**_env(), **PRINCIPAL}.items():
            if k.endswith(("TOKEN", "SECRET", "KEY", "PASSWORD")):
                assert v not in texto, k
        assert web("/api/paso", {"cuenta": "jon", "paso": "ver", "datos": {"que": "SECRET_KEY"}}, **yo)[0] == 400
        assert _env()["DASHBOARD_PASSWORD"] in web(
            "/api/paso", {"cuenta": "jon", "paso": "ver", "datos": {"que": "DASHBOARD_PASSWORD"}}, **yo)[1]
        assert web("/api/crear", {"cuenta": "ane", "nombre": "Ane", "comparte": ["outlook"]}, **yo)[0] == 200
        assert c.cuentas() == ["ane", "jon"]

    def test_otra_web_no_puede_mandar_nada(self, web):
        assert web("/api/entrar", {"clave": "246810"}, X_Panel="0")[0] == 403
        assert web("/api/entrar", {"clave": "246810"}, Host="malo.test")[0] == 403


# ── El PC que llama él ───────────────────────────────────────────────────────

class TestEnlace:
    @pytest.fixture(autouse=True)
    def encendido(self, monkeypatch):
        monkeypatch.setattr(main, "PC_ENLACE", True)
        monkeypatch.setattr(main, "_enlace_pc", enlace_pc.Enlace())

    def _en_hilo(self, *a):
        caja = {}
        hilo = threading.Thread(target=lambda: caja.update(r=main._pc_hacer(*a)))
        hilo.start()
        return hilo, caja

    def test_ida_y_vuelta(self, client):
        with client.websocket_connect("/pc/enlace") as ws:
            ws.send_json({"token": main.create_token(), "nombre": "PC-JON<b>"})
            assert ws.receive_json() == {"tipo": "listo"}
            hilo, caja = self._en_hilo("abrir", {"que": "spotify"})
            pedido = ws.receive_json()
            assert (pedido["herramienta"], pedido["argumentos"]) == ("abrir", {"que": "spotify"})
            assert main._enlace_pc.estado()["nombre"] == "PC-JONb"
            ws.send_json({"id": "otro", "resultado": {}})        # lo que no se ha pedido, ni caso
            ws.send_json({"id": pedido["id"], "resultado": {"content": [{"type": "text", "text": "Abierto"}]}})
            hilo.join(10)
            assert caja["r"] == {"ok": True, "resultado": "Abierto"}

    def test_si_se_va_a_mitad_no_se_queda_colgado(self, client):
        with client.websocket_connect("/pc/enlace") as ws:
            ws.send_json({"token": main.create_token()})
            ws.receive_json()
            hilo, caja = self._en_hilo("abrir", {"que": "spotify"})
            ws.receive_json()
        hilo.join(10)
        assert caja["r"]["ok"] is False and "a mitad" in caja["r"]["error"]

    def test_sin_pc_lo_dice(self):
        assert "no está enlazado" in main._pc_hacer("abrir", {"que": "x"})["error"]

    @pytest.mark.parametrize("token", ["", "malo", None])
    def test_sin_su_sesion_no_entra(self, client, token):
        with client.websocket_connect("/pc/enlace") as ws:
            ws.send_json({"token": token})
            with pytest.raises(WebSocketDisconnect):
                ws.receive_json()
        assert not main._enlace_pc.conectado

    def test_en_la_principal_no_hay_enlace_ni_instalador(self, client, monkeypatch):
        monkeypatch.setattr(main, "PC_ENLACE", False)
        assert client.get("/escritorio/instalar.ps1").status_code == 404
        with client.websocket_connect("/pc/enlace") as ws:
            ws.send_json({"token": main.create_token()})
            with pytest.raises(WebSocketDisconnect):
                ws.receive_json()

    def test_el_instalador_lleva_su_direccion_y_ninguna_llave(self, client, monkeypatch):
        monkeypatch.setattr(main, "BACKEND_URL", "https://jon.ejemplo.test/")
        monkeypatch.setattr(main, "_version_desplegada", lambda: "a" * 40)
        r = client.get("/escritorio/instalar.ps1")
        assert '$backend = "https://jon.ejemplo.test"' in r.text and "a" * 40 in r.text and "__" not in r.text
        assert r.text.isascii()
        for malo in ('https://x"; rm', "", "ftp://x"):
            monkeypatch.setattr(main, "BACKEND_URL", malo)
            assert client.get("/escritorio/instalar.ps1").status_code == 404


def test_estado_de_la_cuenta(client, mock_requests, monkeypatch):
    monkeypatch.setattr(main, "CUENTA_TOKEN", "t" * 32)
    monkeypatch.setattr(main, "get_valid_token", lambda: "graph")
    mock_requests.add("GET", "graph.microsoft.com/v1.0/me", FakeResponse({"mail": "jon@ejemplo.test"}))
    mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse([{"metric_date": "2026-12-27"}]))
    assert client.get("/cuenta/estado").status_code == 403
    r = client.get("/cuenta/estado", headers={"X-Auth-Token": "t" * 32}).json()
    assert r["outlook"] == {"conectado": True, "correo": "jon@ejemplo.test"}
    assert r["salud"] == {"ultimo": "2026-12-27"} and r["pc"]["conectado"] is False


def test_el_lado_del_pc_contesta_y_vuelve_a_conectar(monkeypatch, tmp_path):
    """`agent/enlace.py` contra un WebSocket de mentira, sin Windows de por medio."""
    sys.path.insert(0, os.path.join(RAIZ, "agent"))
    import enlace
    monkeypatch.setattr(enlace, "DIR", tmp_path)
    monkeypatch.delenv("JARVIS_BACKEND", raising=False)
    (tmp_path / "escritorio.env").write_text("JARVIS_BACKEND=https://jon.ejemplo.test\nJARVIS_ENLACE=1\n")
    (tmp_path / "escritorio.json").write_text(json.dumps({"token": "jwt"}))

    class Texto:
        def model_dump(self, **_):
            return {"type": "text", "text": "ok"}

    class Servidor:
        async def call_tool(self, nombre, argumentos):
            if nombre == "mala":
                raise ValueError("no existe")
            return [Texto()], {"result": 1}

    class Ws:
        def __init__(self, url):
            self.url, self.mandado = url, []
            self.llega = iter([json.dumps({"id": "1", "herramienta": "estado", "argumentos": {}}), "basura",
                               json.dumps({"id": "2", "herramienta": "mala"})])

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def send(self, x):
            self.mandado.append(json.loads(x))

        async def recv(self):
            return '{"tipo": "listo"}'

        async def close(self):
            pass

        def __aiter__(self):
            return self

        async def __anext__(self):
            try:
                return next(self.llega)
            except StopIteration:
                raise StopAsyncIteration from None

    abiertas = []

    def conectar(url, **_):
        abiertas.append(Ws(url))
        return abiertas[-1]
    fin = time.monotonic() + 10
    asyncio.run(enlace.vivir(lambda: len(abiertas) < 2 and time.monotonic() < fin, conectar, Servidor, pausa=0.01))
    assert abiertas[0].url == "wss://jon.ejemplo.test/pc/enlace" and len(abiertas) == 2
    hola, uno, dos = abiertas[0].mandado
    assert hola["token"] == "jwt" and uno == {"id": "1", "resultado": {"isError": False, "content": [{"type": "text", "text": "ok"}]}}
    assert dos["resultado"]["isError"] is True
