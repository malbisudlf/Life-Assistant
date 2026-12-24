"""Tests de los recordatorios: lo único que hace que Jarvis hable sin que le hablen.

Lo que se comprueba es que un aviso no se pierda ni se duplique, que es donde fallan
estas cosas: la reserva tiene que ser atómica (como el INSERT del resumen diario) y un
fallo de SMTP no puede consumir el recordatorio.
"""
import uuid
from datetime import datetime, timedelta, timezone

import pytest

import main
from conftest import FakeResponse

CABECERA = {"X-Auth-Token": "ha-poll-token"}


@pytest.fixture
def correos(monkeypatch):
    enviados = []
    monkeypatch.setattr(main, "enviar_correo", lambda asunto, cuerpo: enviados.append((asunto, cuerpo)))
    return enviados


def _manana(hora="09:00"):
    dia = (datetime.now(main.LOCAL_TZ) + timedelta(days=1)).date().isoformat()
    return dia, hora


class TestApuntarRecordatorio:
    def test_guarda_uno_para_manana(self, mock_requests):
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([{"id": "r-1"}]))
        dia, hora = _manana()
        r = main._j_recordarme("llamar al dentista", dia, hora)
        assert r["ok"] is True
        guardado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert guardado["texto"] == "llamar al dentista"
        # Se guarda en UTC: la hora local es de quien la dice, no de la base de datos.
        assert guardado["cuando"].endswith("+00:00")

    @pytest.mark.parametrize("dia, hora, utc", [
        ("2099-12-25", "09:00", "2099-12-25T08:00:00+00:00"),
        ("2099-12-25", "00:20", "2099-12-24T23:20:00+00:00"),   # recién pasada la medianoche
        ("2099-07-10", "00:30", "2099-07-09T22:30:00+00:00")])
    def test_el_dia_que_se_pide_es_el_que_se_dice_y_el_que_se_lista(self, mock_requests, dia, hora, utc):
        """El 2026-12-24 el simulador acusó a Jarvis de apuntar el sábado lo pedido para el
        viernes. Era el simulador; esto es lo que demuestra que por aquí no puede pasar."""
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([{"id": "r-1"}]))
        assert main._j_recordarme("entregar el trabajo", dia, hora)["cuando"] == f"{dia} {hora}"
        guardado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["cuando"]
        assert guardado == utc
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([{"id": "r-1", "cuando": guardado, "texto": "x"}]))
        assert main._j_mis_recordatorios()["recordatorios"][0]["cuando"] == f"{dia} {hora}"

    def test_rechaza_una_hora_que_ya_paso(self, mock_requests):
        r = main._j_recordarme("tarde", "2020-01-01", "09:00")
        assert r["ok"] is False
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_rechaza_una_fecha_que_no_existe(self, mock_requests):
        assert main._j_recordarme("algo", "2030-02-30", "09:00")["ok"] is False

    def test_rechaza_formatos_raros(self, mock_requests):
        assert main._j_recordarme("algo", "mañana", "por la tarde")["ok"] is False

    def test_exige_saber_de_que_avisar(self, mock_requests):
        dia, hora = _manana()
        assert main._j_recordarme("   ", dia, hora)["ok"] is False

    def test_no_deja_acumular_infinitos(self, mock_requests):
        pendientes = [{"id": f"r-{i}"} for i in range(main.RECORDATORIOS_MAX + 1)]
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse(pendientes))
        dia, hora = _manana()
        assert main._j_recordarme("uno más", dia, hora)["ok"] is False

    def test_cancelar_exige_un_id_de_verdad(self, mock_requests):
        assert main._j_cancelar_recordatorio("el del dentista")["ok"] is False
        assert not mock_requests.called("DELETE", "jarvis_recordatorios")

    def test_cancelar_borra_con_un_id_valido(self, mock_requests):
        rid = str(uuid.uuid4())
        mock_requests.add("DELETE", "jarvis_recordatorios", FakeResponse([], 204))
        assert main._j_cancelar_recordatorio(rid) == {"ok": True, "id": rid}

    def test_cancelar_si_falla_supabase_no_finge_que_borro(self, mock_requests):
        rid = str(uuid.uuid4())
        mock_requests.add("DELETE", "jarvis_recordatorios", FakeResponse({}, 500))
        with pytest.raises(main.HTTPException):
            main._j_cancelar_recordatorio(rid)


class TestMisRecordatorios:
    """La herramienta que lista lo pendiente: pasar de UTC (la tabla) a hora local (en
    lo que piensa quien pregunta) sin que un valor mal formado tumbe el resto."""

    def test_lista_en_hora_local_y_no_en_utc(self, mock_requests):
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([
            {"id": "r-1", "cuando": "2026-08-17T07:00:00+00:00", "texto": "llamar al dentista"},
        ]))
        r = main._j_mis_recordatorios()
        assert r["recordatorios"][0]["texto"] == "llamar al dentista"
        # Verano en Madrid: las 07:00 UTC de la tabla son las 09:00 locales.
        assert r["recordatorios"][0]["cuando"].endswith("09:00")

    def test_uno_mal_formado_no_se_lleva_por_delante_a_los_demas(self, mock_requests):
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([
            {"id": "r-roto", "cuando": "esto-no-es-una-fecha", "texto": "raro"},
            {"id": "r-2", "cuando": "2026-08-17T07:00:00+00:00", "texto": "bueno"},
        ]))
        r = main._j_mis_recordatorios()
        assert [x["id"] for x in r["recordatorios"]] == ["r-2"]

    def test_si_falla_supabase_no_hay_lista_que_dar(self, mock_requests):
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse({}, 500))
        with pytest.raises(main.HTTPException):
            main._j_mis_recordatorios()


class TestDespacho:
    def _vencido(self, mock_requests, texto="llamar al dentista"):
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([{
            "id": "11111111-2222-3333-4444-555555555555",
            "cuando": "2026-08-08T09:00:00+00:00",
            "texto": texto,
        }]))

    def test_manda_el_correo_y_lo_marca(self, mock_requests, correos):
        self._vencido(mock_requests)
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))
        assert main._despachar_recordatorios() == {"recordatorios": 1}
        assert "llamar al dentista" in correos[0][0]
        reserva = mock_requests.called("PATCH", "jarvis_recordatorios")[0][2]["json"]
        # `enviado_at` es lo que cuenta el presupuesto diario: sin él no se sabe
        # cuántos avisos han salido hoy, solo cuáles estaban programados para hoy.
        assert reserva["enviado"] is True and reserva["enviado_at"]

    def test_si_otro_tick_se_lo_llevo_no_se_manda_dos_veces(self, mock_requests, correos):
        """La reserva ES la pregunta: un PATCH condicional que no devuelve fila significa
        que otro se adelantó. Con un GET previo, dos ticks solapados mandan dos correos."""
        self._vencido(mock_requests)
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([]))
        assert main._despachar_recordatorios() == {"recordatorios": 0}
        assert correos == []

    def test_si_el_correo_falla_se_libera_para_reintentarlo(self, mock_requests, monkeypatch):
        """Un fallo transitorio de SMTP no puede consumir el recordatorio."""
        self._vencido(mock_requests)
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))

        def _revienta(asunto, cuerpo):
            raise RuntimeError("SMTP caído")
        monkeypatch.setattr(main, "enviar_correo", _revienta)

        assert main._despachar_recordatorios() == {"recordatorios": 0}
        liberado = mock_requests.called("PATCH", "jarvis_recordatorios")[-1][2]["json"]
        # Se limpia también `enviado_at`: si se quedara puesto, el aviso liberado
        # seguiría contando contra el presupuesto de hoy sin haberse entregado.
        assert liberado == {"enviado": False, "enviado_at": None}

    def test_un_fallo_de_supabase_no_revienta(self, mock_requests, correos):
        """El tick existe sobre todo para el resumen diario: esto no puede tumbarlo."""
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([], 500))
        assert main._despachar_recordatorios() == {"recordatorios": 0}


class TestElRelojEsElTickDeHa:
    def test_el_tick_despacha_aunque_no_sea_la_hora_del_resumen(
            self, client, mock_requests, correos, monkeypatch):
        """Antes de la hora tope el tick no manda el resumen, pero sí los recordatorios:
        es el único reloj que hay, porque Fly escala a cero."""
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: datetime(2026, 8, 8, 7, 0, tzinfo=main.LOCAL_TZ))
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([{
            "id": "11111111-2222-3333-4444-555555555555",
            "cuando": "2026-08-08T05:00:00+00:00",
            "texto": "tomar la pastilla",
        }]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))

        r = client.post("/ha/brief-tick", headers=CABECERA)
        assert r.status_code == 200
        assert r.json() == {"enviado": False, "motivo": "aún no es la hora tope",
                            "recordatorios": 1}
        assert len(correos) == 1

    def test_sigue_haciendo_falta_el_token(self, client):
        assert client.post("/ha/brief-tick").status_code == 403


class TestAvisoDeReloj:
    """El dato de una noche sin medir no se recupera: el aviso vale antes de dormir o
    no vale. Y no puede regañar por algo que no ha pasado — de ahí que un día sin datos
    de ninguna fuente no dispare nada.
    """

    NOCHE = datetime(2026, 8, 8, 22, 0, tzinfo=main.LOCAL_TZ)

    def _salud(self, mock_requests, filas):
        mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse(filas))

    def _fila(self, nombre, valor, dias, hoy=None):
        fecha = (hoy or self.NOCHE.date()) - timedelta(days=dias)
        return {"metric_date": fecha.isoformat(), "metric_name": nombre,
                "value": valor, "extra": {}}

    @pytest.fixture(autouse=True)
    def _de_noche(self, monkeypatch):
        monkeypatch.setattr(main, "_ahora_local", lambda: self.NOCHE)

    def test_avisa_si_hoy_no_hay_rastro_del_reloj(self, mock_requests):
        self._salud(mock_requests, [self._fila("step_count", 9000, 0)])
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._avisar_reloj_si_toca() == {"aviso_reloj": True}
        apuntado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert "Hoy no hay ni un dato del reloj" in apuntado["texto"]
        assert "cargador" in apuntado["texto"]

    def test_no_avisa_si_lo_llevas_puesto(self, mock_requests):
        self._salud(mock_requests, [
            self._fila("heart_rate", 70, 0), self._fila("step_count", 9000, 0),
            self._fila("sleep_analysis", 7.2, 1), self._fila("heart_rate", 70, 1),
        ])
        assert main._avisar_reloj_si_toca() == {}
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_un_dia_sin_datos_de_nada_no_dispara_el_aviso(self, mock_requests):
        """No llegó nada: puede ser el reloj o la sincronización, y no se sabe cuál."""
        self._salud(mock_requests, [])
        assert main._avisar_reloj_si_toca() == {}
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_avisa_por_la_racha_de_noches_aunque_hoy_lo_lleves_de_dia(self, mock_requests):
        self._salud(mock_requests, [
            self._fila("heart_rate", 70, 0),                       # hoy: puesto de día
            *[self._fila("step_count", 9000, i) for i in range(4)],  # datos todos los días
            self._fila("sleep_analysis", 7.2, 3),                  # la última noche medida
        ])
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._avisar_reloj_si_toca() == {"aviso_reloj": True}
        texto = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert "2 noches sin medir" in texto

    def test_antes_de_la_hora_no_hace_nada_ni_consulta(self, mock_requests, monkeypatch):
        """El tick pasa cada 5 min: fuera de la ventana tiene que salir sin tocar nada."""
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: datetime(2026, 8, 8, 12, 0, tzinfo=main.LOCAL_TZ))
        assert main._avisar_reloj_si_toca() == {}
        assert not mock_requests.called("GET", "/rest/v1/health_metrics")

    def test_el_id_es_el_del_dia_para_que_el_segundo_choque(self, mock_requests):
        """La idempotencia es el 409 contra la clave primaria, como en brief_envios: dos
        ticks solapados generan el MISMO id y solo uno entra."""
        self._salud(mock_requests, [self._fila("step_count", 9000, 0)])
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._avisar_reloj_si_toca()
        primero = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["id"]
        assert primero == main._uuid_aviso_reloj("2026-08-08")
        assert primero != main._uuid_aviso_reloj("2026-08-09")

    def test_un_409_no_es_un_error(self, mock_requests):
        self._salud(mock_requests, [self._fila("step_count", 9000, 0)])
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse(None, 409, "duplicate key"))
        assert main._avisar_reloj_si_toca() == {}

    def test_dos_veces_en_el_mismo_dia_no_repiten_la_consulta(self, mock_requests):
        self._salud(mock_requests, [self._fila("step_count", 9000, 0)])
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._avisar_reloj_si_toca()
        main._avisar_reloj_si_toca()
        # Solo la consulta del USO del reloj: la de la hora habitual de dormir es otra
        # (filtra por sleep_analysis) y tiene su propia caché diaria.
        uso = [c for c in mock_requests.called("GET", "/rest/v1/health_metrics")
               if "sleep_analysis" not in c[1]]
        assert len(uso) == 1

    def test_un_fallo_leyendo_la_salud_no_tumba_el_tick(self, mock_requests):
        mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse(None, 500, "boom"))
        assert main._avisar_reloj_si_toca() == {}
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_apagado_por_env_no_hace_nada(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "RELOJ_AVISO", False)
        assert main._avisar_reloj_si_toca() == {}
        assert not mock_requests.called("GET", "/rest/v1/health_metrics")


class TestVigilanteDeIngesta:
    """El fallo que más veces ha ocurrido en este proyecto es el silencio: el 409 del
    upsert, el 400 del envoltorio y el JWT caducado del agente dejaron de traer datos sin
    que nada diera error. Lo que se comprueba aquí es que la AUSENCIA se note, y que no
    se confunda con "no he podido preguntar".
    """

    # Antes de la hora tope del resumen: lo que se prueba es el vigilante, no el correo.
    AHORA = datetime(2026, 8, 8, 8, 0, tzinfo=main.LOCAL_TZ)

    @pytest.fixture(autouse=True)
    def _encendido(self, monkeypatch):
        monkeypatch.setattr(main, "INGESTA_VIGILAR", True)
        monkeypatch.setattr(main, "_ahora_local", lambda: self.AHORA)

    def _ultima_escritura(self, mock_requests, horas):
        cuando = datetime.now(main.timezone.utc) - timedelta(hours=horas)
        mock_requests.add("GET", "/rest/v1/health_metrics",
                          FakeResponse([{"created_at": cuando.isoformat()}]))

    def test_calla_si_la_ingesta_va_al_dia(self, mock_requests, caplog):
        self._ultima_escritura(mock_requests, 3)
        assert main._vigilar_ingesta() == {}
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_las_horas_en_casa_no_cuentan_como_ingesta(self, mock_requests):
        """Home Assistant crea una fila de `time_at_home` cada medianoche, con móvil o
        sin él: contándola, la última escritura nunca pasaba de un día y el vigilante no
        podía avisar jamás. Se pregunta solo por lo que manda el móvil."""
        self._ultima_escritura(mock_requests, 3)
        main._vigilar_ingesta()
        url = mock_requests.called("GET", "/rest/v1/health_metrics")[0][1]
        assert f"metric_name=neq.{main.PRESENCE_METRIC}" in url

    def test_el_atasco_tampoco_culpa_a_home_assistant(self, mock_requests):
        mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse([]))
        main._ultima_exportacion()
        url = mock_requests.called("GET", "/rest/v1/health_metrics")[0][1]
        assert f"metric_name=neq.{main.PRESENCE_METRIC}" in url

    def test_un_dia_de_silencio_se_registra(self, mock_requests, caplog):
        """Por logger.error a propósito: así sale en app_logs, en el panel de ajustes y en
        el diagnóstico de Jarvis sin ningún camino nuevo."""
        self._ultima_escritura(mock_requests, 30)
        with caplog.at_level("ERROR"):
            assert main._vigilar_ingesta() == {"ingesta_silenciosa_horas": 30}
        assert "sin recibir un solo dato de salud" in caplog.text
        # Todavía no hay correo: un registro basta mientras se pueda mirar el panel.
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_dos_dias_de_silencio_ya_son_un_correo(self, mock_requests):
        self._ultima_escritura(mock_requests, 50)
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        r = main._vigilar_ingesta()
        assert r == {"ingesta_silenciosa_horas": 50, "aviso_ingesta": True}
        apuntado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert "50 h sin que llegue ningún dato" in apuntado["texto"]

    def test_el_id_es_el_del_dia_para_que_el_segundo_choque(self, mock_requests):
        """Misma idempotencia que el aviso del reloj: el 409 contra la clave primaria es
        lo que impide un correo por hora."""
        self._ultima_escritura(mock_requests, 50)
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._vigilar_ingesta()
        apuntado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert apuntado["id"] == str(uuid.uuid5(
            uuid.NAMESPACE_URL, "life-assistant:ingesta-muda:2026-08-08"))

    def test_un_409_no_es_un_error(self, mock_requests):
        self._ultima_escritura(mock_requests, 50)
        mock_requests.add("POST", "jarvis_recordatorios",
                          FakeResponse(None, 409, "duplicate key"))
        assert main._vigilar_ingesta() == {"ingesta_silenciosa_horas": 50}

    def test_si_no_se_puede_preguntar_se_calla(self, mock_requests):
        """"No he podido preguntar" no es "no ha llegado nada" — la moraleja del agente
        PC, aquí por el otro lado: avisar con esto sería acusar a la ingesta de un fallo
        de Supabase."""
        mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse(None, 500, "boom"))
        assert main._vigilar_ingesta() == {}
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_la_tabla_vacia_no_es_silencio(self, mock_requests):
        mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse([]))
        assert main._vigilar_ingesta() == {}

    def test_solo_consulta_una_vez_por_hora(self, mock_requests):
        """El tick pasa cada 5 minutos: sin este freno serían ~300 consultas al día."""
        self._ultima_escritura(mock_requests, 3)
        main._vigilar_ingesta()
        main._vigilar_ingesta()
        assert len(mock_requests.called("GET", "/rest/v1/health_metrics")) == 1

    def test_apagado_no_cuesta_ni_una_consulta(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "INGESTA_VIGILAR", False)
        assert main._vigilar_ingesta() == {}
        assert not mock_requests.called("GET", "/rest/v1/health_metrics")

    def test_un_fallo_inesperado_no_tumba_el_tick(self, monkeypatch):
        def _explota():
            raise RuntimeError("boom")
        monkeypatch.setattr(main, "_vigilar_ingesta", _explota)
        assert main._vigilar_ingesta_seguro() == {}

    def test_cuelga_del_tick_de_ha(self, client, mock_requests, correos):
        self._ultima_escritura(mock_requests, 30)
        r = client.post("/ha/brief-tick", headers=CABECERA)
        assert r.status_code == 200
        assert r.json()["ingesta_silenciosa_horas"] == 30


class TestAvisosAlMovil:
    """El correo es el único canal que llega con la web cerrada, y se lee cuando se abre
    el buzón: un "ponte el reloj" de las 21:30 leído al día siguiente no es un aviso.

    Lo que se comprueba aquí es que el canal nuevo no pierda nada — encender un camino
    nuevo y perder por el medio lo que antes llegaba es la avería típica de esto.
    """

    CABECERA = {"X-Auth-Token": "ha-poll-token"}

    def _sondear(self, client):
        return client.get("/ha/avisos-pending", headers=self.CABECERA).json()["avisos"]

    def test_sin_nadie_recogiendo_todo_sigue_yendo_por_correo(self, correos):
        """Antes de instalar el YAML nadie sondea: el canal se enciende solo cuando
        alguien empieza a recoger, sin configurar nada."""
        assert main._notificar("hola", "qué tal") == "correo"
        assert len(correos) == 1

    def test_con_ha_recogiendo_va_al_movil(self, client, correos):
        self._sondear(client)                       # HA se declara vivo sondeando
        assert main._notificar("⏰ pastilla", "tomar la pastilla") == "movil"
        assert correos == [], "no se manda por los dos canales a la vez"
        avisos = self._sondear(client)
        # El tag se compara aparte porque sin id es aleatorio a propósito: uno vacío
        # metería todos los avisos sin id en una sola notificación que se pisa a sí misma.
        tag = avisos[0].pop("tag", None)
        assert tag and tag.startswith("la-"), "un aviso sin id lleva tag propio"
        # Sin id no hay botones que pintar: la notificación sale limpia en vez de con
        # una acción que no lleva a ninguna parte.
        assert avisos == [{"titulo": "⏰ pastilla", "texto": "tomar la pastilla",
                           "voz": False, "id": "", "critico": False, "acciones": []}]

    def test_la_cola_se_vacia_al_recogerla(self, client):
        self._sondear(client)
        main._notificar("uno", "uno")
        assert len(self._sondear(client)) == 1
        assert self._sondear(client) == [], "recoger consume, como el WOL"

    def test_si_ha_deja_de_sondear_se_vuelve_al_correo(self, client, correos, monkeypatch):
        self._sondear(client)
        monkeypatch.setattr(main, "_ultimo_sondeo_avisos",
                            main.time.time() - main.AVISO_MOVIL_VIVO - 1)
        assert main._notificar("hola", "qué tal") == "correo"
        assert len(correos) == 1

    def test_lo_que_el_movil_no_recoge_se_rescata_por_correo(self, client, correos):
        """El fallo realista: el YAML a medias — HA sigue con su tick y nadie lee la
        cola. Sin rescate dejarían de llegar avisos que antes llegaban, en silencio."""
        self._sondear(client)
        main._notificar("⏰ pastilla", "tomar la pastilla")
        main._avisos_movil[0]["puesto"] -= main.AVISO_MOVIL_RESCATE + 1
        assert main._rescatar_avisos() == {"avisos_rescatados": 1}
        assert correos == [("⏰ pastilla", "tomar la pastilla")]
        assert main._avisos_movil == []

    def test_un_acuse_efimero_es_movil_o_nada(self, client, correos):
        """El acuse de un botón no mejora por convertirse en correo: llega cuando ya no
        dice nada y hace dudar de si la acción se hizo. Móvil o nada."""
        self._sondear(client)
        monkeypatch_vivo = main._ultimo_sondeo_avisos
        assert main._notificar("⏰ Alarma quitada", "hecho", efimero=True) == "movil"
        main._avisos_movil.clear()
        main._ultimo_sondeo_avisos = monkeypatch_vivo - main.AVISO_MOVIL_VIVO - 1
        assert main._notificar("⏰ Alarma quitada", "hecho", efimero=True) == "ninguno"
        assert correos == []
        assert main._avisos_movil == []

    def test_un_acuse_efimero_sin_recoger_se_tira_en_vez_de_rescatarse(self, client, correos):
        self._sondear(client)
        main._notificar("⏰ Alarma quitada", "hecho", efimero=True)
        main._avisos_movil[0]["puesto"] -= main.AVISO_MOVIL_RESCATE + 1
        assert main._rescatar_avisos() == {}
        assert correos == []
        assert main._avisos_movil == []

    def test_un_aviso_reciente_no_se_rescata_todavia(self, client, correos):
        self._sondear(client)
        main._notificar("⏰ pastilla", "tomar la pastilla")
        assert main._rescatar_avisos() == {}
        assert correos == []

    def test_si_el_rescate_falla_el_aviso_se_queda_en_la_cola(self, client, monkeypatch):
        """Tirarlo aquí sería justo lo que este rescate viene a evitar."""
        self._sondear(client)
        main._notificar("⏰ pastilla", "tomar la pastilla")
        main._avisos_movil[0]["puesto"] -= main.AVISO_MOVIL_RESCATE + 1
        def _revienta(asunto, cuerpo, adjunto=None):
            raise RuntimeError("SMTP caído")
        monkeypatch.setattr(main, "enviar_correo", _revienta)
        assert main._rescatar_avisos() == {}
        assert len(main._avisos_movil) == 1

    def test_el_recordatorio_vencido_sale_por_el_canal_vivo(self, client, mock_requests,
                                                            correos):
        self._sondear(client)
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([{
            "id": "11111111-2222-3333-4444-555555555555",
            "cuando": "2026-08-08T05:00:00+00:00",
            "texto": "tomar la pastilla",
        }]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))
        assert main._despachar_recordatorios() == {"recordatorios": 1}
        assert correos == [], "va al móvil, no al correo"
        assert len(self._sondear(client)) == 1

    def test_un_fallo_del_correo_sigue_liberando_la_reserva(self, mock_requests,
                                                            monkeypatch):
        """Sin móvil vivo el aviso va por correo, y ahí sigue valiendo la regla de
        siempre: un SMTP caído no puede consumir el recordatorio."""
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([{
            "id": "11111111-2222-3333-4444-555555555555",
            "cuando": "2026-08-08T05:00:00+00:00", "texto": "tomar la pastilla",
        }]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))
        def _revienta(asunto, cuerpo, adjunto=None):
            raise RuntimeError("SMTP caído")
        monkeypatch.setattr(main, "enviar_correo", _revienta)
        assert main._despachar_recordatorios() == {"recordatorios": 0}
        liberado = [c for c in mock_requests.called("PATCH", "jarvis_recordatorios")
                    if c[2]["json"].get("enviado") is False]
        assert len(liberado) == 1

    def test_la_cola_esta_acotada(self, client, correos):
        """Es memoria de una VM de 1 GB: llena, se cae al correo en vez de crecer."""
        self._sondear(client)
        for i in range(main.AVISOS_MOVIL_MAX):
            main._notificar(f"aviso {i}", "texto")
        assert main._notificar("uno más", "texto") == "correo"

    def test_apagado_por_env_no_usa_el_movil(self, client, correos, monkeypatch):
        self._sondear(client)
        monkeypatch.setattr(main, "AVISOS_MOVIL", False)
        assert main._notificar("hola", "qué tal") == "correo"

    def test_sondear_sigue_necesitando_el_token(self, client):
        assert client.get("/ha/avisos-pending").status_code == 403

    def test_el_estado_dice_por_donde_van_los_avisos(self, client, auth_headers):
        antes = client.get("/avisos/estado", headers=auth_headers).json()
        assert antes["canal"] == "correo" and antes["sondeo_hace_segundos"] is None
        self._sondear(client)
        despues = client.get("/avisos/estado", headers=auth_headers).json()
        assert despues["canal"] == "movil"
        assert despues["sondeo_hace_segundos"] == 0

    def test_el_estado_es_del_usuario(self, client):
        assert client.get("/avisos/estado").status_code == 401

    def test_la_prueba_usa_el_canal_que_toque(self, client, auth_headers, correos):
        r = client.post("/avisos/probar", headers=auth_headers)
        assert r.json()["canal"] == "correo" and r.json()["ok"] is True
        self._sondear(client)
        r = client.post("/avisos/probar", headers=auth_headers)
        assert r.json()["canal"] == "movil"
        assert len(self._sondear(client)) == 1


class TestVigilanteDelSistema:
    """El vigilante general: el de la ingesta mira que sigan entrando datos de salud,
    este mira si el sistema se rompe por cualquier otro sitio.

    Las tres averías grandes del proyecto fueron la misma historia —algo dejó de
    funcionar y nada lo dijo— y se descubrieron por casualidad semanas después. Lo que
    se comprueba aquí es que la pregunta se haga sola, que lo reparado se CUENTE (un
    parche silencioso esconde la avería) y que "no he podido preguntar" siga sin
    disfrazarse de "todo va bien".
    """

    AHORA = datetime(2026, 8, 17, 8, 0, tzinfo=main.LOCAL_TZ)
    HOY   = "2026-08-17"

    @pytest.fixture(autouse=True)
    def _encendido(self, monkeypatch):
        monkeypatch.setattr(main, "VIGILANTE", True)
        monkeypatch.setattr(main, "_ahora_local", lambda: self.AHORA)
        monkeypatch.setattr(main, "RUTINA_FIRE_URL", "https://api.anthropic.com/fire")
        monkeypatch.setattr(main, "RUTINA_FIRE_TOKEN", "sk-ant-oat01-x")

    def _errores(self, mock_requests, veces, origen="POST /health/ingest"):
        mock_requests.add("GET", "/rest/v1/app_logs", FakeResponse(
            [{"level": "ERROR", "source": origen, "created_at": f"2026-08-17T0{i}:00:00Z"}
             for i in range(veces)]))

    def test_calla_si_no_hay_nada_roto(self, mock_requests):
        self._errores(mock_requests, 0)
        assert main._vigilar_sistema() == {}
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_un_error_suelto_no_es_una_averia(self, mock_requests):
        """Uno es la vida; lo que se repite es lo que está roto."""
        self._errores(mock_requests, 2)
        assert main._vigilar_sistema() == {}

    def test_errores_repetidos_avisan_diciendo_el_origen(self, mock_requests):
        self._errores(mock_requests, 4)
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        r = main._vigilar_sistema()
        assert r["vigilante_averias"] == 1 and r["aviso_vigilante"] is True
        texto = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert "4 errores en POST /health/ingest" in texto

    def test_si_no_se_puede_leer_el_registro_se_calla(self, mock_requests):
        """La regla de siempre: "no he podido preguntar" no es "está roto"."""
        mock_requests.add("GET", "/rest/v1/app_logs", FakeResponse(None, 500, "boom"))
        assert main._vigilar_sistema() == {}
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_el_aviso_es_uno_al_dia_por_averia(self, mock_requests):
        """Mismo uuid5 contra la clave primaria que el resto de avisos.

        Lleva el día **y la huella de las averías**: con solo el día, una avería nueva
        por la tarde chocaba contra el aviso de la mañana y no salía — justo lo contrario
        de lo que promete el comentario de la huella ("una avería NUEVA vuelve a hablar
        el mismo día").
        """
        self._errores(mock_requests, 4)
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._vigilar_sistema()
        apuntado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        huella = apuntado["huella"]
        assert huella.startswith("errores:POST /health/ingest:")
        assert apuntado["id"] == str(uuid.uuid5(
            uuid.NAMESPACE_URL, f"life-assistant:vigilante:{self.HOY}:{huella}"))

    def test_solo_mira_una_vez_por_hora(self, mock_requests):
        self._errores(mock_requests, 0)
        main._vigilar_sistema()
        main._vigilar_sistema()
        assert len(mock_requests.called("GET", "/rest/v1/app_logs")) == 1

    def test_apagado_no_cuesta_ni_una_consulta(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "VIGILANTE", False)
        assert main._vigilar_sistema() == {}
        assert not mock_requests.called("GET", "/rest/v1/app_logs")

    # ── La única reparación de la lista blanca ────────────────────────────────
    def test_reintenta_el_disparo_de_la_rutina_y_lo_cuenta(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "_rutina_ultimo_fallo",
                            {"fecha": self.HOY, "ok": False, "pausada": False, "motivo": "500"})
        self._errores(mock_requests, 0)
        mock_requests.add("POST", "api.anthropic.com/fire", FakeResponse({}, 200))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        r = main._vigilar_sistema()
        assert r["vigilante_reparadas"] == 1
        texto = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert "lo he relanzado y ha entrado" in texto
        assert main._rutina_ultimo_fallo is None

    def test_una_rutina_pausada_no_se_reintenta(self, mock_requests, monkeypatch):
        """Pausada es una decisión del usuario, no una avería. Reintentar contra algo que
        se apagó a propósito es la forma más rápida de que el aviso deje de leerse."""
        monkeypatch.setattr(main, "_rutina_ultimo_fallo",
                            {"fecha": self.HOY, "ok": False, "pausada": True,
                             "motivo": "Routine is paused."})
        self._errores(mock_requests, 0)
        assert main._vigilar_sistema() == {}
        assert not mock_requests.called("POST", "api.anthropic.com/fire")

    def test_si_el_reintento_falla_se_dice(self, mock_requests, monkeypatch):
        """Lanzar algo no es comprobar que funciona: el 2xx del trigger ES la
        verificación, y sin él la avería sigue viva y se cuenta como tal."""
        monkeypatch.setattr(main, "_rutina_ultimo_fallo",
                            {"fecha": self.HOY, "ok": False, "pausada": False, "motivo": "500"})
        self._errores(mock_requests, 0)
        mock_requests.add("POST", "api.anthropic.com/fire", FakeResponse(None, 500, "boom"))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        r = main._vigilar_sistema()
        assert r["vigilante_averias"] == 1 and "vigilante_reparadas" in r
        texto = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert "sigue fallando" in texto

    def test_lo_reparado_dice_cuantas_veces_lleva(self, mock_requests, monkeypatch):
        """Un fallo que se repara solo todos los días no está arreglado, está escondido."""
        monkeypatch.setattr(main, "_rutina_ultimo_fallo",
                            {"fecha": self.HOY, "ok": False, "pausada": False, "motivo": "500"})
        self._errores(mock_requests, 0)
        mock_requests.add("GET", "/rest/v1/vigilante_estado",
                          FakeResponse([{"clave": "reparado:rutina", "veces": 4,
                                         "primera_vez": "2026-08-13T09:00:00Z", "issue_url": None}]))
        mock_requests.add("POST", "api.anthropic.com/fire", FakeResponse({}, 200))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._vigilar_sistema()
        texto = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert "van 5 veces" in texto and "el arreglo no está aquí" in texto

    def test_un_fallo_de_la_memoria_no_calla_el_aviso(self, mock_requests):
        """Perder las cifras es peor que no perderlas, y muchísimo menos peor que
        callarse: si la migración no está aplicada, el vigilante sigue avisando."""
        self._errores(mock_requests, 4)
        mock_requests.add("GET", "/rest/v1/vigilante_estado",
                          FakeResponse(None, 404, "no existe la tabla"))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._vigilar_sistema()["aviso_vigilante"] is True

    def test_no_puede_tumbar_el_tick(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "_vigilar_sistema",
                            lambda: (_ for _ in ()).throw(RuntimeError("boom")))
        assert main._vigilar_sistema_seguro() == {}


class TestVigilanteAbreIssues:
    """Lo que necesita un cambio de código no se puede arreglar desde el backend: de las
    averías reales del proyecto, ninguna se podía. Abrir el issue es la única forma de
    "arreglarse a sí mismo" que cubre ese caso, y por el camino revisable."""

    @pytest.fixture(autouse=True)
    def _repo(self, monkeypatch):
        monkeypatch.setattr(main, "VIGILANTE_ISSUES", True)
        monkeypatch.setattr(main, "JARVIS_REPO", "malbisudlf/Life-Assistant")

    def _servidor(self, monkeypatch, herramientas, resultado=None, confiar=True):
        monkeypatch.setattr(main, "_mcp_config",
                            lambda: {"github": {"url": "https://x", "token": "t",
                                               "confiar": confiar}})
        llamadas = []

        def _rpc(servidor, metodo, params):
            llamadas.append((servidor, metodo, params))
            if metodo == "tools/list":
                return {"tools": [{"name": n} for n in herramientas]}
            return resultado or {"content": [{"type": "text", "text":
                                 "https://github.com/malbisudlf/Life-Assistant/issues/70"}]}

        monkeypatch.setattr(main, "_mcp_rpc", _rpc)
        return llamadas

    def test_abre_el_issue_y_devuelve_la_url(self, monkeypatch):
        llamadas = self._servidor(monkeypatch, ["get_me", "create_issue"])
        url = main._vigilante_abrir_issue("[vigilante] algo", "cuerpo")
        assert url == "https://github.com/malbisudlf/Life-Assistant/issues/70"
        args = [c for c in llamadas if c[1] == "tools/call"][0][2]["arguments"]
        assert args == {"owner": "malbisudlf", "repo": "Life-Assistant",
                        "title": "[vigilante] algo", "body": "cuerpo"}

    def test_conoce_la_otra_forma_del_servidor_de_github(self, monkeypatch):
        """`issue_write` pide `method`; `create_issue` no. Se buscan por nombre EXACTO:
        mandar argumentos inventados a una herramienta que ESCRIBE es peor que no abrir
        el issue."""
        llamadas = self._servidor(monkeypatch, ["issue_write"])
        main._vigilante_abrir_issue("t", "c")
        args = [c for c in llamadas if c[1] == "tools/call"][0][2]["arguments"]
        assert args["method"] == "create"

    def test_sin_herramienta_conocida_no_inventa_nada(self, monkeypatch):
        self._servidor(monkeypatch, ["add_issue_comment", "search_issues"])
        assert main._vigilante_abrir_issue("t", "c") == ""

    def test_un_servidor_sin_confiar_tambien_sirve(self, monkeypatch):
        """Lo que autoriza esta llamada es la LISTA CERRADA de herramientas, no `confiar`.

        Exigir `confiar: true` sonaba prudente y en la práctica apagó la función entera:
        el único servidor dado de alta es el de GitHub y está —correctamente— sin
        confiar, así que 281 avisos del mismo fallo pasaron sin abrir un solo issue. Un
        interruptor de seguridad que nadie enciende no protege, esconde.

        Lo que NO cambia: `_mcp_pide_confirmar`, o sea que Jarvis escribiendo desde el
        chat sigue pasando por el usuario. Eso lo fija `test_jarvis.py`.
        """
        llamadas = self._servidor(monkeypatch, ["create_issue"], confiar=False)
        assert main._vigilante_abrir_issue("t", "c").endswith("/issues/70")
        assert [c for c in llamadas if c[1] == "tools/call"]

    def test_sin_repo_configurado_no_se_intenta(self, monkeypatch):
        monkeypatch.setattr(main, "JARVIS_REPO", "")
        assert main._vigilante_abrir_issue("t", "c") == ""

    def test_un_servidor_que_revienta_no_tumba_el_vigilante(self, monkeypatch):
        monkeypatch.setattr(main, "_mcp_config", lambda: {"github": {}})
        monkeypatch.setattr(main, "_mcp_rpc",
                            lambda *a: (_ for _ in ()).throw(RuntimeError("caído")))
        assert main._vigilante_abrir_issue("t", "c") == ""

    def test_el_issue_solo_se_abre_la_primera_vez(self, mock_requests, monkeypatch):
        """Uno por día del mismo fallo convertiría el repo en el ruido del que este
        vigilante viene a salvarte."""
        monkeypatch.setattr(main, "VIGILANTE", True)
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: datetime(2026, 8, 17, 8, 0, tzinfo=main.LOCAL_TZ))
        mock_requests.add("GET", "/rest/v1/app_logs", FakeResponse(
            [{"level": "ERROR", "source": "POST /x", "created_at": "2026-08-17T01:00:00Z"}] * 3))
        mock_requests.add("GET", "/rest/v1/vigilante_estado", FakeResponse(
            [{"clave": "errores:POST /x", "veces": 2, "primera_vez": "2026-08-15T09:00:00Z",
              "issue_url": "https://github.com/malbisudlf/Life-Assistant/issues/70"}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        abiertos = []
        monkeypatch.setattr(main, "_vigilante_abrir_issue",
                            lambda t, c: abiertos.append(t) or "url")
        main._vigilar_sistema()
        assert abiertos == []
        texto = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert "Lleva 3 avisos desde el 2026-08-15" in texto


class TestGobiernoDeAvisos:
    """Las tres piezas que impiden que un asistente proactivo se vuelva ruido.

    No fallan de golpe: cada regla parece razonable por separado hasta que un día se
    dejan de leer todos los avisos a la vez, buenos incluidos. Lo que se comprueba aquí
    es que los avisos COMPITAN (presupuesto), que una regla ignorada se calle SOLA y de
    forma visible (utilidad), y que no se repita lo mismo mientras nada cambia (memoria).
    """

    AHORA = datetime(2026, 8, 17, 20, 0, tzinfo=main.LOCAL_TZ)

    @pytest.fixture(autouse=True)
    def _reloj(self, monkeypatch):
        monkeypatch.setattr(main, "_ahora_local", lambda: self.AHORA)

    def _pendientes(self, mock_requests, filas):
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse(filas))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))

    def _fila(self, n=1, regla="proactivo", prioridad=main.PRIO_NORMAL, **extra):
        return {"id": f"1111111{n}-2222-3333-4444-555555555555", "texto": f"aviso {n}",
                "cuando": "2026-08-17T05:00:00+00:00", "regla": regla,
                "prioridad": prioridad, **extra}

    # ── 0.1 Presupuesto ───────────────────────────────────────────────────────
    def test_lo_que_no_entra_en_el_tope_se_pospone_no_se_pierde(self, mock_requests,
                                                                correos, monkeypatch):
        monkeypatch.setattr(main, "AVISOS_MAX_DIA", 0)
        self._pendientes(mock_requests, [self._fila()])
        r = main._despachar_recordatorios()
        assert r == {"recordatorios": 0, "avisos_pospuestos": 1}
        assert correos == []
        # Pospuesto a mañana por la mañana, no marcado como enviado.
        pospuesto = mock_requests.called("PATCH", "jarvis_recordatorios")[-1][2]["json"]
        assert pospuesto["cuando"].startswith("2026-08-18T06:30")   # 08:30 local

    def test_lo_urgente_se_salta_el_presupuesto(self, mock_requests, correos, monkeypatch):
        """Si el tope pudiera con lo urgente, el aviso que más corre sería el primero en
        caerse — justo al revés de lo que tiene que pasar."""
        monkeypatch.setattr(main, "AVISOS_MAX_DIA", 0)
        self._pendientes(mock_requests, [self._fila(prioridad=main.PRIO_URGENTE)])
        assert main._despachar_recordatorios() == {"recordatorios": 1}
        assert len(correos) == 1

    def test_lo_que_pediste_tu_no_se_gobierna(self, mock_requests, correos, monkeypatch):
        """Un recordatorio sin regla lo pediste tú: obedecer al presupuesto antes que a
        quien lo puso sería el sitio equivocado."""
        monkeypatch.setattr(main, "AVISOS_MAX_DIA", 0)
        self._pendientes(mock_requests, [self._fila(regla=None)])
        assert main._despachar_recordatorios() == {"recordatorios": 1}

    def test_una_regla_tuya_tampoco_se_gobierna(self, mock_requests, correos, monkeypatch):
        """La frontera se escribió pensando solo en `recordarme`, y dejó fuera a las
        reglas que apruebas tú: llevan `regla`, así que caían en el presupuesto y se
        posponían a las 08:30. Una regla tuya de las 20:30 llegaba doce horas tarde."""
        monkeypatch.setattr(main, "AVISOS_MAX_DIA", 0)
        self._pendientes(mock_requests, [self._fila(regla="tuya:pastilla")])
        assert main._despachar_recordatorios() == {"recordatorios": 1}
        assert len(correos) == 1

    def test_lo_tuyo_no_gasta_el_presupuesto_de_las_demas(self, mock_requests):
        """Si contara, tres avisos tuyos callarían a las reglas del sistema el resto
        del día: el reparto justo al revés del que se quiere."""
        self._pendientes(mock_requests, [self._fila()])
        main._despachar_recordatorios()
        contador = [c for c in mock_requests.called("GET", "jarvis_recordatorios")
                    if "enviado=is.true" in c[1]]
        assert contador and "regla=not.like.tuya:*" in contador[0][1]

    def test_posponer_deja_rastro(self, mock_requests, monkeypatch, caplog):
        """Posponer un aviso de la noche a las 08:30 es retrasarlo doce horas, que desde
        fuera es indistinguible de un reloj parado. Tiene que poder leerse."""
        monkeypatch.setattr(main, "AVISOS_MAX_DIA", 0)
        self._pendientes(mock_requests, [self._fila()])
        with caplog.at_level("INFO"):
            main._despachar_recordatorios()
        assert any("pospuesto" in r.getMessage() for r in caplog.records)

    def test_un_aplazamiento_rechazado_se_registra(self, mock_requests, monkeypatch, caplog):
        """Sin mirar el código de respuesta, un PATCH rechazado dejaba el aviso vencido
        para siempre, ocupando sitio en la ventana del despacho sin salir nunca."""
        monkeypatch.setattr(main, "AVISOS_MAX_DIA", 0)
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([self._fila()]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse(None, 400, "boom"))
        main._despachar_recordatorios()
        assert any(r.levelname == "WARNING" for r in caplog.records)

    def test_un_aviso_caducado_no_se_manda(self, mock_requests, correos):
        """Un "sal ya" pasada la hora de salir no es un aviso tarde: es una mentira, y
        enseña a no fiarse del canal."""
        self._pendientes(mock_requests, [self._fila(caduca="2026-08-17T05:30:00+00:00")])
        assert main._despachar_recordatorios() == {"recordatorios": 0,
                                                   "avisos_caducados": 1}
        assert correos == []

    def test_un_aviso_caducado_no_gasta_presupuesto(self, mock_requests, correos):
        """Se marca para no volver a cogerlo, pero sin `enviado_at`: el presupuesto del
        día y /avisos/enviados cuentan por ese rango, y un caducado con la hora de ahora
        se comía uno de los avisos de hoy sin haber sonado."""
        self._pendientes(mock_requests, [self._fila(caduca="2026-08-17T05:30:00+00:00")])
        main._despachar_recordatorios()
        marcado = mock_requests.called("PATCH", "jarvis_recordatorios")[-1][2]["json"]
        assert marcado == {"enviado": True, "enviado_at": None}

    def test_se_gasta_en_lo_que_mas_corre(self, mock_requests):
        """El orden es por prioridad, no por cuándo se apuntó."""
        self._pendientes(mock_requests, [])
        main._despachar_recordatorios()
        url = mock_requests.called("GET", "jarvis_recordatorios")[0][1]
        assert "order=prioridad.asc" in url

    # ── 0.2 Utilidad ──────────────────────────────────────────────────────────
    def test_marcar_no_util_tres_veces_silencia_la_regla(self, mock_requests, monkeypatch):
        mock_requests.add("GET", "avisos_reglas", FakeResponse([{"utiles": 0, "no_utiles": 2,
                                                                "silenciada": False}]))
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        main._valorar_regla("proactivo", False)
        guardado = mock_requests.called("POST", "avisos_reglas")[0][2]["json"]
        assert guardado["no_utiles"] == 3 and guardado["silenciada"] is True

    def test_un_util_pone_el_contador_a_cero(self, mock_requests):
        """Se busca una regla que ha dejado de valer, no una que tuvo un mal día."""
        mock_requests.add("GET", "avisos_reglas", FakeResponse([{"utiles": 1, "no_utiles": 2,
                                                                "silenciada": False}]))
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        main._valorar_regla("proactivo", True)
        guardado = mock_requests.called("POST", "avisos_reglas")[0][2]["json"]
        assert guardado["no_utiles"] == 0 and "silenciada" not in guardado

    def test_silenciar_se_dice(self, mock_requests):
        """Una regla apagada en silencio es el error que persigue el resto del proyecto."""
        mock_requests.add("GET", "avisos_reglas", FakeResponse([{"no_utiles": 2}]))
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._valorar_regla("reloj", False)
        apuntado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert "He dejado de avisarte de 'reloj'" in apuntado["texto"]
        assert apuntado["regla"] == "", "el aviso del silencio no puede silenciarse a sí mismo"

    def test_el_silencio_dice_un_camino_de_vuelta_que_existe(self, mock_requests):
        """Decía «Dime "reactiva reloj"», pero Jarvis no tiene ninguna herramienta que
        reactive reglas: la frase no llevaba a ningún sitio y la regla seguía callada.
        Lo único que la reactiva es el botón de la pestaña Avisos de la zona dev."""
        mock_requests.add("GET", "avisos_reglas", FakeResponse([{"no_utiles": 2}]))
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._valorar_regla("reloj", False)
        texto = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]["texto"]
        assert "Dime" not in texto
        assert "pestaña Avisos de la zona de desarrollo" in texto

    def test_una_regla_silenciada_no_apunta_nada(self, mock_requests):
        mock_requests.add("GET", "avisos_reglas", FakeResponse([{"silenciada": True}]))
        assert main._apuntar_aviso("proactivo", "algo") is False
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_si_no_se_puede_preguntar_se_habla(self, mock_requests):
        """Ante la duda se habla: callar por un fallo de Supabase es el lado que no se
        recupera."""
        mock_requests.add("GET", "avisos_reglas", FakeResponse(None, 500, "boom"))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._apuntar_aviso("proactivo", "algo") is True

    def test_valorar_exige_credencial(self, client):
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/util",
                        json={"util": True})
        assert r.status_code == 403

    def test_ha_puede_valorar_con_su_token(self, client, mock_requests):
        mock_requests.add("PATCH", "jarvis_recordatorios",
                          FakeResponse([{"id": "x", "regla": None}]))
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/util",
                        json={"util": True}, headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 200 and r.json()["ok"] is True

    # ── 0.2b El botón de apagar ───────────────────────────────────────────────
    def _aviso_al_salir(self, mock_requests, fila):
        """El GET del aviso que lee el endpoint de apagar."""
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([fila] if fila else []))

    def test_el_aviso_de_salir_de_casa_trae_el_boton_de_apagar(self):
        """Y la valoración detrás: apagar es lo que has venido a hacer, pero la regla
        sigue necesitando saber si sirvió."""
        acciones = main._acciones_aviso("11111111-2222-3333-4444-555555555555",
                                        main.REGLA_AL_SALIR)
        assert [a["title"] for a in acciones] == ["Apagar", "Útil", "No"]
        assert acciones[0]["action"].startswith("LA_APAGAR_")

    def test_los_demas_avisos_siguen_con_los_dos_de_siempre(self):
        acciones = main._acciones_aviso("11111111-2222-3333-4444-555555555555", "reloj")
        assert [a["title"] for a in acciones] == ["Útil", "No"]

    def test_apagar_encola_lo_que_decia_el_aviso(self, client, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "_casa_entidades", lambda: [
            {"id": "light.salon", "nombre": "Salón", "estado": "on"},
            {"id": "switch.lampara", "nombre": "Lámpara", "estado": "on"},
        ])
        self._aviso_al_salir(mock_requests, {"regla": "al_salir",
                                             "entidades": ["light.salon", "switch.lampara"]})
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                        headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 200
        assert r.json()["apagadas"] == ["light.salon", "switch.lampara"]
        assert [(o["servicio"], o["entidad"]) for o in main._ha_ordenes] == [
            ("light.turn_off", "light.salon"), ("switch.turn_off", "switch.lampara")]

    def test_apaga_lo_que_dijo_el_aviso_y_no_lo_que_hay_ahora(self, client, mock_requests,
                                                              monkeypatch):
        """El catálogo llega con hasta una hora de retraso: releerlo al pulsar apagaría
        cosas de las que el aviso no habló, que es peor que no tener botón."""
        monkeypatch.setattr(main, "_casa_entidades", lambda: [
            {"id": "light.salon", "nombre": "Salón", "estado": "on"},
            {"id": "light.cocina", "nombre": "Cocina", "estado": "on"},
        ])
        self._aviso_al_salir(mock_requests, {"regla": "al_salir",
                                             "entidades": ["light.salon"]})
        client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                    headers={"X-Auth-Token": "ha-poll-token"})
        assert [o["entidad"] for o in main._ha_ordenes] == ["light.salon"]

    def test_apagar_cuenta_como_util(self, client, mock_requests, monkeypatch):
        """No es que te haya parecido interesante: has actuado sobre él. Sin esto, la
        regla podía silenciarse sola por no haber pulsado además el otro botón."""
        monkeypatch.setattr(main, "_casa_entidades",
                            lambda: [{"id": "light.salon", "estado": "on"}])
        self._aviso_al_salir(mock_requests, {"regla": "al_salir",
                                             "entidades": ["light.salon"]})
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                    headers={"X-Auth-Token": "ha-poll-token"})
        assert mock_requests.called("PATCH", "jarvis_recordatorios")[0][2]["json"] == {"util": True}
        assert mock_requests.called("POST", "avisos_reglas")[0][2]["json"]["utiles"] == 1

    def test_no_apaga_lo_que_no_es_una_luz_ni_un_enchufe(self, client, mock_requests,
                                                         monkeypatch):
        """La lista sale de Supabase, que es escribible con la service key: un id de ahí
        no puede acabar en un service call sin pasar por la lista blanca."""
        monkeypatch.setattr(main, "_casa_entidades",
                            lambda: [{"id": "lock.puerta", "estado": "on"}])
        self._aviso_al_salir(mock_requests, {"regla": "al_salir",
                                             "entidades": ["lock.puerta"]})
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                        headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 502
        assert main._ha_ordenes == []

    def test_apaga_el_ventilador_que_nombra_el_aviso(self, client, mock_requests,
                                                     monkeypatch):
        """Sin lista blanca, la regla mira `light` y `fan`. El botón seguía aceptando
        solo `light` y `switch`: el aviso ofrecía apagar un ventilador y al pulsar
        contestaba «No he podido apagar nada»."""
        monkeypatch.setattr(main, "_casa_entidades",
                            lambda: [{"id": "fan.dormitorio", "estado": "on"}])
        self._aviso_al_salir(mock_requests, {"regla": "al_salir",
                                             "entidades": ["fan.dormitorio"]})
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                        headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 200 and r.json()["apagadas"] == ["fan.dormitorio"]
        assert [(o["servicio"], o["entidad"]) for o in main._ha_ordenes] == [
            ("fan.turn_off", "fan.dormitorio")]

    def test_solo_se_apaga_el_aviso_de_salir_de_casa(self, client, mock_requests):
        self._aviso_al_salir(mock_requests, {"regla": "reloj", "entidades": ["light.salon"]})
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                        headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 422 and main._ha_ordenes == []

    def test_un_aviso_sin_entidades_lo_dice(self, client, mock_requests):
        """Uno anterior a la columna, o en el que lo único encendido era el PC."""
        self._aviso_al_salir(mock_requests, {"regla": "al_salir", "entidades": None})
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                        headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 422

    def test_un_aviso_que_no_existe_no_apaga_nada(self, client, mock_requests):
        self._aviso_al_salir(mock_requests, None)
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar",
                        headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 404 and main._ha_ordenes == []

    def test_apagar_exige_credencial(self, client, mock_requests):
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/apagar")
        assert r.status_code == 403
        assert not mock_requests.called("GET", "jarvis_recordatorios")

    # ── 0.3 Memoria ───────────────────────────────────────────────────────────
    def test_no_repite_la_misma_situacion(self, mock_requests):
        """La idempotencia vieja era por día: "llevas 3 días sin entrenar" salía el
        jueves, el viernes y el sábado, y solo el primero informaba de algo."""
        mock_requests.add("GET", "avisos_reglas", FakeResponse([]))
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([{"id": "ya"}]))
        assert main._apuntar_aviso("proactivo", "algo", huella="sin_entrenar:3") is False
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_una_situacion_nueva_si_habla(self, mock_requests):
        mock_requests.add("GET", "avisos_reglas", FakeResponse([]))
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        assert main._apuntar_aviso("proactivo", "algo", huella="sin_entrenar:4") is True

    def test_la_ventana_de_la_memoria_es_por_fecha(self, mock_requests):
        mock_requests.add("GET", "avisos_reglas", FakeResponse([]))
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        main._apuntar_aviso("proactivo", "algo", huella="x")
        url = [c for c in mock_requests.called("GET", "jarvis_recordatorios")
               if "huella=eq" in c[1]][0][1]
        assert "creado=gte." in url

    # ── El canal de voz (1.1) ─────────────────────────────────────────────────
    def test_la_voz_viaja_hasta_ha(self, client, mock_requests):
        """El backend decide QUÉ se oye; por qué altavoz lo decide el YAML de HA, igual
        que con el móvil."""
        client.get("/ha/avisos-pending", headers={"X-Auth-Token": "ha-poll-token"})
        main._notificar("sal ya", "sal en 10 minutos", voz=True, aviso_id="abc")
        avisos = client.get("/ha/avisos-pending",
                            headers={"X-Auth-Token": "ha-poll-token"}).json()["avisos"]
        assert avisos[0]["voz"] is True and avisos[0]["id"] == "abc"


class TestVigencia:
    """La cuarta pieza del gobierno: un aviso programado se comprueba contra la realidad
    justo antes de salir, no solo al apuntarlo.

    Un «Sal ya» se programa hasta una hora antes, y en ese rato la cita se puede mover o
    cancelar. Lo que se comprueba aquí es que el que ya no es verdad no salga, y sobre
    todo lo contrario: que ante la duda (Graph caído, huella antigua) salga igual.
    """

    AHORA = datetime(2026, 8, 17, 17, 30, tzinfo=main.LOCAL_TZ)
    CITA  = datetime(2026, 8, 17, 18, 0, tzinfo=main.LOCAL_TZ)
    RID   = "11111111-2222-3333-4444-555555555555"

    @pytest.fixture(autouse=True)
    def _entorno(self, monkeypatch):
        monkeypatch.setattr(main, "_ahora_local", lambda: self.AHORA)
        self.lecturas = []
        self.eventos  = []
        self.enviados = []

        def _get_events(credentials=None):
            self.lecturas.append(1)
            if isinstance(self.eventos, Exception):
                raise self.eventos
            if isinstance(self.eventos, dict):
                return self.eventos
            return {"events": self.eventos}
        monkeypatch.setattr(main, "get_events", _get_events)
        # «¿Está en clase o en un examen?» lee aparte, con su caché de diez minutos: aquí se
        # cuentan las lecturas de la vigencia.
        main._clases_hoy.update(ts=main.time.time(), eventos=[])

        def _notificar(titulo, texto, **kw):
            self.enviados.append({"texto": texto, **kw})
            return "movil"
        monkeypatch.setattr(main, "_notificar", _notificar)

    def _evento(self, ini, id="ev1"):
        fin = ini + timedelta(hours=1)
        return {"id": id, "title": "médico", "location": "Centro", "isAllDay": False,
                "start": ini.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
                "end":   fin.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")}

    def _huella(self, ini=None, id="ev1"):
        return main._huella_salir({"id": id, "ini": ini or self.CITA})

    def _fila(self, n=1, regla="salir", huella=None, voz=False):
        return {"id": f"1111111{n}-2222-3333-4444-555555555555", "texto": f"Sal ya {n}",
                "cuando": "2026-08-17T15:20:00+00:00", "regla": regla,
                "prioridad": main.PRIO_URGENTE, "voz": voz,
                "huella": self._huella() if huella is None else huella}

    def _pendientes(self, mock_requests, filas):
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse(filas))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))

    # ── Lo que ya no es verdad no sale ────────────────────────────────────────
    def test_sal_ya_de_una_cita_movida_no_sale(self, mock_requests):
        self.eventos = [self._evento(self.CITA + timedelta(hours=1))]   # ahora a las 19:00
        self._pendientes(mock_requests, [self._fila()])
        r = main._despachar_recordatorios()
        assert r == {"recordatorios": 0, "avisos_retirados": 1}
        assert self.enviados == []
        cierre = mock_requests.called("PATCH", "jarvis_recordatorios")[-1][2]["json"]
        # Sin `enviado_at`: no ha sonado, así que no gasta presupuesto ni cuenta como enviado.
        assert cierre == {"enviado": True, "enviado_at": None}
        # Ni envío de la regla ni voto: el aviso no ha llegado a nadie.
        assert not mock_requests.called("POST", "avisos_reglas")
        assert not mock_requests.called("PATCH", "avisos_reglas")

    def test_sal_ya_de_una_cita_cancelada_no_sale(self, mock_requests):
        self.eventos = [self._evento(self.CITA + timedelta(hours=2), id="otra")]
        self._pendientes(mock_requests, [self._fila()])
        assert main._despachar_recordatorios()["avisos_retirados"] == 1
        assert self.enviados == []

    def test_sal_ya_vigente_sale(self, mock_requests):
        self.eventos = [self._evento(self.CITA)]
        self._pendientes(mock_requests, [self._fila()])
        assert main._despachar_recordatorios() == {"recordatorios": 1}
        assert len(self.enviados) == 1

    # ── Ante la duda se habla ─────────────────────────────────────────────────
    @pytest.mark.parametrize("fallo", [RuntimeError("Graph caído"),
                                       {"error": "sin token", "events": []}])
    def test_si_graph_falla_el_sal_ya_sale_igual(self, mock_requests, fallo):
        """Con Graph caído una lista vacía diría «cancelada». No se sabe, así que se habla."""
        self.eventos = fallo
        self._pendientes(mock_requests, [self._fila()])
        assert main._despachar_recordatorios() == {"recordatorios": 1}
        assert len(self.enviados) == 1

    def test_huella_antigua_sale_igual(self, mock_requests):
        """Los apuntados antes del despliegue no llevan la hora: no se pueden comprobar."""
        self.eventos = []
        self._pendientes(mock_requests, [self._fila(huella="salir:AAMkAGI2xxxxxxxx")])
        assert main._despachar_recordatorios() == {"recordatorios": 1}
        assert self.lecturas == [], "una huella que no se puede comprobar no gasta Graph"

    def test_una_sola_lectura_de_eventos_por_pasada(self, mock_requests):
        self.eventos = [self._evento(self.CITA)]
        self._pendientes(mock_requests, [self._fila(1), self._fila(2)])
        assert main._despachar_recordatorios() == {"recordatorios": 2}
        assert len(self.lecturas) == 1

    def test_otras_reglas_no_consultan_eventos(self, mock_requests):
        self._pendientes(mock_requests, [self._fila(regla="reloj", huella="reloj:x")])
        main._despachar_recordatorios()
        assert self.lecturas == []
        assert len(self.enviados) == 1

    def test_un_fallo_comprobando_no_tumba_a_los_demas(self, mock_requests, monkeypatch):
        """La lección de `_correr_reglas_seguro`: lo nuevo no puede callar lo de siempre."""
        def _revienta(dias=2):
            raise RuntimeError("inesperado")
        monkeypatch.setattr(main, "_eventos_con_fecha_o_none", _revienta)
        self._pendientes(mock_requests, [self._fila(1), self._fila(2, regla=None)])
        assert main._despachar_recordatorios() == {"recordatorios": 2}

    # ── La voz se decide al soltarlo ──────────────────────────────────────────
    @pytest.mark.parametrize("en_fila, presencia, esperada", [
        (True,  {"en_casa": False}, False),   # te fuiste después de apuntarlo
        (False, {"en_casa": True},  True),    # volviste después de apuntarlo
        (True,  None,               True),    # presencia caducada: se respeta la fila
        (False, None,               False),
    ])
    def test_la_voz_se_decide_al_despachar(self, mock_requests, monkeypatch,
                                           en_fila, presencia, esperada):
        """Estar fuera quita la voz, pero el aviso sale: puedes estar fuera y tener que
        ir igual."""
        monkeypatch.setattr(main, "presencia_vigente", lambda: presencia)
        self.eventos = [self._evento(self.CITA)]
        self._pendientes(mock_requests, [self._fila(voz=en_fila)])
        main._despachar_recordatorios()
        assert len(self.enviados) == 1
        assert self.enviados[0]["voz"] is esperada

    def test_las_demas_reglas_llevan_la_voz_que_se_apunto(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "presencia_vigente", lambda: {"en_casa": False})
        self._pendientes(mock_requests, [self._fila(regla="reloj", huella="", voz=True)])
        main._despachar_recordatorios()
        assert self.enviados[0]["voz"] is True


class TestSuspenderElPc:
    """El aviso de «te has ido con el PC encendido» preguntaba «¿lo suspendo?» sin botón
    para contestar que sí. Ahora lo trae, reutilizando el `LA_APAGAR_` que HA ya maneja."""

    RID = "11111111-2222-3333-4444-555555555555"

    def _aviso(self, mock_requests, regla):
        mock_requests.add("GET", "jarvis_recordatorios",
                          FakeResponse([{"regla": regla, "entidades": None}]))

    def test_el_aviso_del_pc_trae_suspender(self):
        acciones = main._acciones_aviso(self.RID, main.REGLA_PC_ENCENDIDO)
        assert acciones[0] == {"action": f"LA_APAGAR_{self.RID}", "title": "Suspender"}
        assert [a["title"] for a in acciones] == ["Suspender", "Útil", "No"]

    def test_suspender_pone_la_accion_y_vota_util(self, client, mock_requests):
        self._aviso(mock_requests, "pc_encendido")
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        r = client.post(f"/avisos/{self.RID}/apagar", headers=CABECERA)
        assert r.status_code == 200
        assert r.json() == {"ok": True, "suspendido": True}
        assert main._pc_power_action == "suspend"
        assert mock_requests.called("PATCH", "jarvis_recordatorios")[0][2]["json"] == {"util": True}
        assert mock_requests.called("POST", "avisos_reglas")[0][2]["json"]["utiles"] == 1
        # Y lo recoge HA por el mismo camino que el botón del dashboard.
        assert client.get("/ha/pc-power-pending", headers=CABECERA).json() == {
            "action": "suspend"}

    def test_si_valorar_falla_la_suspension_sigue_en_pie(self, client, mock_requests,
                                                         monkeypatch):
        self._aviso(mock_requests, "pc_encendido")

        def _revienta(regla, util):
            raise RuntimeError("Supabase caído")
        monkeypatch.setattr(main, "_valorar_regla", _revienta)
        r = client.post(f"/avisos/{self.RID}/apagar", headers=CABECERA)
        assert r.status_code == 200 and main._pc_power_action == "suspend"

    def test_apagar_con_aviso_de_otra_regla_da_422(self, client, mock_requests):
        self._aviso(mock_requests, "salir")
        r = client.post(f"/avisos/{self.RID}/apagar", headers=CABECERA)
        assert r.status_code == 422
        assert main._pc_power_action is None and main._ha_ordenes == []

    def test_suspender_exige_auth(self, client, mock_requests):
        self._aviso(mock_requests, "pc_encendido")
        r = client.post(f"/avisos/{self.RID}/apagar")
        assert r.status_code == 403
        assert main._pc_power_action is None


class TestHoraAprendida:
    """La hora del aviso del reloj sale de tus noches, no de una constante.

    Este aviso tiene una condición dura: o llega antes de que te duermas o no sirve,
    porque el dato de la noche no se recupera. Quién sabe esa hora no es la constante.
    """

    def _noches(self, mock_requests, horas):
        mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse(
            [{"extra": {"sleep_start": h}} for h in horas]))

    def test_sin_base_se_queda_con_la_configurada(self, mock_requests):
        """Una mediana sacada de cuatro noches no es un hábito."""
        self._noches(mock_requests, ["23:30", "23:45"])
        assert main._hora_aviso_reloj() == main.HORA_AVISO_RELOJ

    def test_con_base_se_adelanta_a_tu_hora(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "HORA_AVISO_RELOJ", (20, 0))
        self._noches(mock_requests, ["23:30"] * 6)
        assert main._hora_aviso_reloj() == (22, 30)      # una hora antes

    def test_nunca_antes_de_la_configurada(self, mock_requests, monkeypatch):
        """Si te duermes muy pronto, el aviso saldría a media tarde — cuando aún no sabes
        si te lo vas a poner."""
        monkeypatch.setattr(main, "HORA_AVISO_RELOJ", (21, 30))
        self._noches(mock_requests, ["21:00"] * 6)
        assert main._hora_aviso_reloj() == (21, 30)

    def test_la_madrugada_se_acota_a_la_noche(self, mock_requests, monkeypatch):
        """Acostarse a la 01:00 es más tarde que a las 23:00, no dieciocho horas antes —
        pero la hora resultante (00:00) no vale: ya no llega antes de dormir, y en una
        comparación (hora, minuto) del mismo día es MENOR que las 21:30, así que el
        aviso saldría a media tarde. Se acota al tope de la noche."""
        monkeypatch.setattr(main, "HORA_AVISO_RELOJ", (20, 0))
        self._noches(mock_requests, ["01:00"] * 6)
        assert main._hora_aviso_reloj() == main.RELOJ_AVISO_TOPE

    def test_una_noche_anulada_no_cuenta(self, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "HORA_AVISO_RELOJ", (20, 0))
        mock_requests.add("GET", "/rest/v1/health_metrics", FakeResponse(
            [{"extra": {"sleep_start": "23:30"}}] * 5
            + [{"extra": {"sleep_start": "04:00", "excluded": True}}] * 20))
        assert main._hora_aviso_reloj() == (22, 30)

    def test_se_calcula_una_vez_al_dia(self, mock_requests):
        self._noches(mock_requests, ["23:30"] * 6)
        main._hora_aviso_reloj()
        main._hora_aviso_reloj()
        assert len(mock_requests.called("GET", "/rest/v1/health_metrics")) == 1


class TestLaPruebaEjercitaLosBotones:
    """La herramienta que existe para comprobar el canal tiene que ejercitar lo que se
    quiere comprobar. Salía sin `id`, así que la notificación llegaba sin botones y la
    única forma de saber si la valoración funcionaba era esperar a un aviso de verdad —
    justo lo que este botón evita."""

    def test_la_prueba_lleva_una_fila_real_que_votar(self, client, auth_headers,
                                                     mock_requests, correos):
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        r = client.post("/avisos/probar", headers=auth_headers)
        assert r.json()["con_botones"] is True
        fila = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        # Ya marcada como enviada: el despachador no puede volver a mandarla.
        assert fila["enviado"] is True and fila["regla"] == "prueba"

    def test_sin_poder_apuntarla_se_prueba_igual_y_se_dice(self, client, auth_headers,
                                                           mock_requests, correos):
        """Fingir que la prueba fue completa sería el error que esto viene a arreglar."""
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse(None, 500, "boom"))
        r = client.post("/avisos/probar", headers=auth_headers)
        assert r.json()["ok"] is True and r.json()["con_botones"] is False

    def test_votar_un_aviso_que_no_existe_no_dice_que_si(self, client, mock_requests):
        """Quien pulsa el botón se quedaría creyendo que su voto contó."""
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([]))
        r = client.post("/avisos/11111111-2222-3333-4444-555555555555/util",
                        json={"util": True}, headers={"X-Auth-Token": "ha-poll-token"})
        assert r.status_code == 404

    def test_la_prueba_no_gasta_presupuesto_real(self, mock_requests):
        """La fila de prueba lleva `regla: "prueba"` para no ensuciar la estadística de
        una regla de verdad, pero por eso mismo caía dentro de `regla=not.is.null` y
        contaba para el presupuesto diario compartido: pulsar el botón tres veces bastaba
        para posponer a mañana los avisos normales."""
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse(
            [{"id": "1"}, {"id": "2"}, {"id": "3"}]))
        assert main._contar_enviados_hoy() == 3
        url = mock_requests.called("GET", "jarvis_recordatorios")[0][1]
        assert "regla=neq.prueba" in url


class TestReactivarRegla:
    """Devolver la voz a una regla silenciada."""

    def test_reactivar_limpia_el_silencio(self, client, auth_headers, mock_requests):
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        r = client.post("/avisos/reglas/reloj/reactivar", headers=auth_headers)
        assert r.status_code == 200 and r.json()["ok"] is True
        guardado = mock_requests.called("POST", "avisos_reglas")[0][2]["json"]
        assert guardado == {"regla": "reloj", "silenciada": False,
                            "silenciada_desde": None, "no_utiles": 0}

    def test_una_regla_tuya_tambien_se_reactiva(self, client, auth_headers, mock_requests):
        """Tres «No» silencian también `tuya:<clave>`, y el aviso de despedida manda a
        reactivarla. El patrón de las del sistema la rechazaba con un 422 y no quedaba
        forma de devolverle la voz sin tocar Supabase a mano."""
        mock_requests.add("POST", "avisos_reglas", FakeResponse([], 201))
        r = client.post("/avisos/reglas/tuya%3Agym-martes/reactivar", headers=auth_headers)
        assert r.status_code == 200
        guardado = mock_requests.called("POST", "avisos_reglas")[0][2]["json"]
        assert guardado["regla"] == "tuya:gym-martes" and guardado["silenciada"] is False

    def test_reactivar_no_abre_el_patron_a_cualquier_cosa(self, client, auth_headers):
        assert client.post("/avisos/reglas/otra%3Acosa/reactivar",
                           headers=auth_headers).status_code == 422

    def test_reactivar_exige_credencial(self, client):
        assert client.post("/avisos/reglas/reloj/reactivar").status_code == 401

    def test_si_supabase_rechaza_el_upsert_no_dice_que_si(self, client, auth_headers,
                                                          mock_requests):
        """Sin comprobar el status_code, un upsert rechazado por Supabase se devolvía
        como éxito: el usuario veía "reactivada" y la regla seguía silenciada."""
        mock_requests.add("POST", "avisos_reglas", FakeResponse(None, 500, "boom"))
        r = client.post("/avisos/reglas/reloj/reactivar", headers=auth_headers)
        assert r.status_code == 502


class TestElRetrasoSeVe:
    """Un aviso que llega tarde y uno que se apuntó a la hora equivocada son
    indistinguibles después. Sin poder distinguirlos no se arregla ninguno de los dos:
    ese diagnóstico se hizo a ciegas dos veces."""

    def _vencido(self, mock_requests, hace_minutos):
        cuando = (datetime.now(timezone.utc) - timedelta(minutes=hace_minutos)).isoformat()
        fila = {"id": "11111111-2222-3333-4444-555555555555", "texto": "la pastilla",
                "cuando": cuando, "regla": None, "prioridad": main.PRIO_NORMAL}
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([fila]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))

    def test_un_retraso_normal_no_dice_nada(self, mock_requests, correos, caplog):
        """El tick pasa cada 5 minutos: salir con tres de retraso es funcionar bien."""
        self._vencido(mock_requests, 3)
        main._despachar_recordatorios()
        assert not [r for r in caplog.records if r.levelname in ("WARNING", "ERROR")]

    def test_un_cuarto_de_hora_ya_se_apunta(self, mock_requests, correos, caplog):
        self._vencido(mock_requests, 20)
        main._despachar_recordatorios()
        assert any(r.levelname == "WARNING" and "retraso" in r.getMessage()
                   for r in caplog.records)

    def test_doce_horas_es_una_averia(self, mock_requests, correos, caplog):
        """Por `logger.error`, que es lo que lo lleva a `app_logs`, al panel, al
        diagnóstico de Jarvis y al vigilante sin abrir un camino nuevo."""
        self._vencido(mock_requests, 12 * 60)
        main._despachar_recordatorios()
        averias = [r.getMessage() for r in caplog.records if r.levelname == "ERROR"]
        assert averias and "720 min de retraso" in averias[0]

    def test_un_cuando_ilegible_no_revienta_el_despacho(self, mock_requests, correos):
        fila = {"id": "11111111-2222-3333-4444-555555555555", "texto": "x",
                "cuando": "ayer por la tarde", "regla": None, "prioridad": 5}
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([fila]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))
        assert main._despachar_recordatorios() == {"recordatorios": 1}


class TestElTickDespachaPaseLoQuePase:
    """El despacho de los recordatorios es lo ÚLTIMO que evalúa el tick, detrás de todo
    lo que apunta avisos. Una excepción suelta ahí no costaba un aviso: costaba todos los
    recordatorios vencidos mientras durase la avería, y en silencio (el tick devolvía un
    500 que solo veía Home Assistant)."""

    def _vencido(self, mock_requests):
        fila = {"id": "11111111-2222-3333-4444-555555555555", "texto": "la pastilla",
                "cuando": datetime.now(timezone.utc).isoformat(), "regla": None,
                "prioridad": main.PRIO_NORMAL}
        mock_requests.add("GET", "jarvis_recordatorios", FakeResponse([fila]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": "x"}]))

    def _revienta(self, *args, **kwargs):
        raise RuntimeError("boom")

    @pytest.fixture(autouse=True)
    def _antes_de_la_hora_tope(self, monkeypatch):
        """Antes de la hora tope el tick no manda el resumen: lo que se mira aquí es lo
        que hace ANTES de eso."""
        ahora = datetime.now(main.LOCAL_TZ).replace(hour=7, minute=0)
        monkeypatch.setattr(main, "_ahora_local", lambda: ahora)

    def test_un_aviso_de_reloj_que_revienta_no_se_lleva_el_despacho(self, client, mock_requests,
                                                                    correos, monkeypatch):
        monkeypatch.setattr(main, "_avisar_reloj_si_toca", self._revienta)
        self._vencido(mock_requests)
        r = client.post("/ha/brief-tick", headers=CABECERA)
        assert r.status_code == 200 and r.json()["recordatorios"] == 1
        assert len(correos) == 1

    def test_una_regla_que_revienta_tampoco(self, client, mock_requests, correos, monkeypatch):
        monkeypatch.setattr(main, "_correr_reglas", self._revienta)
        self._vencido(mock_requests)
        assert client.post("/ha/brief-tick", headers=CABECERA).json()["recordatorios"] == 1
