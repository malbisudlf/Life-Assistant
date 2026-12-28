<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# El Jarvis de escritorio

Un reactor junto a la barra de tareas del PC: se mantiene **Ctrl + Alt izquierdos**, se
habla, se suelta y Jarvis contesta con su voz y en un bocadillo. Es el «Roamies con mi
Jarvis» que pidió Mikel el 2026-11-12: **el mismo Jarvis, otra boca**, no un segundo
asistente. La fase 1 (oír, pensar, hablar) es del 2026-11-20; las fases 2-4 (manos en otras
apps, dibujar sobre la pantalla, tutoriales) del 2026-11-21: ver «Las manos y el lienzo».

## Las piezas

| Fichero | Qué |
|---|---|
| `agent/escritorio.py` | La ventana (Tk: el reactor transparente, el bocadillo, la contraseña), el micrófono, el oído, el turno y la voz |
| `agent/escritorio_logica.py` | Lo que decide, sin ventanas: la tecla, los eventos del turno y el corte en frases. Sus tests, `tests/backend/test_escritorio.py` |
| `agent/lienzo.py` | El lienzo: marcas, tarjetas y tutoriales encima de la pantalla, dentro del mismo proceso que el reactor. Escucha a `pc_mcp.py` en 127.0.0.1 |
| `agent/lienzo_logica.py` | Lo que decide el lienzo, sin ventanas: el esquema cerrado de marcas, tarjetas y pasos, dónde va cada etiqueta sin tapar nada y cuándo avanza un tutorial. Sus tests, `tests/backend/test_lienzo.py` |
| `agent/manos.py` | Las manos finas: botones y campos por su nombre con UI Automation, y sus frenos. Sus tests, `tests/backend/test_manos.py` |
| `agent/instalar_escritorio.ps1` | Instala `requirements-escritorio.txt` en el entorno de `~/.jarvis-pc` y deja el acceso directo en Inicio |

## Cómo funciona

1. **Oír**: al pulsar se abre el micrófono (PCM a 16 kHz) y un WebSocket a `/voz/oido` del
   backend, el puente al Whisper de jacobo que ya usa la llamada del navegador. Lo grabado
   antes de conectar sale primero. Al soltar, `{"tipo": "fin"}` y llega el texto. En el PC
   no corre ningún modelo (memoria «sin IA en el PC»).
2. **Pensar**: lo piensa **Claude**, como Telegram, y **retransmitido**: `/jarvis/voz` con
   `JARVIS_VOZ_MOTOR=claude` en el backend (ver «El turno retransmitido» en `docs/JARVIS.md`),
   con OpenAI de reserva si Claude no puede empezar. Va diciendo cada frase según se
   escribe, y el relleno («Miro la agenda.») mientras usa una herramienta. Lleva los
   últimos 12 turnos de esta sesión, en memoria (al cerrar se olvidan, como el chat). Lo
   que Jarvis deja propuesto se aprueba en el dashboard o en el móvil: aquí no hay botón.
3. **Hablar**: cada frase entera va a `/voz/decir` (Fish con Azure detrás) y suena por MCI
   de Windows. La siguiente se pide mientras suena la anterior.

Ningún endpoint nuevo: funciona con el backend tal como está.

**Solo aparece al hablarle** (2026-11-20, a petición de Mikel): en reposo el reactor se
oculta y no se dibuja (no gasta nada; despierto, unos 65 MB y menos del 0,1 % de CPU). Ctrl +
Alt lo trae, y se queda mientras oye, piensa, habla o enseña la respuesta. «Dejarlo siempre a
la vista», en el menú del botón derecho (con él a la vista), lo fija (`siempre_visible` en
`escritorio.json`). La regla, en `debe_verse` de `escritorio_logica.py`.

**«Se ha roto el turno» el día que se estrenó** no era de aquí: el backend mandaba 139
herramientas a OpenAI, que admite 128, y todos los turnos por OpenAI fallaban. Ver
`_esquema_openai` en `backend/main.py`.

## Lo que no se puede relajar

- **AltGr no cuenta.** Para Windows es Ctrl + Alt, y con ella se escribe la @. Y si
  mientras se mantiene se pulsa otra tecla, era un atajo (Ctrl + Alt + Supr): se cancela y no
  se vuelve a armar hasta soltar. Por debajo de 0,25 s, también se cancela.
- **La sesión es la del dashboard**, con su contraseña escrita por él en la ventanita (no se
  guarda) y el JWT de 30 días en `~/.jarvis-pc/escritorio.json`, fuera de OneDrive. Cuando
  caduca, el reactor se pone gris y la vuelve a pedir: nada se queda mudo sin decirlo.
- **El micrófono solo está abierto mientras se habla.** Dejarlo abierto ahorraría unas
  décimas al empezar, pero Windows enseñaría el micro en uso todo el día.

## Ponerlo en marcha

```powershell
powershell -ExecutionPolicy Bypass -File agent\instalar_escritorio.ps1
```

y arrancarlo (o reiniciar). La dirección del backend la toma de `LA_API_BASE` en
`agent/.env` (o `JARVIS_BACKEND` en `~/.jarvis-pc/escritorio.env`). El registro, sin
contenido de las conversaciones, en `~/.jarvis-pc/escritorio.log`.

En el PC de **otra cuenta** no se clona nada: se pega una línea, y las manos van por un enlace que abre
él (`agent/enlace.py`). Ver «Su PC» en `docs/CUENTAS.md`.

Para probarlo sin tocar la sesión de verdad: `JARVIS_ESCRITORIO_DIR` apunta a otra carpeta
y `JARVIS_BACKEND` a un backend de mentira. Así se probó el 2026-11-20: Ctrl + Alt
inyectados con `keybd_event`, y llegaron el audio, la frase, el turno y las dos frases a la
voz.

**Ojo al capturar la pantalla**: el reactor y el bocadillo son ventanas con transparencia y
`pc_pantalla` (mss) no las ve. Una captura con `CopyFromScreen` sí.

## Las manos y el lienzo (fases 2-4, 2026-11-21)

Lo que Roamies hace sobre la pantalla, hecho con el Jarvis de siempre: **pulsar y rellenar
por nombre, dibujar encima de lo que está mirando y enseñarle a hacer algo paso a paso**.
Se pide hablando al reactor, por Telegram o en el chat («¿dónde se cambia la fuente en
Word?», «enséñame a poner el modo oscuro», «pulsa Guardar», «ponme mi sueño encima»).

| Herramienta (backend → MCP del PC) | Qué hace | Nivel del MCP |
|---|---|---|
| `pc_elementos` → `elementos` | Los botones, campos, pestañas y menús de la ventana de delante, por su nombre | `mirar` |
| `pc_pulsar` → `pulsar` | Pulsa uno por su nombre (Invoke, Select, Toggle o Expand de UI Automation; si no tiene ninguno, un clic en su centro) | `usar` |
| `pc_rellenar` → `rellenar` | Escribe en un campo por su nombre (ValuePattern), sin pulsar Intro | `usar` |
| `pc_dibujar` → `dibujar` | Anillos que laten, cajas y flechas con etiqueta alrededor de un botón; tarjetas con líneas, barras o una serie | `usar` |
| `pc_tutorial` → `tutorial` | Hasta 12 pasos: rodea el botón, lo dice con la voz de Jarvis, espera a que lo pulse; el reactor vuela junto al paso. Esc lo corta | `usar` |
| `pc_diagrama` → `diagrama` | Un diagrama de flujo o un esquema que se traza solo en una pizarra flotante, y luego se recorre (ver «Las pizarras») | `usar` |
| `pc_traza` → `traza` | Un código paso a paso, como un depurador: la línea, las variables y una nota | `usar` |
| `pc_tabla` → `tabla` | Una comparativa con ✓/✗, la ganadora rodeada y la conclusión al pie | `usar` |
| `pc_linea_tiempo` → `linea_tiempo` | Hitos sobre una línea que se traza de izquierda a derecha | `usar` |
| `pc_cerrar_pizarras` → `cerrar_pizarras` | Cierra todas las pizarras | `usar` |

**Por nombre y no por coordenadas.** El modelo que mira las capturas (`pc_pantalla`) las
describe en texto y no da coordenadas fiables, y una ventana se mueve. UI Automation (la
accesibilidad de Windows, con `comtypes`) da el botón «Guardar» esté donde esté: 135
elementos de un Edge con YouTube en 0,26 s, también en la pantalla 4K al 125 %.

**Los frenos viven en el PC**, donde ningún modelo los salta:

- **Lo irreversible no se pulsa** (`manos.es_irreversible`): enviar, comprar, pagar,
  borrar, publicar, transferir, firmar, suscribirse, desinstalar, confirmar, «Submit»… en
  español e inglés.
  «Aceptar» no está: cierra mil diálogos inofensivos al día, y la orden peligrosa es la que
  lo precede. Lo que no se pulsa se SEÑALA con `pc_dibujar`, y lo pulsa él.
- **Las contraseñas no se rellenan** (campos `IsPassword`).
- **Lo ajeno**, en el backend como siempre: los nombres de los botones los pone cada web,
  así que `pc_elementos` es de `_HERRAMIENTAS_AJENAS`. Tras leerlos se puede dibujar y
  guiar (solo pintan), pero pulsar y rellenar solo si él lo pide en su mensaje
  (`_AJENO_SI_LO_PIDES`): rellenar es por donde saldría lo leído a un formulario ajeno.

`pulsar` y `rellenar` son de nivel `usar` y no `total` porque no son teclado ni ratón
libres: solo lo que tiene nombre en la ventana de delante, sin lo irreversible. El
teléfono no las ve (no hay pantalla delante en el coche).

**El lienzo es una ventana que deja pasar los clics** (`WS_EX_TRANSPARENT`, además de
`NOACTIVATE`: nunca roba el foco), del tamaño justo de lo que enseña y solo mientras lo
enseña. Las etiquetas se colocan sin tapar ningún botón marcado ni otra etiqueta
(`lienzo_logica.colocar`). `pc_mcp.py` le habla por 127.0.0.1 con el puerto y un token
aleatorio que el reactor deja al arrancar en `~/.jarvis-pc/lienzo.json`; si el reactor no
está abierto, lo arranca y espera a ese fichero.

**Píxeles físicos (per-monitor v2).** El reactor era «system aware», y con la segunda
pantalla al 125 % las marcas habrían caído desplazadas: los rectángulos de UI Automation son
físicos. Ahora el proceso entero es per-monitor v2; en la pantalla al 125 % el reactor se ve
un poco más pequeño, que es el precio.

**Un tutorial no espera a que acabe**: la herramienta vuelve enseguida («en marcha») y el
lienzo lo lleva solo. En cada paso busca el botón cada 0,6 s hasta 12 s (el diálogo que
abre el paso anterior tarda) y luego cada 1,5 s mientras dure, por si la ventana se mueve.
Si no lo encuentra, deja el texto junto al reactor y vale cualquier clic. Un paso «mira»
sigue 1,5 s después de decirse. Un paso sin hacer en 3 minutos se abandona. Esc, en
cualquier sitio, lo corta.

**Probado el 2026-11-21** en el PC de Mikel con una ventana de prueba (WinForms) y un reactor
de pruebas sin voz: `elementos`, `pulsar` (botón y casilla), `rellenar`, el freno con
«Enviar», marcas y tarjeta capturadas con `CopyFromScreen`, y un tutorial de tres pasos
avanzado con clics de verdad que atravesaron el lienzo.

## Las pizarras (2026-11-29)

### Los diagramas

Mikel, con un vídeo delante en el que un asistente pintaba la búsqueda binaria junto al
código: «cuando le pida un diagrama de algo, o crea que es más conveniente, que lo dibuje
en pantalla». Jarvis llama a `pc_diagrama` con **nodos** (texto corto y una forma: `caja`,
`decision`, `inicio`, `fin`; tono `bien`, `mal` o `aviso` para colorear) y **flechas**
entre ids con una etiqueta corta («sí», «no», «repetir»). La descripción de la
herramienta le pide usarla también sin que se lo pidan cuando algo con pasos, decisiones,
bucles o piezas conectadas se entiende mejor dibujado, y explicarlo de palabra mientras se
traza, sin leer las cajas. El teléfono no la ve.

- **La maqueta la hace el PC, no el modelo** (`agent/diagrama_logica.py`, lógica pura,
  `tests/backend/test_diagrama.py`): un «por capas» sin nodos ficticios. Las flechas que
  cierran un ciclo se apartan (DFS desde los nodos sin entrada, en el orden en que llegan);
  el resto da la fila por el camino más largo; el orden en la fila, por baricentro para
  cruzar poco; y cada caja se centra bajo sus padres sin pisar a sus vecinas. Los bucles
  suben por un carril propio a la derecha y entran por la derecha de su destino; si la
  caja de la que salen no es la última de su fila, salen por arriba, por el pasillo entre
  filas, para no atravesar a su vecina. Un modelo no da coordenadas fiables: por eso solo
  manda el grafo.
- **Se dibuja como en una pizarra** (`agent/diagrama.py`): fila a fila, cada caja crece y
  se enciende, y las flechas se trazan con una punta de rotulador; los bucles, al final.
  Colores por forma y tono (cian, ámbar para las preguntas, verde y rojo para los finales).
- **Esta ventana sí se toca**, a diferencia del lienzo: se arrastra por cualquier sitio, ○
  la fija (no se va sola), ⤢ la amplía (×1,45, sin volver a animar) y ✕ la cierra. Nunca
  roba el foco (NOACTIVATE). Se va sola a los 10 minutos si no está fijada. Sale en la
  pantalla del ratón y, si no cabe, encoge hasta el 55 %. Un diagrama nuevo sustituye al
  anterior, en el mismo sitio si él lo había movido; `pc_diagrama` sin nodos lo cierra.
- **Esquema cerrado**, como las tarjetas: hasta 18 nodos y 30 flechas, textos recortados,
  formas de una lista, flechas solo entre ids que existen. Texto y nada más.
- **Se coloca con `SetWindowPos`, no con `geometry`**: con el estilo extendido cambiado, Tk
  no movía la ventana a coordenadas negativas (la pantalla de la izquierda) y se quedaba
  fuera de la vista. Y los HWND van como `wintypes.HWND`: un `-1` pasado como entero de
  32 bits no es `HWND_TOPMOST` y SetWindowPos fallaba en silencio.

**Probado el 2026-11-29** en el PC de Mikel por el camino de verdad (`pc_mcp.diagrama` →
`POST /diagrama` del reactor), en las dos pantallas, con la búsqueda binaria del vídeo
(8 nodos, 9 flechas, dos bucles); y ampliar, fijar y cerrar en un banco aparte con la misma
ventana.

### Las demás pizarras

Mikel, al ver los diagramas: «añade más funciones, ya sean de explicación u otras». El
diagrama pasó a ser una **pizarra** más (`agent/pizarra.py`): todas comparten la ventana
(arrastrar, ○ fijar, ⤢ ampliar, ✕ cerrar, NOACTIVATE, irse sola a los 10 minutos, encoger
para caber) y viajan por el mismo `POST /pizarra` del reactor (`{tipo, datos, segundos,
narrar}`; `/diagrama` queda como alias). Puede haber **una de cada tipo a la vez**: una
nueva sustituye a la de su tipo en su sitio, y las de otro tipo se quedan, con la nueva a
su derecha (un diagrama y la traza del mismo algoritmo, lado a lado).

- **El recorrido del diagrama**: tras dibujarlo, un punto de luz lo sigue caja a caja (por
  la flecha que las une, si la hay), la caja del paso late y su nota sale al pie. Las ya
  visitadas quedan con un punto.
- **`direccion: "derecha"`**: el mismo diagrama de izquierda a derecha, para tuberías y
  arquitecturas. Es la maqueta traspuesta (`maquetar_en`): se maqueta con anchos y altos
  cambiados y se cambian x por y; los bucles pasan por debajo.
- **La traza** (`pc_traza`): el código con colores (en Python, `//` es división, no
  comentario), la línea del paso resaltada con ▶ en el canalón, las variables a la derecha
  (las que cambian se encienden en ámbar; las que un paso no menciona conservan su valor) y
  la nota al pie. **El código se enseña, nunca se ejecuta**: los valores los pone el modelo.
- **La tabla** (`pc_tabla`): fila a fila, «sí»/«no» como ✓ y ✗, la columna ganadora
  rodeada en ámbar al final y la conclusión al pie.
- **La línea de tiempo** (`pc_linea_tiempo`): la línea se traza de izquierda a derecha y
  cada hito aparece cuando la punta pasa por él, alternando arriba y abajo.

**El paso a paso** (recorrido y traza) lo lleva un `Reproductor` (`pizarra_logica.py`, puro
y probado, como el `Tutorial` del lienzo): sin voz, cada paso dura lo que se tarda en leer su
nota (2,2-7 s); con **`narrar`**, cada nota la dice la voz de Jarvis por los altavoces del
reactor y se avanza al acabar de decirla (y un respiro). Se para en el último paso. ◀ y ▶
mueven a mano y pausan (y callan la voz); ⏯ reanuda, desde el principio si había acabado.
Con `narrar`, la respuesta del turno debe ser una frase corta: la explicación ya la dice la
pizarra.

**Cada esquema se valida dos veces** —en `pc_mcp` y otra vez en el reactor— y por eso cada
validador tiene que aceptar su propia salida (`test_validar_dos_veces_da_lo_mismo`): la
traza limpia guardaba `lineas` en vez de `codigo` y el reactor la cerraba por vacía.

**Las marcas del lienzo** tenían el mismo fallo de la pantalla izquierda que el diagrama
(Tk no mueve a x negativa tras cambiar el estilo extendido): `_ventana_en` ya mueve la
ventana con `SetWindowPos`.

**Probado el 2026-11-29** en el PC de Mikel por el camino de verdad (`pc_mcp` → reactor),
en la pantalla izquierda: las cuatro pizarras, dos a la vez lado a lado. Y en un banco
aparte, con una voz de mentira (para no hablar por los altavoces): la traza narrada espera a
la voz, ◀ ▶ ⏯ y ampliar a mitad del recorrido.

