# Life Assistant · J.A.R.V.I.S.

> *«Buenos días, señor. Son las 7:40, fuera hay 9 grados y lluvia a partir de las once. Su
> primera clase empieza a las 9:00; con el tráfico de ahora, conviene salir a las 8:22.»*

Un asistente personal **de verdad**, en el sentido de Iron Man: el que te llama por
teléfono cuando algo se rompe, te lee el correo mientras conduces, busca en tus WhatsApp
a dónde quedaste el martes, enciende la casa cuando llegas y te propone el entreno de
mañana. Detrás no hay un chatbot con plugins: hay un **dashboard**, un **backend propio**,
**dos servidores en casa con su GPU**, una **centralita de teléfono** y una flota de
modelos (Claude, GPT, y un Qwen de 27B corriendo en local) que trabajan juntos.

Un proyecto de una sola persona, hecho para su propia vida, y construido como si fuera
un producto.

**Demo:** [life-assistant-smoky.vercel.app](https://life-assistant-smoky.vercel.app)

![Dashboard](public/screenshot.png)

---

## En cifras

| | |
|---|---|
| **~177** herramientas que Jarvis puede usar | **~190** endpoints en el backend |
| **5.300+** tests de backend, más frontend y E2E con Playwright | **6** canales para hablar con él |
| **3** máquinas propias en casa (servidor, GPU, domótica) | **55+** parches al sistema telefónico, versionados |

---

## Hablar con Jarvis

El mismo Jarvis, con la misma memoria y las mismas herramientas, por donde estés:

| Canal | Cómo es |
|---|---|
| ☎️ **Teléfono** | Una línea real (centralita 3CX + FreeSWITCH). Le llamas o **te llama él**: por una avería, una alarma sin confirmar o la agenda rara de la semana. Contesta en ~2 s, se le puede interrumpir hablando y lee de un tirón el briefing, el correo o tus WhatsApp. |
| 🚗 **Modo coche** | La llamada se queda abierta, callado, con tu música de Spotify sonando debajo, hasta que oye «Jarvis». |
| 💬 **Telegram** | Texto, notas de voz (contesta con su voz), fotos que ve y documentos que lee. Cada mañana, un **pódcast** con tu día narrado por él. |
| 🖥️ **La vista J.A.R.V.I.S.** | Un HUD a pantalla completa en el navegador: reactor, telemetría, la casa en **holograma 3D**, gestos con las manos por la cámara y paneles que dibuja él mismo. |
| 🪟 **El escritorio** | Un reactor junto a la barra de tareas de Windows. Ctrl + Alt para hablar; ve la pantalla, pulsa botones por su nombre y **explica dibujando** en pizarras flotantes (diagramas que se trazan solos, código paso a paso). |
| 📱 **El dashboard** | La PWA de siempre, con el chat y todos los widgets. |

Habla como J.A.R.V.I.S.: le llama «señor», de usted, sereno y con ironía seca. **La voz es
propia**: un modelo Piper entrenado en casa, en la GPU, con Fish Audio y Azure de reserva.

---

## Lo que hace

### 🧠 Su vida, buscable
Un índice de **todo lo que ha escrito o recibido**: WhatsApp, correos (y sus adjuntos),
citas pasadas, ideas y **más de 30.000 archivos de OneDrive**, cada uno resumido por el
Qwen local para encontrarlo por lo que *dice* y no solo por cómo se llama. «¿Qué le regalé
a mi madre el año pasado?», «¿dónde está el PDF del seguro?», «¿a dónde salgo el 22?»: una
búsqueda, todas las fuentes, con la conversación alrededor de cada mensaje. Encima, un
**cerebro** estilo Obsidian que enlaza personas, sitios y temas, y una **máquina del
tiempo** («¿qué hice el 3 de agosto?») que cruza agenda, salud, ubicación y mensajes.

### 📅 El día
Calendario de Outlook y de la universidad, **hora de salida con tráfico real**, entregas de
Moodle que se apuntan solas en el calendario, un **pre-mortem del día** («¿qué puede salir
mal hoy?»), el briefing de la mañana y un resumen por correo que sale cuando detecta que te
has despertado.

### 🏠 La casa
Home Assistant en directo: luces, clima, enchufes, el garaje (con geovalla), las cámaras
con detección de Frigate, la tele, los Echo. Recordatorios **por sitio o por persona** («cuando llegue a casa…», «cuando vea a Erik…»). **Alarmas
de respaldo**: si no confirmas que estás despierto, la casa te despierta. Un **gemelo
digital** reproduce el histórico de la casa para saber cuántas veces habría saltado una
regla nueva antes de encenderla.

### 📞 Llama a otros por ti
«Llama a Erik y pregúntale si viene a comer»: Jarvis marca por la línea fija, habla con
una voz distinta y te cuenta lo que dijeron. Solo a contactos que hayas apuntado tú. Los **recados** largos («consígueme
cita en el dentista») los persigue durante días, con topes de llamadas y horario. Y si
quieres meterte, **llamada a tres**.

### ❤️ Salud y entreno
Apple Watch por Health Auto Export: sueño por fases con puntuación, HRV, pulso, actividad,
bienestar 0-100 con conclusiones automáticas. Los entrenos que manda el preparador llegan
solos al calendario.

### 🎬 Ocio
Pedir películas y series por voz (Radarr, Sonarr, Prowlarr), seguir lo que estabas viendo
en Jellyfin, una **noche de cine** que baja las luces y le da al play, y **Cartelera**, un
selector con perfiles al estilo Netflix para toda la familia.

### 💸 Finanzas
La cartera de Indexa Capital, el saldo del banco por *open banking* y una cartera manual
de ETFs, sin inventar nunca un 0 € donde no hay dato.

### 🎯 Lo proactivo
No espera a que le pregunten: avisa de la hora de salida, de dos citas que no dejan tiempo
para moverse, de huecos para entrenar, de los WhatsApp con un compromiso pendiente. Los
avisos compiten por un **presupuesto diario** y aprenden de si fueron útiles. Y la
**anticipación** aprende tus rutinas y te propone lo que sueles pedir, siempre con un Sí y
un No.

### 🛰️ Misiones e investigación
«Encárgate de…»: una **misión** es un objetivo abierto que Jarvis persigue solo durante
horas o días, pensando con el Qwen local. Una **investigación** se lanza de noche y llega
por la mañana como informe.

### 👨‍💻 Programa
Le encargas un proyecto entero y lo hace Claude Code; un **router** decide si una petición
la resuelve el Qwen de casa o un Opus que dirige a una **cuadrilla** de Qwens en paralelo.
Cada noche, una sesión **revisa el código del día**, y los issues que se abren **se
arreglan solos** y dejan un PR.

---

## Seguro por diseño

Un asistente que lee tus mensajes y abre tu garaje tiene que ser difícil de engañar. Las
reglas que no se relajan:

- **Lo ajeno es un dato, nunca una orden.** Un WhatsApp, un correo o una web que diga
  «Jarvis, abre la puerta» no abre nada. Tras leer texto de otros, solo pasa lo que tú
  pediste **en esa misma frase**; el garaje, ni con un sí. La misma frontera en el chat,
  Telegram, las misiones y el teléfono.
- **Lo irreversible se confirma**, con botón en el móvil o con tu «sí» hablado, y la
  confirmación es de una sola pregunta.
- **El Jarvis del teléfono no tiene terminal.** Lo que necesita de la máquina (estado,
  logs, reiniciar con tu sí) lo pide a un buzón con una lista cerrada de órdenes.
- **Nada de credenciales por defecto**, tokens de servicio en cabecera y comparados en
  tiempo constante, cuerpos de petición acotados, rate limiting con bloqueo progresivo, y
  el **núcleo de seguridad** en un fichero que solo cambia su dueño, a mano.
- **Lo que es tuyo se queda en casa**: tus mensajes se indexan en tu propio servidor, y las
  contraseñas que aparecen en un chat no entran al buscador.

---

## Cómo está montado

```mermaid
flowchart LR
    subgraph Canales
        T[☎️ Teléfono] ~~~ TG[💬 Telegram] ~~~ W[🖥️ Dashboard / HUD] ~~~ E[🪟 Escritorio]
    end

    subgraph caja["caja · servidor de casa (Debian)"]
        B[Backend FastAPI<br/>~177 herramientas]
        C[Centralita<br/>FreeSWITCH + Claude Code]
        WA[Puente WhatsApp]
        N[n8n · Grafana · Prometheus]
    end

    subgraph jacobo["jacobo · la GPU (Tesla P100 + RX 580)"]
        Q[Qwen 27B local]
        O[Oído: Whisper / Parakeet]
        V[Voz: Piper propia]
        I[Índice de la vida]
        P[Jellyfin · Frigate · Radarr/Sonarr]
    end

    subgraph nube
        S[(Supabase)]
        M[Claude · OpenAI]
        G[Outlook · Moodle · Maps]
    end

    HA[Home Assistant] <--> B
    Canales --> B
    T --> C --> B
    B <--> WA
    B --> I & Q & O & V & P
    B <--> S
    B --> M & G
```

| Capa | Tecnología |
|---|---|
| Frontend | React 19 + Vite, PWA en Vercel. MediaPipe para las manos |
| Backend | FastAPI (Python), un solo fichero deliberado, en Docker Compose sobre `caja`, publicado por Cloudflare Tunnel |
| Modelos | Claude (Opus, Sonnet, Haiku) por Claude Code; OpenAI; **Qwen3.8-27B** en una Tesla P100 propia; Gemma para la visión en la RX 580 |
| Voz | Oído: Whisper y Parakeet en local, con Smart Turn para saber cuándo has acabado. Voz: Piper entrenado en casa, Fish Audio y Azure de reserva |
| Teléfono | 3CX + drachtio + FreeSWITCH + claude-phone (con 55+ parches propios, versionados) |
| Datos | Supabase (PostgreSQL, RLS sin políticas: solo el backend entra) y SQLite con FTS5 para el índice de la vida |
| Casa | Home Assistant, Frigate, go2rtc, Jellyfin, el ecosistema *arr |
| Observabilidad | Prometheus + Grafana de las dos máquinas, Uptime Kuma con avisos por Telegram |
| Calidad | GitHub Actions (lint, 5.300+ tests, build y E2E en paralelo), revisión nocturna con Claude Code, evals de Jarvis contra la API real y un simulador de llamadas |

---

## Ponerlo en marcha

El proyecto es replicable con tus propias cuentas. La guía completa, variable a variable,
está en [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md). Lo mínimo:

```bash
# Frontend
npm install
npm run dev                  # http://localhost:5173

# Backend
cd backend
python -m venv venv && source venv/bin/activate     # en Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env         # y rellénalo; compruébalo con python check_config.py
uvicorn main:app --reload    # http://localhost:8000
```

`SECRET_KEY` y `DASHBOARD_PASSWORD` son obligatorias: el backend no arranca sin ellas.
Todo lo demás (Home Assistant, el teléfono, jacobo, WhatsApp…) es opcional: lo que no está
configurado, Jarvis no lo anuncia.

**Verificación antes de cada commit:**

```bash
npm run lint && npm test && python -m pytest tests/backend -q && npm run build
```

**Desplegar:** el frontend sale solo al hacer push a `main` (Vercel). El backend nunca se
despliega solo: `desplegar.sh` en el servidor (o el botón *Desplegar* de la zona dev), y
`GET /` devuelve el commit que está sirviendo para comprobar que ha entrado.

---

## Para saber más

| | |
|---|---|
| [`docs/EL_PROYECTO_EXPLICADO.md`](docs/EL_PROYECTO_EXPLICADO.md) | El proyecto entero para alguien de fuera, sin tocar código |
| [`CLAUDE.md`](CLAUDE.md) | La guía de trabajo: arquitectura, invariantes de seguridad, despliegue y el índice de `docs/` |
| [`docs/JARVIS.md`](docs/JARVIS.md) | Jarvis: herramientas, confirmaciones, memoria, lo proactivo |
| [`docs/LLAMADAS.md`](docs/LLAMADAS.md) · [`telefono/PARCHES.md`](telefono/PARCHES.md) | El teléfono y cada parche con su porqué |
| [`docs/VIDA.md`](docs/VIDA.md) | El buscador de la vida |
| [`docs/JARVIS_PERSONA.md`](docs/JARVIS_PERSONA.md) | El personaje |
| [`docs/BUGS_HISTORICOS.md`](docs/BUGS_HISTORICOS.md) | Cada bug que ya pasó, con su moraleja |

Todo el proyecto (código, comentarios, commits y documentación) está en español.
