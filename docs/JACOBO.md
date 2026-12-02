# Jacobo: el Qwen de la P100 de casa

## Qué es

Jacobo es el servidor de casa con una Tesla P100 que sirve un Qwen3.8-27B con la API de OpenAI (llama.cpp). Life Assistant lo usa de dos formas:

- **Un chat propio**: la sección Jacobo del dashboard, accesible con el botón «JACOBO» en la cabecera.
- **Tareas de fondo**: las que antes pagaban a OpenAI (revisión del correo, clasificación nocturna, borradores, etc.).

## El chat

El dashboard manda `POST /jarvis` con `motor: "jacobo"`. Es el MISMO bucle de Jarvis (`_jarvis_turno_bruto`), con:

- El mismo prompt
- La misma frontera de confirmación
- El mismo bloqueo tras texto ajeno
- `/jarvis/ejecutar` para lo propuesto

Cambia el cliente (`jacobo.cliente()`), el modelo, más vueltas (`JACOBO_MAX_VUELTAS`) y más techo (`JACOBO_MAX_TOKENS`), y una nota al prompt que le dice que se llama Jacobo.

## Las herramientas: núcleo + buscar y usar

Qwen ve ~8 herramientas (`jacobo.NUCLEO`) más `buscar_herramientas` y `usar_herramienta`, con las que llega a TODAS las de Jarvis (más de 150).

**Por qué**: llama.cpp no reutiliza la caché entre turnos con este modelo, así que cada turno relee el prompt entero. Medido contra el Qwen real: con 35 herramientas, unos 7.900 tokens de prompt y ~59 s por mensaje; con 8, unos 3.000. Qwen ya demostró que encuentra el resto con `buscar_herramientas`.

- `usar_herramienta` se desenvuelve (`jacobo.desenvolver`) ANTES de la confirmación, el bloqueo tras texto ajeno y el despacho: la frontera ve la herramienta de verdad, nunca la envoltura.
- `buscar_herramientas` se contesta en el bucle y no cuenta como herramienta usada.

## La caché y las ranuras

llama.cpp guarda la caché del prompt por ranura, y jacobo tiene solo dos (con MTP no
caben más: ver abajo):

- El chat usa siempre `JACOBO_RANURA_CHAT` (0), y **nadie más la toca**.
- Todo lo demás va fijado a la 1: el fondo (`JACOBO_RANURA_FONDO`), la cartelera, opencode
  y la cuadrilla de programación.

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
| `JACOBO_MAX_TOKENS` | Techo de la respuesta (1200) |
| `JACOBO_NUCLEO` | Lista de herramientas del núcleo separadas por comas (si no está, usa `NUCLEO`) |
