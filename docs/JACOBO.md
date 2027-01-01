# Jacobo: el Qwen de la P100 de casa

## Qué es

Jacobo es el servidor de casa con una Tesla P100 que sirve un Qwen3.8-27B con la API de OpenAI (llama.cpp). Life Assistant lo usa de dos formas:

- **Un chat propio**: la sección Jacobo del dashboard, accesible con el botón «JACOBO» en la cabecera.
- **Tareas de fondo**: las que antes pagaban a OpenAI (revisión del correo, clasificación nocturna, borradores, etc.).

## El chat

La sección Jacobo (botón «JACOBO» de la cabecera) es un chat como los de siempre, en
blanco o negro (`src/components/jacobo/`):

- **Sesiones** en la barra lateral, con búsqueda, renombrar y borrar. Viven en este
  navegador (`sesiones.js`): el backend no guarda conversaciones.
- **Modelo**: los que sirve jacobo (`GET /jacobo/modelos`, de su `/v1/models`) y los de
  OpenAI del entorno (`JARVIS_MODEL*` y `JACOBO_MODELOS_OPENAI`). «Gestionar modelos»
  oculta los que no se quieran ver y añade a mano cualquier id de OpenAI (se valida con
  `_RE_MODELO_OPENAI` en el backend).
- **Esfuerzo**: rápido, pensar o a fondo. En Qwen es su modo pensar
  (`jacobo.con_esfuerzo`: 4.096 o 16.384 tokens de techo) y lo razonado sale plegado en
  «Razonamiento»; en los razonadores de OpenAI, `reasoning_effort`.
- **Archivos**: texto y código se leen en el navegador; PDF, Word y PowerPoint los
  convierte `POST /jacobo/extraer` (con `_texto_de_documento`, el de OneDrive); las
  imágenes las describe un modelo con visión (`_describir_imagen`), porque Qwen no ve.
  Todo entra en el mensaje marcado como DATO, y vuelve en el historial (`mensaje_enviado`).
- **Retransmitido**: `POST /jacobo/chat` es SSE como `/jarvis/voz`: `herramienta` antes
  de usar cada una, `aviso` si jacobo no contesta y responde OpenAI, y `fin` (con `tokens_s`, la velocidad
  de escritura del turno, que sale en el pie de cada respuesta).

Por dentro es el MISMO bucle de Jarvis (`_jarvis_turno_bruto` con `motor` jacobo u
openai), con:

- El mismo prompt
- La misma frontera de confirmación
- El mismo bloqueo tras texto ajeno
- `/jarvis/ejecutar` para lo propuesto

Cambia el cliente (`jacobo.cliente()`), el modelo, más vueltas (`JACOBO_MAX_VUELTAS`) y más techo (`JACOBO_MAX_TOKENS`), y una nota al prompt que le dice que se llama Jacobo.

## Las herramientas: todas, más buscar y usar

Desde el 2027-01-01 (Qwen4-35B) ve TODAS las herramientas de Jarvis, más `buscar_herramientas` y `usar_herramienta`. En el examen de 125 casos acierta 99-101 así y 72 con el núcleo corto: Qwen4 no busca, tira de la primera que ve (`agenda`, 26 veces). Qwen3.8 con el núcleo corto sacaba 90. Mediana, 2,5 s por caso frente a 23 s.

**El núcleo corto** (`JACOBO_NUCLEO=corto`: las ~8 de `jacobo.NUCLEO` y el resto buscando) se queda para modelos que leen despacio, como Qwen3.8 si se vuelve a él. **Por qué existía**: llama.cpp no reutiliza la caché entre turnos con este modelo, así que cada turno relee el prompt entero. Medido contra el Qwen real: con 35 herramientas, unos 7.900 tokens de prompt y ~59 s por mensaje; con 8, unos 3.000. Qwen ya demostró que encuentra el resto con `buscar_herramientas`.

- `usar_herramienta` se desenvuelve (`jacobo.desenvolver`) ANTES de la confirmación, el bloqueo tras texto ajeno y el despacho: la frontera ve la herramienta de verdad, nunca la envoltura.
- `buscar_herramientas` se contesta en el bucle y no cuenta como herramienta usada.

## El lienzo

Si Jacobo escribe un programa (un bloque ```` ```html ```` con una página de verdad), se abre al lado del chat: se ve
el código crecer con sus t/s y, al cerrarse el bloque, arranca. Cada cambio que se le pide es una versión más.
`programa.js` lo saca del texto y lo encierra; `Lienzo.jsx` es el panel. `JACOBO_NOTA_SISTEMA` le dice que lo escriba
él en vez de llamar a `encargar_proyecto`.

**Lo que no se puede relajar.** Lo escribe un modelo que puede haber leído texto de cualquiera:

- El iframe va con `sandbox="allow-scripts allow-pointer-lock"` y **nunca** `allow-same-origin`: con las dos, el
  programa leería el token del dashboard.
- El documento lleva por delante una política con `default-src 'none'`: no puede pedir nada a internet ni a la API.
- Navegar a otra página no lo impide la política: a la segunda carga, `Lienzo.jsx` quita el marco.
- Sus errores llegan por `postMessage` y solo se aceptan si vienen de ese iframe. «Que lo arregle» los manda a Jacobo,
  recortados y solo si se pulsa.

El texto se retransmite (`texto` y `pensando`, con `tokens_s` en cada trozo) y el chat lo pinta diez veces por segundo.

## La caché y las ranuras

llama.cpp guarda la caché del prompt por ranura, y jacobo tiene solo dos (con MTP no
caben más: ver abajo):

- El chat usa siempre `JACOBO_RANURA_CHAT` (0), y **nadie más la toca**.
- Todo lo demás va fijado a la 1: el fondo (`JACOBO_RANURA_FONDO`), la cartelera, opencode
  y la cuadrilla de programación.
- La 2 (desde que hay tres) es de las misiones, el router y el cerebro y, con el parche 67 del teléfono, de las
  instrucciones del suplente de las llamadas: 23.700 tokens que se quedan leídos mientras nadie más la use.

**Las tres comparten 98.304 tokens, y cuando no caben PXA vacía la 0, la del chat** (medido el 2027-01-01). Con el chat
(~35.500) y el teléfono (23.700) leídos, a la 1 le quedan unos 39.000 antes de que el chat tenga que releerlo todo.

Por qué importa: con este modelo (híbrido, con estado recurrente) la caché no se puede
recortar a un punto cualquiera, solo volver a uno de los pocos puntos guardados. Si otra
petición entra en la ranura del chat, la borra, y el mensaje siguiente relee el prompt
entero (~3.500 tokens, ~16 s) y además espera su turno. Medido el 2026-12-02: con la
cartelera usando la ranura 0, un mensaje tardó 202 s. Con la ranura para él solo, el
segundo turno relee unas decenas de tokens. Ni mover la hora al final ni `--cache-ram`
cambian esto: lo único que funciona es no compartir la ranura.

El servidor va con MTP (decodificación especulativa) y 2 ranuras: 31-37 t/s con una
petición sola y ~42 en total con dos, frente a 28 y ~30 sin MTP con 4 ranuras. Con 4
ranuras el MTP no tiene memoria para sus puntos de guardado y va más lento que sin él.

El modo pensar va apagado (`enable_thinking: false`).

## De fondo, sin que se note

`jacobo.ClienteFondo` es un sustituto del cliente de OpenAI: prueba jacobo y, si falla (apagado de 00:30 a la mañana, colgado, sin configurar), sigue con OpenAI con la petición original y deja de intentarlo `JACOBO_PAUSA_CAIDO` segundos. La conexión tiene 5 s de margen para no bloquear si jacobo está apagado. Con imágenes va siempre a OpenAI. Lo de jacobo no se apunta como gasto (`usage = None`).

**Lista de dónde se usa hoy**:

- La revisión del correo (`_revisar_correo`)
- La clasificación nocturna (`_noche_clasificar`)
- Los borradores de respuesta (`_redactar_respuesta`)
- El resumen de las llamadas a terceros (`_resumir_tercero`)
- La destilación de memoria (`_quizas_destilar`)
- Los pendientes y la preparación de WhatsApp (`_wa_prep_pedir`, `_wa_pend_preguntar`)

**Fuera a propósito, por velocidad o por imagen**:

- La conversación de las llamadas
- La vigilancia de WhatsApp (avisa en el momento)
- Las cámaras
- La extracción de ideas

## Si jacobo no contesta en el chat

Contesta OpenAI y la respuesta lo dice (`motor_aviso`).

## Variables

| Variable | Descripción |
|----------|-------------|
| `JACOBO_URL` | La URL OpenAI-compatible del llama-server de jacobo, acabada en /v1 |
| `JACOBO_CLAVE` | La clave de ese servidor |
| `JACOBO_MODELO` | El modelo que sirve (qwen3.8-27b) |
| `JACOBO_RANURA_CHAT` | Ranura de llama.cpp reservada al chat (0) |
| `JACOBO_RANURA_FONDO` | Ranura para las tareas de fondo (1, la de todo lo que no es el chat) |
| `JACOBO_FONDO` | 1 = las tareas de fondo prueban jacobo antes que OpenAI |
| `JACOBO_TIMEOUT` | Segundos de espera del chat (300) |
| `JACOBO_TIMEOUT_FONDO` | Segundos de espera de las tareas de fondo (180) |
| `JACOBO_PAUSA_CAIDO` | Segundos sin intentar jacobo tras un fallo (600) |
| `JACOBO_MAX_VUELTAS` | Vueltas del bucle herramienta→modelo (12) |
| `JACOBO_MAX_TOKENS` | Techo de la respuesta (16000: cabe un programa de un archivo). Lo que piensa va aparte y se suma |
| `JACOBO_NUCLEO` | Herramientas a la vista: vacío = todas, `corto` = `NUCLEO`, o una lista separada por comas |
| `JACOBO_MAX_HISTORIAL` | Mensajes de historial que admite la sección (40) |
| `JACOBO_MAX_TEXTO` | Caracteres por mensaje, adjuntos incluidos (120.000) |
| `JACOBO_MAX_CUERPO` | Bytes de una petición a `/jacobo/chat` (8 MB) |
| `JACOBO_MAX_ARCHIVO` | Bytes de un archivo para `/jacobo/extraer` (20 MB) |
| `JACOBO_MODELOS_OPENAI` | Modelos de OpenAI que ofrece el selector, además de los de Jarvis |
