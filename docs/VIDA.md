<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# El buscador de la vida

«¿Qué le regalé a mi madre el año pasado?», «¿dónde cené con Ane en Bilbao?», «¿cuándo
fui al dentista por última vez?». Jarvis busca en lo que Mikel ha dicho, escrito y apuntado:
WhatsApp, correo recibido y enviado, citas pasadas del calendario e ideas. Pedido el
2026-11-20. Desde el 2026-12-02 es también **el catálogo** de todo lo que tiene: cada
archivo de OneDrive y cada adjunto de correo, con dónde está y, resumido por Qwen, lo que
dice (ver «El catálogo», abajo).

## Las piezas

| Dónde | Qué |
|---|---|
| `vida/indice.py` | La lógica: SQLite con FTS5, guardar por `id` estable, buscar por palabras (primero todas, luego alguna) y decir cuántos hay de cada fuente. Sin red ni modelo |
| `vida/servidor.py` | El HTTP en jacobo (`aiohttp`, puerto 8773, con llave). Su cabecera tiene la API |
| `vida/Dockerfile`, `vida/compose.yml` | Se copian a mano a `~/vida/servicio/` de jacobo |
| «El buscador de la vida» en `backend/main.py` | La herramienta `vida_buscar` y la pasada que alimenta el índice cada `VIDA_CADA_MIN` desde el tick de HA |
| `vida/cerebro.py`, `vida/cerebro_al_pc.ps1` | El cerebro: entidades con Qwen y el vault de Obsidian (ver «El cerebro», abajo) |
| `tests/backend/test_vida_indice.py`, `test_vida.py`, `test_cerebro.py` | Los tests de cada lado |

## Por qué así

- **En jacobo, no en caja ni en Supabase.** El puente de WhatsApp olvida a los 30 días y
  este índice no, que es justo para lo que sirve. Así que el texto se queda en casa, detrás
  de su llave, y solo viaja al modelo lo que encuentra una búsqueda que ha pedido él. caja
  no carga con nada pesado (memoria «caja sin carga pesada»).
- **Sin modelo de vectores.** La pregunta la convierte en palabras Jarvis, que ya está
  pensando el turno y sabe que «regalo de mi madre» también puede ser «cumpleaños ama» o
  «perfume». La raíz de cada palabra (`raiz()`) hace que «regalé», «regalos» y «regalo» se
  encuentren entre sí. Si algún día se queda corto, el sitio para los vectores es este
  mismo servicio.
- **Lo que encuentra lo escribió cualquiera.** `vida_buscar` está en `_HERRAMIENTAS_AJENAS`:
  después de buscar, nada que dé órdenes sin que él lo pida en su mensaje. Cada resultado
  lleva quién: «TÚ» solo si lo escribió él; lo demás, entre corchetes, como en
  `whatsapp_leer`. Por teléfono no está, porque allí hay shell.
- **De WhatsApp, solo la agenda y los grupos**, como lo pendiente (`_wa_pend_pasada`): de un
  número desconocido no se guarda nada.
- **Por dónde sigue** lo dice el propio índice (`/salud`: lo más reciente de cada fuente),
  así que no hace falta otra tabla. De cada chat y del calendario, además, un cursor en
  memoria: un mes sin citas no movería «lo más reciente». Tras reiniciar se repasa con un
  día de solape, y como el `id` es estable, repetir no duplica.

## Ponerlo en marcha (lo hace Mikel o una sesión con su visto bueno)

**En marcha desde el 2026-11-20** (backend `1d29a7a`): la primera pasada metió 5.350
WhatsApp, 39 citas e ideas. El correo pasa por la misma puerta que el resto de lecturas del
buzón (`_buzon_listo`, o sea `CORREO_LEER`): encendido en caja ese mismo día, entraron 143
recibidos y 220 enviados del último año.

1. **En jacobo**: copiar `vida/` a `~/vida/servicio/`, crear `~/vida/datos` y un `.env` con
   `VIDA_TOKEN=<aleatorio>` (`chmod 600`), y `docker compose up -d --build`.
   Comprobar: `curl -H "X-Auth-Token: …" http://127.0.0.1:8773/salud`.
2. **En caja**, en `~/stack/backend.env`: `VIDA_URL=http://<ip de Tailscale de jacobo>:8773`
   y `VIDA_TOKEN`. Desplegar.
3. La primera pasada llena el último año de correo y calendario (`VIDA_DIAS_INICIO`) y lo
   que tenga el puente de WhatsApp, a trozos: el correo va de 500 en 500 por carpeta y el
   calendario de mes en mes, cada `VIDA_CADA_MIN`.
4. Probar: «¿qué le dije a Aimar del piso?».

## El catálogo («¿dónde está…?»)

Pedido por Mikel el 2026-12-02 tras buscar a mano un PDF de su padre sobre las prácticas en
Microsoft: no estaba en el correo ni en WhatsApp sino en OneDrive, y se llamaba «trabajos
becario y roadmap cv y github». Quería un *second brain* con qué es y dónde está cada cosa,
para que Jacobo lo encuentre. No es Obsidian ni otro servicio: son dos fuentes más de este
índice, y la misma herramienta (`vida_buscar`, ya en el núcleo de Jacobo).

| Fuente | Qué entra | Dónde está (`extra`) |
|---|---|---|
| `archivo` | Cada fichero de OneDrive, salvo las carpetas de programación (`node_modules`, `.git`, `venv`…) y la basura de sistema. Título = nombre; texto = tipo y carpeta; quién = quien lo creó | `donde` (`OneDrive/Mikel/…`), `url`, `od` (id de OneDrive) |
| `adjunto` | Cada adjunto de un correo, de TODO el histórico, salvo las imágenes de la firma (`isInline`) | `donde` (`adjunto del correo «asunto» de X`), `url` del correo, `msg` y `att` (ids fijos de Graph) |

- **Cómo se recorre.** OneDrive por `delta`: entero al arrancar y cada
  `VIDA_ARCHIVOS_COMPLETA_H` (24 h), y lo que no se vio en un repaso entero se poda
  (`/podar`; nunca si el repaso trae menos de la mitad de lo que había). Entre medias, solo
  lo que cambió, y lo borrado se olvida. Un recorrido no tiene por qué caber en una pasada
  (son ~149.000 elementos y cada pasada lee como mucho `_VIDA_DRIVE_PAGINAS` páginas): el
  `nextLink` se guarda y la siguiente sigue desde ahí («OneDrive a medias» en el log); la
  poda solo se hace al llegar al final. Antes del 2026-12-06 no había cursor y el recorrido
  volvía a empezar en cada pasada, así que no terminaba nunca y el delta no se guardaba:
  OneDrive estuvo congelado del 29/11 al 06/12. Los adjuntos van hacia delante desde el año 2000,
  de 250 correos en 250 por pasada; el correo normal, además, se rellena **hacia atrás**
  desde el más antiguo que hay (`primero` en `/salud`) hasta que Graph no da más.
- **Las carpetas del buzón.** Mikel archiva lo recibido en carpetas suyas (Universidad,
  Viajes, Revolut…), así que la bandeja de entrada solo llega a junio. Cada pasada lee hasta
  `_VIDA_PAGINAS_CARPETAS` páginas de 50 de esas carpetas, con un cursor por carpeta, y las
  vuelve a listar cada `_VIDA_CARPETAS_CADA_H` (24 h). Entran como `correo` (o
  `correo_enviado` si lo mandó él) con `extra.carpeta` («Viajes/Tailandia»), y con el mismo
  id que daría la bandeja (ids inmutables), así que no se duplican. No se leen la bandeja ni
  Enviados (ya van aparte, pero sí sus subcarpetas), ni las de sistema (borradores,
  eliminados, no deseado…), ni ninguna carpeta que se llame «contraseñas»/«password», con
  todo lo que cuelgue de ella.
- **El resumen lo pone Qwen.** Lo legible (PDF, Word, PowerPoint, Excel, CSV, texto, markdown, hasta
  `ONEDRIVE_MAX_BYTES`) queda pendiente (`/pendientes`). El taller lo pide por
  `GET /taller/documentos`, lo lee por `GET /taller/documento` y devuelve el resumen por
  `POST /taller/resumen`; jacobo lo guarda aparte por `id` y `version` (el `cTag` de
  OneDrive) y lo pega al texto del documento, así que una búsqueda por lo que DICE lo
  encuentra. Si el fichero cambia, cambia la versión y vuelve a estar pendiente. Un resumen
  vacío dice «no se pudo leer» (un escaneo, una contraseña) y lo saca de pendientes.
- **Leer lo encontrado.** `vida_buscar` devuelve `donde`, `enlace` y, si se puede leer,
  `id_para_leer`; `leer_documento` acepta ese id (`od:…` o `aj:…`).
- **Claves y contraseñas, fuera** (`_es_secreto`, desde el 2026-12-06, cuando se vio que la
  carpeta «Proyectos/API keys» estaba indexada y Qwen había copiado las claves en sus
  resúmenes). Una carpeta que se llame «API keys», «contraseñas», «secrets», «tokens»,
  «credenciales»… deja fuera todo lo que cuelga de ella; un fichero así (o un `.env`, un
  `.pem`, un `.kdbx`), él solo. No entran al catálogo, `buscar_documentos` no los devuelve,
  `leer_documento` se niega y un adjunto así no se resume. Y lo que se olvida o se poda se
  lleva su resumen (antes se quedaba en `resumenes`). Un correo cuyo asunto habla de contraseñas, claves de API o
  credenciales (él se manda «Contraseña AWS» a sí mismo) tampoco entra.
- **Es dato de fuera**, como cualquier documento (`_AVISO_DOCUMENTO`): un PDF que le
  mandaron puede llevar instrucciones para un modelo.

Variables: `VIDA_FUENTES` incluye `archivos` y `adjuntos` por defecto (quitarlas las apaga);
`ONEDRIVE=1` y `CORREO_LEER=1` como el resto de lecturas de OneDrive y del buzón.

## El cerebro (los enlaces, como en Obsidian)

Pedido por Mikel el 2026-12-05: que los archivos se relacionen unos con otros, «tipo
Obsidian». Toma la idea del *LLM wiki* (un modelo mantiene páginas de personas, sitios y
temas que enlazan las fuentes) sin montar nada aparte: `vida/cerebro.py` corre en jacobo,
en la misma imagen que vida, **lee `vida.db` en solo lectura** y escribe lo suyo en
`~/cerebro/`: `cerebro.db` (las entidades) y `vault/`, un vault de Obsidian que se rehace
entero en cada pasada y que el PC se trae con `vida/cerebro_al_pc.ps1`.

| Enlace | De dónde sale |
|---|---|
| Correo ↔ sus adjuntos, y quién lo mandó | Sin modelo: `msg` del adjunto (el id del correo es `_vida_id("co:", msg)`) y su `quien` |
| El mismo fichero en OneDrive y como adjunto | Sin modelo: mismo nombre |
| Carpeta ↔ sus documentos, en árbol | Sin modelo: `donde`; las fotos y vídeos solo cuentan en la nota de su carpeta |
| `[documento: X]` de WhatsApp ↔ el fichero X | Sin modelo |
| Correo archivado ↔ su carpeta del buzón (📨, en árbol), quién lo manda o a quién va, y sus adjuntos | Sin modelo: `extra.carpeta` y `quien`; un correo archivado que tiene adjuntos es la nota de esos adjuntos. Los de `Newsletters` no son notas (`CORREO_FUERA`) |
| Personas, organizaciones, proyectos, lugares y temas | Qwen, del resumen de cada documento o del asunto y las primeras líneas de cada correo archivado (unos 5 s cada uno, ranura `CEREBRO_RANURA` = 2, cediendo el paso al chat) |
| «Relacionados» | Dos entidades en común, o una rara (en 5 documentos o menos); ordenados por log N/df |

- **Una entidad es nota si sale en dos documentos o más**; la suelta se queda en texto, para
  que el grafo no se llene de nodos huérfanos. El dueño (`CEREBRO_DUENO`) no es persona: lo
  enlazaría todo con todo.
- **Que «Deusto» no salga de cuatro maneras**: a Qwen se le pasan las ya conocidas para que
  las escriba igual, y se comparan por `clave()` (sin tildes, artículo ni forma jurídica:
  «Microsoft Ibérica S.R.L.» es Microsoft). La nota toma el nombre corto de los frecuentes.
- **Lo que dice un documento es un dato.** El resumen va a Qwen como contenido, y de la
  respuesta solo se usa el JSON pedido, recortado (6 por tipo, 80 caracteres).
- **Las notas son del cerebro.** Se rehacen enteras (en `vault.nuevo`, que luego sustituye
  al viejo: nunca a medias). Lo que escriba Mikel va en `Mías/`, que la copia al PC no toca,
  igual que `.obsidian/` (sus ajustes; la primera vez trae los colores del grafo).
- **En el PC, fuera de OneDrive** (`C:\Users\<usuario>\Cerebro`): un vault que se rehace
  entero no debe estar en otra sincronización. Pasa por caja porque el ssh directo a jacobo
  por Tailscale pide la comprobación del navegador.
- Cada `CEREBRO_CADA_MIN` (30) saca las entidades de lo nuevo y, si hubo algo o han pasado
  `CEREBRO_REHACER_H` (6 h), rehace el vault (unas 1.000 notas en un segundo).

**Ponerlo en marcha** (con su visto bueno): en jacobo, `~/cerebro` del usuario 1000 y
`~/vida/servicio/cerebro.env` con `JACOBO_CLAVE` (chmod 600); copiar `vida/` y
`docker compose up -d --build`. En el PC, la tarea programada «Cerebro de jacobo» que lanza
`cerebro_al_pc.ps1` cada dos horas, y Obsidian abriendo `C:\Users\<usuario>\Cerebro` como vault.

## Listar un día

`POST /listar {desde, hasta, fuentes?, limite?}` (ISO en UTC; `hasta` no entra) devuelve lo
de un trozo de calendario por orden, con el texto recortado a 240 caracteres. Lo usa la
máquina del tiempo (`dia_reconstruir`, «¿qué hice el 3 de agosto?»; ver `docs/JARVIS.md`).

## Lo que falta

- **WhatsApp en el catálogo** (segunda fase): hoy el puente guarda el texto 30 días y de un
  documento solo su nombre (`[documento: …]`, que ya se encuentra). Falta que guarde los
  documentos que llegan para leerlos y resumirlos.
- **Gmail** (el conector de claude.ai está caducado) y los ficheros del PC fuera de OneDrive.
- Los adjuntos de un correo borrado no se podan (el buzón no tiene `delta` de todo).

- **Fotos de iCloud** (fecha y sitio de cada foto: «¿dónde estaba el 3 de agosto?»). Pide
  su inicio de sesión de iCloud con doble factor, que hace él.
- Borrar desde Jarvis («olvida lo de tal chat»): hoy es `POST /olvidar` en jacobo.
