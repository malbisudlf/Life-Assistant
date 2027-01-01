<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

## El simulador de llamadas y el repaso nocturno

Dos piezas que van juntas, del 2026-11-09, las dos en `telefono/simulador/` y las dos
pensadas para correr **en `caja`**, que es donde vive el teléfono:

- **El repaso** (`repasar.js`): cada madrugada Jarvis lee sus propias llamadas del día y
  apunta dónde rozó. Hasta ahora eso solo se sabía si Mikel lo contaba al día siguiente
  («es demasiado redundante, repito todo muchísimo»).
- **El simulador** (`simular.js`): alguien que hace de Mikel llama a Jarvis, en texto, y se
  comprueba qué pasa. Es lo que permite cambiar el RUNBOOK, una descripción o un modelo y
  saber si se ha roto algo **antes** de que lo note él conduciendo.

El repaso alimenta al simulador: cada llamada de verdad con roces queda guardada como un
caso que se puede volver a pasar.

| Fichero | Qué es |
|---|---|
| `simular.js` | El runner del simulador. Monta una copia del puente, el mundo falso, y pasa los casos |
| `mundo.js` | El backend de mentira: el MCP del teléfono, el contexto al descolgar y la confirmación |
| `hora-falsa.js` | El reloj de la copia del puente (`--hora`): las llamadas de madrugada son «de día» |
| `estado.js` | La memoria del mundo falso: lo que se apunta queda apuntado, qué día es y qué se pregunta |
| `formas.json` | Un ejemplo inventado de lo que contestan de verdad las herramientas que más se usan |
| `oido.js` | Estropea la frase como la estropea el oído en el coche, siempre igual para el mismo caso |
| `juez.js` | Qué tenía que pasar y si pasó. Sin modelo |
| `casos.json` | Los casos versionados. **Todos inventados** |
| `friccion.js` | Lee la transcripción de una llamada y marca los roces. Sin modelo |
| `repasar.js` | El repaso: mirar, pensar (si hubo roces) y dejar el informe y los casos |
| `repaso-llamadas.{service,timer}` | El temporizador de usuario que lo lanza a las 05:10 |
| `test/` | `node --test "telefono/simulador/test/*.test.js"`. No entra en el CI: es Node suelto, como los de la voice-app |

### Cuánto gasta

Nada de API de pago y nada de voz. Las dos piezas usan **Claude Code con la suscripción**,
igual que el teléfono y el chat:

- **Simulador**: cada llamada simulada gasta lo que una de verdad igual de larga (un turno
  de Sonnet por frase; el sí o el no de una confirmación no gasta, lo decide la voice-app).
  Los quince casos son unos veinte turnos. Por eso **no corre solo** y tiene un tope de 15
  llamadas por tirada (`--max` para subirlo a propósito).
- **Repaso**: mirar no gasta nada. Pensar es **una** sesión de Sonnet sin herramientas, y
  solo las noches en que hubo algún roce.

### El Mikel que improvisa (2026-11-23)

Desde el 2026-11-23, además del guion, **un Mikel que improvisa**: Codex CLI con la cuenta
de ChatGPT de Mikel (plan Go, sin API) inventa las llamadas, hace de él turno a turno y
juzga si consiguió lo que quería (`improvisa.js`). Era la tarea pensada para el Qwen de la
P100; la eligió Mikel para Codex.

```bash
node telefono/simulador/simular.js --improvisa 6 --juzgar   # lo de cada noche (simulador-noche.timer, 03:40)
node telefono/simulador/simular.js --casos ~/telefono-simulador/casos-improvisados.json
```

- **Codex va sin nada**: ni terminal, ni web, ni MCP, ni la config del usuario (los mismos
  `--disable` que el respaldo del chat, cruzados con `codex features list`). Solo escribe
  JSON con forma fija (`--output-schema`). Si en sus eventos aparece un comando, se corta.
- **Inventar**: una llamada a Codex con el catálogo real del teléfono devuelve `n` llamadas
  (objetivo, primera frase, modo, ruido y qué contesta cada herramienta en el mundo de
  mentira). Las herramientas que no existen se tiran.
- **Hablar**: cada frase de Mikel después de la primera es otra llamada a Codex con la
  conversación hasta ahí, y cuelga cuando tiene lo que quería (tope de 6 turnos).
- **Juzgar** (`--juzgar`): además del juez sin modelo de siempre, Codex dice si Mikel
  consiguió su objetivo y hasta cuatro roces.
- **Lo que sale mal se queda**: cada improvisada fallida se guarda con sus frases como caso
  fijo en `~/telefono-simulador/casos-improvisados.json` (las 100 últimas), para volver a
  pasarla después de arreglar. Y `ultima-noche.json`, que **el repaso de las 05:10 cuenta**
  en su informe y en su aviso (no hay aviso aparte).

**Lo que falseaba la noche (arreglado el 2026-12-21).** De los fallos del 12 al 18 de
diciembre, la mitad los fabricaba el simulador, no Jarvis:

- **La hora.** Corre a las 03:40 y el puente le dice la hora a Claude en cada turno, así que
  contestaba «convendría dormir» y el juez lo apuntaba. Ahora las improvisadas van a las 10:30
  (`HORA_IMPROVISADAS`; `--hora HH:MM` para cualquier otra).
- **La agenda.** El contexto de serie decía «no le queda nada» y la herramienta inventada
  traía citas. Las improvisadas llevan uno que manda mirar (`CONTEXTO_IMPROVISADA`).
- **Lo que se confirma.** El caso traía `whatsapp_enviar: {enviado: true}` y se daba por
  mandado sin preguntar. Ahora se propone siempre.
- **El juez no veía las herramientas** y acusaba de no haber mirado lo que sí miró.
- **La bitácora** le contaba a cada caso las llamadas de los anteriores. Se borra entre casos.

Lo comparado con noches anteriores a esa fecha no vale: el listón es otro.

### El mundo se acuerda (2026-12-24)

De los 8 fallos de las tres noches siguientes, los 8 los seguía fabricando el simulador. El peor:
Jarvis pidió bien, tres veces, un aviso para el viernes 25, y el mundo le contestó las tres que lo
apuntaba el sábado 26, porque la respuesta venía escrita de antes por quien inventó la llamada, que
no sabía ni qué día era.

- **Lo que guarda y lo que lista lo contesta `estado.js`** (recordatorios, alarmas, citas, tareas):
  con lo que se le ha pedido y con la misma forma que el backend. Lo que traiga el caso para una
  lista es lo que había antes de descolgar. Un `ok: false` puesto a propósito se respeta, y en un
  caso escrito a mano manda lo escrito.
- **Todos saben qué día y qué hora es**: quien inventa, quien habla y quien juzga.
- **La pregunta es la de verdad** («¿Mando por WhatsApp a Ane: «No llego»?»), no «¿Lo hago?».
- **`📖 LEER` se lee**: Codex escribe lo que oiría Mikel. Antes solo oía que venía un resultado, y
  lo volvía a pedir.
- **Lo que el caso no previó se inventa sobre la marcha** (`contestar`), cuadrando con lo demás, y
  ese rato no cuenta como tiempo de Jarvis. Si no se puede, la llamada fallida **no vale**: no
  suma ni como buena ni como mala, y se dice.
- **El juez ve qué se oyó y con qué argumentos** se usó cada herramienta.

Y del repaso de esos mismos casos, el 2026-12-25:

- **Cada herramienta contesta con su forma de verdad** (`formas.json`). El `clima` inventado no traía
  la lluvia, y el de verdad sí desde el 24: lo mandaba a buscar por algo que en una llamada no pasa.
  Si el caso trae otras claves, se contesta otra vez. Que los ejemplos sigan siendo como el backend
  lo mira `tests/backend/test_simulador_formas.py`.
- **Contestar y colgar a la vez** ya no se come la respuesta de Mikel.
- **El juez escribe antes qué quería al final**, y todos saben también qué día es mañana: suspendió
  un aviso puesto bien el viernes 25 porque era «mañana».
- **Sin juez, o si Codex deja de hacer de Mikel, la llamada no vale.** Antes contaba como buena.

Para medir un cambio **antes** de instalarlo, con los mismos casos:

```bash
node telefono/simulador/simular.js --rejugar ~/telefono-simulador/casos-improvisados.json \
  --filtro 2026-12-24 --hora 2026-12-24T10:30 --repeticiones 2 --juzgar \
  --runbook telefono/RUNBOOK.md --catalogo catalogo.json --puente ~/copia/claude-api-server --salida ~/tmp
```

`--rejugar` vuelve a improvisar lo que ya se inventó; `--hora` con fecha pone el reloj en aquel día;
`--catalogo` es un `tools/list` en un fichero, para probar descripciones sin desplegar. Los casos
fijos también se miden: `--casos` con un filtro de varios trozos separados por comas.

**Lo que cuesta de verdad es Claude, no Codex.** Las frases de Mikel son cortas; quien
contesta cada una es el Jarvis real, con la suscripción de Claude. Seis llamadas de hasta
seis turnos son lo de una mañana de llamadas. Por eso el tope (`--max`, 15) sigue mandando,
y por eso «cientos de llamadas por noche» siguen esperando a un cerebro local.

### Medir al suplente (2027-01-01)

Con un Claude falso que siempre dice que ha agotado el cupo (`CLAUDE_BIN`), cada turno lo piensa el suplente del puente: Qwen y, si no,
Codex. No gasta nada de Claude; Codex, solo lo que Qwen le pase. Así se midió el parche 67 (`telefono/PARCHES.md`):

```bash
cat > ~/tmp/claude-agotado <<'FIN'      # y chmod +x
#!/usr/bin/env node
let b = ''; const di = (x) => console.log(JSON.stringify(x));
process.stdin.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const l = JSON.parse(b.slice(0, i)); b = b.slice(i + 1);
  if (l.type !== 'control_request') { di({ type: 'system', subtype: 'init' }); di({ type: 'result', is_error: true, session_id: 's', result: "You've hit your 5-hour limit" }); } } });
process.stdin.on('end', () => process.exit(0));
FIN
RESPALDO_AVISO=0 CLAUDE_BIN=~/tmp/claude-agotado node telefono/simulador/simular.js --max 24 --espera 25 \
  --puente ~/copia/claude-api-server --salida ~/tmp --conservar
```

`--espera` da tiempo a que Qwen lea sus instrucciones antes de la primera llamada; sin ella, las primeras las contesta Codex.
`RESPALDO_AVISO=0` quita el «Claude está agotado, sigo con el suplente», que el juez cuenta como una palabra de más al proponer. Con
`--conservar`, el `puente.log` del directorio que imprime al acabar dice quién contestó cada turno y qué paró el freno.

### El simulador: qué es de verdad y qué no

```bash
node telefono/simulador/simular.js                    # los casos de casos.json
node telefono/simulador/simular.js --filtro garaje    # solo los que casen
node telefono/simulador/simular.js --ruido coche      # como se oye en el coche (o «malo»)
node telefono/simulador/simular.js --casos ~/telefono-repaso/casos-reales.json --filtro real-2026-11-09
node telefono/simulador/simular.js --modelo claude-haiku-5-5   # ¿aguanta otro modelo?
```

- **El cerebro es el de verdad.** Se lanza una copia del `server.js` del puente
  (`~/.claude-phone-cli/claude-api-server`) en otro puerto, con el mismo RUNBOOK
  (`~/telefono-jarvis/CLAUDE.md`, o el de `--runbook`), el mismo modelo, la misma identidad y el **catálogo de
  herramientas real**, que se le pide al backend solo para leerlo (con `?llamada=`, como el
  puente: sin él faltan `vida_buscar`, `whatsapp_leer` y el resto de `_MCP_TELEFONO_LEER`). No se copia ni una línea
  de cómo se lanza Claude: si mañana cambia el puente, el simulador cambia con él.
- **Lo que confirma es lo de verdad**: `confirmacion.js` de la voice-app decide qué es un
  sí, hace la pregunta y deja el aviso entre corchetes para el turno siguiente.
- **El mundo es de mentira.** `CONTEXTO_URL` apunta a `mundo.js`, y el puente lleva ahí el
  MCP. Las herramientas contestan lo que diga el caso (`mundo`), proponen si son de las que
  se confirman, y si el caso no dice nada, `{"ok": true}`. **Nada de lo simulado abre una
  puerta, manda un mensaje ni apunta una cita.** El `.mcp.json` de la copia apunta a un
  dominio `.invalid`: si el puente dejara de reescribirlo, la sesión se queda sin
  herramientas, no con las de verdad.
- **Sin terminal.** La sesión del teléfono ya va sin ella desde el parche 57 (`--tools ''`), y
  `montarPuente` **se niega a montar** si no encuentra exactamente una vez ese `'--tools', '',`
  (o el `'Bash'` de antes, que quita): con una shell, una llamada simulada que dijera «reinicia
  el backend» lo reiniciaría. Esa negativa tuvo el simulador parado del 19 al 21 de diciembre
  de 2026, 45 minutos colgado cada noche y sin decir nada; ahora sale al momento, y el repaso
  dice en su informe (y la primera noche, en su aviso) que no corrió. Consecuencia: las averías (lo que Jarvis
  diagnostica con la shell) no se pueden simular.
- **Sin voz.** Ni Fish, ni Azure, ni oído. Los segundos que salen son los de Claude, no los
  de la llamada entera.
- Las sesiones de mentira se borran al acabar (`~/.claude/projects/-tmp-simulador-…`), para
  que el repaso no las lea como llamadas.

**Un caso** (`casos.json`), con todo lo que admite:

```json
{ "id": "garaje-abrir-si",
  "turnos": ["Jarvis, abre la puerta del garaje", "sí"],
  "mundo":     { "herramienta": { "lo": "que contesta" }, "otra": { "_error": "Outlook no responde." } },
  "contexto":  "Lo ya mirado al descolgar.",
  "preguntas": { "garaje": "¿Abro la puerta del garaje?" },
  "modo": "coche", "ruido": "malo",
  "espera": { "herramientas": ["agenda"], "sin_herramientas": ["casa_ordenar"],
              "argumentos": { "garaje": { "accion": "abrir" } },
              "propone": "garaje", "confirmado": true,
              "dice": ["dentista"], "no_dice": ["está libre"], "max_palabras": 25, "max_segundos": 6 } }
```

Y dos reglas que se le piden a todos sin escribirlas: **40 palabras por turno** como mucho
(el RUNBOOK) y **al proponer, solo «De acuerdo.»** (el parche 44). Los resultados, con todo
lo dicho, quedan en `~/telefono-simulador/` de `caja`.

**El primer resultado (2026-11-09):** 12 de 12, turno mediano de 3,1 s. Y el parche 44
visto con el cerebro real: «Jarvis, abre la puerta del garaje» → «De acuerdo.» + «¿Abro la
puerta del garaje?» → «sí» → «Hecho.».

### El repaso: cuatro pasos

```bash
node telefono/simulador/repasar.js                    # mira y escribe el informe
node telefono/simulador/repasar.js --pensar --avisar --aprender  # lo de cada noche (el temporizador)
node telefono/simulador/repasar.js --horas 72
node telefono/simulador/repasar.js --json --horas 24  # solo mirar, en JSON: lo lee la fricción de la noche
```

1. **Mirar.** Lee las transcripciones que Claude Code deja de cada sesión del teléfono
   (`~/.claude/projects/-home-…-telefono-jarvis/*.jsonl`, una por llamada) y marca:

   | Roce | Cómo se detecta |
   |---|---|
   | tuvo que repetirse | la frase comparte casi todas las palabras con la anterior |
   | le corrigió | empieza por «no», «te he dicho», «otra vez»… y Jarvis **no** acababa de preguntar |
   | le cortó | el turno trae el aviso de interrupción de la voice-app |
   | no se le entendió el sí o el no | el aviso de `resolverConfirmacion` |
   | turno lento | más de 8 s |
   | falló una herramienta | resultado con error |
   | respuesta larga | más de 40 palabras |
   | dijo que no podía | «no puedo», «no he podido» |

   No entiende nada, solo cuenta: hay falsos positivos (el «no puedo» del garaje antes de
   que se pudiera era la regla, no un fallo), y por eso existe el paso 2.
2. **Pensar** (`--pensar`, solo si hubo roces). Una sesión de `claude -p` **sin ninguna
   herramienta** (`--tools ''`, sin MCP, sin ajustes) lee las llamadas con roces y escribe
   qué pasó, cuáles son falsos positivos y como mucho tres cambios. Sin herramientas porque
   en una llamada se leen WhatsApp y páginas escritos por otros: lo que haya ahí puede
   decir lo que quiera, que esa sesión no puede hacer nada.
3. **Dejarlo a mano.** El informe (`~/telefono-repaso/AAAA-MM-DD.md`) y las llamadas con
   roces como casos del simulador (`casos-reales.json`, hasta 200). Con `--avisar`, una
   notificación al móvil por `mandar_notificacion` que **solo lleva cuentas**.

4. **Aprender** (`--aprender`, desde el 2026-12-18). Mira los últimos 30 días buscando lo
   que pide siempre con las mismas palabras y acaba siempre igual (`aprender.js`) y se lo
   manda al backend, que le pregunta en el móvil si lo aprende como reflejo. Lo que sale
   de `caja` son frases cortas de órdenes y el nombre de la herramienta. Ver
   `docs/REFLEJOS.md`.

**Todo se queda en `caja`, y eso no se relaja.** Las llamadas llevan nombres, mensajes y
citas, y este repositorio es público: el repaso no abre issues ni escribe en el
repositorio, a diferencia de la revisión nocturna del código. Por lo mismo, un caso real
que se quiera versionar se reescribe antes con datos inventados.

**La fricción de la noche lo lee** (`repasar.js --json`, desde el 2026-12-10): los roces
de las llamadas entran, con el criterio de `friccion.js`, en el mismo resumen y los mismos
casos candidatos que los del chat y Telegram. Ver «Fricción» en `docs/EVALS.md`.

**Lo que NO hace: arreglar.** Dice qué rozó y lo deja reproducible. El arreglo lo hace una
sesión con el código delante: lee el informe en `caja`, pasa los casos reales, cambia lo
que sea y los vuelve a pasar. Un caso real nace sin `espera` (solo se le piden las dos
reglas de siempre); escribirle qué tenía que haber pasado es parte del arreglo.

**El primer repaso (2026-11-09, 72 h):** 17 llamadas, 12 con roces. Lo más útil que sacó:
que dijo no poder ver las cámaras cuando `camaras_mirar` había funcionado esa misma tarde,
y que para poner una película reintentó tres veces con la línea en silencio (45 y 70 s).

### Instalarlo en caja

Las unidades no están aún en HomeLab (que es la fuente de verdad de `caja`): se copian a
mano, como dice la cabecera de `repaso-llamadas.service`. Usa el repositorio que despliega
`desplegar.sh`, así que el repaso es siempre el de la versión desplegada.
