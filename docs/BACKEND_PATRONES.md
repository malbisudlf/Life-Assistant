<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

## Backend: patrones que hay que conocer

- **Cliente HTTP saliente**: TODO lo que sale del backend va por `http` (la sesión de
  módulo), nunca por `requests.get` suelto. Impone `HTTP_TIMEOUT` por defecto y
  reutiliza conexiones. Sin timeout, una llamada colgada retiene un hilo del pool de
  FastAPI para siempre. Los tests mockean `main.http`, no `main.requests`.
  La única salida que no va por `http` es el SDK de OpenAI, y por eso lleva su propio
  tope (`OPENAI_TIMEOUT`, 120 s, y un solo reintento): con lo que trae el SDK de serie
  (600 s de lectura y dos reintentos) un OpenAI colgado retenía el hilo media hora.
- **Interruptores booleanos por entorno**: siempre con `_flag("NOMBRE")`, nunca con una
  comparación a mano. Normaliza espacios y mayúsculas y acepta `0`, `false`, `no`, `off`
  y la cadena vacía como apagado. El patrón que había antes
  (`os.getenv(...) not in ("0", "false", "False")`) dejaba la función ENCENDIDA si
  escribías `FALSE`, `no` u `off`, y estaba repetido en once sitios. Todos esos flags
  existen para apagar algo que molesta (avisos que siguen saliendo, un vigilante que no
  para), así que fallar hacia "encendido" es fallar en la única dirección que importa.
  La excepción deliberada es `TRUST_FORWARDED_FOR`, que usa una lista blanca estricta
  (`in ("1", "true", "yes")`) porque es un opt-in de seguridad: ahí lo correcto es que
  cualquier valor raro deje la protección puesta, no que la quite.
- **Token de Graph**: una renovación puede traer `access_token` sin `refresh_token`; el
  protocolo permite no rotarlo. `save_token_data()` conserva el anterior cuando no llega
  uno nuevo. Escribir ese `None` encima mataba la conexión de Outlook de forma
  permanente y silenciosa: el siguiente `get_valid_token()` se encontraba
  `if not refresh_token: return None` y el calendario se quedaba vacío sin más salida
  que rehacer `/auth/login` a mano.
- **Dependencias opcionales**: lo que la documentación llame opcional no puede
  impedir arrancar. El cliente de OpenAI se crea de forma perezosa y devuelve 503
  si falta la configuración, nunca revienta el import.
- **Ideas → evento sugerido**: `extract_idea_from_text()` le pasa al modelo la fecha
  de hoy (si no, no puede resolver "el martes" o "mañana") y le pide también
  `fecha`/`hora` cuando la nota señala una cita. Lo que devuelve el LLM **nunca** se
  manda a Graph sin pasar por `sugerencia_evento()`, que valida que la fecha/hora
  tengan forma real (descarta cosas como `2026-02-30`) y exige un título no vacío.
  El evento no se crea solo: el endpoint solo devuelve `evento_sugerido` y el
  frontend lo ofrece como chip — crear el evento lo dispara el usuario. `/ideas/audio`
  (Whisper) y `/ideas/text` comparten la extracción y el guardado.
- **Zonas horarias**: Microsoft Graph devuelve fechas con nombres de zona de Windows
  ("Romance Standard Time"). `normalize_graph_dt()` + `WINDOWS_TZ_MAP` las convierten
  SIEMPRE a ISO UTC con sufijo `Z`. La zona del usuario es `TIMEZONE`/`LOCAL_TZ`
  (env, default `Europe/Madrid`) — úsala en vez de hardcodear zonas. Cualquier
  fecha nueva que salga de la API debe ser UTC-Z.
- **Kit self-hosted**: la instancia se personaliza por env — `TIMEZONE`,
  `CLASSES_CALENDAR`, `CORS_ORIGINS`, `HOME_ADDRESS`, `WEATHER_LAT`/`WEATHER_LON`
  (backend, ver `backend/.env.example` y `backend/check_config.py`) y `VITE_API_URL`,
  `VITE_HA_URL`, `VITE_HA_DASHBOARD_PATH`, `VITE_ENTREGAS_MARKER` (frontend).
  La guía de despliegue para terceros es `docs/DESPLIEGUE.md`: si añades una
  variable o migración, actualízala. No reintroduzcas valores personales
  hardcodeados en el código.
- **Calendarios por tipo** (`CALENDARIOS_POR_TIPO`, nace apagado; sección del mismo
  nombre en `main.py`). Existe para ver los eventos de colores en el widget del iPhone,
  que colorea por **calendario** y no por evento: las categorías de Outlook no le llegan,
  y por eso no se usan. Cada tipo vive en su calendario: Deporte (`CALENDARIO_DEPORTE`),
  Clases (`CLASSES_CALENDAR`), Uni (`CALENDARIO_UNI`: entregas, exámenes y lo demás de
  clase) y el de por defecto para el resto. El tipo lo decide `tipo_evento()` con palabras
  enteras sin tildes (las de uni ganan: «examen de educación física» es un examen), y
  **el calendario manda sobre el asunto**: lo que está en Deporte es deporte se llame como
  se llame. Lo que no se puede relajar:
  - **Leer es leerlos todos.** `get_events` junta el de por defecto con todos tus demás
    calendarios menos el de clases (que trae `/calendar/classes`), con el interruptor
    apagado también, y `/ha/events/soon` igual. Hasta el 2026-11-22 eran solo Deporte y
    Uni, y el calendario del trabajo no existía para Jarvis. La lista se recuerda una hora
    (`_agenda_cal_cache`), y un 404 de uno de ellos (borrado) se salta en vez de tumbar
    la agenda. Todo lo que mira la agenda (Jarvis, `huecos_libres`, la
    alarma del entreno, el resumen, las entregas) pasa por ahí. Cualquier lectura nueva
    del calendario que vaya directa a `/me/calendarView` solo ve el de por defecto: usa
    `get_events` o suma `_calendarios_extra()`. Las entregas de Moodle se buscan también en
    Uni (`_moodle_eventos_calendario`).
  - **Lo nuevo nace en su sitio.** `POST /calendar/events` sin `calendar_id` (dashboard y
    Jarvis) y las entregas nuevas de Moodle van al calendario de su tipo, que se crea si no
    existe (`_calendario_de_tipo(crear=True)`).
  - **Mover es crear y borrar** (`_mover_evento`), porque Graph no mueve eventos entre
    calendarios: el evento cambia de id. Primero la copia y luego el borrado; si el
    original no se deja borrar, se borra la copia, para que nunca quede dos veces. Si era
    una entrega de Moodle, se apunta su id nuevo en `moodle_entregas`, o la sincronización
    la daría por borrada a mano.
  - **Solo se mueve lo que no tiene efectos fuera**: tuyo (`isOrganizer`), suelto
    (`singleInstance`) y sin invitados. Borrar una reunión con gente les manda la
    cancelación; recrear una serie pierde sus excepciones. Esas se quedan, y se dice cuáles.
  - **Nunca en automático.** Lo hace la herramienta `ordenar_calendario` de Jarvis,
    simulando primero; mover de verdad se confirma con el botón. Un barrido periódico
    volvería a mover cada evento que devolvieras a mano a su sitio (en el iPhone, cambiar
    de calendario también es crear y borrar, así que el evento parece nuevo).
  - Con el interruptor apagado lo único que cambia es el `tipo` de cada evento, que el
    dashboard usa para pintarlo (`colorTipoEvento`). No hace falta ningún permiso nuevo de
    Graph: crear calendarios y mover eventos es `Calendars.ReadWrite`.
- **Tokens OAuth de Graph** se persisten en la tabla `oauth_tokens` de Supabase
  (`supabase/migrations/20260607_oauth_tokens.sql`). Antes se guardaban en
  `backend/.token`, pero ese fichero se perdía en cada `fly deploy` (el filesystem del
  contenedor se reconstruye desde la imagen) → forzaba reautenticación constante y
  desconexiones del calendario "cada dos por tres". `backend/.dockerignore` excluye
  `.env`/`.token`/`venv`/`__pycache__` de la imagen para que nunca se cuele un fichero
  local de desarrollo en producción. `get_valid_token()` renueva con el refresh token
  de forma transparente. Además hay una **copia en memoria** (`_token_cache`): antes
  cada endpoint de calendario leía la tabla, así que una carga del dashboard gastaba
  dos viajes de red en releer un token que no había cambiado, y el sondeo de HA sumaba
  otro por minuto. La copia se rellena al leer, se actualiza en `save_token_data()` y
  se tira si el refresh falla. Si tocas la escritura del token, mantén esa invalidación
  (y resetéala en `reset_state` de los tests, como el resto de estado de módulo).
  La renovación va **tras un cerrojo** (`_token_renovar_lock`, y dentro se vuelve a
  mirar la copia): agenda y clases se piden a la vez, y con el token caducado cada hilo
  renovaba por su cuenta con MSAL y escribía lo mismo en `oauth_tokens`.
  El **id del calendario de clases** también se recuerda (`_clases_cal_cache`, una hora
  como mucho): antes cada `/calendar/classes` pedía la lista entera de calendarios solo
  para reencontrarlo. Un 404 con el id recordado lo vuelve a buscar en el acto, y
  `/auth/callback` tira la copia (puede ser otra cuenta).
  **`SCOPES_BASE` incluye `Calendars.ReadWrite`** (necesario para crear/editar eventos): si
  cambias los scopes hay que **reautenticar** pasando otra vez por `/auth/login` →
  `/auth/callback`, porque el refresh token guardado está ligado al consentimiento
  anterior.
- **Cliente MSAL compartido** (`_msal_app()`, perezoso): construir un
  `ConfidentialClientApplication` descubre la autoridad por red, y antes se construía
  de cero en `/auth/login`, `/auth/callback` y en cada renovación de token.
- **Cola de jobs** (máquina de estados estricta, transiciones vía PATCH condicional de
  Supabase para que sean atómicas):
  `pending → claimed → running → done | failed`, y `failed → pending` con `retry`
  (incrementa `attempt`, máx. `MAX_JOB_ATTEMPTS=3`). El claim usa
  `?status=eq.pending` como guard: si devuelve 0 filas, otro worker ganó la carrera.
  `dedupe_key` es único: el upsert con `resolution=merge-duplicates` devuelve 0 filas
  en conflicto y entonces se recupera el job existente. `GET /jobs/pending` es
  lo que sondea `agent.py`: por eso el agente NO tiene `SUPABASE_KEY` en su `.env` — es
  la única consulta que se lo exigía, y la service_role key salta toda la RLS de la
  base. Si añades un endpoint nuevo que el agente necesite, que pase por el backend
  en vez de darle más alcance de Supabase directo.
  Los seis endpoints del ciclo de vida de un job (`/jobs/pending`, `claim`, `start`,
  `finish`, `POST .../events` y `/agents/heartbeat`) van con `Depends(verify_agente)`:
  aceptan `AGENT_TOKEN` **o** el JWT del usuario (el dashboard también los consulta).
  Los demás siguen con `verify_token` a propósito — el alcance de ese token es la cola
  de jobs, no la sesión entera, y vive en un `.env` de un PC que arranca solo. Si
  amplías `verify_agente` a un endpoint nuevo, añádelo a
  `TestAuthAgente::test_cubre_todo_lo_que_usa_el_agente`.
- **Ingesta de salud**: las métricas acumulativas (`step_count`, `active_energy`,
  `basal_energy`, `resting_energy`, definidas en `CUMULATIVE_METRICS`, constante de
  módulo compartida por las dos rutas de ingesta) solo se sobreescriben si el valor
  nuevo es MAYOR (llegan snapshots parciales a lo largo del día). Energía en kJ se
  convierte a kcal (÷ 4.184, `ENERGY_METRICS`). `sleep_analysis` guarda `sleep_start`
  ("HH:MM") en `extra` —vía `_hora_inicio_sueno()`, que la saca de `sleepStart` /
  `inBedStart` del punto y **nunca de su `date`**, que Health Auto Export pone a
  medianoche— y respeta el flag `excluded` (noches anuladas por el usuario).
  Escritura en **dos viajes por lote**, no uno por métrica: `_existentes_por_clave()`
  trae de golpe lo ya guardado para las fechas/nombres del lote y `_guardar_metricas()`
  hace un único upsert (`resolution=merge-duplicates`, aprovechando el
  `unique(metric_date, metric_name)` de la tabla) con el resto. Un GET+POST por
  métrica aquí son 60-90 viajes secuenciales a Supabase por sincronización del
  Watch — no lo reintroduzcas.
  **Un 0 en una métrica de sensor no se guarda** (`METRICAS_SIN_MEDIDA_EN_CERO` +
  `_cero_sin_medida()`, compartidos por las dos rutas): en HRV, FC, respiración, VO₂max,
  peso o sueño el 0 es "no se midió", y como el upsert resuelve por
  `(metric_date, metric_name)` esa fila **pisa la medida buena del día** y la deja
  irrecuperable. Es el espejo por nombre de la columna `cero_es_dato` de
  `_BRIEF_METRICAS`, y hay un test que comprueba que las dos no se desincronizan. En las
  acumulativas el 0 sí es un dato (un día de 0 pisos ocurrió) y se guarda. `value` a
  `None` también se conserva: ahí la medida suele estar en `extra` con otro nombre.
  La URL del upsert sale de `HEALTH_UPSERT_URL` y **lleva
  `?on_conflict=metric_date,metric_name`**: PostgREST resuelve `merge-duplicates`
  contra la CLAVE PRIMARIA salvo que se le nombre otra restricción, y aquí la primaria
  es `id` (uuid nuevo en cada inserción, que no colisiona nunca), así que sin ese
  parámetro cualquier fila repetida acaba en un 409 que tumba el lote entero. Mismo
  criterio para cualquier tabla cuya unicidad real no sea su clave primaria.
  Y un fallo de escritura **corta con 502**: los clientes son máquinas (Health Auto
  Export, un Shortcut de iOS) que no miran el cuerpo de la respuesta, así que un 200
  `{"ok": true}` con el error escondido dentro es indistinguible de haber sincronizado.
  Por lo mismo, **una sincronización de la que no se reconoce nada responde `ok: false`**
  con `_resumen_cuerpo()` (claves recibidas y tamaños, nunca valores) en el cuerpo y en
  el registro: un JSON bien formado con la estructura equivocada —un `{}`, el envoltorio
  de otro exportador— pasaba todas las validaciones y salía como `200 {"upserted": 0}`.
  Ojo con la condición: se mira lo RECONOCIDO (`grouped_metrics`/`samples`), no lo
  escrito, porque un lote de acumulativas que ya tenían un valor mayor escribe cero y es
  correcto.
  El cuerpo pasa antes por `_normalizar_lote_salud()`, que acepta la **lista de lotes**
  que manda el exportador con "Batch requests" activado además del `{"data": {...}}`
  suelto. Lo que no se reconozca sigue saliendo por un 400 — pero ese 400 **registra la
  forma de lo que llegó** (tipo, tamaño, content-type; los primeros bytes solo si ni
  siquiera era JSON): el detalle solo viajaba en la respuesta HTTP, que la app del móvil
  no enseña, y eso tapó semanas de sincronizaciones perdidas. Lo que no se tolera a
  propósito es `metrics` en la raíz sin `data`: esa forma no la manda nadie y sigue
  saliendo por el aviso de estructura desconocida.
  Ese aviso dice además **quién lo mandó** (`_cliente_http`, el `User-Agent` recortado) y
  separa el **cuerpo vacío** (0 bytes) del envoltorio ininteligible, en las dos rutas de
  ingesta. Las dos cosas son la misma lección un paso más atrás: al endpoint apuntan
  Health Auto Export y varios Atajos **con el mismo token y la misma URL**, así que "llega
  basura a `/health/ingest`" no se puede accionar sin saber cuál de los tres hay que
  abrir. Y los dos casos llevan a sitios opuestos: un envoltorio nuevo se arregla aquí,
  enseñándoselo al endpoint; 0 bytes es un cliente que ni llegó a construir el JSON —la
  trampa conocida del "Obtener contenido de URL" con un `Request Body` JSON sin campos, o
  una automatización REST a medio configurar— y **ninguna tolerancia del servidor lo va a
  arreglar, porque no ha llegado ni un dato**. Sigue siendo 400 en los dos casos: ese
  envío no guardó nada. El 400 de `/health/ingest/simple` no registraba nada de esto, solo
  el `→ 400` del middleware, que es exactamente lo que hizo durar semanas el del
  envoltorio.
- **Órdenes al PC: pedidos para `caja`, flags de HA de respaldo** (`_pedir_al_pc`). Con
  `PC_DIR`, cada orden (`wol`, `relanzar`, `suspender`, `apagar`, lista blanca
  `PC_ACCIONES`) es un fichero en `PC_DIR/pedidos/` que `caja` ejecuta en el acto; se
  escribe a `PC_DIR/.<orden>.tmp` y se renombra, con el temporal FUERA de `pedidos/`
  porque la unidad se dispara en cuanto ese directorio no está vacío. `pedidos/` no se
  crea desde aquí: si falta, el volumen no está montado y el pedido se quedaría dentro del
  contenedor. **Nunca los dos motores**: si el pedido se escribe, el flag no se pone; si
  falla, se registra y se cae al flag. Lo que ha hecho `caja` se lee en `GET /pc/estado`
  (tope de 4 KB, tolerante a un `estado.json` roto). Su `motor` sale del **mismo
  criterio que la escritura** (`_pc_dir_listo()`: `pedidos/` existe y se puede escribir)
  más si la última orden llegó (`_pc_ultimo_pedido_fallido`), no de que `PC_DIR` esté
  puesto: con el volumen roto dice `"caja_sin_montar"`. Si dijera «caja», el modal
  pintaría «trabajando en el pedido» de una orden que se fue al flag de HA. Todo lo que manda algo al PC pasa por
  esa función: los cuatro botones, las herramientas de Jarvis y el aviso que suspende.
  Sin `PC_DIR`, lo de siempre — flags globales en memoria que el dashboard marca y HA
  limpia al sondearlos. Un reinicio del backend se los lleva (aceptable para un respaldo).
  No los conviertas en estado persistente sin pensar en el poll de HA.
  - `_wol_pending` → `/wake-pc` marca, `/ha/wol-pending` recoge (magic packet).
  - `_agent_relaunch_pending` → `/relaunch-agent` marca, `/ha/agent-relaunch-pending`
    recoge. Para relanzar el agente efímero por SSH cuando el PC ya está encendido.
  - `_pc_power_action` (`"shutdown"|"suspend"|None`) → `/shutdown-pc` / `/suspend-pc`
    marcan, `/ha/pc-power-pending` recoge. Apagar/suspender no pasa por el agente: HA
    lo ejecuta por SSH directo (el agente es efímero y ya terminó).
- **Presencia (HA → backend)**: es el **único punto donde HA empuja un dato** en vez de
  sondear, porque aquí el que sabe es HA (tiene el `device_tracker` de la app del móvil)
  y el que necesita saber es el backend, que no puede llamar a HA (vive en la LAN, mismo
  mixed content que obligó a que el WOL pasara por aquí). `POST /ha/presencia`
  (`HA_POLL_TOKEN`) guarda zona, `en_casa` y coordenadas en la tabla `presence` — **una
  sola fila que se sobreescribe, sin histórico a propósito**: un registro de por dónde
  has pasado es el dato más sensible del proyecto y nada de lo que hay encima lo
  necesita. No es un flag en memoria como el WOL: aquellos son ÓRDENES pendientes
  (perderlas en un cold start cuesta volver a pulsar un botón) y esto es ESTADO
  (perderlo deja al dashboard sin saber dónde estás hasta que te muevas de zona). Con
  copia en memoria (`_presencia_cache`), igual que el token de Graph y por lo mismo:
  `/weather` y `/maps/departure` lo consultan en cada carga.
  La zona se traduce además a un **lugar** de una lista cerrada (casa, gimnasio, uni,
  fuera) con un listón de estabilidad antes de contar como llegada o salida; todo eso, y
  la única categoría de sitio que se guarda en los tramos, está en «Lugares» de
  `docs/JARVIS.md`.
  **Un dato caducado no se usa**: `presencia_vigente()` devuelve `None` pasados
  `PRESENCE_TTL_MINUTES`, porque dar el clima de donde estabas hace horas como si fuera
  el de donde estás es peor que caer al default — la misma regla de siempre, "no lo sé"
  no puede disfrazarse de dato. Por eso HA tiene que mandar **también un aviso periódico**,
  no solo los cambios de zona: sin él el TTL no puede distinguir "sigues en casa" de
  "HA se cayó". `GET /presencia` (JWT) sí devuelve lo caducado, marcado, para el panel
  de estado.
- **Casa: el acuse de las órdenes** (`_ha_ordenes_hist`): la cola `_ha_ordenes` se vacía
  al servirla, así que por sí sola no puede decir si una orden se la llevó HA, si se perdió
  o si caducó esperando. Cada orden que entra por `_j_casa_ordenar` lleva un `id` y deja
  además una entrada en ese historial (un `deque` de 50, en memoria): `ha_ordenes_pending`
  le pone la hora de `recogida` a las que sirve y marca `caducada` las que tira por TTL, y
  `_j_casa_ordenar` marca `caducada` la que tira por desbordar la cola. El `id` **no viaja
  a HA**: `GET /ha/ordenes-pending` sigue sirviendo servicio, entidad y datos, nada más.
  `_estado_orden_casa()` junta eso con el catálogo: «confirmada» solo si el catálogo llegó
  DESPUÉS de la recogida (`_ha_entidades_actualizado`) y dice el estado esperado. **Un
  reinicio borra el historial** y es aceptable por lo mismo que la cola: solo se pierde el
  acuse de las órdenes de ese momento, no las órdenes ni ningún estado. La fecha del
  catálogo se guarda junto a su copia en memoria (`_casa_entidades` pide
  `select=entidades,actualizado`, y `POST /ha/entidades` guarda la que acaba de escribir);
  si no se puede leer, la edad es `None` y el widget dice «sin dato», nunca «ahora mismo».
- **Casa en directo** (`HA_URL` + `HA_TOKEN`, sección «En directo» de `main.py`): el
  backend le pregunta a HA y le manda las órdenes por su API REST. Reglas:
  - **La cola solo recibe lo que HA SEGURO que no vio** (`_ha_llamar_servicio`, sección «Qué
    pasa con una orden directa» de `main.py`). Una sola regla, sin listas de lo que «se
    puede repetir»:

    | HA contesta… | Resultado | ¿Se encola? |
    |---|---|---|
    | 2xx | `hecha` | No |
    | 4xx (401/403: el usuario sin admin no puede; 400/404: no vale) | `rechazada`: `ok: false` con un motivo genérico, sin el cuerpo de HA | **Nunca** |
    | Nada, y es seguro que no llegó: `ConnectTimeout`, conexión rechazada, el nombre de `HA_URL` no resuelve | `en_cola` | Sí: el Green es el respaldo |
    | Nada, y pudo llegar: `ReadTimeout`, conexión cortada después de mandar (`RemoteDisconnected`, reset, «Connection aborted»), 5xx, cualquier cosa sin clasificar | `sin_confirmar`: se olvida la caché para que el refresco siguiente diga qué pasó | **Nunca**, sea el dominio que sea |

    Los dos caminos por los que una orden se hacía dos veces venían de encolar lo que HA ya
    tenía: su API no contesta hasta que el servicio termina y no lo cancela si el cliente
    se va, así que tras un timeout de lectura el Green repetía el script con `delay`, la
    pista siguiente o el desbloqueo lento; y lo que HA RECHAZABA se lo daba la cola al
    Green, que lo ejecuta con sus privilegios de administrador —justo lo que el usuario
    sin admin del token estaba para impedir—. Hubo listas blancas y negras de «lo
    repetible» (`_CASA_REPETIBLES`) y cada una tapaba casos sueltos. «No llegó» lo decide
    `_ha_no_llego()`, que recorre la excepción de fuera adentro (args, `reason` del
    `MaxRetryError` de urllib3, `__cause__`, `__context__`) y se queda con lo primero que
    reconoce: un `NewConnectionError` (que incluye el fallo de DNS) es «no salió»; un
    `ProtocolError`/`RemoteDisconnected`, «salió». Lo que no reconoce cuenta como que pudo
    salir: ante la duda, no se repite. Una `sin_confirmar` pasa a `confirmada` si una
    lectura POSTERIOR dice lo pedido (`_estado_orden_casa`, el mismo criterio que la cola).
  - **Una orden hecha anula lo que esperaba en la cola sobre lo mismo, y nada más**
    (`_casa_anular_pendientes()`): solo en el camino directo, solo cuando queda `hecha`,
    solo la misma entidad y solo la misma familia de estado (`_casa_familia()`:
    encender/apagar/alternar; bloquear/desbloquear/abrir; abrir/cerrar/parar/posición de
    persiana o garaje, contando `homeassistant.turn_on` sobre un `cover`; play/pausa/stop;
    armar en cualquier modo/desarmar/disparar la alarma) **o el mismo servicio**
    (`_casa_se_pisan()`: un `climate.set_temperature` 25 encolado cae ante un 21 hecho, igual
    que `volume_set` o `set_percentage`). Las anuladas quedan `caducada`. La anulación, el
    encolado y el sondeo del Green (`GET /ha/ordenes-pending`) comparten
    `_ha_ordenes_lock`, así que una orden o se anula o se sirve, nunca las dos. Queda una
    ventana que el cerrojo no cierra: se anula DESPUÉS de que HA conteste (hasta 8 s), y
    si el Green sondea en esos segundos se lleva lo encolado. Con dos motores la cola puede adelantar a lo directo: un
    encender que se encoló porque HA no aceptaba conexiones seguía ahí cuando el apagar
    salía directo, y el Green lo ejecutaba después. Una de otra familia no se toca (el
    `set_hvac_mode` sigue haciendo falta aunque luego se apague el termostato), ni una
    rechazada o sin confirmar anula nada. **Sin directo no se anula nunca**: hay un solo
    motor y el Green ejecuta en orden, como siempre.
  - **`homeassistant.*`, solo `turn_on`, `turn_off` y `toggle`** (`_CASA_HOMEASSISTANT`), por
    los dos caminos: `restart`, `stop` o `reload_*` administran HA, y por la cola los haría
    el Green con sus privilegios. Se rechaza antes de llamar a HA o de encolar. Lo mismo
    cualquier servicio que empiece por `reload` en cualquier dominio (`script.reload`,
    `scene.reload`, `input_boolean.reload`…): recargar la configuración es administrar HA.
  - **Un 401/403 al LEER el estado apaga el directo `HA_TOKEN_VETO_S` (10 min)**
    (`_ha_vetar_token`): con un token revocado, seguir preguntando haría que HA, con
    `ip_ban_enabled`, banease la IP de `caja` entera. En una ORDEN, un 401/403 es solo
    `rechazada`: puede ser que el usuario sin administrador no pueda con ese servicio, y
    apagar el directo mandaría la orden repetida a la cola del Green. Mientras dura el
    veto, `_ha_directo()` es falso (catálogo y cola, como sin HA). El error se registra una vez, sin el token, hasta que HA vuelva a aceptarlo. Y una
    orden hecha marca a HA como vivo (`_ha_marcar_vivo`), para que una lectura lenta de
    otro hilo no deje el widget diciendo «HA no contesta».
  - **Tras una orden, la caché se olvida; no se parchea con una relectura.** Leer el estado
    justo después de que HA conteste al servicio devolvía el de antes en las integraciones
    que lo reflejan un momento más tarde (nube, y a veces ESPHome o MQTT por carrera), y
    esa lectura se quedaba en la caché y en la respuesta como si fuera la nueva: la ficha
    del ventilador recién encendido volvía a «apagada». El estado que devuelve la orden
    sale de la respuesta de `POST /api/services` (los estados que cambiaron DURANTE la
    llamada, `_ha_estado_cambiado`), y si la entidad no está ahí es `None`, no un «off».
  - **Timeouts cortos, y un HA caído no se espera en cada petición**: el estado va con
    `(2, 3)` s y una caché de 3 s (`_ha_vivo`, bajo `_ha_vivo_lock`). Pregunta un hilo cada
    vez (`en_curso`) y **sin tener el cerrojo durante la petición**: con él cogido, un HA
    lento dejaba a todos los clientes parados hasta cinco segundos aunque tuvieran una
    lectura de hace un momento. Mientras uno pregunta, los demás sirven esa lectura si es
    de los últimos `_HA_VIVO_PUENTE_S`; si no hay ninguna válida (la primera, o justo tras
    una orden) esperan como mucho `_HA_ESPERA_LECTURA_S` y, si no llega, catálogo. Cada orden
    que HA pudo haber hecho (`hecha` o `sin_confirmar`) invalida la caché ENTERA —una
    escena cambia otras entidades— y sube `gen`, para que una lectura que ya iba en camino
    no se guarde como la de después. Un fallo marca HA como caído
    `HA_VIVO_FALLO_S` segundos y se sirve el catálogo. Se registra el paso a caído, no cada
    intento. Es estado de módulo: `conftest.py` lo vacía entre tests.
  - **El token solo en la cabecera `Authorization`**, y de los errores solo se registra el
    tipo de excepción o el código HTTP: el texto de una excepción de `requests` lleva la
    URL y el cuerpo de HA no tiene nada que hacer en `app_logs` ni en una respuesta.
  - **El catálogo sigue mandando en QUÉ hay**; HA en vivo solo dice CÓMO está
    (`_casa_entidades_al_dia`). Una entidad del catálogo que HA ya no conoce sale
    `unavailable`, no con el estado viejo del catálogo.
- **Serie diaria de presencia**: cada aviso acumula el tramo transcurrido en la métrica
  `time_at_home` de `health_metrics` (`value` = horas en casa, `extra.fuera` = horas
  fuera). Va ahí y no a una tabla propia para que entre sola en `/health/metrics` y con
  ella en el motor de correlaciones del frontend. Solo se guardan HORAS, nunca lugares.
  Dos cosas que no se pueden relajar: el tramo se **trocea por día local**
  (`_tramos_por_dia`) porque el que cruza la medianoche es el de la noche, justo el que
  más pesa al cruzarlo con el sueño; y un hueco de más de `PRESENCE_MAX_GAP_HOURS` **se
  descarta** en vez de imputarse entero a la última zona conocida. Del lado del
  frontend, `_serieFuera` exige `COBERTURA_PRESENCIA` horas contabilizadas en el día: si
  HA estuvo caído media jornada, ese día sale bajo en las dos columnas y sin el filtro
  se colaría como "día tranquilo en casa", que es lo contrario de lo que dice el dato.
- **Clima**: `/weather` (Open-Meteo, gratis, sin API key) resuelve la ubicación en tres
  escalones, de más a menos fiable: lo que mande el dispositivo (`?lat&lon`,
  geolocalización del navegador) → la presencia vigente que reporta HA → `WEATHER_LAT/LON`.
  El cálculo de salida (`/maps/departure`) hace lo mismo con `origin`, con fallback a
  `HOME_ADDRESS`. Por eso `origin` **no puede tener `HOME_ADDRESS` como default del
  modelo**: "no me mandaron origen" y "me mandaron justo mi casa" llegarían
  indistinguibles y la presencia nunca entraría en juego. La respuesta dice cuál de los
  tres se usó (`origen`: `dispositivo` / `presencia` / `casa`), porque una hora de salida
  calculada desde casa no vale lo mismo si estás en otra parte, y el dashboard lo enseña.
- **Caché de `/maps/departure`** (`_salida_cache`, `SALIDA_CACHE_S = 600`): Distance
  Matrix se paga por petición, y ya no la pide solo quien pulsa un botón: el widget «Lo
  siguiente» la pide solo al cargar, y `_regla_sal_ya`/`_regla_no_llegas` pasan por esta
  misma función (vía `_hora_salida`) desde el tick. La clave es
  `(destino en minúsculas y sin espacios alrededor, event_time, mode, origen normalizado)`
  y la entrada vale 10 min, lo que tarda el tráfico en cambiar de verdad. Tres reglas:
  - **Solo se guardan respuestas correctas.** Un 400/502 cacheado dejaría el ↺ del
    dashboard sin poder reintentar durante diez minutos, justo cuando más falta hace.
  - **El origen `lat,lon` se redondea a 3 decimales (~110 m)** con `_origen_normalizado`,
    y ese redondeado es también **lo que se manda a Google**, no solo la clave: la
    geolocalización del navegador baila unos metros entre cargas sin moverte, y sin
    redondear cada recarga sería una petición de pago nueva para la misma ruta.
  - **Todo bajo `_salida_lock`** (los endpoints síncronos corren en el threadpool), con
    purga de lo caducado al insertar y un tope de 256 entradas. Se devuelve una copia, no
    la entrada.
  Es estado de módulo, así que `tests/backend/conftest.py` lo vacía en `_limpiar_estado`:
  sin eso, la ruta de un test se la serviría al siguiente sin pasar por su mock.

- **De quién es cada fila** (columna `health_metrics.fuente`, `FUENTE_AUTO_EXPORT` /
  `FUENTE_ATAJO` / `FUENTE_PRESENCIA`): las dos ingestas escriben en la MISMA tabla y
  hasta ahora sin firma, así que "¿cuál de las dos ha dejado de correr?" se deducía a ojo
  comparando qué métricas faltaban. **Nullable a propósito**: lo ya guardado no se puede
  atribuir, y rellenarlo con una suposición sería inventarse el dato. Se lee en
  `GET /health/diagnostico`, que es lo que antes solo se veía mirando la tabla en crudo:
  huecos INTERCALADOS (los de antes del primer día medido no son huecos, es la prehistoria
  de la métrica), filas de relleno que no son medidas (los ceros del Atajo, misma regla
  que el uso del reloj) y la última escritura de cada cliente.


- **Cuánto tarda y qué se repite: `GET /dev/rendimiento`** (JWT). Cuentas en memoria desde el
  arranque (`backend/medidor.py`): cada ruta por su plantilla, cada llamada de salida (por
  tabla de Supabase, recurso de Graph o host; nunca la URL, que en Telegram lleva el token) y
  cada paso del tick. Una vez al día deja tres líneas «Rendimiento, …» en el registro del
  contenedor. Míralo antes de optimizar nada: hasta el 24/12/2026 el registro solo decía lo
  que pasaba de 8 s y las latencias había que deducirlas.
- **Graph, como mucho cuatro a la vez** (`_graph_turnos`, en la sesión): es el límite por
  buzón de Microsoft. La agenda pide sus calendarios en paralelo con `_graph_a_la_vez`, que
  entrega las respuestas en orden para que el error que sale sea el de siempre.
- **Quien guarde una copia de la agenda guarda `_agenda_gen` con ella** (leído ANTES de
  preguntar) y no la usa si ha cambiado. El número sube solo en la sesión `http` con cada
  escritura en un calendario, también si falló. Lo usan `/ha/events/soon` (copia de 3 min,
  que se vuelve a comprobar antes de anunciar algo) y el contexto de la llamada. **La agenda
  del dashboard no se copia**: lo que cambias desde el iPhone el backend no lo sabe.

- **Peticiones a Supabase en paralelo**: cuando dos consultas no dependen entre sí
  (`/training/summary` pide el último pago y las sesiones a la vez con
  `ThreadPoolExecutor`), lánzalas en paralelo en vez de en serie — se ejecuta en cada
  carga del dashboard, con el arranque en frío de Fly por delante. Si una depende del
  resultado de otra, en serie. Dos detalles para que el paralelo no cambie nada más que
  el tiempo: los resultados se **recogen en el orden de antes** (así, si fallan dos, sale
  el mismo error que en serie), y lo que pueda registrar algo se lanza con
  `contextvars.copy_context().run`, porque un hilo del pool no hereda la ruta de la
  petición y el aviso llegaría a `app_logs` sin decir de dónde viene.
  El tick de las reglas tiene su propia versión de esto: dentro de una pasada de
  `_correr_reglas`, el calendario y la salud se leen **una vez** (`_una_vez_por_pasada`)
  aunque los pidan varias reglas.
- **Supabase nunca devuelve más de 1.000 filas por petición**, pida el `limit` que pida:
  PostgREST lo recorta a su `db-max-rows` sin avisar. Toda lectura que pueda pasar de ahí
  va por `_leer_todas(url)` —sin `limit` en la URL y con un `order` que no empate—, que
  pagina hasta el total de `Content-Range`. Con un `limit=5000` en orden ascendente,
  `/health/metrics` perdía los días más nuevos (ver `docs/BUGS_HISTORICOS.md`).
- **Registro persistente (`app_logs`)**: `logger.error()`/`warning()` van a stdout Y a
  Supabase, porque el stdout se lo lleva la máquina de Fly al escalar a cero — que es
  justo por lo que el 409 de la ingesta de salud estuvo días registrándose sin que nadie
  lo viera. Lo hace `RegistroSupabase`, un `logging.Handler` enganchado al logger que ya
  existía: **para que algo nuevo quede registrado basta con llamar a `logger.error()`,
  no hay que tocar nada más**. Reglas que no se pueden relajar, todas por lo mismo
  (registrar no puede tumbar ni frenar una petición): la petición solo encola en memoria
  y escribe un hilo de fondo en lotes; la cola está acotada (`LOG_QUEUE_MAX`, tira las
  viejas y deja constancia de cuántas); y un fallo escribiendo el registro **se avisa por
  `stderr`, nunca por `logger`** — por `logger` se realimentaría con el error de escribir
  el error. Se persiste WARNING+ (`LOG_PERSIST_LEVEL`); bajar a INFO llena la tabla de
  ruido. En los tests va desactivado (`LOG_PERSIST=0` en `conftest.py`): encendido, el
  hilo colaría POSTs a `app_logs` en el `MockRouter` de cualquier test que registre algo.
- **Middleware `registrar_peticiones`**: la otra mitad de "logs para todo", la que no se
  puede escribir a mano en 60 endpoints. Registra 5xx, 4xx (menos el 401, que es el JWT
  caducando y el frontend ya lo resuelve), excepciones no controladas con su traza y las
  peticiones que pasan de `LOG_SLOW_MS`. Guarda `"MÉTODO /ruta"` **sin query string**: por
  ahí viajan `HEALTH_INGEST_TOKEN` y `HA_POLL_TOKEN` (soportados por compatibilidad con
  las integraciones ya desplegadas) y no pueden acabar en una tabla. Esa ruta viaja en un
  `ContextVar` hasta el handler, así que cada entrada dice en qué petición pasó.
- **`GET /logs`** (JWT) lo consume el panel de ajustes. Vuelca la cola antes de leer: se
  abre el panel PORQUE algo acaba de fallar, y si no, lo recién ocurrido tardaría
  `LOG_FLUSH_SECONDS` en aparecer. `nivel` va con lista blanca (`NIVELES_LOG`), no con
  regex: se interpola en la URL de Supabase (invariante 6 de `CLAUDE.md`).
