<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# La zona de desarrollo

Una vista propia, a pantalla completa, a la que se entra con el botón 🛠 de la esquina
superior derecha del dashboard. No es un widget ni un modal: es **otra aplicación dentro
de la aplicación**, con sus propias pestañas, y su público es una sola persona haciendo
una sola cosa — mirar cómo va el sistema y decidir qué tocar después.

## Por qué existe

Las señales de si esto funciona ya estaban todas, pero repartidas: los logs en un
endpoint, el gasto en otro, el SHA desplegado en `GET /`, las migraciones en un directorio
que hay que comparar a ojo con Supabase, y las ideas en un fichero Markdown de 373 líneas.
Averiguar "¿qué está roto y desde cuándo?" costaba abrir cinco sitios, y por eso **no se
hacía**: la copia de seguridad de Supabase estuvo meses fallando en cada ejecución sin que
nadie lo notara, y una migración pasó un mes sin aplicar rompiendo dos cosas a la vez.

La zona dev es la respuesta a eso: **un sitio donde mirar antes de tocar nada**, y donde
apuntar lo que se ha visto para que no se olvide.

Lo que ya existía dentro del panel ⚙ (backend, agente, presencia, avisos, registro,
gasto) se muda aquí y crece. En ⚙ queda una sola línea de resumen con enlace: lo que se
mira deprisa desde el móvil sigue estando a un toque, y el detalle no se duplica.

## Dónde retomar

**Estado al 2026-09-12.** Las fases 1, 2 y 3 están hechas: Ideas, Estado, Logs,
Despliegue, Crons, Base de datos, Config, Línea de tiempo, Agente y jobs, Salud de datos y
Avisos. Lo siguiente es la **fase 4** («el resto»), empezando por el gasto.

**El parte** (la franja de arriba y las insignias del menú, ver «El parte») está hecho y es
solo frontend: no pide nada al desplegar.

Lo único que hay que hacer a mano al mergear esto:

1. **Aplicar `supabase/migrations/20260910_migraciones_aplicadas.sql`.** Es la que crea el
   registro; mientras no esté, la pestaña Base de datos lo dice nombrándola y no puede
   saber qué falta. Declara aplicadas las 35 anteriores.
2. **Reconstruir el add-on**: `/dev/bd`, `/dev/config` y los tres endpoints de la fase 3
   (`/dev/linea`, `/dev/jobs`, `/dev/avisos`) son backend.

La fase 3 **no añade ninguna migración**: todo lo que enseña ya estaba escrito en tablas
que existen. Lo que no había era forma de cruzarlas.

**La convención que estrena esa migración: toda migración nueva termina insertando su
nombre en `migraciones_aplicadas`.** Dos líneas al final del `.sql`:

```sql
insert into public.migraciones_aplicadas (nombre) values ('20261015_lo_que_sea')
  on conflict (nombre) do nothing;
```

Sin esa línea, la migración se aplica pero la zona dev sigue diciendo que falta.

Al añadir una pestaña: un fichero en `src/components/dev/`, su entrada en `PESTANAS` de
`src/lib/dev.js` con `fase: 1` para encenderla (vive ahí y no en `ZonaDev.jsx` desde el
parte, que necesita sus nombres, y un `.jsx` solo puede exportar componentes), y la lógica
que se pueda probar sin pantalla a `src/lib/dev.js`, que es donde están los tests. Si la
pestaña tiene algo que pueda ir mal, dale también su lectura en `LECTURAS_PARTE` y su
bloque en `parteDelSistema` para que salga en el parte.

Lo que quedó decidido y no hace falta volver a discutir: dónde vive (vista propia, no
modal), qué pasa con ⚙ (una línea y un enlace), la forma de una idea (la de
`docs/IDEAS.md`, pero guardando con solo el título), el refresco (automático solo en lo
que es gratis, y en la fase 2 solo si hay credencial de GitHub) y qué puede tocar la zona
dev (vaciar el registro, forzar envíos, reintentar jobs; nunca desplegar).

## Decisiones de forma

| Decisión | Por qué |
|---|---|
| Vista a pantalla completa, no modal | Son muchas pestañas y tablas densas: en un modal no cabe, y en un widget menos. El dashboard queda intacto. |
| Sin router: un estado más en `Dashboard.jsx` | El proyecto no tiene router a propósito (CLAUDE.md). La vista se enciende con un `useState`, como los modales. |
| Pensada para escritorio | Es donde se desarrolla. En móvil se ve, pero no se optimiza: para el móvil ya está el resumen de ⚙. |
| Misma paleta, más densidad | Las variables CSS del dashboard (`--bg`, `--accent`…), pero monoespaciada en los datos, tablas finas y mucha información por pantalla. Se tiene que notar que es otra zona. |
| Ficheros propios en `src/components/dev/` | **Excepción explícita a la regla de "toda la UI en `Dashboard.jsx`"**, anotada también en CLAUDE.md. La regla existe para que un widget no se convierta en un fichero suelto; esto no es un widget: son miles de líneas que ninguna sesión que vaya a tocar el dashboard necesita cargar. Una pestaña por fichero. |
| El parte no decide tonos: llama a las funciones de cada pestaña | `parteDelSistema` usa `filasDeEstado`, `resumenMigraciones`, `estadoGraph`, `estadoJob`, `estadoMetrica`, `estadoRegla`, `estadoWorkflow`, `estadoSondeo`… las mismas que pintan cada pestaña. Si una pestaña cambia su criterio, el parte cambia con ella; con un criterio propio, la franja y la pestaña acabarían diciendo cosas distintas. Por eso un «sin configurar», el PC apagado o un sondeo opcional callado no salen: sus pestañas no los pintan en rojo ni en ámbar. |
| No leído es gris, nunca verde | Una lectura que falla deja su pestaña con un «?» en gris y la franja dice «No se ha podido comprobar: …». Y el verde exige además haber leído el sistema con el backend respondiendo. «No hay nada que mirar» y «no he podido mirar» son cosas distintas, y confundirlas es el error de siempre de este proyecto. |
| Lo que se repite se agrupa en un item | Cinco métricas atrasadas, tres tablas que no existen o cuatro jobs fallidos son UN punto cada uno («5 métricas sin datos…», con como mucho tres nombres). Un parte con veinte puntos grita, y lo que grita deja de leerse. Los jobs, además, solo de los últimos 7 días: uno de hace un mes dejaría la insignia en rojo para siempre. |

## La regla del dinero

**Nada que cueste dinero se refresca solo.** El refresco automático solo puede llamar a
endpoints que peguen contra el propio backend o contra Supabase, que son gratis. Todo lo
que acabe en OpenAI, Whisper o ElevenLabs va detrás de un botón explícito que dice que
cuesta, y no se dispara al abrir la pestaña.

Es la misma regla que gobierna el modo llamada (el micro del navegador es gratis y por eso
se usa; Whisper se paga y por eso no) y no es negociable en una zona que uno deja abierta
en una pestaña del navegador toda la tarde.

Y por lo mismo, **lo gratis tampoco se refresca con la pestaña oculta**. Todas las pestañas
con refresco automático lo montan con `refrescarMientrasSeVea()` (en `src/lib/dev.js`), y
no con un `setInterval` suelto: mientras el navegador no la enseña no pide nada, y al
volver a verse refresca en el acto si ya tocaba. Antes una zona dev olvidada en segundo
plano seguía pidiendo el registro cada cinco segundos y gastando cuota de GitHub en
Despliegue y Crons para pintar pantallas que nadie miraba.

## El parte

Una franja fija entre la cabecera y el menú con **una frase**: lo peor de todas las
pestañas, primero lo rojo y luego lo ámbar («3 cosas que mirar — Migraciones: 1 sin
aplicar: … · Regla lluvia silenciada · …», y «+N más» a partir del quinto). Cada punto es
un enlace que abre su pestaña, con el detalle en el `title`. Y cada botón del menú lleva
una insignia con cuántos puntos tiene y el peor tono, o un «?» gris si su lectura falló.
Sin insignia es que no hay nada que mirar.

Existe porque para saber si algo iba mal había que abrir once pestañas una a una, y eso,
como todo lo que cuesta cinco clics, no se hacía. Es solo frontend: junta lo que las
pestañas ya piden a sus endpoints, con la lógica en `src/lib/dev.js` (`LECTURAS_PARTE`,
`leerParte`, `parteDelSistema`, `insigniasPorPestana`, `textoDelParte`) y sus tests en
`tests/frontend/devParte.test.js`. No toca la línea de resumen del panel ⚙
(`resumenEstado`), que sigue mirando solo el sistema.

**No todo se lee con la misma cadencia**, y cada una tiene su porqué:

| Lectura | Endpoint | Cuándo | Por qué |
|---|---|---|---|
| `sistema` | `/` y las de `leerEstadoSistema` | al abrir y cada 60 s | Backend propio y Supabase: gratis. |
| `jobs` | `/dev/jobs` | al abrir y cada 60 s | Ídem. |
| `avisos` | `/dev/avisos` | al abrir y cada 60 s | Ídem. |
| `datos` | `/health/diagnostico` | al abrir y cada 60 s | Ídem. |
| `bd` | `/dev/bd` | al abrir y con «comprobar todo» | Son ~35 consultas de cuenta contra la cuota del plan gratuito de Supabase; la pestaña Base de datos tampoco se refresca sola. |
| `config` | `/dev/config` | al abrir y con «comprobar todo» | Solo cambia al reconstruir. |
| `crons`, `despliegue` | `/dev/crons`, `/dev/despliegue` | solo con «+ GitHub»; cada 5 min si la respuesta trae `github.con_credencial` | Gastan cuota de la API de GitHub: 60 por hora sin `DEPLOY_GITHUB_TOKEN`, para toda la casa. Hasta pulsar, la franja dice «Crons y Despliegue sin comprobar (a botón)». Con credencial, la misma cadencia que la pestaña Despliegue, nunca la del minuto. |

Todo el refresco se **pausa con la pestaña del navegador oculta** (`refrescarMientrasSeVea`), y al
volver a ella se relee al momento si lo último tiene más de un minuto. La lectura de cada
fuente va por su cuenta (`Promise.allSettled`): que `/dev/jobs` responda 500 deja esa
pestaña en gris y el resto del parte intacto. Lo que se leyó al abrir sigue contando
aunque el intervalo no lo repita, y por eso «comprobado hace…» cuenta desde la lectura más
vieja de las que se enseñan, no desde la última.

El refresco de cada minuto no enciende el «comprobando…»: la franja parpadeando cada
sesenta segundos sería ruido. Solo lo hacen la carga inicial y los dos botones, que además
se apagan mientras leen.

## Qué puede tocar

La zona dev no es solo de lectura, pero solo hace cosas que ya existen como endpoint y que
son reversibles o repetibles: vaciar el registro (`DELETE /logs`), forzar el resumen
diario o el informe semanal (`POST /brief/send`, `POST /informe/send`), reintentar un job
del PC (`POST /jobs/{id}/retry` y, justo después, `POST /relaunch-agent`: un job devuelto a
la cola con el PC encendido no lo recogería nadie), despertarlo (`POST /wake-pc`; la pestaña
dice si lo ejecuta caja o el Home Assistant de respaldo) y devolverle la voz a una
regla que se ha silenciado sola (`POST /avisos/reglas/{regla}/reactivar`) — que es
reversible por partida doble: si vuelve a acumular votos negativos, se callará otra vez.
Y, desde el 2026-09-23, encender o apagar que una regla cotidiana además te llame por
teléfono (`POST /avisos/reglas/{regla}/llamar`, ver `docs/LLAMADAS.md`).

**Y desde el 2026-09-10, despliega.** El botón *Desplegar* de la pestaña Despliegue
llama a `POST /dev/reconstruir`. En `caja` (desde el 2026-09-23) el backend deja un
fichero `pedido` en un directorio montado (`DESPLIEGUE_DIR`), y una unidad `systemd`
`.path` de la máquina lo recoge y ejecuta `desplegar.sh`; su salida queda en
`~/stack/despliegue/ultimo.log`. Entre el 20 y el 23 de septiembre el botón estuvo roto
—seguía llamando al Supervisor del Green, que en `caja` no existe— y desplegar pedía
entrar por SSH. No se le da al contenedor el socket de Docker a propósito: sería root en
la máquina entera a cambio de un botón, y el pedido solo sabe decir «despliega `main`».
Como add-on del Green se lo pedía al Supervisor él mismo, y ese camino sigue ahí. Es la
única cosa de aquí que no es reversible ni repetible sin consecuencias, así que es la
única que pregunta antes con un `confirm`, dice en la pregunta lo que va a pasar (el
backend se para 1-2 minutos) y luego **espera a que vuelva y enseña con qué sha lo ha
hecho** — que responder y traer el código nuevo no son lo mismo.

Lo que sigue sin poder hacer: reconstruir sola. No hay refresco, ni reintento, ni nada
automático que lo dispare; hace falta una persona y un JWT de usuario.

## Las pestañas

Por fases. Cada fase es un PR.

### Fase 1 — el armazón y lo que se usa a diario

1. **Ideas** — la checklist. Tabla `ideas_dev` en Supabase con la forma que ya usa
   `docs/IDEAS.md` al pensar (qué, por qué, por dónde se empieza, esfuerzo, área, estado),
   porque es el formato que sirve para decidir dentro de tres meses y el que le sirve a
   una sesión de Claude para ejecutarla. Se crea rápido —título y Enter— y se completa
   después: si escribir una idea da pereza, no se escribe.
2. **Estado** — lo que hoy enseña ⚙, ampliado: backend y su latencia, agente PC,
   presencia, avisos, registro, gasto.
3. **Logs** — `app_logs` con filtro por nivel y por fuente, búsqueda de texto, el
   `context` completo de cada entrada y refresco en vivo.

### Fase 2 — qué está roto

4. **Despliegue** (hecha) — el sha del Green contra el `main` de GitHub contra el que
   sirve Vercel, con la lista de commits que le faltan al backend. Responde de un vistazo
   "¿entró la reconstrucción?", que ya mordió una vez. **No reconstruye**: eso se pulsa a
   mano en Home Assistant, y la pestaña lo recuerda en vez de ofrecer un botón que no
   puede existir.
5. **Crons** (hecha) — el último run de cada workflow programado, los envíos del resumen
   y del informe, las averías abiertas del vigilante y **quién sigue sondeando**.
6. **Base de datos** (hecha) — filas por tabla y, sobre todo, **qué migraciones están
   aplicadas y cuáles no**. Lo aplicado sale de la tabla `migraciones_aplicadas` y lo
   esperado del propio repositorio: ninguna de las dos listas se mantiene a mano.
7. **Configuración** (hecha) — qué variables tiene puestas el backend y cuáles le faltan:
   lo que `backend/check_config.py` sabe, pero sin consola, más la sesión de Microsoft,
   que es la única credencial que caduca sola. **Nunca el valor**: solo si está puesta.

### Lo que se decidió al escribir la fase 2

| Decisión | Por qué |
|---|---|
| El sha del frontend lo aporta el navegador | El despliegue de Vercel no pasa por el backend, así que nadie más lo sabe. `vite.config.js` hornea `VERCEL_GIT_COMMIT_SHA` en el bundle como una `VITE_*` más; en local vale `dev` y la pestaña lo dice en vez de comparar contra nada. El backend lo valida como sha antes de meterlo en una URL de GitHub. |
| El refresco automático depende de `DEPLOY_GITHUB_TOKEN` | La regla del dinero no aplica —la API de GitHub es gratis— pero la cuota sí: 60 peticiones/hora sin credencial, que una pestaña abierta se gasta sola. Con token son 5.000 y se refresca; sin él, solo a botón, y la pantalla dice por qué. |
| La lista de programados va a mano en `backend/main.py` | Un workflow no publica su cron por la API, y el contenedor del add-on solo lleva `backend/`. Va en la constante `PROGRAMADOS`, y **un test la compara con los `.yml` que llevan `schedule:`**: si se añade un cron y no se apunta aquí, falla el CI. Sin ese test, la lista se quedaría atrás exactamente igual que se quedó atrás la copia de seguridad. |
| Un cron que corrió BIEN pero hace demasiado también es rojo | La copia de Supabase falló meses seguidos; lo contrario —que deje de dispararse— no produce un solo run rojo al que agarrarse. Se compara con `cada_horas` por el doble de margen (`MARGEN_PROGRAMADO`, en `src/lib/dev.js`), que absorbe el retraso de GitHub (horas, no minutos: de cinco a nueve en octubre de 2026, aunque desde que los lanza n8n a su hora ya no se nota) y las noches sin commits de la revisión nocturna. |
| Los sondeos se cuentan en memoria | Es una escritura cada 15 segundos, siete días a la semana: guardarla costaría más de lo que vale. Se pierden al reiniciar, y por eso `/dev/crons` da también cuánto lleva el proceso en pie — «no ha sondeado» y «no ha sondeado desde que arranqué hace 40 segundos» son cosas distintas. |
| La marca del sondeo la pone el middleware | Son diez rutas y se olvidaría justo en la que se caiga. Un 403 **no** cuenta como sondeo: HA llamando con el token mal es exactamente el fallo que hay que ver. |
| Las migraciones aplicadas se registran, no se adivinan | `migraciones_aplicadas` (una fila por migración) frente a sondear el esquema tabla por tabla. Sondear hay que mantenerlo a mano —un mapa de migración a tabla o columna— y una migración sin entrada en ese mapa pasaría desapercibida, que es el fallo que la pestaña viene a evitar. **La convención nueva: toda migración termina insertando su nombre**, y hay un test que comprueba que la del registro se declara a sí misma. |
| «Sin configurar» no se pinta en rojo | Media aplicación es opcional a propósito, y el kit de `docs/DESPLIEGUE.md` se instala a trozos. Rojo sería mentir: lo que hace falta es que se vea QUÉ parte no va a funcionar. Rojo se reserva para lo que está roto de verdad — una tabla que no existe, una zona horaria inválida, una sesión de Microsoft sin refresh token. |
| Config no devuelve valores, solo si están | Esa pantalla vive detrás de un JWT de treinta días. Devolver valores la convertiría en un volcado de secretos con una puerta de treinta días, y hay un test que lo comprueba contra las claves del entorno de pruebas. |
| Reconectar Outlook se puede pulsar **cuando todo funciona** | El otro botón de conectar vive en el widget del día detrás de `authNeeded`, o sea que solo aparece cuando la sesión YA está rota. El caso que hacía falta es el contrario: todo va bien y hay que pedir un permiso nuevo. Pasó al darle a Jarvis acceso al buzón (`Mail.ReadWrite` no estaba en el consentimiento viejo) y hubo que generar la URL a mano desde una sesión de Claude Code. Si el navegador bloquea la ventana emergente —`window.open` después de un `await` es justo lo que cazan—, la pantalla ofrece el enlace en vez de quedarse muda. |
| La lista de «qué falta» es la de `check_config.py` | `GRUPOS` salió de dentro de `main()` a nivel de módulo para que la lean los dos. Con dos listas, la de la consola y la de la pantalla, una se queda atrás en cuanto alguien añade una variable — y las dos existen justo para decir qué falta. |
| El backend se reconstruye a sí mismo, en vez de pulsarlo una persona | El segundo paso —ir a la interfaz de HA— se posponía, y producción se quedaba atrás mientras el aviso del móvil daba el arreglo por desplegado. El `SUPERVISOR_TOKEN` que el Supervisor le da a cada add-on permite `/addons/self/rebuild` sin tocar `docker`, que es lo que bloquea el Protection mode. El precio: `hassio_api`/`hassio_role: manager` en un `config.yaml` que se copia a mano por Samba. |
| Reconstruir responde 202 y se va | La reconstrucción mata este proceso, así que la respuesta no saldría nunca si se esperara a que terminara. Se contesta primero, se lanza en un hilo, y quien llama sondea `GET /` hasta que el sha cambie. |
| El agente PC y la llamada no se pintan en rojo por callar | El PC está apagado la mayor parte del día. Llamar avería a eso es llamar avería a la noche, y una pantalla que grita cuando todo está bien deja de mirarse. |

### Fase 3 — qué pasó

8. **Línea de tiempo** (hecha) — todo lo de un día en un solo hilo cronológico: registro,
   avisos, cola del PC y sus etapas, ingestas del reloj y correos. Se puede retroceder día
   a día y apagar carriles. Vivía en seis tablas y no había forma de ver la secuencia, que
   es lo único que hace falta para entender una avería.
9. **Agente y jobs** (hecha) — quién está vivo y cuánto lleva callado, la cola con las
   etapas de cada job desplegables, las últimas entregas resueltas, y los dos botones que
   ya existían: despertar el PC y reintentar un job fallido.
10. **Salud de los datos** (hecha) — sobre `GET /health/diagnostico`, que ya contestaba
    esto desde agosto pero solo desde una consola: qué fuente ha dejado de escribir, y por
    métrica cuándo llegó el último dato y cuántos huecos tiene. **Con un cambio de aparato
    apuntado** (`salud_ajustes`, que viaja en la misma respuesta como `ajustes`), lo que
    lleva **más de 7 días** sin llegar pasa a gris —«ya no la mide tu aparato (desde el
    cambio a …)»—, se ordena al final y **no cuenta en el parte**; de 4 a 7 días sigue en
    rojo, y sin cambio apuntado todo sigue en rojo pasados 3 días. Nació al cambiar del
    Watch a la pulsera: siete métricas que ya no existen dejaban el parte en rojo para
    siempre. El porqué de los siete días, en `docs/SALUD.md` («Lo que vigila la frescura»).
11. **Avisos y reglas** (hecha) — qué salió, por qué (`GET /avisos/{id}/porque`, que se
    pide solo al abrir un aviso), la estadística de votos de cada regla, cuáles se han
    silenciado solas —con el botón de devolverles la voz—, las reglas que propuso Jarvis y
    las páginas que vigila. Y el panel «Además del aviso, llámame»: qué reglas del día a
    día hacen sonar el teléfono y cuántas llamadas van hoy contra su tope.
11b. **Disco de pelis** (2026-12-10) — qué se puede borrar del disco de jacobo para
    hacer sitio, con su porqué y ordenado por GB (`GET /pelis/limpieza`), y el botón que
    lo borra (`POST /pelis/limpiar`, con las claves y los títulos que enseña). Nada viene
    marcado. Detalle y reglas en `docs/PELIS.md`, «Limpieza del disco». No entra en el
    parte: lee tres servicios de jacobo y no es una avería.

### Lo que se decidió al escribir la fase 3

| Decisión | Por qué |
|---|---|
| La línea del día va en hora LOCAL, no UTC | Lo que pasó a las 00:30 de esta noche es de hoy, aunque en UTC (y en verano) sea de ayer. Con la ventana en UTC, media noche de eventos aparecía en el día que no era. Mismo criterio y misma forma que `/avisos/enviados`. |
| Lo que no se puede leer se DICE (`sin_leer`) | Es el único error que estas pantallas no se pueden permitir: un día tranquilo y tres tablas caídas traen los dos cero eventos. Por eso nada de aquí usa `_supabase_error` —un 502 dejaría la pantalla en blanco por una tabla— y por eso una tabla que no responde sale como `null` y nunca como lista vacía. |
| Una ingesta de salud es UN evento, no cien | Un envío del Watch escribe entre veinte y cien filas en el mismo segundo: sin agrupar por (fuente, minuto), un solo envío tapa el día entero. Y lo que se quiere saber no es qué métricas llegaron, sino que llegó algo, de quién y a qué hora. |
| El intervalo va como `and=(...)` y no como dos parámetros | En un diccionario de query params la misma clave no cabe dos veces: `created_at=gte.X` y `created_at=lt.Y` se pisaban y la consulta se traía desde la fecha hasta hoy, sin error ninguno. |
| Se recorta por el principio, no por el final | El tope existe para el día en que algo entra en bucle y escribe mil filas — que es justo el día en que esta pantalla hace falta. Lo último que pasó es lo que se está mirando. |
| El refresco automático solo mirando HOY | Un día pasado no cambia. Refrescarlo es gastar peticiones para volver a pintar exactamente lo mismo. |
| Las etapas de los jobs van en UNA consulta | Treinta jobs en la tabla serían treinta idas y vueltas para pintarla. Van con `job_id=in.(...)` y ya repartidas por job en la respuesta. |
| El botón de reintentar solo sale donde el endpoint lo acepta | `POST /jobs/{id}/retry` exige `status=failed` **y** `claimed_by`: ofrecerlo en un `pending` sería ofrecer un 409. Y donde no sale se dice por qué — quedarse sin intentos y no haber sido cogido nunca son dos problemas distintos. |
| Una regla silenciada se pinta en ROJO | No ha fallado nada, y precisamente por eso: significa que el sistema dejó de avisarte de algo y no te lo dijo. Sale en la lista **aunque lleve semanas sin mandar nada** —que es lo normal, porque está callada—, cruzando los avisos enviados con `avisos_reglas`. |
| Los votos se cuentan aquí, no en `avisos_reglas` | Esa tabla guarda los "no útil" SEGUIDOS, que es lo que dispara el silencio, y no cuántos avisos ha mandado la regla. Son dos cuentas distintas y hacían falta las dos. |
| El "por qué" de un aviso se pide al abrirlo | Son doscientos avisos en la ventana: pedirlo con la lista serían doscientas consultas para leer una. |
| La fase 3 no añade ni una tabla | Todo lo que enseña ya estaba escrito. El problema nunca fue que faltaran datos: era que estaban en seis sitios que nadie cruza a mano. |

### Fase 4 — el resto

12. **Gasto** — con histórico y por día. Incluye lo que hoy da `GET /gasto` (OpenAI vía
    Jarvis), más ElevenLabs (voz y Scribe) y el consumo contra los límites del plan
    gratuito de Supabase, Vercel y Cloudflare. Las suscripciones fijas quedan fuera: no
    hay API que las dé y una cifra escrita a mano envejece mal.
13. **CI, PRs y revisión nocturna** — último run, PRs de ramas `arreglo/*`, hallazgos sin
    atender.
14. **Rendimiento** — cuánto tarda cada servicio del que esto depende y cuántas veces ha
    fallado. Requiere que el backend empiece a medirlo: hoy no se guarda.
15. **Consola de endpoints** — lanzar cualquier endpoint con la sesión ya puesta y ver la
    respuesta cruda.
16. **Interruptores** — todo lo que se enciende, apaga o pausa, en un solo sitio.
17. **Banco de pruebas de Jarvis** — el prompt completo, qué herramienta elige y los
    tokens de esa llamada. **Cuesta dinero: solo bajo botón.**
18. **Evals** — resultados guardados de `evals/`. No lanza tandas desde la web (cuestan).
19. **Diario de cambios** y **mapa del proyecto** — los últimos commits con si están ya
    desplegados, y el repo de un vistazo.
