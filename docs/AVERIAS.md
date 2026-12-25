# Averías: se detectan solas, se arreglan solas y te llaman por teléfono

La revisión nocturna (`docs/REVISION_NOCTURNA.md`) pregunta **antes** de arreglar: abre
un issue de madrugada y por la mañana decides si quieres que lo arregle. Esto es el
camino inverso, y es el que de verdad quita trabajo:

```
   El CI se pone rojo en `main`
        ↓  ci-averiado.yml  →  POST /averia
   El backend lanza una sesión a arreglarlo. NO pregunta nada.
        ↓  la sesión arregla y abre un PR. NO lo mergea.
   El CI aprueba el PR
        ↓  pr-listo.yml  →  POST /revision/pr-listo
   Te avisa: «he detectado un fallo, ya lo he corregido, ¿lo despliego?»
        ↓  dices que sí — con el botón del móvil, o descolgando en «Hablarlo» y contestando
   Se mergea el PR. El despliegue del backend lo das tú (ver «El último paso lo das tú»).
```

La diferencia con preguntar antes no es de comodidad, es de **calidad de la decisión**.
Preguntar antes te hace decidir con lo que menos sabes: «¿quieres que mire un fallo que
aún no he mirado?». Preguntar después te deja decidir viendo el arreglo hecho, escrito y
verificado por el CI. Y el 90% de las veces la respuesta correcta es que sí, así que
gastarte una decisión al principio es gastarla en el sitio equivocado.

## Las cuatro fronteras

Ninguna de estas se relaja. Son lo que separa esto de un sistema que despliega solo.

1. **Arreglar solo, sí; desplegar solo, NO.** Abrir un PR es reversible y no lo ve nadie
   más. Desplegar toca producción. Por eso el arreglo no pregunta y el despliegue
   siempre pregunta, aunque el CI esté verde y el cambio sea de una línea. Es la misma
   frontera que separa las herramientas de Jarvis que se ejecutan solas de las que pasan
   por confirmación.

2. **El permiso vale para UN PR concreto.** El que estaba verde cuando se preguntó, que
   se guarda en `pr_numero` con la decisión. Entre la pregunta y tu respuesta pueden
   pasar horas; resolver «el PR más reciente» al contestar podría desplegar otro que
   entró por el medio. Misma razón por la que el aviso de «te has ido con las luces
   encendidas» guarda las entidades de ESE momento.

3. **Solo se despliega lo que el CI ha aprobado.** Quien avisa de que hay algo que
   desplegar no es la sesión que arregló, es el CI al ponerse verde. La sesión puede
   *creer* que ha terminado; el CI lo *sabe*. Por eso `pr-listo.yml` cuelga del resultado
   del CI y no de que se abra un PR.

4. **Una avería que se repite no se arregla, se cuenta.** Pasados `AVERIA_MAX_INTENTOS`
   arreglos del mismo origen sin llegar a desplegarse, se deja de lanzar sesiones y se
   avisa de que **el arreglo es el problema**. Es la regla del vigilante del sistema: un
   fallo que se arregla solo todos los días no está arreglado, está escondido.

## Las piezas

| Pieza | Dónde vive | Qué hace |
|---|---|---|
| `.github/workflows/ci-averiado.yml` | Aquí | Ve el CI rojo en `main` y llama a `POST /averia` |
| `POST /averia` | `backend/main.py`, sección «Averías que se arreglan solas» | Apunta la avería y dispara la sesión de arreglo. No avisa |
| La routine que arregla | claude.ai — **la misma** que la de la revisión nocturna | Arregla y abre PR. La instrucción le dice que NO mergee |
| `.claude/skills/arreglar-revision/SKILL.md` | Aquí | Su paso 0 distingue los dos caminos: con issue se mergea, con avería no |
| `.github/workflows/pr-listo.yml` | Aquí | Ve el CI verde sobre una rama `arreglo/…` con PR y llama a `POST /revision/pr-listo` |
| `POST /revision/pr-listo` | `backend/main.py` | Marca la avería como `listo` y deja el aviso con sus tres botones (y llama por teléfono si estás despierto: por la centralita si está configurada, por Twilio si `LLAMADAS=1`; si duermes, la llamada la retoma el tick de HA al despertarte) |
| `GET /despliegue/pendiente` | `backend/main.py` | Qué anunciar al descolgar la pantalla de llamada. Solo lee |
| `PantallaLlamada` | `src/components/Dashboard.jsx` | La pantalla de llamada entrante que abre el botón «Hablarlo» |
| `POST /despliegue/{id}/accion` | `backend/main.py` | La respuesta al botón: mergea el PR. **No despliega** — ver «El último paso lo das tú» |
| Herramienta `desplegar` | El registro de Jarvis | Lo mismo, hablando, para cuando el aviso salió por correo y no traía botones |
| `supabase/migrations/20260831_averias.sql` | Aquí | Las columnas `origen`, `pr_numero` y `detalle` sobre `revision_hallazgos` |

**Se reutiliza `revision_hallazgos` y no una tabla nueva** porque es la misma pregunta
con el mismo id determinista y la misma transición atómica. Lo único que cambia es de
dónde vino y hasta dónde llega. Los estados son ahora:

```
pendiente           → hay algo que decidir (el camino del issue nocturno)
arreglando          → hay una sesión trabajando en ello, y dejará el PR ABIERTO
arreglando_y_mergea → hay una sesión trabajando en ello, y lo mergea ella si el CI pasa
listo               → hay un PR con el CI en verde esperando tu permiso
mergeando           → dijiste que sí y se está mergeando (transitorio)
mergeado            → dijiste que sí y el arreglo está en `main`
descartado          → dijiste que no
```

**`arreglando` es lo que busca `pr-listo`, así que solo pueden estar ahí los arreglos que
esperan permiso**: las averías del CI, el vigilante y el atajo del turno de noche. La
revisión aprobada de día con «Arreglarlo» la mergea la propia sesión, y hasta el
2026-09-27 también pasaba por `arreglando`: `pr-listo` pedía permiso de despliegue por un
PR que se estaba mergeando solo (y hacía sonar el teléfono), y como nada la sacaba de ese
estado, el siguiente PR verde de cualquier `arreglo/…` —un encargo hablado— se ataba a
ella con el título de otra cosa.

**Qué ata un PR a su fila es el id dentro de la rama**, no el orden (desde el
2026-09-28). Toda instrucción que espera permiso le dicta a la sesión la rama
`arreglo/<origen>-<id>` (`_rama_del_arreglo`), y `pr-listo` saca el id de ahí y hace la
transición contra ESA fila, solo si sigue en `arreglando`. Una rama `arreglo/…` sin id
—la revisión que se mergea sola, un encargo hablado— no cierra ningún aviso y no
pregunta nada. Antes se ataba «la fila más reciente en `arreglando` de las últimas 24 h»,
y falló así: las sesiones de dos averías del CI de la noche del 27 abrieron sus PR en
ramas `claude/…` (nadie les dijo otro nombre), `pr-listo.yml` no los vio y sus filas se
quedaron en `arreglando`; a la mañana siguiente el PR de la revisión aprobada con
«Arreglarlo» se puso verde, se ató a una de ellas, y el teléfono sonó pidiendo permiso
para subir a `main` un PR que su sesión mergeó sola 30 segundos después. La notificación
crítica que acompañaba a la llamada citaba el motivo de aquella avería («el CI ha fallado
en main…»), que es lo que parecía un CI roto nuevo.

Una sesión que muere sin abrir PR sigue dejando su fila en `arreglando`, pero ya no
atrapa nada: solo la puede cerrar un PR de su propia rama.

`mergeado` se llamaba `desplegado` y se renombró el 2026-09-07, cuando el botón dejó de
fingir que desplegaba. Las filas viejas conservan el nombre antiguo: son estados de un
camino que ya no existe y no hay nada que migrar.

## El último paso lo das tú

**El botón mergea. No despliega.** Desde el 2026-09-20 el backend vive en `caja`, y
desplegar es el botón *Desplegar* de la pestaña Despliegue de la zona dev
(`POST /dev/reconstruir`) o `desplegar.sh` por SSH (ver «Despliegue» en `CLAUDE.md`). Es
lo que dice `PASO_QUE_FALTA` en el aviso, en el acuse del botón y en la respuesta de
Jarvis. **Reconstruir el add-on del Green ya no despliega**: arrancaría un segundo backend
contra el mismo Supabase.

Con el backend en el Green (hasta el 2026-09-20), el último paso era pulsar
*Reconstruir* en el add-on desde la interfaz de Home Assistant, y no había nada que
GitHub pudiera disparar: el `Protection mode` del add-on de SSH bloquea `docker` y la API
del Supervisor no está expuesta a internet.

Hasta el 2026-09-07 esto no era así **de la peor manera posible**: el botón seguía
disparando `deploy-backend.yml`, que desplegaba a Fly, una máquina que desde la mudanza ya
no atendía tráfico. Dar el permiso desde el móvil no cambiaba nada en producción, y el
aviso contestaba «desplegando» igualmente. Un botón que miente es peor que no tener botón,
porque además te hace creer que el arreglo ya está puesto.

Ahora el aviso, la respuesta hablada y la herramienta de Jarvis dicen los dos pasos: el
que doy yo (subirlo a `main`) y el que das tú (`PASO_QUE_FALTA`). `deploy-backend.yml`
y `backend/fly.toml` se retiraron en el mismo cambio.

**Que el backend se despliegue a sí mismo se descartó primero y se hizo después**, pero
solo con una persona pulsando: `POST /dev/reconstruir` (JWT de usuario, nunca un token de
servicio) deja el pedido a `desplegar.sh` en `caja`, o, si corre como add-on, le pide al
Supervisor `/addons/self/rebuild` (con `hassio_api: true` y `hassio_role: manager` en
`config.yaml`). El motivo del descarte sigue en pie para lo automático: si la construcción
falla sin nadie mirando, te quedas sin backend **y sin nadie que te avise**, que es justo
el escenario que este canal existe para evitar.

## Contestar hablando

Cuando hay un PR esperando permiso, el aviso al móvil trae un tercer botón, **«Hablarlo»**,
que abre el dashboard en una pantalla de llamada entrante: descuelgas con el botón verde y
hablas con el Jarvis de siempre, que te cuenta qué se ha roto y lo sube a `main` si le
dices que sí. Es el canal para cuando no puedes leer ni acertar a dos botones pequeños — en el coche.

**El teléfono de verdad suena desde el 2026-09-20, y no por Twilio**: por una centralita
3CX gratuita con claude-phone en `caja` (`TELEFONO_URL` y `TELEFONO_EXTENSION`), que es
lo primero que prueba `_llamar()`. **Twilio sigue escrito pero apagado** (`LLAMADAS=0`) y
no llegó a hacer ni una llamada: la cuenta de prueba no deja verificar un número español
ni por llamada ni por SMS, el regulador español prohíbe usar móviles con prefijo 71Y como
Caller ID, y comprar número se sale del presupuesto. Todo el detalle, en
`docs/LLAMADAS.md`.

**El permiso ya no llama ni atraviesa el silencio del móvil** (desde el 2026-12-25). Es una
notificación normal con su botón, a la hora de los avisos. La llamada sigue escrita detrás
de `DESPLIEGUE_LLAMA` (apagada); lo que sigue describe cómo se porta si se enciende. El
porqué, en `docs/BUGS_HISTORICOS.md`.

**La llamada del permiso espera a que estés despierto** (desde el 2026-09-27). Antes
sonaba a cualquier hora: un arreglo que se ponía verde de madrugada te llamaba de
madrugada. Ahora el aviso al móvil sale igual, pero la llamada solo si consta tu señal de
despertar (o pasada la hora de respaldo, las 10:00); si no, queda pendiente
(`_despliegue_por_llamar`) y la lanza el tick de Home Assistant
(`_retomar_llamada_despliegue`) en cuanto te despiertas, si el permiso sigue esperando.
Suena una sola vez por permiso: se reserva en `avisos_llamadas` con su id, y esa reserva
no gasta el tope de las llamadas cotidianas.

**La notificación sale justo antes de que suene, y la saca quien llama** (desde el
2026-10-11). `pr-listo` solo la apunta en la cola, y de la cola sale cuando la despacha
el tick de HA —hasta cinco minutos después— y si el gobierno de avisos la deja pasar. La
llamada sale al instante. Así que el teléfono decía «pulsa Desplegar en la notificación
que te acabo de mandar» con la notificación aún en la cola, o **pasada a las 08:30 del día
siguiente** porque el presupuesto del día (tres avisos) ya estaba gastado. Ahora
`_llamar_despliegue` la saca antes de llamar (`_entregar_aviso_ya`), y la frase de
apertura depende de por dónde salió de verdad: si fue por correo, o no salió, no dice que
la tengas. Y si aun así no te llega, Jarvis-Claude tiene `reenviar_permiso` (ver
«Preguntas al móvil» en `docs/JARVIS.md`).

**El permiso tampoco se pasa a mañana ni espera a que salgas del gimnasio.** Junto con el
aviso de una sesión bloqueada forma `_REGLAS_BLOQUEANTES`: lo que deja trabajo parado
hasta que contestes, y por eso se salta el presupuesto del día y la espera por lugar. Con el
móvil en silencio solo suena la sesión bloqueada (`_REGLAS_CRITICAS`).

**Quien contesta esa llamada no puede subir nada a `main`.** Por la centralita descuelga
Jarvis-Claude, que no tiene la herramienta `desplegar` (está fuera de la lista blanca del
MCP del teléfono) y cuyo runbook le prohíbe los merges. Hasta el 2026-09-28 la llamada
preguntaba igualmente «¿quieres que lo suba a main?», y al decir que sí Jarvis tenía que
confesar que no podía. Ahora la apertura (`_apertura_despliegue_telefono`) manda al botón
«Desplegar» de la notificación, y el contexto (`_contexto_despliegue`) le explica a Jarvis
por qué. `_apertura_despliegue` sigue preguntando en la pantalla de llamada del dashboard,
donde el Jarvis de GPT sí puede.

Aquí solo importa quién pregunta y cuándo: `POST /revision/pr-listo` es el único sitio del
backend que abre este canal. Dos cosas de `docs/LLAMADAS.md` que conviene saber sin abrirlo:

- **Un «sí» por teléfono no lo interpreta el modelo.** Antes de pasarle nada a Jarvis se
  mira si lo dicho es la respuesta a la pregunta que motivó la llamada (`_sio_no`, lista
  cerrada). Ante la duda **no se despliega**.
- **El puente es la única parte asíncrona del backend**, y no está probado contra Twilio
  real: la primera llamada de verdad es la prueba que falta.

## Montarlo

### 1. La migración

Aplica `supabase/migrations/20260831_averias.sql` en el editor SQL de Supabase. Sin ella
todo lo demás falla al escribir las columnas nuevas.

### 2. Los workflows

En *Settings → Secrets and variables → Actions* ya tienen que estar (los usa la revisión
nocturna): la variable `BACKEND_URL` y el secret `REVISION_TOKEN`. Los dos workflows
nuevos no piden nada más — reutilizan el mismo token a propósito, porque son la misma
clase de cliente (un workflow que arranca solo) y separarlos no protegería de nada.

Ojo con `workflow_run`: **solo dispara desde la rama por defecto.** Mientras esto viva en
una rama de trabajo no salta, ni aunque el CI falle.

### 3. La credencial de despliegue

`DEPLOY_GITHUB_TOKEN` es un PAT de GitHub con permiso para mergear PRs (`contents: write`,
`pull_requests: write` sobre este repositorio). Ya no hace falta `actions: write`: no queda
ningún workflow que disparar. **Es la credencial más peligrosa del backend**: con ella se
escribe en `main`. Sin configurar, el botón lo dice en vez de fallar en silencio, y todo lo
demás —detectar, arreglar, avisar, llamar— sigue funcionando igual.

### 4. Contestar hablando

Una sola variable, y es la que hace aparecer el botón «Hablarlo» en el aviso:

```bash
FRONTEND_URL=https://tu-dashboard.vercel.app
```

Sin ella el aviso conserva «Desplegar» y «Ahora no»: lo único que se pierde es poder
contestar hablando.

Y en HA hacen falta **tres cosas** que es fácil dar por hechas (ninguna estaba puesta hasta
septiembre de 2026, así que el camino entero llegaba hasta el aviso y ahí se paraba):

1. La automatización **«Life Assistant - Desplegar el arreglo»** y su
   `rest_command.la_despliegue_accion` (`docs/HOME_ASSISTANT_JARVIS.md`). Sin ellas el
   aviso llega con sus tres botones y los dos primeros **no hacen nada** — el permiso solo
   se puede dar hablando. Se nota tarde y en el peor momento.
2. Que el `notify` del aviso pase el bloque **`push`** con `critical: 1` cuando
   `repeat.item.critico` viene a `true`. El backend marca así **un solo aviso**, el del
   permiso de despliegue, por la misma regla que decide quién puede llamarte por teléfono:
   solo lo que se queda bloqueado hasta que contestes.
3. Dar permiso de **notificaciones críticas** a la app en el iPhone (Ajustes → la app de
   HA). Sin él la notificación llega igual, pero **callada** — y con el móvil en silencio
   en el coche, callada es no llegar, que es justo lo que este canal viene a evitar.

### 5. El teléfono por Twilio (opcional, hoy apagado)

El que suena hoy es la centralita, y se monta en `caja`: ver `docs/LLAMADAS.md` y
`telefono/PARCHES.md`. Lo de abajo describe el canal de Twilio, que **está escrito pero no
llegó a funcionar**: las cuentas de prueba no dejan verificar un número español ni por llamada ni por SMS, y el
regulador español prohíbe los prefijos 71Y como Caller ID. Ver `docs/LLAMADAS.md` antes de
intentarlo otra vez. Si aun así lo enciendes, en [twilio.com](https://www.twilio.com) crea
la cuenta, apunta el Account SID y el Auth Token y consigue un `From` válido. En el backend:

```bash
LLAMADAS=1
TWILIO_ACCOUNT_SID=AC...
TWILIO_AUTH_TOKEN=...
TWILIO_NUMERO=+34...        # el From: tu móvil verificado (o un número comprado)
TWILIO_MI_NUMERO=+34...     # tu móvil (puede ser el mismo de arriba)
BACKEND_URL=https://...     # la URL pública del backend, para que Twilio vuelva
```

No hay que configurar nada más en la consola de Twilio: el webhook viaja en la propia
petición que crea la llamada (`Url`), así que no hace falta un número con nada asociado.
El detalle de cada variable y los ajustes finos del audio, en `docs/LLAMADAS.md`.

**Coste**: la pantalla de llamada no cuesta nada. El teléfono, si se enciende, son los
minutos más la cuota del número (que es lo que lo dejó fuera del presupuesto de un euro al
mes). Lo que sí cuesta de verdad en los dos si se
descuida es lo de dentro: cada turno de la llamada es una transcripción de Whisper, una
vuelta de Jarvis y una síntesis de ElevenLabs. De ahí `LLAMADA_MAX_SEG`, que es un tope
duro — una llamada que no se cierra sigue cobrando por minuto.

### 6. El interruptor

`AVERIA_CI=1` enciende el arreglo automático. **Los dos flags nuevos (`AVERIA_CI` y
`LLAMADAS`) nacen apagados**, al revés que el resto de `_flag()` del proyecto: uno lanza
agentes que escriben código y el otro hace sonar un teléfono de pago. Encenderlos por
defecto al desplegar sería la clase de sorpresa que este fichero existe para evitar.

## Seguridad

Tres cosas nuevas expuestas a internet, y qué las protege:

- **`POST /telefono/voz`** es público —lo llama Twilio, sin cabeceras nuestras— y lo que
  devuelve abre un puente de voz contra Jarvis. Lo protege la **firma de Twilio**
  (HMAC-SHA1 sobre la URL más los campos del formulario, `_firma_twilio_ok`), comparada
  con `hmac.compare_digest` como todas las credenciales de este proyecto. Sin el token
  configurado no vale ninguna firma: fail-closed, igual que `_token_ok`.

- **`WS /telefono/media`** no puede llevar token en cabecera —un WebSocket que abre
  Twilio no trae las nuestras—, así que lo autentica un **JWT firmado en la query**
  (`_contexto_llamada`) que dice qué se va a decir y sobre qué decisión va. Caduca en
  cinco minutos y solo vale para una llamada. Lleva `purpose: "llamada"` porque lo exige
  la invariante 2 de `CLAUDE.md`: todos los JWT se firman con la misma `SECRET_KEY`, y es
  ese claim lo que impide que este token valga como sesión de usuario — y, al revés, que
  el token del dashboard o el `state` del OAuth abran el teléfono.

- **`POST /despliegue/{id}/accion`** es la única ruta HTTP del backend cuyo efecto es
  tocar producción. Va en un endpoint aparte de `/revision/{id}/accion`, con su propia
  función de decisión, aunque el patrón sea idéntico: conviene poder leerla, auditarla y
  revocarla sin arrastrar la otra, y que un fallo leyendo la acción no pueda desplegar
  cuando se quería arreglar. Ni siquiera comparten el `if`.

Y el texto que se dice por teléfono sale de `detalle`, que lo escribe el workflow, no un
tercero. Si algún día una avería la reporta algo de fuera, ese texto acaba en un prompt
de un modelo con herramientas: habrá que envolverlo como dato, igual que el enunciado de
Alud en `build_cowork_instruction`.

## Probarlo sin esperar a que se rompa nada

```bash
# 1. Simular el CI roto (lanza una sesión de arreglo de verdad)
curl -X POST "$BACKEND_URL/averia" -H "X-Auth-Token: $REVISION_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"origen":"ci","referencia":"prueba-1","detalle":"prueba a mano"}'

# 2. Simular que el PR ya está verde (avisa y LLAMA de verdad)
curl -X POST "$BACKEND_URL/revision/pr-listo" -H "X-Auth-Token: $REVISION_TOKEN" \
     -H "Content-Type: application/json" -d '{"pr":122}'
```

El segundo hace sonar el teléfono, así que es la forma de probar la llamada sin romper el
CI. Para probar solo el aviso sin llamada, apagar `LLAMADAS` **no basta**: solo apaga
Twilio. La centralita llama siempre que `TELEFONO_URL` y `TELEFONO_EXTENSION` estén
puestas.

<!-- Canal probado el 2026-09-03: aviso, botones y pantalla de llamada. -->
