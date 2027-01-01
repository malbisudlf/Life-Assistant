<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

## Backend: referencia de endpoints

`backend/main.py` es un FastAPI monolítico. Auth: **JWT** = `Depends(verify_token)`,
**agente** = `verify_agente` (AGENT_TOKEN o JWT), **servicio** = token dedicado.

Un endpoint nuevo va a esta tabla el mismo día: `tests/backend/test_documentacion.py`
falla si alguna ruta de `main.py` no aparece en este fichero.

| Ruta | Auth | Descripción |
|---|---|---|
| `GET /` | — | `status`, `version` (el SHA desplegado: lo que se mira para saber si un despliegue ha entrado), `instancia` y `arrancado` (distinguen dos procesos que sirven el mismo commit, ver «Gemelos»). No dice nada de Graph |
| `POST /auth/password` | — | Contraseña → JWT. Rate limiting global (`429` + `Retry-After`) |
| `GET /auth/login` | JWT | Devuelve la `auth_url` del flujo OAuth de Microsoft Graph, con `state` firmado |
| `GET /auth/callback` | `state` | Callback OAuth de Microsoft (lo llama Microsoft, verifica el `state`) |
| `GET /calendar/events` | JWT | Eventos de los próximos 30 días (Graph): del calendario por defecto y de todos los demás menos el de clases (desde el 2026-11-22; antes, solo Deporte y Uni con `CALENDARIOS_POR_TIPO`). Cada uno con su `tipo` (`deporte`, `uni`, `otro`). Extrae `alud_url` del cuerpo HTML. Si falla responde 200 con `{error}`, y con `reconectar: true` solo cuando se arregla reconectando Outlook (sin token o 401/403 de Graph): una caída de Graph no lo lleva |
| `POST /calendar/events` | JWT | Crea evento en Outlook — `subject`, `start`, `end` (ISO sin zona, se asume `TIMEZONE`), `location?`, `is_all_day?`, `calendar_id?`, `repeat_weekly_until?` (YYYY-MM-DD: una serie semanal el mismo día de la semana que `start`, hasta ese día incluido). Sin `calendar_id` y con `CALENDARIOS_POR_TIPO`, va al calendario de su tipo |
| `PATCH /calendar/events/{event_id}` | JWT | Edita un evento — mismos campos salvo `calendar_id` (no se puede mover de calendario); solo manda los campos presentes en el body |
| `DELETE /calendar/events/{event_id}` | JWT | Borra un evento. Un 404 de Graph cuenta como borrado: para quien borra, "no existe" y "ya no existe" son lo mismo |
| `GET /calendar/classes` | JWT | Eventos del calendario de clases (`CLASSES_CALENDAR`) — 60 días, máx. 200. Cada uno con su `tipo` (`clase`, o `uni` si es una entrega o un examen) |
| `GET /calendar/calendars` | JWT | Lista de calendarios disponibles |
| `POST /maps/departure` | JWT | Hora de salida (Google Maps Distance Matrix). `mode: "driving"` (con tráfico) o `"walking"`. Responde `duration_text`, `distance_text`, `departure_time`, `departure_iso` y `origen` (`dispositivo` si vino `origin`, `presencia` si se usó la ubicación de HA, `casa` si se cayó a `HOME_ADDRESS`). Las respuestas correctas se cachean 10 min (ver `docs/BACKEND_PATRONES.md`) |
| `GET /weather` | JWT | Clima (Open-Meteo). `?lat&lon` opcionales; si no, `WEATHER_LAT/LON` |
| `GET /ideas` | JWT | Lista de ideas |
| `POST /ideas/audio` | JWT | Audio → Whisper → GPT-4o-mini → Supabase. Rate limit por IP (llamada de pago) |
| `POST /ideas/text` | JWT | Texto escrito → GPT-4o-mini → Supabase (mismo procesado, sin transcripción) |
| `DELETE /ideas/{idea_id}` | JWT | Elimina una idea |
| `GET /export` | JWT | Exportación de datos |
| `GET/POST /clothing`, `DELETE /clothing/{item_id}` | JWT | Widget **temporal** de conteo de ropa (ver `docs/FRONTEND.md`) |
| `GET/POST /libros`, `PATCH/DELETE /libros/{libro_id}` | JWT | Widget de libros leídos: una fila por lectura con `empezado`/`terminado` (el PATCH con `null` borra la fecha) |
| `GET /widgets` | JWT | Los widgets que se ha hecho esta persona y sus colores, con una `version` que solo cambia si cambia lo que se pinta. Ver `docs/WIDGETS.md` |
| `PUT /widgets/{clave}/datos` | JWT | `{datos}`: lo que un widget propio recuerda de sí mismo, hasta 20.000 caracteres |
| `GET /libros/buscar?q=` | JWT | Sugerencias de título: tus libros + Open Library (sin clave). Con límite por IP; si Open Library cae, solo los tuyos |
| `GET /ha/events/soon` | servicio | Próximos eventos para las notificaciones de Alexa |
| `POST /ha/presencia` | servicio | HA empuja dónde estás (zona, `en_casa`, lat/lon). Acumula la serie diaria `time_at_home` y los tramos, y procesa las llegadas y salidas de los lugares (casa, gimnasio, uni; ver «Lugares» en `docs/JARVIS.md`). Devuelve también el `lugar` |
| `POST /ha/entidades` | servicio | HA empuja el catálogo de la casa (id, nombre, estado). Sin él Jarvis no sabe qué dispositivos hay |
| `GET /ha/ordenes-pending` | servicio | HA sondea y ejecuta lo que salga. Devuelve y **vacía** la cola; descarta lo que lleve más de `CASA_ORDEN_TTL` esperando |
| `GET /ha/avisos-pending` | servicio | HA sondea y los manda a la app del móvil. Devuelve y **vacía** la cola; sondearlo es lo que declara vivo el canal |
| `GET /avisos/estado` | JWT | Por dónde salen los avisos (móvil o correo) y cuánto hace que HA los recogió |
| `POST /avisos/probar` | JWT | Manda un aviso de prueba por el canal que toque |
| `POST /avisos/reglas/{regla}/reactivar` | JWT | Devuelve la voz a una regla que se silenció sola por acumular votos de «no útil» (pone su contador a cero) |
| `POST /avisos/reglas/{regla}/llamar` | JWT | `{"llamar": bool}`: que esa regla, además de avisar, llame por teléfono. Solo las de `REGLAS_LLAMABLES`; el resto, 404 |
| `POST /avisos/{aviso_id}/util` | servicio o JWT | La respuesta a los botones útil / no útil de la notificación |
| `POST /avisos/{aviso_id}/apagar` | servicio o JWT | El botón `LA_APAGAR_` del móvil, que hace lo que toque según la regla del aviso. En `al_salir` («Apagar»): encola el apagado de las entidades que llevaba ese aviso. En `pc_encendido` («Suspender»): encola la suspensión del PC (`_pedir_al_pc`, como `POST /suspend-pc`) y responde `{ok, suspendido: true}`. Las dos cuentan como «útil». Otra regla → 422; aviso inexistente → 404. Con el id prefijado `resp<n>-` es la respuesta n a una pregunta de Jarvis (`mandar_notificacion`): la apunta en `jarvis_preguntas` (la primera vale), acusa recibo y responde `{ok, hecho, respuesta}`; pregunta inexistente → 404, opción que no tiene → 422. Si la pregunta lleva `accion` (crear o mover un evento, ver «Lo que se confirma en el móvil» en `docs/JARVIS.md`), `resp1` la ejecuta y añade `resultado`. En `vas_tarde` («Moverla»): mueve la cita lo que decía el aviso, guardado en `jarvis_preguntas` con el mismo id |
| `POST /revision/hallazgos` | servicio (`REVISION_TOKEN`) | El workflow avisa de que la revisión nocturna abrió un issue: apunta la decisión y encola el aviso con botones |
| `POST /revision/{aviso_id}/accion` | servicio o JWT | La respuesta a esos botones: `arreglar` lanza la sesión que lo arregla, `nada` lo descarta. Sirve a los **tres** orígenes de `revision_hallazgos` (`issue`, `ci`, `vigilante`); el del vigilante manda una instrucción propia con los errores concretos y la orden de NO mergear |
| `POST /averia` | servicio (`REVISION_TOKEN`) | El workflow avisa de que el CI se ha roto en `main`: lanza la sesión que lo arregla, sin preguntar y sin avisar |
| `POST /revision/pr-listo` | servicio (`REVISION_TOKEN`) | El workflow avisa de que el CI ha puesto en verde el PR del arreglo: deja el aviso con botones y llama por teléfono |
| `GET /despliegue/pendiente` | JWT | Qué despliegue espera permiso, para que la pantalla de llamada sepa qué anunciar al descolgar. Solo lee |
| `POST /despliegue/{aviso_id}/accion` | servicio o JWT | La respuesta a esos botones: `desplegar` **mergea** el PR, `nada` lo descarta. No despliega: el acuse dice el paso que falta (`PASO_QUE_FALTA`, el botón *Desplegar* de la zona dev). Es la única ruta que escribe en `main` |
| `POST /programado/roto` | servicio (`REVISION_TOKEN`) | Un workflow programado ha fallado (`programado-roto.yml`): avisa al móvil y **no** lanza ningún arreglo. Con `aviso: true` es un vigilante que ve venir algo, no un fallo |
| `POST /vigilancia/estado` | servicio (`REVISION_TOKEN`) | Los vigilantes (n8n, HA) cuentan en CADA sondeo si algo sigue en pie; aquí se decide si toca aviso o llamada (ver `docs/LLAMADAS.md`) |
| `POST /sesion/aviso` | servicio (`SESION_TOKEN`) | Una sesión de Claude Code deja «esto me pediste, esto he hecho»: guarda el contexto y encola el aviso con sus botones |
| `POST /sesion/{aviso_id}/accion` | servicio o JWT | La respuesta al botón «Vale»: cierra el aviso sin disparar nada |
| `GET /llamada/pendiente` | JWT | Qué anunciar al descolgar: primero el despliegue esperando permiso, si no el aviso de sesión más reciente, y si no la revisión sin decidir. Con `?aviso=<uuid>` anuncia ESA decisión. Solo lee |
| `POST /telefono/voz` | firma de Twilio | Lo que Twilio pregunta al descolgar. Devuelve el TwiML que abre el puente de voz |
| `WS /telefono/media` | JWT de un solo uso (`purpose: llamada`) | El audio de la llamada en los dos sentidos: Whisper → Jarvis → ElevenLabs |
| `GET /telefono/briefing` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | El briefing de la mañana preparado para leerse en voz alta (sin enlaces ni emojis, por secciones y trozos), con `fecha`, `desde` y `hasta`. Lo pide la voice-app de claude-phone cuando Jarvis pone `📖 LEER: briefing` (parche 18). Siempre 200: lo que no se pueda leer va en `frase` |
| `GET /telefono/contexto` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Lo que Jarvis ya sabe al descolgar (lo que queda de hoy y mañana en la agenda, tareas que vencen, recordatorios y dónde estás), en `texto`. Lo pide el `claude-api-server` al empezar cada llamada (parche 19); el dashboard y el Atajo lo llevan dentro del turno de voz. Copia de `CONTEXTO_VOZ_SEG`, salvo la línea de la lectura a medias (parche 24), que va fuera de la copia |
| `GET /telefono/lectura` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Lo que la llamada lee en voz alta cuando Jarvis pone `📖 LEER: <que>` (parche 20): `que` = `pantalla` (lo que hay en la pantalla del PC, mirado por el modelo de visión, con `pregunta`; parche 48), `briefing`, `semana` (la agenda de siete días), `correo` (el último parte de la noche) o `tareas`, con `desde`/`hasta` por secciones. Mismo contrato que `/telefono/briefing`, más `nombre`. Siempre 200: lo que no se pueda leer va en `frase`. Parche 24: `seguir` retoma la última lectura a medias (la de `que`, o la más reciente) en el trozo exacto, `trozo` empieza la sección `desde` en ese trozo, y la respuesta trae `que`, `indice` (todas las secciones con su `etiqueta` y sus `bloques`) y `primer_trozo` en cada sección |
| `POST /telefono/lectura/posicion` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | La voice-app avisa del trozo que empieza a sonar (`que`, `fecha`, `n`, `trozo`, `titulo`) o de que terminó (`terminada`), para que «sigue leyendo» lo retome aunque se haya colgado (parche 24). Memoria + tabla `lecturas_telefono`; caduca a las `LECTURA_SEGUIR_HORAS` |
| `POST /telefono/modo-coche` | servicio (`HEALTH_INGEST_TOKEN`) | Te llama en **escucha pasiva** (parche 22 de claude-phone): callado hasta oír «Jarvis». Lo dispara el Atajo de iOS al conectar con CarPlay. Sin `_telefono_puede_sonar` (lo pides tú), sin insistir si no lo coges y colgando si descuelga el buzón. Una vez cada `MODO_COCHE_PAUSA_MIN` (10): lo demás devuelve `llamada: false` con el motivo. Con `?escucha=normal` es la llamada a demanda («Oye Siri, Jarvis», para cuando suena música): llamada corriente, sin pausa |
| `POST /telefono/apunte` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | «Jarvis, apunta eso» (parche 47): la voice-app manda lo que la escucha pasiva oyó en el último minuto y medio (`texto`) y se guarda como una idea, marcada «Apunte de viva voz». No pasa por el Claude del teléfono. Devuelve solo `ok` |
| `GET /hud/paneles` · `PUT /hud/paneles` · `DELETE /hud/paneles/{id}` | usuario (JWT) | Las recetas de los paneles que Jarvis ha dibujado en su vista (`hud_panel`): leerlas, reponerlas tras un despliegue (solo si no hay ninguna; se validan como en la herramienta) y quitar una |
| `GET /hud/datos` | usuario (JWT) | Los datos de una fuente de un panel (`fuente`, `dias`, `destino` para el tráfico, `param` para `dia` —una fecha— y `simulacion` —sus supuestos—): una serie por día, una lista, una cifra, la línea de un día, el abanico de una simulación o la maqueta de la casa (`casa`). Solo fuentes del catálogo `HUD_FUENTES`; **400** si el `param` no vale |
| `GET /jarvis/constelacion` | usuario (JWT) | La constelación de la vista J.A.R.V.I.S.: caja y jacobo de núcleos, sus servicios (contenedores) con estado `arriba`/`degradado`/`caido`/`dormido`/`sin_datos`, métricas, incidencias y actividad 0-1, y los enlaces (el túnel caja↔jacobo con bytes/s y latencia, uno por servicio). Del Prometheus de caja (`PROMETHEUS_URL`), 10 s en memoria. Sin IPs ni ids de cgroup. Sin la variable o con Prometheus caído, `ok: false` y su `motivo` (nunca 5xx). Ver «La constelación» en `docs/JARVIS.md` |
| `POST /casa/holograma/luces` | usuario (JWT) | `{area, encender}`: tocar una habitación de la maqueta. Todas sus `light.*`, cada una por `_j_casa_ordenar`. **403** si es la habitación de otro (privada), **404** si el área no está en la maqueta, **503** sin Home Assistant en directo |
| `GET /telefono/tercero/{tid}/guion` | servicio (`TELEFONO_TERCEROS_TOKEN`) | Las frases del guion que Claude preparó mientras sonaba (`{"frases": […], "listo": bool}`), para que la voice-app genere su voz antes de que hagan falta. 404 si no existe la llamada. Ver `docs/LLAMADAS_TERCEROS.md` |
| `POST /telefono/a-tres` | servicio (`TELEFONO_TERCEROS_TOKEN`) | La llamada a tres (parche 53): a quién marca la voice-app cuando Mikel dice «ponme con Erik». Cuerpo `{nombre, dicho, call_id}`; solo un contacto con número de persona en España, con la línea libre y si el nombre sale en `dicho` (lo que acaba de decir Mikel). `{ok, tid, nombre, pila, telefono}` o `{ok: false, frase}` con lo que se le dice. Sin franja horaria. Ver `docs/LLAMADAS_TERCEROS.md` |
| `POST /telefono/a-tres/{tid}/fin` | servicio (`TELEFONO_TERCEROS_TOKEN`) | Cómo acabó la llamada a tres y lo que se dijo (`{fin, turnos: [{quien: mikel/otro/jarvis, texto}]}`). Con conversación, un hilo la resume y mira si hubo cita (modelo sin herramientas; la cita, con botón). Repetirlo no hace nada; 404 si no es una llamada a tres |
| `POST /jacobo/noche` | servicio (`JACOBO_NOCHE_TOKEN`) | jacobo pregunta, desde las 00:30, si se apaga y hasta cuándo: `{dormir, despertar, epoch, motivo}`. No si hay una llamada en curso o algo puesto en Jellyfin. La hora: la próxima alarma o cuándo suele levantarse (`despertares`), menos `JACOBO_MARGEN_MIN`. Con `dormir`, la ventana queda apuntada (`vigilante_estado`, `plan:jacobo-dormido`). Ver `jacobo-noche/README.md` |
| `GET /jacobo/noche/estado` | servicio (`REVISION_TOKEN` o `JACOBO_NOCHE_TOKEN`) | Si jacobo está apagado a propósito ahora (`{durmiendo, hasta}`). Lo pregunta el latido de Uptime Kuma en caja cuando jacobo no contesta |
| `GET /tele/tablero` | servicio (`TELE_TABLERO_TOKEN`, solo lectura) | Lo que pinta el tablero de la tele de la sala (`#tele=` en el frontend): hora, tiempo, lo que queda de hoy (invitaciones que dan órdenes, ocultas), la próxima alarma, caja/jacobo/la casa y CUÁNTOS WhatsApp esperan respuesta (ni quién ni qué). Un minuto en memoria. Ver «El tablero de la tele» en `docs/JARVIS.md` |
| `GET /tele/escena` | servicio (`TELE_TABLERO_TOKEN`) | Si Jarvis tiene algo que enseñar en la tele y el billete de un solo uso para abrirlo (`tengo` = la versión que la app ya abrió). La pregunta la app de la tele cada 4 s |
| `GET /pantalla` · `POST /pantalla/entrar` · `GET /pantalla/estado` · `GET /pantalla/imagen/{n}` | la página, abierta y sin datos; lo demás, billete o pase en `X-Pantalla` | «Enséñamelo en la tele»: la página, el canje del billete, si sigue puesta (401 = cerrada) y sus fotos o cámaras. 404 con `PANTALLA=0`. Ver `docs/JARVIS.md` |
| `GET /telefono/tercero/{tid}/consulta` | servicio (`TELEFONO_TERCEROS_TOKEN`) | Si Mikel ha contestado ya a la consulta que Jarvis le hizo en mitad de una llamada a otro (`esperar: true` en el turno; parche 39). `{"listo": false}` mientras no; con su respuesta, o pasados `TERCEROS_CONSULTA_SEG`, la frase siguiente: `{"listo": true, "decir", "colgar"}`. 404 si no hay consulta abierta. Ver `docs/LLAMADAS_TERCEROS.md` |
| `POST /telefono/tercero/{tid}/turno` | servicio (`TELEFONO_TERCEROS_TOKEN`) | Una frase de una llamada a otra persona (`llamar_a_alguien`): la voice-app manda lo que ha dicho el tercero (`{"dicho": …}`) y se lleva `{"decir", "colgar"}`. Lo piensa un modelo **sin herramientas** con la misión de la llamada; si falla, una despedida y colgar. 404 si la llamada no está en curso. Ver `docs/LLAMADAS_TERCEROS.md` |
| `POST /telefono/casa` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Órdenes de la casa que la llamada cumple sin pasar por Claude; lo delicado no pasa por aquí |
| `POST /telefono/reflejos/proponer` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | El repaso de la noche manda lo que Mikel pide siempre igual (`{candidatos}`). Se valida otra vez (lista de herramientas, nada delicado de la casa), se guarda en `REFLEJOS_FICHERO` y, como mucho tres por noche, se le pregunta en el móvil «¿Aprendo este reflejo?» (`reflejo_activar`). `{propuestos, ya, rechazados}`. Ver `docs/REFLEJOS.md` |
| `GET /telefono/reflejos` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Los reflejos aprendidos que tienen su sí: frases, id y clase, **sin argumentos**. La voice-app lo pide cada 5 min (parche 58) |
| `POST /telefono/reflejo/{rid}` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Cumplir un reflejo aprendido de acción: la herramienta y los argumentos que guarda el backend, mirando otra vez que no se confirmaría. Siempre 200 con `{ok, frase}` o `{ok: false, motivo}` |
| `POST /telefono/voz-rasgos` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Cómo sonó una frase de Mikel (`{llamada, rasgos: {tono, tono_var, ritmo, pausas, volumen, habla}}`), sin audio ni texto. Se junta por días en `VOZ_RASGOS_FICHERO` para «le nota el día» (`backend/animo.py`). Ver `docs/REFLEJOS.md` |
| `GET /telefono/saludo?llamada=` | servicio (`TELEFONO_CONFIRMAR_TOKEN`) | Lo que Jarvis dice al descolgar cuando adivina a qué llama: `{motivo, frase, confirmar?: {id, frase, pregunta}, tono?}`, con `frase` vacía si no lo sabe. Con el token de confirmar y no el del MCP porque puede traer una pregunta (el garaje). Ver `docs/LLAMADAS_PLUS.md` |
| `GET /telefono/nota-voz?id=` | servicio (`TELEFONO_CONFIRMAR_TOKEN`) | A quién va el audio de WhatsApp que se va a grabar en la llamada |
| `POST /telefono/nota-voz?id=&segundos=` | servicio (`TELEFONO_CONFIRMAR_TOKEN`) | El audio grabado (Ogg/Opus, hasta `NOTA_VOZ_MAX_BYTES`), ya aprobado de viva voz: al puente. Un `id` vale para un envío |
| `GET /telefono/nota-voz/oir?id=` | servicio (`TELEFONO_CONFIRMAR_TOKEN`) | Un audio de WhatsApp recibido, para ponérselo en la llamada |
| `GET /telefono/frases-oido?n=` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Frases para «entrena el oído»: órdenes de las suyas con nombres de su agenda |
| `POST /telefono/trabajo-hecho` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | `{texto}`: algo que pidió en una llamada ha acabado con él ya colgado. Le llama (tope de 6 por hora; después, al móvil) |
| `GET /telefono/confirmar/{pid}` | servicio (`TELEFONO_CONFIRMAR_TOKEN`) | Si una propuesta del teléfono se puede confirmar de viva voz y la frase que la describe (la escribió el backend). Lo pide la voice-app al ver `✅ CONFIRMAR: <id>` (parche 20). Siempre 200 con `ok` |
| `POST /telefono/confirmar/{pid}` | servicio (`TELEFONO_CONFIRMAR_TOKEN`) | El sí o el no que la voice-app oyó (`{"respuesta": "si"\|"no"}`, decidido por su lista cerrada, nunca por el modelo). Vuelve a comprobarlo todo y responde como el botón del móvil (`_responder_pregunta`): solo lo de `PREGUNTAS_HABLADAS`, recién propuesto (`PREGUNTA_HABLADA_SEG`) y sin contestar. Devuelve la `frase` que se dice |
| `POST /mcp/telefono` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | Servidor MCP (JSON-RPC 2.0) con las herramientas que usa la sesión de Claude Code que contesta el teléfono por la centralita. Auth antes de leer el cuerpo, acotado a `MAX_TELEFONO_BYTES`. Con `?llamada=<id>` es la sesión **sin terminal** (desde el 2026-12-18): ve además lo que trae texto de otros (`vida_buscar`, `whatsapp_leer`, documentos) y pasa por la frontera de lo ajeno turno a turno |
| `POST /telefono/turno` | servicio (`JARVIS_MCP_TELEFONO_TOKEN`) | `{llamada, texto}`: una frase nueva de Mikel en una llamada sin terminal. Lo que pide en ella (`_ajeno_pedidas`, sin lo que va entre corchetes) y nada leído aún: la frontera de lo ajeno empieza limpia en cada frase, como un turno del chat |
| `POST /mcp/chat?turno=` | servicio (`JARVIS_MCP_CHAT_TOKEN`) | El mismo servidor MCP para la sesión de Claude Code que piensa el chat escrito (`JARVIS_MOTOR_CHAT=claude`): las herramientas que ve el chat de OpenAI, no la lista cerrada del teléfono, y lo que necesita confirmación queda pendiente del `turno` en vez de rechazarse. Ver `docs/JARVIS.md`, «El chat con Claude Code» |
| `GET /presencia` | JWT | Ubicación actual para el panel de estado (devuelve lo caducado, marcado), con su `lugar` (`casa`, `gimnasio`, `uni` o `fuera`) |
| `GET /presencia/tramos` | JWT | Tramos casa/fuera de un día (`?dia=`), ya unidos. Horas, un booleano y, en los de fuera, `lugar` si fue el gimnasio o la uni; nunca la zona ni coordenadas |
| `GET /casa/acciones` | JWT | Lo que se le pidió a la casa ese día (`?dia=`), con su hora y su origen |
| `GET /casa/estado` | JWT | Todo el widget «Casa» en una petición: catálogo con su edad (`edad_min`), entidades de los dominios que se pueden tocar (el PC con `solo_lectura`), favoritos sugeridos, las órdenes de los últimos 15 min con su acuse (por la cola: `en_cola` / `recogida` / `confirmada` / `caducada`; en directo: `hecha` / `rechazada` / `sin_confirmar`, y esta última pasa a `confirmada` si una lectura posterior dice lo pedido) y la presencia con la forma de `GET /presencia`. El estado de cada entidad es el de HA en vivo si hay `HA_URL`/`HA_TOKEN` y contesta (`fuente: "vivo"`), o el del catálogo (`fuente: "catalogo"`); `edad_s` dice cuántos segundos tiene ese dato y `ha_directo` si el directo está configurado (configurado y `catalogo` = HA no contesta). Sin catálogo, 200 con `conocido: false` |
| `POST /casa/orden` | JWT | `{entidad, accion, confirmado}`: un toque en el widget. La acción es de una lista cerrada y el servicio lo fija el backend; pasa por `_j_casa_ordenar` con origen `dashboard`: con HA en directo va a `POST /api/services/...`: si HA contesta 2xx, `directa: true`, `orden.estado: "hecha"` y `estado_entidad` (el estado de la entidad si HA lo incluye entre lo que cambió durante la llamada; si no, `null`, nunca una lectura de justo después, que puede ser la de antes); si HA la recibió y no contestó (timeout de lectura, conexión cortada, 5xx), 200 con `orden.estado: "sin_confirmar"`; si HA no aceptó ni la conexión, se encola para el Green (`directa: false`, `en_cola`). `directa` es lo mismo que guarda el historial: no pasó por la cola. Lo que HA recibió no se encola nunca. **400** si la acción no vale para el dominio o es el PC, **404** si la entidad ya no está en el catálogo, **409** si es una persiana o una cerradura sin `confirmado` (no manda ni encola nada), **502** si HA la rechazó (4xx de HA; nunca un 401, que cerraría la sesión del dashboard): no se ha hecho ni se ha encolado |
| `POST /wake-pc` | JWT | Pide encender el PC. Con `PC_DIR`, deja el pedido `wol` para `caja`; sin él (o si no se puede escribir), marca `_wol_pending` para HA. Devuelve `{ok, motor: "caja"\|"ha"}`. Nunca los dos motores a la vez |
| `GET /ha/wol-pending` | servicio | HA sondea cada 30s: devuelve y limpia el flag WOL (solo se marca sin `caja`) |
| `POST /relaunch-agent` | JWT | Pide relanzar el agente: pedido `relanzar` para `caja` o `_agent_relaunch_pending` para HA, igual que el anterior |
| `GET /ha/agent-relaunch-pending` | servicio | HA lo recoge y relanza el agente por SSH (respaldo) |
| `POST /shutdown-pc` · `POST /suspend-pc` | JWT | Pedidos `apagar` / `suspender` para `caja`, o `_pc_power_action` para HA, igual que los anteriores |
| `GET /ha/pc-power-pending` | servicio | HA lo recoge y apaga/suspende el PC por SSH (respaldo) |
| `GET /pc/estado` | JWT | Lo que ha hecho `caja` con el PC: `{motor, ultimo, pendientes}`. `ultimo` es su `estado.json` (`accion`, `ok`, `detalle`, `cuando`, `destino`), leído con tope de 4 KB y `null` si falta o está roto — nunca un 500. `pendientes`, los pedidos aún sin atender. Con `motor: "ha"` no hay nada que leer. `motor: "caja_sin_montar"` es que hay `PC_DIR` pero el pedido no le llega (volumen sin montar o de solo lectura, o la última escritura falló y se cayó al flag de HA): mismo criterio que la escritura, no basta con que `PC_DIR` esté puesto. Lectura local: el modal del streaming lo sondea cada pocos segundos |
| `POST /jobs` | JWT | Crea job en cola (valida `alud_url`, `dedupe_key` único). En una entrega de una tarea de Moodle añade `entrega` (enunciado y adjuntos, traídos de Moodle) y `firma_entrega`; lo que mande el cliente en esos dos campos se tira siempre. Ver `docs/MOODLE.md` |
| `GET /jobs/pending` | agente | Lo que sondea `agent.py`. **El corte temporal va como `Z`, nunca `+00:00`** |
| `GET /jobs/by-id/{job_id}` | JWT | Job por ID |
| `POST /jobs/{job_id}/claim` · `/jobs/{job_id}/start` · `/jobs/{job_id}/finish` | agente | Transiciones de estado (PATCH condicional, atómicas). `finish` con `failed` se acepta también desde `claimed`, para que un job que no llegó a arrancar no se quede colgado; `done` exige `running` |
| `POST /jobs/{job_id}/events` | agente | Evento de progreso (stages) |
| `GET /jobs/{job_id}/adjunto/{n}` | agente | El adjunto `n` del enunciado de la entrega de ese job, bajado de Moodle con el token del backend (por POST, nunca en la URL). Antes comprueba la firma de la entrega: solo baja lo que el propio backend apuntó al encolar. 404 si el job no trae entrega o no hay ese adjunto, 403 con la firma mala, 502 si Moodle no lo da (sin token contesta **200 con un JSON de error**), 413 por encima de `MOODLE_ADJUNTO_BYTES` |
| `GET /jobs/{job_id}/events` | JWT | Eventos de un job (lo consume la barra de progreso) |
| `POST /jobs/{job_id}/retry` | JWT | Reintenta un job fallido (máx. `MAX_JOB_ATTEMPTS`) |
| `POST /agents/heartbeat` | agente | El agente reporta que está vivo |
| `GET /agents/{agent_id}` | JWT | Estado de un agente (p. ej. `pc-mikel`) |
| `GET /training/summary` | JWT | Sesiones pendientes, horas, dinero, fechas |
| `POST /training/sessions` · `DELETE /training/sessions/{session_id}` | JWT | Añadir/borrar sesión `{date, duration_hours}` |
| `PATCH /training/client` | JWT | Precio/hora y sesiones por cobro |
| `POST /training/payments` | JWT | Marca cobro de hoy (calcula el importe automáticamente) |
| `GET /finanzas/resumen` | JWT | Cartera de Indexa Capital: valor, aportado, plusvalía, mezcla, serie diaria (`serie`), serie semanal entera (`serie_larga`) y máximo de plusvalía (`maximo_plusvalia`). `?refrescar=true` salta la caché. Sin `INDEXA_TOKEN` devuelve `configurado: false`, no un error (ver `docs/FINANZAS.md`) |
| `GET /auth/enablebanking/login` | JWT | Devuelve la `auth_url` del consentimiento de Revolut en Enable Banking, con el mismo `state` firmado que el OAuth de Microsoft. 503 si no está configurado |
| `GET /auth/enablebanking/callback` | `state` | Lo llama Enable Banking por redirect: verifica el `state`, canjea el `code` y guarda la sesión (ver `docs/FINANZAS.md`) |
| `GET /finanzas/etfs` | JWT | Cartera manual de ETFs: participaciones, aportado, precio actual y ganancia por ETF (vía Yahoo Finance). `?refrescar=true` salta la caché de precios (ver `docs/FINANZAS.md`) |
| `POST /finanzas/etfs` | JWT | Da de alta un ETF nuevo a trackear `{ticker, nombre, simbolo_twelvedata, bolsa_twelvedata}`. Sin botón en el frontend, se usa por curl |
| `POST /finanzas/etfs/{ticker}/aportaciones` | JWT | Registra una aportación `{fecha, importe_eur, hora?}`; calcula las participaciones con el precio horario (si hay `hora`) o de cierre diario real de esa fecha |
| `DELETE /finanzas/etfs/{ticker}/aportaciones/{id}` | JWT | Borra una aportación mal metida (no hay PATCH: para corregirla se borra y se vuelve a crear) |
| `GET /ha/alarma-tick` | servicio | El reloj de las alarmas de respaldo (sensor REST de HA a 60 s). Devuelve el nº de intento en pie —un ESTADO: se repite en cada tick mientras la alarma siga escalada—, 0 si no suena nada (ver `docs/ALARMAS.md`) |
| `POST /alarmas/{id}/despierto` | servicio o JWT | «Estoy despierto»: confirma la alarma (también una pospuesta), para la música y cuenta como señal de despertar del resumen diario. Lo llama el botón de la notificación o el dashboard. Con el id prefijado `posponer-<id>` es el botón «5 min más» de la notificación |
| `POST /alarmas/{id}/posponer` | servicio o JWT | «5 minutos más»: calla la alarma que suena y la vuelve a hacer sonar dentro de `ALARMA_POSPONER_MIN`, sin mover su hora. No cuenta como señal de despertar |
| `GET /alarmas` | JWT | Las alarmas de respaldo activas, en hora local |
| `POST /alarmas` | JWT | Pone una: `{fecha?, hora, etiqueta?, repetir?}`. `repetir` son los días ISO en que se repite (1 = lunes) y hace opcional la fecha |
| `PATCH /alarmas/{id}` | JWT | Edita una alarma viva (mismo cuerpo que el POST): la rearma con la hora o los días nuevos y los contadores a cero |
| `DELETE /alarmas/{id}` | JWT | La cancela (cambia el estado, no borra la fila) |
| `POST /alarmas/dejame-dormir` | JWT | «Déjame dormir»: la próxima mañana (lo que iba a sonar en las próximas 24 h, ese día) no suena nada; las semanales vuelven la vez siguiente |
| `POST /alarmas/dejame-dormir/deshacer` | JWT | Quita la marca: esa mañana vuelve a sonar |
| `POST /health/ingest` | servicio | Webhook de Health Auto Export (métricas + workouts) |
| `POST /health/ingest/simple` | servicio | iOS Shortcut — acepta dict único o NDJSON |
| `GET /health/metrics?days=30` | JWT | Métricas de los últimos N días agrupadas por nombre + `last_sync` + `reloj` (qué días estuvo puesto y de qué fuente es cada métrica) + `ajustes` (el corte por cambio de dispositivo) |
| `PATCH /health/ajustes` | JWT | Fija o borra la fecha del cambio de dispositivo de salud (`cambio_dispositivo`, `dispositivo`). Rechaza fechas futuras: un corte por delante de hoy dejaría las líneas base sin ninguna referencia |
| `GET /health/latest` | JWT | Último valor de cada métrica |
| `GET /health/diagnostico` | JWT | Por métrica: último día con MEDIDA, huecos intercalados, qué fuente la escribe y filas de relleno; más la última escritura de cada cliente y `ajustes` (el cambio de dispositivo, misma forma que en `/health/metrics`; sin fila o sin Supabase, con los dos campos a `null`), con el que la zona dev da por no medida lo que lleva más de 7 días callado. `?dias=` (1-365) |
| `PATCH /health/sleep/{date}/exclude` | JWT | Alterna `extra.excluded`: anula/restaura una noche |
| `POST /familia/salud/ingest` | token de su persona (`SALUD_FAMILIA`) | Health Auto Export de un familiar: lo mismo que `/health/ingest` (más el ciclo menstrual, `data.cycleTracking`), a `salud_familia` con la persona que dice el token. Solo cabecera, nunca query. No dispara nada de lo de Mikel (ver `docs/SALUD_FAMILIA.md`) |
| `GET /familia/salud/resumen` | token de su persona | Los datos crudos de SU salud (misma sección que el correo de Mikel) en JSON y en `texto`, para que su Claude redacte el resumen. 502 si Supabase no contesta, nunca «sin datos» |
| `GET /familia/salud/datos?dias=8` | token de su persona | Sus filas de `salud_familia` tal cual (1-400 días), más el último día con dato de cada métrica. Para una rutina que hace sus propios cálculos (panel, notas de recuperación, zonas) |
| `POST /familia/salud/briefing` | token de su persona | `{texto, asunto?, tipo?, html?}`: su Claude entrega el resumen y el backend se lo manda a SU correo (el del `.env`, nunca uno de la petición). Uno al día (409 si ya salió); `tipo: "alerta"` es un correo aparte que no gasta esa reserva, y `?forzar=1` se la salta para probar, siempre dentro del tope de `SALUD_FAMILIA_ENVIOS_DIA`. `html` opcional, como alternativa del texto |
| `GET /brief` | JWT | Datos del día en crudo (sin interpretar) |
| `POST /brief/send` | `BRIEF_TOKEN` | Red de seguridad: envía el resumen si hoy no ha salido. `?forzar=1` se salta la idempotencia |
| `GET /brief/ajustes` · `PATCH /brief/ajustes` | JWT | El interruptor del resumen: activo/apagado, pausa con fecha y si el de hoy ya salió |
| `GET /informe` | JWT | Datos del informe semanal (medias por semana) sin mandar nada |
| `POST /informe/send` | `BRIEF_TOKEN` | Manda el informe semanal. `?forzar=1` se salta el día y la hora, **no** la reserva |
| `POST /despertar` | `BRIEF_TOKEN` | "Ya estoy despierto" (Atajo del iPhone al desenchufar el cargador). Abre el teléfono al momento (la primera señal del día se guarda en `despertares`, ver `docs/LLAMADAS.md`), calla la alarma de respaldo si estaba sonando y manda el resumen si no ha salido (o lo deja esperando al sueño de esta noche, ver `docs/BRIEF.md`) |
| `POST /ha/brief-tick` | servicio | Reloj de respaldo: HA lo sondea y, pasada `BRIEF_HORA_TOPE`, manda el resumen |
| `GET /noche/parte` | JWT | El parte del turno de noche (`?fecha=`; sin ella, el último que haya). Ver `docs/TURNO_NOCHE.md` |
| `POST /noche/items/{item_id}/decidir` | JWT | `{"accion": "aprobado" \| "descartado"}` sobre una cosa del parte. «Aprobado» no envía nada: el borrador lo mandas tú |
| `POST /noche/correr` | `BRIEF_TOKEN` | Corre el turno a mano. `?forzar=1` se salta la hora y la idempotencia |
| `POST /noche/claude/correr` | `BRIEF_TOKEN` | Lanza a mano el turno de Claude, aunque esté apagado y a cualquier hora. Si el de hoy ya existe, dice cómo va; `?forzar=1` lo rehace si ya había acabado |
| `POST /mcp/noche` | servicio (`JARVIS_MCP_CHAT_TOKEN`) | El MCP de la sesión larga de la noche (`?turno=`). Sin una noche abierta con ese turno, no enseña ninguna herramienta. Ver `docs/TURNO_NOCHE.md` |
| `GET /logs` · `DELETE /logs` | JWT | Registro persistente para el panel de ajustes |
| `POST /jarvis` | JWT | Un turno de conversación con herramientas (incluye búsqueda y lectura web). Rate limit por IP (llamada de pago) |
| `POST /jarvis/voz` | JWT | El mismo turno que `/jarvis`, retransmitido por SSE: un evento `herramienta` (con la frase que decir en voz alta) antes de usar cada una, eventos `texto` con la respuesta según se escribe, y un `fin` con el resultado más `por_decir` (lo que aún no ha salido por el altavoz). Se consume con `fetch`+reader, no con `EventSource` |
| `POST /jarvis/ejecutar` | JWT | Ejecuta una acción que Jarvis dejó propuesta. Solo admite las marcadas `confirmar` |
| `GET /taller/documentos` | `TALLER_TOKEN` | Lo que el taller de Qwen tiene que resumir (`taller/README.md`): los pendientes del catálogo de jacobo (`docs/VIDA.md`, «El catálogo») si está configurado; si no, los documentos legibles más recientes de OneDrive. 503 si no se puede |
| `GET /taller/documento` | `TALLER_TOKEN` | El texto de un documento (`?id=`: de OneDrive, `od:…` o un adjunto `aj:…`), como `leer_documento`; 404 si no se puede leer |
| `POST /taller/resumen` | `TALLER_TOKEN` | `{id, version, resumen, temas}`: el resumen de un documento del catálogo, que se pega a él en jacobo; vacío = «no se puede leer» (deja de estar pendiente). 400 si el id no es del catálogo |
| `POST /taller/revision` | `TALLER_TOKEN` | `{repo, sha, titulo, hallazgos[1-5]}`: lo grave que vio Qwen en un commit, como una idea de la zona dev (área «taller», sin verificar, sin aviso al móvil). El mismo commit dos veces no la duplica (`repetida: true`) |
| `POST /jacobo/chat` | JWT | Un turno de la sección Jacobo, retransmitido (SSE): `motor` jacobo u openai, `modelo`, `esfuerzo`, `adjuntos` (texto o imagen) e historial largo. Eventos `herramienta`, `adjuntos`, `aviso`, `error` y `fin` (con `mensaje_enviado`, `modelo` y, si pensó, `razonamiento`). Ver `docs/JACOBO.md` |
| `POST /jacobo/extraer` | JWT | El texto de un archivo adjunto (PDF, Word, PowerPoint o texto), multipart `archivo`; 413 si pasa de `JACOBO_MAX_ARCHIVO`, 422 si no se puede leer |
| `GET /jacobo/modelos` | JWT | Los modelos del selector de la sección Jacobo: los que sirve jacobo ahora (`encendido`), los de OpenAI y los esfuerzos |
| `GET /jacobo/estado` | JWT | Si el Qwen de jacobo está encendido (`/health` de llama.cpp) y cuántas ranuras trabajan; `ok: false` con `motivo` si no está configurado o no contesta. Lo mira la sección Jacobo del dashboard (`docs/JACOBO.md`) |
| `POST /router/trabajos` | JWT | Crea un trabajo en el router de caja (`docs/ROUTER.md`): `{texto, modo: auto\|qwen\|opus, proyecto, sesion_claude, historial}` → `{id}`. 503 sin `ROUTER_URL`/`ROUTER_TOKEN`, 502 si no contesta o rechaza el token |
| `GET /router/trabajos` | JWT | Los 30 últimos trabajos del router (id, texto, ruta, estado, cuándo) |
| `GET /router/trabajos/{id}/eventos` | JWT | Los eventos del trabajo desde `desde`, retransmitidos (SSE) hasta que termine: `ruta`, `texto`, `pensando`, `herramienta`, `herramienta_fin`, `aviso`, `fin`, `error`, `cancelado`; cada uno con su `n` para reengancharse. Latido como comentario SSE cada 15 s; `corte` si se pierde el router a mitad |
| `POST /router/trabajos/{id}/cancelar` | JWT | Para un trabajo (mata el proceso de Claude Code o corta a Qwen) |
| `GET /router/proyectos` | JWT | Las carpetas de `~/claude` en caja que son repositorios git: donde puede trabajar Opus |
| `GET /router/estado` | JWT | Si el router contesta, si Qwen está encendido y cuántos trabajos hay en marcha. Nunca falla: `router: false` con `detalle` |
| `GET /programador/proyectos` | JWT | Los proyectos del programador para el panel de la vista J.A.R.V.I.S. (lo mismo que `ver_proyectos`), o `configurado: false`. Crear uno va por `/jarvis/ejecutar` con `encargar_proyecto` |
| `POST /programador/mensaje` | JWT | `{mensaje, proyecto}`: lo mismo que `hablar_con_el_programador`, firmado. 503 sin programador |
| `GET /auth/spotify/login` | JWT | La URL del consentimiento de Spotify, con `state` firmado (`oauth_state_spotify`). 503 sin app configurada |
| `GET /auth/spotify/callback` | `state` firmado | Canjea el código y guarda el refresh token en `oauth_tokens` (`provider = spotify`). Devuelve una página, no JSON: la abre el navegador |
| `GET /spotify/estado` | JWT | `{configurado, conectado}`, sin llamar a Spotify |
| `WS /pc/enlace` | JWT en el primer mensaje (`{"token","nombre"}`) | El PC de una cuenta, que se queda escuchando (`PC_ENLACE=1`): recibe `{id, herramienta, argumentos}` y contesta `{id, resultado}`. Uno por cuenta: manda el último. Ver «Su PC» en `docs/CUENTAS.md` |
| `GET /escritorio/instalar.ps1` | ninguna (no lleva secretos) | El instalador del Jarvis de escritorio con la dirección de esta cuenta. 404 sin `PC_ENLACE` o `BACKEND_URL` |
| `GET /cuenta/estado` | servicio (`CUENTA_TOKEN`) | Qué está conectado en esta cuenta (Outlook, PC, WhatsApp, salud), sin contenido. Lo pinta el asistente de alta |
| `WS /voz/oido` | JWT en el primer mensaje (`{"token"}`), nunca en la URL | Puente entre la llamada del navegador y el oído de jacobo (`/escucha`): pasa el PCM y los `fin`/`reinicia`, pone la llave (`OIDO_TOKEN`) y devuelve parciales y finales. `{"tipo":"listo"}` al conectar; `error` con `sin_oido`, `jacobo_no_contesta` o `jacobo_se_cerro` para que el cliente caiga a Scribe. Ver `docs/JARVIS_VOZ.md` |
| `POST /voz/token` | JWT | Dice con qué voz se habla y emite el permiso si hace falta. Devuelve `proveedor`: `azure` (sin token — su audio va por `/voz/decir`) o `elevenlabs` (token de un solo uso, 15 min, para el WebSocket). Azure va primero cuando está configurado. 503 si no hay ninguna. Rate limit por IP. Ver `docs/JARVIS_VOZ.md` |
| `POST /voz/decir` | JWT | Sintetiza UNA frase con Azure Speech y la devuelve como `audio/mpeg`. El texto va escapado a SSML: lo escribe el modelo a partir de lo que oye, así que entra como dato y nunca como marcado. 503 si Azure no está configurado, 502 si no contesta o devuelve un 200 vacío. Rate limit por IP |
| `GET /pelis/limpieza?meses=` | JWT | Qué se puede borrar del disco de las pelis y por qué (lo mismo que `pelis_limpieza`): propuestas por GB, protegidas y carpetas sueltas. Solo lee. 503 sin Radarr o Jellyfin. Ver `docs/PELIS.md` |
| `POST /pelis/limpiar` | JWT | `{claves, titulos}`: el botón del panel «Disco». Recalcula y borra solo lo que casa con las dos listas y sigue siendo borrable (lo mismo que `pelis_limpiar`). 400 sin claves o sin títulos |

**CORS**: los orígenes permitidos salen de `CORS_ORIGINS` (por defecto
`http://localhost:5173` y el dominio de Vercel). Si añades otro origen de producción,
va ahí — no en `allow_origins` hardcodeado.

## Variables de entorno

`backend/.env.example` es la referencia completa y comentada; `backend/check_config.py`
verifica que la configuración está bien. Resumen:

**Obligatorias** (sin ellas el backend no arranca): `SECRET_KEY`, `DASHBOARD_PASSWORD`.

**Supabase**: `SUPABASE_URL`, `SUPABASE_KEY` (service_role, **nunca** la anon key).

**Microsoft Graph**: `CLIENT_ID`, `TENANT_ID`, `CLIENT_SECRET`, `REDIRECT_URI`.

**Servicios externos**: `GOOGLE_MAPS_API_KEY`, `OPENAI_API_KEY` (opcional de verdad:
sin ella el backend arranca y `/ideas/*` responde 503).

**Router** (`docs/ROUTER.md`): `ROUTER_URL` (el servicio `router/` de caja, `http://172.17.0.1:3342`)
y `ROUTER_TOKEN` (el mismo que en `~/router/.env`). Sin cualquiera de los dos, la sección Router
dice que falta y no hace nada.

**Finanzas** (todas opcionales; sin `INDEXA_TOKEN` el widget dice que no está conectado):
`INDEXA_TOKEN`, `INDEXA_API_URL`, `INDEXA_CUENTAS`, `INDEXA_TTL_MINUTOS`,
`INDEXA_SERIE_DIAS`. La cartera manual de ETFs no necesita ninguna clave (usa Yahoo
Finance, sin autenticación): `YAHOO_FINANCE_API_URL`, `ETF_PRECIO_TTL_MINUTOS`. El saldo
de Revolut, por Enable Banking: `ENABLE_BANKING_APPLICATION_ID`,
`ENABLE_BANKING_PRIVATE_KEY` (gana a `ENABLE_BANKING_PRIVATE_KEY_PATH`: la clave por
fichero no sobrevive a un despliegue), `ENABLE_BANKING_REDIRECT_URL`,
`ENABLE_BANKING_API_URL`, `ENABLE_BANKING_ASPSP_NAME`/`_COUNTRY`,
`ENABLE_BANKING_VALID_DIAS`, `ENABLE_BANKING_TTL_MINUTOS` (ver `docs/FINANZAS.md`).

**Tokens de servicio** (valores aleatorios distintos entre sí): `HA_POLL_TOKEN`,
`HEALTH_INGEST_TOKEN`, `BRIEF_TOKEN`, `AGENT_TOKEN`.

**Salud de la familia**: `SALUD_FAMILIA` (`persona:token:correo` separadas por comas; una
entrada mal escrita, con token corto o con el mismo token que otra variable del entorno
se descarta al arrancar) y `SALUD_FAMILIA_RETENCION_DIAS` (400; 0 = no purgar). Ver
`docs/SALUD_FAMILIA.md`.

**El buzón de `caja`**: `CAJA_DIR` (el buzón montado en el contenedor, `~/stack/caja-buzon` → `/caja`; vacío = `caja_estado` y `caja_reiniciar` no se anuncian) y `CAJA_ESPERA_S` (cuánto se espera la respuesta, 20 s). Lo atiende `caja-buzon.sh` del repositorio HomeLab, con una unidad de systemd de usuario.

**El PC por `caja`**: `PC_DIR` (el directorio de pedidos montado en el contenedor; vacío =
las órdenes al PC van por los flags que sondea Home Assistant, como antes).

**La casa en directo**: `HA_URL` (la API REST de Home Assistant en la LAN, con esquema,
p. ej. `http://<IP-de-HA>:8123`) y `HA_TOKEN` (**secreto**: token de larga duración de un
usuario de HA **sin permisos de administrador**, que no puede tocar la configuración de
HA). Con las dos, `GET /casa/estado` y `casa_dispositivos` leen el estado de HA en el acto
(`GET /api/states`, timeout de 3 s y 3 s de caché) y las órdenes van directas a
`POST /api/services/<dominio>/<servicio>`; sin ellas, o con HA sin contestar, todo sigue
por el catálogo y la cola de `GET /ha/ordenes-pending`. El token solo viaja en la cabecera
`Authorization` y no sale en respuestas ni registros. Cómo crear el usuario, en
`docs/HOME_ASSISTANT_JARVIS.md`.

**Resumen diario**: `BRIEF_TO`, `BRIEF_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASSWORD` (con Gmail y 2FA: una contraseña de aplicación), `ENTREGAS_MARKER`.
Opcionales: `CORREO_ESPERA_CREDENCIAL_MIN`/`CORREO_ESPERA_CREDENCIAL_MAX_MIN` (cuánto deja
de intentarlo lo automático tras un rechazo de la credencial; ver `docs/BRIEF.md`).

**Personalización**: `TIMEZONE`, `HOME_ADDRESS`, `CLASSES_CALENDAR`, `CORS_ORIGINS`,
`WEATHER_LAT`/`WEATHER_LON`, `ALUD_ALLOWED_HOSTS`.

**Calendarios por tipo** (nace apagado): `CALENDARIOS_POR_TIPO`, `CALENDARIO_DEPORTE`
(«Deporte»), `CALENDARIO_UNI` («Uni»). Ver «Calendarios por tipo» en
`docs/BACKEND_PATRONES.md`.

**Jarvis** (ninguna obligatoria; reutiliza `OPENAI_API_KEY`): `JARVIS_MODEL`,
`JARVIS_MODEL_ACCION`, `JARVIS_MAX_VUELTAS`, `JARVIS_MAX_HISTORIAL`, `JARVIS_MAX_MENSAJE`,
`JARVIS_MAX_TOKENS`, `JARVIS_MAX_TOKENS_VOZ`, `JARVIS_VOZ_MODELO_DIRECTO`,
`JARVIS_VOZ_CONTEXTO`, `CONTEXTO_VOZ_SEG`,
`JARVIS_RESERVA_RAZONAMIENTO`,
`JARVIS_MAX_REQUESTS`, `JARVIS_WINDOW_SECONDS`, `PC_AGENT_ID`, `JARVIS_REPO`, `JARVIS_WEB`,
`JARVIS_WEB_RESULTADOS`, `JARVIS_WEB_MAX_BYTES`, `JARVIS_WEB_MAX_TEXTO`,
`TAVILY_API_KEY`, `BRAVE_API_KEY`, `JARVIS_MAX_RECUERDOS`, `JARVIS_RECUERDO_MAX`,
`JARVIS_MCP_SERVERS`, `JARVIS_MCP_MAX_TEXTO`, `CASA_ORDEN_TTL`, `CASA_CUANDO_CADA_SEG`,
`JARVIS_DESTILAR`, `JARVIS_DESTILAR_DESDE`, `JARVIS_DESTILAR_MINUTOS`,
`JARVIS_PROACTIVO`, `JARVIS_PROACTIVO_HORA`, `JARVIS_PROACTIVO_SIN_ENTRENO`,
`VIGILANTE`, `VIGILANTE_CADA_MIN`, `VIGILANTE_MIN_ERRORES`, `VIGILANTE_VENTANA_DIAS`,
`VIGILANTE_ISSUES`, `LLAMADAS_COTIDIANAS_DIA`, `DESPLIEGUE_LLAMA`, `AVERIAS_LLAMAN_DESDE`, `AGENDA_RARA`, `AGENDA_RARA_DIAS`, `AGENDA_RARA_HORA`, `AGENDA_RARA_REINTENTO_MIN`, `TELEFONO_TIMBRE_SEG`, `TELEFONO_INTENTOS`,
`TELEFONO_REINTENTO_SEG`, `TELEFONO_BUZON`, `TELEFONO_BUZON_TIMBRE_SEG`, `TELEFONO_BUZON_ESPERA_SEG`,
`TELEFONO_DETECTAR_BUZON`, `MODO_COCHE_PAUSA_MIN`, `COPILOTO`, `COPILOTO_VENTANA_MIN`, `COPILOTO_SEG`, `TRAFICO_LUGARES`, `LLAMADAS_SIN_SENAL_DESDE`, `TELEFONO_DORMIR_MARGEN_MIN`,
`AVISOS_MAX_DIA`, `AVISOS_NO_UTILES`, `AVISOS_REPETIR_DIAS`,
`AVISOS_HORA_DIFERIDOS`, `REGLAS_PROACTIVAS`, `SALIR_VENTANA_MIN`, `SALIR_ANTES_MIN`,
`REGLAS_HORA_NOCHE`, `REGLAS_HORA_MANANA`, `MADRUGON_HASTA`, `SUENO_OBJETIVO_H`,
`PREP_MANANA_MIN`, `HUECO_ENTRENO_MIN`, `PC_ENTIDAD`, `SALIR_CASA_ENTIDADES`, `SALIR_CASA_APAGAR`,
`VIGILANCIAS_MAX`,
`VIGILANCIA_CADA_MIN`, `CORREO_LEER`,
`CORREO_CADA_MIN`, `CORREO_HORAS`, `CORREO_MAX`, `REGLAS_USUARIO_MAX`,
`RELOJ_AVISO_ANTES_MIN`, `AVISOS_HORA_SILENCIO`, `AVISO_RETRASO_AVISA_MIN`,
`AVISO_RETRASO_AVERIA_MIN`,
`HUECOS_DIA_DESDE` (`08:00`, a qué hora empieza el día al buscar huecos),
`HUECOS_FIN_POR_DEFECTO` (`22:00`, el fin del día mientras no se pueda aprender de la
hora de dormir), `HUECOS_MARGEN_MIN` (`10`, margen alrededor de cada evento al proponer
huecos; no se aplica al comprobar choques). Las tres son de `huecos_libres` y
`reservar_bloques` — ver «Organizar el día» en `docs/JARVIS.md`.

**Opcionales**: `PRESENCE_TTL_MINUTES`, `PRESENCE_MAX_GAP_HOURS`,
`UBICACION_FRESCA_MIN`, `UBICACION_ESPERA_S`, `UBICACION_PEDIR_CADA_S` (la ubicación
pedida al móvil — ver «La ubicación, al momento» en `docs/JARVIS.md`),
`ZONAS_GIMNASIO`, `ZONAS_UNI`, `LUGAR_ESTABLE_MIN`, `GIMNASIO_SESION_MIN`,
`GIMNASIO_SESION_HORAS`, `SALIR_YA_ESTAS_MIN`, `VUELTA_CASA_ENTIDADES`, `VUELTA_CASA_PC`
(los lugares — ver «Lugares» en `docs/JARVIS.md`), `RECORDAR_CUANDO`,
`RECORDAR_CADA_VEZ_HORAS` (los recordatorios por sitio o por persona, ídem),
`VENTAS`, `VENTAS_DIAS` (de unas fotos a un anuncio — ver `docs/VENDER.md`),
`RELOJ_AVISO`, `RELOJ_AVISO_HORA`, `RELOJ_AVISO_NOCHES`,
`AVISOS_MOVIL`, `AVISO_MOVIL_VIVO`, `AVISO_MOVIL_RESCATE`,
`INGESTA_VIGILAR`, `INGESTA_AVISO_HORAS`, `INGESTA_CORREO_HORAS`, `INGESTA_VIGILA_CADA_MIN`,
`INFORME_SEMANAL`, `INFORME_DIA`, `INFORME_HORA`, `INFORME_SEMANAS`,
`BRIEF_DESPERTAR_DESDE`, `BRIEF_DESPERTAR_HASTA`, `BRIEF_HORA_TOPE`,
`BRIEF_DISPARA_SUENO`,
`BRIEF_ECONOMIA`, `BRIEF_ECONOMIA_FEEDS`, `BRIEF_ECONOMIA_MAX`,
`BRIEF_ECONOMIA_HORAS`, `FEED_CONGELADO_DIAS`, `BRIEF_CLIMA_INTENTOS`,
`BRIEF_CLIMA_ESPERA`, `BRIEF_FT`, `BRIEF_FT_FEEDS`, `BRIEF_FT_MAX` (los titulares de
economía y del Financial Times, el término del día y el clima del resumen — ver
`docs/BRIEF.md`),
`BRIEF_PREMORTEM`, `PREMORTEM_TRAYECTOS_MAX`, `PREMORTEM_BATERIAS` (el pre-mortem del
día: la sección del correo, apagada por defecto, los trayectos que se miden con Maps y
las baterías que cuentan — ver `docs/PREMORTEM.md`),
`PARKING_MUESTREO`, `PARKING_FICHERO`, `PARKING_SIN_CLASE` (el pronóstico del parking de
Deusto: si se mira el marcador, dónde se guardan las muestras y los días sin clase del
curso — ver «El parking de Deusto» en `docs/JARVIS.md`),
`AUSENCIAS_FICHERO` (dónde se guarda a qué clases o citas ha dicho que no va — ver «No voy»
en `docs/JARVIS.md`),
`RUTINA_FIRE_URL`, `RUTINA_FIRE_TOKEN`, `BRIEF_RUTINA_DESDE`, `RUTINA_BETA`,
`REVISION_TOKEN`, `ARREGLO_FIRE_URL`, `ARREGLO_FIRE_TOKEN` (la revisión nocturna
accionable: sin ellas, el issue de la noche sigue saliendo pero no avisa ni se puede
arreglar desde el móvil — ver `docs/REVISION_NOCTURNA.md`),
`AVERIA_CI`, `AVERIA_MAX_INTENTOS`, `DEPLOY_GITHUB_TOKEN`, `DESPLIEGUE_TTL_HORAS`
(el arreglo automático del CI roto y el despliegue con permiso — ver `docs/AVERIAS.md`),
`SESION_TOKEN`, `SESION_FIRE_URL`, `SESION_FIRE_TOKEN`, `SESION_AVISO_TTL_HORAS`
(«avísame»: que una sesión de Claude Code te avise al móvil y puedas contestarle
hablando — ver `docs/AVISAME.md`),
`TELEFONO_URL`, `TELEFONO_EXTENSION`, `TELEFONO_DISPOSITIVO`,
`JARVIS_MCP_TELEFONO_TOKEN`, `MAX_TELEFONO_BYTES`, `TELEFONO_CONFIRMAR_TOKEN`,
`PREGUNTA_HABLADA_SEG` (el teléfono que suena hoy, por la
centralita 3CX y claude-phone en `caja`: sin las dos primeras no llama por ahí —
ver `docs/LLAMADAS.md`),
`LLAMADAS`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_NUMERO`,
`TWILIO_MI_NUMERO`, `BACKEND_URL`, `LLAMADA_TTL`, `LLAMADA_MAX_SEG`,
`VOZ_SILENCIO_MS`, `VOZ_UMBRAL_RMS`, `VOZ_MIN_HABLA_MS` (el teléfono por Twilio,
escrito y apagado: `LLAMADAS=0` apaga solo este camino, no la centralita),
`MAX_JOB_ATTEMPTS`, `LOGIN_MAX_ATTEMPTS`, `LOGIN_WINDOW_SECONDS`,
`LOGIN_BLOQUEO_MAX_SECONDS`, `HTTP_TIMEOUT`, `OPENAI_TIMEOUT`, `MAX_AUDIO_BYTES`,
`MAX_INGEST_BYTES`,
`MAX_BODY_BYTES`,
`AUDIO_MAX_REQUESTS`, `AUDIO_WINDOW_SECONDS`, `TRUST_FORWARDED_FOR`,
`TRUST_CLOUDFLARE` (hace falta detrás del Cloudflare Tunnel: ver la invariante 3 de
`CLAUDE.md`), y las de registro
(`LOG_PERSIST`, `LOG_PERSIST_LEVEL`, `LOG_QUEUE_MAX`, `LOG_FLUSH_SECONDS`,
`LOG_RETENTION_DAYS`, `LOG_SLOW_MS`).

**Frontend** (Vercel): `VITE_API_URL`, `VITE_HA_URL`, `VITE_HA_DASHBOARD_PATH`,
`VITE_ENTREGAS_MARKER`. Ojo: el backend no ve las `VITE_*`, por eso `ENTREGAS_MARKER`
está duplicado en los dos lados y **tienen que coincidir**.

**Agente** (`agent/.env`): `AGENT_TOKEN` (mismo valor que en el backend), `LA_API_BASE`,
`LA_TOKEN` (solo respaldo — caduca), `ALUD_ACCOUNT`,
`COWORK_NEW_X`/`COWORK_NEW_Y`/`COWORK_TEXTO_X`/`COWORK_TEXTO_Y` (los dos clics hasta el
compositor, en fracción de pantalla; `agent.py --posicion` los mide),
`ALUD_ALLOWED_HOSTS`, `APOLLO_EXE`/`APOLLO_SERVICIO`/`APOLLO_TIMEOUT` (con las `SUNSHINE_*` como respaldo),
`VPN_TIPO`/`TAILSCALE_EXE`/`TAILSCALE_SERVICIO`/`VPN_TIMEOUT`,
`PANTALLAS_STREAMING`/`PANTALLAS_RESTAURAR`/`DISPLAYSWITCH_EXE`, `ARRANQUE_ESPERA_RED`,
`ENTREGAS_DIR` (dónde deja Cowork cada entrega; sin ella, `Entregas` dentro de la carpeta de ficheros de Cowork).
**Ya no lleva `SUPABASE_URL`/`SUPABASE_KEY`**: se quitaron a propósito (ver "Cola de jobs" en `docs/BACKEND_PATRONES.md`).

## Endpoints añadidos en septiembre de 2026

| Ruta | Auth | Qué hace |
|---|---|---|
| `POST /jarvis/atajo` | `JARVIS_TOKEN` (cabecera) o JWT | Un turno suelto de Jarvis para el Atajo de iOS. Sin historial, siempre `voz`, y dice en voz alta lo que queda pendiente de confirmar. Ver `docs/JARVIS.md` |
| `POST /programador/terminado` | servicio (`PROGRAMADOR_AVISO_TOKEN`, cabecera) | El puente del programador avisa de que un encargo ha terminado o fallado: deja el aviso al móvil por `_apuntar_aviso` (regla `programador`, fuera del presupuesto: lo pidió Mikel). El enlace al PR solo viaja si es de GitHub y de un dueño de `PROGRAMADOR_DUENOS`. Ver `docs/PROGRAMADOR.md` |
| `POST /alexa` | la firma de Amazon (`Signature-256`), más `ALEXA_SKILL_ID` y `ALEXA_DEVICE_IDS` | Lo que manda el skill «Jarvis» de un Echo. Sin `ALEXA_SKILL_ID`, 404; firma mala, vieja o repetida, 400; un Echo fuera de la lista oye que no está autorizado. Ver `docs/ALEXA.md` |
| `POST /telegram/webhook` | servicio (cabecera `X-Telegram-Bot-Api-Secret-Token` = `TELEGRAM_WEBHOOK_SECRET`) | Lo que manda el bot de Telegram. Sin secreto configurado, 401 a todo. Solo atiende a `TELEGRAM_CHAT_ID` (como chat y como remitente); lo demás, 200 mudo. Deduplica por `update_id`, contesta 200 en el acto y trabaja en segundo plano: texto y notas de voz al turno de Jarvis (boca `telegram`), y los botones Sí/No de lo que se confirma. Ver `docs/TELEGRAM.md` |
| `GET /avisos/enviados?dia=&limite=` | JWT | Los avisos que salieron ese día (por defecto hoy), con hora y con su valoración. Ventana desde la medianoche **local** |
| `GET /avisos/{id}/porque` | JWT | Los valores crudos con los que se disparó ese aviso. `motivo: null` con 200 si no se guardó |
| `GET /gasto?dias=` | JWT | Lo que ha costado el modelo, agregado por boca y por modelo, con el % cacheado y los modelos sin tarifa |
| `GET /dev/ideas` · `POST` · `PATCH /dev/ideas/{id}` · `DELETE` | JWT | La checklist de la zona dev (`ideas_dev`). Ver `docs/ZONA_DEV.md` |
| `GET /dev/despliegue?frontend=` | JWT | Qué código corre en cada sitio: el sha del backend (el fichero `VERSION` junto a `main.py`, que escribe `desplegar.sh`; la clave de la respuesta aún se llama `green`), el último commit de `main` y cuántos commits le faltan a cada uno. `frontend` es el sha que el bundle lleva horneado; se valida como sha antes de ir a la URL de GitHub. **No despliega nada** |
| `GET /dev/rendimiento` | JWT | Qué tarda y qué se repite desde el arranque: `rutas`, `salidas` (por tabla, recurso o host, sin URLs) y `tick`, con veces, mediana, p95, máximo y tiempo total. En memoria (`backend/medidor.py`) |
| `GET /dev/crons` | JWT | Todo lo que corre solo: el último run de cada workflow programado, los últimos envíos del resumen y del informe, las averías abiertas del vigilante y cuándo sondeó por última vez cada máquina |
| `GET /dev/bd` | JWT | Filas por tabla (cuenta exacta, sin traerlas) y qué migraciones están aplicadas: cruza `supabase/migrations/` según GitHub con la tabla `migraciones_aplicadas` |
| `GET /dev/config` | JWT | Qué funcionalidades tienen su configuración completa y cuáles no, con la misma lista que `check_config.py`, más la sesión de Microsoft. **Nunca devuelve el valor de una variable** |
| `GET /dev/linea?dia=` | JWT | Todo lo que pasó ese día en un solo hilo y por orden: registro, avisos enviados, cola del PC y sus etapas, ingestas de salud y correos. La ventana va en hora LOCAL. Lo que no se pueda leer sale en `sin_leer` en vez de parecer un día tranquilo |
| `GET /dev/jobs?limite=` | JWT | La cola del agente PC entera: agentes con cuánto llevan callados, los últimos jobs con sus etapas ya repartidas por `job_id` y las últimas entregas resueltas. Una tabla que no responde sale como `null`, nunca como lista vacía |
| `GET /dev/avisos?dias=` | JWT | Qué avisos salieron, la estadística de votos por regla cruzada con el gobierno de avisos (una regla silenciada sale aunque lleve semanas callada), las reglas que propuso Jarvis y las páginas vigiladas |
| `POST /dev/reconstruir` | JWT | **Despliega**. En `caja` deja un pedido en `DESPLIEGUE_DIR` que `desplegar.path` (systemd) convierte en `desplegar.sh`; como add-on, le pide al Supervisor que se reconstruya. Devuelve `motor` y `version_antes` y se va — el proceso muere a continuación. 503 si no tiene con qué (o el directorio no está montado), 429 si se acaba de lanzar otro. Nunca lo dispara un token de servicio |

| `GET /tareas` | JWT | Las tareas pendientes de la lista por defecto de Microsoft To Do, las que vencen antes primero. Apagado o sin Outlook responde 200 con `activo: false` y el motivo. Ver `docs/JARVIS.md`, «Tareas» |
| `GET /cumpleanos?dias=` | JWT | Los cumpleaños de los próximos `dias` (30 por defecto, máx. 366): de la fecha de nacimiento de los contactos de Outlook y de los eventos del calendario que lo dicen en el asunto, sin repetir. `cumple` es la edad que cumple, si se sabe el año. Una fuente caída sale en `incompleto`; apagado o sin Outlook, 200 con `activo: false` y el motivo. Ver `docs/JARVIS.md`, «Cumpleaños» |
| `GET /moodle/entregas` | JWT | Las entregas pendientes, preguntadas a Moodle en el momento (`core_calendar_get_action_events_by_timesort`): curso, `vence` en UTC-Z, `vencida` y la URL. Sin configurar o con Moodle caído responde 200 con `activo: false` y el motivo. Ver `docs/MOODLE.md` |
| `POST /moodle/sincronizar` | JWT | La pasada del tick, ahora: entregas nuevas al calendario de clases, fechas movidas a su sitio y las ya entregadas fuera del calendario. Devuelve cuántas de cada. `ok: false` con el motivo si Moodle no responde |
| `GET /moodle/uni` | JWT | El widget «Uni»: las asignaturas de este curso (empezadas hace menos de `MOODLE_CURSO_DIAS` y sin terminar, más cualquiera con algo pendiente) con su nota tal cual la da Moodle y pasada a sobre 10 con la media de lo ya corregido (`nota_10`, más `corregidas`/`evaluables`; el total de la asignatura solo si no hay notas sueltas), su progreso si lo lleva, cuántas entregas quedan y la próxima. Copia en memoria de 10 min. `incompleto` dice si faltaron las notas o las entregas; sin la lista de cursos responde `activo: false` con el motivo |

Variables nuevas: `JARVIS_TOKEN`, `ENCARGO_MAX_CHARS`, `GASTO_PERSIST`,
`GASTO_QUEUE_MAX`, `MODELO_TARIFAS`, `TARIFA_AUDIO_MINUTO`, `AUDIO_BYTES_POR_SEGUNDO`,
`TAREAS_TODO`, `TAREAS_MAX`, `MOODLE_URL`, `MOODLE_TOKEN`, `MOODLE_AL_CALENDARIO`,
`MOODLE_CADA_MIN`, `MOODLE_AVISO_HORAS`, `MOODLE_VENCIDAS_DIAS`, `MOODLE_ADJUNTO_BYTES`,
`ONEDRIVE`, `ONEDRIVE_MAX_BYTES`, `ONEDRIVE_MAX_TEXTO`, `ONEDRIVE_MAX_PAGINAS`, `CUMPLES`,
`CUMPLES_HORA`, `JARVIS_MOTOR_CHAT`, `JARVIS_CLAUDE_URL`, `JARVIS_CLAUDE_TOKEN`,
`JARVIS_CLAUDE_TIMEOUT`, `JARVIS_CLAUDE_MODELO_POTENTE`, `JARVIS_MCP_CHAT_TOKEN`, `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_CHAT_ID`, `TELEGRAM_CONTEXTO_MIN`, `TELEGRAM_BOTON_MIN`,
`TELEGRAM_VOZ_MAX_CHARS`, `TELEGRAM_TIMEOUT`, `TELEGRAM_ARCHIVO_MAX_MB`,
`TELEGRAM_ADJUNTO_MAX_MB`, `ALEXA_SKILL_ID`, `ALEXA_DEVICE_IDS`, `ALEXA_PERSON_ID`,
`ALEXA_ESPERA_S`, `ALEXA_CONTEXTO_MIN`, `ALEXA_VOZ`, `PODCAST`, `PODCAST_ESPERA_MIN`, `PODCAST_HORA_TOPE`,
`PODCAST_PALABRAS`, `PODCAST_TIMEOUT`, `PODCAST_FICHERO`, `VOZ_URL`, `VOZ_TOKEN`, `VOZ_VOZ`, `JELLYFIN_URL`, `JELLYFIN_API_KEY`,
`JELLYFIN_USER_ID`, `JELLYFIN_TIMEOUT`, `JELLYFIN_SESION_S`, `RADARR_URL`, `RADARR_API_KEY`,
`RADARR_PERFIL`, `RADARR_PERFIL_4K`, `PROWLARR_URL`, `PROWLARR_API_KEY`, `ARR_TIMEOUT`, `ARR_PRUEBA_TIMEOUT`,
`PROGRAMADOR_URL`,
`PROGRAMADOR_TOKEN`, `PROGRAMADOR_AVISO_TOKEN`, `PROGRAMADOR_DUENOS`, `PROGRAMADOR_TIMEOUT`,
`PC_MCP_URL`, `PC_MCP_TOKEN`, `PC_MCP_ESPERA_S`, `PC_VISION_MODELO`,
`FRICCION`, `FRICCION_RETENCION_DIAS`.
Todas documentadas una a una en `backend/.env.example`.

