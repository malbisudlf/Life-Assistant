<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

## Backend: Jarvis y la proactividad

El asistente, sus herramientas y todo lo que el sistema dice sin que le hablen
(reglas, avisos, vigilantes). El correo de la mañana está en `docs/BRIEF.md` y
el resto de patrones del backend en `docs/BACKEND_PATRONES.md`.

- **Jarvis** (`POST /jarvis`, `POST /jarvis/ejecutar`): un cerebro, muchas bocas. Entra
  lenguaje natural y sale una respuesta, habiendo consultado o actuado por el camino. El
  cliente solo manda texto: **la decisión de qué herramienta usar vive entera en el
  backend**, para que el día que se le hable desde otro sitio (el PC, un altavoz) no haya
  que reimplementarla. No metas lógica de herramientas en `Dashboard.jsx`.
  Las herramientas **no son integraciones nuevas**: son envoltorios de los endpoints que
  ya existen, llamados igual que en `construir_brief()` (`credentials=None`), para heredar
  su normalización y su manejo de errores. `_JARVIS_HERRAMIENTAS` es la única fuente de
  verdad — de ahí salen el esquema que ve el modelo, el despachador y la puerta de
  confirmación. Añadir una capacidad es añadir una entrada.
  Tres cosas que no se pueden relajar:
  - **La frontera de confirmación.** Las consultas y las acciones que ya tienen un botón
    en el dashboard (encender el PC, guardar una idea) las ejecuta el modelo; pedir
    permiso para lo que se hace con un clic solo estorba. Lo marcado `confirmar: True` el
    modelo lo **propone** y devuelve `pendiente`, y solo `/jarvis/ejecutar` lo hace. Y ese
    endpoint **solo admite las herramientas marcadas** (más las de `PREGUNTAS_ACCIONES`,
    ver abajo) — abrirlo al registro entero lo convertiría en un ejecutor de herramientas
    arbitrarias por HTTP. Qué se confirma hoy, en «Qué pide permiso» justo debajo.
    **La propuesta es una sola pregunta corta** (2026-11-09, Mikel: «es demasiado
    redundante»): «De acuerdo, ¿abro la puerta?». El detalle lo lleva el botón, escrito
    por el backend, y el modelo no lo repite (`_AVISO_PENDIENTE`). Por teléfono la
    pregunta la escribe el backend (`_pregunta_hablada`) y Claude solo dice «De acuerdo.»:
    parche 44 en `telefono/PARCHES.md`.
  - **El despachador filtra los argumentos a los declarados en el esquema.** Los redacta
    un modelo a partir de texto: sin el filtro, un nombre inventado llegaría como kwarg a
    la función envuelta (`credentials`, `days`…) y decidiría cosas que no le tocan.
  - **Una herramienta que revienta no tumba la conversación**: el fallo vuelve al modelo
    como resultado, que puede decirlo. Un `except` que devolviera `None` repetiría el bug
    del agente PC — "no pude preguntar" no es "no hay nada".
  - **Una herramienta con `confirmar` verdadero (fijo o dinámico) nunca se ejecuta desde
    el servidor MCP del teléfono** (`POST /mcp/telefono`, `docs/LLAMADAS.md`): se rechaza
    con un error, igual que en el chat se queda `pendiente` — solo que aquí no hay botón
    de confirmar al otro lado de una llamada, así que no hay ejecución posible en ningún
    caso. El gate es literalmente `_jarvis_confirma()`, sin excepción ni atajo por venir
    de una sesión de Claude Code con `--dangerously-skip-permissions`.
  **Qué pide permiso (desde el 2026-11-08).** Mikel: «quitar la mayoría de pedidas de
  permiso, salvo lo estrictamente importante» (memoria «menos permisos»). La regla que queda:
  **se confirma lo que le llega a otra persona, lo que no tiene vuelta, el dinero, abrir la
  casa y lo que lanza código o toca producción.** Todo lo demás se hace al momento.

  | Se confirma | Por qué |
  |---|---|
  | `whatsapp_enviar`, `whatsapp_programar` | le llega a otra persona |
  | `llamar_a_alguien` (desde el 2026-11-18, «¿Llamo a Erik?») | habla con otra persona en su nombre |
  | `editar_evento`, `borrar_evento` **solo si es una reunión suya con invitados** (`_evento_con_gente`) | les llega el cambio o la cancelación |
  | `borrar_idea` (varias de una vez con una sola pregunta, desde el 2026-11-18), `pelis_borrar`, `series_borrar` | no hay papelera |
  | `cobrar_entrenamiento` | dinero; deshacerlo es ir a Supabase a mano |
  | `garaje`; en `casa_ordenar`, alarma, cerraduras, puertas, persianas y la privacidad o grabación de las cámaras (`_casa_pide_confirmar`) | abrir la casa |
  | `desplegar`, `arreglar_revision`, `encargar_proyecto`, `encargar_a_una_sesion`, `responder_a_la_sesion`, `encargar_al_pc` | lanzan código o tocan producción |
  | `mcp_conectar`, y `mcp_usar` cuando escribe (`_mcp_pide_confirmar`) | servicios de fuera |

  Pasaron a directas ese día: `crear_evento`, `crear_tarea`, `reservar_bloques`, editar o
  borrar lo que es solo suyo, `pelis_pedir`, `jellyfin_reproducir`, `ordenar_calendario`
  (también moviendo), `proponer_regla` y `mcp_desconectar`. Siguen en `PREGUNTAS_ACCIONES`
  porque los avisos las guardan con su botón («Moverla» de «vas tarde») y porque un botón
  que ya estaba en el móvil al desplegar tiene que seguir sirviendo; por eso
  `/jarvis/ejecutar` las admite. Lo que no se relaja: **tras leer texto ajeno, lo directo no
  sale solo** (`_ajeno_bloquea`); las que se volvieron directas tienen su patrón en
  `_AJENO_SI_LO_PIDES` («apúntame la cita», «pídeme esa peli»), y si no lo pidió él en su
  mensaje se le pregunta y vale su siguiente mensaje. Cada patrón es **verbo y cosa**, no
  el verbo suelto: «quita el volumen» no pide borrar un evento, ni «pon la alarma» una
  película (#339, 2026-12-10). Por teléfono, el aviso de
  `linea_para_la_llamada` solo va en las que aún pueden quedarse propuestas.

  **Lo que deja trabajo para el PC despierta al agente, y siempre DESPUÉS del job**
  (`_despertar_agente()`: WOL + relanzado, por `caja` o por los flags de HA). Lo usan
  `lanzar_streaming`, `encargar_al_pc` y `reintentar_job`. Hasta septiembre de 2026 las
  dos primeras solo creaban el job: el agente es efímero, así que con el PC encendido nadie
  lo recogía hasta el siguiente arranque — y Jarvis contestaba que el streaming estaba en
  marcha. El orden importa desde que manda `caja`, que actúa en el acto: un agente que
  arranca antes de que exista el job mira la cola vacía y se cierra. Es lo mismo que hace
  el botón del dashboard (`abrirStreaming`).
  **Dos modelos, y la diferencia entre ellos es la que separa hablar de actuar.** El
  pequeño (`JARVIS_MODEL`) acierta bien decidiendo SI hace falta una herramienta y falla
  eligiendo CUÁL en cuanto hay muchas parecidas — está medido contra el MCP de GitHub:
  pidiéndole leer issues escogía `add_issue_comment`, y ese fallo crece con el catálogo,
  que aquí no para de crecer. Así que la primera vuelta la tira el pequeño y, **en cuanto
  pide una herramienta, esa misma vuelta se relanza con `JARVIS_MODEL_ACCION`** (lo que
  pidiera el pequeño se descarta sin ejecutarse) y el resto del bucle va con el grande. El
  cierre vuelve al pequeño: para redactar con los datos delante, sobra. Una conversación
  que no toca nada no le paga al grande ni una llamada.
  **Y se relanza también cuando el pequeño se NIEGA** (`_suena_a_negativa`), que es el
  agujero que tenía el reparto: al decidir que no hacía falta ninguna herramienta cerraba
  el turno y el grande no llegaba a entrar nunca. *Negarse es la única respuesta que no
  puede darse sin haberla comprobado*, así que la revisa el grande. La detección es por
  frase hecha y se peca de generosa a propósito: un falso positivo cuesta una llamada, un
  falso negativo devuelve el bug. Igualar las dos variables desactiva
  el reparto sin tocar código — es lo que hace `conftest.py`, porque si no cada vuelta con
  herramienta consumiría dos respuestas del guion del modelo simulado.
  **Por voz cambia el prompt, no el cerebro** (`voz: true` en el cuerpo): frases cortas,
  sin listas ni markdown ni URLs, y `JARVIS_MAX_TOKENS_VOZ` en vez del techo normal. Lo
  que se escucha no se puede ojear ni saltar, y un párrafo que se lee en dos segundos
  tarda medio minuto en sonar.
  **Un turno NUNCA sale vacío, y el techo de tokens no es el mismo número para todos.**
  Los dos son la misma historia: `JARVIS_MAX_TOKENS` acota la respuesta, pero un modelo de
  razonamiento cobra su techo contra lo que piensa MÁS lo que dice, así que con el techo a
  secas se lo gastaba pensando y devolvía `content=""` — y las peticiones grandes, que son
  las que más piensa, eran justo las que se quedaban en blanco. De ahí
  `JARVIS_RESERVA_RAZONAMIENTO` (sitio para pensar por encima del techo de la respuesta;
  un tope solo se paga si se usa) y, por si acaso, la garantía en el punto único de salida
  (`_texto_garantizado`): un vacío se **registra** —es una avería, y sale en `app_logs` y
  en el `diagnostico`—, se reintenta el cierre con el pequeño y sitio de sobra, y si aun
  así no hay nada se contesta con lo que el backend sabe: lo que alguna herramienta pidió
  decir LITERALMENTE (`dile_al_usuario_literalmente`, el error que trae su arreglo dentro)
  o, en su defecto, qué se llegó a consultar. *Una respuesta pobre pero cierta vale más que
  un hueco en blanco*, y el cliente pintando «(sin respuesta)» dejaba al usuario sin saber
  ni si la herramienta había funcionado. Por lo mismo, **agotar `JARVIS_MAX_VUELTAS` no es
  silencioso**: se registra y se le dice al modelo antes del cierre, porque si no redactaba
  la respuesta como si hubiera terminado la tarea.
  **El modelo se elige por env, así que el código no puede dar por hecha su familia.**
  Los de razonamiento (`gpt-5*`, `o3`, `o4`…) rechazan con un 400 los dos parámetros que
  usa el resto: `temperature` (solo admiten el valor por defecto) y `max_tokens` (para
  ellos es `max_completion_tokens`). `_parametros_modelo()` los separa; sin eso, cambiar
  a la familia barata de hoy tumbaba Jarvis con un error de parámetro, y solo al
  hablarle, no al desplegar. Va con `reasoning_effort: minimal` a propósito: aquí el
  trabajo lo hacen las herramientas, y los tokens de razonamiento se pagan a precio de
  salida y se notan en el modo llamada.
  **Lo que cambia a cada minuto va al FINAL** (`_jarvis_ahora`, un mensaje aparte tras el
  historial). El caché de la API se calcula sobre el PREFIJO del prompt, así que la hora
  metida en el system invalidaba en cada minuto los ~4.800 tokens estables —reglas más el
  esquema de las 41 herramientas— que viajan en TODAS las llamadas. Si añades algo que
  cambie a menudo, no lo pongas delante.
  El coste es la otra restricción de diseño, y conviene medirlo en vez de estimarlo.
  **Medido contra la API con las 41 herramientas: 3.667 tokens de entrada por llamada, de
  los que se cachean 3.456 (el 94%)** — el esquema entra en el prefijo cacheable, así que
  se paga a una décima parte. Por eso recortar el esquema NO es una palanca de coste
  (ahorrarlo entero son céntimos al año); si algún día hay que adelgazarlo será por
  PRECISIÓN, que es el problema real de tener muchas opciones parecidas juntas. Lo que sí
  cuesta es la salida y el caché frío: OpenAI lo mantiene unos minutos, así que el primer
  turno del día se paga entero. `JARVIS_MAX_VUELTAS` es un
  cortacircuitos de gasto (un modelo atascado pediría la misma herramienta sin avanzar) y
  `JARVIS_MAX_HISTORIAL` es lo único que hace crecer el coste conforme avanza la
  conversación — **si lo cambias, cambia también el de `helpers.js`**, o el cliente mandará
  más de lo que acepta el backend y recibirá un 422 a media conversación.
  El backend **no guarda conversaciones**: el historial viaja en cada petición y vive en
  `localStorage`. Menos estado que mantener y nada que purgar, el mismo criterio que con
  el histórico de presencia.

- **Jarvis en la muñeca** (`POST /jarvis/atajo`): la segunda boca del mismo cerebro. Un
  Atajo de iOS —«Oye Siri, dile a Jarvis…»— dicta, llama a este endpoint y lee la
  respuesta en alto; desde el reloj, sin desbloquear el móvil ni esperar a que cargue el
  dashboard. Es lo que hace que la decisión de diseño de siempre (la elección de
  herramienta vive ENTERA en el backend) por fin cobre: hasta aquí había un solo cliente.
  - **Auth con `JARVIS_TOKEN`, token de servicio, nunca un JWT** (`verify_jarvis`). Un
    Atajo se dispara solo y no sabe volver a hacer login: con un JWT de 30 días se
    quedaría mudo el día que caducara, sin avisar a nadie. Es exactamente como se rompió
    el agente PC, y por eso esta regla ya está en `CLAUDE.md`. Se lee **solo de
    cabeceras** (`X-Auth-Token`): aquí no hay integración desplegada que migrar, así que
    no se hereda la excepción de la query que arrastran HA y el Atajo de salud.
  - **Sin historial.** El historial vive en `localStorage` del navegador y un Atajo no
    tiene dónde guardarlo: cada petición es una conversación entera. La alternativa
    —inventarse una sesión en el servidor— rompería que el backend no guarda
    conversaciones, y sería el primer sitio donde habría que purgarlas.
  - **`voz: true` siempre**, con el mismo prompt que el modo llamada: frases cortas, sin
    listas, sin markdown y sin URLs.
  - **Lo pendiente se DICE.** La frontera de confirmación no se relaja —lo marcado
    `confirmar: True` sigue devolviendo `pendiente` sin ejecutarse—, pero por aquí no hay
    botón que pulsar. Callarlo dejaría al usuario creyendo que su cita está creada, así
    que la respuesta añade que hace falta confirmarlo en el dashboard.
  - **El Atajo, paso a paso** (app Atajos de iOS; se sincroniza al Apple Watch solo).
    Antes de nada, lo que NO funciona como uno espera: **Siri no aprende frases nuevas y
    no sabe pasarle a un atajo el texto que va detrás del nombre**. No hay «Oye Siri, dile
    a Jarvis que mire mi agenda». Lo que hay es que **el nombre del atajo ES la frase que
    lo lanza**, y el texto se dicta después, ya dentro del atajo. Así que se llama
    `Jarvis`, se dice «Oye Siri, Jarvis», suena el tono y entonces hablas.
    1. *Dictar texto* — idioma español, detener «tras una pausa».
    2. *Obtener contenido de URL*: `https://<tu-backend>/jarvis/atajo`, método `POST`,
       cabeceras `X-Auth-Token: <JARVIS_TOKEN>` y `Content-Type: application/json`,
       cuerpo JSON `{"mensaje": <Texto dictado>}`.
    3. *Obtener valor del diccionario* → clave `texto`.
    4. *Hablar texto*.
    El campo `mensaje` del cuerpo JSON tiene que ser de tipo **Text**; con cualquier otro,
    el backend responde 422.
    Nombre corto y pronunciable, que es lo que habrá que decirle a Siri cada vez. En el
    reloj aparece en la app Atajos y puede ponerse como complicación de la esfera.
    Y una cosa que NO hay que buscar: *Obtener contenido de URL* **no tiene ajuste de
    tiempo de espera**. No hace falta — su límite propio ronda el minuto y el arranque en
    frío de Fly son 10–15 s la primera vez del día. Si el atajo falla, no es por ahí.

- **Jarvis por Telegram** (`POST /telegram/webhook`, desde el 2026-10-24): la tercera boca
  escrita, con texto y notas de voz. Mismo cerebro (`_jarvis_chat`), boca `telegram` en
  `jarvis_gasto`, y lo `confirmar: True` llega con dos botones (✅ Sí / ❌ No) que ejecutan
  por el mismo camino que `/jarvis/ejecutar` (`_jarvis_ejecutar_confirmado`). Lo que tiene
  de distinto —la ventana corta de conversación EN MEMORIA, la excepción meditada a «el
  backend no guarda conversaciones»— está en `docs/TELEGRAM.md`.

- **Jarvis en un Echo** (`POST /alexa`, escrito el 2026-12-24 y sin encender): «Alexa, abre
  Jarvis» con un skill sin publicar. Boca `alexa` en `jarvis_gasto`, el turno de
  `/jarvis/voz` y la ventana en memoria como la de Telegram. Ver `docs/ALEXA.md`.

- **La farmacia de guardia** (`backend/farmacias.py`, 2027-01-01). Mikel la preguntó por
  teléfono y Jarvis le dio una a la que le tocaba dos días después: la web del Colegio no
  contestaba (15 s de silencio) y el buscador dio un extracto de ella de otro día, sin fecha.
  Ahora, si se pregunta por una de la comarca, sale de la lista semanal de un periódico de allí
  (`FARMACIAS_PORTADA` y `FARMACIAS_PUEBLOS`; sin ellas, apagado), que lleva el
  día de la semana y el número: si no cuadran con una fecha de ahora, no hay respuesta y se busca
  como siempre. Va dentro de `buscar_en_internet` y de `_lectura_internet`, sin herramienta
  nueva. Y para todo lo demás que cambia a diario, el modelo del teléfono tiene dicho que un
  extracto sin fecha no vale como lo de hoy, y cada página tiene 5 s (`INTERNET_SEG_PAGINA`).

- **Jarvis en internet** (`buscar_en_internet`, `leer_pagina`): dos invariantes, y las dos
  son de seguridad, no de comodidad. **Por teléfono no están**: allí Claude tiene shell, así
  que busca `_lectura_internet`, un modelo con estas dos como únicas herramientas y sin otro
  dato que la pregunta, y su respuesta va al altavoz sin pasar por Claude (parche 37).
  - **SSRF.** `leer_pagina` recibe una URL que en el mejor caso sale de un buscador y en
    el peor la ha redactado un modelo leyendo una web. El backend vive donde
    `169.254.169.254` son las credenciales de la instancia y `127.0.0.1` es él mismo, así
    que `url_web_permitida()` resuelve el host y exige que **todas** sus IPs sean públicas.
    Se revalida **en cada salto de redirección** (`_descargar` las sigue a mano con
    `allow_redirects=False`): sin eso, un 302 a loopback se salta la comprobación entera.
    Y el error **no dice por qué** se rechazó — distinguir "host inexistente" de "host
    interno" convierte la herramienta en un escáner de la red. Hay tests de los dos.
  - **Inyección de prompt.** Lo que vuelve de la web lo ha escrito un desconocido, y este
    modelo tiene herramientas que encienden el PC. Va envuelto en `_AVISO_WEB` y
    etiquetado como DATO NO FIABLE, igual que el enunciado de Alud en
    `build_cowork_instruction()`. No es una garantía —contra la inyección no hay ninguna—
    pero es la diferencia entre ponérselo difícil y servírselo en bandeja. Si añades una
    herramienta que traiga contenido de fuera, envuélvela igual.

  El buscador es enchufable (Brave → Tavily → DuckDuckGo, por clave configurada). **La
  búsqueda gratuita no funciona en la práctica**: a agosto de 2026 DDG devuelve captcha a
  las peticiones automatizadas, y los SearXNG públicos que se probaron dan 403/429. Por eso
  existe `BuscadorBloqueado`, que separa "no hay resultados" de "no he podido buscar" y
  devuelve un error **con el arreglo dentro** (configurar `TAVILY_API_KEY`) para que el
  modelo se lo diga al usuario en vez de insistir gastando vueltas. Es la misma moraleja
  del agente PC: *"no pude preguntar" no es "no hay nada que hacer"*.

- **Jarvis: memoria persistente** (`recordar`, `olvidar`, tabla `jarvis_memoria`): los
  HECHOS destilados de las conversaciones (preferencias, objetivos, nombres, decisiones)
  se guardan con clave y se inyectan en el prompt de cada turno; el HISTORIAL sigue
  viviendo en el cliente y el backend sigue sin guardar conversaciones — son datos
  distintos con reglas distintas. El modelo guarda por iniciativa propia (se le pide en
  el prompt de sistema), y por eso la clave se **normaliza a slug** en `_clave_recuerdo()`
  antes de interpolarse en la URL de Supabase (invariante 6 de `CLAUDE.md`): el modelo la redacta con
  espacios y acentos, y rebotarle el formato le gastaría una vuelta. El upsert lleva
  `on_conflict=clave` explícito (la lección del 409) y un fallo leyendo la memoria **no
  tumba el turno**: se sigue sin recuerdos, con `warning` en el registro. Los topes
  (`JARVIS_MAX_RECUERDOS`, `JARVIS_RECUERDO_MAX`) existen porque los recuerdos viajan
  dentro del prompt y se pagan por token en cada turno.
- **Jarvis: cliente MCP** (`mcp_servidores`, `mcp_herramientas`, `mcp_usar`): conexión a
  cualquier servidor MCP por Streamable HTTP (JSON-RPC sobre POST, sin dependencias
  nuevas), con la sesión negociada en memoria (`_mcp_sesiones`, mismo criterio que
  `_token_cache`). Tres invariantes de seguridad:
  - **La lista blanca es del usuario** (`JARVIS_MCP_SERVERS`, env). El modelo elige
    ENTRE los servidores aprobados, nunca añade uno: un modelo que decide sus propios
    endpoints es un canal de exfiltración con tus datos como argumentos. Jarvis puede
    proponer añadir un servidor; conectarlo es editar la variable.
  - **La frontera de confirmación se decide por llamada** (`_mcp_pide_confirmar()`), en
    tres niveles: `confiar` → nada pregunta; por defecto (`lectura_directa`) → se
    ejecutan solas las herramientas que el servidor declara de solo lectura
    (`annotations.readOnlyHint`, del protocolo) y lo que escribe se propone; y
    `lectura_directa: false` → todo se propone. Ante la duda (servidor que no anota, o
    que no se pudo listar) **se pide confirmación**: falla hacia el lado seguro. La
    anotación la da el propio servidor —contenido externo— y se acepta porque la
    frontera de confianza real es la lista blanca que el usuario aprobó a mano, con un
    token que él emitió.
    **Que las consultas se ejecuten dentro del bucle no es comodidad, es lo que hace que
    funcione**: al quedar pendiente, la llamada corta el bucle, así que el modelo nunca
    veía que se había equivocado de herramienta y no podía corregirse. Contra el
    servidor real de GitHub (47 herramientas) esa era la diferencia entre acertar a la
    quinta y no acertar nunca.
    Para todo esto `confirmar` en el registro puede ser una **función de los argumentos**
    (`_jarvis_confirma()`), y la puerta de `/jarvis/ejecutar` admite lo confirmable fijo
    o dinámico. El botón del dashboard enseña servidor, herramienta y argumentos REALES
    (`jarvisEtiquetaAccion`), no lo que el modelo haya redactado.
  - **`mcp_herramientas` se filtra con `buscar`**: volcar el catálogo entero cuesta
    tokens en cada turno y, sobre todo, un modelo pequeño elige peor cuantas más
    opciones parecidas ve juntas (probado: pidiéndole LEER issues escogía
    `add_issue_comment`). Un filtro sin coincidencias devuelve los NOMBRES de todas, para
    que pueda reintentar con otra palabra en vez de quedarse sin nada que mirar.
  - **Lo que devuelve un servidor es contenido externo**: resultados y descripciones de
    herramientas van envueltos en `_AVISO_WEB`, como la web y el enunciado de Alud.
  Sin servidores configurados, las herramientas que **operan sobre uno** (`mcp_usar`,
  `mcp_herramientas`, `mcp_desconectar`) no se anuncian en el esquema — herramientas
  muertas se pagan por token en cada turno. Las que sirven para conectar el primero
  (`mcp_catalogo`, `mcp_conectar`) se anuncian siempre: son justo las que hacen falta
  entonces. La palanca es `requiere_mcp` en el registro, no el prefijo del nombre.
  Hay tests del flujo completo con sesión, del parseo SSE y de las dos fronteras.

- **Jarvis: conectar servidores MCP en caliente** (`mcp_conectar`, `mcp_desconectar`,
  `mcp_catalogo`, tabla `jarvis_mcp_servidores`): **la regla de fondo no cambia — un
  servidor entra en la lista blanca porque lo aprueba una PERSONA, nunca porque lo decida
  el modelo.** Lo que cambia es el trámite: antes era editar un secret de Fly y
  redesplegar, ahora es el mismo botón de confirmar que ya gobierna `crear_evento`, porque
  `mcp_conectar` está marcada `confirmar: True`. `_mcp_config()` es la unión del env y la
  tabla, y **el env manda** en caso de conflicto de nombre: lo que el usuario escribió a
  mano no lo puede pisar algo aprobado de pasada en una conversación (ni desconectar —
  `mcp_desconectar` se niega y dice dónde está). Tres cosas que lo sostienen:
  - **La URL pasa por `url_web_permitida()` y exige https.** "Conéctate a este MCP" con
    una URL sacada de una web es una forma muy educada de pedirle al backend que hable con
    `169.254.169.254`. Y el rechazo **no dice por qué**, como en `leer_pagina`.
  - **Se prueba la conexión antes de guardar** (`_mcp_probar`: initialize + tools/list). Un
    alta que no se comprueba repetiría el bug del agente PC: *lanzar algo no es comprobar
    que funciona*. De paso, el número de herramientas es la señal de que fue bien.
  - **El botón enseña nombre y URL reales, nunca el token** (`jarvisEtiquetaAccion`).
  La copia en memoria (`_mcp_guardados_cache`) existe porque `_mcp_config()` se consulta
  varias veces por turno; se tira al escribir con `_mcp_invalidar()`, que **también limpia
  sesiones y anotaciones** (podrían ser de una URL que ya no es esa). Resetéala en
  `conftest.py` como el resto de estado de módulo.

- **Jarvis: conciencia de sí mismo** (`mis_capacidades`): qué sabe hacer, qué tiene
  apagado **y por qué**, y cómo puede crecer. Se deriva de `_jarvis_esquema()`, no del
  registro entero, porque lo que importa es lo que puede usar EN ESTE TURNO. La mitad útil
  es la segunda lista: un asistente que no sabe de lo que es capaz falla de las dos
  maneras a la vez —dice que no puede lo que sí puede e inventa lo que no—, y un "no
  puedo" sin el motivo detrás no se puede accionar. El prompt le manda mirarla antes de
  negarse, y le da dos vías para crecer: conectar un servidor MCP (al momento) o, si eso
  no lo arregla, **proponer la mejora como issue en su propio repositorio** (`JARVIS_REPO`
  + un MCP de GitHub conectado), que es crecer por el camino revisable.

- **La casa** (`casa_dispositivos`, `casa_ordenar`, `GET /ha/ordenes-pending`,
  `POST /ha/entidades`): mientras vivió en Fly, el backend no podía llamar a HA, así que se
  usan los dos patrones que ya existen, cada uno para lo que sirve (hoy, además, el directo
  de más abajo). Las **órdenes** van en una cola en
  memoria que HA recoge al sondear (son ÓRDENES, como el WOL: perderlas en un cold start
  solo cuesta volver a pedirlas) y el **catálogo de dispositivos** lo empuja HA a Supabase
  (es ESTADO, como la presencia: el que lo sabe es HA). Tres reglas:
  - **Lista blanca de dominios** (`_CASA_DOMINIOS`): la orden acaba en un `service call`
    de HA, donde `hassio.*` o `shell_command.*` son bastante más que una luz.
  - **La frontera de confirmación es por dominio** (`_casa_pide_confirmar`): una luz o un
    enchufe equivalen a pulsar el interruptor y se ejecutan solos; cerraduras, persianas y
    alarmas las aprueba el usuario. Un dominio desconocido se confirma: se falla al lado
    seguro.
  - **Una orden vieja no se ejecuta** (`CASA_ORDEN_TTL`). Si HA estuvo caído dos horas, al
    volver no puede ponerse a encender lo que pediste al mediodía — la misma regla que hace
    caducar la presencia.
  Con catálogo cargado, una entidad que no está en él se rechaza: es una invención del
  modelo. Y el servicio tiene que ser del dominio de la entidad (o el genérico
  `homeassistant.*`): `light.turn_on` sobre un `switch` no enciende nada y descuadra la
  frontera de confirmación, que razona con los dos dominios. El YAML de HA está en
  `docs/HOME_ASSISTANT_JARVIS.md`.
  **En directo, desde que el backend vive en `caja`**: con `HA_URL` y `HA_TOKEN`,
  `_j_casa_ordenar` —después de todas esas validaciones, y la confirmación ya dada— le manda
  la orden a HA por su API (`_ha_llamar_servicio`). La respuesta lleva `estado` con lo que
  pasó: `hecha` (con `estado_entidad` si HA dice al contestar cómo quedó, que es lo que
  Jarvis puede contar —«ya está encendido»—; si no, `null` y no un «apagado» leído
  demasiado pronto), `rechazada` (`ok: false`: HA dijo que no, ni se hizo ni se encoló) o
  `sin_confirmar` (HA la recibió y no contestó: puede haberse hecho, y la nota y la
  descripción de la herramienta le dicen al modelo que **no la repita** sin mirar antes).
  Solo si HA no aceptó ni la conexión va a la cola, sin `estado`, como siempre. Lo que HA
  recibió no se encola nunca: el Green lo repetiría, o lo ejecutaría con sus privilegios
  después de que HA lo rechazara. De `homeassistant.*` solo pasan `turn_on`, `turn_off` y
  `toggle`. La tabla completa, en `docs/HOME_ASSISTANT_FLUJOS.md`. `casa_dispositivos` lee los
  estados de HA en el acto (`_casa_entidades_al_dia`) y dice de dónde salen (`estados`), para
  que el modelo no dé por seguro un «encendido» del catálogo de hace una hora. Todo lo que
  ordena a la casa (alarmas, el «Apagar» del aviso de salir) pasa por la misma puerta y gana
  lo mismo sin tocarlo. El detalle, en `docs/HOME_ASSISTANT_FLUJOS.md`.
  **El dashboard encola por la MISMA puerta.** El widget «Casa» (`POST /casa/orden`) no
  tiene cola propia: llama a `_j_casa_ordenar` con `_boca_actual` a `dashboard`, que es el
  origen que queda apuntado en `casa_acciones`. Lo único que cambia es la entrada: el
  widget manda una acción de una lista cerrada y el servicio lo fija el backend
  (`_CASA_ACCIONES_WIDGET`), así que un toque no puede pedir nada que no sea encender,
  apagar, abrir, bloquear o activar. Cada orden, venga de quien venga, lleva un `id` y deja
  su acuse en `_ha_ordenes_hist`: por eso el widget también enseña «HA la recogió» en una
  luz que encendió Jarvis.

- **Recordatorios** (`recordarme`, `mis_recordatorios`, `cancelar_recordatorio`, tabla
  `jarvis_recordatorios`): lo único que hace que Jarvis hable sin que le hablen. Las tres
  decisiones son las que ya tomó el resumen diario, por lo mismo: viven en Supabase (Fly
  escala a cero), **el reloj es el tick de HA** (`/ha/brief-tick`, que por eso ya no es
  gratis antes de la hora tope: ~300 SELECT al día contra un índice; lo que pides con
  `recordarme` sale además por el tick de alarmas, al minuto, ver «Sale al minuto» en
  `docs/LLAMADAS.md`) y **la reserva es un
  PATCH condicional, no un GET previo** — es lo que hace la pregunta atómica, y con un GET
  dos ticks solapados mandan el mismo aviso dos veces. Si el correo falla **se libera la
  reserva**, o un error transitorio de SMTP se come el recordatorio. Un fallo despachando
  **nunca** tumba el resumen diario: va aparte y se registra.

- **Avisos al móvil** (`_notificar`, `GET /ha/avisos-pending`): todo lo que Jarvis dice sin
  que le hablen salía por correo, que es el único canal que llega con la web cerrada — y
  se lee al abrir el buzón, así que un "ponte el reloj" de las 21:30 leído al día
  siguiente no es un aviso. El canal nuevo es la app companion de HA, por el patrón de
  siempre: **cola en memoria que HA sondea** (son ÓRDENES, como el WOL). El backend **no
  sabe a qué móvil** se manda, eso lo decide el `notify.mobile_app_*` del YAML de HA: un
  nombre de dispositivo personal no entra en un repo público. Tres reglas:
  - **`_notificar()` es la única puerta**, y elige canal por sí sola. Nada manda un aviso
    llamando a `enviar_correo` directamente; si mañana hay un canal más, se añade aquí y
    lo heredan todos.
  - **El canal se enciende solo: la señal es el propio sondeo.** Mientras nadie recoja la
    cola, todo sale por correo exactamente como antes (así es el despliegue: el YAML se
    instala cuando se instale, y hasta entonces no se pierde nada), y si HA deja de
    sondear más de `AVISO_MOVIL_VIVO`, se vuelve al correo solo. No hay que configurar
    nada en el backend, ni queda un interruptor que se olvide encendido apuntando a un HA
    muerto.
  - **Cambiar de canal no puede perder avisos** (`_rescatar_avisos`, en el mismo tick): un
    aviso encolado que nadie recoge en `AVISO_MOVIL_RESCATE` se manda por correo. Cubre el
    fallo realista —el YAML a medias: HA sigue con su tick y nadie lee la cola—, que sin
    esto dejaría de entregar avisos que antes llegaban y **en silencio**. Si el rescate
    falla, el aviso se queda en la cola para el siguiente tick; tirarlo ahí sería justo lo
    que el rescate viene a evitar. Por lo mismo la cola **no caduca** como la de la casa:
    encender una luz media hora tarde es peor que no encenderla, pero un aviso tarde sigue
    valiendo.
  El panel ⚙ tiene una fila **Avisos** (por dónde salen y cuánto hace del último sondeo) y
  un botón «Probar aviso»: instalar el YAML y esperar a que toque un aviso de verdad para
  saber si funciona es la forma más rápida de darlo por puesto sin estarlo. Lo que ese
  botón **no** puede decir es que el aviso llegara al bolsillo — desde aquí solo se ve que
  HA vino a recogerlo, y si su automatización falla el aviso muere allí (ya pasó, ver
  "Bugs históricos"). Por eso dice "encolado" y nombra a los sospechosos, en vez de
  "enviado".

- **Aviso de "ponte el reloj"** (`_avisar_reloj_si_toca()`, mismo tick de HA): si hoy no
  hay ni un dato del reloj —o si se acumulan `RELOJ_AVISO_NOCHES` noches sin medir—, deja
  un recordatorio a partir de `RELOJ_AVISO_HORA` (21:30). Sale **antes de dormir o no
  sale**: el dato de una noche sin medir no se recupera al día siguiente, así que un aviso
  por la mañana solo sirve para dar la mala noticia. Cuatro cosas:
  - **No hay camino de correo nuevo**: se apunta como recordatorio normal y lo manda el
    despachador que ya existe, con su liberación de reserva si el SMTP falla.
  - **La idempotencia es un INSERT con id determinista** (`uuid5` de la fecha) contra la
    clave primaria de `jarvis_recordatorios`: el 409 es la pregunta atómica, igual que
    `brief_envios`. `_reloj_avisado_dia` es solo una caché para no repetir la CONSULTA en
    cada tick (el tick pasa cada 5 min); quien impide el duplicado es el INSERT.
  - **Un día "sin_datos" no dispara nada.** Si no llegó nada, no se sabe si el reloj
    estaba en un cajón o falló la sincronización, y un aviso que regaña por algo que no ha
    pasado deja de leerse a la tercera.
  - Antes de la hora no consulta nada: el tick tiene que seguir siendo barato.

- **Vigilante de la ingesta** (`_vigilar_ingesta()`, mismo tick de HA): si no entra ni un
  dato de salud en `INGESTA_AVISO_HORAS` (24), un `logger.error`; pasadas
  `INGESTA_CORREO_HORAS` (48), además un recordatorio. Es el complemento del aviso del
  reloj, no un duplicado: aquel salta cuando llegan datos del móvil y ninguno del Watch, y
  **se calla a propósito cuando no llega NADA** porque entonces no se sabe qué falló. Este
  cubre exactamente ese hueco, que es donde vivieron las tres averías grandes del proyecto
  (el 409 del upsert, el 400 del envoltorio, el JWT caducado del agente): las tres son la
  misma historia —los datos dejaron de llegar y el sistema siguió diciendo que todo iba
  bien—, y **nadie vigila una ausencia salvo que se le pida**. Cuatro cosas:
  - **Va por `logger.error`, no por un camino nuevo**: así sale en `app_logs`, en el panel
    de ajustes y en el `diagnostico` de Jarvis sin tocar nada más.
  - **Si no se puede preguntar, se calla** (`logger.warning` y fuera). Avisar ahí
    convertiría un Supabase lento en "el Watch no sincroniza", que es mentira — la regla
    de siempre, esta vez por el lado contrario.
  - **El correo es un recordatorio normal**, con la misma idempotencia (`uuid5` del día
    contra la clave primaria) para no mandar uno por hora.
  - **Una consulta por hora como mucho** (`INGESTA_VIGILA_CADA_MIN`): el tick pasa cada 5
    minutos. En memoria a propósito — perderlo en un cold start cuesta una consulta.

- **Reglas proactivas** (`_REGLAS`, `_correr_reglas()`, en el tick de HA): lo que Jarvis
  dice sin que le hablen, aparte del aviso agrupado de `_motivos_proactivos`. Todas dejan
  su aviso por `_apuntar_aviso`, así que heredan el presupuesto, el silenciado y la
  memoria **sin poder olvidarse de mirarlos**; añadir una regla es escribir la función y
  meterla en `_REGLAS`. Ninguna puede llevarse por delante a las demás ni al tick.
  - **«Sal ya»** (`_regla_sal_ya`): el aviso se **PROGRAMA, no se manda** — la salida se
    calcula UNA vez, cuando el evento entra en la ventana, y se apunta con `cuando` a su
    hora. Calcularla en cada tick serían decenas de llamadas de pago a Maps por evento, y
    por eso la huella se comprueba **antes** de llamar a Maps. Con `voz` si estás en casa:
    el móvil puede estar en otra habitación y este es justo el aviso que no vale leído
    diez minutos tarde. Si la hora de salir ya pasó **no se apunta**.
    **La huella es por cita y por hora** (`_huella_salir`: `salir:<hash del id>:<inicio>`).
    Antes era el id de Graph recortado a 60 caracteres, y los ids de Graph comparten unos
    90 de prefijo (buzón y carpeta): todas las citas tenían la misma huella y el «Sal ya»
    de la segunda se callaba cinco días. La hora va dentro para que una cita movida vuelva
    a tener aviso, y para poder comprobar al soltarlo que sigue en pie (ver **Vigencia**
    en el gobierno de los avisos).
  - **«No llegas»** (`_regla_no_llegas`): dos citas que no se solapan —así que Outlook las
    da por buenas— pero entre las que no da tiempo a moverse. Se avisa **la noche antes**,
    que es cuando todavía se puede mover algo.
  - **«Mañana empiezas pronto»** (`_regla_madrugon`): cruza el primer evento de mañana con
    tu hora habitual de dormirte (`_hora_habitual_dormir`, **mediana** de `sleep_start` —
    una noche en vela desplaza la media y no dice nada del hábito; y una hora de madrugada
    cuenta como "más tarde", no como dieciocho horas antes). Sin base, no habla. La hora
    habitual se ancla a la **noche anterior al evento**, no al día de la hora recomendada:
    con un evento a las 08:30 la recomendada es las 00:00, y anclar ahí un hábito de las
    23:00 lo ponía casi 24 h tarde y avisaba a quien ya se duerme antes de tiempo.
  - **«La alarma de mañana llega tarde»** (`_regla_alarma_tarde`, 2026-11-08): a la hora de
    las reglas de la noche, si la primera alarma de respaldo armada de mañana suena después
    de «lo primero del día menos `PREP_MANANA_MIN`», lo dice y **propone otra con botón**
    (`poner_alarma` entró en `PREGUNTAS_ACCIONES`, así que también vale el «sí» hablado). La
    que llega tarde no se toca. **Solo el choque**: que falte alarma no se avisa, porque
    muchas mañanas no la hay a propósito y eso cada noche sería ruido. Las saltadas y lo de
    todo el día no cuentan.
  - **Firma de malestar** (`_regla_malestar`): las tres señales a la vez. Es el espejo en
    Python de `_firmaMalestar` de `helpers.js` — se acepta la duplicación a propósito
    porque las conclusiones no se portan al backend, y allí solo se ve abriendo el
    dashboard, que es justo lo que no vas a hacer el día que tu cuerpo dice que no.
  - **Hueco para entrenar** (`_regla_hueco_entreno`): la hora concreta libre de mañana.
    Sin histórico de entrenos no se regaña, la regla de siempre. **Caduca a la medianoche
    que abre ese día**, como «No llegas»: si el presupuesto lo pospone a las 08:30, diría
    «Mañana tienes libre…» cuando ese mañana ya es hoy.
    **Y solo con los entrenos al día** (`_entrenos_al_dia`, también en el aviso diario):
    si Health Auto Export no ha mandado nada en `ENTRENOS_FRESCOS_HORAS` (3), se calla.
    Los entrenos solo llegan por ahí y el móvil los manda cuando le da: el 2026-10-12
    entrenaste por la tarde, el envío llegó a las 00:42, y a las 19:00 y a las 21:30 te
    dijo que llevabas cuatro días sin entrenar. El momento del envío vive en memoria; tras
    un reinicio no se sabe, y no saberlo es no regañar hasta el siguiente.
  - **«Vas tarde»** (`_regla_vas_tarde`): pasada la hora de salir en más de
    `VAS_TARDE_MIN` (10) y sigues en casa, te ofrece mover la cita lo que vas tarde (en
    tramos de 15 min) con un botón «Moverla». La salida es la que ya calculó «Sal ya»
    (`_salida_apuntada`, del `cuando` de su aviso): no vuelve a pagar Maps, y sin ese
    aviso se calla. **Solo citas tuyas y sin invitados** (`organizo`, `invitados`, que
    `get_events` trae desde entonces): la de otro no se puede mover, y mover una con gente
    les manda la actualización a todos por un toque. «No, llego» es `LA_UTIL_`, no un voto
    en contra. Cómo el botón sabe qué mover: «Lo que se confirma en el móvil», abajo.
  - **Al salir de casa** (`_regla_al_salir_de_casa`): se dispara en `POST /ha/presencia` al
    CAMBIAR a fuera, no en el tick — es el único momento en que sirve. **Por defecto no
    apaga nada por su cuenta** y pregunta con un botón. **Con `SALIR_CASA_APAGAR=1` apaga
    sin preguntar** (encendido en `caja` desde el 2026-09-28, pedido así: el aviso se leía,
    se pulsaba «Apagar» y ya) y solo avisa de lo que no pudo apagar, con el botón para
    reintentarlo. Nace apagado en el código porque la presencia es la de un móvil: a
    quien despliegue el kit le apagaría las luces a quien se quede en casa. El PC nunca
    entra en ese apagado (su aviso ofrece suspenderlo), y solo si `PC_ENTIDAD` está
    declarada: adivinar cuál es por el nombre acaba apagando otra cosa.
    **Qué cuenta como "encendido" lo decide `SALIR_CASA_ENTIDADES`**, una lista blanca de
    entity_ids. Antes miraba los dominios `light` y `switch` enteros, y ahí estaba el
    fallo: un catálogo real de una casa con Alexas trae 166 switches, y casi ninguno es un
    aparato — son AJUSTES ("No molestar", "Repetir", "Barajar", "Anuncios", "Auto-off
    enabled", "LED"), varios de ellos en `on` por definición. El aviso los listaba y ahí
    se perdía lo único que importaba. Es lista blanca y no lista negra de patrones porque
    lo enumerable es lo tuyo (cinco cosas), no lo que inventa cada integración nueva: con
    lista negra, la siguiente Alexa de la casa devolvería el ruido sola. Vacía, cae a
    `light` y `fan` — **nunca `switch`**, que es donde vive esa basura.
    Su notificación lleva un botón más, **«Apagar»** (`POST /avisos/{id}/apagar`), porque
    un aviso que te obliga a abrir la app para resolverlo no ha terminado el trabajo. Lo
    que hay que saber de ese botón, y del aviso que lo trae:
    - **Apaga lo que decía el aviso, no lo que hay ahora.** Los `entity_id` se guardan con
      el aviso (columna `entidades`, `20260830_avisos_entidades`) en el momento de
      apuntarlo. Releer el catálogo al pulsar apagaría cosas de las que el aviso no habló
      —llega con hasta una hora de retraso—, y un botón que apaga algo que no te dijo es
      peor que no tenerlo. La regla de "no apagar a ciegas" sigue intacta: ahora lo apagas
      tú.
    - **El PC se nombra pero no se apaga con él.** Cortarle la corriente a un `switch` no
      es apagar un PC, es tirar del cable; para eso está su propio aviso
      (`REGLA_PC_ENCENDIDO`, «Te has ido con el PC encendido. ¿Lo suspendo?»), que trae
      los botones **[Suspender, Útil, No]**. «Suspender» reutiliza a propósito el prefijo
      `LA_APAGAR_`, así que la automatización y el `rest_command` de HA que ya existían
      sirven sin tocar el YAML: es `POST /avisos/{id}/apagar` quien mira la regla del aviso
      y, en `pc_encendido`, encola la suspensión por el mismo camino que
      `POST /suspend-pc` (`_pedir_al_pc`: el pedido para `caja`, o de respaldo
      `_pc_power_action` → `/ha/pc-power-pending` → SSH desde HA).
      Cuenta como «útil», igual que apagar. Se excluye `PC_ENTIDAD` de la lista.
    - **Pulsarlo cuenta como «útil»**, y pasa por `_j_casa_ordenar` como cualquier otra
      orden de la casa: la lista viene de una fila de Supabase, que es escribible con la
      service key, así que tiene que pasar por la lista blanca de dominios y por el
      catálogo igual que si la hubiera pedido el modelo. Los dominios que acepta
      (`light`, `switch`, `fan`) tienen que ir **a la par de los que mira la regla**:
      cuando la regla cambió `switch` por `fan`, el botón se quedó atrás y ofrecía apagar
      un ventilador que luego se negaba a tocar.
    - **La huella lleva el día.** Cada salida es un suceso, no un estado que dura: con la
      huella hecha solo de nombres, dejarte la misma luz el lunes y el martes era «lo
      mismo» y `_ya_dicho` callaba el aviso cinco días.
  Las reglas que necesitan salud reciben la FUNCIÓN que la lee, no el dato: pasando el
  dato, el tick de cada 5 minutos traía 30 días de métricas aunque la regla fuera a
  salirse por su guarda de hora.

- **Reglas que Jarvis propone y tú apruebas** (`_PLANTILLAS_REGLA`, `proponer_regla`,
  tabla `reglas_usuario`): las de `_REGLAS` son condiciones escritas a mano y crecer así
  cuesta un despliegue por idea. Esto deja crecer hablando **sin mover el listón al
  criterio del modelo**, y lo que lo reconcilia es una sola decisión: **el modelo no
  escribe reglas, RELLENA plantillas**. Las condiciones siguen en Python, revisables en un
  diff; en la tabla solo se guarda cuál y con qué parámetros. Un modelo que pudiera
  definir la condición sería un modelo decidiendo cuándo interrumpirte, que es lo que el
  proyecto lleva evitando desde el principio. Tres cosas más:
  - **El alta es directa desde el 2026-11-08** (antes, con botón): una regla solo avisa y
    se quita con `quitar_regla`. Tras leer texto ajeno sigue sin poder darse de alta
    (`_AJENO_NI_CON_BOTON`).
  - **Los parámetros se filtran a los campos que declara la plantilla**: los redacta un
    modelo, y sin el filtro un nombre inventado quedaría guardado y evaluándose como si
    significara algo. Misma regla que el despachador de herramientas.
  - **Las plantillas que leen salud se evalúan una vez por hora**, no en cada tick: traen
    30 días de métricas. Y una plantilla que ya no exista en el código se ignora en vez de
    reventar.
  - **La huella es por día, salvo en `antes_de_evento`, que es por evento**: esa
    plantilla devuelve un par (texto, identidad) por cada evento en la ventana. Con la
    huella `clave:día` de las demás, la segunda clase del mismo día daba con la de la
    primera en `_ya_dicho` y se callaba.

- **La hora del aviso del reloj se aprende** (`_hora_aviso_reloj`): `RELOJ_AVISO_HORA` era
  una constante elegida a ojo, y este aviso tiene una condición dura —o llega antes de que
  te duermas o no sirve—. Sale de la mediana de tus `sleep_start`, una hora antes. Tres
  cosas: la barrera barata (la hora configurada) se comprueba ANTES, porque la aprendida
  nunca es anterior y así el tick de cada 5 min no paga una consulta; se cachea por día; y
  si la hora calculada **cruza la medianoche se acota a `RELOJ_AVISO_TOPE`** (23:30),
  porque 00:30 ya no es "antes de dormir" y además, en una comparación `(hora, minuto)`
  del mismo día, es MENOR que las 21:30 y el aviso saldría a media tarde.

- **Informe de utilidad** (`_informe_avisos`, sección `## AVISOS` del informe semanal):
  cuántos avisos mandó cada regla y cuántos sirvieron. Va en el semanal y no en el diario
  porque es una pregunta de tendencia: en un día no se ve si una regla ha dejado de valer.

- **Vigilar una página** (`vigilar_pagina`, `_revisar_vigilancias`, tabla `vigilancias`):
  la capacidad proactiva **genérica**. Las reglas de `_REGLAS` son condiciones escritas a
  mano; esto es una que las cubre todas para lo de fuera (un precio, una plaza, una nota
  publicada) y **se crea hablando**, sin tocar código. Cuatro cosas:
  - **Dos preguntas distintas, no una**: "¿ha cambiado?" (huella del contenido) y "¿ya
    aparece esto?" (`buscar`). Mezclarlas daría un aviso cada vez que cambia un banner.
  - **La huella se guarda al dar de alta**, bajando la página en ese momento: si no, la
    primera revisión avisaría de un cambio que no ha habido. De paso comprueba que la
    página se puede leer — *dar por buena un alta que no funciona* es el bug del agente PC.
  - **El aviso lleva la URL, no un trozo de la página.** El contenido lo controla un
    desconocido y no se le pasa a ningún modelo para redactar nada.
  - La URL pasa por `url_web_permitida()` (SSRF) y el rechazo **no dice por qué**, como en
    `leer_pagina`.

- **El correo entrante** (`_revisar_correo`, el Outlook del usuario por Microsoft Graph):
  saca del buzón lo **accionable con fecha** y lo deja como aviso. **No es resumir el
  correo** — eso ya lo hace la rutina del briefing y hacerlo dos veces sería peor que no
  hacerlo. Es la capacidad más delicada en privacidad del proyecto, así que las
  restricciones van por delante y no como añadido: **apagada** sin `CORREO_LEER=1`; **solo
  cabeceras** (asunto, remitente, fecha) — el cuerpo no se lee ni viaja a ningún modelo, y
  lo que no se lee no se puede filtrar; **no se marca nada como leído**, porque leer por
  Graph no toca `isRead` y aquí no hay ningún `PATCH` (un asistente que te descoloca el
  buzón deja de usarse en una semana); y **no se guarda nada** en Supabase. Va por Graph y
  no por IMAP porque el IMAP de Outlook anuncia `LOGINDISABLED`: la contraseña no vale
  desde que Microsoft retiró la autenticación básica (`docs/TURNO_NOCHE.md`).
  Lo extraído se **propone como aviso**, nunca se crea en el calendario: lo que sale de un
  asunto interpretado por un modelo no tiene la fiabilidad para tocar la agenda sola, misma
  frontera que `sugerencia_evento()`.
  **La huella es el correo, no la frase**: cada asunto va con un número `n` y el modelo
  dice de cuál sale cada acción, y la huella es un hash del `internetMessageId` (o del id
  de Graph) más la fecha. Un no leído vuelve a entrar en cada revisión durante
  `CORREO_HORAS`, y con la frase del modelo de huella bastaba que la redactara distinto
  para avisar dos veces de lo mismo. Si el modelo no dice el `n`, se vuelve a la frase.

- **Gobierno de los avisos** (`_apuntar_aviso`, el despacho de recordatorios, tabla
  `avisos_reglas` + columnas nuevas en `jarvis_recordatorios`): un asistente proactivo
  tiene **un solo modo de fallo, volverse ruido**, y no falla de golpe — falla porque cada
  regla parece razonable por separado hasta que un día se dejan de leer todos los avisos a
  la vez, buenos incluidos. Cuatro piezas, y las cuatro viven en la PUERTA (al apuntar o
  al despachar) y no en cada regla, para que una regla nueva las herede sin poder
  olvidarse (misma razón que el interruptor del resumen dentro de `enviar_brief_si_toca`):
  - **Presupuesto**: los avisos compiten en vez de sumarse. `AVISOS_MAX_DIA` al día, el
    despacho ordena **por prioridad y no por fecha** (con el orden por fecha, un "sal ya"
    se quedaba fuera por tres avisos de la noche anterior) y lo que no entra **se pospone**
    a `AVISOS_HORA_DIFERIDOS` en vez de perderse. Lo urgente (`PRIO_SIN_TOPE`) se salta el
    tope: si el presupuesto pudiera con lo que caduca en minutos, el aviso que más corre
    sería el primero en caerse. Un aviso con `caduca` vencida **no se manda**: llegar tarde
    no es llegar, es mentir, y enseña a no fiarse del canal.
  - **Utilidad** (`_valorar_regla`, `POST /avisos/{id}/util`): botones en la notificación
    de HA. Es lo ÚNICO que hace que el sistema mejore sin que nadie lo toque — sin esa
    señal, la única forma de que una regla mala desaparezca es dejar de mirar los avisos,
    que se lleva por delante a los buenos. El contador de "no útil" es **consecutivo** y un
    "útil" lo pone a cero (se busca una regla que dejó de valer, no una que tuvo un mal
    día), y **no contestar no vota**. Silenciar es **visible**: se avisa al hacerlo, con
    cómo revertirlo, y sale en `GET /avisos/estado`.
  - **Memoria** (`_ya_dicho`, columna `huella`): la idempotencia vieja era por DÍA, así que
    "llevas 3 días sin entrenar" salía el jueves, el viernes y el sábado y solo el primero
    informaba. La huella es la SITUACIÓN, no el texto: en el proactivo son los motivos en
    crudo, antes de que el modelo los redacte, porque dos redacciones del mismo hecho son
    el mismo aviso. **Un id opaco no se recorta para meterlo en una huella, se resume con
    un hash** (`_id_evento_corto`): ver «La huella de "Sal ya" recortaba el id de Graph»
    en `docs/BUGS_HISTORICOS.md`.
  - **Vigencia** (`_sigue_en_pie`, `_voz_al_despachar`, en el despacho): un aviso
    PROGRAMADO se comprueba contra la realidad justo antes de salir, no solo al apuntarlo.
    `caduca` resuelve el aviso que llega tarde; esto, el que llega a tiempo a algo que ya
    no es así. Hoy solo lo necesita el «Sal ya», que se programa hasta una hora antes: con
    su huella (`salir:<hash>:<inicio>`) el despachador busca la cita en el calendario y,
    si se ha movido o cancelado, **lo cierra sin mandarlo** (`enviado=True` y
    `enviado_at` vacío, como un caducado, para que no cuente como enviado; sin
    notificar, sin contar un envío de la regla y sin votar; la salida del tick dice
    `avisos_retirados`). Va antes del presupuesto, para que lo que ya no vale ni se
    posponga ni gaste hueco. Los eventos se leen **una vez por pasada**, y ninguna si no
    hay ningún «Sal ya» vencido. **Ante la duda se habla**: con Graph caído, con una
    huella antigua (sin la hora, de antes de esta pieza) o ante cualquier fallo, sale.
    Callar un «Sal ya» bueno cuesta la cita; repetir uno malo, un vistazo.
    La **voz** del «Sal ya» también se decide al soltarlo, con la presencia vigente: si
    entretanto has salido, Alexa no se lo dice a una casa vacía, y si has vuelto, sí te lo
    dice. Con la presencia caducada no se sabe dónde estás y se respeta lo que se decidió
    al apuntar. Estar fuera **quita la voz pero no retira el aviso**: puedes estar fuera y
    tener que ir igual.
    En el gimnasio lo que no corre prisa, y en clase todo lo que no pediste tú, **espera**
    a que salgas, y lo que ya no es verdad allí se retira: ver «Lugares: casa, gimnasio y
    uni», abajo.
    Y al **volver a casa** (`_retirar_avisos_de_salida`, desde `POST /ha/presencia` al
    pasar de fuera a en casa), las notificaciones de hoy de `al_salir` y `pc_encendido`
    que siguen sin valorar se **retiran del móvil** por su id (su `tag`), nunca por regla,
    y **sin votar**: no haber pulsado nada antes de volver no dice que el aviso no
    sirviera. Sin móvil vivo no se consulta nada, y un fallo ahí no toca la respuesta de
    la presencia.
  Y la frontera que no se relaja: **lo que pediste tú no se gobierna**. Un recordatorio sin
  `regla` (`recordarme`) no cuenta contra el tope ni se puede silenciar — la misma regla
  que hace que el interruptor del resumen no tape un envío pedido a mano.
  **Y "pediste tú" incluye tus propias reglas** (`tuya:*`, `_es_tuyo()`). Esto se escribió
  pensando solo en `recordarme`, y las reglas que TÚ apruebas llevan `regla` por sus
  estadísticas: caían dentro del presupuesto (que son **tres** avisos al día por defecto)
  y se posponían a `AVISOS_HORA_DIFERIDOS`, así que una regla tuya de las 20:30 llegaba
  a las 08:30 — **doce horas tarde y sin dejar rastro de por qué**. El presupuesto existe
  para que las reglas del SISTEMA compitan entre ellas, no para racionar lo que has pedido
  a mano. Tampoco cuentan para el tope, o tres avisos tuyos callarían al sistema el resto
  del día.
  Los fallos caen hacia HABLAR: si no se puede comprobar el silenciado o la huella, se
  avisa igual. Repetir un aviso molesta; callarlo puede costar el dato.

- **El retraso de un aviso se registra** (`_registrar_retraso`, `_posponer_aviso`): un
  aviso que llega tarde y uno que se apuntó a la hora equivocada son **indistinguibles
  después**, y sin poder distinguirlos no se arregla ninguno de los dos — ese diagnóstico
  se hizo a ciegas dos veces. El reloj es el tick de HA cada 5 minutos, así que un aviso
  normal sale con menos de cinco de retraso; a partir de `AVISO_RETRASO_AVISA_MIN` (15) va
  un `warning` y a partir de `AVISO_RETRASO_AVERIA_MIN` (60) un `error`, que es lo que lo
  lleva a `app_logs`, al panel, al `diagnostico` y al vigilante **sin abrir un camino
  nuevo**. Un aplazamiento por presupuesto no pasa por ahí —reescribe `cuando`, así que su
  retraso medido es cero— y por eso lo registra `_posponer_aviso`, que es quien sabe que
  fue una decisión y no una avería.
  Del mismo diagnóstico salió otra cosa: **el despacho es lo ÚLTIMO que evalúa el tick**,
  detrás de todo lo que apunta avisos, así que una excepción suelta en cualquiera de esos
  pasos no costaba un aviso, costaba TODOS los recordatorios vencidos mientras durase (el
  tick devolvía un 500 que solo veía HA). Ahora todos van envueltos (`_avisar_reloj_seguro`,
  `_correr_reglas_seguro`); si añades algo al tick que apunte avisos, envuélvelo igual.

- **La revisión nocturna, accionable** (`POST /revision/hallazgos`,
  `POST /revision/{id}/accion`, tabla `revision_hallazgos`, herramienta
  `arreglar_revision`, `contar_revision`): el issue que deja la revisión de madrugada
  llega al móvil por la mañana con tres botones —«Arreglarlo», «No hacer nada» y
  «Hablarlo»—, y el primero lanza otra sesión en la nube que lo arregla, abre PR y mergea
  si el CI pasa. **«Hablarlo» hace sonar el teléfono por la centralita** (`accion:
  "hablar"`, que no toca `estado` y se puede pulsar varias veces) y contesta
  **Jarvis-Claude**, con el **issue entero** ya armado por `_jarvis_contexto_llamada`
  (`contar_revision` hace lo mismo por escrito, y no confirma nada porque solo lee). Antes
  de la centralita este botón abría el dashboard con Jarvis-GPT; ese camino sigue vivo
  como vía manual (`?llamada=1&aviso=<id>&tipo=revision`) pero ya no es el botón por
  defecto — ver `docs/LLAMADAS.md`. Los botones los decide el
  backend (`_acciones_aviso`) y viajan **dentro del aviso**: HA solo sabe a qué móvil van.
  La decisión vive en Supabase porque entre el aviso y el toque pasan horas y Fly escala a
  cero, y se consume con un **PATCH condicional** para que dos toques no lancen dos
  agentes. El flujo entero, con las dos routines y el YAML, en `docs/REVISION_NOCTURNA.md`.

  **Y pulsar «Hablarlo» ya no deja el aviso sin dónde contestarse.** La app del móvil
  descarta la notificación en cuanto pulsas cualquier botón, y éste es el único que no
  decide nada: el aviso seguía pendiente en la tabla y mudo en el móvil, así que si no
  cogías la llamada —o la cogías y no decidías— no te quedaba dónde responder y el aviso
  solo reaparecía al descolgar por otra cosa. Ahora `_reponer_tras_hablar` programa una
  reposición a los `HABLAR_REPONER_SEG` (360 s: el tope de una llamada más un minuto) y,
  **solo si el aviso sigue pendiente**, lo devuelve al móvil con sus botones. Se espera en
  vez de reponer en el acto porque el acto es justo cuando está sonando el teléfono, y
  porque esa espera es lo que permite no reponer nada cuando sí decidiste hablando. El
  reloj es un temporizador y no el fin de la llamada porque **la centralita no le cuenta
  al backend que has colgado**; el día que lo haga, este temporizador es lo que sobra.

  El camino inverso lo cierra `_retirar_del_movil`: cuando el aviso SÍ se resuelve —por
  teléfono, por el dashboard o por el botón— su `tag` se encola en `borrar` y HA retira la
  notificación del móvil (`clear_notification`). Sin eso quedaba un botón preguntando algo
  ya contestado, que no rompe nada pero enseña a desconfiar del canal por el que llegan
  las averías.

- **El arreglo que pide permiso para desplegarse** (`POST /averia`,
  `POST /revision/pr-listo`, `POST /despliegue/{id}/accion`, herramienta `desplegar`): el
  camino inverso al de arriba. Cuando el CI se rompe en `main` no se pregunta nada — se
  lanza el arreglo en el momento — y la pregunta llega DESPUÉS, cuando hay un PR con el
  CI en verde: «he detectado un fallo, ya lo he corregido, ¿lo despliego?». Va al móvil
  con botones **y hace sonar el teléfono**, que es el único canal que no espera a que
  mires. La frontera es la de siempre en este fichero, aplicada a lo más caro que hay:
  **arreglar solo, sí; desplegar solo, no** — abrir un PR es reversible, tocar producción
  no. El flujo entero en `docs/AVERIAS.md`; el teléfono —con Jarvis al otro lado,
  contestándote— en `docs/LLAMADAS.md`.

- **El aviso que deja una sesión de Claude Code** (`POST /sesion/aviso`, tabla
  `sesion_avisos`, `GET /llamada/pendiente`, herramienta `responder_a_la_sesion`): el
  mismo canal que el de arriba, pero hablando de otra cosa. Una sesión que ha estado
  trabajando en el repositorio deja «esto me pediste, esto he hecho, esto ha quedado a
  medias»; su botón **«Hablarlo» hace sonar el teléfono por la centralita**
  (`LA_HABLAR_SES_<id>` → `POST /sesion/{id}/accion` `{"accion":"hablar"}`) y contesta
  **Jarvis-Claude**, que ya lo sabe (el contexto viaja armado por
  `_jarvis_contexto_llamada`, delimitado como dato) y lo que contestes hablando dispara
  una sesión NUEVA que sigue el trabajo (vía la herramienta `responder_a_la_sesion`, que
  sigue estando solo en Jarvis-GPT/dashboard, no en el MCP del teléfono). Dos cosas que no
  son detalles: **solo avisa si lo pediste o si la sesión se quedó
  bloqueada** —nunca por terminar algo sin más, que es lo que llenaría el canal de ruido—
  y **solo lo bloqueado atraviesa el silencio del móvil**, por la misma regla que decide
  quién puede llamarte por teléfono. El flujo entero en `docs/AVISAME.md`.

- **Por qué suena la llamada, y por qué eso no se adivina.** Los tres avisos de arriba
  comparten la pantalla de llamada, y Jarvis descuelga con lo que espera ya mirado y
  metido en el prompt: es una optimización de latencia (1,7 s contra 9,7 s si tiene que
  pedir una herramienta), no de capacidad. Cuál de los tres cuenta lo decide, por este
  orden, `_jarvis_contexto_llamada`:
  1. **El motivo que traiga el botón.** «Hablarlo» abre `?llamada=1&aviso=<id>&tipo=<cuál>`,
     el dashboard lo arrastra en el cuerpo de **cada** turno —el prompt se arma de cero en
     cada uno— y eso manda sobre todo lo demás. `tipo` no es redundante: los permisos de
     despliegue y las decisiones de revisión son la misma tabla con distinto `estado`.
  2. **Y si no, el orden de siempre**: despliegue, aviso de sesión, decisión sin contestar.
     Primero el que tiene trabajo verificado PARADO esperando permiso.

  Ese orden **solo decide cuando no se sabe por qué se ha descolgado**. Que decidiera
  siempre es lo que hacía que Jarvis te contestara que no había ningún issue con el issue
  delante; está contado en `docs/BUGS_HISTORICOS.md`, y costó dos intentos.

  **Por escrito no se consulta nada de esto.** El chat casi nunca va de lo que hay
  pendiente y ahí los segundos no se notan, así que pagar la consulta en cada turno solo
  sería pagarla. Si le escribes a Jarvis «¿qué issue?» en vez de descolgar, no lo sabe y
  tiene que ir a buscarlo con `contar_revision` — no está roto, está sin pagar.

- **Vigilante del sistema** (`_vigilar_sistema()`, mismo tick de HA, tabla
  `vigilante_estado`): el de la ingesta mira UNA cosa —que sigan entrando datos de
  salud—; este mira si el sistema se rompe por cualquier otro sitio. `app_logs` y
  `diagnostico` ya guardaban la respuesta; lo que faltaba era **alguien que hiciera la
  pregunta sin que se lo pidan**, que es lo que convirtió las tres averías grandes en
  semanas de silencio. Tres reglas:
  - **El listón va en CÓDIGO.** Las reglas deciden SI hay avería (hoy: ≥
    `VIGILANTE_MIN_ERRORES` errores de código del mismo origen en la ventana, ≥
    `VIGILANTE_MIN_ERRORES_RED` si son de red, y el disparo de la rutina fallado); el
    modelo, si acaso, redacta. Misma frontera que
    `_motivos_proactivos`: dejarle decidir a él qué es un problema acaba en un aviso
    diario porque sí.
  - **Reparar en silencio TAPA la avería.** Lo reparado se dice, y se dice **cuántas
    veces lleva** (`vigilante_estado.veces`): un fallo que se arregla solo todos los días
    no está arreglado, está escondido.
  - **Solo se repara lo que se puede verificar.** La lista blanca es cerrada y hoy tiene
    UNA entrada, el disparo de la rutina, porque su 2xx ES la comprobación del efecto —
    *lanzar algo no es comprobar que funciona*. Lo que necesita un cambio de código no se
    repara: se abre un **issue** en `JARVIS_REPO` por el MCP de GitHub que haya conectado
    (`_vigilante_abrir_issue`, solo la primera vez de cada avería: uno por día del mismo
    fallo convierte el repo en el ruido del que esto viene a salvarte). Las herramientas
    se buscan por nombre EXACTO (`create_issue`/`issue_write`, que piden argumentos
    distintos): inventarle argumentos a una herramienta que ESCRIBE es peor que no abrir
    el issue. **Lo que autoriza esta llamada es esa lista cerrada, no `confiar`**, y ese
    matiz costó dos semanas de nada: hasta septiembre de 2026 se exigía `confiar: true`
    porque el vigilante corre sin usuario delante (`_mcp_pide_confirmar()`, la frontera de
    confirmación de más arriba), y como el único servidor dado de alta es el de GitHub y
    está —correctamente— sin confiar, **la función no llegó a ejecutarse ni una vez**: 281
    avisos del mismo fallo, cero issues, `issue_url` a null desde el primer día. *Un
    interruptor de seguridad que nadie enciende no protege, esconde.* Lo que hay ahora es
    más estrecho, no más ancho: dos nombres de herramienta nuestros y unos argumentos que
    se escriben aquí, sin elegir nada por parecido. Y `_mcp_pide_confirmar` no se toca:
    Jarvis escribiendo desde el chat sigue pasando por ti.
  Lo que queda fuera **a propósito**: la rutina PAUSADA (es una decisión del usuario, no
  una avería), el silencio de la ingesta (ya tiene vigilante, y dos avisos de lo mismo se
  dejan de leer los dos), y los envíos fallidos del resumen/informe y los avisos que el
  móvil no recoge — **ya se reintentan solos** en cada tick (`_liberar_envio`,
  `_rescatar_avisos`). Y lo que **no se puede** detectar desde aquí: que HA deje de
  sondear, porque a este código lo ejecuta ese mismo tick; si HA muere, el vigilante
  muere con él y solo lo ve algo de fuera (el workflow de Actions de respaldo).
  Un fallo leyendo el registro **calla** (la regla de siempre: "no he podido preguntar" no
  es "está roto") y un fallo de `vigilante_estado` **no calla el aviso**: sale sin cifras
  y sin issue. Si la migración no se aplica, lo único degradado es el vigilante.

  **El aviso es una PREGUNTA con tres botones, no una noticia** (desde el 2026-09-12; el
  tercero, desde el 2026-09-14). Los mismos que la revisión nocturna —«Arreglarlo» / «No
  hacer nada» / «Hablarlo»— y a propósito: la pregunta es la misma, la contesta el mismo
  endpoint (`POST /revision/{id}/accion`) y reusar los ids `LA_ARREGLAR_` / `LA_NADA_`
  significa que esto **no necesitó ni una línea nueva de YAML en Home Assistant**.
  «Arreglarlo» ya no abre el dashboard (lo hizo del 2026-09-14 al 2026-09-26, tras
  perderse cinco decisiones seguidas en el salto móvil → HA): lo que avisa de que se ha
  perdido es que no llegue el acuse «🔧 Arreglando». «Hablarlo» hace sonar el teléfono por la centralita (`LA_HABLAR_REV_<id>`,
  `accion: "hablar"`) con el issue entero delante, y contesta Jarvis-Claude, no el
  dashboard. Los dos, explicados en `docs/REVISION_NOCTURNA.md`. La decisión se apunta en `revision_hallazgos` con
  `origen='vigilante'` —la misma tabla que ya guarda las otras dos clases de decisión de
  este proyecto, así que tampoco hizo falta migración— y **la sesión que lanza ese botón
  abre PR y NO mergea**, igual que el camino de las averías (`docs/AVERIAS.md`): arreglar
  solo, sí; desplegar solo, no. Si no hay rutina de arreglo configurada, o si la decisión
  no se puede escribir, el aviso sale **sin botones** (regla `vigilante_solo`) en vez de
  con uno que al pulsarlo no encontraría su fila — pulsar algo y que no pase nada es la
  avería clásica de este canal.

  **Y la avería se identifica por QUÉ errores son, no solo por de dónde salen.** La clave
  era `errores:<origen>`, el origen siempre es `life-assistant`, y como el issue solo se
  abre mientras `issue_url` sea nulo, **el primer issue valía para siempre**: el
  2026-09-12 el vigilante llevaba 317 detecciones desde el 21 de agosto apuntando a un
  issue del 3 de septiembre que hablaba de otros errores y que, encima, decía «8 errores
  en life-assistant» **sin listar ni uno**. Ahora la clave lleva una huella de las formas
  de error que la componen (`_firma_error`, que sustituye las cifras por `#` para que el
  mismo fallo con otro tiempo de respuesta no cuente como otro), así que un conjunto
  nuevo es una avería nueva: issue nuevo, y aviso el mismo día. Y tanto el aviso como el
  issue **los nombran** (`VIGILANTE_MAX_DETALLES`): «8 errores» no se puede arreglar
  porque no dice cuáles, ni por una persona ni por la sesión que lance el botón.

  **Pero la huella del conjunto, sola, abría un issue por día de la misma avería.** Al
  vaciar los issues abiertos el 2026-09-16 había **siete** del vigilante y ninguno se
  arreglaba tocando código. #179 y #180 son la misma caída de DNS del Green en dos días
  (200 y 196 errores, casi las mismas cinco líneas) y #182 su cola: una caída que dura
  tres días no repite el conjunto exacto de formas —pierde una un día, gana otra al
  siguiente—, así que cada día era una avería nueva. La memoria es ahora de **dos
  niveles**: la clave de la avería sigue llevando la huella del conjunto (eso es lo que
  hace que un conjunto nuevo hable el mismo día, y no se toca) y además cada FORMA de
  error tiene la suya (`_vigilante_clave_firma` → `firma:<origen>:<hash>`, mismo
  `vigilante_estado`). Antes de abrir un issue se mira si alguna de esas formas ya tiene
  el suyo (`_vigilante_issue_de_firmas`): si lo tiene, **se reaprovecha** y el aviso dice
  «ya hay un issue abierto por esto» en vez de abrir otro. Se reaprovecha en vez de
  comentar en él a propósito — esto corre cada hora, y un comentario por hora es otra
  forma del mismo ruido. No poder mirarlo **no calla nada**: se abre el issue igual, que
  es lo que pasaba antes; callar una avería por no poder deduplicarla sería cambiar un
  ruido molesto por un silencio peligroso.

  **Y un fallo de red no es «un cambio de código».** Los siete issues terminaban con «no
  se puede reparar desde el backend, así que necesita un cambio de código» y en los siete
  era falso: timeouts, DNS y `Gateway Timeout` de Supabase. *Esa frase* es la que los
  hacía parecer accionables y la que los dejó abiertos semanas. Ahora cada forma de error
  se clasifica (`_error_de_red`, sobre el mensaje **crudo**: `_firma_error` ya ha
  sustituido las cifras por `#` y se ha quedado con la primera línea, mientras que el
  nombre de la excepción vive al final del traceback), y una avería es de red cuando
  **todas** sus formas lo son. Lo que cambia para esas:
  - **Otro umbral** (`VIGILANTE_MIN_ERRORES_RED`, 25 frente a 3): un puñado de timeouts
    sueltos es la vida normal de internet. #183 y #184 fueron cuatro y cinco `Gateway
    Timeout` sueltos y abrieron issue.
  - **Ni issue ni botón «Arreglarlo».** Lo segundo es lo que más importa: ese botón lanza
    una sesión de Claude Code contra el repositorio, y con `NOCHE_ARREGLA` encendido eso
    es mandarla a cambiar código que no está roto. El aviso al móvil **sale igual** —para
    eso se ha detectado—, diciendo que es de red y que no hay código que cambiar.
  - **Se cuentan aparte de las de código**, aunque compartan origen: juntas, doscientos
    timeouts arrastraban por encima del umbral a los tres errores de código que iban en
    medio y encima copaban los `VIGILANTE_MAX_DETALLES` del aviso y el `detalle` que lee
    la sesión de arreglo.

  **Una credencial rechazada es una tercera clase** (`_error_de_servicio`, hoy
  `SMTPAuthenticationError`). Tampoco es código —#244 lo abrió el vigilante como issue, y
  ninguna sesión arregla una contraseña de aplicación revocada—, pero tampoco es la red,
  porque no pasa sola. Va **sin issue ni botón**, como la red, pero **con el listón de
  código** (3): con el de red (25), y ahora que el correo deja de insistir tras el primer
  rechazo (`docs/BRIEF.md`, «Cuando el envío falla»), no llegaría nunca. Los cortes del
  servidor SMTP (`SMTPServerDisconnected`, `SMTPConnectError`) sí son red.

  La clasificación es deliberadamente **tímida**: lo que no se reconoce cuenta como
  código. Un falso negativo abre un issue de más —lo que ya pasaba—; un falso positivo se
  callaría una avería real. Y los códigos de estado se exigen en contexto (`devolvió 504`,
  `→ 502`, `(504)`) y no sueltos, porque un `504` a secas casa con el «line 504» de
  cualquier traceback.


- **Jarvis se diagnostica** (`diagnostico`): fallos de `app_logs` agrupados por origen,
  estado del resumen diario, cuántos días lleva cada métrica sin dato, **quién escribió
  por última vez** (de `/health/diagnostico`, ventana corta: es una lectura de tabla) y
  qué integraciones están configuradas. Con un cambio de aparato apuntado, las métricas
  que llevan más de `METRICA_RETIRADA_DIAS` (7) días sin dato van marcadas
  `ya_no_la_mide_tu_aparato`, con una `nota` que lo explica: sin la marca, a «¿por qué no
  llegan mis horas de pie?» contestaba con una ingesta parada, cuando es que la pulsera no
  las mide. Misma regla que la zona dev (`docs/SALUD.md`, «Lo que vigila la frescura»). Es la pregunta más frecuente que se le hace a un asistente que falla
  de vez en cuando —no "qué tiempo hace", sino "¿por qué no me llegó el correo?"— y toda
  la información existía sin forma de preguntarla hablando. **No devuelve cuerpos de error
  ni contextos**: nivel, origen, recuento y fecha. El detalle se queda en el servidor (la
  regla de `_supabase_error()`), y aquí además acabaría dentro del prompt de un modelo.

- **Jarvis destila su memoria solo** (`_quizas_destilar`, colgado del punto único de
  salida `_responder`): al cerrar un turno de una conversación ya larga, una llamada
  aparte saca los HECHOS duraderos y los guarda con `_j_recordar`. Guardar por iniciativa
  propia (lo pide el prompt) funciona a ratos: el modelo se acuerda cuando el hecho es
  evidente y se olvida cuando está metido en otra cosa, que es justo cuando aparecen los
  hechos que valen. Dos frenos de coste, porque es una llamada de más:
  `JARVIS_DESTILAR_DESDE` turnos y como mucho una vez cada `JARVIS_DESTILAR_MINUTOS`. Ese
  segundo freno vive en memoria a propósito — perderlo en un cold start cuesta una
  llamada, no un dato. Un fallo o una respuesta ilegible no tumban el turno.

- **Jarvis habla primero** (`_motivos_proactivos`, `_hablar_si_hay_algo`, en el tick de
  HA): una vez al día, si alguna regla se cumple, deja un aviso. Un asistente que solo
  contesta obliga a acordarse de preguntar, que es lo que no funciona. Es la idea con más
  potencial de volverse insoportable de todo el proyecto, así que:
  - **El listón está en el CÓDIGO, no en el criterio del modelo.** Las reglas deciden SI
    hay algo que decir (entrega de hoy, o de mañana si Moodle no la ha dicho ya; sesiones
    sin cobrar por encima del punto de cobro); el modelo solo REDACTA lo ya decidido. Dejarle
    decidir a él cuándo hablar acaba en un aviso diario porque sí.
  - **Si el modelo falla, sale en crudo**: la información es lo que vale, la redacción es
    el adorno.
  - **Sin histórico de entrenos no se regaña**: sin él no se sabe si es una racha o es que
    el Watch nunca los registró. La regla de siempre.
  - **El reloj no entra aquí**: ya tiene su propio aviso, y dos correos por lo mismo es la
    forma más rápida de que se dejen de leer los dos.
  - Idempotencia con el mismo `uuid5` de la fecha contra la clave primaria de
    `jarvis_recordatorios`, y apagado (`JARVIS_PROACTIVO=0`) no cuesta ni una consulta.

## Lugares: casa, gimnasio y uni

Hasta octubre de 2026 la presencia solo decía «en casa» o «fuera», y todo lo proactivo
hablaba a ciegas: «llevas tres días sin entrenar» llegaba estando en el gimnasio, y lo que
no corría prisa sonaba en mitad de clase. Ahora dos sitios más tienen nombre. El código
está en la sección «Lugares» de `backend/main.py`, y la lógica pura del dashboard en
`src/lib/lugares.js`.

- **Cómo sabe dónde estás.** Igual que antes: HA empuja la zona del `device_tracker` a
  `POST /ha/presencia` (ver `docs/HOME_ASSISTANT_FLUJOS.md`). Lo nuevo es la traducción
  de la zona a un **lugar**, que es una lista cerrada: `casa` (lo de siempre, `en_casa`),
  `gimnasio` (zonas de `ZONAS_GIMNASIO`, por defecto `gimnasio,gym`), `uni`
  (`ZONAS_UNI`, por defecto `uni,universidad`) y `fuera` para todo lo demás. Una zona que
  no está en ninguna lista no se adivina por su nombre. **Para que funcione hay que crear
  las dos zonas en HA** con uno de esos nombres; sin ellas todo se comporta como antes.
- **La ubicación, al momento** (2026-12-22). Lo que HA empuja cada 15 minutos es lo último
  que dijo el iPhone, repetido: el móvil solo informa al cambiar de zona o de antena, y
  puede pasar horas callado mientras `updated_at` parece recién hecho. Por eso lo que
  Mikel pregunta y depende de dónde está (`donde_estoy`, `trafico` sin origen, `garaje`)
  va por `ubicacion_al_momento()`: lee el `device_tracker` de `GARAJE_MOVIL` en vivo, con
  su hora; si tiene más de `UBICACION_FRESCA_MIN` (2 min) le pide otra al móvil
  (`request_location_update` a `GARAJE_PEDIR_UBICACION`) y espera hasta
  `UBICACION_ESPERA_S` (8 s). **Es un intento**: iOS decide si despierta la app, y sin
  cobertura no contesta; entonces se usa lo último y **se dice de cuándo es**
  (`al_momento: false`, «contando desde donde estabas hace 40 minutos»). Nada periódico
  (el tick, los paneles del HUD, las reglas) puede llamarla: iOS deja de despertar a la
  app que recibe muchas, y gasta batería. El aviso del modo coche la pide sin esperar.
- **Un lugar no cuenta hasta que llevas un rato** (`LUGAR_ESTABLE_MIN`, 5 min). Hay dos
  estados en memoria: el *crudo* (lo último que dijo HA) y el *firme* (el que ha aguantado
  ese rato). Las llegadas y las salidas son cambios del firme, así que pasar andando por
  delante del gimnasio no calla nada, y un parpadeo del GPS a «fuera» durante un minuto no
  es una salida. Las procesa `_procesar_lugar`, desde el aviso de presencia **y desde el
  tick**: sin el tick, una llegada no contaría hasta el siguiente aviso de HA (15 min).
  Tras un reinicio, el estado se reconstruye de los tramos guardados
  (`_desde_recuperado`); tras un hueco de HA más largo que el TTL, se empieza de cero y
  **no hay salida que procesar**: lo de entre medias no lo sabe nadie.
  **Lo de casa NO espera**: apagar lo que te dejaste encendido sigue saltando con el
  primer aviso de «fuera», sin el listón de estabilidad.
- **El despacho espera en el gimnasio y en clase** (`_espera_por_lugar`, en
  `_despachar_recordatorios`). Lo que no corre prisa del SISTEMA se queda pendiente con
  `cuando` = ahora (para que al salir el retraso medido sea el real y no dispare la
  alarma de retraso) y sale en el primer tick después de irte o de que termine la clase.
  «En clase» es una clase del calendario de clases en curso, estés donde conste que estás
  (desde el 2026-11-05: el iPhone se quedó en «casa» en Home Assistant y a Mikel le sonó el
  teléfono en plena clase). Lo que pediste tú (sin regla o `tuya:*`) sale siempre. **En
  clase, lo demás espera**, también lo urgente y lo que deja trabajo parado, y la vigilancia
  («X no responde») se apunta para el final de la clase. En el gimnasio salen lo urgente
  (`PRIO_SIN_TOPE`), lo que deja trabajo parado y lo que se dice allí (`_REGLAS_DEL_LUGAR`: el
  cobro al llegar). Va **antes** del presupuesto: un aviso que solo tenía que esperar una
  hora no se manda a mañana. Sin presencia vigente, en el gimnasio se habla. En clase, además,
  nada es `critico` (lo mira `_notificar`) y **el teléfono no suena**
  (`_telefono_puede_sonar`, con diez minutos de caché del calendario de clases). Si no se
  puede leer ese calendario, se habla.
- **Lo que ya no es verdad allí se retira** (`_sigue_en_pie`): el «Llevas N días sin
  entrenar» (`hueco_entreno`) en el gimnasio, y el «Sal ya» cuando ya estás donde es la
  cita. Este último se recalcula solo estando en la uni o el gimnasio (desde casa el
  cálculo de la regla ya era el bueno), con la caché de Maps de siempre, y se retira si el
  trayecto es menor que `SALIR_YA_ESTAS_MIN`. Ante la duda (sin Maps, sin dirección) sale.
- **No se regaña el día del gimnasio** (`_estuvo_en_gimnasio_hoy`): `_regla_hueco_entreno` (el único que
  habla de días sin entrenar desde el 2026-12-24) calla si estás en el gimnasio o si hoy has pasado allí al menos `GIMNASIO_SESION_MIN`. El Watch no siempre registra el
  entreno, o aún no lo ha sincronizado. Ante la duda, NO cuenta como ido: esto solo calla
  un reproche.
- **Lo que se dispara al llegar y al salir** (todo por `_apuntar_aviso`, detrás de
  `REGLAS_PROACTIVAS`):
  - **Al llegar al gimnasio** (`cobro_gimnasio`): sesiones sin cobrar por encima del punto
    de cobro, dicho donde ves a quien entrenas. Huella `cobro:<n>`, la misma que mira el
    aviso diario para no repetirlo.
  - **Al salir del gimnasio** tras `GIMNASIO_SESION_MIN` (`sesion_gimnasio`): «¿Diste una
    sesión?», con «Apuntar sesión» (`GIMNASIO_SESION_HORAS`, con la fecha del aviso, y
    sin duplicar si ya hay una ese día) y «Entrené yo». **Estar allí no dice si
    entrenabas tú o entrenabas a alguien**, así que no se apunta nada solo; lo que sí se
    sabe es cuándo no preguntar: ya hay una sesión apuntada hoy, el Watch tiene un
    entreno tuyo que empezó en ese rato, o la agenda no tenía a esa hora un entrenamiento a
    otra gente (`_daba_sesion`). «Entrené yo» manda `LA_UTIL_`, no un «No»: es
    una buena respuesta a una buena pregunta, y votarla en contra silenciaría la regla.
    Caduca a medianoche.
  - **Al salir de la uni** (`entrega_uni`): una entrega (`ENTREGAS_MARKER`) para hoy o
    mañana, de los dos calendarios. Comparte huella con el aviso diario de las 19:00.
  - **Al salir de la uni o del gimnasio** (`vuelta_casa`): «¿Vuelves a casa? Puedo
    encender…», solo si has declarado qué (`VUELTA_CASA_ENTIDADES`, `VUELTA_CASA_PC`) y
    está apagado. Nunca enciende solo: no se sabe si vas a casa. Caduca en una hora.
  Los dos botones que actúan («Apuntar sesión», «Encender») reutilizan `LA_APAGAR_`, como
  el «Suspender» del PC: ni una línea nueva de YAML en HA; `POST /avisos/{id}/apagar`
  decide qué hacer por la regla del aviso.
- **Recordatorios por lugar** (`recordarme_en_un_lugar`, tabla `recordatorios_lugar`):
  «recuérdame al llegar a casa…», «…al salir del gimnasio». Tabla aparte porque no tienen
  hora y el despachador pregunta por `cuando`. Al llegar o salir (firme) se reservan con un
  PATCH condicional y se convierten en un recordatorio normal **sin regla** —lo pediste
  tú—, que entrega el despachador de siempre. Solo saltan si se apuntaron **antes** de
  esa llegada o salida: si no, un «al llegar a casa» dicho en casa sonaría al momento, y un
  reinicio que reprocesa la llegada los sonaría todos. `mis_recordatorios` y
  `cancelar_recordatorio` cubren los dos tipos. Con `RECORDAR_CUANDO=1`, además «cada
  vez» y caducidad: ver la sección siguiente.
- **Jarvis lo sabe sin preguntar** (`_jarvis_contexto_lugar`, en el prompt de sistema):
  dónde estás, desde cuándo y, en la uni, si estás en clase. Va en el prompt y no solo en
  `donde_estoy` porque cambia CÓMO contestar: en clase o entre dos series una respuesta de
  diez líneas no se lee.
- **Qué se guarda del dónde.** Los tramos de `presencia_tramos` llevan `lugar` (`gimnasio`
  o `uni`) y nada más: ni el nombre de la zona, ni coordenadas, ni ningún sitio que no
  hayas declarado. Es la frontera de `docs/IDEAS.md` movida un paso, a propósito. Sin la
  migración `20261005_lugares`, los tramos se escriben y se leen sin esa columna
  (`_tramos_sin_lugar`) y queda un error en el registro diciendo qué falta.
- **Lo que se descartó**: callar la firma de malestar por la FC del gimnasio. Mira la FC
  en reposo, la HRV y la respiración de cada día, que no se mueven por estar entrenando.

### Recordatorios por sitio o por persona (2026-12-10)

«La próxima vez que hable con Erik, dile que me devuelva el libro», «cada vez que llegue al
gimnasio, recuérdame pesarme», «cuando salga de casa esta semana, que coja el paraguas».
Encima de los recordatorios por lugar de arriba: la misma tabla (`recordatorios_lugar`,
ampliada por la migración `20261210_recordar_cuando`), el mismo camino al móvil (al saltar
se convierten en un recordatorio normal sin regla, y el reloj rápido de lo que pides tú lo
manda en menos de un minuto) y el mismo anti-rebote del GPS (`LUGAR_ESTABLE_MIN`: una
llegada o una salida solo cuenta cuando el lugar firme cambia). **Nace apagado**
(`RECORDAR_CUANDO=0`): apagado, los de lugar se comportan exactamente como antes y la
herramienta de persona ni se ofrece. La lógica pura vive en `backend/recordar.py`; el
enganche, en «Recordatorios por sitio o por persona» de `backend/main.py`.

- **Herramientas.** `recordarme_con_alguien` (persona, texto, `veces` = una/cada_vez,
  `dias` = hasta cuándo vale) y, en `recordarme_en_un_lugar`, los mismos `veces` y `dias`.
  Listar y borrar, con `mis_recordatorios` y `cancelar_recordatorio`, que ya miraban esta
  tabla. Las dos de apuntar están en el teléfono (`_MCP_SERVIDOR_ACCIONES`).
- **A quién se refiere un nombre.** Se resuelve AL APUNTARLO, contra tus contactos (los de
  las llamadas a terceros: Outlook + iCloud, `_buscar_contacto`). Si hay dos Erik, no se
  adivina: vuelve con los candidatos y Jarvis pregunta cuál (el nombre exacto guardado sí
  desempata). Se guarda el nombre de la agenda y su teléfono, y desde ahí **se le reconoce
  por el número**, no por cómo escriba nadie su nombre. Sin teléfono de España no se apunta.
- **Dónde salta uno de persona:**
  - Jarvis le llama (`llamar_a_alguien`): va en el encargo de la llamada («de parte de
    Mikel, díselo») y te llega «Llamo a Erik y se lo digo de su parte: …». Se consume al
    lanzar la llamada, aunque no la coja: el aviso ya te ha llegado.
  - La llamada a tres (`POST /telefono/a-tres`): te llega al móvil y la respuesta lleva
    `recordatorio` con la frase para decírtela al conectar. **La voice-app aún no la lee**
    (haría falta un parche del 53); hasta entonces, solo el aviso.
  - WhatsApp: una pasada ligera cada minuto desde el tick de las alarmas
    (`_recordar_wa_lanzar`), **solo si hay alguno de persona pendiente**, que mira la
    última hora del puente: un mensaje nuevo suyo («Erik le ha escrito…») o tuyo («Está
    escribiendo a Erik…») en su chat individual. No depende de `WHATSAPP_VIGILANCIA` y no
    pasa ningún texto a ningún modelo: solo mira quién y cuándo. Los grupos no cuentan.
  - Pedirle a Jarvis que lea su chat (`whatsapp_leer` con ese chat): el resultado lleva
    `recordatorio_de_mikel`.
  - Lo que **no** ve: que le llames o te llame desde tu propio móvil, y que abras su chat
    en el teléfono sin escribir nada.
- **Una vez o cada vez.** Uno de una vez se cierra con `disparado_at`. Uno de «cada vez»
  sigue vivo y apunta `ultimo_disparo`; no vuelve a saltar en `RECORDAR_CADA_VEZ_HORAS`
  (4 por defecto), para que una conversación de veinte mensajes o tres llegadas en una
  tarde no sean veinte avisos. La reserva es un PATCH condicional sobre ese
  `ultimo_disparo`, como la del despacho.
- **Caducidad.** `dias` pone `caduca`; uno caducado se cierra sin avisar la próxima vez que
  se mira y deja de salir en `mis_recordatorios`.
- **Lo que no salta por algo de antes.** Como los de lugar: nada salta por un suceso
  anterior a apuntarlo (un mensaje de Erik de hace una hora no dispara el que acabas de
  pedir), y la pasada de WhatsApp no mira lo que llegó antes de arrancar el backend.

### La llegada a casa (2026-11-11)

«Bienvenido a casa, señor.» Al volver tras un rato fuera (`LLEGADA_FUERA_MIN`, 30 min, por
el lugar firme) el backend enciende lo declarado en `LLEGADA_ENTIDADES` y se queda mirando
el sensor de presencia de tu cuarto (`LLEGADA_SENSOR`); cuando te ve **entrar**, tu Echo
(`LLEGADA_ECHO`) dice la bienvenida y el parte: quién de tu agenda te ha escrito y sigue
sin respuesta (nombres, nunca el texto), lo que queda de hoy y la temperatura del cuarto
(`LLEGADA_CLIMA`). En el garaje no hay altavoz: por eso suena en el cuarto y no al cruzar
la puerta.

Habla sola por un altavoz en una casa donde vive más gente, y de ahí sus reglas: **nace
apagada** (`LLEGADA=1`); solo tu cuarto y tu Echo; el sensor tiene que verse vacío antes
de verse ocupado (si ya había alguien dentro, no se sabe quién es y no se le lee tu parte);
si no entras en `LLEGADA_ESPERA_MIN` (30) no dice nada; de 0:00 a 8:00 enciende pero no
habla; y el parte lo escribe el backend, sin modelo. No hay automatización nueva en Home
Assistant: el backend pregunta por el sensor cada pocos segundos durante esa espera y nada
más. El código, en «La llegada a casa» de `backend/main.py`; los tests, en
`tests/backend/test_llegada.py`.

## El programador

`encargar_proyecto` (con botón), `ver_proyectos` y `hablar_con_el_programador`: Jarvis le
encarga a Claude Code, en un contenedor de `caja`, un proyecto entero y lo sigue. No es
`encargar_a_una_sesion`: aquel es para el código de este repositorio y corre en la nube;
este, para cualquier otro proyecto. Todo en `docs/PROGRAMADOR.md`.

## Jellyfin

`jellyfin_seguir`, `jellyfin_novedades` y `jellyfin_buscar` (directas, también por
teléfono) y `jellyfin_reproducir` (con botón, y el título del botón se comprueba contra el
elemento real al ejecutar). Todo en `docs/JELLYFIN.md`.

## Las pelis: Radarr y Prowlarr

`pelis_buscar`, `pelis_descargas` e `indexadores_estado` (directas, también por teléfono),
`indexadores_probar` e `indexadores_flaresolverr` (directas, no por teléfono) y
`pelis_pedir` y `pelis_borrar` (con botón; el título se comprueba contra la película real).
Borrar quita el fichero, no la película de Radarr. Todo en `docs/PELIS.md`.
Las series, lo mismo con Sonarr desde el 2026-11-25 (`series_buscar`, `series_pedir`,
`series_versiones`, `series_descargas`, `series_borrar`; se piden y se borran por
temporadas): sección «Las series» de `docs/PELIS.md`.

## Moodle: las entregas

`moodle_entregas` (consulta, directa, también en el MCP del teléfono) pregunta a Moodle lo
que sigue pendiente; para notas, materiales o foros está el servidor MCP `moodle`. La
sincronización con el calendario y sus avisos (`moodle_vence`, `moodle_nueva`) están en
`docs/MOODLE.md`.

## Tareas: Microsoft To Do

Lo que hay que hacer **sin hora**. Una cita va al calendario; «pásale el contrato a Luis
cuando puedas» metido en la agenda es ruido, y en Ideas se queda olvidado. Es la 7.2 de
`docs/IDEAS.md` (antes, la 2.3 de `docs/JARVIS_PROACTIVO.md`).

- **Mismo token de Graph que el calendario**, con un permiso más (`SCOPES_TAREAS`,
  `Tasks.ReadWrite`). Nace apagado (`TAREAS_TODO=0`) porque encenderlo obliga a volver a
  conectar Outlook una vez. Encendido sin reconectar no rompe nada: la renovación prueba
  antes quitando SOLO el permiso de tareas (`_scopes_de_repuesto()`), así que el buzón, si
  estaba consentido, sigue funcionando. Con un único repuesto —los permisos de siempre—,
  encender las tareas se llevaba también el correo hasta reconectar.
- **Una sola lista, la de por defecto** («Tareas», `wellknownListName: defaultList`).
  Elegir lista sería otra cosa en la que el modelo se puede equivocar. Su id se recuerda
  una hora (`_todo_lista_cache`) y un 404 lo vuelve a buscar.
- **Las fechas, en tu zona.** To Do guarda el vencimiento como la medianoche del día en la
  zona en que se puso y lo devuelve en UTC: una tarea para el 1 de octubre vuelve como las
  22:00 del 30 de septiembre. `_todo_fecha_local()` la devuelve a `LOCAL_TZ` antes de
  quedarse con el día. Al crear se manda la medianoche con `timeZone` = `TIMEZONE`.
- **Herramientas**: `tareas` (consulta, `confirmar: False`) y `crear_tarea` (acción,
  directa desde el 2026-11-08, como `crear_evento`).
  No se anuncian con `TAREAS_TODO` apagado (`requiere_tareas`): anunciarlas para que
  fallen es pagar su descripción en cada turno. No hay «completar tarea» a propósito: el
  botón de confirmar tendría que enseñar un id de Graph, que no se puede leer, y el nombre
  no puede salir del modelo (ver `jarvisEtiquetaAccion`). Se marca como hecha en To Do.
- **`GET /tareas`** (JWT) devuelve las pendientes. Apagado o sin Outlook, 200 con
  `activo: false` y el motivo, no un error: es un estado, no una avería.

## El chat con Claude Code

El chat escrito del dashboard puede pensarlo una **sesión normal de Claude Code** en
`caja` —tu suscripción, Sonnet 5.6, la misma familia que contesta el teléfono— en vez
del bucle de OpenAI. Se enciende con `JARVIS_MOTOR_CHAT=claude` (por defecto `openai`).
El chat y Telegram (notas de voz incluidas, ver `docs/TELEGRAM.md`). El Atajo sigue con
OpenAI.

**El turno retransmitido (2026-11-21).** Con `JARVIS_VOZ_MOTOR=claude`, también lo que se
dice en directo —el modo llamada del navegador y el Jarvis de escritorio, los dos por
`/jarvis/voz`— lo piensa Claude, y **va hablando según escribe**: el servicio de caja
lanza `claude -p` con `--output-format stream-json --include-partial-messages` y reenvía
cada trozo (`POST /turno/flujo`, una línea JSON por evento); el backend los convierte en los
eventos de siempre (`texto`, `herramienta` con su relleno, `fin` con `por_decir`), así que
los clientes no cambian. Si Claude no puede ni empezar, contesta OpenAI; un corte a media
respuesta se dice. Lo que escribe antes de usar una herramienta («Déjeme mirar.») se dice
también, como con OpenAI. `_jarvis_turno_claude_flujo` y `_jarvis_turno_voz` en
`backend/main.py`; `turno_flujo` en `chat/jarvis_claude.py`. Lo pidió Mikel: «tiene que ir
por Claude y por jacobo, igual que en Telegram». Arrancar Claude cuesta ~2-3 s antes de la
primera palabra (OpenAI, ~1 s).

```
/jarvis ──▶ chat/jarvis_claude.py (caja) ──▶ claude -p ──▶ /mcp/chat ──▶ las herramientas
```

- **Sin terminal, a propósito.** Es la diferencia con el Claude Code del teléfono. El
  servicio lanza `claude -p` con `--tools ""` (ni shell, ni ficheros, ni web propia),
  `--strict-mcp-config` (solo el MCP de Jarvis; los que tenga la máquina, el del teléfono
  incluido, no se cargan), `--permission-mode dontAsk` + `--allowedTools mcp__jarvis` y
  `--restricted` si la versión lo tiene. Al chat llegan correos, páginas y documentos que
  ha escrito cualquiera: con una terminal, uno bien escrito acabaría en un comando en la
  máquina que lo aloja todo. Los argumentos los monta el servicio, no el backend, y sin
  `--tools` en la CLI el servicio **no arranca**.
- **Las mismas herramientas que el chat de OpenAI** (`/mcp/chat` anuncia
  `_jarvis_esquema()`, con sus `requiere_*`), no la lista cerrada del teléfono: aquí hay
  botón de confirmar. Lo que lo necesita **no se ejecuta**: se apunta como pendiente del
  turno y vuelve al dashboard como el botón de siempre (`/jarvis/ejecutar`).
- **El turno viaja en la URL del MCP** (`/mcp/chat?turno=<uuid>`): es lo que ata las
  herramientas usadas y lo pendiente a la respuesta de ESE turno. No es una credencial
  —la credencial es `JARVIS_MCP_CHAT_TOKEN`, distinto del del teléfono—; un turno
  desconocido solo hace que lo pendiente no se pueda proponer.
- **Cada turno es una sesión nueva** con la conversación entera en el mensaje
  (`--no-session-persistence`): el historial sigue viviendo en el dashboard, como con
  OpenAI, y en `caja` no hay sesiones que guardar ni purgar. El prompt es el de siempre
  (`_jarvis_sistema`) y **sustituye** al de Claude Code, que es el de un programador.
- **Si no contesta, contesta OpenAI, y lo dice.** Caja apagada, la sesión OAuth de Claude
  Code caducada, un turno de más de `JARVIS_CLAUDE_TIMEOUT`: el backend lo registra,
  contesta con el bucle de siempre y la respuesta lleva `motor_aviso`, que el chat pinta
  como aviso. Una respuesta peor sin saber por qué es justo lo que esto viene a quitar.
- **La memoria se sigue destilando** con `_quizas_destilar`, igual que con OpenAI: lo que
  cuentas en el chat acaba en la misma memoria, piense quien piense.
- **Coste:** lo paga la suscripción, no la API. Lo que sí cuenta es su límite de uso,
  compartido con el teléfono y con lo que hagas con Claude Code en `caja`.

**Montarlo en `caja`** (lo hace Mikel; nada de esto sale del repositorio solo):

```bash
mkdir -p ~/jarvis-chat ~/.config/systemd/user
cp chat/jarvis_claude.py ~/jarvis-chat/
cp chat/env.example ~/jarvis-chat/.env && chmod 600 ~/jarvis-chat/.env   # y rellenarlo
cp chat/jarvis-claude.service ~/.config/systemd/user/
loginctl enable-linger "$USER"        # para que corra sin sesión abierta
systemctl --user daemon-reload && systemctl --user enable --now jarvis-claude
curl -s http://172.17.0.1:3340/salud  # {"ok": true, "modelo": "claude-sonnet-5-6"}
```

Y en `backend/.env`: `JARVIS_MOTOR_CHAT=claude`, `JARVIS_CLAUDE_URL`,
`JARVIS_CLAUDE_TOKEN` y `JARVIS_MCP_CHAT_TOKEN` (los dos tokens, iguales en los dos
`.env`). Si el contenedor no llega a la IP del puente de Docker, la otra salida es
`extra_hosts: ["host.docker.internal:host-gateway"]` en el compose de HomeLab. El
registro del servicio: `journalctl --user -u jarvis-claude`.

### El respaldo con Codex (2026-11-23)

Antes de caer a la API de OpenAI (de pago), el servicio prueba con **Codex CLI iniciado
con la cuenta de ChatGPT de Mikel** (plan Go): el mismo truco que `claude -p`, sin API.
Pedido por Mikel: «que use mi cuenta de ChatGPT, y no pagar por APIs».

```
/turno ─▶ claude -p ──✗ (502/503/504)──▶ codex exec ──▶ /mcp/chat   (mismo turno, mismo prompt)
                                    └──✗──▶ el backend contesta con la API de OpenAI, como antes
```

- **Las mismas reglas, traducidas.** `comando_codex` en `chat/jarvis_claude.py`:
  `shell_tool` y `unified_exec` apagados (y una docena de funciones más: navegador,
  plugins, imágenes…), sandbox de solo lectura, `--ignore-user-config` (solo el MCP que
  se declara en el turno), `approval_policy="never"` y `--ephemeral`. El token del MCP va
  por variable de entorno (`bearer_token_env_var`), nunca en los argumentos.
- **Y una red de más**: si en los eventos aparece cualquier tipo que no esté en la lista
  blanca (`_ITEMS_PERMITIDOS`) —un `command_execution`, un `file_change` o lo que traiga
  una versión nueva—, el proceso se mata y el turno falla. Mejor sin respuesta que con
  una terminal que nadie ha aprobado.
- **Solo si Claude ha fallado, no si va lento**: con menos de 30 s del tope por delante
  no se intenta (el backend ya va a tirar de OpenAI). En el retransmitido, solo si Claude
  falla **antes de decir nada**: cambiar de cerebro a media frase repetiría la respuesta.
- **Se dice.** La respuesta lleva `motor: "codex"` y `aviso` («te responde ChatGPT»).
- **La investigación de noche** también cae a Codex si Claude falla, con su búsqueda web
  y nada más (`web_search="live"`, sin MCP). El informe guarda `motor`.
- **Tope diario** (`JARVIS_CODEX_MAX_DIA`, 80 turnos) y cuenta en
  `~/jarvis-chat/codex-uso.json` (turnos y tokens de los últimos 30 días); `/salud` dice
  cuántos lleva hoy. La cuota de Go no está publicada: esto es para medirla.

**Montarlo** (caja, una vez):

```bash
npm install -g --prefix ~/.local @openai/codex      # ~/.local/bin/codex
codex login --device-auth                           # Mikel aprueba el código en su cuenta
```

Y en `~/jarvis-chat/.env`: `JARVIS_CODEX=1`, `CODEX_BIN=/home/<usuario>/.local/bin/codex`
y, si se quiere fijar, `JARVIS_CODEX_MODELO`. `~/.codex/auth.json` es una contraseña: no
sale de caja. Codex renueva el token solo; si caduca, el registro dice «Codex falló» y
hay que repetir el `login`.

### El diario de la bóveda (2026-11-23)

Cada noche, a las 00:05 (antes de que jacobo se apague), el servicio escribe la nota del
día anterior en la bóveda de Obsidian de caja: `~/boveda-obsidian/Diario/AAAA-MM-DD.md`,
con su párrafo del día, la línea de lo que pasó, el cuerpo, la gente como `[[enlaces]]`
y las ideas guardadas. La escribe Codex con la cuenta de ChatGPT. Se enciende con
`JARVIS_DIARIO=1` (y Codex encendido). Era tarea «del Qwen»; la eligió Mikel.

- **Los datos los pide el servicio, no el modelo**: llama él a `dia_reconstruir` (la
  máquina del tiempo) y a `ideas` por el MCP, y le pasa el resultado a Codex **sin
  ninguna herramienta**. De noche y sin nadie mirando, un modelo con las herramientas de
  Jarvis podría abrir el garaje.
- **Lo de WhatsApp llega como cuentas y nombres de chat**, no como texto, y marcado como
  externo.
- **No pisa nada**: si la nota ya existe, no se toca. Tres intentos por noche como mucho
  (`~/jarvis-chat/diario-estado.json`).
- A mano, para probar o rehacer un día: `POST /diario/escribir` con `{"fecha": "AAAA-MM-DD"}`.

`backend/boveda.py` (el diario sin modelo, con una lista blanca de hechos) sigue escrito y
sin enganchar: el diario de verdad es este.

## La vista a pantalla completa

El botón **J.A.R.V.I.S.** de la cabecera (o «⤢ Pantalla completa» en la tarjeta) abre
`src/components/jarvis/JarvisHUD.jsx`: el reactor en el centro, la conversación debajo,
el sistema a la izquierda (motor, último turno, protocolos usados) y el día a la derecha
(reloj, la frase del momento, el clima y lo que hay en el radar). Esc la cierra.

- **No es otro chat.** Mensajes, envío, botón de confirmar, dictado, voz y modo llamada
  son los de la tarjeta (`Dashboard.jsx`): lo que hables en una sigue en la otra. Tapa el
  dashboard sin desmontarlo, así que una llamada en curso no se corta al abrirla o
  cerrarla; la pantalla de llamada entrante va por encima.
- **El reactor dice el estado**: cian en reposo, ámbar pensando (con los segundos del
  turno), verde escuchando, barras de voz mientras habla y rojo cuando algo espera tu
  autorización. Lo decide `estadoHud` en `src/lib/jarvisHud.js`.
- **⚡ Potencia máxima**: el turno lo piensa `JARVIS_CLAUDE_MODELO_POTENTE` (Opus 5.5)
  en vez del Sonnet de siempre. Viaja como `potente: true` en `/jarvis`, el backend lo
  pasa como `modelo` al servicio de `caja`, y `chat/jarvis_claude.py` **solo acepta ese
  o el suyo** (`elegir_modelo`): cualquier otro sale con el de siempre. Solo por escrito
  y solo con `JARVIS_MOTOR_CHAT=claude`: la llamada sigue con OpenAI. Más lento y gasta
  más límite de la suscripción, por eso es un interruptor (`la_jarvis_potente`).
- **El modelo que se enseña es el que dice el servicio**, no el pedido: la respuesta trae
  `modelo` desde `jarvis_claude.py`. Un servicio sin actualizar ignora `modelo` y no lo
  devuelve, y la vista lo avisa («el servicio de caja aún no acepta la potencia máxima»)
  en vez de presumir de Opus.
- **Las respuestas se pintan con formato** (párrafos, listas, `**negritas**`, títulos)
  troceando el texto en datos (`trocearRespuesta`), nunca como HTML: lo escribe el modelo.

Para que la potencia funcione hay que copiar `chat/jarvis_claude.py` a `caja` y añadir
`JARVIS_CLAUDE_MODELO_POTENTE` a `~/jarvis-chat/.env` (ver «El chat con Claude Code»).
Hecho el 2026-10-28.

**Opus 5.5 pide Claude Code 2.1.280 o superior.** En `caja` hay dos: el de npm
(`/usr/bin/claude`, 2.1.197 ese día) y el nativo (`~/.local/bin/claude`, que se actualiza
solo). Con el viejo, el turno potente devolvía `400 … does not support this model` y
contestaba OpenAI de respaldo. El chat apunta al nativo con `CLAUDE_BIN` en
`~/jarvis-chat/.env`; el `claude-api-server` del teléfono sigue con el de npm (lo coge
del `PATH`), así que actualizar uno no toca al otro.

### El tablero de la tele (2026-11-08)

La vista J.A.R.V.I.S. para la tele de la sala: `https://<frontend>/#tele=<llave>` pinta la
hora, el tiempo, lo que queda de hoy, la próxima alarma, cómo están caja, jacobo y la casa, y
cuántos WhatsApp esperan respuesta. Se refresca sola cada minuto y no tiene nada que pulsar
(`src/components/jarvis/TableroTele.jsx`, lógica en `src/lib/tablero.js`; `App.jsx` la carga
en vez del dashboard cuando el fragmento empieza por `#tele`, en diferido).

- **Su propia llave, de solo lectura** (`TELE_TABLERO_TOKEN`, `GET /tele/tablero`). La tele no
  manda cabeceras ni guarda un JWT de 30 días, así que la llave va en el **fragmento** (no
  llega a ningún servidor ni a ningún log): la página la guarda en `localStorage` y deja la
  barra en `#tele`, porque la pantalla la ve toda la casa.
- **Lo que no sale, a propósito**: de WhatsApp, ni quién ni qué (solo cuántos); de la agenda,
  solo hoy, y las invitaciones que dan órdenes como «Invitación (título oculto)»; de la familia,
  nada.
- **Lo que pinta** (ampliado el mismo día): una frase de Jarvis escrita por el backend
  (`_tablero_saludo`: el saludo de la hora y UNA cosa, por este orden: lo que empieza en
  menos de 90 min, la lluvia, lo que toca entrenar y, por la noche, cómo empieza mañana), lo
  primero de mañana, y un panel «Cuerpo» con lo que toca hoy y la semana (`plan_entreno`) y
  las horas de sueño de anoche. Nada más: es una pantalla para mirar de pasada.
- **Cómo se abre**: esta tele ignora «abre esta URL» (`ed.apps.launch`, comprobado el
  2026-11-04) pero obedece «abre esta app», así que el tablero va dentro de una app de Tizen,
  «Jarvis» (`tele/tablero-tizen/`, se instala desde caja con la imagen de Jellyfin). Jarvis
  la abre con `tele` / el reflejo «pon el tablero» (parche 40), y eso enciende la tele si
  está en reposo.
- **Por la mañana, sola** (idea de Mikel, 2026-11-08): cuando su móvil o su pulsera estén en
  el salón. El Green tiene adaptador Bluetooth (Realtek, configurado ese día) y lo ve todo a
  su alrededor: el iPhone cambia de dirección cada pocos minutos (haría falta su IRK, con
  Private BLE Device), pero la **Amazfit Helio Strap** se anuncia con nombre y dirección fija,
  y quizá baste. Falta: comprobar que se ve siempre y con la misma dirección, calibrar la
  señal en el sofá frente a otros cuartos, y la automatización (entre semana, por la mañana,
  la tele apagada, una vez al día). Encenderla sola es encender la tele de todos: con su visto
  bueno y probándola con ella delante.

### «Jarvis, enséñamelo en la tele» (2026-12-25)

La herramienta `ensenar` pone a pantalla completa, en la tele de la sala o en el PC
(`donde: pc`), lo que se está hablando: `recorrido` (el camino y a qué hora salir), `agenda`,
`grafica` (salud y entreno), `comparativa`, `tarjetas`, `fotos` (por su id) y `camara`.
`tipo: quitar` la cierra; si no, se va sola a los 10 minutos. Nace apagada: `PANTALLA=0`.

- **El modelo elige piezas, no escribe la página** (`backend/pantalla.py`): ni HTML ni
  direcciones. La agenda, la salud, el tráfico, las fotos y las cámaras las saca el backend
  con sus filtros de siempre. `backend/pantalla.html` pinta todo como texto, con JavaScript
  ES5 y CSS de 2018, y su CSP solo deja correr su propio script.
- **A la tele se llega por la app del tablero**, que pregunta cada 4 s en `GET /tele/escena`
  con su llave y abre encima la página del backend. Hace falta la 1.1.0 (`instalar.sh`). Si se
  abrió solo para eso, al quitarlo se cierra y la tele sigue con lo suyo.
- **El enlace vale una vez y caduca** (60 s en la tele, 180 en el PC): va en el fragmento de
  `/pantalla#…`, que no llega a ningún registro, y se cambia por un pase que vive en la memoria
  de esa página. Todo en memoria: un reinicio del backend lo apaga. Sin nadie mirando 90 s,
  también se quita.
- **«Hecho» es que la página ha dicho que lo tiene pintado.** Con la tele apagada lo dice y no
  la enciende, salvo que lo pida (`encender`).
- **Tras leer algo ajeno**, solo si lo pide él en ese mensaje (`_AJENO_SI_LO_PIDES`).

### Los paneles que dibuja Jarvis (2026-11-12)

«Enséñame el sueño de dos semanas contra el HRV» y en la vista aparece ese panel. **No es
un chat continuo ni un modelo pintando**: Jarvis solo piensa cuando le preguntas, y lo que
deja es una receta con `hud_panel` —un título, un tipo (`linea`, `barras`, `cifra`,
`lista`) y una o dos fuentes de un catálogo cerrado (`HUD_FUENTES`: sueno, pasos, hrv,
fc_reposo, energia, ejercicio, peso, agenda, trafico)—. A partir de ahí el panel vive sin
modelo: `PanelesVivos.jsx` pide sus datos a `GET /hud/datos` y los refresca solo (el
tráfico cada 2 min, las series cada 10). `hud_quitar` lo retira; también la × del panel.

- **El modelo elige piezas; no escribe HTML ni datos.** Una fuente o un tipo que no
  existen se rechazan diciendo cuáles hay. Lo único libre es el título, que se pinta como
  texto (`tests/frontend/panelesVivos.test.jsx` lo comprueba con un `<img onerror>`).
- **Dos fuentes van una contra otra**, cada una estirada a su mínimo y máximo: se compara
  la forma, no la escala (horas contra milisegundos no caben en un eje).
- **Las recetas viven en memoria** del backend (hasta `HUD_PANELES_MAX`, 6). La vista
  guarda su copia con la instancia que se la dio, y la repone (`PUT /hud/paneles`) solo si
  el backend es OTRA instancia y está vacío: así un despliegue no los borra, y uno que
  Jarvis quitó no resucita.
- **También por teléfono**: «Jarvis, ponme en pantalla el tráfico a la uni» lo dibuja
  aunque la vista esté en otra habitación; la vista mira cada minuto y al acabar cada turno.
- Se mueven con el ratón y con las manos como los demás (`data-panel="vivo-<id>"`). Los
  tres primeros van a la derecha, bajo el día; el resto, a la izquierda.
- La lógica pura (del punto al trazo, cómo se dice un valor, cuándo se repone) está en
  `src/lib/hudPaneles.js`; el estado, en `usePanelesVivos.js`.
- **Para añadir una fuente**: una entrada en `HUD_FUENTES` (si es una métrica de
  `health_metrics`, nada más) y su nombre en la descripción de `hud_panel`.

### La constelación (2026-12-10)

El botón **Constelación** de la cabecera abre una capa con el mapa de todo el stack, con la
salud en vivo encima (rehecha el mismo día fundiendo la primera versión, de estrellas, con el
mapa del stack que se había hecho aparte). Siete zonas —nube de IA, nube de servicios, caja,
jacobo, el Green, el PC y los aparatos— con una tarjeta por servicio y flechas de quién llama a
quién, coloreadas por capa (Jarvis, Life Assistant, HomeLab, modelos de IA). Encima, lo vivo:
cada tarjeta de caja o jacobo lleva el punto de su estado (verde en pie, ámbar con fallos, rojo
caída, violeta durmiendo) y su CPU y memoria; las flechas laten al ritmo de la actividad de sus
extremos (los caminos críticos, siempre) y las que llegan a algo caído se pintan rotas; la
cabecera de cada máquina dice su CPU, su temperatura y su memoria, y entre las dos va el túnel de
Tailscale con sus bytes/s y la latencia. Pasar por encima de una tarjeta enciende sus
conexiones; tocarla abre su ficha (qué es, sus métricas e incidencias, a quién llama y quién le
llama). Se filtra por capa y se busca por texto; la «Vigilancia» lista lo caído y lo degradado.
Pan arrastrando, zoom con la rueda o los botones. Esc cierra primero la ficha y luego la capa.

- **Datos reales, del Prometheus de caja** (`GET /jarvis/constelacion`, JWT): 23 consultas
  instantáneas en paralelo (`CONSULTAS` en `backend/constelacion.py`), resumidas en el backend y
  guardadas 10 s en memoria. La vista pregunta cada 10 s mientras está abierta. Necesita
  `PROMETHEUS_URL` (en caja, `http://prometheus:9090`: los dos contenedores comparten red);
  sin ella, o con Prometheus caído, pinta el mapa sin puntos y dice el motivo.
- **El inventario es a mano** (`SERVICIOS`, `ENLACES` y `ZONAS` en `src/lib/constelacion.js`):
  Prometheus solo ve contenedores de caja y jacobo, y la nube, los modelos, el PC y los aparatos
  no los mide nadie. Una tarjeta con `c` se engancha al contenedor vivo `máquina/c`; un
  contenedor que corre y no está en el inventario se añade solo a su zona («contenedor sin
  ficha»), para que no se pierda. **Al montar un servicio nuevo, apúntalo ahí** con su
  descripción y sus flechas. Es un repositorio público: ni IPs ni puertos (lo comprueba
  un test).
- **Qué es caído**: un servicio del catálogo (`CATALOGO`) que no aparece en cAdvisor. Lo que
  corre y no está en el catálogo se pinta igual, pero si se para no se echa de menos (pruebas,
  entrenos). Degradado: healthcheck que falla, OOM en la última hora, memoria al 92 % de su
  límite, la P100 sin medidor o por encima de 82 °C, y en los núcleos CPU a 85 °C, memoria al
  92 % o thinkfan parado. **jacobo apagado de madrugada sale «durmiendo», no caído**
  (`_jacobo_durmiendo`), y el vigilante (`_servicios_caidos`) lo degrada si no oye al oído.
- **Lo que no sale**: IPs (la etiqueta `instance` lleva las de la LAN y Tailscale), ids de
  cgroup ni nombres que no casen con `NOMBRE_VALIDO`. Lo comprueba `tests/backend/test_constelacion.py`.
- **No hay tokens/s de Qwen**: Prometheus no los mide; el ritmo de su enlace es el uso y la
  potencia de la P100. Si un día se exporta, se añade su consulta y entra en `extra`.
- HTML (zonas y tarjetas) con una capa SVG para las flechas, y pan y zoom propios: sin
  dependencias (se probó con React Flow fuera del repo y no compensa añadirla). Las zonas se
  colocan solas (`maquetar`): una que crece empuja hacia abajo la de debajo, y ninguna tarjeta
  se pisa con otra (lo comprueban los tests). Las etiquetas de las flechas solo salen con el
  foco puesto: en reposo se pisaban con las tarjetas. Con `prefers-reduced-motion` nada late.

### La cámara, las manos y los proyectos (2026-10-28)

Lo que pidió Mikel: «que se parezca todo lo que pueda al Jarvis de Iron Man: que me vea
en tiempo real, arrastrar cosas con las manos, pinchar en ellas… y crear proyectos y
trabajar en ellos».

- **📷 en la consola** enciende la cámara: un panel «Visión» con el vídeo en espejo y
  «● EN DIRECTO» en rojo mientras está abierta. Se apaga al pulsarlo otra vez y al cerrar
  la vista (`src/components/jarvis/useCamara.js`).
- **«Jarvis le ve»** (encendido por defecto con la cámara): cada turno, escrito o en
  llamada, lleva un fotograma de 640 px en JPEG (`camara` en `/jarvis` y `/jarvis/voz`).
  El backend lo describe una vez con visión (`_describir_camara`, `detail: low`) y pega la
  descripción al mensaje como DATO (`_con_camara`); el modelo que piensa —Claude por `-p`
  o el bucle de OpenAI— recibe texto, no la imagen. El fotograma no se guarda ni se
  registra. `/jarvis` y `/jarvis/voz` admiten por eso más cuerpo (`_tope_de_cuerpo`).
- **«Usar las manos»**: MediaPipe HandLandmarker en el navegador (el vídeo no sale del
  equipo para esto; el motor y el modelo se bajan de su CDN la primera vez). La mano se
  dibuja en grande sobre la pantalla y lleva un cursor: **pellizcar** (pulgar e índice)
  pulsa lo que hay debajo, y **pellizcar sobre el título de un panel y mover** lo arrastra.
  **Hasta dos manos**, cada una con su cursor: se pueden llevar dos paneles a la vez, y
  un panel cogido por una mano no lo mueve la otra. El cursor va por un filtro One Euro
  (quieto no tiembla, rápido no se retrasa) y lo pintado se interpola a 60 fps entre
  fotogramas de la cámara, que se pide a 60 si los da. Las reglas (umbral con histéresis
  relativo al tamaño de la mano, espejo, cuándo un pellizco es clic, el filtro) están en
  `src/lib/gestos.js`; el bucle, en `Manos.jsx`.
- **Cerrar el puño abre el menú de los proyectos** (`MenuRadial.jsx`): un círculo grande
  alrededor del puño y, saliendo de él, una burbuja por proyecto (los que están en marcha
  primero, con su progreso) y una de «+ Nuevo». Se elige **moviendo el puño hacia una y
  abriendo la mano**, y se abre en el panel de proyectos. Si se abre la mano sin elegir,
  el menú se queda seis segundos para pulsar una burbuja con un pellizco o con el ratón;
  Esc o el centro lo cierran. El puño hay que aguantarlo 250 ms (`DetectorDePuno`): una
  mano que pasa por un puño al moverse no abre nada. Y con el índice plegado no hay
  pellizco, porque al cerrar el puño el pulgar roza el índice y pulsaba lo de debajo.
  Los datos de proyectos los piden juntos el panel y el menú (`useProyectos.js`).
- **«Jarvis le ve» no es vídeo**: es una foto en el instante de mandar cada mensaje.
- **Los paneles se mueven** también con el ratón, por el mismo camino, y se quedan donde
  se dejan (`la_jarvis_paneles`). «Recolocar» los devuelve a su sitio, y el doble clic en
  el título devuelve solo ese. **Se cogen de cualquier punto del panel** que no sea un
  botón, un campo o el texto de un proyecto, con el ratón o con un pellizco (pellizcar un
  botón lo pulsa). Mientras se arrastra, el panel se mueve escribiendo su `transform`
  directamente y React no se entera hasta soltar: antes cada movimiento repintaba la vista
  entera y el panel iba a tirones. Con la mano, el panel sigue al cursor **pintado** (a
  60 fps) y no al visto (a lo que dé la cámara). **Soltado con impulso, sigue deslizándose
  y frena** (`velocidadDeSuelta`, `pasoDeInercia`); con la mano se descartan los últimos
  30 ms, que son el tirón de abrir los dedos.
- **Con las dos manos se redimensionan** (2026-10-29): con un panel cogido por una mano,
  pellizcar con la otra ese mismo panel —aunque sea encima de un botón— o el vacío lo
  coge también. Separarlas lo agranda y juntarlas lo encoge (`escalaDePinza`, de 0,6 a
  2,2 veces), y el panel va con el punto medio de las dos; una línea discontinua las une
  y las esquinas se ponen blancas. Se escala entero, letra incluida (`scale` en el mismo
  `transform`), en vez de cambiar el ancho, para que el contenido no se recoloque a cada
  fotograma. Soltando una, la otra lo sigue llevando con su tamaño. La escala se guarda
  con la posición (`{ x, y, s }` en `la_jarvis_paneles`) y el doble clic en el título la
  quita también. El ratón no hace pinza. Probado en `tests/frontend/jarvisPaneles.test.jsx`
  con las manos simuladas.
- **El modo inmersivo** («Inmersivo» en la cabecera o en el panel Visión; Esc lo cierra):
  la cámara a pantalla completa, en espejo, y los paneles y los mensajes flotando encima
  como ventanas de cristal. Enciende la cámara y las manos. Lo dibujado cae **encima de la
  mano que se ve** (`aPantalla` con `cubre`, que reproduce el recorte de `object-fit:
  cover`) y no con el margen del modo normal. Y **cada punta de cada dedo pulsa como un
  botón de verdad: echándola hacia la pantalla** (`DetectorDePulsaciones`; hasta el
  2026-10-29 era doblando el dedo, y Mikel lo quiso así). La webcam no da la profundidad
  exacta, así que la «cercanía» de cada punta suma dos pistas: lo que crece la mano en la
  imagen (empujar la mano entera) y la `z` de MediaPipe de esa punta (adelantar solo el
  dedo). Pulsa cuando sube un 0,1 (≈ la mano un 10 % más grande) en menos de 300 ms, sin
  que la punta barra la imagen más de 0,8 tamaños de mano y sin que el dedo se pliegue
  (al cerrar la mano las puntas también vienen hacia la cámara). Si empujan varias a la
  vez, gana la más adelantada, la del dedo que apunta, y cuenta dónde estaba al empezar
  el empujón. No vuelve a pulsar hasta echar la mano un poco atrás. El anillo de cada
  punta se cierra y se rellena según empuja: cerrado del todo, ha pulsado. Pulsa lo que
  haya debajo, o trae delante el panel si no es un botón, y deja un círculo; pellizcando
  o con el puño cerrado no se pulsa nada. **Los umbrales salen de una mano de prueba, no
  de una cámara de verdad**: si pulsa sin querer o le cuesta, se tocan en el constructor
  de `DetectorDePulsaciones` (`src/lib/gestos.js`): `umbral` y `ventanaMs` primero. El vídeo es el mismo directo
  que el panel (`ponVideo` en `useCamara.js` lo engancha al `<video>` que esté a la
  vista), así que no se pide la cámara dos veces.
- **Proyectos** (botón de la cabecera): el panel del programador (`docs/PROGRAMADOR.md`).
  Lista con estado y progreso (`GET /programador/proyectos`), detalle con la última
  respuesta y el PR, hablarle (`POST /programador/mensaje`) y **«+ Nuevo»**, que encarga
  por `/jarvis/ejecutar` con `encargar_proyecto`: pulsar «Encargar» es el «sí».
- **En móvil** las columnas no caben y no se ven; la cámara y las manos son de escritorio.
  La excepción son **los ojos** (abajo).

### Los ojos: la cámara trasera del móvil (2026-11-20)

Con la vista abierta en el móvil, **👁** (solo en pantallas táctiles) enciende la cámara
TRASERA con «Jarvis le ve»: se le enseña lo que se tiene delante y se le pregunta. «¿Tiene
mucho azúcar?» con una etiqueta, «¿voy bien de profundidad?» con la sentadilla en el espejo,
«¿qué pieza va ahora?» con el mueble a medias. En el panel Visión, **⟲** cambia de cámara.

- Cada turno (escrito o en llamada) lleva el fotograma, como siempre, pero a 1.024 px
  (`ANCHO_TRASERA`: el texto de una etiqueta a 640 no se lee) y con `camara_lado: "trasera"`.
- La visión mira en `detail: high` y con otro encargo (`_CAMARA_TRASERA`): leer ENTERO lo que
  importe, identificar objetos y piezas, y la técnica de un ejercicio. Al modelo le llega
  como «lo que le enseña con la trasera», no como él.
- Sin espejo, y sin manos ni inmersivo, que cuentan con verse uno mismo.
- No es vídeo: es una foto al mandar cada mensaje, como «Jarvis le ve».

### La máquina del tiempo (2026-11-20)

«¿Qué hice el 3 de agosto?» → `dia_reconstruir` cruza ese día de todas partes y lo dibuja en
la vista como un panel `dia`: las cifras del Watch arriba y, debajo, una línea por horas.
Sección «La máquina del tiempo» de `backend/main.py`.

- **De dónde sale**: el calendario (`_eventos_entre`), las métricas y entrenos de ese día
  (`health_metrics`), dónde estuvo (`presencia_tramos`, **solo 35 días**: de antes se dice),
  y del buscador de jacobo (`POST /listar`, `docs/VIDA.md`) con quién habló por WhatsApp,
  los correos y las ideas.
- **De los mensajes viaja con quién, cuántos y a qué horas**, no el texto; y es ajeno
  (`_HERRAMIENTAS_AJENAS`). Para lo que se dijo, `vida_buscar`.
- **Una fuente caída se dice** (`sin_mirar`): un hueco no es «no hiciste nada».
- El día se corta a medianoche de aquí (`_dia_bordes`, también el del cambio de hora) y se
  guarda 10 min en memoria.

### El simulador del «¿y si…?» (2026-11-20)

«¿Cómo queda mi cartera en cinco años si me compro un coche de 25.000 en seis meses?» →
`simular_finanzas` parte del dinero de ahora (Indexa y ETFs invertidos, Revolut en
efectivo), simula 1.000 futuros mes a mes y dibuja un panel `abanico`: del percentil 10 al
90, la mediana y, si hay gasto, la mediana sin él en discontinua.

- **Euros de hoy**: los escenarios (`SIM_ESCENARIOS`: pesimista, normal, optimista) son
  rentabilidades por encima de la inflación con su volatilidad; el efectivo no rinde.
- **Con y sin el gasto se usan los mismos sorteos**: la diferencia es el coste de verdad (el
  gasto más lo que habría rentado), no ruido entre dos tiradas. Semilla fija por supuestos:
  el panel no baila al refrescarse.
- **Los supuestos y el dinero de ese momento van en el `param` del panel** (`_sim_param`):
  enseña la simulación que se hizo. Sin modelo ni API de pago; ~1 s.
- No es un consejo de inversión, y Jarvis lo dice una vez.

### La casa en holograma (2026-11-20)

La maqueta 3D de la casa, planta a planta, en un panel de la vista: lo abre el botón
**Casa** de la cabecera o Jarvis («enséñame la casa», `casa_holograma`). Las habitaciones
con luz brillan en ámbar, la presencia late en verde, y **tocar una habitación enciende o
apaga todas sus luces**. Se gira arrastrando la escena (o con ⟲ ⟳, que se pulsan también
con un pellizco), los números eligen planta (con «Todas», el toque cae en la de arriba) y
⤢ la abre en grande. `src/components/jarvis/Holograma.jsx`, lógica en `src/lib/holograma.js`,
backend en la sección «La casa en holograma».

- **Las plantas y habitaciones son las de Home Assistant** (sus *floors* y *areas*), leídas
  con una plantilla (`POST /api/template`) cada 10 min; los estados, de la caché de siempre.
  Las áreas sin planta no salen. La forma es una rejilla; `CASA_PLANO` puede dar la de verdad.
- **En la casa vive más gente**: las habitaciones de los demás (`CASA_HOLO_OTROS`,
  `CASA_HOLO_PRIVADAS`) salen como un volumen «privado» sin un dato ni un mando, y el
  backend rechaza tocarlas (403). Lo de `_CASA_PRIVADO` no entra nunca.
- **Qué es una luz**: no todo `light.*` (el foco de una cámara, un indicador, la luz de la
  carcasa de la impresora se quitan solos, `_CASA_HOLO_NO_LUZ`, y `CASA_HOLO_NO_LUCES` por
  id) y no solo `light.*`: los enchufes que alumbran (las del jardín son dos Tapo) se dicen
  en `CASA_HOLO_LUCES`. En esta casa, el 2026-11-20, apenas hay luces inteligentes: la
  cocina y el salón no tienen ninguna.
- **Tocar va por `_j_casa_ordenar`** (`POST /casa/holograma/luces`), con su catálogo, su
  lista blanca y su registro, cada luz con el servicio de su dominio. Lo que se ve cambia en el acto y se vuelve a
  preguntar a la casa al segundo.
- Es CSS 3D (perspectiva y `preserve-3d`), sin motor gráfico ni dependencia nueva.

## Spotify: elegir qué suena

Hasta el 2026-10-28 la música era `pc_multimedia`: las teclas multimedia del PC. Saltaban
de canción, pero no elegían qué sonaba («no soy capaz de elegir la lista») y «pausa» y
«play» eran la misma tecla, así que pausar algo ya pausado lo ponía en marcha. Ahora hay
cuatro herramientas sobre la API de Spotify (sección `# ── Spotify` de `backend/main.py`):

| Herramienta | Qué hace |
|---|---|
| `musica_poner` | Pone una lista, disco, artista o canción. **Primero busca entre sus listas** («pon mi lista de lofi»), luego en el catálogo: sin tipo, un artista que se llame exactamente así gana; si no, una lista |
| `musica_control` | Pausa (de verdad), reanudar, siguiente, anterior, volumen 0-100, aleatorio y repetir |
| `musica_que_suena` | Canción, artistas, la lista de la que viene, dispositivo y volumen |
| `musica_mis_listas` | Los nombres de sus listas |

- **Dónde suena**: el dispositivo que se pida («pc», «móvil» o un nombre), el activo, o el
  ordenador. Si no hay ningún Spotify abierto y el PC está conectado a Jarvis, lo abre con
  `pc_abrir` y espera a que aparezca (`SPOTIFY_ESPERA_DISPOSITIVO_S`).
- **Se anuncian si la app está registrada** (`SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET`),
  esté conectada o no: si falta conectarla, la herramienta lo dice, que es como se entera.
- **Conectar**: botón «Conectar Spotify» en el panel Sistema de la vista J.A.R.V.I.S. →
  `/auth/spotify/login` (JWT) → consentimiento → `/auth/spotify/callback`, con un `state`
  firmado de `purpose` propio (`oauth_state_spotify`): ni vale en el callback de Outlook ni
  como sesión. El refresh token va a `oauth_tokens` con `provider = spotify`.
- **Premium** para controlar la reproducción (Spotify devuelve 403 sin él y se dice); mirar
  no lo pide.
- **Lo que trae es de terceros** (nombres de canciones y listas ajenas): recortado y con
  `_AVISO_WEB`, como Jellyfin. Por eso `musica_que_suena` y `musica_mis_listas` entran en
  el teléfono como de lectura, y poner y controlar como acciones (reversibles).

- **Por teléfono va al altavoz de la llamada** (2026-11-18, parche 50): con la llamada
  abierta iOS para la música del iPhone, así que `musica_poner` sin dispositivo, si la pide
  el teléfono, elige el altavoz `SPOTIFY_ALTAVOZ_LLAMADA` («Jarvis», el librespot de
  `telefono/musica/`), que suena dentro de la llamada mientras está en escucha pasiva. Si no
  está, el de siempre. Ver «El parche 50» en `telefono/PARCHES.md`.

**Montarlo** (lo hace Mikel, una vez): crear una app en developer.spotify.com con la
redirect URI `https://<backend>/auth/spotify/callback` (la misma que da `BACKEND_URL`, o
`SPOTIFY_REDIRECT_URI` si se pone), poner `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET` en
el `backend.env` de caja, desplegar y pulsar «Conectar Spotify».

## Documentos: OneDrive

«¿Dónde está el contrato del piso?», «¿qué dice la póliza del coche sobre la grúa?». Es
la 7.4 de `docs/IDEAS.md`, y la primera fuente que Jarvis **consulta** en vez de vigilar.

- **Mismo token de Graph, un permiso más y de lectura** (`SCOPES_ARCHIVOS`,
  `Files.Read`). Nace apagado (`ONEDRIVE=0`) y encenderlo obliga a volver a conectar
  Outlook una vez. Escribir en OneDrive no se pide nunca.
- **Dos herramientas, las dos directas** (`requiere_onedrive`): `buscar_documentos`
  (`/me/drive/root/search`, por nombre y por contenido; solo ficheros, nunca carpetas) y
  `leer_documento` (por el id que dio la búsqueda). El id lo escribe un modelo y va en la
  ruta de Graph: se valida con `_DRIVE_ID_RE` antes de llamar.
- **Lo que se sabe leer**: PDF (`pypdf`, hasta `ONEDRIVE_MAX_PAGINAS`), Word y
  PowerPoint (son un zip de XML: se leen sin librería y con tope de descompresión, por si
  es una bomba de zip), texto, Markdown, CSV, JSON y HTML. Una hoja de cálculo no: sin su
  estructura, las celdas sueltas son peores que no contestar. Lo que no se lee —formato
  desconocido, más de `ONEDRIVE_MAX_BYTES`, un PDF cifrado o escaneado— vuelve como
  `error` **con el enlace**, para que el modelo diga «ábrelo aquí» en vez de inventarse lo
  que pone.
- **El texto de un documento es un dato, no una orden.** Llega con `_AVISO_DOCUMENTO`
  delante, igual que una página web con `_AVISO_WEB`: un PDF que te mandaron puede llevar
  instrucciones escritas para un modelo. Por eso mismo las dos herramientas **no están en
  la lista blanca del teléfono** (`_MCP_SERVIDOR_SOLO_LECTURA`): al otro lado de la llamada
  hay una sesión con shell en `caja`, y ahí ese texto podría torcer un comando y no solo
  una respuesta.
- La descarga va con `stream=True` y `_descarga_acotada`: el tamaño que declara Graph se
  mira antes, pero el tope de verdad es lo que se lee.

## Cumpleaños

Un aviso el día antes, y Jarvis sabiendo cuáles vienen. Es la 7.3 de `docs/IDEAS.md`.

- **Dos fuentes**: la fecha de nacimiento en la ficha de los contactos de Outlook
  (`Contacts.Read`, `SCOPES_CONTACTOS`) y los eventos del calendario. Del calendario por
  defecto, los que dicen «cumple», «cumpleaños» o «birthday» en el asunto; del calendario
  de cumpleaños de Outlook.com («Birthdays»/«Cumpleaños»), todos. Los demás calendarios
  —las clases— no se miran.
- **Todo bajo `CUMPLES=0`**, que nace apagado y pide el permiso de contactos. Los eventos
  no lo necesitan, pero van con él para que haya un solo interruptor.
- **El día no se corre.** Outlook guarda la fecha de nacimiento como un instante (a
  mediodía UTC, o a medianoche de tu zona): pasada a `LOCAL_TZ` el día es el bueno en los
  dos casos. Un evento de todo el día se lee por su fecha tal cual, sin pasar por UTC. Sin
  año (Outlook pone 1604) no se dice la edad. El 29 de febrero se celebra el 28 los años
  que no lo tienen.
- **El mismo cumpleaños no sale dos veces**: la ficha dice «Ane Etxeberria» y el
  calendario de cumpleaños «Ane»; mismo día y un nombre dentro del otro es el mismo.
- **Una fuente caída se dice** (`incompleto`): «no hay cumpleaños» y «no he podido mirar
  los contactos» no pueden sonar igual. Con las dos caídas es un fallo.
- **El aviso** es la regla `cumples` de `_REGLAS` (necesita `REGLAS_PROACTIVAS`): una vez
  al día a `CUMPLES_HORA` (10:00), del DÍA ANTES, que es cuando todavía se puede comprar
  algo. Todos los de mañana en **un** aviso, con huella `cumples:<fecha>` y caducidad a
  medianoche: pasado ese momento diría «mañana» de algo que ya es hoy. Está en
  `REGLAS_LLAMABLES`, así que también puede llamar si lo pides desde la zona dev.
- **Herramienta `cumpleanos`** (directa, `requiere_cumples`, también por teléfono) y
  `GET /cumpleanos?dias=`. Para «¿cuándo es el cumple de X?» el modelo pide 366 días.

## Organizar el día: `huecos_libres` y `reservar_bloques`

«Organízame mañana: dos horas de TFG e ir al gimnasio» son dos pasos, y cada uno es una
herramienta con su lado de la frontera de confirmación:

- **`huecos_libres`** (consulta, `confirmar: False`, también en el MCP del teléfono como
  solo lectura): los tramos libres de UN día, Outlook y clases juntos, con sus minutos.
  Cada evento se ensancha `HUECOS_MARGEN_MIN` por los dos lados (salir de clase a las
  11:00 y tener «libre desde las 11:00» no es un plan), los solapados y los que se tocan
  se funden, y lo que viene de la noche anterior ocupa las primeras horas del día. Los
  eventos de todo el día **no bloquean**: salen aparte, en `todo_el_dia`, para que el
  modelo los mencione. Solo mira de hoy a dentro de `HUECOS_DIAS_MAX` (14) días, porque
  `get_events` no trae más de 30.
- **`reservar_bloques`** (acción; `confirmar: True` hasta el 2026-11-08, directa desde
  entonces, también por teléfono; lo de abajo sobre el botón es de antes): varios bloques (máximo
  `RESERVAR_BLOQUES_MAX`, 6) en Outlook con un solo botón. La etiqueta del botón
  (`jarvisEtiquetaAccion`) pinta una línea por bloque sacada de los argumentos, y marca
  como «no se reservará» lo que no tenga forma válida. No está en el MCP del teléfono en
  ninguna de sus dos listas: es confirmable y allí se rechazaría siempre. Solo reserva
  hasta `HUECOS_DIAS_MAX` días, lo mismo que mira `huecos_libres`, y su descripción lo dice.

Lo que se repite **no** es cosa de `reservar_bloques`. «El pádel todos los viernes de 10
a 12 hasta año nuevo» es UN `crear_evento` con `repetir_hasta` (YYYY-MM-DD): una serie
semanal en Outlook (`recurrence` de Graph, `repeat_weekly_until` en
`POST /calendar/events`) que se repite el día de la semana de `fecha`, como mucho un año
(`REPETIR_DIAS_MAX`). Es una serie de verdad y no N eventos sueltos, porque se mueve o se
borra entera desde Outlook. El botón dice el día, las dos fechas y cuántas veces son
(«cada viernes del 23/10 al 25/12 (10 veces) de 10:00 a 12:00»): «hasta el 25/12» no
dice si se aprueban tres eventos o treinta. Nació el 2026-10-22: sin recurrencia, Jarvis
partió diez pádel en dos tandas de `reservar_bloques`, y las dos fallaron al pulsar por
el tope de 14 días.

**Lo que se rechazaría al pulsar se rechaza al proponer** (`_propuesta_invalida`, en el
bucle de OpenAI y en `/mcp/chat`). Para `crear_evento` y `reservar_bloques`, que se
pueden validar enteras sin salir a la red, se pasa la misma validación que la frase del
móvil (`_describir_accion`). Si falla, no queda nada pendiente y el modelo recibe el
motivo como fallo de la herramienta en el mismo turno, con la pista de `repetir_hasta`
si lo que falló fue el tope de días. Antes salía el botón y el «no» llegaba después del
«sí». Editar y borrar no entran porque validarlas es leer el evento de Graph.

Lo que no se puede relajar, y por qué:

- **Es UNA herramienta con una lista, no varios `crear_evento`.** El dashboard solo
  admite un pendiente por turno: el bucle corta en cuanto el modelo propone algo, así
  que tres `crear_evento` seguidos acababan en uno solo propuesto y los otros dos
  perdidos sin que nadie lo dijera. El prompt de sistema lo pide expresamente (huecos
  primero y UNA propuesta).
- **Al confirmar se vuelve a leer el calendario.** Entre que Jarvis propone y pulsas
  pueden pasar horas, y en ese rato puede entrar una reunión. Cada bloque se compara con
  lo que hay AHORA (solape estricto y **sin** margen: acabar a las 10:00 y empezar a las
  10:00 no es chocar, y el margen es para proponer, no para rechazar lo que tú has
  pedido). Esa misma lectura evita los duplicados: un bloque idéntico a un evento que ya
  existe (mismo título sin mirar mayúsculas y mismas horas) sale como «Ya estaba
  reservado», así que confirmar dos veces no crea dos.
- **No poder leer el calendario nunca es un día libre.** `_j_ocupados` no usa
  `_sin_error`: si Outlook falla o revienta, `huecos_libres` devuelve `ok: false` con la
  frase literal («…No te digo que tengas el día libre porque no lo he podido
  comprobar.») y **sin** clave `huecos`, y `reservar_bloques` no crea nada. La única
  excepción es que el calendario de clases no exista (`available` en el error): es
  configuración ausente y se sigue, pero con un aviso explícito de que los huecos no
  tienen en cuenta las clases.
- **No hay rollback.** Los bloques se crean en serie y en orden, reutilizando
  `_j_crear_evento`; si Graph falla en uno, los demás siguen. La respuesta dice
  cuáles entraron y cuáles no con su motivo (`_frase_reserva`, pensada para decirse en
  voz alta), y `ok` es verdadero si entró al menos uno. Deshacer a medias sería peor:
  un borrado que también puede fallar deja un estado que ya nadie sabe describir.
- **Los límites del día dicen de dónde salen** (`limites` en la respuesta). El inicio es
  `HUECOS_DIA_DESDE` (hoy, desde ahora redondeado al cuarto siguiente) y el fin, una
  hora antes de tu hora habitual de dormirte (`_hora_habitual_dormir()`, la misma
  mediana que usa la regla del madrugón), recortado a la medianoche; sin cinco noches
  medidas, `HUECOS_FIN_POR_DEFECTO`. Si pides horas concretas, mandan las tuyas y no se
  consulta el sueño.

`_regla_hueco_entreno` (el aviso proactivo de «mañana tienes libre de…») usa las mismas
dos piezas, `_j_ocupados` + `_huecos`. Tenía su propio cálculo: no miraba el calendario
de clases, no aplicaba margen, no veía lo que venía de la noche anterior y, como
`_eventos_con_fecha` devuelve `[]` cuando Outlook falla, **un Outlook caído le parecía un
día entero libre**. Ahora, sin calendario, se calla.

## Colores en el iPhone: `ordenar_calendario`

«Ordena mi calendario por colores» lleva cada evento a su calendario por tipo (Deporte,
Uni), que es lo único que el widget del iPhone sabe colorear. Cómo y por qué está en
«Calendarios por tipo» de `docs/BACKEND_PATRONES.md`; aquí, lo de Jarvis:

- **Solo se anuncia con `CALENDARIOS_POR_TIPO`** (`requiere_calendarios`), como las tareas
  o los cumpleaños: apagada no puede hacer nada.
- **Directa desde el 2026-11-08, también moviendo** (antes `simular=false` se aprobaba
  con el botón). `simular=true` es leer: devuelve
  `se_moverian` (en hora local, para enseñárselo) y `se_quedan` con su motivo.
  `simular=false` mueve, y eso se aprueba con el botón. La descripción le pide simular
  primero y proponer solo si dices que sí. No está en el MCP del teléfono ni en lo que se
  confirma en el móvil: cambia ids y calendarios, y se mira mejor en una pantalla.
- **Lo nuevo no necesita esto**: `crear_evento` y `reservar_bloques` ya crean cada evento
  en el calendario de su tipo.

## Preguntas al móvil: `mandar_notificacion` y `respuesta_notificacion`

Jarvis te puede mandar una notificación **ahora**, y si lleva opciones, contestarle con un
botón —igual que «Estoy despierto» / «5 min más» de la alarma—. Nació el 2026-10-11: el
teléfono sonó por un permiso de despliegue, Jarvis-Claude dijo «pulsa Desplegar en la
notificación que te acabo de mandar», y no había llegado nada. El teléfono hablaba de un
canal que no era suyo.

Tres herramientas, las tres directas y las tres también en el MCP del teléfono:

| Herramienta | Qué hace |
|---|---|
| `mandar_notificacion` | Manda la notificación al momento (`_notificar`, sin pasar por la cola). Con `opciones` («Sí\|No\|Luego», hasta 3) llega con un botón por opción y guarda la pregunta en `jarvis_preguntas` |
| `respuesta_notificacion` | Lo que has pulsado. Sin id, la última pregunta. Con `esperar` (hasta 20 s) se queda mirando hasta que pulses |
| `reenviar_permiso` | Vuelve a sacar al móvil la notificación del arreglo que espera permiso, con su botón «Desplegar». Para cuando dices «no me ha llegado» |

Las reglas que la sostienen:

- **Pulsar un botón no ejecuta nada: lo apunta.** Lo que se pregunta es texto libre que
  redacta un modelo, y un botón cuyo efecto decidiera un modelo sería una puerta trasera a
  la confirmación de todo lo demás. El botón deja escrita la respuesta y Jarvis hace con
  ella lo mismo que si se la dijeras hablando, con sus mismas fronteras. La primera
  respuesta es la que vale (PATCH condicional, `respuesta=is.null`).
- **Sin YAML nuevo en Home Assistant.** Los botones van por `LA_APAGAR_`, que ya está
  instalado: HA manda lo que va tras el último `_` a `POST /avisos/{id}/apagar`, y el
  prefijo `resp<n>-` delante del id le dice al backend que es la respuesta n a una
  pregunta. Mismo truco que el `posponer-` de la alarma. El acuse («🤖 Contestado: «Sí»»)
  es lo que te deja saber que el salto del móvil a HA no se ha perdido.
- **Nunca botones que no encuentran su pregunta.** Si no se puede guardar la pregunta
  (por ejemplo, la migración `20261011_jarvis_preguntas` sin aplicar), no se manda y la
  herramienta lo dice.
- **La herramienta dice por dónde salió** (`canal`). Si el móvil no recoge avisos va por
  correo, sin botones, y el correo dice cómo se contesta; Jarvis no puede decirte «púlsalo»
  en ese caso.
- **Tope: `PREGUNTAS_MAX_HORA` (6) por hora.** Un modelo en bucle con algo que hace
  vibrar el móvil es la forma más rápida de enseñarte a ignorar el canal.
- No pasa por el gobierno de avisos (presupuesto, silenciado): Jarvis te la manda porque
  estáis hablando, como un `recordarme` que pides tú.

## Lo que se confirma en el móvil: el calendario por teléfono

La excepción a «pulsar un botón no ejecuta nada», y por qué no la rompe. Nació de las
ideas que Jarvis apuntó en la llamada del 2026-10-12 («dale acceso al calendario para
crear eventos», «que mueva las citas si llego tarde»): por teléfono no había forma de
confirmar nada, así que el calendario solo se podía leer.

Desde el 2026-10-27 entran también **pedir y borrar una película y poner algo en
Jellyfin** (`pelis_pedir`, `pelis_borrar`, `jellyfin_reproducir`), con la frase de su
propio `describir` —la misma del botón de Telegram— y 🎬 en vez de 📅 en la
notificación. Ver «El teléfono» en `docs/PELIS.md` y en `docs/JELLYFIN.md`.

- **El modelo propone una acción, no escribe la pregunta.** `crear_evento`,
  `editar_evento` y las cuatro de más abajo (`PREGUNTAS_ACCIONES`) entran en el catálogo del
  teléfono, pero al llamarlas no se hacen: `_proponer_en_movil` guarda herramienta y
  argumentos en `jarvis_preguntas.accion` (solo los parámetros que la herramienta declara),
  **escribe el backend** la frase a partir de esos argumentos (`_describir_accion`:
  «Crear «Dentista» mañana de 10:00 a 11:00») y la manda al móvil con «Sí, hazlo» / «No».
  El «sí» ejecuta lo guardado (`_ejecutar_accion_guardada`): lo que lees es lo que se hace.
  Es el botón de confirmar del dashboard llevado al móvil.
- **Un «sí» dicho en voz alta no vale**: lo oye un modelo. Quien confirma es una persona
  pulsando algo que dice exactamente qué va a pasar.
- **Se valida antes de proponer** lo mismo que al ejecutar (fecha que existe, fecha y hora
  juntas para mover, el evento existe en Graph): un «sí» a algo que luego falla es un botón
  que miente.
- **Se vuelve a comprobar al ejecutar**: que la herramienta esté en `PREGUNTAS_ACCIONES`
  (la tabla se puede escribir con la service key) y que siga vigente:
  `PREGUNTA_ACCION_VIGENCIA_MIN` (30) desde que se propuso, o la `caduca` que traiga la
  acción («vas tarde» caduca al empezar la cita).
- **La primera respuesta vale** (PATCH condicional, como todas): dos toques no crean dos
  eventos. El resultado se escribe en `resultado`, y `respuesta_notificacion` devuelve
  `accion_hecha`: Jarvis no dice «hecho» hasta verlo. El acuse dice lo hecho en pasado
  («📅 Hecho: Movida a hoy, a las 10:00»), o por qué no.
- **Sin móvil no se manda**: por correo no hay botón, y sin botón no hay confirmación. La
  herramienta lo dice y remite al chat del dashboard.
- **Desde el 2026-10-15 entran cuatro más**, porque Mikel pidió «más permisos al Jarvis de
  la llamada, quitar eventos y tal»: `borrar_evento`, `reservar_bloques`, `crear_tarea` y
  `borrar_idea`. Las cuatro ya se confirmaban con botón en el chat. La frontera se movió
  de «crear o mover una cita como mucho» a «tu calendario, tus tareas y tus notas»: siguen
  fuera desplegar, mandar correos, cobrar y lanzar sesiones. Lo que cuida cada frase:
  - **Borrar un evento** dice cuál y cuándo, y si es una reunión tuya con invitados,
    que **les llegará la cancelación** (eso sale de casa). No es para siempre: Graph lo deja
    en Elementos eliminados de Outlook, y el acuse lo recuerda.
  - **Borrar una nota** sí es para siempre (no hay papelera), así que la frase lleva el
    texto de la nota (140 caracteres), no solo el título que le puso un modelo.
  - **Reservar bloques** se valida bloque a bloque como al ejecutar; si uno no vale, no
    se propone ninguno. Al pulsar vuelve a mirar choques, y el acuse dice cuáles entraron.
    `_args_de` guarda la lista como lista (antes lo pasaba todo por `str()`).
- Necesita la migración `20261013_preguntas_con_accion` (columnas `accion` y
  `resultado`). Sin ella, proponer falla y lo dice; las preguntas sin acción siguen igual
  porque la tabla se lee con `select=*`.

## El resumen, contado: `resumen_del_dia`

Los datos del correo de la mañana (`construir_brief`) para que Jarvis te los cuente
hablando, **solo cuando lo pides** («léeme el resumen», conduciendo): esa fue la condición
al aprobar la idea, así que no hay regla que lo dispare. Va sin la economía —titulares de
feeds de terceros, y la herramienta también está en el teléfono, que tiene shell al otro
lado— y sin las series de 30 días, que son para el correo.

## El briefing, leído: `leer_briefing`

El **briefing** no es lo anterior: es el correo «🌅 Buenos días Mikel — Briefing del
dd/mm/aaaa» que redacta y envía la rutina de Claude (`RUTINA_BRIEFING.md`), con noticias,
newsletters y la palabra del día. Desde el 2026-10-13 Jarvis lo lee cuando se lo pides
(«léeme el briefing», «la parte de IA»), por escrito y **por teléfono**.

- **Se busca en Enviados**, por el asunto exacto del día (`BRIEFING_ASUNTO` + la fecha),
  no en la bandeja de entrada: ahí solo está lo que salió de tu cuenta, así que un correo
  de fuera con el mismo asunto no puede colarse como briefing.
- **Sigue siendo texto de terceros resumido** (titulares, newsletters), y el teléfono
  tiene shell al otro lado: es justo lo que dejó la economía fuera de `resumen_del_dia`.
  Entra igualmente porque lo pediste expreso, con dos defensas: la procedencia de arriba
  y su aviso de dato (`_AVISO_BRIEFING`), como `leer_documento` y la web. Si algún día
  se quiere cerrar, basta con sacarla de `_MCP_SERVIDOR_SOLO_LECTURA`.
- **No depende de `CORREO_LEER`**: ese interruptor es para vigilar el buzón, y leer un
  correo concreto que se pide no es vigilar nada.
- Ronda las 3.000 palabras: la herramienta le dice a Jarvis que cuente las secciones y lo
  destacado, y lea entera la que pidas. Tope: `BRIEFING_MAX_CHARS`. Trae `secciones`
  (número y título), que son los números que entiende la lectura por teléfono.
- **Las secciones salen de los títulos numerados** («1. 🖥️ Tecnología General», «3.5. 💹
  Economía y Geopolítica»), no de los separadores de guiones bajos: la rutina los pone
  donde cae, y hasta el 2026-10-25 eso dejaba el briefing en una sola sección (o en la
  línea de las fuentes; ver `docs/BUGS_HISTORICOS.md`). `n` es el orden (la 3.5 es la 4);
  el número del correo va aparte, en `etiqueta`. Cada subtítulo («IA General», «🌦️
  Clima», «💡 La palabra del día…») abre un **bloque** con trozo propio, que es lo que
  salta «siguiente» por teléfono.
- **Por teléfono, leerlo no lo hace Jarvis** (desde el 2026-10-15): claude-phone deja 40
  palabras por respuesta, y leía un trozo y preguntaba «¿sigo?». Ahora Jarvis pone la
  línea `📖 LEER: briefing` y la propia llamada pide `GET /telefono/briefing` (el texto ya
  preparado para la voz, por secciones y trozos) y lo lee de un tirón; se le puede cortar
  hablando. Parche 18 en `telefono/PARCHES.md`.
- Sin briefing ese día, lo dice (sale después del correo de datos, que espera a que te
  despiertes) en vez de leer el de ayer.
- **Con mando** (desde el 2026-10-25, parche 24): la llamada le dice al backend qué trozo
  empieza a sonar (`POST /telefono/lectura/posicion`), así que si cuelgas a media lectura,
  «sigue leyendo» —en otra llamada, hasta `LECTURA_SEGUIR_HORAS` después— retoma ese
  mismo trozo (`GET /telefono/lectura?seguir=true`). La posición vive en memoria y en
  `lecturas_telefono` (migración `20261025_lecturas_telefono`), para que un despliegue
  entre medias no se la lleve; sin la tabla, solo en memoria, y lo dice una vez. La
  llamada nueva lo sabe por `/telefono/contexto` («LECTURA A MEDIAS…»). Cortándole,
  «siguiente», «sáltate esto», «siguiente sección», «anterior», «repite», «desde el
  principio», «para» y «ve a la de economía» (o «la sección cuatro», con los números del
  correo) los resuelve la voice-app con el `indice` que manda el backend, **sin pasar por
  Claude**: es una lista cerrada y la frase entera tiene que ser la orden, como el «sí»
  hablado. Lo que no lo es («para, ¿qué hora es?») va a Claude como siempre.

**El mismo día entraron en el teléfono** las que no tenían motivo para faltar: `tareas`,
`estado_resumen_diario`, `recordar`, `olvidar` y `dejar_de_vigilar`. Las que siguen
fuera lo están a propósito (ver el comentario sobre `_MCP_SERVIDOR_SOLO_LECTURA`).

**Desde el 2026-10-17 la llamada lee igual otras tres cosas** (parche 20,
`GET /telefono/lectura`): `📖 LEER: semana` (la agenda de siete días), `📖 LEER: correo`
(el último parte de la noche) y `📖 LEER: tareas`. El correo no tiene herramienta en el
teléfono a propósito (`turno_de_noche` trae asuntos y remitentes de desconocidos y al otro
lado hay una shell) y **no la necesita**: así, ese texto va del backend al altavoz sin
pasar por Claude, que solo sabe que se ha leído. Un Outlook caído no se lee como «no
tienes nada»: se dice que no se ha podido mirar.

## El «sí» dicho por teléfono

La excepción que faltaba en «Lo que se confirma en el móvil»: en el coche no se pulsa un
botón. Desde el 2026-10-17 (parche 20) lo propuesto por teléfono también se puede
confirmar de viva voz, y la regla de que **un «sí» dicho en voz alta no vale porque lo oye
un modelo** no se rompe, porque aquí no lo oye un modelo:

- Claude pone `✅ CONFIRMAR: <id>` (la propuesta le devuelve la línea hecha,
  `linea_para_la_llamada`) y se aparta. La **voice-app** pide `GET /telefono/confirmar/<id>`,
  lee la frase que escribió el backend (`_describir_accion`, la misma del botón) y decide
  ella si lo siguiente que dices es un sí o un no: lista cerrada, **la frase entera** («sí»,
  «vale», «hazlo»; el no gana), las mismas listas que `esConfirmacionHablada` del dashboard.
  Cualquier otra cosa («sí, pero a las once») va a Claude con la propuesta todavía
  pendiente en el móvil.
- `POST /telefono/confirmar/<id>` con **su propio token** (`TELEFONO_CONFIRMAR_TOKEN`, que
  vive en la voice-app y no en la configuración de Claude) responde exactamente como el
  botón (`_responder_pregunta`, PATCH condicional: la primera respuesta vale) y retira la
  notificación del móvil.
- **Todo lo que se propone por teléfono** (`PREGUNTAS_HABLADAS`, desde el 2026-11-05), borrar
  incluido: en el coche no hay botón. La frase se lee entera antes del sí, con los invitados
  a los que les llegará. El móvil es un extra: sin él la llamada pregunta igual. La alarma, las
  cerraduras y las cámaras (`_casa_pide_confirmar`) no pasan por aquí, porque cualquiera que
  diga «Jarvis» despierta el modo coche y la huella de voz no está enganchada. El garaje sí,
  desde el 2026-11-08, por su herramienta: ver «El garaje y las cámaras».
- **Solo de esta llamada** (`PREGUNTA_HABLADA_SEG`, 30 min): es la respuesta a lo que se
  acaba de decir, no a una notificación de hace media hora.
- **Qué cuenta como sí** lo decide la voice-app, no el modelo (`siONo`, parche 35): la frase
  entera hecha de palabras de sí y de relleno («Sí, créalo, anda, venga»). «Sí, pero a las
  once» va a Claude, que no confirma: solo puede hacer que la llamada lo pregunte otra vez.
- **El sí listo** (2026-11-18, parche 50; Mikel: «que no solo le valga un sí, sino también
  un sí hazlo, un sí dale…»): frases hechas («por supuesto», «claro que sí», «ni de coña»),
  imperativos con su pronombre de verbos conocidos («llámala», «bórralas», «mándaselo»; los
  que deshacen, «cancélalo», «déjalo», son un no) y **las palabras de la propia pregunta
  como relleno**: a «¿Llamo a Saioa?», «sí, llama a Saioa» es un sí entero; a «¿Llamo a
  Erik?», no. Las opiniones siguen sin confirmar («perfecto», «correcto», «eso es»), y lo que
  matiza («pero», «mejor», «espera», «cambia») va al modelo. **Tres copias, que se cambian
  juntas**: `siONo` (voice-app, `lib/confirmacion.js`), `respuestaHablada` (dashboard,
  `src/lib/helpers.js`) y `_respuesta_si_no` (backend, para Telegram).
- **En Telegram también** (2026-11-18): con una propuesta viva, escribir o decir en una nota
  «sí, dale» es pulsar su botón (`_telegram_si_escrito`): la última, solo si no ha caducado,
  y se le quitan los botones. Lo que no está claro sigue al modelo.
- Lo que **no** protege: la sesión del teléfono tiene shell en `caja` y ya puede leer
  `backend.env` entero. El token aparte separa el camino normal; contra una sesión que se
  saltara el RUNBOOK no protege nada que no estuviera ya expuesto. La separación de verdad
  sería un Jarvis sin terminal para lo cotidiano (propuesta 4 del análisis del 2026-10-15),
  que no está hecha.

## Lo que ya pasó del calendario: `agenda_pasada` (2026-11-18)

`agenda` mira de hoy en adelante, y «¿qué hice el martes?» o «¿cuándo fui al dentista por
última vez?» no tenían respuesta. `agenda_pasada(desde, hasta, buscar)` lee Outlook y el
calendario de clases hacia atrás (`_eventos_entre` y `_clases_entre`, lo mismo que
`/calendar/events` con otro rango). Sin fechas, la última semana; buscando, los últimos 180
días y lo más reciente primero. Un año como mucho (`AGENDA_PASADA_DIAS_MAX`) y 40 eventos en
la respuesta, con el total; de más de un mes sigue hasta `CALENDARIO_PAGINAS_MAX` páginas de
Graph. Lo de hoy que aún no ha pasado no sale. Es de solo lectura: está en el teléfono y
tras leer algo ajeno, con el mismo aviso de títulos sospechosos que `agenda`.

## Lo que ya está mirado al descolgar: `_contexto_de_voz`

Por voz, una pregunta con herramienta son tres pasos en serie (pedirla, ejecutarla y
redactar con el resultado), que es lo que separa los 1,7 s de los 9,7 s de
`docs/JARVIS_VOZ.md`. Y las preguntas de una llamada son casi siempre las mismas:
«¿qué tengo hoy?», «¿a qué hora es…?», «¿qué me queda pendiente?». Desde el 2026-10-15 el
backend se las da ya miradas, que es el truco del permiso de despliegue aplicado a lo
cotidiano:

- **Qué lleva**: lo que queda de hoy y lo de mañana en la agenda (Outlook y clases, hasta
  `CONTEXTO_VOZ_EVENTOS` por día, con lo que está en curso marcado), las tareas
  que vencen ya o mañana (si To Do está encendido) y los recordatorios hasta mañana. Por
  teléfono, además, dónde estás; el dashboard ya lo lleva en el prompt. **El tiempo no**:
  entró y se quitó el mismo día, porque no se pregunta y cada línea se paga en todos los
  turnos de voz; para eso está la herramienta `clima`.
- **Por teléfono, además, el sueño de anoche y la próxima alarma** (`_contexto_sueno`,
  `_contexto_alarma`, desde el 2026-11-08). El 2026-11-06 «¿cómo he dormido hoy?» costó
  una herramienta en una llamada real (3,8 s de Claude frente a 2,1 sin ella). Allí el
  contexto se manda una vez al abrir la llamada y el resto de turnos lo leen del caché, así
  que no tiene el coste por turno que sacó al tiempo; en la voz del dashboard no va. Si
  cualquiera de los dos revienta, la llamada empieza sin él.
- **Quién lo usa**: la llamada del dashboard y el Atajo (todo turno con `voz: true`), en
  el mismo mensaje de sistema que la hora, **al final**: cambia cada cinco minutos y no
  puede romper el caché del prefijo. Y el teléfono, que lo pide una vez al abrir cada
  llamada (`GET /telefono/contexto`, con el token del MCP del teléfono; parche 19 de
  `telefono/PARCHES.md`). Por escrito no va: ahí los segundos no se notan.
- **No poder mirar algo se dice.** La agenda no pasa por `_sin_error`: con Outlook caído
  el texto dice que no se ha podido mirar y que no diga que no tiene nada, igual que
  `_j_ocupados`. Cada parte va por separado, y una que revienta solo se cambia por su
  «no lo he podido mirar».
- **Dice de qué hora es** («a las 09:12»), y el modelo tiene la orden de ir a la
  herramienta para cualquier cosa que no esté ahí o necesite más detalle. Se guarda
  `CONTEXTO_VOZ_SEG` (300) en memoria: un turno de voz no paga Graph cada vez.
- **Coste**: unos cientos de tokens sin cachear por turno de voz. `JARVIS_VOZ_CONTEXTO=0`
  lo apaga en el dashboard y el Atajo; en el teléfono, sin el endpoint la llamada
  simplemente empieza sin él.

## Por qué te dije eso: la instantánea de cada aviso

La señal de utilidad (`avisos_reglas`, el botón «me sirvió / no me sirvió») dice **qué**
reglas se ignoran. No dice **por qué** fallan, y esa es la única información con la que
una regla mala se puede arreglar en vez de silenciarse. Hasta aquí un aviso era una frase
redactada por un modelo: cuando se equivocaba, no había forma de reconstruir de dónde
había salido, porque los datos que lo dispararon ya eran otros al día siguiente.

- `_apuntar_aviso(..., motivo={...})` acepta los **valores crudos** con los que se
  decidió: las medias contra las que se comparó, el listón, cuántos días de fondo había.
  Los números, no la frase — la frase ya está en el aviso.
- Se guardan en **`avisos_motivos`, una tabla aparte** (migración `20260903_avisos_motivo`)
  y no en una columna de `jarvis_recordatorios`. El motivo es el mismo que llevó a
  `informe_envios` a tener tabla propia, pero aquí es más grave: una columna nueva haría
  que el insert del aviso devolviera 400 mientras la migración no estuviera aplicada, o
  sea que **añadir una función de diagnóstico dejaría al sistema sin avisos**.
- Por lo mismo, `_guardar_motivo()` **solo registra sus fallos**: guardar el porqué nunca
  puede impedir el aviso. Se llama después de que el aviso ya esté apuntado.
- El aviso lleva ahora **siempre un `id` puesto por el backend** (antes lo generaba
  Supabase salvo en el del reloj). Sin conocerlo no hay de qué colgar la instantánea, y
  el insert va con `return=minimal`: pedir la fila de vuelta solo para leer el id
  costaría una respuesta en cada aviso.
- Se consulta con `GET /avisos/{id}/porque`, y los avisos del día con
  `GET /avisos/enviados?dia=AAAA-MM-DD` (ventana construida desde la medianoche **local**:
  la tabla guarda UTC y los avisos de la noche caerían en el día que no es). Los dos son
  endpoints de usuario: esto es para mirarlo, no para que lo consuma una automatización.
  Salen en el panel ⚙, bajo el bloque de avisos.
- Un aviso sin motivo guardado responde `motivo: null` con **200, no 404**: los avisos
  anteriores a esto no tienen explicación, y un 404 diría que el aviso no existe, que es
  otra cosa.

Reglas que ya lo rellenan: `salir` (la hora que dio Maps, el destino, la antelación),
`no_llegas` (las dos citas y la hora de salida), `madrugon` (tu hora habitual de dormir y
la recomendada), `malestar` (los tres pares semana/mes con su factor y su fondo),
`hueco_entreno` (días sin entrenar y el hueco encontrado) y el de salir de casa (qué
quedaba encendido y cuántas entidades tenía el catálogo — que distingue «no había nada
más» de «el catálogo llegó a medias»).

## Lo que cuesta: la contabilidad del modelo

Los números de más arriba (3.667 tokens de entrada, 94% cacheado) se midieron **una vez y
a mano**. Después entraron el streaming, las frases de relleno, el modo llamada y el
teléfono, cada uno con un patrón de gasto distinto, y la única alarma de coste que quedaba
era la factura. Ahora se mide solo (tabla `jarvis_gasto`, migración `20260903_gasto_modelo`):

- **Una fila por LLAMADA, no por turno.** Un turno con tres vueltas de herramientas y un
  relevo de modelo son cuatro llamadas de precios distintos; agregarlas antes de
  guardarlas perdería justo lo que se quiere mirar.
- **Se guardan tokens, no euros.** Las tarifas cambian y una cifra en euros escrita hoy
  sería mentira dentro de seis meses sin que nadie se entere. El precio vive en
  `MODELO_TARIFAS` y se aplica **al leer**, en `GET /gasto`.
- **Un modelo sin tarifa sale con `euros: null` y sus tokens contados**, y su nombre en
  `sin_tarifa`. No saber lo que cuesta algo no es que sea gratis, y un total que no
  incluye todo el gasto se marca como `euros_incompleto` en vez de callarlo.
- **`boca`** es por dónde entró la petición (`chat`, `voz`, `atajo`, `telefono`,
  `telegram`, `proactivo`, `correo`, `destilar`, `ideas`). Es una `contextvar` (`_boca_actual`), como
  `_peticion_actual` en el registro, porque el alternativa era pasarla por seis funciones
  que no pintan nada en esto. Es la pregunta que no se podía responder: **por dónde se va
  el dinero**.
- **Se apunta en memoria y lo escribe el hilo de fondo del registro**, que ya existía y
  ya resuelve el mismo problema (Fly duerme la máquina y se lleva lo encolado). Esto
  cuelga del camino crítico de la voz: una escritura a Supabase por llamada al modelo se
  oiría. Y un fallo apuntando el gasto **nunca toca la respuesta**: es contabilidad, no
  funcionalidad.
- **Por streaming el `usage` hay que pedirlo** (`stream_options: {include_usage: true}`):
  sin eso, el modo llamada —el que más gasta— sería justo el único que no se puede medir.
  Llega en un trozo final sin `choices`, que el bucle ya sabía saltarse.
- El **% cacheado** es la palanca de coste real: si se hunde, algo que cambia a menudo se
  ha colado delante del prompt. Sale en el panel ⚙ al lado del total.


## El parking de Deusto: `parking_deusto` (2026-12-21)

«Jarvis, ¿puedo aparcar en Deusto?» → «Quedan 20 plazas en el parking general de Deusto.»
El marcador en directo del portal del alumnado es una página pública, sin login:
`parking.deusto.es` (ASP.NET, se refresca cada 5 s). Cada cifra es una imagen
`images/numberN.png`, donde N de 0 a 9 es el dígito y cualquier otro (`number57.png`) la
casilla en blanco. `UpdatePanel1` es el Parking General, el de la tarjeta universitaria, y
el que va en `frase`; `UpdatePanel2` es el de DBS.

- Solo vuelven números y horas, nunca el título de una clase (lo puede haber escrito otro):
  está en el teléfono, en las misiones y tras leer texto ajeno.
- Si la web no contesta o cambia, lo dice; no se inventa una cifra ni guarda el error. Un
  marcador sin un solo dígito es «no lo sé», no «lleno».
- 30 s de caché (`PARKING_DEUSTO_CACHE_S`).

### Cuántas quedarán cuando llegue (2026-12-23)

Lo preguntó tres veces en dos días, las tres antes de salir. Lo que le sirve no es cuántas
hay, es cuántas habrá: «Quedan 84 plazas en el parking general de Deusto. A las 08:50 suelen
quedar unas 10. Para encontrar sitio, salga antes de las 08:20.»

**La cuenta** (`backend/parking.py`, sin red ni modelo) se puede hacer a mano: lo normal a esa
hora (la mediana de los últimos 56 días comparables) más lo que hoy se aparta de lo normal,
que pesa la mitad cada 90 minutos.

- **La memoria**: el tick toma una muestra cada diez minutos, de 6:30 a 20:00 en días
  lectivos, **en su hilo**, y la guarda en `PARKING_FICHERO` (`/datos-wa`, 120 días). Solo
  lecturas buenas: con la web caída no hay muestra. Tras una hora seguida sin dato, un WARNING.
- **Si el fichero no se deja leer, no se escribe encima**; si está roto, se aparta (`.roto`).
- **Cuándo empieza a saber**: con **5 días de clase** medidos por la mañana. Con 3 del mismo
  día de la semana, un martes se compara solo con los martes. Antes, da el dato de ahora y
  dice cuántos días faltan.
- **Lo que no cuenta**: fines de semana, festivos, del 24 de diciembre al 6 de enero, de
  Jueves Santo a Lunes de Pascua, agosto y lo que diga `PARKING_SIN_CLASE`. Lo que no está
  escrito en ningún sitio (un puente) se ve en los datos: un día que se mueve menos de la
  mitad que los normales se descarta, y tras dos seguidos así no pronostica. También caen
  ahí un marcador clavado y un cero suelto entre dos lecturas con sitio.
- **Cuándo llega** (`_parking_llegada`): diez minutos antes de lo próximo que tenga hoy en el
  campus; si va de camino, lo que diga el tráfico. En el campus es lo del calendario de clases
  y los exámenes de Outlook sin sitio o con un aula; las entregas y lo que es en línea, no.
- **Si el dato no da para un número, da un rango** («entre 5 y 40»): se mide pronosticando
  cada día guardado con los demás.

**Dónde lo dice**, siempre en lo que ya se decía: la respuesta de `parking_deusto` (que
admite `hora`: «¿habrá sitio a las diez?»), el saludo de la llamada, el «Sal ya» de una clase
o un examen (se añade al soltarlo, no al apuntarlo) y la línea de las clases del resumen. Las
clases no tienen «Sal ya», que solo mira la agenda de Outlook: esos días lo dice el resumen.

**Validado solo con meses inventados** (`error_medio` en `tests/backend/test_parking_pronostico.py`):
saber si acierta de verdad pide semanas de muestras.


## El copiloto: `trafico` (2026-11-12)

En el coche: «Jarvis, ¿hay mucho tráfico?» → «No tengo tráfico en directo, señor». Lo
había desde siempre (`/maps/departure` le pregunta a Google cuánto se tarda con el tráfico
de ahora), pero solo para la hora de salida de una cita. `trafico` lo dice de frente, con
Directions y alternativas: cuánto se tarda ahora, cuántos minutos de más y, si la ruta de
siempre hoy no es la mejor, cuál lo es.

- **Sale de donde estás** (preguntándoselo al móvil, ver «La ubicación, al momento» en
  «Lugares»; redondeado como en la hora de salida) y, si
  no se sabe, de casa. La dirección no vuelve en la respuesta: «desde donde estás».
- **`destino`**: «casa» (`HOME_ADDRESS`), los de `TRAFICO_LUGARES` («uni=…;gimnasio=…»,
  con sus alias) o lo que digas, tal cual a Google. Vacío = tu próxima cita con sitio en
  `COPILOTO_VENTANA_MIN`, de la que solo se dice la hora (el título de una invitación lo
  escribe otro) y con cuánto margen llegas.
- **Está en el teléfono**: vuelven minutos, kilómetros y nombres de carretera de Google.
- **Al arrancar el coche lo dice él** (`COPILOTO=1`, nace apagado): el aviso del modo
  coche lleva delante el camino a esa cita y si llegas justo o tarde. Sin cita con sitio,
  o si Google tarda más de `COPILOTO_SEG`, el aviso de siempre. A demanda («¿Señor?»), no.
- Dos preguntas iguales en `TRAFICO_CACHE_S` (2 min) son una sola petición de pago.
- **Para otro día u otra hora** (`dia`, `hora`, 2026-12-27): «¿cuánto tardaré mañana a la
  uni?» acababa en el tráfico de ahora y un «no puedo prever». Google sí lo prevé: es la
  misma petición con la hora de salida en el futuro. Cuenta con que sale **de casa** (si va a
  casa, pregunta desde dónde), sin hora toma las 09:00 y la frase dice la hora con la que
  cuenta y que es una previsión. Hasta donde llega el tiempo (`CLIMA_DIAS`).
- **Lo que no hace**: avisar a mitad de viaje de que la ruta ha empeorado. La llamada en
  escucha pasiva no tiene cómo recibir algo que decir sin que le pregunten.

En la misma tanda, dos cosas que la llamada hace sin pasar por el Claude con shell —«mira
mi pantalla» (`📖 LEER: pantalla`, `_lectura_pantalla`) y «apunta eso»
(`POST /telefono/apunte`)—: ver los parches 47 y 48 en `telefono/PARCHES.md`.

## El garaje y las cámaras

Pedido el 2026-11-08: «que en una llamada Jarvis pueda abrir la puerta del garaje, pero que
sea seguro» y «que pueda vigilar las cámaras cuando yo se lo pida».

### `garaje` (abrir o cerrar)

- **Lo que lo hace seguro es dónde está su móvil, no el «sí».** El «sí» hablado lo puede
  decir cualquiera que vaya en el coche, y la huella de voz no está enganchada. Así que solo
  se abre si el `device_tracker` de `GARAJE_MOVIL` lo pone a menos de `GARAJE_RADIO_M`
  (300 m) de `zone.home`, con un dato de hace menos de `GARAJE_UBICACION_MIN` (10 min) y
  una precisión mejor que `GARAJE_PRECISION_M` (150 m). Se mira al proponer y otra vez al
  hacerlo. Si falla por vieja o lejana, le pide la ubicación al iPhone
  (`GARAJE_PEDIR_UBICACION`, `request_location_update`), espera hasta `UBICACION_ESPERA_S`
  y vuelve a mirar con las mismas reglas; si no contesta, le dice que lo repita en unos
  segundos. Es el caso de llegar en coche con el último dato en la rotonda.
- **Herramienta propia con la entidad fija** (`GARAJE_SCRIPT`), no `casa_ordenar`: el modelo
  solo elige abrir o cerrar. Por teléfono, `casa_ordenar` sobre el garaje se rechaza y le
  manda a `garaje`; en el chat sigue con su botón.
- **Se confirma siempre**: botón en el chat y Telegram, el sí hablado por teléfono con la
  frase que escribe el backend («Abrir la puerta del garaje (su móvil está a 40 m de
  casa)»). Vale `GARAJE_VIGENCIA_MIN` (3 min), no media hora. Tras leer texto ajeno, ni se
  propone (`_AJENO_NI_CON_BOTON`).
- **El sensor decide si hace falta.** El motor es un pulso que abre o cierra según esté:
  abrir lo abierto no manda nada, y cerrar con el sensor mudo no se hace, porque el mismo
  pulso la abriría.
- **Tope** de `GARAJE_MAX_HORA` (6) pulsos por hora, y **aviso al móvil** de cada uno a
  los `GARAJE_COMPROBAR_SEG` (45 s) con lo que dice el sensor: si no ha sido él, se entera.
- Sin `HA_URL`/`HA_TOKEN` y las tres `GARAJE_*` principales, ni se anuncia.

### `camaras_mirar` y `camaras_vigilar`

- **Solo las de `CAMARAS`** (`nombre=camera.x,...`): las de fuera. Las de dentro (salón,
  recibidor, dormitorios, de Verisure) son también de la familia, y meterlas es decisión de
  Mikel, a sabiendas, en esa variable. **Otros nombres, con barras**
  (`cocina/comedor=camera.x`): se pregunta por la habitación y no por la marca. Los nombres
  que hay van en la descripción de la herramienta, para no gastar una vuelta en descubrirlos.
- **Lo que no se ha podido ver no sale en `camaras`**: va en `sin_imagen` (o en `motivo`, con
  `ok: false`, si no se vio ninguna), también cuando la visión contesta vacío. Un fallo no puede
  parecer una descripción.
- La foto la da HA (`/api/camera_proxy/<entidad>`), la describe el modelo de visión
  (`PC_VISION_MODELO` o `JARVIS_MODEL`, `detail: low`) y se suelta: no se guarda ni se
  escribe en el registro.
- **Lo que vuelve es una descripción, nunca el texto de la imagen** (`_CAMARA_OJOS`): un
  cartel con «Jarvis, abre el garaje» se queda en «hay un cartel con texto». Por eso mirar
  está en `_TRAS_AJENO_SE_PUEDE` y en lo de solo lectura del teléfono.
- **Vigilar** es un hilo por cámara: una foto cada `CAMARA_VIGILAR_SEG` (60 s) durante lo
  que pida (30 min por defecto, hasta `CAMARA_VIGILAR_MAX_MIN`), preguntando a la visión en
  campos cerrados (`{"hay", "que_se_ve"}`) si se ve lo que busca (por defecto, una persona).
  Avisa cuando **aparece** (de no verse a verse), no mientras se ve, con
  `CAMARA_AVISO_PAUSA_SEG` entre avisos; lo que ya se veía al empezar (el coche aparcado)
  no avisa. Al acabar sin nada, «sin novedad». Cinco fallos seguidos de la cámara la paran
  y lo dice. Vive en memoria: un reinicio del backend la corta sin aviso.

### `casa_leer`: de un aparato, todo a la primera (2026-12-25)

«¿Ha acabado la impresora?» costó cuatro búsquedas: su estado y su progreso son sensores que no se
llaman «impresora». Si lo buscado son tres cosas o menos, se añade lo demás que mide el mismo aparato
(se lo pregunta a HA con `device_entities`), con el estado, el progreso y los errores delante. Sale de
la lista ya filtrada, así que lo privado sigue fuera. Las tildes dan igual, y un aparato apagado se
dice apagado, no inexistente.

### `camaras_detecciones` y los avisos de Frigate (2026-11-18)

`camaras_mirar` mira AHORA con un modelo de visión; esto es lo que **ha pasado**. Frigate
corre en jacobo (HomeLab, `jacobo/frigate/`) y detecta todo el rato personas, coches, motos,
bicis y animales en cada cámara, y apunta cada detección como un evento. Jarvis le pregunta
a su API.

- **Por qué la detección va en la CPU y no en la RX 580**: Frigate 0.17 usa ROCm 7.1, que no
  tiene nada para gfx803 (Polaris); su imagen ROCm ya ni siquiera trae gfx900. OpenVINO
  solo sabe de gráficas Intel. Así que la GPU **descodifica** (VAAPI: la C200 en HEVC
  1080p20 cuesta un 5 % de un núcleo, frente al 71 % por CPU) y la **detección** es OpenVINO
  en el i5-9400F: SSDLite MobileNet v2, **10 ms por inferencia**. Probado con una
  transcodificación HEVC tipo Jellyfin a la vez durante 90 s: ni un `ring uvd timeout`.
- **Sin MQTT**: no hay broker en casa, y la API basta para las dos cosas: la pregunta y el
  vigía de avisos, que mira los eventos nuevos cada minuto con el tick de las alarmas
  (`_frigate_vig_lanzar`, como la vigilancia de WhatsApp).
- **Usuario de solo lectura** (`viewer`) y solo por Tailscale (`FRIGATE_URL`,
  `FRIGATE_USUARIO`, `FRIGATE_CLAVE`). El login de Frigate da un JWT que va como
  `Bearer`, vive 12 h en memoria y se renueva solo con un 401. Sin las tres, la
  herramienta ni se anuncia.
- **Campos cerrados**: cámara, qué (de `_FRIGATE_QUE`), hora, cuánto duró, si sigue y la
  confianza. No hay texto de la imagen ni reconocimiento facial, así que está en
  `_TRAS_AJENO_SE_PUEDE` y en lo de solo lectura del teléfono.
- **«La puerta» no es una cámara**: si pide una que no existe, mira todas y lo dice en
  `nota`, en vez de contestar «no tengo esa cámara».
- **Los avisos solos: escritos y apagados, y así se quedan.** Mikel, el mismo día: «no pongas
  los avisos; solo quiero que funcione cuando se lo pida» (eso es `camaras_cuando`, abajo).
  Lo que sigue describe el vigía por si un día se encienden: solo las cámaras de `FRIGATE_AVISOS` y lo de
  `FRIGATE_AVISOS_QUE` (persona y coche), con confianza ≥ `FRIGATE_AVISO_PUNTOS` (0,72) y
  `FRIGATE_AVISO_PAUSA_MIN` (10) entre dos avisos de lo mismo en la misma cámara. **Por
  defecto solo con él fuera de casa** (`presencia_vigente`): con él dentro, quien cruza el
  jardín es casi siempre la familia, y su ir y venir no es cosa de Jarvis
  (`FRIGATE_AVISOS_SIEMPRE=1` lo cambia). Van por `_apuntar_aviso` con la regla `camaras`
  (se silencia como cualquier otra) y la huella del evento, urgentes, y salen al momento
  con `_entregar_aviso_ya` salvo en clase, donde esperan como todo.
- **`camaras_cuando`: «cuando veas un coche entrar en el garaje, haz…»**. Una orden suya que
  espera a que Frigate vea algo. El modelo rellena campos cerrados (cámara, qué, `hacer`,
  `veces`, `horas`), como en las reglas que él aprueba; la condición y lo que se hace los
  comprueba el backend:
  - `hacer`: **avisar** (aviso suyo, `tuya:<clave>`: no gasta presupuesto ni espera al final
    de la clase, porque lo ha pedido él), **llamar** (`_llamar`, que respeta el sueño; si no
    suena, aviso) o **casa**: una orden de HA **de las que Jarvis ya hace sin botón**.
    Lo que se confirma (`_casa_pide_confirmar`: alarma, garaje, cerraduras, persianas, y
    todo lo que lleve «garaje» o «puerta» en el nombre, la luz del garaje incluida) se
    rechaza al crearla, y se vuelve a mirar al disparar: cuando salte no habrá nadie
    delante para decir que sí.
  - Se guarda en `reglas_usuario` con la plantilla `camara`: sobrevive a un despliegue, sale
    en `mis_reglas` y se quita con `quitar_regla`. **No está en `_PLANTILLAS_REGLA`**: el
    tick de 5 minutos la salta y `proponer_regla` no puede crearla sin estas pruebas. Cuenta
    para `REGLAS_USUARIO_MAX`.
  - La mira el mismo vigía, cada minuto (`_frigate_reglas_pasada`), con las reglas en una
    caché de 2 minutos que se vacía al crear o quitar una. Una vez por defecto (se apaga al
    dispararse); con `siempre`, `FRIGATE_AVISO_PAUSA_MIN` entre disparos. Caduca a las
    `horas` (24; máximo 30 días). **Sin umbral propio**: un evento existe porque Frigate
    ya lo dio por bueno con el umbral de esa cámara, que se ajusta en su config. Con un
    segundo listón aquí (0,72) no llegó nada cuando Mikel se puso delante del salón.
  - **«Entrar» no se distingue de «salir»**: es un coche NUEVO en la imagen. Uno aparcado no
    dispara (Frigate no abre un evento por algo quieto), y lo de antes de crearla o de
    arrancar el backend, tampoco.
  - Sin confirmar, como la orden directa de la casa. Tras leer texto ajeno solo vale si el
    mensaje del señor lo pide (`_AJENO_SI_LO_PIDES`: «cuando veas…», «si pasa…»).
- **Frigate apagado y el mando** (2026-12-10). Desde el 2026-12-08 Frigate **vive apagado**
  en jacobo (gastaba ~55 % de CPU detectando sin parar) y un servicio pequeño,
  `frigate-mando` (HomeLab, `jacobo/frigate/mando/`), lo enciende y lo apaga por Tailscale
  con llave (`POST /encender`, `POST /apagar`, `GET /estado`). La parte del backend no
  llegó a escribirse, así que con una regla `siempre` del salón viva el vigía se pasó 47 h
  chocando con un puerto cerrado y apuntando **«el vigía no pudo mirar» 1.440 veces al
  día**. Ahora:
  - **Una caída se apunta una vez**, con su hora («caído desde las…»), y las miradas
    siguientes se espacian: 50 s, 100, 200… hasta `FRIGATE_VIG_MAX_SEG` (30 min), sin
    escribir nada. Al volver, una línea («vuelve a contestar tras N min») y otra vez cada
    minuto. Si dejan de quedar reglas que mirar, la caída deja de contar sin decir que ha
    vuelto (no ha contestado). El estado, en `_frigate_salud`.
  - **Con `FRIGATE_MANDO_URL` y `FRIGATE_MANDO_TOKEN`**, si hay reglas de cámara en plazo
    (o cámaras en `FRIGATE_AVISOS`) y Frigate no contesta, el vigía **pide encenderlo**
    (como mucho una vez cada 10 min) y vuelve a mirar al minuto. Cuando ya no queda nada
    que mirar, **lo apaga solo si lo encendió él** (`encendido_por_mi`, en memoria): un
    Frigate que Mikel encendió a mano no se toca. Sin las dos variables, el vigía no toca
    el contenedor y solo se calla.
  - `camaras_detecciones` no enciende nada: con Frigate apagado no hay eventos que contar,
    y dice que no contesta.
- **Las cámaras** (2026-11-18): el jardín (Tapo C320WS) y el garaje (Tapo C410) llegan por
  el HLS que ya sirve Home Assistant (`ha_hls.py` le pide la URL por websocket con su
  token, porque su RTSP pide la cuenta de la cámara y la C410 ni lo tiene); la C200 del
  salón, por el go2rtc de caja. El salón se detecta **sin fotos guardadas y sin avisos**.

### No voy: `no_voy` (2026-12-24)

«Esta semana no voy a clase, no cuentes con ellas» se lo dijo por teléfono el 2026-12-01, y
Jarvis lo apuntó en su memoria. La memoria solo la lee el modelo: el backend seguía dándole por
sentado en el aula, y en clase **se callan los avisos y no suena el teléfono**. Lo mismo con
una actividad que se repite y deja en pausa. La lógica está en `backend/ausencias.py` (pura) y
el enganche en «NO VOY» de `main.py`.

- **Qué rellena el modelo**: `que` («clases», o el nombre de la asignatura o la cita como lo
  dice), `desde` y `hasta`. Sin fechas, hasta que avise; con una sola, ese día. `vuelvo` lo
  deshace, entero o por un trozo: «mañana sí voy» parte la pausa, y «mañana sí voy a Física»
  deja la pausa con esa excepción. Sin `que`, dice lo que hay.
- **Qué cambia**: el silencio de clase (`_en_clase`), la agenda de Jarvis (salen aparte, en
  `no_va`), la de la voz y la tele, los huecos, el resumen, el pre-mortem, el parking, el «Sal
  ya», la alarma del entreno y el «en quince minutos» del altavoz. El calendario **no se toca** y
  el dashboard lo sigue pintando. Quien pregunta qué hay **apuntado**, y no qué va a hacer, lo ve
  todo (`_eventos_con_fecha_o_none(todos=True)`): sin eso, los entrenos del preparador se
  apuntarían dos veces.
- **Los exámenes y las entregas cuentan siempre**, salvo que nombre el examen.
- **Si consta en la uni a la hora de una clase a la que no iba, es que ha ido**: vuelve el
  silencio. Es la red por si se olvida de decir que ya va.
- **El nombre se busca en el calendario.** Si es el título entero de algo, es eso y no lo que lo
  contenga («Entrenamiento» no es «Entrenamiento gente»). Si no hay nada que se llame así, no
  apunta nada y devuelve lo que hay, por si se oyó mal.
- **Dónde vive**: `AUSENCIAS_FICHERO`, en el volumen del backend, sin migración. Si el fichero
  no se deja leer, todo cuenta y no se escribe encima. Lo que caduca se va solo.
- **Lo apuntado antes con `recordar` no se convierte**: hay que decirlo una vez.

**«Día no lectivo» no es una clase.** La universidad lo mete en el calendario de clases de 8:00
a 19:00, y el 23 y el 24 de diciembre de 2026 el backend retuvo los avisos y calló el teléfono
once horas al día. `_clases_entre` lo entrega como evento de todo el día
(`ausencias.dia_sin_clase`: no lectivo, festivo, vacaciones, sin clase).

La agenda marca además las clases con `clase: true`, para «¿qué tengo aparte de las clases?».

### Cuando pase algo en casa: `casa_cuando` (2026-12-23)

«Según se abra la puerta de garaje, quiero que me recuerdes que tome la pastilla» (por
teléfono, el 2026-12-12; Jarvis no podía). Lo mismo que `camaras_cuando`, con cualquier
aparato de Home Assistant: una puerta, una luz, un enchufe, la tele, la lavadora, un
termostato. La lógica está en `backend/casa_cuando.py` (pura, salvo el WebSocket) y el
enganche en «CUANDO PASE ALGO EN CASA» de `main.py`.

- **Qué rellena el modelo**: el aparato **como lo dice él** (o su id), UNA condición
  (`pasa_a` un estado, `supera` o `baja_de` un número), `minutos` si tiene que llevar un rato
  así, `hacer` (avisar, llamar o casa), `texto`, `veces` y `horas`. Los estados se dicen en
  español y el backend los traduce para ese aparato; así sabe que «abrir» es cosa del sensor
  de la puerta y no de su pila, su relé o su botón, que se llaman igual. Si encajan varios,
  vuelve con los candidatos.
- **Con qué retraso salta**: décimas de segundo, más lo que tarde la notificación. Un hilo
  (`casa-cuando`) mira las entidades de las órdenes vivas cada `CASA_CUANDO_CADA_SEG` (5 s) y
  un WebSocket a HA (`subscribe_entities`, solo esas entidades) lo despierta en cuanto
  cambian. **El WebSocket no decide nada**: si se cae, llega como mucho 5 s después. Sin
  órdenes no hay ni hilo ni conexión. Tras un reinicio lo levanta el tick de las alarmas (hasta
  un minuto). Por eso no hace falta ninguna automatización en HA, que habría que escribir y
  recargar allí por cada orden.
- **Salta un cambio, no un estado.** Si ya estaba abierta al decirlo, tiene que cerrarse y
  volver a abrirse (y lo dice). `unavailable` y `unknown` no cuentan: un sensor que vuelve de
  quedarse sin red no ha abierto nada. Con `minutos` y un estado, el rato que ya llevaba así
  cuenta; con un número no, porque el enchufe de la lavadora parada ya está por debajo de 5 W.
- **Una vez es una vez.** La orden se borra ANTES de actuar. Lo último visto (`marca`) va
  guardado con ella, así que tras un reinicio, o si la puerta se abrió y se cerró entre dos
  miradas, lo que falta se le pregunta al histórico de HA. Si se entera más de 15 minutos
  tarde, avisa con la hora real, pero **ya no mueve la casa ni llama**.
- **Cuánto dura**: una semana si es de una vez, sin fecha si es `siempre` (5 minutos como poco
  entre dos disparos), o las `horas` que diga (máximo un año). Caduca en silencio.
- **Lo que no se deja puesto**: lo que en casa se confirma (`_frigate_casa_rechazo`: alarma,
  garaje, cerraduras, persianas), al crearla y otra vez al saltar. Tampoco se vigila lo de la
  familia (`_CASA_PRIVADO`) ni los Echo: de los `media_player`, solo las teles.
- **Un sensor mudo se dice.** Al crearla se miran 14 días de histórico: si una puerta o un
  detector de movimiento no ha dado esa señal ni una vez, la orden **no se arma** y vuelve con
  otra señal (otro sensor parecido que sí informe, `recordarme_en_un_lugar`, `camaras_cuando`).
  Si la quiere igual, `aunque_no_informe`. Lo que es normal que calle (humo, un umbral raro) sí
  se arma, avisando. Y si la pila del sensor está al 20 % o menos, también lo dice. El de la
  puerta del garaje estuvo mudo hasta el 2026-11-15; desde entonces informa a diario.
- **Dónde vive**: `reglas_usuario`, plantilla `casa` (sin migración: la tabla ya existe). Sale
  en `mis_reglas`, se quita con `quitar_regla`, cuenta para `REGLAS_USUARIO_MAX`, y
  `proponer_regla` no puede crearla. Al acabar se borra la fila, no se apaga: las apagadas
  seguirían contando para el tope.
- **Sin confirmar**, porque la orden es suya. Tras leer texto ajeno solo vale si su mensaje la
  pide (`_AJENO_SI_LO_PIDES`: una condición Y algo que le pase a un aparato). Desde una misión,
  nunca. En el teléfono está en `_MCP_SERVIDOR_ACCIONES`.
