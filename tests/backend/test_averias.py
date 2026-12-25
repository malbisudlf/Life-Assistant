"""Tests de la avería que se arregla sola y pide permiso para desplegarse.

Lo que se comprueba es la frontera que sostiene todo el camino: **arreglar solo, sí;
desplegar solo, no**. Y las dos formas de romperla que ya conocemos de otros sitios del
proyecto: que una decisión se tome dos veces (el PATCH condicional) y que un fallo a
medio camino deje el botón muerto sin haber hecho el trabajo.
"""
import pytest

import main
from conftest import FakeResponse

REVISION = {"X-Auth-Token": "revision-token"}
CABECERA = {"X-Auth-Token": "ha-poll-token"}
FIRE_URL = "https://api.anthropic.test/v1/claude_code/routines/trig_x/fire"


@pytest.fixture(autouse=True)
def _configurado(monkeypatch):
    monkeypatch.setattr(main, "REVISION_TOKEN", "revision-token")
    monkeypatch.setattr(main, "ARREGLO_FIRE_URL", FIRE_URL)
    monkeypatch.setattr(main, "ARREGLO_FIRE_TOKEN", "arreglo-token")
    monkeypatch.setattr(main, "JARVIS_REPO", "usuario/Life-Assistant")
    monkeypatch.setattr(main, "AVERIA_CI", True)
    monkeypatch.setattr(main, "DEPLOY_GITHUB_TOKEN", "gh-token")
    # La llamada se prueba aparte: aquí solo estorbaría con un POST a Twilio en cada test.
    monkeypatch.setattr(main, "LLAMADAS", False)


def _listo_json(rid=None, pr=122):
    """Lo que manda `pr-listo.yml`: el PR y su rama, que lleva el id de la avería."""
    rama = main._rama_del_arreglo("ci", rid or main._uuid_averia("ci", "9911"))
    return {"pr": pr, "rama": rama, "titulo": rama}


@pytest.fixture
def correos(monkeypatch):
    enviados = []
    monkeypatch.setattr(main, "enviar_correo",
                        lambda asunto, cuerpo: enviados.append((asunto, cuerpo)))
    return enviados


class TestElCiSeRompe:
    def test_lanza_el_arreglo_sin_preguntar(self, client, mock_requests):
        """El punto entero de esto: no hay pregunta previa. Se arregla y luego se enseña."""
        mock_requests.add("POST", "revision_hallazgos", FakeResponse([], 201))
        mock_requests.add("POST", "fire", FakeResponse({"claude_code_session_url": "https://s"}, 200))

        r = client.post("/averia", json={"origen": "ci", "referencia": "9911",
                                         "detalle": "el CI ha fallado en main"},
                        headers=REVISION)
        assert r.status_code == 200 and r.json()["lanzado"] is True

        fila = mock_requests.called("POST", "revision_hallazgos")[0][2]["json"]
        # Nace ya en "arreglando": no pasa por "pendiente" porque no hay nada que decidir.
        assert fila["estado"] == "arreglando" and fila["origen"] == "ci"
        assert fila["id"] == main._uuid_averia("ci", "9911")
        assert mock_requests.called("POST", "fire")
        # Y NO se avisa: el aviso llega cuando hay algo que enseñar.
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_apagado_no_hace_nada(self, client, mock_requests, monkeypatch):
        monkeypatch.setattr(main, "AVERIA_CI", False)
        r = client.post("/averia", json={"referencia": "9911"}, headers=REVISION)
        assert r.status_code == 200 and r.json()["lanzado"] is False
        assert not mock_requests.called("POST", "fire")

    def test_el_mismo_run_no_lanza_dos_agentes(self, client, mock_requests):
        """El 409 contra la clave primaria ES la respuesta, igual que en la revisión."""
        mock_requests.add("POST", "revision_hallazgos", FakeResponse([], 409))
        r = client.post("/averia", json={"referencia": "9911"}, headers=REVISION)
        assert r.status_code == 200 and r.json()["lanzado"] is False
        assert not mock_requests.called("POST", "fire")

    def test_sin_referencia_no_se_apunta(self, client):
        r = client.post("/averia", json={"referencia": ""}, headers=REVISION)
        assert r.status_code == 422

    def test_sin_token_no_entra(self, client):
        assert client.post("/averia", json={"referencia": "1"}).status_code == 403

    def test_un_arreglo_que_no_arregla_deja_de_intentarse(self, client, mock_requests):
        """Un fallo que se arregla solo todos los días no está arreglado, está escondido.

        Misma regla que el vigilante: pasado el tope se deja de lanzar y se DICE, en vez
        de seguir gastando agentes en algo que no funciona.
        """
        mock_requests.add("GET", "revision_hallazgos", FakeResponse([{"id": "a"}, {"id": "b"}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))

        r = client.post("/averia", json={"referencia": "9911"}, headers=REVISION)
        assert r.status_code == 200 and r.json()["lanzado"] is False
        assert not mock_requests.called("POST", "fire")
        # Pero se avisa: dejar de intentarlo en silencio sería el mismo error al revés.
        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert "no funciona" in aviso["texto"]

    def test_si_el_disparo_falla_la_averia_no_se_queda_en_arreglando(self, client, mock_requests):
        """Una fila en 'arreglando' sin nadie arreglando es una avería invisible."""
        mock_requests.add("POST", "revision_hallazgos", FakeResponse([], 201))
        mock_requests.add("POST", "fire", FakeResponse({}, 500))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))

        r = client.post("/averia", json={"referencia": "9911"}, headers=REVISION)
        assert r.json()["lanzado"] is False
        cerrada = mock_requests.called("PATCH", "revision_hallazgos")[0][2]["json"]
        assert cerrada["estado"] == "descartado"
        assert mock_requests.called("POST", "jarvis_recordatorios")


class TestElArregloEstaListo:
    def test_avisa_con_el_boton_de_desplegar(self, client, mock_requests):
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("PATCH", "revision_hallazgos",
                          FakeResponse([{"id": rid, "origen": "ci",
                                         "detalle": "el CI ha fallado en main"}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))

        r = client.post("/revision/pr-listo", json=_listo_json(), headers=REVISION)
        assert r.status_code == 200 and r.json()["avisado"] is True

        cambio = mock_requests.called("PATCH", "revision_hallazgos")[0][2]["json"]
        # El PR se guarda CON la decisión: al contestar horas después no se puede
        # resolver "el PR más reciente", que podría ser otro.
        assert cambio["estado"] == "listo" and cambio["pr_numero"] == 122

        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert aviso["regla"] == main.REGLA_DESPLIEGUE and "122" in aviso["texto"]
        # Cabe entero: el corte a 200 se comía justo el paso que falta.
        assert len(aviso["texto"]) <= main.RECORDATORIO_MAX_TEXTO
        # Y los botones de ESE aviso son los del despliegue, no los de la revisión.
        acciones = main._acciones_aviso(rid, main.REGLA_DESPLIEGUE)
        assert [a["title"] for a in acciones] == ["Desplegar", "Ahora no"]

    def test_un_pr_que_no_cierra_averia_no_avisa(self, client, mock_requests):
        """La mayoría de los PR los abre el usuario. Eso no es un error y no se avisa."""
        r = client.post("/revision/pr-listo",
                        json={"pr": 122, "rama": "arreglo/encargo-luces"}, headers=REVISION)
        assert r.status_code == 200 and r.json()["avisado"] is False
        assert not mock_requests.called("PATCH", "revision_hallazgos")
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_la_revision_que_se_mergea_sola_no_llama(self, client, mock_requests,
                                                     monkeypatch):
        """Lo que pasó el 2026-09-28. Dos averías del CI de la noche anterior seguían en
        `arreglando` —sus sesiones abrieron el PR en ramas `claude/…` y `pr-listo.yml` no
        los vio—, y el PR de la revisión aprobada con «Arreglarlo», que su sesión mergea
        sola, se ató a una de ellas por ser «la más reciente»: sonó el teléfono pidiendo
        permiso para subir a `main` algo que se subió solo 30 segundos después.

        Ahora la rama de la revisión no lleva id, así que no toca ninguna fila."""
        llamadas = []
        monkeypatch.setattr(main, "_llamar", lambda *a, **k: llamadas.append(a) or True)
        # Aunque hubiera una avería esperando, no se consulta: no hay nada que buscar.
        mock_requests.add("PATCH", "revision_hallazgos",
                          FakeResponse([{"id": main._uuid_averia("ci", "1")}]))
        r = client.post("/revision/pr-listo",
                        json={"pr": 250, "rama": "arreglo/revision-2026-09-28"},
                        headers=REVISION)
        assert r.json()["avisado"] is False
        assert not mock_requests.called("PATCH", "revision_hallazgos")
        assert not mock_requests.called("GET", "revision_hallazgos")
        assert llamadas == []

    def test_se_ata_a_la_averia_de_su_rama_y_a_ninguna_otra(self, client, mock_requests):
        """El id viaja en la rama: la transición va contra ESA fila, y solo si sigue en
        `arreglando` (una revisión que se mergea sola está en `arreglando_y_mergea`)."""
        rid = main._uuid_averia("ci", "4242")
        mock_requests.add("PATCH", "revision_hallazgos", FakeResponse([]))
        client.post("/revision/pr-listo", json=_listo_json(rid), headers=REVISION)
        url = mock_requests.called("PATCH", "revision_hallazgos")[0][1]
        assert f"id=eq.{rid}" in url and "estado=eq.arreglando" in url
        # Sin GET previo: «la más reciente» es justo lo que se ató mal.
        assert not mock_requests.called("GET", "revision_hallazgos")

    def test_el_backend_viejo_leia_la_rama_de_titulo(self, client, mock_requests):
        """Compatibilidad: un workflow que solo mande `titulo` sigue funcionando."""
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("PATCH", "revision_hallazgos", FakeResponse([]))
        client.post("/revision/pr-listo",
                    json={"pr": 122, "titulo": main._rama_del_arreglo("ci", rid)},
                    headers=REVISION)
        assert f"id=eq.{rid}" in mock_requests.called("PATCH", "revision_hallazgos")[0][1]

    def test_la_averia_le_dicta_la_rama_a_la_sesion(
            self, client, mock_requests):
        """La otra mitad: si la sesión no recibe el nombre, elige uno (`claude/…`) y el
        PR no llega a preguntar nunca. Se comprueba en el disparo real de `/averia`."""
        mock_requests.add("POST", "revision_hallazgos", FakeResponse([], 201))
        mock_requests.add("POST", "fire", FakeResponse({"claude_code_session_url": "https://s"}))
        client.post("/averia", json={"origen": "ci", "referencia": "9911"}, headers=REVISION)
        texto = mock_requests.called("POST", "fire")[0][2]["json"]["text"]
        assert main._rama_del_arreglo("ci", main._uuid_averia("ci", "9911")) in texto
        assert "borrador" in texto

    def test_dos_ejecuciones_del_workflow_no_dejan_dos_avisos(self, client, mock_requests):
        """El PATCH condicional: si ya no estaba en 'arreglando', no hay nada que avisar."""
        mock_requests.add("PATCH", "revision_hallazgos", FakeResponse([]))
        r = client.post("/revision/pr-listo", json=_listo_json(), headers=REVISION)
        assert r.json()["avisado"] is False
        assert not mock_requests.called("POST", "jarvis_recordatorios")

    def test_llama_por_telefono(self, client, mock_requests, monkeypatch):
        """Con `DESPLIEGUE_LLAMA`, un PR esperando permiso además llama."""
        monkeypatch.setattr(main, "DESPLIEGUE_LLAMA", True)
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: main.datetime(2026, 9, 21, 12, 0, tzinfo=main.LOCAL_TZ))
        llamadas = []
        monkeypatch.setattr(main, "_llamar",
                            lambda texto, rid="", contexto="":
                                llamadas.append((texto, rid, contexto)) or True)
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("PATCH", "revision_hallazgos",
                          FakeResponse([{"id": rid, "detalle": "el CI ha fallado"}]))
        # El aviso que acaba de apuntar, para que la llamada lo saque antes de sonar.
        mock_requests.add("GET", "jarvis_recordatorios",
                          FakeResponse([{"texto": "He arreglado un fallo",
                                         "regla": main.REGLA_DESPLIEGUE}]))
        monkeypatch.setattr(main, "AVISOS_MOVIL", True)
        monkeypatch.setattr(main, "_ultimo_sondeo_avisos", main.time.time())

        client.post("/revision/pr-listo", json=_listo_json(), headers=REVISION)
        assert llamadas and llamadas[0][1] == rid
        # Y lo que se oye NO recita el motivo, aunque quien llama lo tenga delante. Este
        # test pedía justo lo contrario ("una llamada que solo dice mira el móvil no
        # ahorra mirar el móvil") y estaba escrito pensando en un aviso de un solo
        # sentido. Pero esto es una conversación: si quieres saber qué se rompió, lo
        # preguntas. Recitar el título del fallo del CI antes de la pregunta solo mete
        # veinte segundos de altavoz por delante de la única decisión que hay que tomar.
        assert "CI ha fallado" not in llamadas[0][0]
        assert "main" in llamadas[0][0]

    def test_la_llamada_no_ofrece_lo_que_quien_contesta_no_puede_hacer(self, monkeypatch):
        """Por la centralita contesta Jarvis-Claude, que no puede mergear (ni tiene la
        herramienta ni se lo deja su runbook). El 2026-09-28 la llamada preguntaba
        «¿quieres que lo suba a main?» y, al decir que sí, Jarvis tuvo que confesar que no
        podía. Ahora la apertura manda al botón, y el contexto le dice a Jarvis por qué."""
        assert "¿Quieres que lo suba" not in main._apertura_despliegue_telefono()
        assert "Desplegar" in main._apertura_despliegue_telefono()
        contexto = main._contexto_despliegue(250)
        assert "#250" in contexto and "NO puedes" in contexto
        assert main.PASO_QUE_FALTA in contexto
        assert "desplegar" not in main._MCP_SERVIDOR_HERRAMIENTAS

    def test_la_notificacion_sale_antes_de_que_suene(self, mock_requests, monkeypatch):
        """2026-10-11: el teléfono decía «pulsa Desplegar en la notificación que te acabo
        de mandar» y la notificación seguía en la cola, esperando al tick de HA (o pasada
        a mañana por el presupuesto). Ahora quien llama la manda antes de decirlo."""
        monkeypatch.setattr(main, "AVISOS_MOVIL", True)
        monkeypatch.setattr(main, "_ultimo_sondeo_avisos", main.time.time())
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("GET", "jarvis_recordatorios",
                          FakeResponse([{"texto": "He arreglado un fallo",
                                         "regla": main.REGLA_DESPLIEGUE}]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": rid}]))
        en_la_cola = []
        def llamar(texto, rid="", contexto=""):
            # Lo que había en la cola del móvil en el momento de sonar.
            en_la_cola.extend(main._avisos_movil)
            return True
        monkeypatch.setattr(main, "_llamar", llamar)

        assert main._llamar_despliegue(rid, 122) is True
        assert [a["id"] for a in en_la_cola] == [rid]
        aviso = en_la_cola[0]
        assert aviso["critico"] is False
        assert any(b["action"] == f"LA_DESPLEGAR_{rid}" for b in aviso["acciones"])
        # Y queda reservado: el tick no lo vuelve a sacar.
        reserva = mock_requests.called("PATCH", "jarvis_recordatorios")[0]
        assert "enviado=is.false" in reserva[1] and reserva[2]["json"]["enviado"] is True

    def test_sin_notificacion_no_dice_que_la_ha_mandado(self):
        assert "acabo de mandar" in main._apertura_despliegue_telefono("movil")
        for canal in ("correo", ""):
            apertura = main._apertura_despliegue_telefono(canal)
            assert "acabo de mandar" not in apertura and "dashboard" in apertura

    def test_el_permiso_no_se_pasa_a_manana_por_el_presupuesto(self, client, mock_requests,
                                                                monkeypatch):
        """Con los avisos del día gastados, el permiso salía a las 08:30 del día siguiente
        mientras el teléfono ya había sonado. Deja trabajo parado: sale igual."""
        monkeypatch.setattr(main, "AVISOS_MOVIL", True)
        monkeypatch.setattr(main, "_ultimo_sondeo_avisos", main.time.time())
        monkeypatch.setattr(main, "_contar_enviados_hoy", lambda: main.AVISOS_MAX_DIA)
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("GET", "jarvis_recordatorios?enviado=is.false",
                          FakeResponse([{"id": rid, "texto": "¿Lo subo a main?",
                                         "regla": main.REGLA_DESPLIEGUE,
                                         "prioridad": main.PRIO_ALTA,
                                         "cuando": "2026-10-11T10:00:00+00:00"}]))
        mock_requests.add("PATCH", "jarvis_recordatorios", FakeResponse([{"id": rid}]))

        salida = main._despachar_recordatorios()
        assert salida["recordatorios"] == 1 and "avisos_pospuestos" not in salida
        assert [a["id"] for a in main._avisos_movil] == [rid]

    def _listo_con_centralita(self, mock_requests, monkeypatch):
        """Un PR verde que cierra una avería, con la centralita puesta y la llamada
        capturada en vez de lanzada."""
        monkeypatch.setattr(main, "TELEFONO_URL", "http://centralita.test:3010")
        monkeypatch.setattr(main, "TELEFONO_EXTENSION", "100")
        monkeypatch.setattr(main, "DESPLIEGUE_LLAMA", True)
        sonadas = []
        monkeypatch.setattr(main, "_llamar_telefono",
                            lambda texto, rid="", contexto="": sonadas.append(rid) or True)
        rid = main._uuid_averia("ci", "9911")
        # El PATCH es el de `pr-listo`; el GET, el permiso pendiente que mira el tick.
        mock_requests.add("PATCH", "revision_hallazgos",
                          FakeResponse([{"id": rid, "detalle": "el CI ha fallado"}]))
        mock_requests.add("GET", "revision_hallazgos",
                          FakeResponse([{"id": rid, "pr_numero": 122,
                                         "detalle": "el CI ha fallado"}]))
        return rid, sonadas

    def _a_las(self, monkeypatch, hora, minuto=0):
        monkeypatch.setattr(main, "_ahora_local",
                            lambda: main.datetime(2026, 9, 27, hora, minuto,
                                                  tzinfo=main.LOCAL_TZ))

    def test_de_serie_ni_llama_ni_atraviesa_el_silencio(self, client, mock_requests,
                                                         monkeypatch):
        """La mañana del 2026-12-25: PR verde a las 03:14, móvil desenchufado a las 06:01 y,
        a las 07:00, una notificación crítica y tres llamadas por un test intermitente.
        Ahora queda en un aviso normal, y a la hora de los avisos."""
        rid, sonadas = self._listo_con_centralita(mock_requests, monkeypatch)
        monkeypatch.setattr(main, "DESPLIEGUE_LLAMA", False)
        self._a_las(monkeypatch, 3, 14)
        assert client.post("/revision/pr-listo", json=_listo_json(),
                           headers=REVISION).json()["avisado"] is True
        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        cuando = main.datetime.fromisoformat(aviso["cuando"]).astimezone(main.LOCAL_TZ)
        assert (cuando.hour, cuando.minute) == (8, 30)
        assert main.REGLA_DESPLIEGUE not in main._REGLAS_CRITICAS

        # Ni al despertarse, ni tras un reinicio (la marca en None), ni a mediodía.
        self._a_las(monkeypatch, 6, 1)
        main._anotar_despierto(main._ahora_local(), "cargador")
        for hora in (7, 12):
            self._a_las(monkeypatch, hora)
            main._despliegue_por_llamar = None
            assert main._retomar_llamada_despliegue() == {}
        client.post("/revision/pr-listo", json=_listo_json(), headers=REVISION)
        assert sonadas == []
        assert not mock_requests.called("POST", "avisos_llamadas")

    def test_de_madrugada_no_llama_y_suena_al_despertar(self, client, mock_requests,
                                                         monkeypatch):
        """Hasta el 27/09 un PR que se ponía verde a las cuatro sonaba a las cuatro. Ahora
        el aviso sale igual, la llamada espera y la retoma el tick de HA en cuanto consta
        que te has despertado."""
        rid, sonadas = self._listo_con_centralita(mock_requests, monkeypatch)
        self._a_las(monkeypatch, 4, 0)
        r = client.post("/revision/pr-listo", json=_listo_json(), headers=REVISION)
        assert r.status_code == 200
        assert sonadas == [] and main._despliegue_por_llamar is True
        assert not mock_requests.called("POST", "avisos_llamadas")

        # A las siete y cinco, sin señal: sigue esperando, y sin preguntar a nadie qué
        # queda pendiente.
        self._a_las(monkeypatch, 7, 5)
        assert main._retomar_llamada_despliegue() == {}
        assert sonadas == []

        # Te despiertas: el siguiente tick llama, una sola vez.
        self._a_las(monkeypatch, 7, 10)
        main._anotar_despierto(main._ahora_local(), "cargador")
        self._a_las(monkeypatch, 7, 12)
        r = client.post("/ha/brief-tick", headers=CABECERA)
        assert r.status_code == 200 and r.json().get("despliegue_llamado") is True
        assert sonadas == [rid]
        reserva = mock_requests.called("POST", "avisos_llamadas")[0][2]["json"]
        assert reserva == {"aviso_id": rid, "regla": main.REGLA_DESPLIEGUE}
        client.post("/ha/brief-tick", headers=CABECERA)
        assert sonadas == [rid] and main._despliegue_por_llamar is False

    def test_una_llamada_por_permiso(self, client, mock_requests, monkeypatch):
        """La reserva en `avisos_llamadas` es lo que impide que el mismo permiso suene dos
        veces (dos ejecuciones del workflow, o el tick después de un reinicio)."""
        rid, sonadas = self._listo_con_centralita(mock_requests, monkeypatch)
        self._a_las(monkeypatch, 12, 0)
        mock_requests.add("POST", "avisos_llamadas", FakeResponse({}, 409))
        client.post("/revision/pr-listo", json=_listo_json(), headers=REVISION)
        assert sonadas == []
        assert main._llamar_despliegue(rid) is False

    def test_sin_poder_apuntarla_no_llama(self, mock_requests, monkeypatch):
        rid, sonadas = self._listo_con_centralita(mock_requests, monkeypatch)
        self._a_las(monkeypatch, 12, 0)
        mock_requests.add("POST", "avisos_llamadas", FakeResponse({}, 500))
        assert main._llamar_despliegue(rid) is False
        assert sonadas == []

    def test_la_reserva_del_despliegue_no_gasta_el_tope(self, mock_requests, monkeypatch):
        """El tope diario es de las llamadas cotidianas: las averías no lo gastan."""
        self._a_las(monkeypatch, 12, 0)
        main._llamadas_cotidianas_hoy()
        url = mock_requests.called("GET", "avisos_llamadas")[0][1]
        assert "regla=in.(" in url and "ingesta" in url
        assert main.REGLA_DESPLIEGUE not in url.split("regla=in.(", 1)[1].split(")", 1)[0]


class TestElPermisoDeDespliegue:
    def _listo(self, mock_requests, rid, pr=122):
        mock_requests.add("PATCH", "revision_hallazgos",
                          FakeResponse([{"id": rid, "pr_numero": pr, "estado": "mergeando"}]))

    def test_desplegar_mergea_y_no_finge_haber_desplegado(self, client, mock_requests, correos):
        """Mergea, dice que falta reconstruir, y NO dispara ningún workflow.

        Hasta el 2026-09-07 este botón disparaba `deploy-backend.yml`, que desplegaba a
        Fly. Tras la mudanza al Green eso era un despliegue a una máquina sin tráfico: el
        botón contestaba «desplegado» sin haber tocado producción.
        """
        rid = main._uuid_averia("ci", "9911")
        self._listo(mock_requests, rid)
        mock_requests.add("PUT", "/merge", FakeResponse({}, 200))

        r = client.post(f"/despliegue/{rid}/accion", json={"accion": "desplegar"},
                        headers=CABECERA)
        assert r.status_code == 200 and r.json()["hecho"] is True
        # Lo que hace que todos los transportes digan el paso que falta.
        assert r.json()["falta_reconstruir"] is True

        merge = mock_requests.called("PUT", "/merge")[0][2]["json"]
        # Squash con mensaje explícito: dejar que GitHub lo autogenere le hace añadir un
        # `Co-authored-by` por su cuenta, que es justo lo que CLAUDE.md prohíbe.
        assert merge["merge_method"] == "squash" and merge["commit_message"]
        # El add-on lo reconstruye una persona: no hay nada que GitHub pueda disparar.
        assert not mock_requests.called("POST", "dispatches")
        cierre = mock_requests.called("PATCH", "revision_hallazgos")[-1][2]["json"]
        assert cierre["estado"] == "mergeado"

    def test_ahora_no_no_toca_produccion(self, client, mock_requests):
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("PATCH", "revision_hallazgos",
                          FakeResponse([{"id": rid, "pr_numero": 122}]))
        r = client.post(f"/despliegue/{rid}/accion", json={"accion": "nada"}, headers=CABECERA)
        assert r.status_code == 200 and r.json()["accion"] == "nada"
        assert not mock_requests.called("PUT", "/merge")
        assert not mock_requests.called("POST", "dispatches")

    def test_dos_toques_no_despliegan_dos_veces(self, client, mock_requests):
        """El PATCH condicional sobre `estado=eq.listo`: el segundo no encuentra fila."""
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("PATCH", "revision_hallazgos", FakeResponse([]))
        r = client.post(f"/despliegue/{rid}/accion", json={"accion": "desplegar"},
                        headers=CABECERA)
        assert r.status_code == 200 and r.json()["hecho"] is False
        assert not mock_requests.called("PUT", "/merge")

    def test_si_el_merge_falla_el_permiso_vuelve(self, client, mock_requests, correos):
        """Un permiso consumido sin efecto deja el botón muerto: el peor de los errores."""
        rid = main._uuid_averia("ci", "9911")
        self._listo(mock_requests, rid)
        mock_requests.add("PUT", "/merge", FakeResponse({}, 409, text="conflicto"))

        r = client.post(f"/despliegue/{rid}/accion", json={"accion": "desplegar"},
                        headers=CABECERA)
        assert r.status_code == 502
        vuelta = mock_requests.called("PATCH", "revision_hallazgos")[-1][2]["json"]
        assert vuelta["estado"] == "listo"

    def test_el_texto_dice_el_paso_que_falta(self, client, mock_requests, correos):
        """El aviso tiene que nombrar el paso que falta: desplegar.

        Es lo único que separa este botón de uno que miente: `main` con el arreglo dentro
        no es producción hasta que alguien despliega. Y NO puede decir «reconstruye el
        add-on en Home Assistant»: desde la mudanza a `caja` eso arrancaba un segundo
        backend contra el mismo Supabase.
        """
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("PATCH", "revision_hallazgos",
                          FakeResponse([{"id": rid, "origen": "ci", "detalle": "algo"}]))
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))

        client.post("/revision/pr-listo", json=_listo_json(), headers=REVISION)
        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert main.PASO_QUE_FALTA in aviso["texto"]
        assert "add-on" not in aviso["texto"]
        assert len(aviso["texto"]) <= main.RECORDATORIO_MAX_TEXTO

    def test_el_boton_no_dice_que_esta_desplegando(self, monkeypatch):
        """El acuse decía «el deploy en marcha» cuando lo único hecho era mergear."""
        acuses = []
        monkeypatch.setattr(main, "_acusar_recibo", lambda t, x, **k: acuses.append((t, x)))
        monkeypatch.setattr(main, "_auth_boton", lambda *a, **k: None)
        monkeypatch.setattr(main, "_despliegue_decidir", lambda rid, accion: {
            "ok": True, "hecho": True, "accion": "desplegar", "pr": 7, "falta_reconstruir": True})
        main.despliegue_accion(None, main.DespliegueAccionRequest(accion="desplegar"),
                               aviso_id="11111111-2222-3333-4444-555555555555")
        titulo, texto = acuses[0]
        assert "Desplegando" not in titulo and "en marcha" not in texto
        assert main.PASO_QUE_FALTA in texto

    def test_sin_credencial_lo_dice_en_vez_de_fallar_en_silencio(self, monkeypatch):
        monkeypatch.setattr(main, "DEPLOY_GITHUB_TOKEN", "")
        resultado = main._mergear_arreglo(122)
        assert resultado["ok"] is False and "DEPLOY_GITHUB_TOKEN" in resultado["motivo"]

    def test_sin_auth_no_se_despliega(self, client):
        rid = main._uuid_averia("ci", "9911")
        assert client.post(f"/despliegue/{rid}/accion",
                           json={"accion": "desplegar"}).status_code == 403

    def test_solo_admite_las_dos_acciones(self, client):
        rid = main._uuid_averia("ci", "9911")
        r = client.post(f"/despliegue/{rid}/accion", json={"accion": "arreglar"},
                        headers=CABECERA)
        assert r.status_code == 422


class TestLaPantallaDeLlamada:
    """`GET /despliegue/pendiente`: lo que la pantalla de llamada anuncia al descolgar."""

    def test_cuenta_lo_que_espera_permiso(self, client, mock_requests, auth_headers):
        rid = main._uuid_averia("ci", "9911")
        mock_requests.add("GET", "revision_hallazgos",
                          FakeResponse([{"id": rid, "pr_numero": 122,
                                         "detalle": "el CI ha fallado en main"}]))
        r = client.get("/despliegue/pendiente", headers=auth_headers)
        assert r.status_code == 200
        pendiente = r.json()["pendiente"]
        # El id viaja para que el «sí» se aplique a ESTE despliegue y no al más reciente
        # resuelto otra vez al contestar (frontera 2 de docs/AVERIAS.md).
        assert pendiente["id"] == rid and pendiente["pr"] == 122
        # Y la frase es LA MISMA que diría el teléfono: un solo Jarvis, dos transportes.
        assert pendiente["apertura"] == main._apertura_despliegue()

    def test_sin_nada_pendiente_no_inventa_una_llamada(self, client, mock_requests, auth_headers):
        mock_requests.add("GET", "revision_hallazgos", FakeResponse([]))
        r = client.get("/despliegue/pendiente", headers=auth_headers)
        assert r.status_code == 200 and r.json()["pendiente"] is None

    def test_no_es_publico(self, client):
        """Dice qué se ha roto en producción y qué PR lo arregla: pide sesión."""
        assert client.get("/despliegue/pendiente").status_code in (401, 403)


class TestElBotonDeHablarlo:
    """El tercer botón del aviso: el que abre la pantalla de llamada."""

    def test_aparece_cuando_hay_dashboard_configurado(self, monkeypatch):
        monkeypatch.setattr(main, "FRONTEND_URL", "https://panel.ejemplo")
        rid = main._uuid_averia("ci", "1")
        acciones = main._acciones_aviso(rid, main.REGLA_DESPLIEGUE)
        assert [a["title"] for a in acciones] == ["Desplegar", "Ahora no", "Hablarlo"]
        # "URI" es el nombre reservado de la app de HA, no un id nuestro: si esto cambia,
        # el botón deja de abrir nada y no lo dice.
        assert acciones[-1]["action"] == "URI"
        # Con el id del permiso: sin él, el prompt de Jarvis volvía a resolver «el más
        # reciente» y podía descolgar hablando de otra cosa.
        assert acciones[-1]["uri"] == (
            f"https://panel.ejemplo/?llamada=1&aviso={rid}&tipo=despliegue")

    def test_sin_dashboard_el_aviso_sigue_sirviendo(self, monkeypatch):
        """Lo que se pierde es hablarlo, no decidir: los dos botones siguen ahí."""
        monkeypatch.setattr(main, "FRONTEND_URL", "")
        acciones = main._acciones_aviso(main._uuid_averia("ci", "1"), main.REGLA_DESPLIEGUE)
        assert [a["title"] for a in acciones] == ["Desplegar", "Ahora no"]


class TestElAvisoQueSuenaEnSilencio:
    """Qué avisos atraviesan el silencio del móvil. Hoy: exactamente uno.

    Es la misma frontera que decide quién puede llamarte por teléfono
    (`docs/LLAMADAS.md`): solo lo que se queda BLOQUEADO hasta que contestes. Si algún día
    suena por algo que podía esperar, dejarás de mirarlo — y con él se irá el aviso que sí
    importaba. Por eso está fijado en un test y no solo en un comentario.
    """

    def _cola(self, monkeypatch):
        monkeypatch.setattr(main, "AVISOS_MOVIL", True)
        monkeypatch.setattr(main, "_ultimo_sondeo_avisos", main.time.time())
        monkeypatch.setattr(main, "_avisos_movil", [])
        return main._avisos_movil

    def test_lo_que_se_pide_critico_lo_es(self, monkeypatch):
        cola = self._cola(monkeypatch)
        assert main._notificar("t", "x", critico=True) == "movil"
        assert cola[0]["critico"] is True

    def test_lo_demas_no(self, monkeypatch):
        cola = self._cola(monkeypatch)
        main._notificar("t", "x")
        assert cola[0]["critico"] is False


class TestElContextoDeLaLlamada:
    """Lo que Jarvis ya sabe al descolgar, sin tener que ir a buscarlo.

    Es una optimización de LATENCIA, no de capacidad: sin esto Jarvis contesta lo mismo,
    pero tardando una herramienta más. Y hablando eso se nota — medido, 1,7 s contra
    9,7 s. Se prueba aquí porque lo que se le mete al contexto es la avería.
    """

    def test_por_voz_ya_sabe_que_hay_pendiente(self, mock_requests):
        mock_requests.add("GET", "revision_hallazgos",
                          FakeResponse([{"id": main._uuid_averia("ci", "1"), "pr_numero": 126,
                                         "detalle": "el CI ha fallado en main"}]))
        sistema = main._jarvis_sistema(voz=True)
        assert "126" in sistema
        assert "el CI ha fallado en main" in sistema
        # Y lo importante no es que lo sepa, es que se le diga que NO vaya a buscarlo:
        # sabiéndolo pero sin esta línea, el modelo pide la herramienta igual.
        assert "SIN llamar a" in sistema

    def test_por_escrito_no_se_paga_la_consulta(self, mock_requests, monkeypatch):
        """El chat no va casi nunca de esto y los segundos ahí no se notan."""
        def _no(*a, **k):
            raise AssertionError("el contexto escrito no debe consultar el despliegue")
        monkeypatch.setattr(main, "_despliegue_pendiente", _no)
        main._jarvis_sistema(voz=False)

    def test_si_supabase_se_cae_la_llamada_sigue(self, mock_requests, monkeypatch):
        """El dato es adorno: un 502 aquí no puede llevarse por delante la conversación."""
        monkeypatch.setattr(main, "_despliegue_pendiente",
                            lambda: (_ for _ in ()).throw(RuntimeError("Supabase caído")))
        assert "Jarvis" in main._jarvis_sistema(voz=True)

    def test_si_supabase_se_cae_se_dice_que_no_se_sabe(self, mock_requests, monkeypatch):
        """Que la llamada siga no basta: el silencio se lee como «no hay nada».

        Con las tres consultas caídas, el contexto se quedaba sin una sola línea sobre lo
        pendiente y el modelo contestaba tan tranquilo que no había nada que hacer. Es lo
        que le pasó a Mikel el 2026-09-16, con un issue de la revisión abierto delante.
        """
        def _cae():
            raise RuntimeError("Supabase caído")
        for fn in ("_despliegue_pendiente", "_sesion_pendiente", "_revision_pendiente"):
            monkeypatch.setattr(main, fn, _cae)

        sistema = main._jarvis_sistema(voz=True)

        assert "NO SE HA PODIDO COMPROBAR" in sistema
        assert "NUNCA que no hay nada" in sistema

    def test_sin_nada_pendiente_no_se_inventa_contexto(self, mock_requests):
        mock_requests.add("GET", "revision_hallazgos", FakeResponse([]))
        assert "ESPERANDO TU PERMISO" not in main._jarvis_sistema(voz=True)


class TestElPermisoCaduca:
    """Un permiso de despliegue que nadie contestó no vale para siempre.

    Nació sin caducidad, y el fallo salió probando «avísame» el 2026-09-04: una fila en
    «listo» de la prueba de la víspera **secuestraba la pantalla de llamada** —el
    despliegue se anuncia antes que cualquier otra cosa, por diseño— y encima ofrecía
    desplegar un PR que ya estaba mergeado a mano y no existía.
    """

    def test_no_se_anuncia_uno_viejo(self, client, mock_requests, auth_headers):
        client.get("/despliegue/pendiente", headers=auth_headers)
        url = mock_requests.called("GET", "revision_hallazgos")[0][1]
        # Va en la consulta, no en un barrido que cierre filas: nadie decidió nada, y
        # poder ver después cuántos permisos se quedaron sin respuesta es justo el dato.
        assert "creado=gte." in url and "estado=eq.listo" in url

    def test_la_llamada_tampoco_se_queda_atascada(self, client, mock_requests, auth_headers):
        """Con el permiso caducado, lo que se anuncia es lo siguiente que haya."""
        mock_requests.add("GET", "sesion_avisos",
                          FakeResponse([{"id": "11111111-2222-3333-4444-555555555555",
                                         "titulo": "un aviso de sesión",
                                         "bloqueado": False}]))
        r = client.get("/llamada/pendiente", headers=auth_headers)
        assert r.json()["pendiente"]["tipo"] == "sesion"

    def test_la_herramienta_de_jarvis_usa_la_misma_puerta(self, mock_requests):
        """Si es demasiado viejo para anunciarlo, es demasiado viejo para desplegarlo."""
        r = main._j_desplegar()
        assert r["ok"] is False
        assert not mock_requests.called("PUT", "pulls")


class TestElAvisoDeLosProgramados:
    """`POST /programado/roto`: que un cron que se rompe deje de ser invisible.

    El agujero que cierra: la copia de seguridad semanal de Supabase **no se ejecutó
    nunca** (le faltaban los secrets) y nadie se enteró en meses, porque el canal de
    averías solo mira el CI y un workflow programado no tiene quien lo mire.
    """

    def test_avisa_sin_lanzar_ningun_arreglo(self, client, mock_requests):
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        r = client.post("/programado/roto",
                        json={"workflow": "Copia de seguridad de Supabase",
                              "url": "https://github.com/u/r/actions/runs/1",
                              "detalle": "Ha fallado sobre abc1234."},
                        headers=REVISION)
        assert r.status_code == 200 and r.json()["avisado"] is True

        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert aviso["regla"] == main.REGLA_PROGRAMADO
        assert "Copia de seguridad" in aviso["texto"]
        # Un cron roto casi nunca es código, y una sesión no puede tocar los secrets del
        # repositorio: aquí se avisa a una persona y ya.
        assert not mock_requests.called("POST", FIRE_URL)

    def test_no_repite_el_mismo_workflow(self, client, mock_requests):
        """La huella es el workflow, no el run: fallar cada semana por lo mismo es UN
        problema, no uno nuevo cada lunes."""
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        client.post("/programado/roto", json={"workflow": "Copia de seguridad de Supabase"},
                    headers=REVISION)
        apuntado = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert apuntado["huella"] == "Copia de seguridad de Supabase"

    def test_solo_enlaces_https(self, client, mock_requests):
        mock_requests.add("POST", "jarvis_recordatorios", FakeResponse([], 201))
        client.post("/programado/roto",
                    json={"workflow": "X", "url": "javascript:alert(1)"}, headers=REVISION)
        aviso = mock_requests.called("POST", "jarvis_recordatorios")[0][2]["json"]
        assert "javascript" not in aviso["texto"]

    def test_sin_token_no_avisa(self, client):
        assert client.post("/programado/roto", json={"workflow": "X"}).status_code == 403
