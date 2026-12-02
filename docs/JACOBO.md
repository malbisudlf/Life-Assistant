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

llama.cpp guarda la caché del prompt por ranura:

- El chat usa siempre `JACOBO_RANURA_CHAT` (0)
- El fondo usa `JACOBO_RANURA_FONDO` (3)
- La cuadrilla de programación usa la 1-3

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
| `JACOBO_RANURA_FONDO` | Ranura para las tareas de fondo (3) |
| `JACOBO_FONDO` | 1 = las tareas de fondo prueban jacobo antes que OpenAI |
| `JACOBO_TIMEOUT` | Segundos de espera del chat (300) |
| `JACOBO_TIMEOUT_FONDO` | Segundos de espera de las tareas de fondo (180) |
| `JACOBO_PAUSA_CAIDO` | Segundos sin intentar jacobo tras un fallo (600) |
| `JACOBO_MAX_VUELTAS` | Vueltas del bucle herramienta→modelo (12) |
| `JACOBO_MAX_TOKENS` | Techo de la respuesta (1200) |
| `JACOBO_NUCLEO` | Lista de herramientas del núcleo separadas por comas (si no está, usa `NUCLEO`) |
