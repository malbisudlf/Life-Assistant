"""Tests del módulo jacobo (sin red)."""

import os
import sys
import json
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "backend"))
import jacobo  # noqa: E402


class Falso:
    """Doble de cliente de OpenAI: guarda los kw y devuelve 'respuesta-falsa'."""

    def __init__(self, fallar=False):
        self.fallar = fallar
        self.llamadas = []

    def chat_completions_create(self, **kw):
        self.llamadas.append(kw)
        if self.fallar:
            raise RuntimeError("jacobo caído")
        return "respuesta-falsa"


class FalsoChat:
    """Doble con estructura .chat.completions.create(**kw)."""

    def __init__(self, fallar=False):
        self._f = Falso(fallar=fallar)

    @property
    def chat(self):
        class _Completions:
            def __init__(self, falso):
                self._f = falso

            def create(self, **kw):
                return self._f.chat_completions_create(**kw)

        class _Chat:
            def __init__(self, completions):
                self.completions = completions

        return _Chat(_Completions(self._f))

    @property
    def llamadas(self):
        return self._f.llamadas


import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _jacobo(monkeypatch):
    monkeypatch.setattr(jacobo, "_caido_hasta", 0.0)
    monkeypatch.setattr(jacobo, "JACOBO_URL", "http://jacobo.test/v1")
    monkeypatch.setattr(jacobo, "JACOBO_CLAVE", "k")
    monkeypatch.setattr(jacobo, "JACOBO_FONDO", True)


def _esquema_ejemplo():
    """Esquema de ejemplo con varias herramientas."""
    def h(nombre, desc):
        return {
            "type": "function",
            "function": {
                "name": nombre,
                "description": desc,
                "parameters": {"type": "object", "properties": {}},
            },
        }
    return [
        h("garaje", "Abre o cierra el garaje de la casa"),
        h("camaras_mirar", "Mira las cámaras de seguridad en tiempo real"),
        h("luz_cocina", "Enciende o apaga la luz de la cocina"),
        h("finanzas", "Consulta tus finanzas y presupuesto"),
        h("pelis_buscar", "Busca películas en tu biblioteca"),
    ]


# --- parametros ---

def test_parametros_sin_ranura():
    p = jacobo.parametros(500)
    assert p["max_tokens"] == 500
    assert p["temperature"] == 0.6
    assert p["top_p"] == 0.95
    assert "id_slot" not in p["extra_body"]
    assert p["extra_body"]["chat_template_kwargs"]["enable_thinking"] is False
    assert p["extra_body"]["cache_prompt"] is True


def test_parametros_con_ranura():
    p = jacobo.parametros(300, ranura=2)
    assert p["extra_body"]["id_slot"] == 2


def test_parametros_ranura_negativa():
    p = jacobo.parametros(100, ranura=-1)
    assert "id_slot" not in p["extra_body"]


# --- esquema_nucleo ---

def test_esquema_nucleo_filtra_y_meta():
    esquema = _esquema_ejemplo()
    # Añadimos una herramienta que está en NUCLEO
    nucleo_extra = {
        "type": "function",
        "function": {
            "name": "estado_pc",
            "description": "Estado del PC",
            "parameters": {"type": "object"},
        },
    }
    esquema_completo = esquema + [nucleo_extra]
    resultado = jacobo.esquema_nucleo(esquema_completo, jacobo.NUCLEO)
    nombres = [h["function"]["name"] for h in resultado]
    # "estado_pc" está en NUCLEO, las otras no
    assert "estado_pc" in nombres
    assert "garaje" not in nombres
    # Las dos meta al final
    assert nombres[-2] == "buscar_herramientas"
    assert nombres[-1] == "usar_herramienta"


def test_esquema_nucleo_respeta_orden():
    esquema = _esquema_ejemplo()
    # "finanzas" y "pelis_buscar" no están en NUCLEO (ya reducido a 8)
    resultado = jacobo.esquema_nucleo(esquema, jacobo.NUCLEO)
    nombres = [h["function"]["name"] for h in resultado]
    # Solo las dos meta
    assert nombres == ["buscar_herramientas", "usar_herramienta"]


def test_nucleo_actual_con_env(monkeypatch):
    monkeypatch.setenv("JACOBO_NUCLEO", " agenda, clima ,,")
    assert jacobo.nucleo_actual() == ("agenda", "clima")


def test_nucleo_actual_sin_env_son_todas(monkeypatch):
    monkeypatch.delenv("JACOBO_NUCLEO", raising=False)
    assert jacobo.nucleo_actual() == (jacobo.TODAS,)
    monkeypatch.setenv("JACOBO_NUCLEO", " ,, ")
    assert jacobo.nucleo_actual() == (jacobo.TODAS,)


def test_nucleo_actual_corto(monkeypatch):
    monkeypatch.setenv("JACOBO_NUCLEO", "corto")
    assert jacobo.nucleo_actual() == jacobo.NUCLEO


def test_esquema_nucleo_todas_mas_las_dos_meta(monkeypatch):
    monkeypatch.delenv("JACOBO_NUCLEO", raising=False)
    esquema = [{"type": "function", "function": {"name": n}} for n in ("finanzas", "agenda", "pelis_buscar")]
    nombres = [h["function"]["name"] for h in jacobo.esquema_nucleo(esquema)]
    assert nombres == ["finanzas", "agenda", "pelis_buscar", jacobo.META_BUSCAR, jacobo.META_USAR]


# --- buscar ---

def test_buscar_garaje():
    esquema = _esquema_ejemplo()
    r = jacobo.buscar(esquema, "abre el garaje")
    assert r["ok"] is True
    nombres = [h["nombre"] for h in r["herramientas"]]
    assert "garaje" in nombres


def test_buscar_camaras():
    esquema = _esquema_ejemplo()
    r = jacobo.buscar(esquema, "mira las cámaras")
    assert r["ok"] is True
    nombres = [h["nombre"] for h in r["herramientas"]]
    assert "camaras_mirar" in nombres


def test_buscar_excluye_meta():
    esquema = _esquema_ejemplo() + jacobo.meta_esquema()
    r = jacobo.buscar(esquema, "abre el garaje")
    nombres = [h["nombre"] for h in r["herramientas"]]
    assert "buscar_herramientas" not in nombres
    assert "usar_herramienta" not in nombres


def test_buscar_maximo():
    esquema = _esquema_ejemplo()
    r = jacobo.buscar(esquema, "abre el garaje", maximo=1)
    assert len(r["herramientas"]) <= 1


def test_buscar_vacio():
    esquema = _esquema_ejemplo()
    r = jacobo.buscar(esquema, "xyzabc")
    assert r["ok"] is True
    assert r["herramientas"] == []
    assert "No he encontrado" in r["nota"]


def test_buscar_maximo_no_int():
    esquema = _esquema_ejemplo()
    r = jacobo.buscar(esquema, "abre el garaje", maximo="muchos")
    assert r["ok"] is True
    # Debe funcionar sin lanzar excepción y devolver al menos 1
    assert len(r["herramientas"]) >= 1


# --- desenvolver ---

def test_desenvolver_normal():
    nombre, args = jacobo.desenvolver("garaje", {"accion": "abrir"})
    assert nombre == "garaje"
    assert args == {"accion": "abrir"}


def test_desenvolver_usar_herramienta_dict():
    nombre, args = jacobo.desenvolver(
        "usar_herramienta",
        {"nombre": "garaje", "argumentos": {"accion": "abrir"}},
    )
    assert nombre == "garaje"
    assert args == {"accion": "abrir"}


def test_desenvolver_usar_herramienta_str_json():
    nombre, args = jacobo.desenvolver(
        "usar_herramienta",
        {"nombre": "garaje", "argumentos": '{"accion": "abrir"}'},
    )
    assert nombre == "garaje"
    assert args == {"accion": "abrir"}


def test_desenvolver_usar_herramienta_str_roto():
    nombre, args = jacobo.desenvolver(
        "usar_herramienta",
        {"nombre": "garaje", "argumentos": "{roto"},
    )
    assert nombre == "garaje"
    assert args == {}


def test_desenvolver_usar_herramienta_sin_args():
    nombre, args = jacobo.desenvolver("usar_herramienta", {"nombre": "garaje"})
    assert nombre == "garaje"
    assert args == {}


def test_desenvolver_no_dict():
    nombre, args = jacobo.desenvolver("garaje", "no es dict")
    assert nombre == "garaje"
    assert args == {}


# --- ClienteFondo ---

def test_cliente_fondo_usa_jacobo(monkeypatch):
    falso = FalsoChat()
    monkeypatch.setattr(jacobo, "cliente", lambda timeout=None: falso)

    cf = jacobo.ClienteFondo(lambda: FalsoChat())
    kw = {"messages": [{"role": "user", "content": "hola"}], "model": "otro"}
    r = cf.chat.completions.create(**kw)
    assert r == "respuesta-falsa"
    assert cf.ultimo_motor == "jacobo"
    # Verifica adaptación de kw
    llamada = falso.llamadas[0]
    assert llamada["model"] == jacobo.JACOBO_MODELO
    assert "reasoning_effort" not in llamada
    assert "id_slot" in llamada["extra_body"]
    assert llamada["extra_body"]["id_slot"] == jacobo.JACOBO_RANURA_FONDO


def test_cliente_fondo_max_completion_tokens(monkeypatch):
    falso = FalsoChat()
    monkeypatch.setattr(jacobo, "cliente", lambda timeout=None: falso)

    cf = jacobo.ClienteFondo(lambda: FalsoChat())
    kw = {"messages": [], "max_completion_tokens": 999}
    cf.chat.completions.create(**kw)
    llamada = falso.llamadas[0]
    assert llamada["max_tokens"] == 999
    assert "max_completion_tokens" not in llamada


def test_cliente_fondo_cae_a_openai(monkeypatch):
    falso_jacobo = FalsoChat(fallar=True)
    falso_openai = FalsoChat()
    monkeypatch.setattr(jacobo, "cliente", lambda timeout=None: falso_jacobo)

    cf = jacobo.ClienteFondo(lambda: falso_openai)
    kw = {"messages": [{"role": "user", "content": "hola"}], "model": "otro"}
    r = cf.chat.completions.create(**kw)
    assert r == "respuesta-falsa"
    assert cf.ultimo_motor == "openai"
    # OpenAI recibió los kw originales
    assert falso_openai.llamadas[0]["model"] == "otro"


def test_cliente_fondo_pausa_directo_openai(monkeypatch):
    falso_jacobo = FalsoChat()
    falso_openai = FalsoChat()
    monkeypatch.setattr(jacobo, "cliente", lambda timeout=None: falso_jacobo)
    monkeypatch.setattr(jacobo, "_caido_hasta", time.time() + 999)

    cf = jacobo.ClienteFondo(lambda: falso_openai)
    kw = {"messages": [{"role": "user", "content": "hola"}], "model": "otro"}
    cf.chat.completions.create(**kw)
    assert cf.ultimo_motor == "openai"
    assert len(falso_jacobo.llamadas) == 0  # no intentó jacobo


def test_cliente_fondo_imagen_openai(monkeypatch):
    falso_jacobo = FalsoChat()
    falso_openai = FalsoChat()
    monkeypatch.setattr(jacobo, "cliente", lambda timeout=None: falso_jacobo)

    cf = jacobo.ClienteFondo(lambda: falso_openai)
    kw = {
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "mira"},
                    {"type": "image_url", "image_url": {"url": "http://x"}},
                ],
            }
        ],
        "model": "otro",
    }
    cf.chat.completions.create(**kw)
    assert cf.ultimo_motor == "openai"
    assert len(falso_jacobo.llamadas) == 0


def test_cliente_fondo_sin_configurar(monkeypatch):
    falso_openai = FalsoChat()
    monkeypatch.setattr(jacobo, "JACOBO_URL", "")

    cf = jacobo.ClienteFondo(lambda: falso_openai)
    kw = {"messages": [{"role": "user", "content": "hola"}], "model": "otro"}
    cf.chat.completions.create(**kw)
    assert cf.ultimo_motor == "openai"
    assert len(falso_openai.llamadas) == 1


def test_cliente_fondo_usage_none(monkeypatch):
    """Tras pasar por jacobo, usage debe ser None (no se cuenta como gasto de OpenAI)."""
    from types import SimpleNamespace

    class FalsoConUsage:
        def __init__(self):
            self._llamadas = []

        @property
        def chat(self):
            self = self  # referencia al FalsoConUsage

            class _Completions:
                def __init__(self, owner):
                    self._owner = owner

                def create(self, **kw):
                    self._owner._llamadas.append(kw)
                    return SimpleNamespace(usage="x")

            class _Chat:
                def __init__(self, completions):
                    self.completions = completions

            return _Chat(_Completions(self))

        @property
        def llamadas(self):
            return self._llamadas

    falso = FalsoConUsage()
    monkeypatch.setattr(jacobo, "cliente", lambda timeout=None: falso)

    cf = jacobo.ClienteFondo(lambda: FalsoChat())
    kw = {"messages": [{"role": "user", "content": "hola"}], "model": "otro"}
    r = cf.chat.completions.create(**kw)
    assert cf.ultimo_motor == "jacobo"
    assert r.usage is None


def test_con_hora_y_sin_hora_van_y_vuelven():
    ahora = "Ahora son las 15:00 del 2026-12-02 (miércoles), zona horaria Europe/Madrid."
    enviado = jacobo.con_hora("hola\n[otra línea]", ahora)
    assert enviado == f"[{ahora}]\nhola\n[otra línea]"
    assert jacobo.sin_hora(enviado) == "hola\n[otra línea]"
    assert jacobo.sin_hora("[nota] sin hora") == "[nota] sin hora"
    assert jacobo.sin_hora(None) == ""

