<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

# El router

Mikel escribe qué hay que hacer y un modelo pequeño decide quién lo hace. Lo pidió el
2026-12-06: no elegir a mano entre Qwen y Opus cada vez, y que Opus, cuando le toque,
piense y reparta lo mecánico a la cuadrilla de Qwen.

| Ruta | Quién | Cuándo |
|---|---|---|
| **qwen** | El Qwen de jacobo contesta directamente (ranura `QWEN_RANURA`, la 2) | Preguntas y respuestas autocontenidas: explicar, traducir, resumir algo pegado, un regex, una función suelta. Gratis y sin cupo de Claude |
| **opus** | Opus 5.5 pensando (`--effort high`), de **jefe**, en la carpeta del proyecto elegido y con el MCP de la cuadrilla | Todo lo demás: tocar ficheros, diseñar, depurar, lo ambiguo, lo que dependa de contexto que Qwen no tiene. Decide él qué hace y qué encarga a Qwen (uno o varios, pensando o no), revisa con `resultado` y aplica |

## Por qué una sola pregunta

Hubo un router de cinco rutas (un Qwen o varios, pensando o no, u Opus) en
`Cuadrilla/router/encarga.py`. Se cambió a dos porque Haiku no ve el código: no puede
saber si un trabajo se parte en piezas independientes ni si una pieza exige razonar. Eso lo
decide mejor Opus con el repositorio delante. A Haiku se le deja la pregunta que sí acierta,
«¿hace falta jefe?», y ante la duda dice Opus. Medido el 2026-12-06: ~2,5 s y una fracción
de céntimo de cupo por decisión.

Dos datos del banco (`Cuadrilla/banco/RESULTADOS.md`) que están en el prompt del jefe:
Qwen acierta más pensando al máximo en código (24/28 frente a 19/28, medido el 2026-12-17; el
5/14 de antes era por un tope de 4.000 tokens) y así trabaja la cuadrilla, aunque una pieza tarde
hasta 50 minutos; la respuesta directa de Qwen sigue sin pensar. Y encargar algo de diez
líneas cuesta más (escribir el encargo, esperar, revisar) que hacerlo.

## Las piezas

| Dónde | Qué |
|---|---|
| `router/router.py` | El servicio de `caja`, fuera de Docker y sin dependencias. Trabajos, eventos, decidir, Qwen y el jefe |
| `router/logica.py` | Lo puro: los prompts, los argumentos de `claude`, la validación y la traducción de los eventos de Claude Code y de llama-server. Tests en `router/test_logica.py` (`python -m pytest router -q`) |
| `backend/main.py`, «La sección Router» | `/router/*` con JWT: valida, reenvía con `ROUTER_TOKEN` y retransmite (SSE). Tests en `tests/backend/test_router.py` |
| `src/components/router/` | La sección a pantalla completa (botón ROUTER de la cabecera). `estado.js` es lo puro (cómo cambia un mensaje con cada evento, las conversaciones del navegador); tests en `tests/frontend/routerChat.test.jsx` |

## Un trabajo vive en caja, no en la pestaña

Un encargo de Opus con la cuadrilla puede tardar media hora, y el móvil se bloquea antes.
Por eso cada petición es un **trabajo** del router (`POST /trabajos` → `{id}`) cuyos eventos
se leen aparte (`GET /trabajos/<id>/eventos?desde=N`), desde donde se quedó, tantas veces
como haga falta. Cada evento lleva su `n`; el navegador guarda el último que vio en la
conversación (localStorage) y, si se corta o se vuelve a abrir la sección, pide `desde = n + 1`.
Cerrar la pestaña deja de **leer**; el trabajo sigue. Para pararlo, el botón Detener
(`/cancelar`).

El router manda un **latido** cada 15 s cuando no pasa nada (Opus esperando a la cuadrilla
puede estar minutos callado): el túnel de Cloudflare corta a los 100 s una conexión sin
tráfico. El backend lo reenvía como comentario SSE, que nadie pinta.

Los trabajos terminados se guardan en `~/router/trabajos/` (los 60 últimos) y sobreviven a
un reinicio del servicio; los que estaban en marcha al reiniciar quedan como error («el
router se reinició con el trabajo a medias»), porque su proceso murió con él.

Eventos: `ruta` (`ruta`, `motivo`, `forzada`), `texto`, `pensando`, `mensaje` (empieza otro
mensaje del modelo: lo de antes pasa a la línea de actividad como nota), `herramienta`
(`detalle` en castellano: «Lee main.py», «Encarga a Qwen: tests de fechas»),
`herramienta_fin`, `aviso`, `fin` (`respuesta`, `modelo`, `segundos`, `tokens`/`tps` de Qwen,
`coste_usd` y `sesion_claude` de Opus), `error`, `cancelado`.

## Lo que el jefe puede y no puede tocar

Los argumentos de `claude` se montan en `logica.comando_jefe`, nunca los manda el backend:

- **Herramientas**: leer, buscar y editar ficheros (en la carpeta del proyecto: `dontAsk`
  niega lo de fuera), la cuadrilla, y de terminal **solo git**: leer, ramas, `add` y
  `commit`. **Nada de push** ni de web.
- **Sin web, a propósito.** Lo que lee el jefe acaba en encargos a la cuadrilla, y la
  cuadrilla ejecuta las comprobaciones (`pytest`, `npm test`…) en caja. Una página con texto
  preparado no debe poder llegar a un comando en la máquina que lo aloja todo.
- **Solo el MCP de la cuadrilla** (`--strict-mcp-config`) y **nada que preguntar**
  (`--permission-mode dontAsk`): no hay nadie delante para aprobar un permiso.
- **Commits sin rastro de la herramienta** (`--settings` con `includeCoAuthoredBy: false` y
  `attribution` vacía): la norma de autoría de `CLAUDE.md`. Y solo si Mikel lo pide.
- **Solo se llega con un JWT de usuario.** El router ejecuta trabajo sin lista blanca
  posible (lo que decida Opus, y las comprobaciones de la cuadrilla), así que no hay
  herramienta de Jarvis que lo llame: un modelo no puede proponerlo. Backend → router con
  `ROUTER_TOKEN`, solo de cabecera, comparado en tiempo constante y fail-closed.

Qwen directo no tiene herramientas: solo texto. Si jacobo no contesta (duerme de 00:30 a la
mañana), el trabajo pasa a Opus y se dice con un `aviso`.

**Conversaciones con las dos rutas.** Qwen recibe el historial (los 12 últimos turnos). Opus
reanuda su propia sesión (`--resume`) si la conversación ya tuvo un trabajo suyo **en el
mismo proyecto** (la sesión vive en su carpeta); si no, recibe lo hablado delante del
mensaje (`logica.prompt_jefe`).

## Lo que cuesta

Haiku y Opus van con la **suscripción** con la que está iniciada la CLI en caja (Pro): no se
cobran aparte, gastan cupo. La sección enseña «≈0,42 $ de cupo» con el `total_cost_usd` que
da Claude Code, que es lo que costaría por API: sirve para comparar, no es una factura.
Qwen no cuesta nada. Hay dos trabajos a la vez como mucho (`ROUTER_CONCURRENCIA`).

## Instalar en caja

```bash
mkdir -p ~/router && cp ~/stack/Life-Assistant/router/{router.py,logica.py} ~/router/
cp ~/stack/Life-Assistant/router/env.example ~/router/.env && chmod 600 ~/router/.env
# editar ~/router/.env: ROUTER_TOKEN (nuevo, largo), rutas y la IP de jacobo
mkdir -p ~/.config/systemd/user && cp ~/stack/Life-Assistant/router/router.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now router
# el mismo token en el backend, y desplegar:
echo "ROUTER_URL=http://172.17.0.1:3342" >> ~/stack/backend.env
echo "ROUTER_TOKEN=<el mismo>" >> ~/stack/backend.env
```

Al cambiar `router.py` o `logica.py`: copiarlos otra vez y `systemctl --user restart router`.
Mientras haya un trabajo en marcha, reiniciar lo deja a medias.

Comprobar: `curl -s -H "Authorization: Bearer $TOKEN" http://172.17.0.1:3342/estado`.

## Lo que queda abierto

- **Medir el router** con unas 40 peticiones reales de Mikel etiquetadas a mano (qué ruta
  debía ser): cuántas manda a Opus sin necesidad y, sobre todo, cuántas manda a Qwen y no
  debía.
- **La ranura 2 se comparte** con la cuadrilla si alguien la configura ahí. Hoy la cuadrilla
  de caja usa la 1 (la de por defecto), con el fondo y el taller.
- Adjuntos: la sección no los tiene todavía (Jacobo sí). Para Opus bastaría con dejarlos en
  la carpeta del proyecto.
