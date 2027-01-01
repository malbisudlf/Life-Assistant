"""El teléfono de cada cuenta (cuentas/telefono.py, docs/CUENTAS.md «Su teléfono»)."""
import json
import os
import re
import sys

import pytest

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(RAIZ, "cuentas"))

import cuentas as c  # noqa: E402
import panel  # noqa: E402
import telefono as t  # noqa: E402

BUENO = ("11413", "aB3dE5gH7j", "k9L8m7N6p5", "11412")
CENTRALITA = {"EXTERNAL_IP": "10.0.0.5", "SIP_DOMAIN": "x.3cx.test", "SIP_REGISTRAR": "127.0.0.1", "SIP_REGISTRAR_PORT": "5060",
              "SIP_EXTENSION": "11411", "SOLO_LLAMAN": "11410", "SIP_AUTH_PASSWORD": "la-de-mikel-1", "SIP_AUTH_ID": "id-de-mikel",
              "LECTURA_TOKEN": "lectura-de-mikel", "CONFIRMAR_TOKEN": "confirmar-de-mikel", "TELEFONO_TERCEROS_TOKEN": "terceros-de-mikel",
              "O2_SIP_USUARIO": "la-linea-fija", "TELE_IP": "10.0.0.9", "ELEVENLABS_API_KEY": "eleven-de-mikel", "OPENAI_API_KEY": "sk-de-mikel",
              "FREESWITCH_SECRET": "de-fabrica", "VELOZ_URL": "http://veloz", "TTS_ORDEN": "jacobo,fish"}


@pytest.fixture
def casa(tmp_path, monkeypatch):
    monkeypatch.setattr(c, "RAIZ", tmp_path / "cuentas")
    monkeypatch.setattr(c, "STACK", tmp_path / "stack")
    monkeypatch.setenv("CLAUDE_PHONE", str(tmp_path / "phone"))
    (tmp_path / "stack").mkdir()
    (tmp_path / "phone").mkdir()
    (tmp_path / "stack" / "backend.env").write_text("DASHBOARD_PASSWORD=1234\n", encoding="utf-8")
    (tmp_path / "phone" / ".env").write_text("\n".join(f"{k}={v}" for k, v in CENTRALITA.items()), encoding="utf-8")
    c.crear("jon", "Jon", [])
    return tmp_path


def _voz(cuenta="jon"):
    return c.leer_env(c.RAIZ / cuenta / "telefono" / "voice-app.env")


def test_solo_le_coge_el_telefono_a_su_dueno_y_habla_con_su_backend(casa):
    suyo = t.preparar("jon", *BUENO)
    v = _voz()
    puerto = c.leer_env(c.RAIZ / "jon" / "cuenta.env")["PUERTO"]
    assert v["SOLO_LLAMAN"] == "11412" and v["SIP_EXTENSION"] == "11413"
    assert v["LECTURA_URL"] == f"http://127.0.0.1:{puerto}"
    assert v["LECTURA_TOKEN"] == suyo["JARVIS_MCP_TELEFONO_TOKEN"] and v["CONFIRMAR_TOKEN"] == suyo["TELEFONO_CONFIRMAR_TOKEN"]
    assert suyo["TELEFONO_URL"].endswith(":" + v["HTTP_PORT"]) and suyo["TELEFONO_EXTENSION"] == "11412"
    mcp = json.loads((c.RAIZ / "jon" / "telefono" / ".mcp.json").read_text(encoding="utf-8"))
    assert mcp["mcpServers"]["life-assistant-telefono"]["url"] == f"http://127.0.0.1:{puerto}/mcp/telefono"


def test_nada_de_la_principal_pasa_a_su_centralita(casa):
    t.preparar("jon", *BUENO)
    todo = "".join(f.read_text(encoding="utf-8") for f in (c.RAIZ / "jon" / "telefono").rglob("*") if f.is_file())
    for k in ("SIP_AUTH_PASSWORD", "SIP_AUTH_ID", "LECTURA_TOKEN", "CONFIRMAR_TOKEN", "TELEFONO_TERCEROS_TOKEN",
              "O2_SIP_USUARIO", "TELE_IP", "ELEVENLABS_API_KEY", "OPENAI_API_KEY", "VELOZ_URL", "TTS_ORDEN"):
        assert CENTRALITA[k] not in todo, k
    assert _voz()["CORPUS"] == "0" and _voz()["GRABAR"] == "0"


def test_lo_prestado_si_y_repetirlo_no_cambia_las_llaves(casa):
    ruta = c.RAIZ / "jon" / "backend.env"
    ruta.write_text(ruta.read_text(encoding="utf-8") + "OIDO_URL=http://oido\nOIDO_TOKEN=prestado\n", encoding="utf-8")
    uno = t.preparar("jon", *BUENO)
    assert _voz()["OIDO_URL"] == "http://oido" and _voz()["VELOZ_URL"] == "http://veloz" and "TTS_ORDEN" not in _voz()
    llave = _voz()["DRACHTIO_SECRET"]
    ruta.write_text(ruta.read_text(encoding="utf-8") + "".join(f"{k}={v}\n" for k, v in uno.items()), encoding="utf-8")
    assert t.preparar("jon", *BUENO) == uno and _voz()["DRACHTIO_SECRET"] == llave


@pytest.mark.parametrize("malo,trozo", [
    (("11411", "aB3dE5gH7j", "k9L8m7N6p5", "11412"), "otra cuenta"), (("11413", "aB3dE5gH7j", "k9L8m7N6p5", "11410"), "otra cuenta"),
    (("11412", "aB3dE5gH7j", "k9L8m7N6p5", "11412"), "distintas"), (("11413;x", "aB3dE5gH7j", "k9L8m7N6p5", "11412"), "números"),
    (("11413", "a b", "k9L8m7N6p5", "11412"), "signo raro"), (("11413", "aB3dE5gH7j", "x\nSOLO_LLAMAN=", "11412"), "signo raro")])
def test_lo_que_no_vale_no_escribe_nada(casa, malo, trozo):
    with pytest.raises(ValueError, match=trozo):
        t.preparar("jon", *malo)
    assert not (c.RAIZ / "jon" / "telefono").exists()


def test_dos_cuentas_no_comparten_ni_puerto_ni_extension(casa):
    c.crear("ane", "Ane", [])
    t.preparar("jon", *BUENO)
    with pytest.raises(ValueError, match="otra cuenta"):
        t.preparar("ane", *BUENO)
    todos = [set(t.puertos(i).values()) for i in range(9)]
    assert sum(map(len, todos)) == len(set().union(*todos))
    de_la_principal = {3001, 3010, 3333, 5060, 5070, 5080, 5081, 8021, 9022, *range(20000, 20128), *range(30000, 30101)}
    assert not set().union(*todos) & de_la_principal


def test_el_runbook_va_a_su_nombre_y_sin_la_maquina(casa):
    texto = t.runbook(open(os.path.join(RAIZ, "telefono", "RUNBOOK.md"), encoding="utf-8").read(), "Jon")
    assert "Mikel" not in texto and texto.startswith("# Jarvis al teléfono\n\nEres Jarvis, el asistente de Jon")
    quedan = re.findall(r"(?m)^## (.+)$", texto)
    assert "Cómo se habla por teléfono" in quedan
    original = open(os.path.join(RAIZ, "telefono", "RUNBOOK.md"), encoding="utf-8").read()
    for fuera in t._FUERA:      # si alguien les cambia el título, esto avisa
        assert f"## {fuera}" in original and not any(q.startswith(fuera) for q in quedan)


@pytest.mark.parametrize("registro,bien", [
    ("[MULTI-REGISTRAR] Jarvis FAILED: 403 x\n[MULTI-REGISTRAR] Jarvis SUCCESS - Registered as ext 1\n[MULTI-REGISTRAR] Jarvis refresh in 9s", True),
    ("[MULTI-REGISTRAR] Jarvis SUCCESS - Registered as ext 1\n[MULTI-REGISTRAR] Jarvis FAILED: 403 x\n[MULTI-REGISTRAR] Jarvis retry in 9s", False),
    ("", False)])
def test_verde_solo_registrada_y_con_quien_piense(casa, monkeypatch, registro, bien):
    assert panel.mirar_telefono("jon") == {"hecho": False, "puesto": False}
    t.preparar("jon", *BUENO)
    monkeypatch.setattr(panel, "correr", lambda *a, **k: (0, registro))
    monkeypatch.setattr(panel, "pedir", lambda *a, **k: (200, {}))
    assert panel.mirar_telefono("jon")["hecho"] is bien
    monkeypatch.setattr(panel, "pedir", lambda *a, **k: (0, None))
    assert panel.mirar_telefono("jon")["hecho"] is False


def test_su_puente_va_sin_los_suplentes_de_la_principal():
    """Los dos salen de cuentas de la principal: el Qwen, hasta con su llave (parche 67)."""
    with open(os.path.join(RAIZ, "cuentas", "jarvis-telefono@.service"), encoding="utf-8") as f:
        lineas = f.read().splitlines()
    assert {"Environment=RESPALDO_CODEX=0", "Environment=RESPALDO_QWEN=0",
            "Environment=CLAUDE_CONFIG_DIR=%h/cuentas/%i/claude"} <= set(lineas)
