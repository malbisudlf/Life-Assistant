# La llamada, a más (2026-12-21)

Seis mejoras del teléfono que eligió Mikel después de repasar un mes de llamadas suyas (del 20
de noviembre al 21 de diciembre): 146 frases, 15 veces «no le he entendido», ocho turnos para
mandar un WhatsApp y media hora de encargos apuntados de uno en uno. Son el **parche 59** de la
voice-app y del puente (`telefono/PARCHES.md`), la sección «LA LLAMADA, A MÁS» de
`backend/main.py` y su lógica pura en `backend/llamada.py`.

| Qué | Cómo se usa | Dónde vive |
|---|---|---|
| Tome nota | «Toma nota», lo suelta todo, «ya está» | `lib/dictado.js`, `encargos_lote` |
| Audios de WhatsApp | «Mándale un audio a X», «ponme el audio de X» | `lib/nota-voz.js`, `lib/ogg-opus.js`, puente (`audios.go`) |
| Descolgar sabiendo | Nada: llama y ya | `lib/saludo.js`, `GET /telefono/saludo` |
| Trabajar mientras hablan | Nada, o «vete mirando…» | `lib/trabajos.js`, `claude-api-server/trabajos.js` |
| La voz con tonos | Sola, o «háblame bajito» | `lib/tonos.js`, `tts-service.js` |
| El oído con su voz | «Entrena el oído» | `lib/corpus.js`, `lib/entreno-oido.js`, `telefono/oido/corpus/` |

Cada una se apaga por separado (ver «Interruptores») y, apagada, la llamada es la de antes.

## Tome nota: varias cosas y un solo sí

Un turno normal se cierra a los 0,7-1,2 s de silencio y a los 25 s de hablar. En el dictado
no: cada trozo se transcribe según cae y no se contesta a ninguno. Acaba con «ya está», «eso
es todo» o 12 s de silencio; «olvídalo», como frase entera, lo tira; y si se corta la llamada,
lo dicho queda como una idea.

Entonces va todo junto a Claude, que llama UNA vez a `encargos_lote`. La herramienta no hace
nada: el backend describe cada pieza con las mismas comprobaciones que si fuera sola, las lee
agrupadas y pregunta «¿Todo?».

- **La lista es cerrada** (`llamada.LOTE_HERRAMIENTAS`): citas, tareas, recordatorios, alarmas,
  notas, memoria y WhatsApp. Ni puertas, ni llamadas, ni casa, ni código.
- **Lo que se aprueba suena entero**: cada WhatsApp, con a quién y su texto.
- **Una pieza mala no propone ninguna** y el error dice cuál, para que Claude la corrija.
- **Una que falla al hacerse no se lleva a las demás**, y se dice («Hecho todo menos…»).
- **Corregirlo es otro lote entero**; el anterior se retira solo (`_lote_relevar`), para que
  su botón no quede en el móvil a un toque de hacerlo dos veces.

## Los nombres (2026-12-24)

El roce que más se repetía en las llamadas de verdad: en 7 de 49 (del 21 de noviembre al 24 de
diciembre) hubo que buscar a alguien dos o más veces, o Jarvis dijo que no estaba y sí estaba. El
puente de WhatsApp solo busca un trozo seguido de texto, y los contactos, palabras exactas.

`backend/nombres_voz.py`, con dos escalones que no se mezclan:

1. **Encaja**: todas las palabras, en cualquier orden, sin tildes, o escritas de otra forma que
   suena igual («Eric» y «Erik»). Es él.
2. **Se parece**: solo si no hay nadie en el primero. Va marcado y se pregunta.

| Dónde | Qué hace con lo que solo se parece |
|---|---|
| `whatsapp_chats` | Lo devuelve con una nota: dile el nombre y pregúntale. Todo en una llamada |
| `llamar_a_alguien` | Si suena claro (0,80) y es uno solo, va en la pregunta: «¿Llamo a X?» |
| «Ponme con X» | Ahí no hay pregunta: «No encuentro a X, señor. ¿Será Y?», y su sí vale 90 s |
| `recado_encargar`, `recordarme_con_alguien` | Nunca adivinan; el recado dice a quién se parece |

Con media agenda sin leer (iCloud caído) o si lo dicho suena a un vetado (`TERCEROS_NUNCA`), nadie
se parece a nadie: sería ofrecerle a otro.

Los grupos se dicen ya por su nombre (limpio y en cuatro palabras, `_wa_nombre_seguro`). «El grupo
que encaja con «X»» era de cuando la sesión del teléfono tenía terminal, y Mikel no podía saber
cuál se había encontrado.

**Medido** el 2026-12-24 con el simulador, contra lo que había en producción: los seis casos fijos sacados
de estos roces, cuatro veces cada uno, pasan de 9 a 24 de 24 y el turno mediano de 3,8 a 2,5 s (con el
parche 61 puesto). Las tres noches improvisadas, dos veces, se quedan casi igual: de 13 a 14 de 16.
De los dos que fallan, uno es del caso (pide «el viernes, no mañana» y mañana era viernes) y el otro
no: con «manda a Ane que hoy no llego al estudio» preguntó a qué no llegaba.

## Audios de WhatsApp de verdad

Mandar una frase dependía de que el oído la entendiera. Un audio no: va **su voz**.

```
«mándale un audio a Aimar»
  Claude: whatsapp_chats → whatsapp_audio_grabar → 🎙️ GRABAR: <id>
  voice-app: «Audio a Aimar, tras la señal» → graba → «¿Lo mando?» (sí, no, repetir, ponlo)
  POST /telefono/nota-voz (Ogg/Opus) → puente /enviar_audio → WhatsApp, como nota de voz
«ponme el audio de Ane»
  Claude: whatsapp_audios → 🔊 AUDIO: <id> → GET /telefono/nota-voz/oir → puente /audio
```

- **Claude elige a quién o cuál, y nada más.** El audio va con `TELEFONO_CONFIRMAR_TOKEN`, que
  Claude no tiene; el sí lo decide la lista cerrada de siempre. Un id vale para un envío.
- **Lo que dice el audio que se pone no lo ve Claude**: es texto de otro, como un WhatsApp.
- **Nada toca el disco del backend ni de la voice-app.** El que se escucha pasa por la caché de
  FreeSWITCH, en caja. El puente guarda de cada nota recibida la llave para bajarla (como con
  los documentos), no el audio, con la misma retención. **Solo las que lleguen desde ahora**: de
  las viejas no hay llave.
- La voice-app no tiene ffmpeg: codifica con `opusscript` (libopus en WebAssembly) y el Ogg se
  escribe a mano. 2 s de voz, 55 ms.

## Descolgar sabiendo a qué llama

Al entrar la llamada se piden a la vez el contexto de Claude y el saludo. Si el saludo llega en
700 ms, sustituye a «A su servicio, señor.»; si llega mientras suena, va detrás; si no, nada.

| Motivo | Cuándo | Qué dice |
|---|---|---|
| `perdida` | Jarvis le llamó hace menos de 30 min y no lo cogió | Lo que quería decirle |
| `garaje` | El móvil está a la puerta y no consta que lleve rato en casa, con la puerta cerrada | «Bienvenido, señor. ¿Abro la puerta del garaje?» |
| `parking` | Laborable de 7:30 a 16:00, fuera de casa y de la uni, a menos de 8 km de Deusto | Las plazas libres y, si ya se sabe, las que habrá al llegar |
| `habito:…` | Tres llamadas o más empezadas igual, en el mismo sitio y franja, y el 60 % de ellas | Lo siguiente de la agenda, o el parking |

- **Lo que abre algo pregunta.** El garaje pasa por la misma propuesta y el mismo sí de siempre.
- **Fallar cuesta una frase**, así que cada motivo que falla tres veces seguidas se calla dos
  semanas. Acertar o fallar sale de lo primero que hace él después.
- Se guarda hora, sitio, motivo y el nombre de la primera herramienta (`SALUDOS_FICHERO`): ni
  lo que dijo ni coordenadas.
- Va también en la llamada a demanda del coche (`/telefono/modo-coche?escucha=normal`).

## Trabajar mientras hablan

Una pregunta larga era música de espera y, a los 30 s, «eso ha tardado demasiado». Ahora:

- **Sola**: si Claude no ha contestado en `FONDO_MS` (9 s), ese proceso sigue con lo suyo y la
  conversación se muda a **una copia de la sesión** (`claude --resume --fork-session`). Medido en
  caja el 2026-12-21: la copia contesta en 1,3 s y recuerda lo hablado.
- **A propósito**: Claude pone `⏳ APARTE: <encargo>` y sigue; lo hace una copia.

Cuando acaba, se dice entre frase y frase, nunca encima de lo que él esté diciendo. Si ya ha
colgado, el backend le llama (`POST /telefono/trabajo-hecho`, seis por hora como mucho; por
encima, al móvil).

- **Cada copia tiene su propio `?llamada=`**, y por tanto su propia frontera de lo ajeno: si no,
  una frase nueva limpiaría el turno de la que está leyendo WhatsApp de otros. Un encargo
  aparte lleva los permisos de la frase con la que él lo pidió, y nada más.
- Dos a la vez por llamada y cinco minutos cada uno. En la llamada a tres no hay.

## La voz con tonos

Claude pone, si viene a cuento, `🎭 TONO: susurro` (o `urgente`, `ironico`). Lo dice Fish, que
entiende la indicación escrita delante: primer sonido a ~320 ms, igual que sin tono. Si Fish
falla, la frase sale con la voz de siempre.

- De 0 a 7 **y en casa**, la llamada entera va en voz baja. En el coche no.
- Las llamadas por una avería van en `urgente` (`_llamar(..., tono=)`).
- **No se han entrenado voces de Piper con tono.** Ahorrarían una décima por frase a cambio de
  tener a Qwen parado horas. Si algún día se quiere sin internet, `VOZ_ANIMOS`
  (`piper:es_ES-jarvis-{tono}-medium`) las pone delante.

## El oído con su voz

Lo que le dice a Jarvis se guarda (WAV y lo que se entendió) en `~/telefono-oido` de caja, y
cada noche a las 23:45 se va a `jacobo:/mnt/media/oido-mikel` y se borra de aquí. **Solo sus
turnos**: nunca lo oído dormido sin nombrarle ni lo que dice un tercero.

Hablando como siempre salen unos diez minutos al mes, y para afinar hace falta del orden de una
hora. Por eso existe **«entrena el oído»**: Jarvis dice una frase con los nombres de su gente y
sus órdenes, él la repite, y queda con su texto exacto. Treinta frases, unos cuatro minutos.

`python3 medir.py /mnt/media/oido-mikel` (en jacobo) dice los minutos reunidos, qué parte de las
palabras falla y cuáles. **El entrenamiento no está escrito**: sin material no hay con qué
probarlo, y esa cifra es la que dirá si sirve.

## Interruptores

| Dónde | Variable | Qué apaga |
|---|---|---|
| `backend.env` | `SALUDO=0` | Adivinar a qué llama (el tono bajo de madrugada sigue) |
| `backend.env` | `TELEFONO_ATAJO=0` | Contestar al acabar la herramienta (parche 61, en `telefono/PARCHES.md`) |
| `~/.claude-phone/.env` | `SALUDO=0`, `DICTADO=0`, `TONOS=0`, `CORPUS=0` | Cada cosa en la llamada |
| `~/.claude-phone/.env` | `FONDO_MS=0` | Soltar solo los turnos largos (`⏳ APARTE` sigue) |

## Lo que falta por ver en una llamada real

El corte del dictado con el ruido del coche, el volumen del susurro por el manos libres, y si
el saludo del parking acierta el trayecto. El micro del móvil a 16 kHz para los audios ya va
(Opus de punta a punta desde el parche 50).
