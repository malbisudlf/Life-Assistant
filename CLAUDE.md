# CLAUDE.md

Guía para trabajar en este repositorio. **Este fichero es el índice y lo que aplica
siempre**; el detalle de cada área vive en `docs/` (ver "Dónde está el resto de la
guía"). Antes de tocar un área, lee su fichero entero: casi todos los errores que se
pueden cometer aquí ya los hemos cometido antes y están documentados.

## Qué es este proyecto

Dashboard personal de un único usuario (Mikel) que centraliza calendario de Outlook,
salud del Apple Watch, entrenamientos personales, ideas por voz, hogar inteligente
(Home Assistant) y un agente PC autónomo. **Todo el proyecto está en español**:
comentarios, commits, strings de UI y mensajes de error de la API.

- **Producción frontend**: https://life-assistant-smoky.vercel.app (Vercel, deploy automático al hacer push a `main`)
- **Producción backend**: https://api.lifeassistantbackend.bid — corre **en `caja`**
  (el ThinkPad con Debian, desde el 2026-09-20) con Docker Compose, y sale a internet
  por su propio Cloudflare Tunnel. Desplegar = `desplegar.sh` en `caja` o el botón
  *Desplegar* de la zona dev (ver "Despliegue"). La fuente de verdad de esa máquina es
  el repositorio HomeLab. El add-on del Green (`addon/life-assistant/`) sigue
  instalado **parado y en `boot: manual`** como camino de vuelta, y **Fly está
  suspendida**. Arrancar cualquiera de los dos es tener dos backends contra el mismo
  Supabase: ver `docs/MIGRACION_BACKEND.md` y «Gemelos» en `backend/main.py`
- **Base de datos**: Supabase (PostgreSQL vía REST), solo accesible desde el backend con la service key

## ⚠️ Repo público — reglas de seguridad

El repositorio es **público en GitHub**. Antes de cualquier commit o push:

- **No hardcodear nunca** IPs, direcciones, emails, tokens, contraseñas ni rutas de
  usuario (`C:\Users\<usuario>\...`) en ficheros versionados. Este fichero incluido.
- **Todos los secretos** van en `backend/.env`, `agent/.env` o `HOMEASSISTANT.md` — los
  tres están en `.gitignore`.
- **Valores por defecto de `os.getenv()`**: dejarlos vacíos (`""`) si el valor es
  personal o sensible.
- **Secretos críticos sin fallback**: `SECRET_KEY` y `DASHBOARD_PASSWORD` **no** tienen
  valor por defecto — si faltan, el backend lanza `RuntimeError` al arrancar (fail-fast).
  Nunca volver a poner un fallback tipo `"fallback-secret"`/`"changeme"`: en un repo
  público permitiría forjar JWT válidos si la variable no estuviera configurada en
  producción.
- **Antes de hacer push**: revisar si el diff contiene algún dato personal.
- **`git filter-repo` ya se ejecutó** (2026-05-15) — el historial está limpio **hasta
  ahí**, y eso no es lo mismo que limpio. Lo que entró después no lo cubre: el commit
  `1239a4b` (2026-09-06) citaba un fragmento de `HOME_ADDRESS` al documentar un fallo de
  arranque, y aunque el fichero actual ya lleva un placeholder desde `d0eb3a4`, **el dato
  sigue siendo público en ese commit** (`git log -S`, la vista de commit, el blame, un
  clon completo). Quitarlo pide otra pasada de `git filter-repo` sobre `main` y un
  force-push que invalida todos los clones, así que lo decide y lo hace Mikel; una sesión
  no reescribe el historial. Ver el issue #196.
  *Corregir el fichero no borra el historial: lo primero se ve en el diff y lo segundo
  hay que ir a buscarlo, que es justo por lo que este apunte decía «limpio» durante
  cuatro meses.*
- **Commits**: no añadir línea `Co-Authored-By` — los commits van solo en nombre del
  usuario (ver "Convenciones").
- **`CLAUDE.md` se versiona** (desde julio de 2026). Las notas privadas van en ficheros
  ignorados aparte (`HOMEASSISTANT.md`, `PROJECT_STATE.md`) — no las metas aquí.

## Comandos

```bash
# Frontend
npm install               # una vez
npm run dev               # http://localhost:5173
npm test                  # vitest run (tests/frontend)
npm run lint              # eslint . — debe quedar a CERO errores y CERO warnings
npm run build             # build de producción (verifica que compila)
npm run preview           # sirve el build de producción

# Backend — tests (no necesitan servicios reales, todo va con mocks)
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt pytest
.venv/bin/python -m pytest tests/backend

# Backend — desarrollo local (necesita backend/.env con los secretos)
cd backend && uvicorn main:app --reload   # http://localhost:8000
# En Windows: python -m venv venv && venv\Scripts\activate && pip install -r requirements.txt
```

**El dev server tiene que arrancar en el puerto 5173.** El CORS del backend solo permite
los orígenes de `CORS_ORIGINS` (por defecto `localhost:5173` y el dominio de Vercel). Si
5173 está ocupado, Vite arranca en 5174 y el login falla con un error de CORS
("blocked by CORS policy"), **no** con un error de credenciales — despista mucho. La
solución es liberar el puerto (`netstat -ano | grep 5173` → `taskkill //F //PID <pid>`),
no añadir el puerto nuevo a `allow_origins`.

**Verificación obligatoria antes de cada commit**:

```bash
npm run lint && npm test && .venv/bin/python -m pytest tests/backend -q && npm run build
```

Además hay CI (`.github/workflows/ci.yml`): ejecuta esos cuatro pasos en cada push a
`main` y en cada PR, en **tres jobs paralelos** (frontend / backend / E2E). También se puede lanzar a
mano (`gh workflow run CI --ref main`), que es la salida cuando un run se queda
sin correr por algo ajeno al código: la concurrencia cancela el anterior si entran
dos pushes seguidos, y una caída de Actions deja los disparos en `startup_failure`
sin ejecutar un solo test. No
despliega nada — el deploy de Vercel sigue siendo el check aparte que ya había, y
el del backend sigue siendo manual (ver "Qué NO hacer").

Y hay un workflow nocturno (`revision-nocturna.yml`) que, si ese día entraron
commits en `main`, lanza una sesión de Claude Code que los revisa y abre un issue
con los hallazgos. Si lo abre, `revision-aviso.yml` se lo cuenta al backend y por la
mañana llega al móvil una notificación con dos botones: «Arreglarlo» —que lanza otra
sesión que lo arregla, abre PR y mergea si el CI pasa— y «No hacer nada». Todo en
`docs/REVISION_NOCTURNA.md`.

**Los workflows que corren solos avisan cuando se rompen** (`programado-roto.yml` →
`POST /programado/roto` → aviso al móvil). Hace falta porque el canal de averías solo
mira el CI: la copia de seguridad semanal de Supabase estuvo **meses fallando en cada
ejecución sin que nadie se enterara** (le faltaban los secrets), mientras
`docs/COPIA_SEGURIDAD.md` describía un respaldo que no existía. Ese aviso no lanza
ninguna sesión de arreglo, a diferencia de `ci-averiado.yml`: un cron roto casi siempre
es un secret, una cuota o una migración sin aplicar, y nada de eso lo puede tocar un
agente.

```bash
npm run test:e2e          # Playwright: navegador real contra el build + backend real
```

El E2E no entra en la verificación obligatoria de arriba porque tarda bastante más
(construye, levanta dos servidores y abre un navegador). En CI sí corre siempre.

## Arquitectura

```
Browser (React 19 + Vite 8, Vercel)
    │  JWT en localStorage("la_token") + fetch REST
    ▼
backend/main.py (FastAPI + Uvicorn, en `caja`, UN SOLO FICHERO ~23.500 líneas)
    ├── Microsoft Graph API ── calendario Outlook, buzón y tareas de To Do (tokens OAuth
    │                          persistidos en Supabase)
    ├── Google Maps Distance Matrix ── hora de salida con tráfico
    ├── Open-Meteo ── clima (gratis, sin API key)
    ├── Indexa Capital ── cartera de inversión (solo lectura, copia en memoria)
    ├── Moodle (Alud) ── entregas pendientes → calendario de clases y avisos
    ├── OpenAI ── Whisper (transcripción), GPT-6 Luna (extracción de ideas
    │              y cerebro de Jarvis, con herramientas sobre el resto de endpoints)
    ├── Supabase REST ── ideas, clothing, jobs, pc_agents, training_*, health_metrics,
    │                    oauth_tokens, login_attempts, app_logs, presence, brief_envios
    ├── caja (PC_DIR) ── pedidos al PC (WOL, relanzar el agente, suspender, apagar) que
    │                     `pc.sh` ejecuta en la LAN (paquete mágico o SSH); lo que hizo,
    │                     en GET /pc/estado
    └── Home Assistant ── el backend LE PREGUNTA en la LAN (con HA_URL/HA_TOKEN: estado de
                          la casa en vivo y órdenes directas por su API REST); HA sondea al
                          backend (la cola de órdenes de respaldo, eventos, los flags del PC
                          solo si no hay caja, el reloj de respaldo del resumen diario) y
                          EMPUJA la presencia y el catálogo de dispositivos

Apple Watch → Health Auto Export / iOS Shortcuts → POST /health/ingest[/simple]
agent/agent.py → agente Windows efímero + despachador (Playwright + pyautogui + Apollo)
```

Ficheros clave:

| Fichero | Qué es |
|---|---|
| `src/components/Dashboard.jsx` | TODA la UI (~9.700 líneas, un componente principal + subcomponentes en el mismo fichero) |
| `src/components/dev/` | La zona de desarrollo (`docs/ZONA_DEV.md`), una pestaña por fichero. **Excepción a la regla de "toda la UI en `Dashboard.jsx`"**: no es un widget, es otra aplicación dentro de la aplicación |
| `src/components/jarvis/JarvisHUD.jsx` | La vista de Jarvis a pantalla completa (el HUD: reactor, conversación y telemetría). **La otra excepción**, por lo mismo que la zona dev: se carga en diferido y no es un widget. No tiene estado propio de la conversación: usa el de la tarjeta de Jarvis. Ver «La vista a pantalla completa» en `docs/JARVIS.md` |
| `src/components/ventanas/` | Las ventanas que se abren encima del dashboard (ajustes, análisis de salud, evento, entrega, streaming). **Otra excepción**, y por peso, no por orden: no se ven al abrir, así que van en un trozo que se baja en reposo. El estado sigue en `Dashboard.jsx`. Ver «PWA y carga inicial» en `docs/FRONTEND.md` |
| `src/lib/perezoso.js` | `perezoso()` (el `lazy` de las ventanas, con precarga y reintento), `conReintento()` (un `import()` que se puede repetir) y `enReposo()` |
| `src/lib/api.js` | Cómo se habla con el backend (`API`, `authHeaders`, `jsonHeaders`, `apiFetch`). Único sitio que toca el esquema de autenticación del cliente |
| `src/lib/dev.js` | La lógica de la zona dev: estilos, lectura del estado del sistema y el resumen de una línea que enseña el panel ⚙ |
| `src/lib/helpers.js` | Helpers puros del frontend (fechas, `sleepHours`/`sleepBreakdown`/`sleepScore`, recovery). **La lógica pura nueva va aquí, no en Dashboard.jsx** |
| `src/components/jarvis/` (resto) | Lo que cuelga de la vista: `useCamara.js` y `Camara.jsx` (la cámara y su panel), `Manos.jsx` (MediaPipe, el holograma de las manos y los cursores), `MenuRadial.jsx` (el menú de proyectos que abre el puño), `Proyectos.jsx` y `useProyectos.js` (el panel del programador y sus datos). La lógica pura de los proyectos, en `src/lib/proyectos.js`. Ver «La cámara, las manos y los proyectos» en `docs/JARVIS.md` |
| `src/components/jarvis/Holograma.jsx` | La casa en holograma: la maqueta 3D por plantas (de Home Assistant) dentro de un panel de la vista; tocar una habitación enciende o apaga sus luces. Lógica pura en `src/lib/holograma.js`. Ver «La casa en holograma» en `docs/JARVIS.md` |
| `src/components/jarvis/Constelacion.jsx` | La constelación: el mapa de todo el stack por zonas (nube, IA, caja, jacobo, el Green, el PC, los aparatos) con quién llama a quién, y encima la salud en vivo del Prometheus de caja por `GET /jarvis/constelacion`. El inventario y la lógica pura, en `src/lib/constelacion.js` (al montar un servicio, se apunta ahí); el resumen de Prometheus, en `backend/constelacion.py`. Ver «La constelación» en `docs/JARVIS.md` |
| `src/lib/gestos.js` | Lógica pura de las manos: de los 21 puntos de MediaPipe a un cursor, el pellizco con histéresis, cuándo es clic, cuánto se puede mover un panel y con qué impulso se suelta, y cuándo una punta de dedo empuja hacia la pantalla para pulsar en el modo inmersivo |
| `src/lib/jarvisHud.js` | Lógica pura de la vista de Jarvis: el estado del reactor, el nombre del modelo, los protocolos usados y cómo se trocea una respuesta (párrafos, listas, negritas) sin meter HTML |
| `src/lib/hudPaneles.js` | Lógica pura de los paneles que Jarvis dibuja en su vista (`PanelesVivos.jsx`, `usePanelesVivos.js`): del punto al trazo, cómo se dice un valor y cuándo se reponen las recetas tras un despliegue. Ver «Los paneles que dibuja Jarvis» en `docs/JARVIS.md` |
| `src/lib/voz.js` | Lógica pura del modo llamada: dónde se corta una frase para el TTS y qué se le quita al texto antes de decirlo |
| `src/lib/vozEleven.js` | Cliente del WebSocket de ElevenLabs y su reproductor. Sin clave dentro: se autentica con el token de un solo uso de `/voz/token` |
| `src/lib/vozAzure.js` | El reproductor de las voces del backend (`/voz/decir`): desde el 2026-10-29 habla Fish Audio, la voz «Jarvis», con Azure Speech de reserva (ver `docs/JARVIS_VOZ.md`, «Fish Audio, de reserva»), en la llamada y en el 🔊 de las respuestas escritas. Si falla, devuelve lo que se quedó sin decir para que otra voz lo diga |
| `src/lib/vozScribe.js` | El micrófono de la llamada: Scribe v2 Realtime de ElevenLabs por WebSocket. Se abre al descolgar y no se cierra hasta colgar — cobra por minuto abierto |
| `src/lib/vozOido.js` | El micrófono de la llamada que se prueba primero: el Whisper de jacobo por el puente `/voz/oido`. Corta las frases él (`CortadorDeFrases`), porque el oído no tiene VAD propio. Si jacobo no está, la llamada cae a Scribe |
| `src/lib/vozMicro.js` | El respaldo de lo anterior: mide energía para saber si le has cortado, sin transcribir. Solo se usa cuando no hay Scribe |
| `src/lib/casa.js` | Lógica pura del widget «Casa»: qué manda un toque (lo contrario de lo que se ve, nunca toggle), qué enseña la ficha mientras la orden viaja, qué favoritos se pintan, si el estado es de HA en directo o del catálogo y cada cuánto se pregunta |
| `src/lib/lineaTiempo.js` | Lógica pura de la línea del día: normalizar cada fuente a tramos, resolver solapes, recortar lo que cruza la medianoche y pasar horas a porcentajes |
| `src/lib/ideas.js` | Lógica pura del widget de Ideas: búsqueda, etiquetas y agrupación de parecidas |
| `src/lib/lugares.js` | Lógica pura de los lugares en el dashboard (casa, gimnasio, uni): cómo se llama cada uno y qué widgets suben en el modo simple. Lo que hace Jarvis según dónde estés vive en el backend («Lugares» en `docs/JARVIS.md`) |
| `src/lib/agenda.js` | Lógica pura de «Lo siguiente»: el próximo compromiso (y lo que está en curso), la cuenta atrás, la fase de la hora de salida y la memoria del modo coche/andando |
| `src/lib/uni.js` | Lógica pura del widget «Uni»: el orden de las asignaturas (lo que vence antes arriba) y cómo se dice lo pendiente sin confundir «nada pendiente» con «Moodle no contestó» |
| `src/lib/widgetsPropios.js` | Lógica pura de los widgets que cada uno le pide a Jarvis: cómo entran en la configuración y cómo se encierra su código. Ver `docs/WIDGETS.md` |
| `src/lib/momento.js` | Lógica pura de la cabecera «¿qué me toca ahora?»: la frase, los chips y el título de la pestaña. Lo que está en curso y lo siguiente los toma de `agenda.js`, para no decir otra cosa que el widget |
| `backend/main.py` | Toda la API. Secciones marcadas con banners `# ── NOMBRE ──` |
| `evals/` | Los casos y el runner de las evals de Jarvis (no corren en CI: cuestan dinero), el examen nocturno de Jacobo y la fricción de cada noche (`friccion_noche.{py,sh}`: los tropiezos del uso real convertidos en casos candidatos, fuera del examen oficial) |
| `taller/` | **El taller de Qwen** (2026-12-02): un bucle en caja que tiene ocupado al Qwen de jacobo revisando commits, resumiendo documentos de OneDrive, escribiendo tests (rama local `taller/tests`, nunca push) y probando núcleos contra el examen. Cede el paso al chat de Jacobo y duerme con jacobo. Ver `taller/README.md` |
| `scripts/copia_supabase.py` | Vuelca y cifra las tablas que no se pueden regenerar. Lo lanza el workflow semanal |
| `scripts/verificar_backend.py` | Smoke test de un backend recién desplegado (arranque, CORS, login, auth de servicio) contra cualquier URL. Lo que no puede probar lo marca SALTADA, nunca OK |
| `addon/life-assistant/` | El backend empaquetado como add-on local de Home Assistant, de cuando corría en el Green (hasta el 2026-09-20). Allí sigue instalado, **parado y en `boot: manual`**, como camino de vuelta: arrancarlo es tener dos backends contra el mismo Supabase |
| `telefono/PARCHES.md` | **Antes de tocar o actualizar claude-phone.** Los doce parches que necesita el repositorio original para funcionar aquí (credenciales SIP, modelo retirado, puertos, idioma, detector de voz, dominio del saliente, colgar si no lo coges, colgar si nadie habla, errores en español, detector de voz con ruido, memoria entre llamadas, y el 12 —contestar no es coger: el buzón deja recado—, aplicado el 2026-09-27 y versionado en `telefono/parche-12.diff`), más el 13, que no toca su código sino su `docker-compose.yml`: drachtio espera a que la red de casa tenga IP, porque si arranca antes no oye las llamadas; el 14 (2026-10-06, `telefono/parche-14.diff`), que reintenta el registro de la extensión si el REGISTER se pierde al arrancar; y el 15 y el 16 (2026-10-13, `telefono/parche-15-16.diff`): Claude piensa mientras suena la frase de espera, y se le puede interrumpir hablando (barge-in); y el 17 (2026-10-15, `telefono/parche-17.diff`): el orden de los bytes del audio no se adivina, que en el coche se adivinaba mal y Jarvis no sabía cuándo hablabas; y el 18 (`telefono/parche-18.diff`): la llamada lee el briefing entero de un tirón, pidiéndolo a `/telefono/briefing`; y el 19 (`telefono/parche-19.diff`): un solo proceso de Claude por llamada y lo ya mirado (`/telefono/contexto`) al descolgar; y el 20 (`telefono/parche-20.diff`): lee también la semana, el correo y las tareas, y lo que Jarvis propone se confirma diciendo sí o no (lo decide la voice-app, no Claude); y el 21 (2026-10-23, `telefono/parche-21.diff`): el `claude-api-server` solo escucha en `127.0.0.1`, porque su `/ask` no pide credencial y lanza Claude Code sin permisos; y el 22 (2026-10-24, `telefono/parche-22.diff`, aplicado el 2026-10-24): la escucha pasiva del modo coche, callado hasta oír «Jarvis»; y el 24 (2026-10-25, `telefono/parche-24.diff`): el lector con mando —si cuelgas, «sigue leyendo» sigue por el mismo trozo, y cortándole entiende «siguiente», «anterior», «para» o «ve a la de economía»—; y el 25 (2026-10-27, `telefono/parche-25.diff`, aplicado): transcribe el oído de jacobo y OpenAI queda de reserva; y el 26 (2026-10-27, `telefono/parche-26.diff`, aplicado): se transcribe durante el silencio que cierra la frase, y una orden corta tiene texto ~0,1 s después de cerrarse en vez de ~1,2 s; y el 27 (2026-10-27, `telefono/parche-27.diff`, aplicado, el único que toca también el `claude-api-server`): Claude arranca al descolgar (`POST /precalentar`) y la primera pregunta baja de ~5,5 s a 2-3,6 s; y el 28 (2026-10-27, `telefono/parche-28.diff`, solo el `claude-api-server`): si la primera pregunta llega con el precalentado aún en marcha, se corta ese turno en vez de esperar a su «listo»; y el 29 (2026-10-29, `telefono/parche-29.diff`, aplicado): si ElevenLabs falla o se queda sin cuota, la frase la dice Azure en vez de colgar la llamada; y el 30 (2026-10-29, `telefono/parche-30.diff`, aplicado): la voz de jacobo (`telefono/voz/`), Piper en local; y el 31 (2026-10-29, `telefono/parche-31.diff`, aplicado): la «Jarvis» de Fish va delante y FreeSWITCH la reproduce según llega (`shout://`, ~0,7 s en vez de 5,7), con la británica de Azure, jacobo y ElevenLabs detrás; y el 32 (2026-10-31, `telefono/parche-32.diff`, aplicado el 2026-11-01): llamar a otras personas por la línea fija de O2 (`docs/LLAMADAS_TERCEROS.md`); y el 33 (2026-11-01), en el `docker-compose.yml` como el 13: drachtio y FreeSWITCH salen por la IP de la LAN, sin lo que el 32 ni se registra ni se oye; y el 36 (2026-11-05, `telefono/parche-36.diff`): los WhatsApp los lee la llamada (`📖 LEER: whatsapp`), no el Claude con shell; y el 37 (2026-11-05, `telefono/parche-37.diff`): internet lo busca un modelo sin shell y lo lee la llamada (`📖 LEER: internet`). Desde el 2026-11-08 **la foto entera de lo que corre está versionada en `telefono/claude-phone/`** (`BASE` + `cambios.diff` + `nuevos/` + el compose), con `exportar.sh`, `aplicar.sh` y `comprobar.sh`: un `claude-phone update` ya no se los lleva sin vuelta. Los `parche-NN.diff` cuentan el porqué; si discrepan, manda la foto |
| `telefono/huella-voz/` | El parche 23: que en el modo coche solo despierte a Jarvis la voz de Mikel. **El servicio de la huella corre en «jacobo» desde el 2026-10-28** (`servidor.py`, sherpa-onnx con la media del canal y una huella por sitio —coche, altavoz—, su `Dockerfile` y `compose.yml`; **se copia a mano**), sin huella grabada todavía. **El cliente de la voice-app (`huella-voz.js`) sigue sin enganchar.** También el banco de modelos (`banco.py`) y la prueba de punta a punta (`probar.py`). Ver «El parche 23» en `telefono/PARCHES.md` |
| `telefono/oido/` | El oído de «jacobo» (2026-10-27): Whisper local en la GPU (whisper.cpp, `small` para los parciales y `turbo` para el final) detrás de `servidor.py`, con llave. Transcribe un audio entero o en streaming por WebSocket, y avisa al oír «Jarvis». **Se copia a mano** a jacobo. La voice-app de caja lo usa desde el 2026-10-27 para las frases enteras, con OpenAI de reserva (parche 25), y desde el 2026-10-28 también la llamada del navegador, en streaming, por el puente `/voz/oido` del backend (`src/lib/vozOido.js`). Ver «El servicio del oído en jacobo» en `telefono/PARCHES.md` |
| `telefono/oido/corpus/` | La voz de Mikel para afinar el oído (2026-12-21): `recoger.sh` la lleva cada noche de caja a jacobo y `medir.py` dice cuánta hay y qué palabras falla. Ver «El oído con su voz» en `docs/LLAMADAS_PLUS.md` |
| `telefono/voz/` | La voz de «jacobo» (2026-10-29): Piper en la CPU detrás de `servidor.py`, con llave, varias voces en español a elegir (`VOZ_POR_DEFECTO`). **Se copia a mano** a jacobo, y su imagen se construye sin bajar nada allí (los paquetes van en `ruedas/`, bajados en caja), porque el enlace de jacobo se cae con tráfico sostenido. La voice-app la usa como reserva sin internet, detrás de Fish y Azure (parches 30 y 31). Ver «La voz en jacobo» en `telefono/PARCHES.md` |
| `telefono/musica/` | La música de la escucha pasiva (parche 50, 2026-11-18): un altavoz «Jarvis» de Spotify (Soloist; ver abajo) y `servidor.py` sirve lo que suena en MP3 por `127.0.0.1:8095`, que FreeSWITCH mezcla en la llamada mientras Jarvis duerme. Solo lee la música mientras alguien escucha, y así la canción se para al nombrarle. **Se copia a mano** a caja; la imagen se construye en jacobo. **Corriendo desde el 2026-11-18** con Soloist, el cliente oficial de Spotify, en vez del librespot del principio (librespot ya no recibe la clave de audio), que pide `SOLOIST_API_KEY` en `~/musica/soloist.env` de caja. Ver «El parche 50» en `telefono/PARCHES.md` |
| `telefono/vigilante-sip.sh` | Cada minuto en caja (crontab): si FreeSWITCH se queda sin su perfil SIP (el teléfono da 503 a todo), lo arranca, y si no, reinicia FreeSWITCH sin llamadas en curso; avisa al móvil. Ver «Avería del 2026-11-18» en `telefono/PARCHES.md` |
| `telefono/RUNBOOK.md` | Lo que Jarvis sabe y puede hacer cuando te llama por una avería: qué mirar, qué tocar con tu confirmación y qué no tocar nunca. **Se copia a mano** a `~/telefono-jarvis/CLAUDE.md` en `caja`, que es el directorio de trabajo del `claude-api-server` |
| `chat/` | El chat escrito de Jarvis pensado por Claude Code (Sonnet 5.6, tu suscripción) **sin terminal**: `jarvis_claude.py` lanza `claude -p` con solo el MCP de Jarvis (`/mcp/chat`). Corre en `caja` como servicio de usuario y **se copia a mano**. Se enciende con `JARVIS_MOTOR_CHAT=claude`; ver «El chat con Claude Code» en `docs/JARVIS.md` |
| `docker/moodle-mcp/` | El servidor [moodle-mcp](https://github.com/loyaniu/moodle-mcp) por HTTP y con llave, para Jarvis: `servidor.py` lo envuelve sin tocar el original. Corre en `caja` y **se copia a mano**, igual que n8n. Ver `docs/MOODLE.md` |
| `docker/n8n/` | n8n empaquetado: su `compose.yml` y sus variables. Corre en `caja` y **se copia a mano**, igual que el add-on. **Los flujos ya no están aquí**: viven en el repositorio HomeLab (`caja/n8n/flujos/`), que es la fuente de verdad de esa máquina |
| `agent/pc_mcp.py` | Las manos y los ojos de Jarvis en el PC: un servidor MCP en Windows (captura de pantalla, ventanas, abrir apps y webs, música, bloquear, hablar por los altavoces; teclado y ratón solo en nivel `total`). Por stdio para Claude Code del propio PC (instalado) y por HTTP con token para `caja` (preparado, sin abrir). `agent/instalar_pc_mcp.ps1`; ver «El MCP del PC» en `docs/AGENTE_PC.md` |
| `agent/escritorio.py` | El Jarvis de escritorio: un reactor en Windows, Ctrl + Alt para hablar. Oye con jacobo, piensa en `/jarvis/voz` y habla con `/voz/decir`; su lógica pura en `agent/escritorio_logica.py`. Ver `docs/ESCRITORIO.md` |
| `agent/manos.py`, `agent/lienzo.py` | Las manos finas (botones y campos por su nombre con UI Automation; nunca lo irreversible) y el lienzo del reactor (marcas, tarjetas y tutoriales encima de la pantalla). Lógica pura en `manos.py` y `agent/lienzo_logica.py`. Ver «Las manos y el lienzo» en `docs/ESCRITORIO.md` |
| `agent/pizarra.py`, `agent/diagrama.py` | Las pizarras: ventanas flotantes en las que Jarvis explica dibujando en el escritorio (`pc_diagrama`, `pc_traza`, `pc_tabla`, `pc_linea_tiempo`): un diagrama que se traza solo y se recorre, un código paso a paso, una comparativa y una línea de tiempo, que se arrastran, fijan, amplían y cierran. Lógica pura en `agent/pizarra_logica.py` y `agent/diagrama_logica.py`. Ver «Las pizarras» en `docs/ESCRITORIO.md` |
| `vida/` | El buscador de la vida, que corre en jacobo (SQLite con FTS5 detrás de `servidor.py`, con llave) y **se copia a mano**. Lo alimenta el backend. Ver `docs/VIDA.md` |
| `jacobo-noche/` | jacobo se apaga de madrugada (desde las 00:30) y el reloj de la placa lo enciende antes de que Mikel se levante: un temporizador de systemd en jacobo que pregunta a `POST /jacobo/noche` y hace `rtcwake` + `poweroff`. **Se instala a mano** en jacobo (`instalar.sh`, con sudo). Mientras duerme no avisan ni el vigilante, ni Grafana, ni Uptime Kuma. Ver su `README.md` |
| `agent/jarvis-estilo.md` | El *output style* «JARVIS» de Claude Code en el PC: el personaje de `docs/JARVIS_PERSONA.md` y su arsenal. Se copia a `~/.claude/output-styles/jarvis.md` |
| `agent/agent.py` | Agente PC. Solo funciona en Windows real (Edge, pyautogui, Claude Desktop). **Casi todo se prueba a mano**: en CI solo su lógica pura (`tests/backend/test_agente_pc.py`, que lo carga con `pyautogui` simulado) |
| `supabase/migrations/*.sql` | Esquema de BD. Se aplican a mano en Supabase, no hay tooling de migraciones. **Toda tabla nueva lleva `enable row level security` sin policies**: solo el backend entra, con la service key, que la salta por diseño. Sin RLS, la anon key (pública por diseño) da acceso al REST de Supabase desde internet |
| `tests/backend/conftest.py` | Entorno simulado completo del backend (léelo antes de escribir tests) |
| `tests/frontend/setup.js` | Stubs de `matchMedia` y `Notification` que jsdom no implementa |
| `tests/e2e/servidor_pruebas.py` | Backend REAL con los servicios externos simulados, para el E2E. Importa `main.py` tal cual y solo sustituye `main.http` |
| `HOMEASSISTANT.md` | **Ignorado por git.** Credenciales SSH, token de HA, IP local, estructura de ficheros de HA y workflow completo |
| `PROJECT_STATE.md` | **Ignorado por git.** Notas de estado personales |
| `docs/` | El resto de la guía, por áreas (ver "Dónde está el resto de la guía") |
| `docs/DESPLIEGUE.md` | Guía de despliegue del kit para terceros |
| `backend/.env.example` | Todas las variables del backend, documentadas una a una |
| `backend/check_config.py` | Comprueba que la configuración del backend está completa |
| `backend/dueno.py` | De quién es esta copia de Jarvis (`DUENO`, `_dn()`) y qué puede tocar de la casa (`casa_permitida()`). **Ningún texto lleva «Mikel» escrito**: lo exige un test. Ver `docs/CUENTAS.md` |
| `cuentas/` | Un Jarvis entero para otra persona: alta y comprobador de que nada se mezcla (`cuentas.py`), el asistente con botones (`panel.py`, `panel.html`), compose propio, reloj, su índice y su Claude. Ver `docs/CUENTAS.md` |
| `backend/enlace_pc.py`, `agent/enlace.py` | El PC de otra cuenta, que llama él a su backend en vez de al revés. El instalador, `backend/instalar_pc.ps1`. Ver «Su PC» en `docs/CUENTAS.md` |
| `cuentas/telefono.py`, `cuentas/compose.telefono.yaml` | El teléfono de otra cuenta: una centralita aparte que solo le descuelga a ella. Ver «Su teléfono» en `docs/CUENTAS.md` |
| `backend/boveda.py` | El diario de la bóveda de Obsidian **sin modelo**: lógica pura con una lista blanca de hechos (`HECHOS_PERMITIDOS`), escritura atómica y rutas que no salen de la bóveda. Escrito y **sin enganchar**: el diario que corre lo escribe Codex. Ver «El diario de la bóveda» en `docs/JARVIS.md` |
| `backend/anticipa.py` | La lógica pura de la anticipación: qué se apunta, qué es un patrón, la confianza y cuándo toca sugerir. Sin red ni reloj; el enganche está en `main.py`. Ver `docs/JARVIS_ANTICIPA.md` |
| `backend/alexa.py`, `alexa/` | El skill de Alexa: la lógica pura (la firma de Amazon, lo dicho y la respuesta) y el paquete que se pega en la consola. El enganche está en «JARVIS EN EL ECHO» de `main.py`. Ver `docs/ALEXA.md` |
| `backend/llamada.py` | La lógica pura de las mejoras de la llamada del 2026-12-21: el lote de encargos con un solo sí y el saludo que adivina a qué llama (candidatos, costumbres, cuándo callarse); y el atajo del parche 61, qué se puede contestar al acabar una herramienta sin otra vuelta del modelo. El enganche, en «LA LLAMADA, A MÁS» de `main.py`. Ver `docs/LLAMADAS_PLUS.md` |
| `backend/limpieza.py` | La lógica pura de la limpieza del disco de las pelis: qué se propone borrar, por qué y qué protege (a medias, favoritos, para ver). Sin red ni reloj; el enganche (`pelis_limpieza`, `pelis_limpiar`) está en `main.py`. Ver `docs/PELIS.md` |
| `backend/friccion.py` | La lógica pura de la fricción: los detectores de roces de un turno (repetirse, corregir, «no me has contestado», herramienta rota, lento, botón de más), el momento que se guarda y cómo un roce se convierte en caso de examen. El enganche está en `main.py` («FRICCIÓN») y la noche en `evals/friccion_noche.{py,sh}`. Ver «Fricción» en `docs/EVALS.md` |
| `backend/noche_claude.py` | La lógica pura del turno de Claude: lo que se le dice cada madrugada, cuándo una idea repite otra ya descartada, la criba y las frases del parte. Sin red ni reloj; el enganche está en «EL TURNO DE CLAUDE» de `main.py`. Ver `docs/TURNO_NOCHE.md` |
| `backend/premortem.py` | La lógica pura del pre-mortem del día: las reglas que cruzan calendario, trayectos, lluvia, sueño, baterías, WhatsApp y tareas, y la acción que propone cada riesgo. Sin red ni reloj; el enganche está en «PRE-MORTEM DEL DÍA» de `main.py`. Ver `docs/PREMORTEM.md` |
| `backend/medidor.py` | Las cuentas de rendimiento (cada ruta, cada llamada de salida, cada paso del tick) que enseña `GET /dev/rendimiento`. Sin red ni reloj, y sin URLs en las claves. Ver `docs/BACKEND_PATRONES.md` |
| `backend/parking.py` | La lógica pura del pronóstico del parking de Deusto: qué días son comparables, las plazas que quedarán a una hora, cuándo se llena y cómo se dice. Sin red ni reloj; el enganche está en «EL PARKING, ADIVINADO» de `main.py`. Ver «El parking de Deusto» en `docs/JARVIS.md` |
| `backend/farmacias.py` | La farmacia de guardia de la comarca, de la lista semanal de su periódico (`FARMACIAS_PORTADA`, `FARMACIAS_PUEBLOS`, que no van al repo): leerla con sus fechas, si la pregunta es de aquí y cómo se dice. Sin red ni reloj; el enganche, en `_farmacia_de_guardia` de `main.py`. Ver `docs/JARVIS.md` |
| `backend/ausencias.py` | «No voy a clase», «la piscina, en pausa» (`no_voy`): a qué no va y durante cuánto, la excepción («mañana sí»), y qué cosas del calendario de clases no son clases («Día no lectivo»). Sin red ni reloj; el enganche está en «NO VOY» de `main.py`. Ver «No voy» en `docs/JARVIS.md` |
| `backend/recordar.py` | La lógica pura de los recordatorios por sitio o por persona: a quién se refiere un nombre (dos «Erik» se preguntan), si un suceso encaja, una vez o cada vez, la caducidad y qué se dice. Sin red ni reloj; el enganche está en `main.py`. Ver «Recordatorios por sitio o por persona» en `docs/JARVIS.md` |
| `backend/casa_cuando.py` | «Cuando pase X en casa, haz Y» (`casa_cuando`): qué aparato es el que nombra, qué estado cuenta, la máquina de estados de cada orden, el vigía y el WebSocket a Home Assistant que lo despierta. El enganche está en «CUANDO PASE ALGO EN CASA» de `main.py`. Ver «Cuando pase algo en casa» en `docs/JARVIS.md` |
| `backend/ventas.py` | «Véndamelo»: de unas fotos por Telegram a un anuncio de segunda mano. La ficha, la única pregunta, los precios (los calcula el código, no el modelo), el anuncio sin lo que no consta, la tarea que casa y el empujón. Sin nada del backend dentro: lo que sale a la red se lo pasa «VÉNDAMELO» de `main.py`. Ver `docs/VENDER.md` |
| `backend/widgets.py` | Los widgets propios y los colores de cada dashboard: son datos de la cuenta, no código. Ver `docs/WIDGETS.md` |
| `backend/nucleo_seguridad.json` | **El núcleo de seguridad: solo lo cambia Mikel, a mano.** Qué puede sugerir Jarvis por un patrón, qué es irreversible y qué rutas y símbolos no puede tocar un parche suyo. Jarvis lo lee; ninguna herramienta lo escribe |
| `espejo/` | El espejo de parches (`docs/JARVIS_PARCHES_ESPEJO.md`): `espejo.py` (la puerta, el informe y el rastro), `espejo.sh` y `comparar.py` (las pruebas en una copia sin red, EN `caja`) y `canario.sh` (encender un parche un día y apagarlo solo si falla) |

## Dónde está el resto de la guía

La guía se partió en piezas para que una sesión no cargue 2.300 líneas cuando va a
tocar una sola área. **Lo que hay aquí aplica siempre**: seguridad del repo, comandos,
arquitectura, invariantes del backend, despliegue y convenciones. Lo demás:

| Fichero | Cuándo leerlo |
|---|---|
| `docs/BACKEND_PATRONES.md` | **Antes de tocar `backend/main.py`.** El núcleo: cliente HTTP saliente, ideas, zonas horarias, tokens de Graph, cola de jobs, ingesta de salud, flags del PC, presencia, clima, consultas en paralelo y registro persistente |
| `docs/CUENTAS.md` | **Antes de dar de alta a otra persona, o de añadir una puerta a Home Assistant.** Una copia de Jarvis por persona, qué separa a cada una, qué se puede compartir, el alta paso a paso y lo que aún no se replica |
| `docs/ALARMAS.md` | Las alarmas de respaldo: si no confirmas que estás despierto, la casa te despierta. La máquina de estados, por qué el reloj es propio y por qué el ritual vive en Home Assistant |
| `docs/REFLEJOS.md` | Los reflejos que se aprenden de las llamadas (el repaso los encuentra, él los aprueba en el móvil, la llamada los cumple sin Claude) y «le nota el día»: su voz frente a la suya más el cuerpo de la mañana, y qué cambia en el teléfono |
| `docs/BRIEF.md` | El resumen diario por correo y el informe semanal: qué va dentro, cuándo sale, la idempotencia y el interruptor |
| `docs/JACOBO.md` | Jacobo, el Qwen de la P100 de casa: su chat (el mismo bucle de Jarvis con `motor: jacobo`), el núcleo de herramientas con buscar/usar para llegar a todas, las ranuras de caché y las tareas de fondo que prueban jacobo antes que OpenAI |
| `docs/ROUTER.md` | La sección Router: Haiku decide si una petición la contesta el Qwen de jacobo o la hace Opus pensando de jefe con la cuadrilla. El servicio `router/` de caja (trabajos que sobreviven a la pestaña), lo que el jefe puede y no puede tocar, y cómo se instala |
| `docs/JARVIS.md` | Jarvis (herramientas, confirmación, memoria, MCP, web, la casa) y todo lo proactivo: recordatorios, avisos al móvil, reglas, vigilancias, correo entrante y los vigilantes |
| `docs/ARREGLAR_ISSUES.md` | Cada issue que abre Mikel o uno de sus agentes lanza una sesión Opus que lo arregla y deja un PR sin mergear: la routine con su disparo de GitHub y por qué no mergea ni abre issues |
| `docs/TURNO_NOCHE.md` | **Antes de tocar el turno de noche.** Lo que se resuelve mientras duermes: el buzón clasificado y las respuestas ya redactadas en Borradores, el atajo que arregla el código sin esperar a preguntarte, el turno de Claude (una sesión larga que decide sola qué dejarte hecho, y tus encargos «para esta noche») y el parte de la mañana. Sus dos reglas —todo queda en borrador, y nace apagado— son lo que permite dejarlo corriendo sin nadie mirando |
| `docs/JARVIS_VOZ.md` | **Léelo entero antes de tocar la voz.** El plan está hecho: habla Azure, escucha Scribe v2 de ElevenLabs con el micro abierto toda la llamada, avisa antes de usar cada herramienta, empieza a hablar mientras escribe y se le puede cortar a media frase. Lo que falta no es código: probar el corte por altavoz en el iPhone. Empieza por su sección «Dónde retomar». Decisiones, qué se toca, fases, coste y qué queda por resolver |
| `docs/JARVIS_real_time_voice_stack.md` | El diseño conceptual de la voz en tiempo real, sin atarlo a este repositorio. Lo aterrizado está en `docs/JARVIS_VOZ.md` |
| `docs/BACKEND_REFERENCIA.md` | Referencia de endpoints (ruta → auth → qué hace) y catálogo de variables de entorno |
| `docs/ZONA_DEV.md` | La zona de desarrollo: la vista aparte (botón 🛠) donde se mira si algo está roto y se apunta lo que hay que hacer. Sus pestañas por fases, la regla de que nada que cueste dinero se refresca solo, y por qué su código vive en ficheros propios |
| `docs/FRONTEND.md` | Antes de tocar `src/components/Dashboard.jsx` o `src/lib/helpers.js`: organización, auth en el cliente, PWA, widgets, layout, panel ⚙, modo simple, motor de conclusiones de salud y reglas de React/ESLint |
| `docs/SALUD.md` | Módulo del Apple Watch: flujo de ingesta, Health Auto Export, el Atajo de iOS, tabla `health_metrics` y las puntuaciones de bienestar y sueño |
| `docs/SALUD_FAMILIA.md` | **Antes de tocar nada de la salud de otras personas** (los padres): su Health Auto Export a `/familia/salud/ingest`, su tabla aparte (`salud_familia`, nunca `health_metrics`), su rutina de Claude y su correo. Las tres reglas que impiden mezclar sus datos con los de Mikel |
| `docs/ENTRENAMIENTO.md` | Módulo de entrenamiento personal (sesiones, cobros y sus trampas de query) |
| `docs/MOODLE.md` | Las entregas de la uni desde Moodle (Alud): la sincronización con el calendario de clases (crear, adoptar, mover, quitar al entregar), sus dos avisos y el servidor moodle-mcp de `docker/moodle-mcp/` para que Jarvis consulte notas y materiales |
| `docs/WIDGETS.md` | Antes de tocar los widgets propios, su iframe o la CSP de `index.html` |
| `docs/FINANZAS.md` | Módulo de finanzas, un widget con tres fuentes: la cartera de Indexa Capital (API, caché, qué se tolera caído y por qué no tiene tabla), el saldo de Revolut por Enable Banking y la cartera manual de ETFs (Yahoo Finance, con sus dos tablas) |
| `docs/HOME_ASSISTANT_FLUJOS.md` | Los flujos entre HA y el backend (WOL, presencia, avisos al móvil, la casa, el tick del resumen) |
| `docs/N8N.md` | n8n, la automatización visual que corre en `caja`: la frontera con el backend (observa y avisa, no decide), los flujos que hay y sus trampas |
| `docs/AGENTE_PC.md` | `agent/agent.py`: ciclo de vida, por qué no hay PowerShell en el camino crítico, streaming y Alud. Y el MCP del PC (`agent/pc_mcp.py`): qué ve y qué toca Jarvis en Windows, por niveles |
| `docs/PROGRAMADOR.md` | El programador: Jarvis le encarga a Claude Code un proyecto entero y lo sigue. Las tres herramientas, la firma del encargo, la lista blanca de dueños, por qué el git que empuja vive fuera del contenedor y por qué nada de lo que llega a un repositorio dice qué herramienta lo hizo. El servicio de `caja` está en HomeLab |
| `docs/JELLYFIN.md` | Jellyfin en Jarvis: las cuatro herramientas (seguir, novedades, buscar y reproducir con botón), por qué la clave va en cabecera, por qué `localhost` no es `caja` desde el contenedor y por qué las de leer entran en el teléfono. Y la noche de cine: proponer tres sin ver y el modo cine (tele, luces y play) |
| `docs/VIDA.md` | El buscador de la vida: el índice de WhatsApp, correo, citas pasadas e ideas en jacobo (`vida/`), cómo lo alimenta el backend y por qué el texto vive en casa y lo encontrado cuenta como ajeno |
| `docs/MISIONES.md` | Las misiones: un objetivo abierto («encárgate de…») que Jarvis persigue solo, a pasos durante horas o días, pensando con el Qwen de jacobo. Las fronteras que lo dejan trabajar sin nadie delante: lista cerrada de herramientas, lo que se confirma va al móvil con botón, lo ajeno contamina la misión entera y no se molesta de noche |
| `docs/INVESTIGAR.md` | La investigación de noche: Jarvis encarga un tema, Claude Code en caja lo investiga de madrugada con solo búsqueda y lectura web, y el informe llega por Telegram por la mañana |
| `docs/ESCRITORIO.md` | El Jarvis de escritorio (`agent/escritorio.py`): el reactor junto a la barra de tareas y Ctrl + Alt para hablar, sobre el oído, el turno y la voz de siempre. Por qué AltGr no cuenta y dónde vive la sesión |
| `docs/PELIS.md` | Radarr, Sonarr y Prowlarr en Jarvis: pedir películas y series (por temporadas) y borrarlas (con botón), cómo van las descargas, y mirar, probar y arreglar los indexadores. Por qué borrar no quita la película de Radarr y por qué el 400 de las pruebas no es un error |
| `docs/TELEGRAM.md` | Jarvis por Telegram: el webhook y sus tres llaves, la ventana corta de conversación en memoria (y por qué no es una tabla), las notas de voz con Fish delante, los botones Sí/No y el formato. **Empieza con el parte de la noche del 2026-10-24** |
| `docs/ALEXA.md` | Jarvis en un Echo (`POST /alexa`, «Alexa, abre Jarvis»): el skill sin publicar, la firma de Amazon y la lista de Echo admitidos que cierran la puerta, los ocho segundos por turno y cómo se da de alta. **Escrito, sin encender** |
| `docs/VENDER.md` | «Véndeme esto»: fotos por Telegram y vuelve el anuncio hecho, con tres precios y sus referencias. La única pregunta, por qué las cifras no las pone el modelo, qué se quita de un anuncio, la lista de ventas y su único empujón de precio. Ni publica ni habla con compradores. **Nace apagado** (`VENTAS`) |
| `docs/WHATSAPP.md` | WhatsApp en Jarvis: leer tus chats y enviar (con botón o con el sí hablado) por el puente de `caja`. Por qué el texto no sale de `caja`, por qué solo se envía a quien ya tienes y por qué por teléfono los mensajes los lee la llamada y no Claude, que tiene shell |
| `docs/JARVIS_PERSONA.md` | **Antes de tocar cómo habla Jarvis.** El personaje (J.A.R.V.I.S. de Iron Man: «señor», de usted, autónomo, anticipa) y sus tres copias —backend, teléfono y Claude Code en el PC—, que se cambian juntas |
| `docs/TESTS.md` | Antes de escribir tests: cómo está montado cada suite y sus trampas conocidas |
| `docs/EVALS.md` | Las evals de Jarvis: cuánto acierta eligiendo herramienta, contra la API real. Qué mide, cómo se corre, qué cuesta y por qué NO vive en `tests/backend` |
| `docs/SIMULADOR.md` | El simulador de llamadas (`telefono/simulador/`): el cerebro real del teléfono contra un backend de mentira, para probar un cambio del RUNBOOK o del modelo sin abrir puertas ni mandar mensajes. Y el repaso nocturno, que lee las llamadas del día en `caja`, marca dónde rozó y las deja como casos. **Nada de eso sale de `caja`**: el repositorio es público |
| `docs/GEMELO.md` | El gemelo de la casa (`gemelo/`): un archivo propio del histórico de Home Assistant en `caja`, un reproductor que dice cuántas veces habría saltado una regla (y cuántas en falso) y un buscador de rutinas. **Solo lee, deja fuera a la familia y no sale de `caja`** |
| `docs/COPIA_SEGURIDAD.md` | La copia de seguridad de Supabase: qué tablas se copian y cuáles no, por qué el volcado nace cifrado (el repositorio es público), los secrets del workflow y **cómo se restaura** |
| `docs/BUGS_HISTORICOS.md` | **Antes de dar por nuevo un fallo raro.** Cada bug con su moraleja; no los reintroduzcas |
| `docs/HOME_ASSISTANT_JARVIS.md` | El YAML que va instalado en Home Assistant |
| `docs/DESPLIEGUE.md` | Guía de despliegue del kit para terceros |
| `docs/MIGRACION_BACKEND.md` | **Mudanza del backend de Fly al propio Home Assistant Green**, que ya es historia: desde el 2026-09-20 el backend vive en `caja`, y el aviso del principio del fichero dice qué sigue valiendo. Por qué se dejó Fly (el backend nunca escaló a cero), por qué al Green y no a Koyeb/Render/Oracle/Cloud Run, y dónde estaban los 54 secretos que Fly no deja leer |
| `docs/REVISION_NOCTURNA.md` | La revisión nocturna del código: la routine de Claude Code, la skill con el checklist y el workflow que la dispara |
| `docs/AVERIAS.md` | El camino inverso a la revisión nocturna: el CI se rompe, se arregla solo sin preguntar, y la pregunta («¿lo despliego?») llega al móvil y **por teléfono** cuando el PR ya está en verde. El canal de la llamada, aparte, en `docs/LLAMADAS.md` |
| `docs/AVISAME.md` | Que una sesión de Claude Code te avise al móvil al terminar (o al quedarse bloqueada) y puedas contestarle hablando, por el mismo canal que el permiso de despliegue. **Montado y a medias de probar**: la migración está aplicada, las variables puestas y la rutina que retoma el trabajo creada; el aviso llega al móvil, pero contestarle hablando no se ha hecho nunca de punta a punta |
| `docs/LLAMADAS.md` | El teléfono: que Jarvis te llame y puedas contestarle hablando. **Vivo desde el 2026-09-20** por una centralita 3CX y claude-phone, con Claude Code al otro lado: quién decide que suene, las tres reglas que lo mantienen creíble, por qué Twilio sigue escrito y apagado, y de qué NO puede avisarte (de que `caja` se apague, porque el teléfono vive dentro) |
| `docs/LLAMADAS_PLUS.md` | Las seis mejoras de la llamada del 2026-12-21 (parche 59): «tome nota» con un solo sí, audios de WhatsApp con su voz, el saludo que adivina, trabajar mientras hablan, los tonos de la voz y el corpus del oído. Qué sostiene cada una y cómo se apaga |
| `docs/LLAMADAS_TERCEROS.md` | Que Jarvis llame a **otras personas** por la línea fija de O2 («llama a Erik y pregúntale si come»), hable con ellas con un modelo sin herramientas y te cuente lo que dijeron. Solo a contactos apuntados con botón. **Escrito, sin encender**: la lista de lo que falta está al principio |
| `docs/RECADOS.md` | Los recados: un asunto con otra persona («consígueme cita en el dentista») que Jarvis lleva hasta cerrarlo, llamando varias veces y varios días. Cada intento es una llamada a terceros de las de siempre; lo nuevo es la memoria (`jarvis_recados`), el reloj y sus frenos: insistir se pregunta, un «no» lo cierra y hay topes de llamadas, plazo y horario. **Nace apagado** |
| `docs/REVISION_2026_08.md` | Revisión general de agosto de 2026: hallazgos de corrección, seguridad y deuda con su sitio exacto, más una tanda de ideas nuevas |
| `docs/REVISION_BACKEND.md` | Revisión antigua de `backend/main.py` fichero a fichero. Histórico: mira antes si el hallazgo sigue vivo |
| `docs/REVISION_PROYECTO.md` | Lo mismo para el resto del repositorio (agente, tests, config). Histórico, igual que el anterior |
| `docs/PLAN_2026_10.md` | **El plan de trabajo de octubre de 2026**: bloques por semana, uno por sesión, que se marcan al terminar. Si vienes a «seguir con el plan», empieza aquí: coge el primero sin marcar y sigue sus reglas |
| `docs/IDEAS.md` | Ideas propuestas y sin hacer |
| `docs/JARVIS_PROACTIVO.md` | Ideas para que Jarvis actúe sin que se lo pidan, más allá de lo ya implementado en `docs/JARVIS.md` |
| `docs/EL_PROYECTO_EXPLICADO.md` | Explicación del proyecto entero para alguien de fuera: qué es, qué hace y por qué está construido así. No es guía de trabajo |
| `docs/JARVIS_ANTICIPA.md` | **Antes de tocar la anticipación o `backend/nucleo_seguridad.json`.** Jarvis propone lo que sueles pedir, con Sí y No: qué se apunta (una lista cerrada, nunca tras leer texto ajeno), cómo sale un patrón y su confianza, cuándo calla, y por qué nada se ejecuta solo. Nace apagado |
| `docs/PREMORTEM.md` | El pre-mortem del día («¿qué puede salir mal hoy?»): qué fuentes cruza, cada regla con su probabilidad e impacto, la acción que propone y por qué nada se hace solo. La sección del correo nace apagada (`BRIEF_PREMORTEM`) |
| `docs/JARVIS_PARCHES_ESPEJO.md` | **Antes de tocar `espejo/` o de dejar que una sesión cambie el backend sola.** El espejo de parches: la puerta que rechaza lo que toca el núcleo o amplía permisos, las pruebas en una copia sin red en `caja`, el informe de tres líneas, el rastro y el canario que se apaga solo |

**Al añadir documentación, va al fichero de su área, no aquí.** Este solo crece si lo
nuevo aplica a todo el repositorio. Si creas un fichero nuevo en `docs/`, añádelo a
esta tabla — un fichero que no está en el índice no lo lee nadie.

## Backend: modelo de seguridad (invariantes — no las relajes nunca)

1. **Sin secretos por defecto.** `main.py` lanza `RuntimeError` al arrancar si faltan
   `SECRET_KEY` o `DASHBOARD_PASSWORD`. Nunca añadas un fallback tipo `"dev-secret"`:
   el repo es público y permitiría forjar JWTs.
2. **Dos niveles de auth:**
   - *Usuario*: `POST /auth/password` (contraseña → JWT HS256, 30 días,
     `TOKEN_EXPIRE_DAYS`). Los endpoints de usuario llevan `Depends(verify_token)`.
   - *Servicio* (máquinas: HA, Health Auto Export, iOS Shortcuts, el disparador del
     resumen diario, el agente PC): tokens dedicados `HA_POLL_TOKEN` /
     `HEALTH_INGEST_TOKEN` / `BRIEF_TOKEN` / `AGENT_TOKEN` comparados con `_token_ok()`
     (tiempo constante, y **falso si el token esperado no está configurado**).
     **Nada que arranque solo puede autenticarse con un JWT de usuario**: caduca a los
     30 días y el cliente se queda mudo sin avisar a nadie. Ya pasó dos veces — se
     previó para `BRIEF_TOKEN` y se pasó por alto en el agente PC, que llevaba el JWT
     del dashboard copiado a mano en su `.env`: cuando expiró, `/jobs/pending` empezó a
     responder 401 y el agente se cerraba en cada arranque diciendo que no había jobs.
     Orden de extracción (`_extract_service_token`): header `X-Auth-Token` →
     `Authorization: Bearer` → query string. **Home Assistant ya no usa la query**
     (migrado el 2026-09-10, al rotar `HA_POLL_TOKEN`): sus sensores REST y sus
     `rest_command` mandan el token en cabecera. Queda **solo el Shortcut de iOS**, y
     hasta que se migre no se puede quitar ese camino. Se migró porque por la query el
     token acaba escrito en los logs de URLs del backend — que es de donde salió la
     rotación: bastó leer el log del add-on para verlo en claro.
   - *OAuth de Microsoft* (`/auth/login` → `/auth/callback`): `/auth/login` exige
     `Depends(verify_token)` y genera un `state` firmado con `SECRET_KEY`
     (`_create_oauth_state()`, 10 min de vida). `/auth/callback` no puede exigir JWT —
     lo llama Microsoft por redirect, sin cabeceras propias — así que en su lugar
     verifica ese `state` (`_verify_oauth_state()`) antes de canjear el código. Sin
     esto, cualquiera que supiera la URL del backend (no es secreta: está en este
     mismo fichero) podía completar SU PROPIO login de Microsoft y sus tokens pisaban
     los del usuario en `oauth_tokens` (una sola fila, clave `provider`). El frontend
     pide la `auth_url` con fetch autenticado (`conectarOutlook()` en Dashboard.jsx) y
     navega a lo que devuelve — no uses un `<a href>` directo al backend, no manda el
     JWT.
   - **La firma no basta para distinguir un token de otro.** Todos se firman con la
     misma `SECRET_KEY`, así que validar solo la firma hacía que el `state` de OAuth
     valiera como sesión completa del dashboard durante sus 10 minutos — y ese state
     viaja como query param en el redirect de vuelta de Microsoft, o sea que queda en
     la barra de direcciones, en el historial y en los logs de Microsoft. Los JWT de
     usuario se validan con `_jwt_de_usuario()`, que **rechaza todo token con claim
     `purpose`**. Si añades un JWT firmado para cualquier otra cosa, dale su `purpose`:
     es lo que impide que sirva como credencial de usuario.
3. **Rate limiting**: dos contadores distintos y no intercambiables.
   - **Login** (`_check_login_rate`, `_register_login_failure`, `_reset_login_attempts`):
     cuenta solo los intentos **fallidos**, porque protege una credencial. Es
     **global, no por IP** — esto es una app de un solo usuario, así que limitar por
     IP solo daba una vía de escape gratis (rotarla, trivial en IPv6) sin proteger
     nada a cambio. Vive en Supabase (tabla `login_attempts`), no en memoria: un
     contador en memoria se borraba en cada cold start de Fly, y bastaba esperar a
     que la máquina se durmiera entre tandas para resetear el límite. Si Supabase no
     responde, se deja pasar (fail-open): es el único endpoint que hoy no depende de
     Supabase para nada más, y esa propiedad vale más que blindar una ventana de
     fallo de infraestructura poco probable. 5 intentos / 5 min por defecto
     (`LOGIN_MAX_ATTEMPTS` / `LOGIN_WINDOW_SECONDS`), con bloqueo progresivo: cada
     tanda completa de fallos dobla la espera (300s, 600s, 1.200s…) hasta
     `LOGIN_BLOQUEO_MAX_SECONDS`, contada **desde el último fallo**, no desde el
     primero. Devuelve `429` con `Retry-After`. El doblado estuvo documentado aquí
     sin existir en el código hasta agosto de 2026: la ventana era plana, así que
     esperar cinco minutos devolvía otros cinco intentos indefinidamente. Un login
     correcto borra la tabla, de modo que el castigo acumulado no sobrevive a acertar.
   - **Genérico** (`_rate_buckets`, `_check_rate`, en memoria): cuenta **todas** las
     peticiones, porque protege un recurso caro — hoy `/ideas/audio`, que es una
     llamada de pago a Whisper por petición. Este SÍ es por IP (`_client_ip()`, ver
     abajo) porque no hay una credencial de por medio que proteger de fuerza bruta,
     solo gasto por IP abusiva. Al añadir un endpoint costoso, usa este.
   - `_client_ip()` (compartida por los dos) **solo usa fuentes que el cliente no
     controla**: `Fly-Client-IP` (y solo si `FLY_APP_NAME` confirma que estamos en
     Fly), `CF-Connecting-IP` (y solo con `TRUST_CLOUDFLARE=1`) o el socket. Nunca
     fiarse de `X-Forwarded-For` por defecto: coger su primera entrada dejaba el
     límite a merced de quien rotara la cabecera. `TRUST_FORWARDED_FOR=1` es el opt-in
     para proxies propios. **`TRUST_CLOUDFLARE=1` hace falta desde la mudanza al
     Green**: todo lo que entra por el Cloudflare Tunnel llega con la IP del túnel, así
     que sin él el límite por IP de `/ideas/audio` es un cubo único para todo internet.
     Va tras un interruptor y no encendido por defecto porque esa cabecera solo es de
     fiar si nadie puede alcanzar el puerto local sin pasar por el túnel.
4. **Comparaciones de credenciales siempre con `hmac.compare_digest`**, nunca `==`.
5. **Errores de Supabase**: usa `_supabase_error(r)` — loguea el detalle real en el
   servidor y devuelve un 502 genérico. Nunca reenvíes `r.text` de Supabase al cliente.
   Mismo criterio con Graph: los errores de crear/editar evento se loguean sin
   devolver `r.json()`.
6. **Validación de parámetros**: los path params de recursos usan patrones regex
   (UUID para jobs/ideas/sesiones, `[a-zA-Z0-9_-]{1,64}` para worker/agent ids,
   `\d{4}-\d{2}-\d{2}` para fechas). Mantén esto en endpoints nuevos: los valores
   se interpolan en URLs de Supabase. Los ids de Graph (`event_id`, `calendar_id`)
   no tienen forma fija que se pueda validar con un patrón sin rechazar ids reales:
   ahí la regla es `quote(..., safe='')` al construir la URL, más un `max_length`.
7. **`alud_url` solo puede apuntar a `ALUD_ALLOWED_HOSTS`, y siempre por https.**
   Esa URL sale del cuerpo HTML de un evento de Outlook (dato que escribe quien crea
   el evento, no necesariamente el usuario) y acaba en `page.goto()` del agente, en un
   Edge con la sesión de Alud/Okta ya iniciada, cuyo texto se le pasa después a Cowork
   como instrucción. Se valida con `alud_url_permitida()` en **tres** sitios a
   propósito: al extraerla en `/calendar/events`, al dar de alta el job en `POST /jobs`
   y en el propio `agent.py` — la tabla `jobs` es escribible con la service key, así
   que un payload puede llegar sin haber pasado por el backend. No quites ninguna de
   las tres. El enunciado extraído va delimitado como DATO en la instrucción de Cowork
   (`build_cowork_instruction`), no mezclado con las órdenes.
   **Las tres barreras son la misma función y se saltaron las tres a la vez** hasta
   septiembre de 2026: con una barra invertida, `urlsplit` y Edge leían hosts distintos
   (ver `docs/BUGS_HISTORICOS.md`). Por eso rechaza todo lo que dos parsers pueden leer
   distinto, y por eso las copias del backend y del agente tienen que ser idénticas: lo
   exige `tests/backend/test_agente_pc.py`.
8. **Cuerpos acotados**: nada de `await request.body()` ni `UploadFile.read()` sin
   tope — cargan en memoria lo que mande el cliente y la VM de Fly tiene 1 GB. Usa
   `_leer_cuerpo_limitado(request, limite)` (mira `Content-Length` y además cuenta el
   stream, porque con `Transfer-Encoding: chunked` no hay cabecera que mirar).
   Límites: `MAX_AUDIO_BYTES`, `MAX_INGEST_BYTES` (sin tope por defecto: la ingesta de salud
   mira su token antes de leer). **Y un `body: <Modelo>` tampoco está
   acotado por sí solo**: FastAPI lee y parsea ese cuerpo antes de resolver las
   dependencias, o sea antes de mirar el token. Lo acota para todas las rutas el
   middleware `_TopeDeCuerpo` (`MAX_BODY_BYTES`, 256 KB); una ruta que necesite más va
   con su excepción en `_tope_de_cuerpo()`.
9. **Lo que el agente ejecuta y no se puede validar contra una lista blanca va
   FIRMADO.** El encargo en lenguaje natural (`accion: "encargo"`) rompe la premisa del
   punto 7 —hasta él, todo lo que el PC ejecutaba venía de una URL de
   `ALUD_ALLOWED_HOSTS`—, porque no hay forma de comprobar QUÉ dice un texto libre. Lo
   que se comprueba es QUIÉN lo escribió: `POST /jobs` firma la instrucción con
   `AGENT_TOKEN` (`firma_encargo()`) y el agente la verifica antes de tocar nada
   (`encargo_firmado()`). La firma se calcula **siempre de cero en el backend** y nunca
   se acepta la que traiga el cliente, aunque venga bien: ese endpoint es el único sitio
   donde consta que detrás había un JWT de usuario, y eso es justo lo que la firma
   transporta. Sin `AGENT_TOKEN` no hay firma posible y el encargo se rechaza con un 503
   que dice qué falta — nunca "va sin firmar". Y la herramienta de Jarvis va
   `confirmar: True`: la propone el modelo, la aprueba una persona.
   **El enunciado de una entrega va firmado igual** (`firma_entrega()` /
   `entrega_firmada()`, desde octubre de 2026): lo trae el backend de Moodle al encolar,
   y la firma cubre también las URLs de los adjuntos, que es lo que impide que
   `GET /jobs/{id}/adjunto/{n}` le pida a Moodle, con su token, algo que no apuntó él.
10. **Sin inyección en el agente**: el enunciado extraído de Alud **nunca** se interpola
   en un comando de PowerShell. Se escribe a un fichero temporal UTF-8 (ruta generada
   por el SO) y `Set-Clipboard -Value (Get-Content -Raw -Encoding UTF8 -LiteralPath ...)`
   lo lee de ahí. Antes se usaba un here-string `@'...'@`, vulnerable si el texto
   contenía `'@`.

## Despliegue

**Frontend**: push a `main` → Vercel despliega automáticamente.

**Backend** — nunca en automático, pero ya no hace falta que lo pulse una persona.
Vive en `caja` desde el 2026-09-20, y desplegar es `desplegar.sh` (en el repositorio
HomeLab): `git pull --ff-only`, escribe el SHA en `VERSION`, reconstruye y espera al
healthcheck antes de decir nada. Dos formas, equivalentes:

- **`POST /dev/reconstruir`** (JWT de usuario), que es lo que hay detrás del botón
  *Desplegar* de la pestaña Despliegue de la zona dev. Deja un pedido en
  `DESPLIEGUE_DIR` que `desplegar.path` (systemd, en HomeLab) convierte en
  `desplegar.sh`. Ver `docs/ZONA_DEV.md`.
- **Por SSH a `caja`** (acceso en las notas privadas): `cd ~/stack && ./desplegar.sh`.

**Lo que ya NO despliega, y hace daño**: `ha addons rebuild local_life-assistant` y
reconstruir el add-on desde la interfaz de Home Assistant. Eran las formas buenas
cuando el backend vivía en el Green; hoy arrancan el add-on parado de allí, o sea **un
segundo backend contra el mismo Supabase** (ver «Gemelos» en `backend/main.py`). Lo que
sigue de esta sección sobre el `Dockerfile` del add-on es historia del Green, y se
conserva por las lecciones.

**Comprueba siempre que el despliegue ha entrado: `GET /` devuelve `version`, el SHA
del commit clonado al construir la imagen.** Si no coincide con el `main` de GitHub, la
reconstrucción no ha traído el código. Hizo falta porque durante un tiempo *no lo
traía*: el `RUN git clone` del `Dockerfile` es una instrucción invariable y Docker
reutilizaba su capa cacheada, así que el add-on servía el código del día en que se
construyó la imagen por primera vez. Reconstruir terminaba bien, sin un solo aviso, y
producción seguía igual. Ahora un `ADD` del feed de commits de GitHub —cuyo contenido
cambia con cada commit— invalida esa capa antes del clone. *Un despliegue que no puede
comprobarse no es un despliegue, es una esperanza.*

**Ese `ADD` va al feed de `github.com`, NO a `api.github.com`, y no da igual.** La API sin
credencial da **60 peticiones por hora y por IP**, compartidas con todo lo que salga de
casa — incluidas las pestañas Despliegue, Crons y Base de datos de la zona dev, que
preguntan por `main`. El 2026-09-12 la cuota se agotó, el `ADD` devolvió 403 y la
construcción murió ahí; el Supervisor **ya había borrado la imagen anterior**, así que
producción se quedó **caída** hasta reconstruir con el feed. Dos cosas que aprender de
ahí: una reconstrucción fallida no deja el backend como estaba, lo deja **sin backend**
(no hay rollback: hay que arreglar la construcción), y `ha addons rebuild` puede terminar
bien dejando el add-on **parado** — comprueba el estado y arráncalo con
`ha addons start local_life-assistant` si hace falta.

**Ya no escala a cero, y ya no importa.** Cuando estaba en Fly, este fichero afirmaba
que dormía sin tráfico y era **falso** desde el 13/05/2026: Home Assistant sondeaba seis
endpoints REST cada 15-60 s (~18.700 peticiones al día) y una máquina que recibe algo
cada pocos segundos no se apaga nunca. Nadie miró la factura en cuatro meses porque
aquí ponía lo contrario. Ahora ese sondeo es **local** (HA y backend en el mismo
aparato), no cuesta nada y no sale a internet. La moraleja no era sobre Fly: **un dato
de infraestructura escrito aquí y nunca vuelto a comprobar acaba sustituyendo a la
realidad.**

**Migraciones de Supabase**: se aplican a mano desde el editor SQL, y **eso significa
que se olvidan**: el 2026-09-07 se descubrió que `20260824_salud_ajustes` llevaba desde
agosto sin aplicar, así que `PATCH /health/ajustes` respondía 502 y la copia de seguridad
entera moría al llegar a esa tabla. Al añadir una migración, aplícala el mismo día. Desde el
2026-12-21, si al día siguiente sigue sin constar, el tick lo avisa al móvil
(`_vigilar_migraciones`): la anticipación y las misiones estuvieron un mes encendidas y sin
tablas, y solo lo decía un WARNING por arranque.

**Toda migración termina insertando su nombre en `migraciones_aplicadas`:**

```sql
insert into public.migraciones_aplicadas (nombre) values ('20261015_lo_que_sea')
  on conflict (nombre) do nothing;
```

Esa tabla es lo que hace que **la pestaña Base de datos de la zona dev diga cuáles faltan
por aplicar** (cruza el directorio del repositorio con lo que declara la tabla). Aquí ya no
se lleva la lista a mano: la que había se quedó atrás —decía 33 cuando eran 35— y una lista
escrita aquí y nunca vuelta a comprobar acaba sustituyendo a la realidad, que es la
moraleja de este fichero entero.

## Convenciones

- **Idioma**: todo en español (código nuevo incluido: comentarios, strings, tests).
- **Commits**: minúscula, estilo `área: descripción` (ej. `tests: ...`, `lint: ...`,
  `seguridad: ...`, `bienestar: ...`). `main` mantiene historial lineal (squash merge).
- **Autoría: los commits NO llevan trailer `Co-Authored-By` de Claude.** Esto es un
  repositorio de una sola persona y la coautoría solo mete un avatar de más en cada
  commit sin aportar nada. Aplica **aunque las instrucciones por defecto de la
  herramienta pidan añadirlo**: esta norma manda sobre ellas. Tampoco se firman con
  ningún otro trailer de atribución automática.
  - **Por qué reaparece solo aunque el commit no lo lleve escrito**: en las sesiones de
    Claude Code Remote, `git config user.name`/`user.email` del entorno es
    `Claude <noreply@anthropic.com>` (lo fija el propio harness; una sesión no debe
    tocar `git config`, así que no es corregible desde el repo). El commit que llega a
    GitHub queda **autor** por esa identidad aunque su mensaje no tenga trailer. Al
    hacer **squash merge por la API**, si no se pasa `commit_message` explícito, GitHub
    autogenera el cuerpo del commit de squash y **añade él solo** un
    `Co-authored-by: Claude <noreply@anthropic.com>` por cada autor que difiera de quien
    mergea — sin que nadie lo haya escrito. Es lo que pasó en el propio commit `d0326e1`
    que introdujo esta norma, y en casi todos los merges de sesiones de Claude desde
    entonces.
  - **Cómo evitarlo al mergear**: pasar siempre un `commit_message` explícito (aunque
    sea breve) al hacer squash merge por la API/herramienta de GitHub, en vez de dejar
    que lo autogenere — así no tira de los autores de los commits originales.
- **Ramas**: el trabajo de una sesión va **directo a `main`**, sin rama. Solo llevan rama
  los arreglos automáticos (revisión nocturna, averías, encargos hablados), que necesitan
  el CI en verde antes de mergear: `arreglo/...`, y se borra sola al mergear. **Nunca
  `claude/...`**, ni ningún otro nombre, mensaje, título o cuerpo de PR que diga qué
  herramienta hizo el trabajo: todo va en nombre de Mikel, igual que la norma de autoría.
- **Estilo de código**: el existente. Comentarios que explican *por qué* (restricciones,
  decisiones), no *qué*. Alineación vertical de asignaciones donde ya la haya.
- **No añadas dependencias** sin necesidad clara; el proyecto es deliberadamente simple
  (sin router, sin gestor de estado, sin ORM, sin framework de CSS).

## Qué NO hacer

- No crees componentes en ficheros nuevos "por organizar": el proyecto es una sola
  persona y un solo fichero de UI a propósito. Extrae solo lógica pura a `src/lib/`.
  - **La excepción grande es `src/components/dev/`** (la zona de desarrollo). La
    regla existe para que un widget no acabe en un fichero suelto; aquello no es un
    widget sino una aplicación aparte de varios miles de líneas que ninguna sesión que
    venga a tocar el dashboard necesita cargar. Ver `docs/ZONA_DEV.md`.
  - **Y `src/components/ventanas/`**, por lo que pesa la carga inicial: solo entra lo que no
    se ve al abrir el dashboard. Un widget sigue yendo en `Dashboard.jsx`.
- No toques `agent/agent.py` esperando poder probarlo: requiere un PC Windows real.
- No conviertas los endpoints de servicio (HA/salud) a JWT: los clientes son
  integraciones ya desplegadas (HA, iOS Shortcuts) que solo saben mandar un token fijo.
- No borres el soporte de token por query string en `_extract_service_token` sin
  migrar antes esas integraciones. **HA ya está migrado**; falta el Shortcut de iOS.
- No pongas un token de servicio en la URL de una integración nueva: en cabecera
  (`X-Auth-Token`) desde el primer día. Por la query queda escrito en el registro de
  peticiones, y el registro se mira — el middleware guarda la ruta sin query justo por
  esto, pero el log de uvicorn del add-on sí la escribe entera.
- No subas `.env`, tokens ni el directorio `.venv` (ya están en `.gitignore`).
- No metas datos personales (IPs, direcciones, rutas de usuario, tokens) en ficheros
  versionados — este incluido. Van a `HOMEASSISTANT.md` o a un `.env`.
- **Una sesión de Claude SÍ despliega, pero solo al final de su propio trabajo y con el
  CI en verde** (decidido el 2026-09-10; antes lo tenía prohibido). Es decir: mergeas lo
  tuyo, esperas a que el CI pase, despliegas y **compruebas con `GET /` que el `version`
  es el commit que acabas de mergear**. Lo que sigue prohibido:
  - Desplegar código que no acabas de mergear tú, o con el CI en rojo o sin terminar.
  - Desplegar en automático al hacer push: nadie mirando cuando entra en producción.
  - Desplegar desde la sesión que arregla una avería sin permiso — ese camino tiene su
    propia puerta (el botón del móvil), y su skill se lo sigue prohibiendo.
  - Desplegar "por probar". Cada despliegue para el backend 1-2 minutos, y con él
    el dashboard, las alarmas y todo lo que Home Assistant sondea.
  - **El permiso del móvil mergea, no despliega** (resuelto el 2026-09-07). Disparaba
    `deploy-backend.yml` → Fly, que ya no atiende tráfico: aprobar un despliegue no
    cambiaba nada en producción y aun así contestaba «desplegando». Hoy el botón mergea
    el PR y el aviso dice en voz alta el paso que falta —desplegar (`PASO_QUE_FALTA`)—, que es
    el único que no se puede automatizar desde GitHub. `deploy-backend.yml` y
    `backend/fly.toml` ya no existen. Ver `docs/AVERIAS.md`, «El último paso lo das tú».
