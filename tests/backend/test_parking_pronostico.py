"""El pronóstico del parking de Deusto: cuántas plazas quedarán cuando él llegue.

Lo que se protege: que la cuenta sea la que se dice (serie con respuesta conocida), que con
pocos días o en un festivo diga que no lo sabe, que un día sin clase o un cero falso no
ensucien la media, que la web caída no guarde nada, que el tick no espere a la universidad y
que lo que se dice solo vaya en lo que ya se decía. Y, con meses inventados, que acierte más
que «lo mismo que ahora».
"""
import json
import math
import random
import threading
import time
from datetime import date, datetime, timedelta
from statistics import mean

import pytest

import main
import parking
from conftest import FakeResponse

TZ     = main.LOCAL_TZ
MARTES = date(2026, 12, 1)          # martes lectivo, sin festivos en las semanas de antes
# La curva de los días de mentira: 100 plazas hasta las 7, una menos por minuto, llena a las
# 8:40 y vacía desde las 14.
def _curva_fija(minuto: int, desvio: int = 0) -> int:
    if minuto >= 14 * 60:
        return 80
    return max(0, 100 - max(0, minuto - 7 * 60) + desvio)


def _dia(f=_curva_fija, desde=390, hasta=1200) -> dict:
    return {parking.hhmm(m): [f(m), 38] for m in range(desde, hasta + 1, 10)}


def _laborables(hasta: date, cuantos: int) -> list:
    dias, d = [], hasta - timedelta(days=1)
    while len(dias) < cuantos:
        if not parking.sin_clase(d):
            dias.append(d)
        d -= timedelta(days=1)
    return dias


def _serie(cuantos=10, hoy=MARTES, f=_curva_fija) -> dict:
    return {d.isoformat(): _dia(f) for d in _laborables(hoy, cuantos)}


def _a(hora: str, dia=MARTES) -> datetime:
    h, m = map(int, hora.split(":"))
    return datetime(dia.year, dia.month, dia.day, h, m, tzinfo=TZ)


# ── La cuenta ─────────────────────────────────────────────────────────────────

class TestLaCuenta:
    def test_un_dia_normal_sale_lo_de_siempre(self):
        p = parking.pronostico(_serie(), _a("07:10"), _a("08:20"), 90)
        assert (p["sabe"], p["plazas"], p["habitual"], p["hoy_va"]) == (True, 20, 20, 0)
        assert p["se_llena"] == "08:40"      # la primera muestra con cinco o menos
        assert parking.frase_llegada(p, _a("08:20"), _a("07:10")) == "A las 08:20 suelen quedar unas 20."

    def test_lo_que_hoy_va_distinto_pesa_la_mitad_a_los_90_minutos(self):
        p = parking.pronostico(_serie(), _a("07:00"), _a("08:30"), 80)     # hoy, 20 menos
        assert (p["habitual"], p["hoy_va"], p["plazas"]) == (10, -20, 0)
        p = parking.pronostico(_serie(), _a("07:00"), _a("08:00"), 60)     # 40 menos, a una hora
        assert p["plazas"] == round(40 - 40 * 0.5 ** (60 / 90))
        assert "calculo que quedarán unas 15; lo normal son 40" in \
            parking.frase_llegada(p, _a("08:00"), _a("07:00"))

    def test_si_va_justo_dice_antes_de_que_hora(self):
        p = parking.pronostico(_serie(), _a("07:00"), _a("08:30"), 100)
        assert (p["plazas"], p["llegar_antes"]) == (10, "08:25")
        assert parking.frase_consejo(p, _a("08:30"), _a("07:00"), 25) == \
            "Para encontrar sitio, salga antes de las 08:00."
        assert "llegue antes de las 08:25" in parking.frase_consejo(p, _a("08:30"), _a("07:00"))
        assert parking.frase_consejo(p, _a("08:30"), _a("07:59"), 25) == "Para encontrar sitio, salga ya."

    def test_si_lleva_horas_lleno_no_le_manda_ir_al_alba(self):
        p = parking.pronostico(_serie(), _a("07:00"), _a("12:00"), 100)
        assert (p["plazas"], p["llegar_antes"]) == (0, "")
        assert parking.frase_consejo(p, _a("12:00"), _a("07:00"), 25) == \
            "Cuente con que puede no haber sitio."

    def test_con_tres_martes_se_mira_contra_los_martes(self):
        # Los martes hay 40 plazas más que el resto de la semana.
        serie = {d.isoformat(): _dia(lambda m, x=40 if d.weekday() == 1 else 0: _curva_fija(m, x))
                 for d in _laborables(MARTES, 20)}
        p = parking.pronostico(serie, _a("07:00"), _a("08:30"), 140)
        assert (p["plazas"], p["comparado_con"]) == (50, "los martes")
        miercoles = MARTES + timedelta(days=1)
        assert parking.pronostico(serie, _a("20:30"), _a("08:30", miercoles))["plazas"] == 10

    def test_como_este_esta_tarde_no_cambia_lo_de_manana(self):
        manana = _a("08:20", MARTES + timedelta(days=1))
        p = parking.pronostico(_serie(), _a("18:00"), manana, 0)
        assert (p["plazas"], p["hoy_va"]) == (20, 0)
        assert parking.frase_llegada(p, manana, _a("18:00")).startswith("Mañana a las 08:20 ")

    def test_si_el_dato_no_da_para_un_numero_no_lo_da(self):
        serie = {d.isoformat(): _dia(lambda m, x=(i % 5) * 25: _curva_fija(m, x - 20))
                 for i, d in enumerate(_laborables(MARTES, 10))}
        p = parking.pronostico(serie, _a("06:30"), _a("08:30"))
        assert p["entre"][1] - p["entre"][0] > 40
        assert "suelen quedar entre" in parking.frase_llegada(
            {**p, "plazas": 12, "habitual": 12}, _a("08:30"), _a("06:30"))


# ── Lo que no se sabe ─────────────────────────────────────────────────────────

class TestNoLoSe:
    @pytest.mark.parametrize("cuantos", [0, 1, 4])
    def test_con_pocos_dias_no_hay_pronostico(self, cuantos):
        p = parking.pronostico(_serie(cuantos), _a("07:00"), _a("08:30"), 100)
        assert (p["sabe"], p["dias"], p["faltan"]) == (False, cuantos, 5 - cuantos)
        assert "plazas" not in p and parking.frase_llegada(p, _a("08:30"), _a("07:00")) == ""
        assert "aún no lo sé" in parking.frase_no_se(p)

    def test_con_cinco_si(self):
        assert parking.pronostico(_serie(5), _a("07:00"), _a("08:30"), 100)["sabe"] is True

    @pytest.mark.parametrize("dia, es", [
        (date(2026, 12, 8), True), (date(2026, 12, 25), True), (date(2027, 1, 5), True),
        (date(2027, 3, 26), True), (date(2027, 3, 29), True),      # Viernes Santo y Lunes de Pascua
        (date(2026, 12, 5), True), (date(2026, 12, 1), False), (date(2027, 1, 8), False)])
    def test_los_festivos_se_saben(self, dia, es):
        assert parking.sin_clase(dia) is es

    def test_y_los_del_curso_se_configuran(self):
        tramos = parking.tramos_sin_clase("2027-02-15..2027-02-17, 2027-03-19,basura,2027-13-40")
        assert tramos == [(date(2027, 2, 15), date(2027, 2, 17)), (date(2027, 3, 19),) * 2]
        assert parking.sin_clase(date(2027, 2, 16), tramos) and not parking.sin_clase(date(2027, 2, 18), tramos)

    def test_en_festivo_no_se_pronostica_ni_se_mira_la_web(self):
        festivo = date(2026, 12, 8)
        p = parking.pronostico(_serie(10, festivo), _a("07:00", festivo), _a("08:30", festivo), 100)
        assert p["sabe"] is False and "lectivo" in p["motivo"]
        assert parking.toca_muestra(_a("09:00", festivo)) is False
        assert parking.toca_muestra(_a("09:00")) and not parking.toca_muestra(_a("23:00"))

    def test_un_puente_o_un_marcador_clavado_no_ensucian_la_media(self):
        serie = _serie(12)
        raros = sorted(serie)[2:6]
        for d, f in zip(raros, (lambda m: 100, lambda m: 98 + m % 3, lambda m: 0, lambda m: 0)):
            serie[d] = _dia(f)
        p = parking.pronostico(serie, _a("07:00"), _a("08:30"), 100)
        assert (p["dias"], p["plazas"], p["entre"]) == (8, 10, [10, 10])

    def test_si_los_ultimos_dias_no_hubo_clase_no_se_fia(self):
        serie = _serie(12)
        for d in sorted(serie)[-2:]:
            serie[d] = _dia(lambda m: 100)
        p = parking.pronostico(serie, _a("07:00"), _a("08:30"), 100)
        assert p["sabe"] is False and "clase normal" in p["motivo"]

    def test_un_dia_a_medio_medir_no_cuenta(self):
        serie = _serie(4)
        serie[_laborables(MARTES, 5)[-1].isoformat()] = _dia(desde=720)
        assert parking.pronostico(serie, _a("07:00"), _a("08:30"), 100)["dias"] == 4

    def test_un_cero_suelto_es_un_fallo_y_uno_de_verdad_no(self):
        assert parking.puntos({"08:00": [80, 1], "08:10": [0, 1], "08:20": [78, 1]}) == [(480, 80), (500, 78)]
        assert parking.puntos({"08:00": [9, 1], "08:10": [0, 1], "08:20": [0, 1]}) == \
            [(480, 9), (490, 0), (500, 0)]
        assert parking.puntos({"08:00": [None, 1], "ayer": [3, 1], "08:10": "x", "08:20": [True, 1]}) == []

    def test_un_hueco_no_se_rellena(self):
        assert parking.valor([(480, 50), (500, 30)], 490) == 40
        assert parking.valor([(480, 50), (600, 30)], 490) is None
        assert parking.valor([(480, 50)], 470) is None

    def test_la_ultima_muestra_caduca(self):
        dias = {MARTES.isoformat(): {"08:00": [50, 1]}}
        assert parking.ultima(dias, _a("08:15")) == (50, "08:00")
        assert parking.ultima(dias, _a("08:30")) is None
        assert parking.ultima(dias, _a("07:50")) is None


# ── Validación: meses inventados contra la referencia tonta ───────────────────

def _mes_inventado(semilla: int, cuantos=30, hoy=MARTES) -> dict:
    """Días que se parecen sin repetirse: la hora punta se mueve un cuarto de hora, unos días
    va más gente, cada día de la semana tiene lo suyo, el marcador tiembla, se pierden
    muestras y dos días son de puente."""
    r = random.Random(semilla)
    por_dia = [r.uniform(-25, 25) for _ in range(5)]
    serie = {}
    for i, d in enumerate(_laborables(hoy, cuantos) + [hoy]):
        centro, gente = 8 * 60 + 25 + r.gauss(0, 12), 130 + por_dia[d.weekday()] + r.gauss(0, 14)
        puente = i in (6, 7)

        def plazas(m):
            if puente:
                return max(0, round(118 + r.gauss(0, 2)))
            entran = gente / (1 + math.exp(-(m - centro) / 22))
            salen = 0.55 * gente / (1 + math.exp(-(m - 14 * 60) / 35))
            return max(0, round(125 - entran + salen + r.gauss(0, 3)))
        serie[d.isoformat()] = {h: v for h, v in _dia(plazas).items() if r.random() > 0.05}
    return serie


def error_medio(horizonte: int, semillas=range(40), cuantos=30) -> tuple:
    """(error medio del pronóstico, el de «lo mismo que ahora»), en plazas, llegando entre
    las 7:30 y las 10:00."""
    nuestro, tonto = [], []
    for s in semillas:
        serie = _mes_inventado(s, cuantos)
        hoy = parking.puntos(serie.pop(MARTES.isoformat()))
        for llega in range(450, 601, 30):
            ahora = llega - horizonte
            real, visto = parking.valor(hoy, llega), parking.valor(hoy, ahora)
            if real is None or visto is None:
                continue
            p = parking.pronostico(serie, _a(parking.hhmm(ahora)), _a(parking.hhmm(llega)), round(visto))
            assert p["sabe"]
            nuestro.append(abs(p["plazas"] - real))
            tonto.append(abs(visto - real))
    return mean(nuestro), mean(tonto)


@pytest.mark.parametrize("horizonte", [30, 60])
def test_acierta_bastante_mas_que_decir_lo_de_ahora(horizonte):
    nuestro, tonto = error_medio(horizonte, range(12))
    assert nuestro < 0.6 * tonto


# ── El enganche ───────────────────────────────────────────────────────────────

def _html(general, dbs="038"):
    def celdas(cifras):
        return "".join(f'<td><img src="images/number{c}.png" /></td>' for c in cifras)
    return (f'<div id="UpdatePanel2"><table><tr>{celdas(dbs)}</tr></table>\n</div>'
            f'<div id="UpdatePanel1"><table><tr>{celdas(general)}</tr></table>\n</div>')


def _ev(hora, titulo="Algoritmia", lugar="", dia=MARTES, **mas):
    ini = _a(hora, dia)
    return {"id": f"ev-{hora}-{titulo}", "title": titulo, "location": lugar,
            "start": ini.isoformat(), "end": (ini + timedelta(hours=1)).isoformat(), **mas}


@pytest.fixture
def casa(monkeypatch, tmp_path):
    """El backend a las 7:00 de un martes lectivo, en casa, con el fichero en un temporal."""
    class Casa:
        fichero = tmp_path / "parking.json"
        lugar, trayecto, clases, eventos, html, status, webs = "casa", 25, [], [], _html("100"), 200, 0

        def hora(self, h, dia=MARTES):
            monkeypatch.setattr(main, "_ahora_local", lambda: _a(h, dia))

        def con(self, serie):
            self.fichero.write_text(json.dumps(serie), encoding="utf-8")
            main._parking_estado["dias"] = None

    c = Casa()

    def _get(url, **kw):
        assert url == main.PARKING_DEUSTO_URL
        c.webs += 1
        if c.status is None:
            raise main.requests.ConnectionError("caída")
        return FakeResponse(text=c.html, status_code=c.status)
    monkeypatch.setattr(main.http, "get", _get)
    monkeypatch.setattr(main, "_parking_deusto_cache", {})
    monkeypatch.setattr(main, "PARKING_MUESTREO", True)
    monkeypatch.setattr(main, "PARKING_FICHERO", str(c.fichero))
    monkeypatch.setattr(main, "_parking_estado", {"dias": None, "intento": 0.0, "fallos": 0})
    monkeypatch.setattr(main, "_parking_citas_cache", {"ts": 0.0, "dia": None, "citas": None})
    monkeypatch.setattr(main, "_lugar_actual_seguro", lambda: {"lugar": c.lugar})
    monkeypatch.setattr(main, "_parking_trayecto", lambda: c.trayecto)
    monkeypatch.setattr(main, "get_events", lambda credentials=None: {"events": c.eventos})
    monkeypatch.setattr(main, "get_class_events", lambda credentials=None: {"events": c.clases})
    c.hora("07:00")
    return c


def _esperar_muestra():
    assert main._parking_en_curso.acquire(timeout=5)
    main._parking_en_curso.release()


class TestLaMemoria:
    def test_guarda_lo_que_lee(self, casa):
        casa.html = _html("084")
        assert main._parking_tick_seguro() == {}
        _esperar_muestra()
        assert json.loads(casa.fichero.read_text()) == {"2026-12-01": {"07:00": [84, 38]}}

    @pytest.mark.parametrize("html, status", [
        ("", 503), ("", None), ("<html>otra cosa</html>", 200), (_html(["57", "57", "57"]), 200),
        ('<div id="UpdatePanel1"><img src="images/cero.svg"/></div>', 200)])
    def test_caida_o_cambiada_no_guarda_nada_y_menos_un_cero(self, casa, html, status):
        casa.html, casa.status = html, status
        assert main._j_parking_deusto()["ok"] is False
        assert main._parking_muestrear(_a("07:00")) is False
        assert not casa.fichero.exists() and main._parking_dias() == {}

    def test_un_cero_de_verdad_si_se_guarda(self, casa):
        casa.html = _html("000")
        assert main._parking_muestrear(_a("09:00")) is True
        assert main._parking_dias() == {"2026-12-01": {"09:00": [0, 38]}}

    def test_el_tick_no_espera_a_la_web_ni_amontona_peticiones(self, casa, monkeypatch):
        seguir, veces = threading.Event(), []

        def _lenta():
            veces.append(1)
            seguir.wait(5)
            return {"ok": False, "error": "x"}
        monkeypatch.setattr(main, "_j_parking_deusto", _lenta)
        inicio = time.monotonic()
        main._parking_tick_seguro()
        main._parking_estado["intento"] = 0.0      # como si ya tocara otra
        main._parking_tick_seguro()
        assert time.monotonic() - inicio < 1
        seguir.set()
        _esperar_muestra()
        assert len(veces) == 1

    def test_una_cada_diez_minutos_y_solo_en_horario_lectivo(self, casa):
        for _ in range(3):
            main._parking_tick_seguro()
            _esperar_muestra()
        assert casa.webs == 1
        for hora, dia in (("23:00", MARTES), ("09:00", date(2026, 12, 8)), ("09:00", date(2026, 12, 5))):
            main._parking_estado["intento"], _ = 0.0, main._parking_deusto_cache.clear()
            casa.hora(hora, dia)
            main._parking_tick_seguro()
            _esperar_muestra()
        assert casa.webs == 1

    def test_si_revienta_no_tumba_el_tick_y_queda_libre(self, casa, monkeypatch):
        monkeypatch.setattr(main, "_j_parking_deusto", lambda: 1 / 0)
        assert main._parking_tick_seguro() == {}
        _esperar_muestra()

    def test_corre_en_el_tick(self):
        assert "_parking_tick_seguro" in main.ha_brief_tick.__code__.co_names

    def test_un_fichero_que_no_se_deja_leer_no_se_pisa(self, casa, monkeypatch):
        casa.con(_serie(3))
        antes = casa.fichero.read_text()

        def _no(*a, **k):
            raise PermissionError("no")
        monkeypatch.setattr("builtins.open", _no)
        assert main._parking_muestrear(_a("07:00")) is False
        monkeypatch.undo()
        assert casa.fichero.read_text() == antes

    def test_uno_roto_se_aparta(self, casa):
        casa.fichero.write_text("{a medias", encoding="utf-8")
        assert main._parking_muestrear(_a("07:00")) is True
        assert casa.fichero.with_name("parking.json.roto").read_text() == "{a medias"

    def test_lo_viejo_se_olvida(self, casa):
        casa.con({"2026-06-01": {"08:00": [5, 5]}, "2026-11-30": {"08:00": [5, 5]}})
        main._parking_muestrear(_a("07:00"))
        assert sorted(main._parking_dias()) == ["2026-11-30", "2026-12-01"]

    def test_una_hora_sin_web_se_avisa_una_vez(self, casa, caplog):
        casa.status = 503
        with caplog.at_level("WARNING"):
            for _ in range(10):
                main._parking_muestrear(_a("07:00"))
        assert len([r for r in caplog.records if "lecturas seguidas" in r.message]) == 1


class TestLaRespuesta:
    def test_con_pocos_datos_da_el_de_ahora_y_dice_que_no_sabe(self, casa, monkeypatch):
        casa.con(_serie(2))
        monkeypatch.setattr(main, "_parking_trayecto", lambda: pytest.fail("no hace falta Maps"))
        r = main._j_parking_llegada()
        assert r["ok"] and r["general"] == 100
        assert r["frase"] == ("Quedan 100 plazas en el parking general de Deusto. Cuántas quedarán "
                              "luego aún no lo sé: me faltan 3 días de clase por medir.")

    def test_con_clase_a_las_nueve_dice_cuando_salir(self, casa):
        casa.con(_serie())
        casa.clases = [_ev("08:40")]
        r = main._j_parking_llegada()
        assert r["frase"] == ("Quedan 100 plazas en el parking general de Deusto. A las 08:30 suelen "
                              "quedar unas 10. Para encontrar sitio, salga antes de las 08:00.")
        assert r["pronostico"]["llegada"] == "08:30" and "Algoritmia" not in json.dumps(r)

    def test_de_camino_cuenta_el_trafico_y_no_la_clase(self, casa):
        casa.con(_serie())
        casa.clases, casa.lugar, casa.trayecto = [_ev("11:00")], "fuera", 40
        assert main._j_parking_llegada()["pronostico"]["llegada"] == "07:40"

    def test_en_la_uni_solo_lo_de_ahora(self, casa):
        casa.con(_serie())
        casa.lugar = "uni"
        assert main._j_parking_llegada()["frase"] == "Quedan 100 plazas en el parking general de Deusto."

    def test_preguntando_por_una_hora(self, casa):
        casa.con(_serie())
        assert "A las 08:20 suelen quedar unas 20." in main._j_parking_llegada("8:20")["frase"]
        assert "Mañana a las 06:50 suelen quedar unas 100." in main._j_parking_llegada("06:50")["frase"]
        assert main._j_parking_llegada("a las diez")["ok"] is False

    def test_con_la_web_caida_lo_dice_y_da_lo_que_suele_haber(self, casa):
        casa.con(_serie())
        casa.status, casa.clases = 503, [_ev("08:30")]
        r = main._j_parking_llegada()
        assert "da error 503. No sé cuántas quedan ahora. A las 08:20 suelen quedar unas 20." in r["frase"]
        assert "general" not in r

    def test_con_la_web_caida_y_sin_datos_no_es_un_ok(self, casa):
        casa.status = None
        assert main._j_parking_llegada()["ok"] is False

    def test_si_el_pronostico_falla_queda_el_dato(self, casa, monkeypatch):
        monkeypatch.setattr(main, "_parking_dias", lambda: 1 / 0)
        assert main._j_parking_llegada() == main._j_parking_deusto()

    def test_es_la_herramienta(self):
        assert main._JARVIS_HERRAMIENTAS["parking_deusto"]["fn"] is main._j_parking_llegada


class TestAQueVa:
    @pytest.mark.parametrize("evento, de_clases, va", [
        (_ev("09:00"), True, True),
        (_ev("09:00", "Examen de Redes"), False, True),
        (_ev("09:00", "Examen de Redes", "Aula 214"), False, True),
        (_ev("09:00", "Examen de conducir", "Calle Mayor 3"), False, False),
        (_ev("09:00", "Dentista", "Deusto, Bilbao"), False, False),
        (_ev("09:00", "Charla", "Universidad de Deusto, Bilbao"), False, True),
        (_ev("09:00", lugar="https://meet.google.com/abc"), True, False),
        (_ev("23:59", f"{main.ENTREGAS_MARKER} Entrega de Redes"), True, False),
        (_ev("00:00", isAllDay=True), True, False),
        (_ev("09:00", dia=MARTES + timedelta(days=1)), True, False),
    ])
    def test_lo_que_es_en_el_campus(self, evento, de_clases, va):
        horas = main._parking_horas([] if de_clases else [evento], [evento] if de_clases else [], MARTES)
        assert bool(horas) is va

    def test_un_calendario_caido_no_se_recuerda(self, casa, monkeypatch):
        monkeypatch.setattr(main, "get_events", lambda credentials=None: {"error": "No autenticado"})
        assert main._parking_citas(_a("07:00")) is None
        monkeypatch.setattr(main, "get_events", lambda credentials=None: {"events": [_ev("09:00", "Examen")]})
        assert main._parking_citas(_a("07:00")) == [_a("09:00")]
        assert main._parking_citas(_a("07:00"), leer=False) == [_a("09:00")]


class TestDondeSeDice:
    def test_en_el_saludo_por_costumbre_sin_salir_a_la_red(self, casa, monkeypatch):
        casa.con(_serie())
        casa.clases = [_ev("08:40")]
        main._parking_citas(_a("07:00"))                 # lo que deja mirado el hilo del tick
        for nombre in ("get_events", "get_class_events", "_parking_trayecto"):
            monkeypatch.setattr(main, nombre, lambda *a, **k: pytest.fail("a la red, no"))
        d = main._saludo_decir("habito:parking_deusto", _a("07:00"))
        assert d["frase"] == ("Señor, quedan 100 plazas en el parking general de Deusto. A las 08:30 "
                              "suelen quedar unas 10. Para aparcar sin problema, llegue antes de las 08:25.")

    def test_el_saludo_sin_datos_es_el_de_antes(self, casa):
        assert main._saludo_decir("parking", _a("08:00"), 3.0)["frase"] == \
            "Señor, quedan 100 plazas en el parking general de Deusto."

    def test_el_saludo_de_camino_cuenta_los_kilometros(self, casa):
        casa.con(_serie())
        casa.lugar, casa.html = "fuera", _html("050")
        assert "A las 08:12 " in main._saludo_decir("parking", _a("07:50"), 8.0)["frase"]

    def test_en_el_sal_ya_de_un_examen_y_en_ningun_otro(self, casa):
        casa.con(_serie())
        examen, padel = _ev("08:30", "Examen de Redes"), _ev("08:30", "Pádel", "Polideportivo")
        for ev in (examen, padel):
            ev["ini"] = _a("08:30")
        cache = {"eventos": [examen, padel]}
        assert main._parking_para_salir({"huella": main._huella_salir(examen)}, cache) == \
            " Parking de Deusto: a las 08:20 suelen quedar unas 20."
        assert main._parking_para_salir({"huella": main._huella_salir(padel)}, cache) == ""
        assert main._parking_para_salir({"huella": "salir:vieja"}, cache) == ""
        assert main._parking_para_salir({"huella": main._huella_salir(examen)}, {}) == ""
        assert casa.webs == 0

    def test_el_aviso_sale_con_el_parking_y_el_mismo_titulo(self, casa, mock_requests, monkeypatch):
        casa.con(_serie())
        examen = {**_ev("08:30", "Examen de Redes"), "ini": _a("08:30")}
        fila = {"id": "11111111-1111-4111-8111-111111111111", "regla": "salir", "prioridad": 1,
                "cuando": _a("06:55").isoformat(), "texto": "Sal a las 07:55 para «Examen de Redes».",
                "huella": main._huella_salir(examen), "voz": False}
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([fila]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([fila]))
        monkeypatch.setattr(main, "_eventos_con_fecha_o_none", lambda dias=1: [examen])
        monkeypatch.setattr(main, "_en_clase", lambda: None)
        monkeypatch.setattr(main, "_llamada_cotidiana_segura", lambda *a: False)
        dichos = []
        monkeypatch.setattr(main, "_notificar", lambda titulo, texto, **k: dichos.append((titulo, texto)) or "móvil")
        monkeypatch.setattr(main.http, "get", mock_requests.get)
        assert main._despachar_recordatorios()["recordatorios"] == 1
        assert dichos == [("⏰ Sal a las 07:55 para «Examen de Redes».",
                           "Sal a las 07:55 para «Examen de Redes». Parking de Deusto: a las 08:20 "
                           "suelen quedar unas 20.\n\n— Jarvis")]

    def test_en_el_resumen_los_dias_de_clase(self, casa):
        casa.con(_serie())
        d = main._brief_parking([], [_ev("08:40"), _ev("11:00")])
        assert d == {"para": "08:40", "frase": "A las 08:30 suelen quedar unas 10. "
                                               "Para encontrar sitio, salga antes de las 08:00."}
        assert main._brief_parking([_ev("19:00", "Pádel")], []) == {}
        assert casa.webs == 0

    def test_el_resumen_sin_datos_dice_lo_medido_y_que_no_sabe(self, casa):
        assert main._brief_parking([], [_ev("08:40")]) == {}
        casa.con({MARTES.isoformat(): {"06:50": [84, 38]}})
        assert main._brief_parking([], [_ev("08:40")])["frase"] == (
            "A las 06:50 quedaban 84 plazas. Cuántas quedarán luego aún no lo sé: "
            "me faltan 5 días de clase por medir.")

    def test_va_debajo_de_las_clases(self):
        base = {"dia_semana": "martes", "fecha": "2026-12-01", "zona": "Europe/Madrid", "agenda": [],
                "clases": [], "entregas": [], "clima": {}, "salud": {}, "entrenamiento": {}}
        con = main.render_brief_texto({**base, "parking": {"para": "09:00", "frase": "Suelen quedar 10."}})
        assert "Parking de Deusto, para llegar a lo de las 09:00: Suelen quedar 10." in con
        assert "Parking" not in main.render_brief_texto(base)
