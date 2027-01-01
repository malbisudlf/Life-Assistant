"""Fixtures compartidas para los tests del backend.

Configura variables de entorno ANTES de importar main (el módulo exige
SECRET_KEY y DASHBOARD_PASSWORD al arrancar) y sustituye todas las llamadas
HTTP salientes (Supabase, Microsoft Graph, Google Maps) por un router de mocks.
"""
import os
import sys

os.environ.setdefault("SECRET_KEY", "test-secret-key")
os.environ.setdefault("DASHBOARD_PASSWORD", "1234")
os.environ.setdefault("OPENAI_API_KEY", "sk-test")
os.environ.setdefault("SUPABASE_URL", "https://supabase.test")
os.environ.setdefault("SUPABASE_KEY", "supa-test-key")
os.environ.setdefault("GOOGLE_MAPS_API_KEY", "maps-test-key")
os.environ.setdefault("HA_POLL_TOKEN", "ha-poll-token")
os.environ.setdefault("HEALTH_INGEST_TOKEN", "health-token")
os.environ.setdefault("HOME_ADDRESS", "Calle Falsa 123, Bilbao")
os.environ.setdefault("BRIEF_TOKEN", "brief-token")
os.environ.setdefault("AGENT_TOKEN", "agent-token")
# Sin esto, un backend/.env local con Enable Banking configurado (para probar el
# saldo de Revolut a mano) se cuela en los tests vía load_dotenv() dentro de main.py:
# load_dotenv() no pisa variables que YA existen en el entorno, así que fijarlas aquí
# a vacío es lo que garantiza "sin configurar" pase lo que pase en la máquina de quien
# ejecute la suite. Rompió un test que no tenía nada que ver con Revolut.
os.environ.setdefault("ENABLE_BANKING_APPLICATION_ID", "")
os.environ.setdefault("ENABLE_BANKING_PRIVATE_KEY_PATH", "")
# Lo mismo con la voz: con Fish Audio en el backend/.env local, los tests de Azure que
# esperan un fallo (502) caerían a Fish y darían 200.
os.environ.setdefault("FISH_AUDIO_API_KEY", "")
# El registro persistente escribe en Supabase desde un hilo de fondo. Encendido en los
# tests, ese hilo colaría POSTs a app_logs en el MockRouter de cualquier test que además
# registre un warning, y reventaría los asertos de "cuántas llamadas se hicieron". Los
# tests del registro llaman a _registro.volcar() a mano, que es lo que hace el hilo.
os.environ.setdefault("LOG_PERSIST", "0")
# Esperar al móvil es dormir de verdad: los tests que lo prueban ponen su propio plazo.
os.environ["UBICACION_ESPERA_S"] = "0"
# Mismo motivo que LOG_PERSIST: GASTO_PERSIST vale "1" por defecto en main.py, y con
# SUPABASE_URL ya fijado arriba el hilo de fondo `volcado-registro` arrancaría en toda
# la suite e intentaría un POST real a jarvis_gasto cada LOG_FLUSH_SECONDS.
os.environ.setdefault("GASTO_PERSIST", "0")
# El informe semanal lo dispara el mismo tick de HA que el resumen diario, y sale el día
# de la semana que toque. Muchos tests fijan el reloj a una fecha inventada: si esa fecha
# cae en domingo, el tick manda DOS correos y los asertos de "cuántos se enviaron" fallan
# por un motivo que no tiene nada que ver con lo que prueban. Mismo criterio que
# LOG_PERSIST: apagado por defecto, y los tests del informe lo encienden a mano.
os.environ.setdefault("INFORME_SEMANAL", "0")
# Lo mismo con el aviso proactivo de Jarvis: lo dispara el mismo tick pasada su hora, y
# varios tests fijan el reloj por la tarde para probar otra cosa. Sus tests lo encienden.
os.environ.setdefault("JARVIS_PROACTIVO", "0")
# Y con el vigilante de la ingesta, por la misma razón: cuelga del tick y consulta la
# última escritura de health_metrics, así que sumaría un GET a los asertos de "cuántas
# llamadas se hicieron" de cualquier test del tick. Sus tests lo encienden a mano.
os.environ.setdefault("INGESTA_VIGILAR", "0")
# El latido contra `backend_latidos` lo dispara el middleware en CUALQUIER petición, y en
# un hilo: encendido, cada test del cliente sumaría un POST a destiempo a sus asertos de
# llamadas. Sus tests lo encienden a mano.
os.environ.setdefault("LATIDO", "0")
# La posición de lo que lee el teléfono se guarda en Supabase en cada trozo: encendido,
# cualquier test de `/telefono/lectura` haría un POST de verdad a `lecturas_telefono`.
# Sus tests lo encienden a mano.
os.environ.setdefault("LECTURA_PERSISTIR", "0")
# Y con la economía del resumen: sus titulares salen de feeds por HTTP, así que
# encendida por defecto cada test del resumen intentaría descargar tres URLs de internet
# en una suite que no toca la red. Sus tests la encienden a mano.
os.environ.setdefault("BRIEF_ECONOMIA", "0")
os.environ.setdefault("BRIEF_FT", "0")
# Y con el turno de noche, por lo mismo: cuelga del mismo tick y, pasada su hora, leería
# el buzón y llamaría a dos modelos en cualquier test que fije el reloj de madrugada. Sus
# variables nacen apagadas en main.py; aquí se fijan explícitamente para que un
# backend/.env local con el turno encendido no cambie lo que hace la suite.
os.environ.setdefault("NOCHE_TURNO", "0")
# OneDrive se fija con asignación y no con setdefault: Windows trae de serie una variable
# `OneDrive` con la ruta de tu carpeta, y allí los nombres no distinguen mayúsculas, así
# que `ONEDRIVE` ya «existía» y la suite arrancaba con OneDrive encendido en ese PC.
os.environ["ONEDRIVE"] = "0"
os.environ.setdefault("NOCHE_CORREO", "0")
os.environ.setdefault("NOCHE_ARREGLA", "0")
# Las tareas nacen apagadas; se fijan aquí por lo mismo que el turno de noche. Sus
# tests las encienden con monkeypatch.
os.environ.setdefault("TAREAS_TODO", "0")
# Los anuncios de lo que vende: encendidos por un .env local, las fotos de Telegram y el
# tick irían por otro sitio. Sus tests los encienden.
os.environ.setdefault("VENTAS", "0")
# Y apagar al salir de casa sin preguntar: sus tests lo encienden.
os.environ.setdefault("SALIR_CASA_APAGAR", "0")
# La anticipación apunta en un hilo cada herramienta que se ejecuta: encendida por un
# backend/.env local, colaría POSTs a jarvis_eventos en los asertos de llamadas. Sus
# tests la encienden con monkeypatch.
# El parking de Deusto se mira desde el tick, en un hilo: encendido, cualquier test del tick
# con el reloj en horario lectivo pediría la web de la universidad a destiempo. Y sin
# fichero, para no dejar muestras inventadas en el disco. Sus tests ponen el suyo.
os.environ["PARKING_MUESTREO"] = "0"
os.environ["PARKING_FICHERO"] = ""
os.environ["PARKING_SIN_CLASE"] = ""
# Y lo que ha dicho que no va: sin fichero, para no leer ni escribir el de verdad.
os.environ["AUSENCIAS_FICHERO"] = ""
os.environ["ANTICIPA"] = "0"
os.environ["ANTICIPA_SUGIERE"] = "0"
# Jarvis reparte el trabajo entre dos modelos: el pequeño decide SI hace falta una
# herramienta y el grande CUÁL (ver el bucle de /jarvis). Con los dos al mismo valor ese
# reparto queda desactivado, que es lo que quieren los tests del bucle — si no, cada
# vuelta con herramienta consumiría dos respuestas del guion del modelo simulado y todos
# hablarían del enrutado en vez de de lo que prueban. El reparto tiene sus propios tests,
# que lo encienden a mano (TestJarvisModelos).
os.environ.setdefault("JARVIS_MODEL_ACCION", "gpt-6-luna")
# Las órdenes al PC por `caja`: sin fijarlo aquí, un backend/.env local con PC_DIR haría
# que los tests de los flags de HA escribieran pedidos en un directorio real. Los tests de
# caja lo apuntan a un tmp_path con monkeypatch (test_pc_caja.py).
os.environ.setdefault("PC_DIR", "")
# Lo mismo con Home Assistant en directo: un backend/.env local con HA_URL y HA_TOKEN haría
# que los tests de la casa llamaran a un HA de verdad en vez de encolar. Los tests del
# directo los fijan con monkeypatch (test_casa.py, TestCasaEnDirecto).
# FORZADAS a vacío, no `setdefault`: si están exportadas en la shell o en el CI, un
# `setdefault` las respetaría y la suite hablaría con un HA de verdad con el token real.
# Vacías y ya puestas, `load_dotenv()` tampoco las pisa con las del `.env`.
os.environ["HA_URL"]   = ""
os.environ["HA_TOKEN"] = ""

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "backend"))

import json as json_lib
import warnings
from datetime import datetime

import pytest

# Starlette avisa al importar su TestClient de que prefiere `httpx2` a `httpx`. No es
# nuestro: `httpx` va fijado en backend/requirements.txt porque lo usa `openai`, y pasar a
# `httpx2` es una dependencia nueva que no se mete por un aviso. Filtrado por el texto
# exacto y no por categoría, para que cualquier otro aviso de Starlette siga saliendo:
# un resumen de avisos que siempre trae el mismo ruido acaba sin leerse, y entonces no se
# ve el que sí importa.
warnings.filterwarnings(
    "ignore",
    message=r"Using `httpx` with `starlette\.testclient` is deprecated",
)
from fastapi.testclient import TestClient  # noqa: E402

import main


class FakeResponse:
    def __init__(self, json_data=None, status_code=200, text="", content=b"", headers=None):
        self._json = json_data if json_data is not None else []
        # Las cabeceras solo importan en un sitio: el `Content-Range` con el que Supabase
        # devuelve cuántas filas tiene una tabla (la pestaña Base de datos de la zona dev).
        self.headers = headers or {}
        self.status_code = status_code
        self.text = text or ""
        self.encoding = "utf-8"
        # Cuerpo binario, para lo que no devuelve JSON: hoy el audio de Azure Speech.
        self.content = content

    def json(self):
        return self._json

    def iter_content(self, chunk_size=1):
        """El cuerpo a trozos, como `requests` con `stream=True`.

        Lo usa la descarga acotada del buzón (`_descarga_acotada`), que corta un correo
        desmesurado sin traerlo entero a memoria. Se sirve del JSON ya serializado para
        que un test pueda montar un cuerpo gigante sin escribir bytes a mano.
        """
        crudo = self.content or json_lib.dumps(self._json).encode("utf-8")
        for i in range(0, len(crudo), max(chunk_size, 1)):
            yield crudo[i:i + max(chunk_size, 1)]

    def close(self):
        pass


class MockRouter:
    """Enruta requests.get/post/patch/delete simulados por (método, fragmento de URL)."""

    def __init__(self):
        self.routes = []   # (method, fragment, response_or_callable)
        self.calls = []    # (method, url, kwargs)

    def add(self, method, fragment, response):
        self.routes.append((method.upper(), fragment, response))

    def _dispatch(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        for m, fragment, resp in self.routes:
            if m == method and fragment in url:
                if callable(resp):
                    return resp(url, **kwargs)
                return resp
        # Por defecto: éxito vacío (como Supabase sin filas)
        return FakeResponse([], 200)

    def get(self, url, **kwargs):
        return self._dispatch("GET", url, **kwargs)

    def post(self, url, **kwargs):
        return self._dispatch("POST", url, **kwargs)

    def patch(self, url, **kwargs):
        return self._dispatch("PATCH", url, **kwargs)

    def delete(self, url, **kwargs):
        return self._dispatch("DELETE", url, **kwargs)

    def put(self, url, **kwargs):
        return self._dispatch("PUT", url, **kwargs)

    def called(self, method, fragment):
        return [c for c in self.calls if c[0] == method.upper() and fragment in c[1]]


@pytest.fixture
def mock_requests(monkeypatch):
    router = MockRouter()
    # main usa una sesión única (main.http) con timeout por defecto, no requests.* suelto.
    monkeypatch.setattr(main.http, "get", router.get)
    monkeypatch.setattr(main.http, "post", router.post)
    monkeypatch.setattr(main.http, "patch", router.patch)
    monkeypatch.setattr(main.http, "delete", router.delete)
    # PUT lo usa el merge del PR del arreglo (`_mergear_arreglo`), y solo eso.
    monkeypatch.setattr(main.http, "put", router.put)
    return router


def _limpiar_estado():
    main._nc_activa, main._nc_mirar = None, main.NOCHE_CLAUDE
    main._nc_fecha_hecha, main._nc_fecha_mano, main._nc_sin_tabla = "", "", False
    # Los intentos de login viven en Supabase (login_attempts), no en memoria: no hace
    # falta limpiarlos aquí, cada test que los necesite mockea su propia respuesta.
    with main._rate_lock:
        main._rate_buckets.clear()
    # La llamada, a más: lo último que Jarvis quiso decirle, y lo que está a medias.
    main._llamada_ultima.update(ts=0.0, texto="", cogida=True)
    main._lote_ultimo.update(pid="", ts=0.0)
    for d in (main._saludos_vivos, main._saludos_pids, main._notas_voz, main._trabajos_contados):
        d.clear()
    # Los contadores de sondeos fallidos: si se quedaran de un test a otro, una avería
    # de un test contaría como tercer sondeo del siguiente.
    main._vigilancia.clear()
    main._wol_pending = False
    main._agent_relaunch_pending = False
    main._pc_power_action = None
    main._pc_ultimo_pedido_fallido = False
    main._token_cache = None
    # El id del calendario de clases: cada test monta el suyo, y con la copia del
    # anterior no se pediría la lista de calendarios que el test ha simulado.
    main._clases_cal_cache = None
    # Y la lista de los demás calendarios de la agenda, por lo mismo.
    main._agenda_cal_cache.clear()
    # Las copias de Moodle para el widget Uni: sin vaciarlas, un test le serviría al
    # siguiente sus asignaturas sin pasar por su mock.
    main._moodle_uni_cache.clear()
    main._moodle_usuario.clear()
    main._presencia_cache = None
    # El lugar en memoria (crudo, firme, última llegada) y las clases recordadas: sin
    # vaciarlos, un test que te deja en el gimnasio dejaría ahí al siguiente.
    main._lugar_estado.clear()
    main._clases_hoy.update(ts=0.0, eventos=None)
    main._ausencias_filas = None
    main._tramos_sin_lugar = False
    # La caché de /maps/departure: sin vaciarla, el primer test que calcule una ruta le
    # serviría su respuesta al siguiente que pida la misma, sin pasar por su mock.
    main._salida_cache.clear()
    # Las plazas del parking de Deusto, que duran 30 s: el saludo de la llamada las dice si
    # estás cerca, así que un test que las lea cambiaba el «¿Señor?» de otro. Solo se veía
    # cuando xdist los ponía seguidos en el mismo proceso (CI de main, 2026-12-25).
    main._parking_deusto_cache.clear()
    # El interruptor del resumen diario: sin limpiarlo, un test que lo apague dejaría el
    # correo apagado para todos los que vinieran detrás.
    main._brief_ajustes_cache = None
    # Copias en memoria de la lista blanca de MCP y del catálogo de la casa: sin esto, un
    # test que conecte un servidor o guarde dispositivos se los dejaría puestos al
    # siguiente. Las sesiones MCP van con ellas, como en _mcp_invalidar().
    main._mcp_guardados_cache = None
    main._ha_entidades_cache = None
    main._ha_entidades_actualizado = None
    main._mcp_sesiones.clear()
    main._mcp_lectura.clear()
    main._ha_ordenes.clear()
    # Por dónde iba la lectura del teléfono: sin vaciarla, «sigue» en un test seguiría
    # la lectura que dejó a medias el anterior.
    main._lectura_posiciones.clear()
    main._lectura_cargada = False
    main._ha_ordenes_hist.clear()
    # Lo último que se leyó de HA en directo, y si se le dio por caído: sin vaciarlo, un
    # test serviría sus estados (o su HA caído) al siguiente sin pasar por su mock. Y
    # `en_curso`: uno que se quedara «preguntando» haría esperar a todos los de detrás.
    # Y el veto por token rechazado: sin vaciarlo, el test que lo provoca dejaría a los
    # siguientes diez minutos sin directo.
    main._ha_vivo.update(estados=None, ts=0.0, fallo_ts=0.0, caido=False, en_curso=False,
                         veto_hasta=0.0, veto_avisado=False)
    # El middleware registra todo 4xx/5xx, así que la cola arrastraría entradas de un
    # test al siguiente. `_purgado` también se resetea: es "una purga por proceso".
    with main._registro._lock:
        main._registro._cola.clear()
        main._registro._descartados = 0
    main._registro._purgado = False
    # La caché del aviso de reloj: sin resetearla, el primer test que lo dispare dejaría
    # marcado el día y los siguientes no verían nada (mismo criterio que _token_cache).
    main._reloj_avisado_dia = None
    main._reloj_hora_cache.clear()
    main._proactivo_dia = None
    main._ultima_destilacion = 0.0
    # El vigilante de la ingesta solo mira una vez por hora: sin resetear el reloj, el
    # primer test que lo dispare dejaría mudos a los siguientes.
    main._ultima_vigilancia = 0.0
    # Lo mismo con el vigilante del sistema, y el fallo apuntado del disparo de la
    # rutina: sin resetearlo, un test que lo deje apuntado haría que el siguiente
    # reintentara un disparo que no le corresponde.
    main._ultima_vigilancia_sistema = 0.0
    main._ultima_vigilancia_gemelos = 0.0
    main._ultima_vigilancia_espacio = 0.0
    main._ultima_vigilancia_migraciones = 0.0
    main._sin_ruta.clear()
    main._ultimo_latido = 0.0
    main._latido_fallo_dicho = False
    main._token_por_query_visto.clear()
    main._ultima_regla_salud = 0.0
    main._ultima_vigilancia_web = 0.0
    main._ultima_revision_correo = 0.0
    main._reglas_dia.clear()
    main._rutina_ultimo_fallo = None
    # La cola de avisos al móvil y el reloj del último sondeo de HA: sin resetearlos, un
    # test que encole un aviso se lo dejaría al siguiente, y el canal vivo de uno
    # cambiaría el de otro.
    main._avisos_movil.clear()
    main._ultimo_sondeo_avisos = 0.0
    # El tope por hora de las preguntas de Jarvis: sin vaciarlo, la suite entera
    # compartiría seis notificaciones.
    main._preguntas_enviadas.clear()
    # Cuándo mandó Health Auto Export por última vez: lo escribe /health/ingest, así que
    # sin resetearlo «días sin entrenar» regañaba o no según qué test hubiera ido antes.
    main._ultimo_envio_entrenos = 0.0
    # El reloj de "quién sigue sondeando" que alimenta la pestaña Crons de la zona dev:
    # lo escribe el middleware en CADA petición, así que sin limpiarlo un test se
    # llevaría los sondeos de todos los anteriores.
    main._sondeos.clear()
    # La copia en memoria de la cartera de Indexa: sin tirarla, el primer test que la
    # llene dejaría a los siguientes leyendo su respuesta en vez de la que mockean.
    main._finanzas_cache = None
    # Lo mismo con el saldo de Revolut y el JWT de aplicación de Enable Banking.
    main._revolut_cache = None
    main._eb_jwt_cache = None
    # Y con los precios de la cartera manual de ETFs (Yahoo Finance).
    main._etf_precios_cache = None
    # El despertador del tick de alarmas. `None` = "no sé cuándo toca", que es lo que
    # obliga al siguiente tick a consultar; sin resetearlo, un test que deje una alarma
    # lejana haría que el siguiente ni mirase.
    main._alarma_siguiente = None
    main._alarma_apuntes.clear()
    # El reloj rápido de los recordatorios arranca en None en producción («mira una
    # vez»); aquí en «nada pendiente», para que el tick de alarmas de cualquier test no
    # lance un hilo con una consulta que sus asertos no esperan.
    main._recordatorio_siguiente = float("inf")
    main._recordatorio_apuntes.clear()
    main._recordatorio_corriendo = False
    # La última escalada en pie (lo que el tick repite mientras suena) y la espera al
    # sueño del resumen: las dos viven en memoria y las dos deciden lo que contesta el
    # siguiente tick, así que un test que las deje puestas cambia el resultado de otro.
    main._alarma_sonando = None
    main._olvidar_despertar()
    # La espera del correo tras un rechazo de la credencial: un test que la deje puesta
    # haría que el siguiente no mandara nada solo.
    main._levantar_espera_correo()
    # La señal de despertar que abre el teléfono y el corte de la noche: los dos deciden
    # si la siguiente llamada suena. `_despliegue_por_llamar` arranca en None en
    # producción («mira una vez»); aquí en False, para que el tick de cualquier test no
    # sume una consulta de permisos pendientes a sus asertos de llamadas.
    main._despierto = None
    main._despierto_mirado = None
    main._acostarse_cache.clear()
    main._despliegue_por_llamar = False
    # El id de la lista de To Do: sin vaciarlo, se serviría sin pasar por el mock del test.
    main._todo_lista_cache.clear()
    # Lo ya mirado para la voz: sin vaciarlo, un test vería la agenda de otro.
    main._contexto_voz_cache.clear()
    main._farmacias_cache.update(hasta=0.0, pagina="")
    # La copia de «¿hay algo dentro de un cuarto de hora?» y las cuentas de rendimiento.
    main._eventos_pronto.clear()
    main._ingestas_vacias.clear()
    for m in (main._medidas_rutas, main._medidas_salidas, main._medidas_tick):
        m.vaciar()
    # El día de la última purga de la salud de la familia: sin vaciarlo, solo el primer
    # test que ingiera algo vería el DELETE de la retención.
    main._familia_purgado.clear()
    # Telegram: lo ya atendido, la ventana de la conversación y los botones pendientes.
    # Sin vaciarlos, un update_id de un test se daría por repetido en el siguiente, y la
    # conversación de uno viajaría como historial del otro.
    main._ubicacion_pedida.update(ts=0.0, marca="")
    main._telegram_vistos.clear()
    main._telegram_pendientes.clear()
    main._telegram_olvidar()


@pytest.fixture(autouse=True)
def reset_state():
    """Estado en memoria limpio entre tests (rate limiting, flags WOL/relanzado y las
    copias en memoria del token de Graph y de la presencia)."""
    _limpiar_estado()
    yield
    _limpiar_estado()


@pytest.fixture
def client():
    return TestClient(main.app)


@pytest.fixture
def auth_headers():
    return {"Authorization": f"Bearer {main.create_token()}"}


@pytest.fixture
def reloj_parado(monkeypatch):
    """`reloj_parado(2027, 1, 1, 0, 10)`: para `datetime.now()` de main en esa hora de aquí, y
    la devuelve. Sin nada, en la de ahora: para comparar dos textos que llevan la hora, que
    si no fallan cuando el minuto cambia entre uno y otro. `time.time()` sigue andando."""
    def _parar(*cuando):
        ahora = (datetime(*cuando, tzinfo=main.LOCAL_TZ) if cuando
                 else datetime.now(main.LOCAL_TZ))

        class _Reloj(datetime):
            @classmethod
            def now(cls, tz=None):
                return ahora.astimezone(tz) if tz else ahora.replace(tzinfo=None)
        monkeypatch.setattr(main, "datetime", _Reloj)
        return ahora
    return _parar


@pytest.fixture
def graph_token(monkeypatch):
    """Simula sesión de Microsoft Graph activa."""
    monkeypatch.setattr(main, "get_valid_token", lambda: "graph-token")
    return "graph-token"


@pytest.fixture
def login_attempts_mock(mock_requests):
    """Simula la tabla login_attempts de Supabase con una lista en memoria.

    _check_login_rate() ahora consulta Supabase en cada intento; sin este fixture,
    cualquier test que llame a /auth/password intentaría una llamada de red real.
    """
    from datetime import datetime, timezone

    fallos = []

    def _get(url, **kwargs):
        return FakeResponse([{"created_at": t} for t in fallos])

    def _post(url, **kwargs):
        fallos.append(datetime.now(timezone.utc).isoformat())
        return FakeResponse([], 201)

    def _delete(url, **kwargs):
        fallos.clear()
        return FakeResponse([], 204)

    mock_requests.add("GET", "/rest/v1/login_attempts", _get)
    mock_requests.add("POST", "/rest/v1/login_attempts", _post)
    mock_requests.add("DELETE", "/rest/v1/login_attempts", _delete)
    return fallos
