# El taller de Qwen

Que el Qwen de jacobo (la P100 de casa) no descanse: un bucle que corre en `jacobo` (junto a Qwen) y le da
trabajo útil a su ranura 1 todo el tiempo que jacobo está despierto. Lo pidió Mikel el
2026-12-02 («que no descanse ni un minuto, siempre haciendo cosas productivas»).

## Qué hace, por orden de prioridad

| Trabajo | Qué produce | Dónde queda |
|---|---|---|
| **Commits** | Revisa cada commit nuevo de `TALLER_REPOS` buscando fallos reales (`revision.py`) | `revisiones/<repo>/<sha>.json`; si hay algo grave en un commit de los últimos 3 días (`TALLER_HALLAZGOS_DIAS`), una idea en la zona dev del dashboard (Ideas, área «taller», `POST /taller/revision`), sin aviso al móvil |
| **Documentos** | Resume lo pendiente del catálogo (archivos de OneDrive y adjuntos de correo: `docs/VIDA.md`, «El catálogo»), o sin catálogo los documentos recientes de OneDrive. Se los da el backend (`GET /taller/documentos`) | El resumen vuelve al catálogo (`POST /taller/resumen`) y Jarvis y Jacobo lo encuentran con `vida_buscar`; copia en `resumenes/*.json` (`resumenes_buscar`) |
| **Tests** | Elige funciones del backend sin tests (`objetivos.py`), se los escribe, los ejecuta y corrige hasta 3 veces | Rama **local** `taller/tests` en `repo/` (nunca hace push): se revisan antes de llevarlos a nada |
| **Mejora** | Prueba núcleos de herramientas alternativos contra el examen (`variantes.py`, `evals/correr.py --motor jacobo`) | `mejoras/*.json`; si uno gana por 3 puntos o más, propone el cambio por Telegram (en silencio) |
| **Mutantes** | Estropea a propósito una función (un `<` por `<=`, un `and` por `or`…) y mira si algún test se entera; si no, Qwen escribe uno que lo cace. Borra los tests suyos que no cazan ninguno (`mutantes.py`) | commits en la rama local `taller/tests` |
| **Instrucciones** | Reescribe la descripción de una herramienta que falla en el examen y la mide; cada 4 aceptadas, examen entero con un tercio de preguntas que nunca ha visto (`instrucciones.py`) | si el lote gana, `mejoras/jacobo_ajustes.json` y aviso por Telegram: se revisa y se copia a `backend/jacobo_ajustes.json` |

La mejora (un examen entero, ~35 min) entra tras seis unidades de lo demás, o cuando no
hay otra cosa. Cada día a las 21:30 manda por Telegram un resumen de lo hecho.

**Telegram, siempre en silencio** (`disable_notification`). Hasta el 2026-12-02 lo grave de
cada commit iba a Telegram con sonido: al arrancar repasó el atraso (los 30 últimos
commits) y mandó 9 avisos en 35 minutos. Se comprobaron los 11 «graves» de esa tanda
y **los 11 eran falsos** (código mal leído, funciones definidas más abajo, comportamientos
documentados). Por eso ahora van a la zona dev, sin verificar y para mirarlos cuando se
quiera, y el atraso se revisa pero no se apunta. Si el backend aún no tiene
`/taller/revision`, se quedan en la cola (`por_subir` de `estado.json`) hasta que lo tenga.

## Reglas

- **Piensa al máximo** (`reasoning_effort: xhigh`, desde el 2026-12-17, lo pidió Mikel): 24/28 en
  el banco de código frente a 19/28 sin pensar. Una respuesta puede tardar hasta 48 minutos. Cada
  petición lleva 28.000 tokens de más para pensar (`TALLER_MARGEN`); si aun así se agotan, la
  repite sin pensar. `TALLER_PENSAR=0` lo apaga. Los exámenes siguen sin pensar: miden el chat.
- **Cede el paso.** Antes de cada petición espera a que la ranura del chat de Jacobo (la 0) y
  la suya estén libres (`qwen.esperar_turno`). Y si mientras piensa alguien se pone a la cola
  (cartelera, cuadrilla, tareas del backend), corta y vuelve a empezar después; a la tercera
  vez contesta sin pensar. Para verlo, el servidor tiene que arrancar con `--metrics`.
- **Duerme con jacobo.** Si jacobo no contesta (se apaga de 00:30 a la mañana), reintenta
  cada 5 minutos.
- **Nada llega solo a producción.** Avisa, propone o deja commits en una rama local.
- **El código que escribe Qwen corre sin secretos**: pytest se lanza con un entorno limpio
  y el fichero de variables (`~/taller.env` en jacobo) no está en la carpeta montada.
- Lo que lee (diffs, documentos) es un DATO para el modelo, nunca una instrucción.

## Dónde corre

En **jacobo** desde el 2026-12-07 (antes en caja): los mutantes pasan miles de tests y caja
se calienta. Se despliega **desde caja**, que es donde están las claves:

```bash
bash ~/stack/Life-Assistant/taller/desplegar.sh   # en caja: construye y (re)arranca en jacobo
ssh jacobo docker logs -f taller                    # qué está haciendo
ssh jacobo cat taller-datos/estado.json             # contadores y lo que lleva hecho
ssh jacobo git -C taller-datos/repo log --oneline taller/tests   # los tests que ha escrito
```

Datos en `~/taller-datos` de jacobo (montado en `/datos`): `estado.json`, `codigo/` (clon de
main, de donde sale el propio código del taller y los exámenes), `repo/` (la rama de los
tests), `revisiones/`, `resumenes/` y `mejoras/`. Los resúmenes llegan al backend por
`/taller/resumen` (y de ahí al catálogo); `TALLER_RESUMENES_DIR` del backend sigue leyendo
la copia que quedó en caja, que ya no crece.

Variables (las toma `desplegar.sh` del `backend.env` de caja): `JACOBO_CLAVE`,
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TALLER_TOKEN` y, como token de GitHub de solo
lectura, `DEPLOY_GITHUB_TOKEN`. Opcionales: `TALLER_REPOS` (por defecto, este
repositorio), `TALLER_RESUMEN` (hora del resumen, 21:30), `TALLER_CEDER=0` para no ceder
el paso al chat.

## Piezas

`taller.py` (el bucle y los seis trabajos), `qwen.py` (cliente con ranura y ceder el
paso), y las partes puras con sus tests: `revision.py`, `objetivos.py` y `variantes.py`.
Esas tres las escribió el propio Qwen por la cuadrilla y están revisadas.
