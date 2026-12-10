"""La constelación de la vista J.A.R.V.I.S. (`backend/constelacion.py` y `GET /jarvis/constelacion`).

Lo que se protege: la salud de cada nodo sale de lo que dice Prometheus (un servicio del
catálogo que no aparece está CAÍDO; uno que no es del catálogo y no aparece, no se echa de
menos); jacobo dormido a propósito no es una caída; y por la respuesta NUNCA sale una IP ni
un id de cgroup, que es lo que llevan las etiquetas `instance` e `id` de Prometheus.
"""
import json

import pytest

import constelacion
import main
from conftest import FakeResponse

AHORA = 1_800_000_000.0


def _fila(valor, **etiquetas):
    return {"metric": etiquetas, "value": [AHORA, str(valor)]}


def _datos(**extra):
    """Lo que contesta un Prometheus sano: caja y jacobo arriba, unos pocos contenedores."""
    d = {
        "up": [
            _fila(1, __name__="up", job="node", maquina="caja", instance="node-exporter:9100"),
            _fila(1, __name__="up", job="node", maquina="jacobo", instance="100.64.0.1:9100"),
        ],
        "visto": [
            _fila(AHORA, name="backend", maquina="caja", id="/system.slice/docker-abc.scope"),
            _fila(AHORA, name="qwen", maquina="jacobo", id="/system.slice/docker-def.scope"),
            _fila(AHORA, name="prueba-suelta", maquina="jacobo"),
            _fila(AHORA, name="cadvisor", maquina="caja"),
            _fila(AHORA, name="Raro con espacios", maquina="caja"),
        ],
        "cpu": [_fila(0.25, name="backend", maquina="caja"), _fila(0.9, name="qwen", maquina="jacobo")],
        "memoria": [_fila(200e6, name="backend", maquina="caja")],
        "arranque": [_fila(86400, name="backend", maquina="caja"), _fila(120, name="qwen", maquina="jacobo")],
        "cpu_maquina": [_fila(0.2, maquina="caja"), _fila(0.4, maquina="jacobo")],
        "mem_maquina": [_fila(0.3, maquina="caja"), _fila(0.7, maquina="jacobo")],
        "temp_maquina": [_fila(55, maquina="caja"), _fila(40, maquina="jacobo")],
        "tunel": [_fila(250_000, maquina="jacobo")],
        "latencia": [_fila(0.07, maquina="jacobo")],
        "p100_arriba": [_fila(1, maquina="jacobo")],
        "p100_uso": [_fila(0.8, maquina="jacobo")],
        "p100_watios": [_fila(120, maquina="jacobo")],
        "p100_temp": [_fila(61, maquina="jacobo")],
        "p100_memoria": [_fila(16e9, maquina="jacobo", que="usada"), _fila(17e9, maquina="jacobo", que="total")],
        "turnos": [_fila(42, maquina="caja")],
    }
    d.update(extra)
    return d


def _servicio(r, sid):
    return next(s for s in r["servicios"] if s["id"] == sid)


def test_sano_todo_arriba_y_el_catalogo_que_falta_caido():
    r = constelacion.construir(_datos(), ahora_ts=AHORA)
    assert r["ok"] is True
    assert [n["estado"] for n in r["nucleos"]] == ["arriba", "arriba"]
    assert _servicio(r, "caja/backend")["estado"] == "arriba"
    # Del catálogo, no aparece: caído.
    assert _servicio(r, "caja/whatsapp")["estado"] == "caido"
    assert _servicio(r, "caja/whatsapp")["incidencias"]
    # Fuera del catálogo y visto: sale con su nombre.
    assert _servicio(r, "jacobo/prueba-suelta")["nombre"] == "prueba-suelta"
    # Los medidores no son servicios, y un nombre raro no sale.
    ids = {s["id"] for s in r["servicios"]}
    assert "caja/cadvisor" not in ids
    assert not any("Raro" in i for i in ids)
    assert r["resumen"]["caido"] == len([s for s in r["servicios"] if s["estado"] == "caido"])


def test_nombres_bonitos_fuera_del_catalogo_no_se_echan_de_menos():
    d = _datos(visto=_datos()["visto"] + [_fila(AHORA, name="gluetun", maquina="jacobo")])
    r = constelacion.construir(d, ahora_ts=AHORA)
    assert _servicio(r, "jacobo/gluetun")["nombre"] == "VPN"
    r = constelacion.construir(_datos(), ahora_ts=AHORA)
    assert not any(s["id"] == "jacobo/gluetun" for s in r["servicios"])


def test_la_p100_late_con_su_uso_y_lleva_su_halo():
    r = constelacion.construir(_datos(), ahora_ts=AHORA)
    q = _servicio(r, "jacobo/qwen")
    assert q["nombre"] == "Qwen · P100"
    assert q["metricas"]["gpu_uso"] == 0.8
    assert q["metricas"]["gpu_memoria"] == pytest.approx(16 / 17, abs=1e-3)
    assert q["temperatura"] == 61
    assert q["actividad"] >= 0.8
    # Arrancó hace dos minutos: se dice, pero no lo degrada.
    assert any("Arrancó" in i for i in q["incidencias"])
    assert q["estado"] == "arriba"


def test_actividad_logaritmica_quieto_en_reposo():
    assert constelacion._actividad(0.0001) == 0
    assert 0 < constelacion._actividad(0.01) < constelacion._actividad(0.3) < 1
    assert constelacion._actividad(5) == 1


def test_degradados_por_healthcheck_memoria_oom_y_calor():
    d = _datos(
        salud=[_fila(0, name="backend", maquina="caja")],
        oom=[_fila(2, name="qwen", maquina="jacobo")],
        temp_maquina=[_fila(91, maquina="caja"), _fila(40, maquina="jacobo")],
    )
    r = constelacion.construir(d, ahora_ts=AHORA)
    assert _servicio(r, "caja/backend")["estado"] == "degradado"
    assert _servicio(r, "jacobo/qwen")["estado"] == "degradado"
    caja = r["nucleos"][0]
    assert caja["estado"] == "degradado" and "91" in caja["incidencias"][0]


def test_jacobo_dormido_no_es_una_caida():
    d = _datos(up=[_fila(1, job="node", maquina="caja"), _fila(0, job="node", maquina="jacobo")])
    r = constelacion.construir(d, ahora_ts=AHORA, jacobo_durmiendo=True)
    assert r["nucleos"][1]["estado"] == "dormido"
    assert _servicio(r, "jacobo/qwen")["estado"] == "dormido"
    assert r["enlaces"][0]["estado"] == "dormido"
    # Despierto y sin contestar, sí.
    r = constelacion.construir(d, ahora_ts=AHORA, jacobo_durmiendo=False)
    assert r["nucleos"][1]["estado"] == "caido"
    assert _servicio(r, "jacobo/qwen")["estado"] == "sin_datos"


def test_el_vigilante_degrada_a_jacobo():
    r = constelacion.construir(_datos(), ahora_ts=AHORA, caidos_vigia={"jacobo"})
    assert r["nucleos"][1]["estado"] == "degradado"


def test_enlaces_tunel_y_uno_por_servicio():
    r = constelacion.construir(_datos(), ahora_ts=AHORA)
    tunel = r["enlaces"][0]
    assert tunel["tipo"] == "tunel" and tunel["bps"] == 250000 and tunel["latencia_ms"] == 70
    assert len(r["enlaces"]) == 1 + len(r["servicios"])
    assert all(e["de"] in ("caja", "jacobo") for e in r["enlaces"])


def test_sin_ips_ni_cgroups_en_la_respuesta():
    texto = json.dumps(constelacion.construir(_datos(), ahora_ts=AHORA))
    assert "100.64" not in texto and "docker-" not in texto and "9100" not in texto
    assert "instance" not in texto


def test_valores_basura_no_revientan():
    d = _datos(cpu=[{"metric": {"name": "backend", "maquina": "caja"}, "value": [AHORA, "NaN"]},
                    {"metric": {"name": "backend", "maquina": "caja"}}, {"metric": None}],
               up=[_fila(1, job="node", maquina="caja"), _fila(1, job="node", maquina="otra")])
    r = constelacion.construir(d, ahora_ts=AHORA)
    assert _servicio(r, "caja/backend")["metricas"]["cpu"] is None


# ── El endpoint ──

@pytest.fixture
def prom(monkeypatch):
    monkeypatch.setattr(main, "PROMETHEUS_URL", "http://prometheus:9090")
    main._constelacion_cache.update(ts=0.0, datos=None)
    monkeypatch.setattr(main, "_servicios_caidos", lambda: [])
    monkeypatch.setattr(main, "_jacobo_durmiendo", lambda *a, **k: False)
    yield
    main._constelacion_cache.update(ts=0.0, datos=None)


def test_endpoint_pide_sesion(client):
    assert client.get("/jarvis/constelacion").status_code in (401, 403)


def test_endpoint_sin_prometheus_configurado(client, auth_headers, monkeypatch):
    monkeypatch.setattr(main, "PROMETHEUS_URL", "")
    main._constelacion_cache.update(ts=0.0, datos=None)
    r = client.get("/jarvis/constelacion", headers=auth_headers)
    assert r.status_code == 200 and r.json()["ok"] is False
    main._constelacion_cache.update(ts=0.0, datos=None)


def test_endpoint_consulta_prometheus_y_cachea(client, auth_headers, mock_requests, prom):
    datos = _datos()

    def responder(url, **kw):
        consulta = kw["params"]["query"]
        nombre = next(k for k, q in constelacion.CONSULTAS.items() if q == consulta)
        return FakeResponse({"status": "success", "data": {"resultType": "vector",
                                                           "result": datos.get(nombre, [])}}, 200)

    mock_requests.add("GET", "/api/v1/query", responder)
    r = client.get("/jarvis/constelacion", headers=auth_headers)
    assert r.status_code == 200
    j = r.json()
    assert j["ok"] is True and _servicio(j, "caja/backend")["estado"] == "arriba"
    llamadas = len(mock_requests.called("GET", "/api/v1/query"))
    assert llamadas == len(constelacion.CONSULTAS)
    # Dentro de los diez segundos, de memoria.
    client.get("/jarvis/constelacion", headers=auth_headers)
    assert len(mock_requests.called("GET", "/api/v1/query")) == llamadas


def test_endpoint_prometheus_caido_no_es_un_500(client, auth_headers, mock_requests, prom):
    mock_requests.add("GET", "/api/v1/query", FakeResponse({"error": "no"}, 503))
    r = client.get("/jarvis/constelacion", headers=auth_headers)
    assert r.status_code == 200
    assert r.json() == {"ok": False, "motivo": "Prometheus no contesta"}
