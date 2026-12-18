// Lógica pura de la constelación (src/components/jarvis/Constelacion.jsx): el mapa de todo el
// stack —nube, IA, caja, jacobo, el Green, el PC y los aparatos— con la salud en vivo de lo
// que mide el Prometheus de caja encima. Dos fuentes que se funden aquí:
//
//   - El INVENTARIO (abajo): qué hay, en qué máquina, para qué sirve y quién llama a quién.
//     Está escrito a mano porque Prometheus solo ve contenedores de caja y jacobo; la nube,
//     los modelos, el PC y los aparatos no los mide nadie.
//   - Lo VIVO: lo que devuelve `GET /jarvis/constelacion` (backend/constelacion.py). Cada
//     tarjeta con `c` (su contenedor) se engancha al servicio vivo `máquina/c`; un contenedor
//     que corre y no está en el inventario se añade solo a su zona, para que no se pierda.
//
// Sin DOM ni reloj: lo que entra son esos datos y lo que sale son posiciones, trazos y textos.
// Repo público: aquí no va ni una IP, ni un puerto abierto, ni nada de la red de casa.

export const COLORES = {
  arriba:    "#34d399",
  degradado: "#fbbf24",
  caido:     "#f87171",
  dormido:   "#a78bfa",
  sin_datos: "#64748b",
};

export const TEXTO_ESTADO = {
  arriba:    "En pie",
  degradado: "Con fallos",
  caido:     "Caído",
  dormido:   "Durmiendo",
  sin_datos: "Sin señal",
};

export function colorDe(estado) {
  return COLORES[estado] || COLORES.sin_datos;
}

// ── El inventario ──

export const CAPAS = {
  jarvis:  { nombre: "Jarvis",         color: "#22d3ee" },
  la:      { nombre: "Life Assistant", color: "#a78bfa" },
  homelab: { nombre: "HomeLab",        color: "#34d399" },
  ia:      { nombre: "Modelos de IA",  color: "#fbbf24" },
};

// Un contenedor que nadie ha apuntado aquí entra en la capa de su grupo del backend.
const CAPA_DE_GRUPO = { jarvis: "jarvis", voz: "jarvis", ia: "ia", casa: "homelab", red: "homelab",
  monitor: "homelab", pelis: "homelab", otros: "homelab" };

// `fila` 0 y 1 van arriba; `bajo` pone la zona debajo de otra y `junto` a su derecha.
export const ZONAS = [
  { id: "ia",     nombre: "Nube · IA",        sub: "APIs de modelos",                  x: 540,  fila: 0, cols: 3, color: "#fbbf24" },
  { id: "nube",   nombre: "Nube · servicios", sub: "SaaS, APIs y canales",             x: 1240, fila: 0, cols: 4, color: "#60a5fa" },
  { id: "caja",   nombre: "caja",             sub: "ThinkPad · Docker · el cerebro",   x: 0,    fila: 1, cols: 4, color: "#22d3ee" },
  { id: "jacobo", nombre: "jacobo",           sub: "P100 + RX 580 · modelos y pelis",  x: 1240, fila: 1, cols: 4, color: "#f472b6" },
  { id: "disp",   nombre: "Aparatos y red",   sub: "lo que se toca",                   x: 0,    bajo: "caja",   cols: 4, color: "#94a3b8" },
  { id: "green",  nombre: "HA Green",         sub: "domótica",                         x: 1240, bajo: "jacobo", cols: 2, color: "#34d399" },
  { id: "pc",     nombre: "PC",               sub: "Windows · RTX 5070",               junto: "green",          cols: 2, color: "#a78bfa" },
];

// c: nombre del contenedor (en la máquina de su zona) que da la salud en vivo.
// marca: «pendiente» o «parado», para lo que está a medias o apagado a propósito.
export const SERVICIOS = [
  // Nube · IA
  { id: "openai", zona: "ia", nombre: "OpenAI", tech: "GPT-6 Luna · Whisper", capas: ["ia", "jarvis", "la"],
    desc: "El cerebro de Jarvis con herramientas sobre el backend, la extracción de ideas y Whisper de reserva." },
  { id: "anthropic", zona: "ia", nombre: "Anthropic", tech: "Opus · Sonnet · Haiku", capas: ["ia", "jarvis"],
    desc: "Claude Code en el chat escrito y en el PC; Haiku decide la ruta del router y piensa en las llamadas a terceros." },
  { id: "fish", zona: "ia", nombre: "Fish Audio", tech: "voz «Jarvis» en la nube", capas: ["ia", "jarvis"],
    desc: "La voz de Jarvis antes de Piper; hoy de reserva en el teléfono." },
  { id: "azure", zona: "ia", nombre: "Azure Speech", tech: "TTS · Tristan", capas: ["ia", "jarvis"],
    desc: "La voz de las llamadas a otras personas." },
  { id: "elevenlabs", zona: "ia", nombre: "ElevenLabs", tech: "Scribe v2 Realtime", capas: ["ia", "jarvis"],
    desc: "Micrófono de reserva de la llamada del navegador, si el oído de jacobo no está." },
  { id: "codex", zona: "ia", nombre: "Codex", tech: "ChatGPT Go", capas: ["ia", "jarvis"],
    desc: "Respaldo del chat escrito y el diario de la bóveda." },

  // Nube · servicios
  { id: "vercel", zona: "nube", nombre: "Vercel", tech: "React 19 + Vite", capas: ["la"],
    desc: "El dashboard y la vista J.A.R.V.I.S. Se despliega solo al hacer push a main." },
  { id: "supabase", zona: "nube", nombre: "Supabase", tech: "PostgreSQL por REST", capas: ["la", "jarvis"],
    desc: "La base de datos. Solo entra el backend, con la service key; toda tabla con RLS." },
  { id: "cloudflare", zona: "nube", nombre: "Cloudflare Tunnel", tech: "la API en internet", capas: ["homelab", "la"],
    desc: "Saca el backend de caja a internet sin abrir puertos." },
  { id: "github", zona: "nube", nombre: "GitHub Actions", tech: "CI · revisión nocturna", capas: ["la"],
    desc: "CI en tres jobs, revisión de cada noche, arreglo de issues y avisos de crons rotos." },
  { id: "telegram", zona: "nube", nombre: "Telegram", tech: "el bot de Jarvis", capas: ["jarvis"],
    desc: "El canal escrito: fotos, documentos, notas de voz, el pódcast de la mañana y las alertas." },
  { id: "whatsappnet", zona: "nube", nombre: "WhatsApp", tech: "red de Meta", capas: ["jarvis"],
    desc: "Jarvis lee y envía. Un mensaje ajeno es un dato, nunca una orden." },
  { id: "o2", zona: "nube", nombre: "O2 · SIP", tech: "línea de teléfono", capas: ["jarvis"],
    desc: "Las llamadas con Jarvis (atajos de Siri, el coche) y las que hace a otras personas, también a tres." },
  { id: "graph", zona: "nube", nombre: "Microsoft Graph", tech: "Outlook · To Do", capas: ["la"],
    desc: "Calendario, buzón y tareas." },
  { id: "maps", zona: "nube", nombre: "Google Maps", tech: "tráfico", capas: ["la", "jarvis"],
    desc: "La hora de salida con tráfico y el copiloto." },
  { id: "meteo", zona: "nube", nombre: "Open-Meteo", tech: "clima", capas: ["la"],
    desc: "El tiempo, sin clave." },
  { id: "finanzas", zona: "nube", nombre: "Finanzas", tech: "Indexa · banca · Yahoo", capas: ["la"],
    desc: "La cartera de Indexa, el saldo por Enable Banking y los ETFs, todo de solo lectura." },
  { id: "moodle", zona: "nube", nombre: "Moodle (Alud)", tech: "la uni", capas: ["la"],
    desc: "Entregas pendientes, notas y materiales." },
  { id: "spotify", zona: "nube", nombre: "Spotify", tech: "Soloist", capas: ["jarvis"],
    desc: "La música que suena en la llamada mientras Jarvis escucha callado." },

  // caja
  { id: "backend", zona: "caja", c: "backend", nombre: "Backend", tech: "FastAPI · main.py", capas: ["la", "jarvis", "homelab"],
    desc: "El corazón: la API de Life Assistant y el cerebro de Jarvis (herramientas, casa, cámaras, pelis, WhatsApp, anticipación, pre-mortem…). Se despliega con desplegar.sh." },
  { id: "cloudflared", zona: "caja", c: "cloudflared", nombre: "Túnel", tech: "cloudflared", capas: ["homelab"],
    desc: "El extremo del túnel de Cloudflare dentro de caja." },
  { id: "voiceapp", zona: "caja", c: "voice-app", nombre: "Llamada", tech: "voice-app · parches", capas: ["jarvis"],
    desc: "Orquesta cada llamada: oído, cerebro, voz, barge-in, el sí hablado y la llamada a tres." },
  { id: "drachtio", zona: "caja", c: "drachtio", nombre: "SIP", tech: "drachtio", capas: ["jarvis"],
    desc: "La señalización SIP contra O2." },
  { id: "freeswitch", zona: "caja", c: "freeswitch", nombre: "Centralita", tech: "FreeSWITCH", capas: ["jarvis"],
    desc: "El audio de las llamadas. Un vigilante la revive si pierde su perfil SIP." },
  { id: "musica", zona: "caja", c: "musica", nombre: "Música", tech: "altavoz Soloist", capas: ["jarvis"],
    desc: "Lo que suena en la escucha pasiva, mezclado en la llamada." },
  { id: "wabridge", zona: "caja", c: "whatsapp", nombre: "WhatsApp", tech: "puente", capas: ["jarvis"],
    desc: "Lee y envía; el texto no sale de caja. Las notas de voz las transcribe jacobo." },
  { id: "chat", zona: "caja", nombre: "Chat escrito", tech: "Claude Code sin terminal", capas: ["jarvis", "ia"],
    desc: "El chat de la vista pensado por Claude Code, con solo el MCP de Jarvis. Codex de respaldo." },
  { id: "router", zona: "caja", nombre: "Router", tech: "Haiku elige la ruta", capas: ["jarvis", "ia"],
    desc: "Decide si una petición la contesta el Qwen de jacobo o la hace Opus de jefe con la cuadrilla." },
  { id: "misiones", zona: "caja", nombre: "Misiones", tech: "objetivos abiertos", capas: ["jarvis"],
    desc: "Lo que Jarvis persigue solo durante horas o días, pensando con Qwen." },
  { id: "moodlemcp", zona: "caja", c: "moodle-mcp", nombre: "Moodle MCP", tech: "moodle-mcp", capas: ["la", "jarvis"],
    desc: "Notas y materiales de la uni para Jarvis." },
  { id: "n8n", zona: "caja", c: "n8n", nombre: "n8n", tech: "automatización", capas: ["homelab"],
    desc: "Observa y avisa; no decide. Su volumen sin su .env no restaura nada." },
  { id: "dns", zona: "caja", c: "nombres-dns", nombre: "DNS", tech: "CoreDNS · home.arpa", capas: ["homelab"],
    desc: "Los nombres de casa (pelis/, grafana/, cartelera/…), con split DNS." },
  { id: "proxy", zona: "caja", c: "nombres-web", nombre: "Proxy", tech: "nginx", capas: ["homelab"],
    desc: "Lleva cada nombre de casa a su servicio, también a los de jacobo." },
  { id: "pelispuente", zona: "caja", c: "pelis-puente", nombre: "Puente pelis", tech: "puertos a jacobo", capas: ["homelab"],
    desc: "Por aquí habla el backend con Sonarr, Radarr y Jellyfin desde que la pila vive en jacobo." },
  { id: "go2rtc", zona: "caja", c: "go2rtc", nombre: "Cámaras", tech: "go2rtc", capas: ["homelab", "jarvis"],
    desc: "Los flujos de las cámaras para la vista y para Jarvis." },
  { id: "prometheus", zona: "caja", c: "prometheus", nombre: "Prometheus", tech: "mide caja y jacobo", capas: ["homelab"],
    desc: "La fuente de esta constelación: cAdvisor, node-exporter y la P100 de las dos máquinas." },
  { id: "grafana", zona: "caja", c: "grafana", nombre: "Grafana", tech: "un dashboard", capas: ["homelab"],
    desc: "Las dos máquinas en un solo dashboard, con alertas." },
  { id: "mariadb", zona: "caja", c: "mariadb", nombre: "MariaDB", tech: "recorder de HA", capas: ["homelab"],
    desc: "El historial de Home Assistant." },
  { id: "pcctl", zona: "caja", nombre: "pc.sh", tech: "systemd", capas: ["homelab", "la"],
    desc: "Encender (WoL), relanzar, suspender y apagar el PC." },
  { id: "vigias", zona: "caja", nombre: "Vigías", tech: "espejo · canario", capas: ["jarvis", "homelab"],
    desc: "El vigilante de servicios, el espejo de parches y el canario que apaga lo que falla." },
  { id: "resguardo", zona: "caja", nombre: "Resguardo", tech: "copia cifrada diaria", capas: ["homelab"],
    desc: "Los .env y el inventario, cifrados cada día, para poder reconstruir la casa." },
  { id: "airvault", zona: "caja", c: "airvault", nombre: "AirVault", tech: "copias del iPhone", capas: ["homelab"],
    desc: "Las copias del iPhone." },
  { id: "minecraft", zona: "caja", c: "minecraft", nombre: "Minecraft", tech: "servidor", capas: ["homelab"],
    desc: "El servidor de Minecraft." },

  // jacobo
  { id: "qwen", zona: "jacobo", c: "qwen", nombre: "Qwen · P100", tech: "Qwen3.8-27B · tres ranuras", capas: ["ia", "jarvis"],
    desc: "El modelo de casa: el chat «Jacobo», las misiones, el taller, la cuadrilla y los resúmenes. Ve fotos." },
  { id: "cuadrilla", zona: "jacobo", nombre: "Cuadrilla", tech: "ranuras de Qwen", capas: ["ia"],
    desc: "Programadores Qwen a los que Claude encarga trabajo mecánico y bien delimitado." },
  { id: "veloz", zona: "jacobo", c: "veloz", nombre: "Oído veloz", tech: "Parakeet + Smart Turn", capas: ["jarvis", "ia"],
    desc: "Lo que oye la llamada: transcribe y sabe cuándo has terminado de hablar." },
  { id: "oido", zona: "jacobo", c: "oido", nombre: "Oído", tech: "Whisper en GPU", capas: ["jarvis", "ia"],
    desc: "La reserva del oído veloz, el navegador y las notas de voz de WhatsApp." },
  { id: "voz", zona: "jacobo", c: "voz", nombre: "Voz", tech: "Piper · voz propia", capas: ["jarvis", "ia"],
    desc: "La voz de Jarvis entrenada en casa: la principal del teléfono y la del pódcast." },
  { id: "huella", zona: "jacobo", c: "huella", nombre: "Huella", tech: "huella de voz", capas: ["jarvis", "ia"], marca: "pendiente",
    desc: "Que en el coche solo despierte a Jarvis tu voz. Corre, sin enganchar a la llamada." },
  { id: "vision", zona: "jacobo", c: "vision", nombre: "Visión", tech: "Gemma en la RX 580", capas: ["ia", "jarvis"],
    desc: "Describe fotos para la crónica y el buscador." },
  { id: "vida", zona: "jacobo", c: "vida", nombre: "Vida", tech: "buscador · SQLite", capas: ["jarvis", "la"],
    desc: "El índice de WhatsApp, correo, citas e ideas, y el catálogo de archivos." },
  { id: "cerebro", zona: "jacobo", c: "cerebro", nombre: "Cerebro", tech: "bóveda de Obsidian", capas: ["jarvis", "ia"],
    desc: "El catálogo enlazado por entidades, que se copia al PC." },
  { id: "taller", zona: "jacobo", c: "taller", nombre: "Taller", tech: "Qwen sin descanso", capas: ["ia"],
    desc: "Revisa commits, escribe tests y prueba núcleos contra el examen." },
  { id: "frigate", zona: "jacobo", c: "frigate-mando", nombre: "Frigate", tech: "bajo demanda", capas: ["homelab", "jarvis"],
    desc: "Detecciones de las cámaras. Apagado salvo que le pidas «cuando veas…»." },
  { id: "jellyfin", zona: "jacobo", c: "jellyfin", nombre: "Jellyfin", tech: "transcodifica en GPU", capas: ["homelab"],
    desc: "Pelis y series, turnándose la P100 con Qwen." },
  { id: "cartelera", zona: "jacobo", c: "cartelera", nombre: "Cartelera", tech: "perfiles tipo Netflix", capas: ["homelab"],
    desc: "El recomendador: portada cada 3 h y descargas a Radarr y Sonarr." },
  { id: "radarr", zona: "jacobo", c: "radarr", nombre: "Radarr", tech: "películas", capas: ["homelab"], desc: "Pide y ordena películas." },
  { id: "sonarr", zona: "jacobo", c: "sonarr", nombre: "Sonarr", tech: "series", capas: ["homelab"], desc: "Pide y ordena series, por temporadas o capítulos." },
  { id: "prowlarr", zona: "jacobo", c: "prowlarr", nombre: "Prowlarr", tech: "indexadores", capas: ["homelab"], desc: "Los indexadores de Radarr y Sonarr." },
  { id: "qbittorrent", zona: "jacobo", c: "qbittorrent", nombre: "qBittorrent", tech: "descargas", capas: ["homelab"], desc: "Las descargas." },
  { id: "bazarr", zona: "jacobo", c: "bazarr", nombre: "Bazarr", tech: "subtítulos", capas: ["homelab"], desc: "Subtítulos en español." },
  { id: "noche", zona: "jacobo", nombre: "jacobo de noche", tech: "apagado + rtcwake", capas: ["homelab"], marca: "parado",
    desc: "Se apaga de madrugada y se despierta solo. En pausa mientras duran los trabajos largos." },

  // HA Green
  { id: "ha", zona: "green", nombre: "Home Assistant", tech: "HA OS", capas: ["homelab", "la", "jarvis"],
    desc: "La casa: el backend le pregunta y le manda; HA empuja la presencia y el catálogo." },
  { id: "kuma", zona: "green", nombre: "Uptime Kuma", tech: "complemento", capas: ["homelab"],
    desc: "Avisa por Telegram al tercer fallo seguido." },
  { id: "addonla", zona: "green", nombre: "Backend viejo", tech: "add-on parado", capas: ["homelab", "la"], marca: "parado",
    desc: "El camino de vuelta. Nunca encenderlo con el de caja: serían dos backends contra el mismo Supabase." },

  // PC
  { id: "claudecode", zona: "pc", nombre: "Claude Code", tech: "estilo JARVIS", capas: ["ia", "jarvis"],
    desc: "Jarvis en el PC, con el personaje y su arsenal." },
  { id: "jarvispc", zona: "pc", nombre: "MCP del PC", tech: "ojos y manos", capas: ["jarvis"],
    desc: "Pantalla, ventanas, aplicaciones, teclado y ratón, pizarras." },
  { id: "escritorio", zona: "pc", nombre: "Jarvis de escritorio", tech: "reactor · Ctrl + Alt", capas: ["jarvis"],
    desc: "Oye con jacobo, piensa en el backend y habla por los altavoces." },
  { id: "agentepc", zona: "pc", nombre: "Agente PC", tech: "Playwright", capas: ["la"],
    desc: "El agente efímero de Windows que el backend relanza por caja." },
  { id: "sunshine", zona: "pc", nombre: "Sunshine", tech: "juego en streaming", capas: ["homelab"],
    desc: "El PC en la tele por Moonlight." },
  { id: "opencode", zona: "pc", nombre: "opencode", tech: "contra Qwen", capas: ["ia"],
    desc: "Programa con el Qwen de jacobo: en el PC no corre ningún modelo." },
  { id: "nmmo", zona: "pc", nombre: "nmmo-societies", tech: "RL en la RTX", capas: ["ia"],
    desc: "Los entrenamientos de la uni: la única IA que corre en el PC." },

  // Aparatos y red
  { id: "iphone", zona: "disp", nombre: "iPhone", tech: "Siri · atajos", capas: ["jarvis", "la"],
    desc: "Llamar a Jarvis, Telegram, el dashboard y el envío de la salud." },
  { id: "watch", zona: "disp", nombre: "Apple Watch", tech: "salud", capas: ["la"],
    desc: "Las métricas de salud, por Health Auto Export." },
  { id: "tele", zona: "disp", nombre: "Teles", tech: "Moonfin · Moonlight", capas: ["homelab"],
    desc: "Jellyfin con perfiles y el PC en streaming." },
  { id: "echo", zona: "disp", nombre: "Echo", tech: "Alexa", capas: ["jarvis", "homelab"],
    desc: "Jarvis habla en casa a través de Home Assistant." },
  { id: "camaras", zona: "disp", nombre: "Cámaras", tech: "tres exteriores", capas: ["homelab", "jarvis"],
    desc: "Las ve go2rtc y las analiza Frigate." },
  { id: "red", zona: "disp", nombre: "Red", tech: "routers · Tailscale", capas: ["homelab"],
    desc: "La LAN y Tailscale, que une caja, jacobo y el móvil." },
];

// vivo: camino crítico (se anima siempre). La salud y la actividad las pone lo vivo.
export const ENLACES = [
  // La llamada
  { de: "iphone", a: "o2", et: "llamada", capa: "jarvis", vivo: true },
  { de: "o2", a: "drachtio", et: "SIP", capa: "jarvis", vivo: true },
  { de: "drachtio", a: "freeswitch", capa: "jarvis", vivo: true },
  { de: "freeswitch", a: "voiceapp", capa: "jarvis", vivo: true },
  { de: "voiceapp", a: "veloz", et: "oye", capa: "jarvis", vivo: true },
  { de: "voiceapp", a: "oido", et: "reserva", capa: "jarvis" },
  { de: "voiceapp", a: "backend", et: "piensa", capa: "jarvis", vivo: true },
  { de: "voiceapp", a: "voz", et: "habla", capa: "jarvis", vivo: true },
  { de: "voiceapp", a: "fish", et: "reserva", capa: "jarvis" },
  { de: "voiceapp", a: "azure", et: "terceros", capa: "jarvis" },
  { de: "voiceapp", a: "anthropic", et: "terceros", capa: "ia" },
  { de: "musica", a: "freeswitch", et: "música", capa: "jarvis" },
  { de: "musica", a: "spotify", capa: "jarvis" },
  // El cerebro
  { de: "backend", a: "openai", et: "GPT-6 Luna", capa: "ia", vivo: true },
  { de: "backend", a: "supabase", capa: "la", vivo: true },
  { de: "backend", a: "qwen", et: "Jacobo", capa: "ia" },
  { de: "misiones", a: "qwen", capa: "ia" },
  { de: "router", a: "anthropic", et: "Haiku · Opus", capa: "ia" },
  { de: "router", a: "qwen", capa: "ia" },
  { de: "chat", a: "anthropic", capa: "ia" },
  { de: "chat", a: "backend", et: "MCP", capa: "jarvis" },
  { de: "chat", a: "codex", et: "respaldo", capa: "ia" },
  { de: "codex", a: "openai", capa: "ia" },
  { de: "taller", a: "qwen", capa: "ia" },
  { de: "cerebro", a: "qwen", capa: "ia" },
  { de: "cuadrilla", a: "qwen", capa: "ia" },
  { de: "backend", a: "vision", et: "fotos", capa: "ia" },
  { de: "backend", a: "vida", capa: "jarvis" },
  // Life Assistant
  { de: "iphone", a: "vercel", et: "dashboard", capa: "la" },
  { de: "vercel", a: "cloudflare", et: "API", capa: "la", vivo: true },
  { de: "vercel", a: "elevenlabs", et: "Scribe", capa: "ia" },
  { de: "cloudflare", a: "cloudflared", capa: "homelab", vivo: true },
  { de: "cloudflared", a: "backend", capa: "homelab", vivo: true },
  { de: "watch", a: "iphone", capa: "la" },
  { de: "iphone", a: "cloudflare", et: "salud", capa: "la" },
  { de: "backend", a: "graph", capa: "la" },
  { de: "backend", a: "maps", capa: "la" },
  { de: "backend", a: "meteo", capa: "la" },
  { de: "backend", a: "finanzas", capa: "la" },
  { de: "backend", a: "moodlemcp", capa: "la" },
  { de: "moodlemcp", a: "moodle", capa: "la" },
  { de: "github", a: "cloudflare", et: "avisos", capa: "la" },
  // Los canales
  { de: "backend", a: "telegram", capa: "jarvis" },
  { de: "wabridge", a: "whatsappnet", capa: "jarvis" },
  { de: "wabridge", a: "backend", capa: "jarvis" },
  { de: "wabridge", a: "oido", et: "notas de voz", capa: "jarvis" },
  { de: "escritorio", a: "backend", capa: "jarvis" },
  { de: "escritorio", a: "oido", capa: "jarvis" },
  { de: "claudecode", a: "jarvispc", capa: "jarvis" },
  { de: "claudecode", a: "anthropic", capa: "ia" },
  { de: "claudecode", a: "cuadrilla", et: "encargos", capa: "ia" },
  { de: "opencode", a: "qwen", capa: "ia" },
  // La casa
  { de: "backend", a: "ha", et: "REST", capa: "homelab", vivo: true },
  { de: "ha", a: "mariadb", et: "recorder", capa: "homelab" },
  { de: "ha", a: "echo", capa: "homelab" },
  { de: "kuma", a: "telegram", et: "alertas", capa: "homelab" },
  { de: "backend", a: "pcctl", capa: "homelab" },
  { de: "pcctl", a: "agentepc", et: "WoL", capa: "homelab" },
  { de: "backend", a: "go2rtc", capa: "jarvis" },
  { de: "go2rtc", a: "camaras", capa: "homelab" },
  { de: "backend", a: "frigate", capa: "jarvis" },
  { de: "frigate", a: "camaras", capa: "homelab" },
  { de: "n8n", a: "backend", capa: "homelab" },
  { de: "iphone", a: "airvault", et: "copias", capa: "homelab" },
  { de: "noche", a: "backend", capa: "homelab" },
  // Las pelis
  { de: "backend", a: "pelispuente", et: "pelis", capa: "homelab" },
  { de: "pelispuente", a: "sonarr", capa: "homelab" },
  { de: "pelispuente", a: "radarr", capa: "homelab" },
  { de: "proxy", a: "jellyfin", capa: "homelab" },
  { de: "proxy", a: "cartelera", capa: "homelab" },
  { de: "cartelera", a: "jellyfin", capa: "homelab" },
  { de: "cartelera", a: "radarr", capa: "homelab" },
  { de: "cartelera", a: "sonarr", capa: "homelab" },
  { de: "radarr", a: "prowlarr", capa: "homelab" },
  { de: "sonarr", a: "prowlarr", capa: "homelab" },
  { de: "radarr", a: "qbittorrent", capa: "homelab" },
  { de: "sonarr", a: "qbittorrent", capa: "homelab" },
  { de: "bazarr", a: "radarr", capa: "homelab" },
  { de: "bazarr", a: "sonarr", capa: "homelab" },
  { de: "jellyfin", a: "tele", capa: "homelab" },
  { de: "sunshine", a: "tele", et: "Moonlight", capa: "homelab" },
  // Lo que mira
  { de: "grafana", a: "prometheus", capa: "homelab" },
  { de: "vigias", a: "backend", capa: "jarvis" },
  { de: "red", a: "dns", capa: "homelab" },
];

// ── La maqueta ──

export const GEOM = { W: 196, H: 60, GAP: 14, PAD: 16, CAB: 64, SEP: 48 };

function tamZona(cols, n) {
  const { W, H, GAP, PAD, CAB } = GEOM;
  const filas = Math.max(1, Math.ceil(n / cols));
  return { w: cols * W + (cols - 1) * GAP + PAD * 2, h: CAB + filas * H + (filas - 1) * GAP + PAD };
}

/** Funde el inventario con lo vivo y coloca cada zona y cada tarjeta.
 *  Devuelve {zonas, nodos, porId, nodoDeVivo, nucleos, tunel, ancho, alto}. */
export function maquetar(vivos) {
  const porVivo = {};
  for (const s of vivos?.servicios || []) porVivo[s.id] = s;
  const nucleos = {};
  for (const n of vivos?.nucleos || []) nucleos[n.id] = n;

  const usados = new Set();
  const servicios = SERVICIOS.map(s => {
    const vivo = s.c ? porVivo[`${s.zona}/${s.c}`] || null : null;
    if (vivo) usados.add(vivo.id);
    return { ...s, vivo };
  });
  const zonasIds = new Set(ZONAS.map(z => z.id));
  for (const v of vivos?.servicios || []) {
    if (usados.has(v.id) || !zonasIds.has(v.maquina)) continue;
    servicios.push({
      id: v.id, zona: v.maquina, nombre: v.nombre, tech: "contenedor sin ficha",
      capas: [CAPA_DE_GRUPO[v.grupo] || "homelab"], descubierto: true, vivo: v,
      desc: `Corre en ${v.maquina} y Prometheus lo ve, pero no está en el inventario del mapa (src/lib/constelacion.js).`,
    });
  }

  const { W, H, GAP, PAD, CAB, SEP } = GEOM;
  const deZona = {};
  for (const s of servicios) (deZona[s.zona] ||= []).push(s);
  const zonas = {};
  for (const z of ZONAS) zonas[z.id] = { ...z, ...tamZona(z.cols, (deZona[z.id] || []).length) };

  const filaY = [0];
  filaY[1] = Math.max(...ZONAS.filter(z => z.fila === 0).map(z => zonas[z.id].h)) + SEP;
  const colocada = id => {
    const z = zonas[id];
    if (z.y !== undefined) return z;
    if (z.fila !== undefined) z.y = filaY[z.fila];
    else if (z.bajo) { const b = colocada(z.bajo); z.y = b.y + b.h + SEP; }
    else if (z.junto) { const j = colocada(z.junto); z.y = j.y; z.x = j.x + j.w + 40; }
    return z;
  };
  ZONAS.forEach(z => colocada(z.id));

  const nodos = [];
  for (const z of ZONAS) {
    (deZona[z.id] || []).forEach((s, i) => {
      nodos.push({ ...s, w: W, h: H,
        x: zonas[z.id].x + PAD + (i % z.cols) * (W + GAP),
        y: zonas[z.id].y + CAB + Math.floor(i / z.cols) * (H + GAP) });
    });
  }
  const porId = Object.fromEntries(nodos.map(n => [n.id, n]));
  const nodoDeVivo = {};
  for (const n of nodos) if (n.vivo) nodoDeVivo[n.vivo.id] = n.id;

  const lista = Object.values(zonas);
  return {
    zonas: lista, nodos, porId, nodoDeVivo, nucleos,
    tunel: (vivos?.enlaces || []).find(e => e.tipo === "tunel") || null,
    enlaces: ENLACES.filter(e => porId[e.de] && porId[e.a]),
    ancho: Math.max(...lista.map(z => z.x + z.w)),
    alto: Math.max(...lista.map(z => z.y + z.h)),
  };
}

// ── Trazos ──

const r1 = v => Math.round(v * 10) / 10;

// Dónde corta la recta entre dos centros el borde del rectángulo `a`, y por qué lado sale.
function corte(a, b) {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2;
  const dx = b.x + b.w / 2 - ax, dy = b.y + b.h / 2 - ay;
  if (!dx && !dy) return { x: ax, y: ay, nx: 0, ny: 1 };
  if (Math.abs(dx) / (a.w / 2) > Math.abs(dy) / (a.h / 2)) {
    const s = Math.sign(dx);
    return { x: ax + s * a.w / 2, y: ay + dy * (a.w / 2) / Math.abs(dx), nx: s, ny: 0 };
  }
  const s = Math.sign(dy);
  return { x: ax + dx * (a.h / 2) / Math.abs(dy), y: ay + s * a.h / 2, nx: 0, ny: s };
}

/** La curva de un enlace: sale del borde de una tarjeta que mira a la otra y entra por el de
 *  la otra. Devuelve el trazo SVG y el punto medio, donde va su etiqueta. */
export function trazoFlotante(a, b) {
  if (!a || !b) return { d: "", mx: 0, my: 0 };
  const s = corte(a, b), t = corte(b, a);
  const k = Math.max(30, Math.hypot(t.x - s.x, t.y - s.y) * 0.3);
  const c1 = { x: s.x + s.nx * k, y: s.y + s.ny * k }, c2 = { x: t.x + t.nx * k, y: t.y + t.ny * k };
  const mx = 0.125 * s.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * t.x;
  const my = 0.125 * s.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * t.y;
  return { d: `M${r1(s.x)},${r1(s.y)} C${r1(c1.x)},${r1(c1.y)} ${r1(c2.x)},${r1(c2.y)} ${r1(t.x)},${r1(t.y)}`, mx: r1(mx), my: r1(my) };
}

/** El túnel de Tailscale: del borde derecho de caja al izquierdo de jacobo, a la altura de
 *  sus cabeceras. */
export function trazoTunel(caja, jacobo) {
  if (!caja || !jacobo) return { d: "", mx: 0, my: 0 };
  const sx = caja.x + caja.w, tx = jacobo.x, y1 = caja.y + 30, y2 = jacobo.y + 30;
  const k = (tx - sx) * 0.45;
  return { d: `M${sx},${y1} C${sx + k},${y1} ${tx - k},${y2} ${tx},${y2}`, mx: (sx + tx) / 2, my: (y1 + y2) / 2 };
}

/** El ritmo de un enlace: los críticos siempre se mueven; los demás, según la actividad de
 *  sus extremos vivos. null = quieto. Duración en segundos de una vuelta de los guiones. */
export function ritmoEnlace(enlace, a, b) {
  const act = Math.max(a?.vivo?.actividad || 0, b?.vivo?.actividad || 0);
  if (act >= 0.05) return Math.max(0.5, Math.round(duracionPulso(act) * 50) / 100);
  return enlace.vivo ? 1.2 : null;
}

/** Lo que pasa por un enlace con un extremo caído no fluye: se pinta roto. */
export function enlaceRoto(a, b) {
  return a?.vivo?.estado === "caido" || b?.vivo?.estado === "caido";
}

/** Los ids que tocan a `id` por algún enlace, él incluido. */
export function vecinos(enlaces, id) {
  const s = new Set([id]);
  for (const e of enlaces) { if (e.de === id) s.add(e.a); if (e.a === id) s.add(e.de); }
  return s;
}

/** Qué tarjetas se ven con estas capas y esta búsqueda (en nombre, tecnología o descripción). */
export function filtrar(nodos, capas, texto) {
  const q = String(texto || "").trim().toLowerCase();
  return new Set(nodos.filter(n => n.capas.some(c => capas.has(c))
    && (!q || `${n.nombre} ${n.tech} ${n.desc}`.toLowerCase().includes(q))).map(n => n.id));
}

/** Escala y desplazamiento para que un lienzo de ancho × alto quepa en la vista. */
export function encaje(ancho, alto, vistaW, vistaH, margen = 40) {
  if (!vistaW || !vistaH || !ancho || !alto) return { x: 0, y: 0, k: 0.5 };
  const k = Math.min(1.4, Math.max(0.15, Math.min((vistaW - 2 * margen) / ancho, (vistaH - 2 * margen) / alto)));
  return { x: (vistaW - ancho * k) / 2, y: (vistaH - alto * k) / 2, k };
}

/** Zoom alrededor de un punto de la vista (la rueda del ratón o los botones). */
export function ampliar(vista, factor, px, py) {
  const k = Math.min(2.5, Math.max(0.15, vista.k * factor));
  const f = k / vista.k;
  return { k, x: px - (px - vista.x) * f, y: py - (py - vista.y) * f };
}

// ── Cómo se dice ──

/** Lo que tarda una vuelta del pulso (s): cuanto más actividad, más deprisa. */
export function duracionPulso(actividad) {
  const a = Math.min(1, Math.max(0, Number(actividad) || 0));
  return Math.round((4.2 - 3.4 * a) * 100) / 100;
}

const decimal = (x, d = 1) => x.toLocaleString("es-ES", { maximumFractionDigits: d, minimumFractionDigits: 0 });

export function bytes(n) {
  const x = Number(n);
  if (!Number.isFinite(x) || x < 0) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0, v = x;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${decimal(v, v < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}

export function porcentaje(r) {
  const x = Number(r);
  return r == null || !Number.isFinite(x) ? "—" : `${decimal(x * 100, 0)} %`;
}

export function duracion(seg) {
  const s = Number(seg);
  if (seg == null || !Number.isFinite(s) || s < 0) return "—";
  if (s < 90) return `${Math.round(s)} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  if (s < 172800) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} días`;
}

/** La línea de una máquina en su cabecera: «CPU 13 % · 52 °C · mem 30 %». */
export function lineaNucleo(n) {
  if (!n) return "";
  const m = n.metricas || {};
  const partes = [];
  if (m.cpu != null) partes.push(`CPU ${porcentaje(m.cpu)}`);
  if (m.temperatura != null) partes.push(`${decimal(m.temperatura, 0)} °C`);
  if (m.memoria != null) partes.push(`mem ${porcentaje(m.memoria)}`);
  return partes.join(" · ") || TEXTO_ESTADO[n.estado] || "";
}

/** La línea de una tarjeta viva: «2 % · 120 MB» (CPU de un núcleo y memoria). */
export function lineaServicio(v) {
  if (!v) return "";
  if (v.estado !== "arriba" && v.estado !== "degradado") return TEXTO_ESTADO[v.estado] || "";
  const m = v.metricas || {};
  const partes = [];
  if (m.gpu_uso != null) partes.push(`GPU ${porcentaje(m.gpu_uso)}`);
  else if (m.cpu != null) partes.push(m.cpu > 0 && m.cpu < 0.01 ? "<1 %" : `${decimal(m.cpu * 100, 0)} %`);
  if (m.memoria_bytes != null) partes.push(bytes(m.memoria_bytes));
  return partes.join(" · ");
}

/** Las líneas de la ficha de un nodo vivo: [etiqueta, valor], solo las que tienen dato. */
export function fichaDe(nodo) {
  if (!nodo) return [];
  const m = nodo.metricas || {};
  const lineas = [["Estado", TEXTO_ESTADO[nodo.estado] || nodo.estado]];
  const poner = (etiqueta, valor, fmt) => {
    if (valor !== null && valor !== undefined) lineas.push([etiqueta, fmt(valor)]);
  };
  // Máquina
  poner("CPU", m.cpu != null && !nodo.maquina ? m.cpu : null, porcentaje);
  poner("Memoria", m.memoria, porcentaje);
  poner("Temperatura", m.temperatura, t => `${decimal(t, 0)} °C`);
  poner("Carga", m.carga, c => decimal(c, 2));
  poner("Red", m.red_bps, b => `${bytes(b)}/s`);
  // Servicio
  poner("CPU", nodo.maquina ? m.cpu : null, c => (c > 0 && c < 0.01 ? "<1 % de un núcleo" : `${decimal(c * 100, 1)} % de un núcleo`));
  poner("Memoria", m.memoria_bytes, bytes);
  poner("En marcha", m.activo_s, duracion);
  poner("Healthcheck", m.salud, s => (s === "sana" ? "Sano" : "Falla"));
  poner("GPU", m.gpu_uso, porcentaje);
  poner("Potencia", m.gpu_watios, w => `${decimal(w, 0)} W${m.gpu_limite_watios ? ` de ${m.gpu_limite_watios}` : ""}`);
  poner("GPU temp.", m.gpu_temperatura, t => `${decimal(t, 0)} °C`);
  poner("VRAM", m.gpu_memoria, porcentaje);
  poner("Turnos de llamada", m.turnos, t => String(t));
  return lineas;
}

/** «39 en pie · 2 con fallos · 1 caído». */
export function resumenTexto(resumen) {
  if (!resumen) return "";
  const partes = [];
  if (resumen.arriba) partes.push(`${resumen.arriba} en pie`);
  if (resumen.degradado) partes.push(`${resumen.degradado} con fallos`);
  if (resumen.caido) partes.push(`${resumen.caido} ${resumen.caido === 1 ? "caído" : "caídos"}`);
  if (resumen.dormido) partes.push(`${resumen.dormido} durmiendo`);
  if (resumen.sin_datos) partes.push(`${resumen.sin_datos} sin señal`);
  return partes.join(" · ");
}

/** Lo que más importa ahora: lo caído y lo degradado, peor primero, con el id que se elige
 *  en el mapa (la tarjeta, o `nucleo:<máquina>` para una máquina). */
export function alertas(vivos, nodoDeVivo = {}) {
  const peso = { caido: 0, degradado: 1 };
  const nucleos = (vivos?.nucleos || []).map(n => ({ ...n, elegir: `nucleo:${n.id}` }));
  const servicios = (vivos?.servicios || []).map(s => ({ ...s, elegir: nodoDeVivo[s.id] || s.id }));
  return [...nucleos, ...servicios]
    .filter(n => n.estado in peso)
    .sort((a, b) => (peso[a.estado] - peso[b.estado]) || a.nombre.localeCompare(b.nombre, "es"));
}
