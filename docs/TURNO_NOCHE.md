# El turno de noche

Lo que se resuelve mientras duermes, para que por la mañana solo haya que aprobarlo.

El objetivo, dicho como se pidió: *«un agente que no duerma, que resuelva las cosas por
mí mientras duermo»*. El parte de la mañana se parece a esto:

> Entraron 14 correos. Los 4 que pedían respuesta están redactados y esperándote en
> Borradores. Los hallazgos de la revisión de anoche están arreglados y el PR espera tu
> permiso.

**Lo que no hace, y no por descuido**: no te llama a las seis de la mañana.

## Las dos reglas que lo sostienen

Todo lo demás es consecuencia de estas dos. Antes de tocar nada aquí, léelas.

1. **Todo queda en borrador.** El turno no envía correo, no mergea, no borra y no toca la
   casa. Vale también para el de Claude (abajo): lo que llega a otra persona o cambia algo
   tuyo espera tu Sí, ya de día. Prepara y anota; la decisión es tuya por la mañana. Esto es lo que permite
   dejarlo corriendo de madrugada sin nadie mirando, y la primera línea que lo cruce
   convierte esto en otra cosa que ya no se puede dejar sola.
2. **Nace apagado.** `NOCHE_TURNO`, `NOCHE_CORREO` y `NOCHE_ARREGLA` valen `0` por
   defecto (y `NOCHE_CLAUDE`), al revés que casi todos los interruptores del proyecto. Lee el buzón, llama a
   modelos de pago y lanza sesiones de Claude Code: ninguna de las tres cosas debe empezar
   a pasar sola porque alguien actualice el backend.

## Cómo corre

**No hay reloj propio.** El turno se cuelga del tick que Home Assistant ya llama cada
cinco minutos (`POST /ha/brief-tick`), como todo lo que tiene hora en este backend. Un
scheduler dentro del proceso sería un hilo más que mantener y un sitio más donde mirar
cuando algo no pasa.

```
cada 5 min   POST /ha/brief-tick
               └─ _turno_noche_seguro()
                    └─ _turno_de_noche_si_toca()      guarda de hora: NOCHE_HORA ≤ ahora < 06:00
                         └─ correr_turno_de_noche()
                              ├─ _reservar_parte(fecha)     INSERT en noche_partes → el 409 ES la respuesta
                              ├─ _noche_correos()           el buzón
                              ├─ _anotar_en_el_parte(...)   filas en noche_items
                              └─ _apuntar_aviso(REGLA_NOCHE, …, cuando=08:30)
```

El **tope de las 06:00** no es decorativo: sin él, un backend que arranca a mediodía (una
reconstrucción del add-on, por ejemplo) se pondría a redactar borradores a las doce,
llamaría a eso «el turno de noche» y gastaría el día entero del parte en una noche que ya
no existe.

La **idempotencia** es la misma del resumen diario: `noche_partes.fecha` es la clave
primaria, se hace `INSERT` y el `409` contra la clave *es* la respuesta a «¿ya se hizo?».
Preguntar primero y escribir después dejaría abierta justo la ventana que el tick recorre
cada cinco minutos, y una noche redactaría los mismos borradores doce veces.

Para probarlo sin esperar a las tres de la mañana:

```bash
curl -X POST "$BACKEND_URL/noche/correr?forzar=1" -H "X-Auth-Token: $BRIEF_TOKEN"
```

`?forzar=1` salta la hora **y** la idempotencia, para poder lanzarlo dos veces seguidas.

## El buzón

Aquí se relaja, a propósito y solo aquí, la regla que la sección del correo entrante lleva
escrita en el propio código: *«el CUERPO no se lee ni se manda a ningún modelo»*. No hay
forma de redactar la respuesta a un correo sin haberlo leído. Lo que se conserva es el
espíritu de la regla, acotándola:

| Paso | Qué ve | Qué hace |
|---|---|---|
| `_cabeceras_recientes()` | asunto, remitente, destinatarios, `internetMessageId` | los no leídos de las últimas `CORREO_HORAS`, con `$select` |
| `_noche_clasificar()` | **solo asunto y remitente** | `responder` / `informativo` / `ruido` |
| `_motivo_no_responder()` | remitente y destinatarios, **sin modelo** | frena el borrador de lo automático, lo apartado y lo que va en copia |
| `_cuerpos_de()` | el cuerpo, **solo de los `responder` que pasaron la puerta** | `uniqueBody` en texto, leído a trozos hasta `CORREO_MAX_DESCARGA` y recortado a `CORREO_MAX_CUERPO` |
| `_redactar_respuesta()` | ese cuerpo | el borrador, con el modelo grande |
| `_guardar_borrador()` | — | `POST /me/messages/{id}/createReply` |

### A quién no se le contesta

El clasificador acierta casi siempre, pero «casi siempre» aplicado a **escribir en tu
nombre** no basta: un aviso del banco que salga «responder» acaba en un borrador que no
debería existir, y cada borrador es una llamada de pago. Por eso, entre la clasificación
y el redactor hay una puerta —`_motivo_no_responder()`— que vive **fuera del modelo**.
La regla que la justifica: *lo que se puede decidir con un dato exacto no se le pregunta
a un modelo.*

| Motivo | Cómo se decide |
|---|---|
| `automatico` | el trozo anterior a la arroba es `noreply`, `no-responder`, `notificaciones`, `alertas`, `avisos`, `mailer`, `postmaster`, `bounce`, `newsletter`, `soporte`, `info`… |
| `remitente_apartado` | la dirección o su dominio está en `NOCHE_NO_RESPONDER` (configurable: el banco, la gestora) |
| `en_copia` | tu dirección **no** está en `toRecipients` y **sí** en `ccRecipients` |
| `cuerpo_no_leido` | pasó la puerta, pero `_cuerpos_de()` no trajo su cuerpo: Graph falló, pasaba de `CORREO_MAX_DESCARGA` o no se entendía. Sin cuerpo no se redacta: el modelo contestaba solo con el asunto |

Tres detalles que no son obvios:

- **El patrón mira el trozo de antes de la arroba, con separadores.** Un `search` a secas
  por «alert» o por «info» apartaría a `alerta.roja@`… y también a `javier.infante@` y a
  `arnoldo@`, que llevan «info» y «no» dentro y contestan perfectamente.
- **Ante la duda, no se redacta.** Los dos errores no pesan igual: no redactar sale en el
  parte, con su motivo, y se ve en un segundo; redactar de más cuesta dinero y deja en
  Borradores una respuesta a nadie.
- **Sin destinatarios no se calla nada.** Un correo a una lista de distribución llega con
  `toRecipients` vacío, y no saber a quién iba no es prueba de que no iba a ti. Lo mismo
  si no se pudo averiguar la dirección del propio buzón (`_buzon_yo()`, una llamada a
  `/me` por proceso): sin ella la regla del «voy en copia» simplemente no se aplica. Lo
  que se guarda es la dirección, **nunca el fallo**: un `/me` que no contesta deja la
  regla apagada esa noche, y la siguiente se vuelve a preguntar.

El motivo se guarda en `datos.no_responder` del item, así que el parte enseña **por qué**
un correo se quedó sin borrador en vez de que parezca un olvido. Y solo se apunta en los
que el clasificador mandó a «responder»: en uno que ya era ruido, el motivo no explica
nada y confunde.

Y lo que **no** pasa:

- De una newsletter o de un aviso del banco no se abre nada: la clasificación sigue viendo
  solo cabeceras, y si esa clasificación **falla**, el defecto es `ruido` — el que no toca
  nada. Un fallo del modelo no puede acabar abriendo treinta correos.
- El cuerpo no se guarda en ningún sitio. Se lee, se usa y se olvida: en Supabase quedan el
  asunto, el remitente y el borrador, que es lo que tú vas a ver.
- Los correos siguen sin leer por la mañana, exactamente donde estaban: leer un mensaje
  por Graph no cambia `isRead` —eso solo lo hace un `PATCH` que aquí no existe—, igual que
  el `BODY.PEEK` del IMAP de antes. Hay un test que comprueba que no sale ni un PATCH.
- **No hay camino de envío.** En todo el turno no se llama a `enviar_correo()` ni a
  `smtplib` ni una vez, y hay un test que lo comprueba. Mandar el borrador es un acto tuyo,
  en tu cliente de correo.

### Por qué Graph y no IMAP

El buzón es el de Outlook, y el IMAP de Outlook está cerrado: su servidor anuncia
`LOGINDISABLED` y `AUTH=XOAUTH2`, o sea que desde que Microsoft retiró la autenticación
básica **la contraseña no vale**, tampoco una de aplicación. Se puede comprobar en diez
segundos y sin credenciales:

```python
import imaplib; print(imaplib.IMAP4_SSL("outlook.office365.com", 993).capabilities)
```

Quedaban dos caminos: reaprovechar el token de Graph para autenticarse por IMAP con
XOAUTH2, o hablar Graph a secas. Se eligió Graph porque el backend **ya** lo habla para el
calendario, con la renovación de tokens resuelta y probada, y porque el resultado es menos
código y no más: `createReply` deja el borrador colgando del hilo sin construir un MIME a
mano, y desaparece el problema de la carpeta de borradores, cuyo nombre no es estándar en
ningún sitio (`Drafts`, `[Gmail]/Borradores`, el nombre en el idioma de la cuenta) y cuyo
fallo dejaba el borrador en una carpeta nueva donde no iba a mirar nadie.

**El cuerpo se lee acotado.** `uniqueBody` ya deja fuera los adjuntos —viajan por
`/attachments` y aquí no se piden nunca—, que era la mitad del problema que tenía el
`BODY.PEEK[]` de IMAP, donde cuerpo y adjunto venían juntos. Lo que queda por acotar es un
cuerpo HTML desmesurado, y Graph no permite cortarlo en el servidor como hacía el fetch
parcial (`<0.N>`): se lee a trozos con `stream=True` y se **abandona el correo** si pasa de
`CORREO_MAX_DESCARGA`. Se devuelve nada y no un trozo a propósito: medio JSON no se puede
parsear, y un correo respondido a medias es peor que no respondido.

Tampoco hace falta el rodeo del UID: el `id` de Graph identifica al mensaje y no a su
posición, así que el turno puede volver a por el cuerpo de unos pocos minutos después sin
riesgo de bajarse otro correo.

**El permiso hay que volver a darlo una vez.** El consentimiento de Outlook que ya está
guardado es anterior al buzón y no incluye `Mail.ReadWrite`: al encender el correo hay que
pulsar «Conectar Outlook» en el dashboard otra vez. Y pedir un permiso no consentido en
una *renovación* no devuelve un token capado, devuelve un error — que sin red de seguridad
dejaría sin calendario, sin avisos y sin resumen diario, con «Sesión de Outlook caducada»
como único síntoma. Por eso `get_valid_token()` reintenta con los permisos de siempre si
la renovación ampliada falla: lo que se queda sin funcionar es el buzón, que además lo
dice en el registro con lo que hay que hacer.

## El código: un atajo, no un camino nuevo

Esto ya estaba casi entero montado (`docs/REVISION_NOCTURNA.md`), y conviene saberlo antes
de «añadirlo»:

```
01:37 UTC  revision-nocturna.yml → routine (solo lectura) → issue en GitHub
           → revision-aviso.yml → POST /revision/hallazgos
           → fila en revision_hallazgos + aviso DIFERIDO a las 08:30 con botones
08:30      «Arreglarlo» → _revision_decidir → _disparar_arreglo → PR → merge
```

Lo único que le faltaba para ser un turno de noche era **no esperar a las 08:30 para
preguntar**. Con `NOCHE_ARREGLA=1`, `revision_hallazgos()` llama a `_arreglar_de_noche()`,
que reusa entero el camino que ya existía —la misma tabla, el mismo estado `arreglando`, la
misma rutina de arreglo— y solo cambia quién aprieta el botón. Por la mañana te encuentras
el aviso de despliegue que también existía ya, con el CI en verde.

La condición **no es «es de madrugada»** sino «este aviso se iba a quedar esperando a
mañana de todas formas» (`_cuando_avisar(ahora) > ahora`). Si hay horas hasta que lo veas,
no tiene sentido gastarlas preguntando; si el aviso salía ya, no hay nada que adelantar.

Lo único propio es la instrucción, y dice explícitamente **que no se mergee**: la regla de
que ninguna sesión despliega no se toca porque nadie esté mirando, se toca menos. Es el
mismo trato que las averías: actuar y preguntar después, en vez de preguntar y actuar.

Si el disparo falla, `_arreglar_de_noche` devuelve la fila a `pendiente` y se cae al camino
de siempre. Mejor preguntarte a las 8:30 que quedarse callado con el hallazgo dentro.

## El parte de la mañana

Llega por dos sitios, y por ninguno más: **no** manda un correo (ya tienes el resumen
diario) ni añade una notificación nueva a las que hay.

- **El widget «Anoche»** del dashboard, con lo que hay agrupado por área y un par de
  botones por cosa: *Visto* y *Descartar*. «Visto» **no envía nada** — quiere decir «lo he
  mirado y me vale». Las dos decisiones van por `POST /noche/items/{id}/decidir` con un
  PATCH condicionado a `estado=eq.pendiente`, para que dos pestañas abiertas o el botón
  pulsado dos veces no cuenten como dos decisiones.
- **Hablando**, por el mismo modo llamada de siempre. El aviso de las 08:30 trae un botón
  «Que me lo cuente» que abre `?llamada=1&noche=1`; el parte **solo sale si se pide** y no
  entra en el orden de prioridades de `GET /llamada/pendiente`, porque es un informe y no
  una decisión esperando respuesta — descolgar por un permiso de despliegue no debe empezar
  contándote el buzón de anoche. Jarvis tiene además la herramienta `turno_de_noche` para
  cuando lo preguntes a cualquier hora.

La frase de una línea la escribe el backend (`_frase_parte`) porque la **dice** Jarvis al
descolgar y la **lee** el widget: dos copias acaban siendo dos frases distintas.

### Una noche en blanco tiene que decir qué se miró

El parte del 2026-09-17 salió con todo a cero y con razón —la Bandeja de entrada no tenía
ni un correo sin leer a las tres de la mañana— y aun así fue un fallo, porque lo que
llegó al móvil fue «No hubo nada que hacer esta noche» y eso **no se distingue de un turno
averiado**. Peor todavía: se parece mucho a «no tienes correo», que es falso cuando tus
reglas de Outlook sacan el correo de la bandeja antes de que el turno pase por allí
(aquella noche había 96 sin leer en `Newsletters`, una carpeta que el turno no mira).

Un área que no encuentra nada devuelve, junto a sus items, una **nota de lo que miró**, y
esa nota se guarda dentro de `noche_partes.resumen`, en `revisado` (es una columna `jsonb`,
así que no hace falta migración). Para el buzón hay cuatro estados, y el sentido de todo
esto es que los cuatro se cuenten distinto:

| `revisado.correo.estado` | Qué dice el parte |
|---|---|
| `ok` (con `mirados`, `horas`, `carpeta`) | «Miré la bandeja de entrada y no había ningún correo sin leer de las últimas 24 h.» |
| `apagado` | «No miré el buzón: la parte del correo está apagada.» |
| `sin_outlook` | «No miré el buzón: Outlook no está conectado.» |
| `fallo` | «No pude mirar el buzón: no contestó.» |

Para que `fallo` sea distinguible hizo falta tocar una pieza de más abajo:
`_cabeceras_recientes()` devolvía lista vacía tanto con un buzón limpio como con un 403 de
Graph. Ahora lanza `BuzonCaido`, **y esa es la regla general**: una función que lee algo de
fuera no puede contestar «no hay nada» cuando lo que pasa es «no lo sé». Un área que
revienta entera también deja su nota, que es justo el caso que antes llegaba mudo.

El widget «Anoche» enseña además **la hora a la que corrió** (`creado_at`), que es la
prueba de vida del turno y lo único que sigue estando cuando no hay nada que enseñar.

## El turno de Claude

Lo de arriba hace una cosa fija. Esto (2026-12-27) es lo que faltaba: cada madrugada, una
sesión larga de Claude (Opus, unos 45 minutos) con tu vida delante y una pregunta abierta,
**«¿qué puedo dejarle resuelto para mañana?»**. Elige tres o cuatro cosas y las trabaja a
fondo: una contradicción entre un WhatsApp y el calendario, un plazo que se echa encima, un
texto ya redactado. Y antes que nada, lo que le hayas encargado: «déjalo para esta noche».

```
03:15  el tick abre la noche (fila en noche_claude) y encarga la sesión a caja
       └─ chat/jarvis_claude.py  →  claude -p, solo con el MCP /mcp/noche?turno=…
            mira → trabaja → noche_entregar (se guarda al momento) → noche_cuaderno
       la criba: otra sesión, sin herramientas, quita lo obvio, lo dudoso y el relleno
       el parte: filas en noche_items + un aviso a la hora de siempre
09:00  lo que quedó propuesto llega al móvil con Sí y No
```

| Estado de `noche_claude` | Qué pasa |
|---|---|
| `trabajando` | la sesión larga. Es el único estado en el que `/mcp/noche` enseña herramientas |
| `cribando` | la segunda pasada |
| `cerrando` | se escribe el parte; quien consigue poner este estado es el único que lo escribe |
| `cerrado` | hay propuestas esperando a que sea de día |
| `archivado` | acabada |

### Qué puede tocar

Listas cerradas, escritas en `main.py` y comprobadas al arrancar:

- **Mirar** (`_NOCHE_CLAUDE_LEER`): lo de las misiones, menos las cámaras, la casa por dentro y
  `donde_estoy` / `trafico`, que le piden la ubicación al móvil y podrían despertarte.
- **Hacer** (`_NOCHE_CLAUDE_HACER`): recordarte algo, guardar una idea, encargar una
  investigación, vigilar una página. Dejan de estar en cuanto la noche ha leído a otros.
- **Proponer** (`_NOCHE_CLAUDE_PROPONER`): citas, tareas, WhatsApp, alarmas, pelis, llamar a
  alguien. No se hace: se guarda, y por la mañana llega al móvil con la frase que escribe el
  backend. Hasta `NOCHE_CLAUDE_PROPUESTAS`, y solo si va unida a algo que sobrevivió a la
  criba y que no has descartado en el widget.
- **Los correos sin leer** (`noche_correos`, `noche_correo_leer`): los automáticos y los
  remitentes apartados no se abren, por la misma puerta que el turno del buzón. Ahí es donde
  llegan los códigos de un solo uso.

### Lo que no se relaja

- **Lo ajeno contamina la noche entera**, y se apunta en la fila *antes* de enseñárselo al
  modelo: si no se puede apuntar, no se le enseña. El cuaderno cuenta como ajeno, porque lo
  escribió una sesión que había leído correos.
- **El texto de un WhatsApp propuesto no se queda guardado**: en el parte va «Mandar por
  WhatsApp a Aimar», y el mensaje se borra de la fila al preguntártelo (o al caducar).
- **Una noche rota no se cuenta como una noche tranquila.** «Miré la agenda y el correo y no
  encontré nada» y «se quedó a medias: no terminó en 45 minutos» son frases distintas, y lo
  entregado antes del corte se conserva. Sin nada útil no hay aviso, solo el parte.

### Cómo aprende

- **«Descartar» en el widget** cuenta: lo descartado en los últimos 30 días se le dice al
  empezar, y además `noche_entregar` rechaza por código un título que se le parezca.
- **El cuaderno** es lo único que recuerda de una noche a otra: hilos abiertos, lo ya mirado y
  lo que te sirve. Lo reescribe entero cada vez (6.000 caracteres). Está en la columna
  `cuaderno` de la última noche; vaciarla es empezar de cero.
- **«Lo que miré y dejé fuera»**, al pie del widget, es para corregirle: si ahí hay algo que sí
  querías, el fallo es de criterio y no de datos.

### Los encargos

«Prepárame esto para mañana», por chat, voz o teléfono: `dejar_para_la_noche`; la lista y
cancelar, `encargos_noche`. Van primero, la criba no los puede quitar, y si una noche no
salen se intentan otra vez. A la tercera se dice y se dejan. Una noche rota no cuenta.
Solo están con `NOCHE_CLAUDE=1`.

### Encenderlo

1. Aplicar `supabase/migrations/20261227_noche_claude.sql`.
2. En caja, copiar `chat/jarvis_claude.py` donde está el servicio y reiniciarlo
   (`systemctl --user restart jarvis-claude`). Sin esto, el parte dirá que falta copiarlo.
3. Desplegar el backend.
4. **Probarlo a mano antes de encenderlo.** Sirve con el interruptor apagado, y también de día:

   ```bash
   curl -X POST "$BACKEND_URL/noche/claude/correr" -H "X-Auth-Token: $BRIEF_TOKEN"
   ```

   Repetido, dice cómo va. `?forzar=1` rehace la de hoy si ya había acabado (sin borrar el
   parte de la primera).
5. Si lo que trae vale la pena, `NOCHE_CLAUDE=1` en `backend/.env`.

**Lo que hay que saber**: no cuesta dinero, pero gasta límite de la suscripción de Claude, la
misma del chat y del teléfono. Y jacobo duerme desde las 00:30, así que de madrugada
`vida_buscar` no contesta: para algo dicho hace meses, el turno depende de lo que haya en el
correo, el calendario y los WhatsApp recientes.

## Tablas

`supabase/migrations/20260914_turno_noche.sql`. **Aplicarla el mismo día que se mergea**
(las migraciones se aplican a mano y por eso se olvidan).

| Tabla | Para qué |
|---|---|
| `noche_partes` | una fila por noche; `fecha` es la PK y eso es lo que da la idempotencia. `resumen` guarda las cuentas **y `revisado`**, la nota de lo que se llegó a mirar |
| `noche_items` | lo que se hizo. `area` ∈ correo / codigo / agenda, más jarvis / recado (el turno de Claude); `estado` pendiente → aprobado \| descartado |
| `noche_claude`, `noche_encargos` | el turno de Claude, abajo. `20261227_noche_claude.sql` |

`_anotar_en_el_parte()` abre el parte si no existe: el atajo del código se dispara cuando
la revisión abre su issue, que puede caer un día en que el turno no corrió. Sin eso, ese
item se estrellaría contra la clave foránea y se perdería sin ruido.

**Abrir el parte no es hacer el turno.** Se escribió dando por hecho que el atajo llega
después del turno, y en invierno no: el cron de la revisión cae a las 02:37 y su issue
puede entrar antes de `HORA_NOCHE`. Con el INSERT del parte como única reserva, el tick de
las tres se encontraba el 409 y daba la noche por hecha sin mirar el buzón. Ahora el turno
se marca en `resumen` (que el atajo nunca escribe): en el mismo INSERT si abre él, o con un
PATCH condicional a `resumen=is.null` si el parte ya estaba. Y la frase del parte cuenta el
código de los items guardados, no del `resumen`, que lo escribe el turno con sus correos
y nunca llegaba a contar el arreglo.

## Lo que falta

Se hizo la primera fase: el carril, el buzón y el atajo del código. Los recados los hace
desde el 2026-12-27 el turno de Claude (`dejar_para_la_noche`). Queda un área de las cuatro
que se decidieron, y **no se empieza hasta ver cuánto cubre ya ese turno**:

- **Agenda del día siguiente.** Conflictos, desplazamientos imposibles (ya hay Google Maps),
  huecos de entreno y sesiones dadas sin cobrar. Todo sale de `get_events(credentials=None)`
  y `get_class_events(...)`, que ya usa `construir_brief()`. Los items serían propuestas que
  al aprobarlas llaman a `crear_evento` / `editar_evento`, herramientas de Jarvis que ya
  existen y ya piden confirmación.

Y un requisito de configuración: `CORREO_LEER=1` y, **una sola vez**, volver a conectar
Outlook desde el dashboard para consentir `Mail.ReadWrite`. Sin eso, `NOCHE_CORREO=1` no
hace nada y el registro lo dice en cada intento. El correo entrante (`_revisar_correo`, la
regla proactiva que existía desde antes) lleva apagado desde que se escribió por lo mismo:
nunca hubo buzón configurado.
