# Las cuentas: un Jarvis para otra persona

Cada persona tiene **su propia copia de Jarvis en marcha**: el mismo código y todo lo demás
aparte. No hay un selector de usuario ni un campo `usuario` en las tablas, y es a propósito.
El backend nació para una persona: cientos de consultas a la base de datos y decenas de
variables en memoria que dan por hecho de quién son. Con un filtro por usuario, bastaría
olvidarlo en una sola para que uno oyera la agenda del otro. Con dos copias, no hay filtro
que olvidar. Es el criterio de `docs/SALUD_FAMILIA.md`, llevado al Jarvis entero.

**Estado (2026-12-28): en `main` y desplegado, con su asistente.** La primera cuenta es de ese mismo día.

## Qué separa a cada una

| Qué | Cómo |
|---|---|
| Lo que sabe de la persona (memoria, recordatorios, salud, ideas, hábitos) | Su propio proyecto de Supabase |
| Sus archivos, correos y chats indexados | Su propio buscador en jacobo (`cuentas/compose.vida.yaml`): otra base de datos, otra llave, otro puerto |
| Calendario, correo, OneDrive | Inicia sesión con su cuenta de Microsoft; los tokens van a su Supabase |
| WhatsApp | Su puente, vinculado con su móvil. Los mensajes, en `~/cuentas/<cuenta>/whatsapp` |
| Quién piensa | Su sesión de Claude (`CLAUDE_CONFIG_DIR` propio), con su suscripción |
| La casa | Solo lo que diga `CASA_PERMITIDA`. Sin lista, nada |
| Su PC | Lo enlaza él, con su contraseña (ver «Su PC»). El de la principal ni lo conoce |
| Dashboard | Su despliegue en Vercel, con su contraseña y su `SECRET_KEY`: una sesión de uno no vale en el otro |
| Red | Su proyecto de Compose. `http://whatsapp:8090` es SU puente; el otro ni resuelve |

Todo lo suyo de `caja` cuelga de `~/cuentas/<cuenta>/` (carpeta 700).

**Lo que lo sostiene es `cuentas.py comprobar`**: compara los `.env` de todas las cuentas, por
valor y no solo por nombre, y falla si dos comparten base de datos, llave o identidad, o si una
lleva algo que manda en la máquina (desplegar, reiniciar `caja`, el garaje, Frigate, la salud de
la familia). `desplegar.sh` no levanta una cuenta que no la pase.

### Lo que se puede compartir

Solo lo que calcula y no recuerda, y pidiéndolo: `--comparte openai,voz,oido,vision,qwen,mapas,web,outlook,pelis`.
Lo que gaste lo paga la cuenta principal. `outlook` es la app registrada en Azure, no el buzón.

### Lo que hay que saber

- **Quien administra `caja` puede leer los datos de todas las cuentas de `caja`.** Separadas entre
  sí no es lo mismo que ocultas al administrador. Que la otra persona lo sepa antes de vincular
  su WhatsApp.
- **Home Assistant no reparte permisos por aparato**: un token suyo llega a toda la casa. Quien
  cierra la puerta es el backend (`casa_permitida` en `backend/dueno.py`), así que ese token no
  se le da a la persona ni se usa en otro sitio.

## El asistente

Una página en `caja` que lleva de la mano los pasos y pone en verde cada uno **cuando de verdad
funciona**, no cuando se ha rellenado. Se instala (y se actualiza) con `cuentas/instalar-panel.sh`,
y se abre desde cualquier aparato de la tailnet en `https://<caja>.<tailnet>.ts.net:8443`, con la
contraseña del dashboard principal.

- Es `cuentas/panel.py` (servicio de usuario `jarvis-cuentas`) y `cuentas/panel.html`. Hace lo mismo
  que los pasos a mano de abajo, con las mismas piezas.
- **Es una herramienta de administrador**: crea contenedores y edita el túnel. Por eso escucha solo en
  127.0.0.1, sale solo a la tailnet, no enseña ninguna llave (salvo la contraseña y el token de
  salud de la persona, al pulsar «ver») y todo lo que guarda pasa antes por `cuentas.comprobar`.
- **Cambiar algo no lo aplica**: sale una barra con «Aplicar ahora», que es `desplegar.sh` de esa cuenta.
- El paso de la dirección escribe en `~/stack/cloudflared/config.yml` (con copia en
  `~/cuentas/copias/`) y reinicia el túnel: unos segundos sin la principal desde fuera. **La fuente de
  verdad de ese fichero es HomeLab**: hay que apuntarlo allí.
- Para probarlo sin `caja`: los tests (`tests/backend/test_panel_cuentas.py`) simulan todo lo de fuera.

## Su PC

En el PC de la persona se pega una línea en PowerShell, la que da el asistente:

```powershell
irm https://jon.lifeassistantbackend.bid/escritorio/instalar.ps1 | iex
```

La sirve su backend con su dirección ya puesta (`backend/instalar_pc.ps1`), y no lleva ninguna llave.
Pone Python si falta, baja `agent/` del commit desplegado a `~/.jarvis-pc/app`, lo deja en Inicio y lo
abre. La contraseña la escribe la persona en la ventanita. Volver a pegarla actualiza. En un PC que ya
tiene el Jarvis de otro, no toca nada.

**Las manos van por un enlace que abre el PC**, al revés que en la principal: `agent/enlace.py` abre
`WS /pc/enlace` con la sesión del reactor, y el backend (`PC_ENLACE=1`, `backend/enlace_pc.py`) le pide
por ahí las herramientas de `pc_mcp.py`, con el mismo nivel y los mismos frenos. Así no hay Tailscale,
ni puertos, ni cortafuegos. A cambio, Jarvis **no puede encender ese PC**, y cerrar el reactor le
quita las manos.

## Su teléfono

Marca una extensión en la app del 3CX y le contesta su Jarvis. Es **una centralita entera aparte**
(`compose.telefono.yaml`: drachtio, FreeSWITCH y voice-app con otros puertos) y un puente propio
(`jarvis-telefono@<cuenta>`) con su sesión de Claude y su backend. No se cuelga de la principal
porque dos voice-app en el mismo drachtio se repartirían las llamadas.

1. En el 3CX, dos usuarios: el de la persona, para la app de su móvil, y «Jarvis Jon».
2. En el asistente, «Llamarle por teléfono»: las dos extensiones, y el Authentication ID y la
   contraseña SIP de la de su Jarvis. Escribe `~/cuentas/jon/telefono/` (`cuentas/telefono.py`).

- **Solo le descuelga a su extensión** (`SOLO_LLAMAN`, parche 66), y la principal, a la suya. Sin ese
  parche en la imagen, `desplegar.sh` no arranca el teléfono de nadie más.
- **Lo que sabe** es el RUNBOOK de la principal a su nombre, sin lo de la máquina, la tele, GitHub y la
  línea fija (`_FUERA` en `telefono.py`).
- **No se graba ni se guarda su voz**, y no hay suplente si su Claude agota el cupo: Codex y el Qwen
  del parche 67 van con las cuentas y la ranura de la principal.
- No llama a terceros: la línea fija es una y es de la principal.

## Dar de alta una cuenta a mano

En `caja`, con `cd ~/stack/Life-Assistant`. El nombre corto (`jon`) será también su subdominio.

1. **Crearla.** Genera todas las llaves; ninguna sale por pantalla.
   ```bash
   python3 cuentas/cuentas.py crear jon --nombre Jon --comparte voz,oido
   ```
2. **Su base de datos.** Un proyecto nuevo en Supabase, en una cuenta suya. En el editor SQL, lo
   que saca `python3 cuentas/cuentas.py esquema`. La URL y la llave secreta (`sb_secret_…`, antes
   `service_role`), a su `backend.env` (`SUPABASE_URL`, `SUPABASE_KEY`). El esquema acaba dando
   permisos a esa llave: los proyectos nuevos ya no los dan solos, y sin ellos todo sale 403.
3. **Su Telegram.** Que cree su bot con BotFather y le escriba algo (`docs/TELEGRAM.md`, pasos 1 y
   2). `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`, a su `backend.env`. Los avisos le llegan por
   ahí (`AVISOS_TELEGRAM=1`), sin tocar Home Assistant.
4. **Su dirección.** En `~/stack/cloudflared/config.yml`, antes de la regla final, y el CNAME en
   Cloudflare. El puerto está en su `cuenta.env`:
   ```yaml
   - hostname: jon.lifeassistantbackend.bid
     service: http://host.docker.internal:8101
   ```
5. **Arrancar** y poner el webhook:
   ```bash
   cuentas/desplegar.sh jon
   python3 cuentas/cuentas.py telegram jon
   ```
6. **Su Claude.** Inicia sesión él, con su cuenta, una vez:
   ```bash
   CLAUDE_CONFIG_DIR=~/cuentas/jon/claude claude
   ```
   Después, copiar `cuentas/jarvis-claude@.service` a `~/.config/systemd/user/`,
   `systemctl --user enable --now jarvis-claude@jon`, y `JARVIS_MOTOR_CHAT=claude` en su
   `backend.env`. Sin Claude piensa OpenAI, con su `OPENAI_API_KEY`.
7. **Su dashboard.** Otro proyecto de Vercel sobre este repositorio, con `VITE_DUENO=Jon`,
   `VITE_API_URL=https://jon.lifeassistantbackend.bid` y `VITE_AGENT_ID=pc-jon`. Sin la segunda
   el build falla, para que no acabe hablando con el backend de otro. Si el dominio no es
   `jarvis-jon.vercel.app`, corregir `FRONTEND_URL` y `CORS_ORIGINS`.
8. **Sus archivos y su correo.** La `REDIRECT_URI` de su `backend.env`, añadida a la app de Azure;
   él conecta Outlook desde su dashboard. El índice, en jacobo: copiar allí `compose.vida.yaml` y
   su `vida.env` a `~/cuentas/jon/`, crear `vida/` y
   `docker compose --env-file vida.env -f compose.vida.yaml up -d`. Luego `VIDA_URL`.

Lo demás, cuando quiera:

- **WhatsApp.** `WHATSAPP_PUENTE_URL=http://whatsapp:8090`, y la primera vez se levanta a mano para
  escanear el QR con su móvil:
  ```bash
  REPO=$PWD WHATSAPP_CODIGO=~/stack/whatsapp docker compose --env-file ~/cuentas/jon/cuenta.env \
    -f cuentas/compose.yaml --profile whatsapp up -d whatsapp && docker logs -f whatsapp-jon
  ```
- **La casa.** Un usuario de Home Assistant propio y **sin administrador**; `HA_URL`, `HA_TOKEN`
  y la lista: `CASA_PERMITIDA=light.cuarto_jon*,climate.hab_jon,notify.jon_hablar`. Admite
  comodines en el nombre, no en el tipo. `DUENO_ECHO` es el `<x>` de `notify.<x>_hablar`: el
  único Echo que habla de noche.
- **Su PC.** La línea de «Su PC», arriba.
- **Su reloj.** Health Auto Export a `https://jon.…/health/ingest` con su `HEALTH_INGEST_TOKEN`.

## Cambiar la contraseña

En el asistente, en «Repaso». Es una sola para el dashboard y el Jarvis de escritorio, y solo de
cifras: la pantalla de entrada no deja enviar letras. Reinicia su backend. Las sesiones ya
abiertas siguen valiendo hasta que caducan (30 días); para echarlas, cambiar su `SECRET_KEY`.

## Los avisos de las pelis

Los manda Cartelera (jacobo), que mira Radarr y Sonarr. Cada Jarvis deja en lo que pide una
etiqueta, `pide-<cuenta>`, y ella avisa a esa persona por su propio bot. Lo que no lleva etiqueta,
a la principal. Cada cuenta se da de alta en el `.env` de Cartelera: `TELEGRAM_CUENTAS`.

## Actualizar

`cuentas/desplegar.sh`, después del despliegue de la principal: usa el código que ya está en el
disco. Una migración nueva hay que aplicarla **en cada Supabase**.

## Al tocar el código

- **Nada de «Mikel» en una cadena.** Los textos fijos, con `_dn("…")`; las f-strings, con
  `{DUENO}`. Las descripciones de `_JARVIS_HERRAMIENTAS` se pasan solas. Nunca sobre datos: su
  agenda puede tener un contacto que se llame así.
- **Toda puerta nueva a Home Assistant pasa por `casa_permitida()`.**
- **Todo lo que vaya a disco, en `/datos-wa`**, que es lo que cada cuenta tiene montado aparte.

Las dos primeras las exige `tests/backend/test_dueno.py`; la separación, `test_cuentas.py`.

## Lo que no se replica todavía

- **Llamar a otras personas.** Hay una línea fija. Lo demás del teléfono, sí: ver «Su teléfono».
- **El trato.** «Señor» y de usted, para todas las cuentas.
- **El turno de noche, el router, el programador y el taller**: trabajan sobre este repositorio o
  esta máquina, y son de la principal.
