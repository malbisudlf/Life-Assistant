<!-- Parte de la guía del repositorio. El índice y las reglas que aplican
     SIEMPRE están en CLAUDE.md, en la raíz. -->

## Tests: cómo funcionan y sus trampas

### Backend (`tests/backend`)

`conftest.py` define las variables de entorno **antes** de importar `main` (si no,
el import revienta por los secretos obligatorios) y monkeypatchea `requests` con un
`MockRouter`: registras respuestas por `(método, fragmento de URL)` y las rutas se
resuelven **en orden de registro** — registra primero la más específica
(`/calendars/cal-x/calendarView` antes que `/me/calendars`, porque la primera URL
contiene a la segunda). Fixtures: `client`, `auth_headers` (JWT válido),
`mock_requests`, `graph_token` (simula sesión de Graph), `login_attempts_mock`
(simula la tabla `login_attempts` de Supabase con una lista en memoria — sin esto,
cualquier test que llame a `/auth/password` intentaría una llamada de red real). El
limitador genérico (`_rate_buckets`) y los flags WOL se resetean entre tests
automáticamente; los intentos de login NO, porque ya no viven en memoria — cada test
que los necesite los mockea con el fixture de arriba.

**Un test que construya días hacia atrás desde hoy tiene que fijar el reloj**
(`monkeypatch.setattr(main, "_ahora_local", ...)`). Los del informe semanal no lo hacían
y fallaban los lunes y los martes: las semanas van de lunes a domingo, así que "los
últimos cinco días" caen casi todos en la semana anterior y la última sale —bien— como
hueco. Para eso existe `_ahora_local()` como punto único.

Valores del entorno de test: contraseña `1234`, `SECRET_KEY=test-secret-key`,
`HA_POLL_TOKEN=ha-poll-token`, `HEALTH_INGEST_TOKEN=health-token`,
`BRIEF_TOKEN=brief-token`. Lo que se configura por `monkeypatch` en su propio fichero y
no aquí es lo que está APAGADO por defecto en producción (`REVISION_TOKEN`,
`ARREGLO_FIRE_URL`…): así el resto de la suite comprueba de paso que sin configurar no
se enciende solo.

`test_documentacion.py` no prueba el backend sino lo que se dice de él: que toda ruta
esté en `docs/BACKEND_REFERENCIA.md`, que el índice de `CLAUDE.md` y `docs/` coincidan
y que toda variable que lee `main.py` esté en `backend/.env.example`. Si falla tras
añadir algo, lo que falta es la línea de documentación, no un arreglo en el test.

`test_agente_pc.py` prueba lo que se puede de `agent/agent.py` sin un Windows: lo carga
con `importlib` y con `pyautogui` y `dotenv` simulados, y anula `logging.basicConfig` y
`FileHandler` para que importarlo no cree `agent.log` ni toque el logging de la suite.
Además compara por AST `alud_url_permitida` del agente con la del backend: si cambias
una, cambia la otra.

**En CI la batería corre en paralelo** (`pytest-xdist`, `-n auto`: un proceso por núcleo).
Cada proceso importa su propio `main`, así que el estado en memoria no se cruza, pero el
disco y los puertos sí se comparten: ficheros en `tmp_path` y nada de puertos fijos
(`bind(("127.0.0.1", 0))`). Un test que dependa de que otro haya corrido antes falla ahí
unas veces sí y otras no. En local es opcional (`pip install pytest-xdist` y `-n 4`); la
orden de siempre, en serie, vale igual.

### Frontend (`tests/frontend`)

Vitest + jsdom + Testing Library, configurado en `vite.config.js` (bloque `test`).
Trampas conocidas de jsdom:

- **El input de contraseña tiene `pattern="[0-9]*"`**: jsdom aplica la validación
  de formulario, así que escribir una contraseña con letras en un test **bloquea el
  submit silenciosamente**. Usa contraseñas numéricas en los tests.
- `matchMedia` y `Notification` no existen en jsdom → los stubs están en `setup.js`.
- `window.location.reload` no está implementado: el flujo de login lo llama y jsdom
  imprime "Not implemented: navigation" en la consola. **Es ruido esperado, no un
  fallo** — asegura el comportamiento comprobando `localStorage` en su lugar.
- El test de login renderiza el `Dashboard` completo: cualquier error de runtime en
  el camino de montaje del componente hará fallar esos tests. Es intencionado.
- **El `Dashboard` con sesión también se puede montar** (`rendimiento.test.jsx`): basta
  con `la_token` en `localStorage` y un `fetch` que conteste `/calendar/events` y dé 404
  a todo lo demás — cada widget sabe pintarse sin sus datos. Hace falta un stub de
  `Element.prototype.scrollIntoView`, que jsdom no tiene y el chat de Jarvis llama al
  cambiar la conversación. Si falseas temporizadores, falsea solo `setInterval`: el
  reloj del dashboard y las esperas de los tests van con `setTimeout`.

### E2E (`tests/e2e`, Playwright)

`npm run test:e2e`. Navegador real contra el **build de producción** servido por
`vite preview` y el **backend de verdad** — no una imitación:
`tests/e2e/servidor_pruebas.py` importa `backend/main.py` tal cual y solo sustituye
`main.http` por respuestas fijas (mismo truco que `conftest.py`, pero servido por
uvicorn). Por eso este job pilla lo que los otros dos no: que el bundle compilado
arranque, que el contrato entre frontend y backend siga cuadrando, y que no haya
errores de runtime al montar. Los tests fallan si el navegador registra **cualquier**
excepción o error de consola, no solo si falta un texto.

- `playwright.config.js` arranca y apaga los dos servidores solo. `VITE_API_URL` se
  hornea en el bundle, así que el build se hace apuntando ya al backend de pruebas.
- **Las respuestas simuladas de una API de terceros copian su forma real**, no una
  cómoda: `tests/backend/test_finanzas.py` y el simulador del E2E llevan la cartera de
  Indexa tal cual la devuelve (`instrument_accounts` → `positions`, series en
  `return.total_amounts`). Ese fichero es lo que se entera primero si la API cambia.
- **Los datos del simulador no son de adorno**: llevan una correlación plantada
  (pasos ↔ sueño) para que el motor de patrones tenga algo que encontrar y el test
  compruebe que el widget de salud llega a conclusiones, no solo que se pinta.
- En `_RouterSimulado.RUTAS` **el orden importa**: gana la primera coincidencia y la
  URL de `calendarView` del calendario de clases contiene `/me/calendars`. Ponerlas al
  revés hacía que `/calendar/classes` recibiera calendarios donde espera eventos y
  acabara en un 500 (que además el navegador reporta como error de CORS, porque una
  excepción sin capturar se salta el middleware que pone las cabeceras).
- **Navegador y backend cuentan los días en la misma zona** (`ZONA_E2E` en
  `playwright.config.js`: `timezoneId` para el navegador y `TIMEZONE` para el
  simulador). Sin eso Chromium usa la zona de la máquina, y un «mañana» sale «hoy» según
  la hora a la que corra. Un dato con fecha que el test lee en palabras se construye en
  hora local (`_manana_a_las`), no como una hora UTC fija, que cambia con el horario de
  invierno.
- `PLAYWRIGHT_CHROMIUM_PATH` apunta a un Chromium ya instalado en entornos que traen
  el suyo y no coincide con la versión de Playwright. En CI no se usa: se descarga el
  que toca, y se guarda en caché por versión de Playwright.
- **En CI no se pasa por apt salvo que haga falta.** `tests/e2e/chromium_arranca.js`
  arranca ese Chromium y pinta un texto; si puede, van los tests directamente. Si no,
  entra el plan B (`playwright install-deps`, con reintentos) y se vuelve a probar: si
  sigue sin arrancar, el job sale en rojo ahí. El runner ya trae las librerías, así que un
  aviso «Chromium no arranca con lo que trae el runner» en un run quiere decir que han
  cambiado su imagen o que Playwright pide algo nuevo.
- **En Windows también corre.** Los comandos de `webServer` los ejecuta cmd.exe, así que
  nada de `VAR=valor comando` (sintaxis de sh): las variables van en su `env`. Para
  probarlo sin descargar Chromium vale el Edge del sistema con
  `PLAYWRIGHT_CHROMIUM_PATH`, y `E2E_PUERTO_API`/`E2E_PUERTO_WEB` si el 8000 está
  ocupado. El `python` del `PATH` tiene que tener las dependencias del backend.

### Avisos en la salida

El resumen de avisos de pytest tiene que salir vacío. El único que se filtra, en
`conftest.py` y por su texto exacto, es el de Starlette pidiendo `httpx2` en vez de
`httpx`: cambiarlo es una dependencia nueva, no un arreglo. Cualquier otro aviso que
aparezca es nuevo y hay que mirarlo.
