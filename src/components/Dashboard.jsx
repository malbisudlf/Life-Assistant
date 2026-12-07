import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from "react";
import {
  isToday, isFuture, isPast, isActive, isoHoy, daysUntil, formatTime, formatUpcomingTime,
  eventoDelDetalle,
  urgencyColor, formatShortDate, DAYS_ES, MONTHS_ES, isoToDdMmYyyy,
  hoursToHM, sleepHours, findMetric,
  mantenimientoEstimado, metricasMuertas, fechaCambioSugerida,
  mediaReciente, refHrv,
  valorDelDia, filasDeLaSemana, mediaDeLaSemana, cambioSemanal, desgloseMedible,
  weatherFromCode, weekdayShort,
  healthConclusions, healthOverall, healthCorrelations, healthCoverageDays,
  wellnessBreakdown, scoreFromBreakdown, wellnessBaselines,
  wellnessHistory, seriesTrend, trendDirection,
  relojCobertura, relojRachaSinReloj, relojPuesto,
  formatMoney, clothingTotals, CLOTHING_CURRENCIES,
  formatoEuros, formatoPorcentaje, formatoRentabilidad, mezclaCartera, variacionCartera,
  repartoPatrimonio,
  RANGOS_CARTERA, rangosDisponibles, recortarSerie, repartoRango, mayorCaida, distanciaMaximo,
  tramosRelleno, escalaGrafica,
  alarmaCuandoTexto, alarmaEstadoTexto, alarmaSonando, alarmaRepeticionTexto, alarmaDormirDiaTexto,
  revisionDeUrl, DIAS_SEMANA,
  agruparParteNoche, fraseParteNoche, motivoNoResponder,
  hostStreaming, rescateNotaDeVoz, textoErrorMicro, permisoNotificaciones,
  cierreDeJob, textoEstadoCaja, agenteSinArrancar, AGENTE_ARRANQUE_MAX_MS,
  jarvisHistorial, jarvisEtiquetaAccion, jarvisMotivoError,
  elegirVozEspanola, textoHablable, esFinDeLlamada, JARVIS_SILENCIO_MS,
  esConfirmacionHablada, esNegacionHablada,
  fusionarConfigWidgets,
  tramo, TRAMOS_SUENO, TRAMOS_BIENESTAR, TRAMOS_PASOS, sleepHistory, desgloseNoche,
  rejillaCalendario, estadoCelda, fechaLargaCorta, fechaDiaMes, rachaSueno, rachaPasos,
  colorTipoEvento,
} from "../lib/helpers";
import { agruparLibros, terminadosEnAnio, fechaLibro, textoDuracion, puedeBuscar } from "../lib/libros";
import {
  proximoCompromiso, cuentaAtras, faltaPara, textoHueco, faseSalida, esUbicacionOnline,
  recordarModo, modoPara, textoErrorRuta, VENTANA_SALIDA_MIN, HORIZONTE_DIAS,
  formularioDesdeEvento, cuerpoEvento,
} from "../lib/agenda";
import {
  construirLineaTiempo, textoEstadoCarril, etiquetaDia, desplazarDia, fechaLocalISO,
  posicionAhora, diaTrasCambioDeHoy,
  FUENTE_OK, FUENTE_CARGANDO, FUENTE_ERROR, FUENTE_PARCIAL,
} from "../lib/lineaTiempo";
import { partirEventosSse, trocearParaVoz, textoParaVoz, llamadaEntranteDeUrl, avisoDeLlamadaDeUrl, tipoDeLlamadaDeUrl, nocheDeLlamadaDeUrl, aperturaDeLlamada, pareceEco, historialTrasCorte, sinMarcaVieja } from "../lib/voz";
import { escucharConScribe } from "../lib/vozScribe";
import { escucharConOido, urlDelOido } from "../lib/vozOido";
import { abrirVozEleven } from "../lib/vozEleven";
import { abrirVozAzure } from "../lib/vozAzure";
import { vigilarInterrupcion } from "../lib/vozMicro";
import { textoErrorApi, detalleDeError, mensajeErrorLogin, leerCalendario, borradoConfirmado, leerEscritura, SIN_CONEXION } from "../lib/respuestas";
import { API, authHeaders, jsonHeaders, apiFetch } from "../lib/api";
import { comoBoton } from "../lib/teclado";
// `src/lib/dev.js` NO se importa aquí de forma estática, aunque el panel ⚙ use su
// `resumenEstado`: un import estático metía el módulo entero —casi todo lógica de la zona
// dev— en el chunk principal, y lo pagaba cada carga del dashboard. Se pide al abrir ⚙
// (ver `cargarResumenEstado`) y comparte chunk con la zona dev.
import {
  IDEAS_VISIBLES, filtrarIdeas, coincideEnTitulo, etiquetasConCuenta, tramosCoincidencia,
  agruparParecidas, parecidaA, haceCuanto, fechaLarga, fechaCorta,
} from "../lib/ideas";
import {
  accionAlTocar, iconoDominio, textoEstado, estadoActivo, estadoFicha, ordenVigentePorEntidad,
  ordenEfectiva, intervaloRefrescoCasa, textoFuenteCasa, textoPresencia,
  favoritosEfectivos, filtrarCatalogo, escenasYScripts, ACCIONES_POR_DOMINIO, dominioDe,
  etiquetaAccion, tonoFase, acuseActivar, CASA_MAX_FAVORITOS,
} from "../lib/casa";
import { momentoDelDia, destinoDeWidget } from "../lib/momento";
import { lugarDePresencia, ordenarPorLugar, reordenaEn, NOMBRES_LUGAR, notaPresenciaAhora } from "../lib/lugares";
import { leerEstadoSistema } from "../lib/estadoSistema";
import { detalleAsignatura, ordenarAsignaturas, avisoIncompleto, notaUni } from "../lib/uni";

// La zona dev son miles de líneas que casi nunca se abren: va en su propio chunk y se
// descarga al pulsar 🛠, no en cada carga del dashboard en el móvil. Si la descarga
// falla, lo normal es un despliegue con la pestaña abierta —el chunk viejo ya no existe
// en Vercel—, así que se recarga UNA vez para traer el índice nuevo. La marca evita el
// bucle cuando lo que pasa es que no hay red, y entonces se dice en vez de romper la app.
const RECARGA_ZONA_DEV = "la_zonadev_recarga";
const ZonaDev = lazy(() =>
  import("./dev/ZonaDev").then(
    (m) => {
      try { sessionStorage.removeItem(RECARGA_ZONA_DEV); } catch { /* sin storage */ }
      return m;
    },
    () => {
      let yaRecargada = true;
      try {
        yaRecargada = sessionStorage.getItem(RECARGA_ZONA_DEV) === "1";
        sessionStorage.setItem(RECARGA_ZONA_DEV, "1");
      } catch { /* sin storage: mejor el aviso que un bucle de recargas */ }
      if (!yaRecargada) {
        window.location.reload();
        return new Promise(() => {});
      }
      return { default: ZonaDevSinCargar };
    },
  ),
);

// La vista de Jarvis a pantalla completa, igual: su propio chunk, que solo se baja al
// abrirla. Si falla la descarga no se reintenta (eso ya lo hace la zona dev con su
// recarga): se vuelve al dashboard diciéndolo, que la tarjeta de Jarvis sigue ahí.
const JarvisHUD = lazy(() =>
  import("./jarvis/JarvisHUD").catch(() => ({ default: JarvisHUDSinCargar })),
);

// Jacobo (el Qwen de casa, docs/JACOBO.md): su chat a pantalla completa, también en su
// propio chunk.
const JacoboChat = lazy(() =>
  import("./jacobo/JacoboChat").catch(() => ({ default: JarvisHUDSinCargar })),
);

// El router (docs/ROUTER.md): Haiku decide si lo hace Qwen o Opus de jefe con la
// cuadrilla. A pantalla completa y en su propio chunk, como Jacobo.
const RouterChat = lazy(() =>
  import("./router/RouterChat").catch(() => ({ default: JarvisHUDSinCargar })),
);

function JarvisHUDSinCargar({ onSalir }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 95, display: "grid", placeItems: "center", background: "#02060b", color: "#9fdcef", padding: 24, textAlign: "center" }}>
      <div>
        <p>No se ha podido cargar la vista de Jarvis. ¿Hay conexión?</p>
        <button onClick={onSalir} style={{ marginTop: 12 }}>Volver al dashboard</button>
      </div>
    </div>
  );
}

function ZonaDevSinCargar({ onSalir }) {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "var(--bg)", color: "var(--muted, #94a3b8)", padding: 24, textAlign: "center" }}>
      <div>
        <p>No se ha podido descargar la zona dev. ¿Hay conexión?</p>
        <button onClick={onSalir} style={{ marginTop: 12 }}>Volver al dashboard</button>
      </div>
    </div>
  );
}

// Sin valor por defecto a propósito: aquí había una IP de la red doméstica escrita a
// mano, en un repositorio público y contra la norma de CLAUDE.md. Sin `VITE_HA_URL` el
// enlace a Home Assistant simplemente no se ofrece (ver `haDisponible`), que es mejor
// que ofrecer uno que solo funciona en una casa concreta.
const HA_URL = (import.meta.env.VITE_HA_URL || "") +
               (import.meta.env.VITE_HA_DASHBOARD_PATH || "/lovelace/tablet");
const HA_DISPONIBLE = Boolean(import.meta.env.VITE_HA_URL);
// Marcador en el título del evento que lo convierte en "entrega" para el widget de entregas
const ENTREGAS_MARKER = import.meta.env.VITE_ENTREGAS_MARKER || "📚";
// Identificador del agente PC, el mismo que manda el heartbeat desde agent/agent.py
const AGENT_ID = import.meta.env.VITE_AGENT_ID || "pc-mikel";
// El backend tal como lo enseña la vista de Jarvis («Enlace»): solo el host.
const hostDeApi = (() => { try { return new URL(API).host; } catch { return API; } })();

// Ritmo del seguimiento de un job del agente PC.
const JOB_POLL_ACTIVO_MS = 2_000;    // modal delante: la barra de progreso va en vivo
const JOB_POLL_FONDO_MS  = 15_000;   // modal cerrado: solo hace falta para avisar al acabar
// Techo del seguimiento: el agente ignora los jobs de más de una hora (ver
// poll_pending_job en agent/agent.py), así que pasado ese punto no lo va a recoger
// nadie y seguir preguntando no aporta nada.
const JOB_POLL_MAX_MS    = 60 * 60 * 1000;
// Cada cuánto mira el modal del streaming lo que ha hecho `caja` con el PC. Es una lectura
// de un fichero local del backend, sin Supabase ni nada de pago: puede ir a este ritmo.
const PC_ESTADO_POLL_MS  = 4_000;

// Ventana del panel de patrones. Es el máximo que acepta /health/metrics: los cruces
// entre series ganan mucho con meses de respaldo — con 30 días un grupo de 3 noches
// ya cuenta como "hallazgo" y suele ser casualidad.
const HEALTH_DIAS_PATRONES = 365;
// Muestra mínima por grupo en la ventana larga. Muy por encima del 3 que usan las
// conclusiones del día a día, justamente porque aquí sí hay datos de sobra.
const HEALTH_MIN_MUESTRA_PATRONES = 10;

// /auth/login ahora exige el JWT del dashboard (ver backend/main.py): un <a href>
// directo al backend no manda cabeceras, así que se pide con fetch autenticado y se
// navega a la auth_url que devuelve — esa sí es la pantalla de consentimiento de
// Microsoft, no el JSON del backend.
async function conectarOutlook() {
  try {
    const res = await apiFetch(`${API}/auth/login`, { headers: authHeaders() });
    const data = await res.json();
    if (data.auth_url) window.open(data.auth_url, "_blank", "noopener,noreferrer");
  } catch {
    // mejor esfuerzo: si falla, el usuario puede pulsar otra vez
  }
}

// ── LOGIN SCREEN ─────────────────────────────────────────────────
function LoginScreen() {
  const [pwd, setPwd] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `@import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@300;400;500&display=swap'); *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; } input, button { outline: none !important; box-shadow: none !important; -webkit-appearance: none; }`;
    document.head.appendChild(style);
    return () => document.head.removeChild(style);
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/auth/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pwd }),
      });
      const data = await res.json();
      if (data.token) {
        localStorage.setItem("la_token", data.token);
        window.location.reload();
      } else {
        // Un 429 NO es contraseña mala: el límite es global y un tercero puede haberlo
        // agotado. Decir «incorrecta» ahí te pone a probar variantes contra un bloqueo.
        setError(mensajeErrorLogin(res.status, data, res.headers?.get?.("Retry-After")));
      }
    } catch {
      setError("Error de conexión");
    }
    setLoading(false);
  }

  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "center",
      minHeight: "100vh", background: "#0e0f11", fontFamily: "'DM Sans', sans-serif",
    }}>
      <div style={{
        background: "#161719", border: "0.5px solid rgba(255,255,255,0.07)",
        borderRadius: 16, padding: "40px 48px", width: 320,
      }}>
        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 22, color: "#e8e6e0", marginBottom: 4 }}>Life Assistant</div>
        <div style={{ fontSize: 12, color: "#7a7870", marginBottom: 32, letterSpacing: "0.05em", textTransform: "uppercase" }}>Acceso privado</div>
        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={pwd}
            onChange={e => setPwd(e.target.value)}
            placeholder="Contraseña"
            autoFocus
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="current-password"
            enterKeyHint="go"
            style={{
              width: "100%", padding: "10px 14px", background: "#1e1f22",
              border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
              color: "#e8e6e0", fontSize: 14, outline: "none",
              fontFamily: "'DM Sans', sans-serif", boxSizing: "border-box",
              WebkitAppearance: "none", boxShadow: "none",
            }}
          />
          {error && <div style={{ color: "#d4645a", fontSize: 12, marginTop: 8 }}>{error}</div>}
          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%", marginTop: 16, padding: "10px 0",
              background: "#c8a96e", border: "none", borderRadius: 8,
              color: "#0e0f11", fontSize: 14, fontWeight: 500,
              cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.7 : 1,
              fontFamily: "'DM Sans', sans-serif",
            }}
          >
            {loading ? "Verificando..." : "Entrar"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ── HELPERS DE FECHA Y SALUD ─────────────────────────────────────
// (extraídos a ../lib/helpers para poder testearlos de forma aislada)

function SleepStageTooltip({ label, color, tip, children }) {
  const [show, setShow] = useState(false);
  const [pos,  setPos]  = useState({ x: 0, y: 0 });
  const ref = useRef(null);

  useEffect(() => {
    if (!show) return;
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setShow(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [show]);

  return (
    <span ref={ref} style={{ position: "relative", cursor: "pointer" }}
      onClick={e => { e.stopPropagation(); setShow(v => !v); setPos({ x: e.clientX, y: e.clientY }); }}
    >
      {children}
      {show && (
        <div style={{
          position: "fixed", left: pos.x + 14, top: pos.y + 10,
          background: "#1a1b1e", border: "0.5px solid rgba(255,255,255,0.15)",
          borderLeft: `2px solid ${color}`,
          borderRadius: 8, padding: "10px 14px", zIndex: 2000,
          maxWidth: 260, fontSize: 12, color: "#c8c6c0", lineHeight: 1.6,
          boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
        }}>
          <div style={{ fontWeight: 600, color: "#e8e6e0", marginBottom: 4 }}>{label}</div>
          {tip}
        </div>
      )}
    </span>
  );
}

// `objetivo` dibuja una línea discontinua de referencia (p. ej. el peso al que
// quieres llegar) y entra en el rango vertical para que nunca quede fuera del
// gráfico. `relleno` añade un área bajo la curva, útil cuando la serie es el
// contenido principal del bloque y no un adorno al lado de una cifra.
// `marcar` señala puntos que hay que mirar distinto (hoy: los días puntuados sin el
// reloj puesto). Sin la marca, un día medido con la mitad de los sensores se dibuja a
// la misma altura que un día malo, y la línea cuenta una caída que no ocurrió.
function Sparkline({ data, color = "var(--accent)", height = 40, objetivo = null, relleno = false,
                     marcar = null, colorMarca = "var(--muted2)" }) {
  const pts = data.filter(d => d.value != null);
  if (pts.length < 2) return (
    <div style={{ height, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ fontSize: 11, color: "var(--muted2)" }}>—</span>
    </div>
  );
  const vals = pts.map(d => Number(d.value));
  const todos = objetivo != null ? [...vals, Number(objetivo)] : vals;
  const min = Math.min(...todos), max = Math.max(...todos), range = max - min || 1;
  const W = 200, H = height;
  const px = i => (i / (pts.length - 1)) * (W - 4) + 2;
  const py = v => H - 4 - ((v - min) / range) * (H - 8);
  const points = pts.map((d, i) => `${px(i).toFixed(1)},${py(Number(d.value)).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={height} preserveAspectRatio="none"
      style={{ display: "block" }} role="img" aria-hidden="true">
      {relleno && <polygon points={`2,${H} ${points} ${(W - 2).toFixed(1)},${H}`} fill={color} opacity="0.12" />}
      {objetivo != null && (
        <line x1="0" y1={py(Number(objetivo))} x2={W} y2={py(Number(objetivo))}
          stroke="var(--green)" strokeWidth="1" strokeDasharray="3 3" opacity="0.75" />
      )}
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      {marcar && pts.map((d, i) => marcar(d) ? (
        <circle key={i} cx={px(i)} cy={py(Number(d.value))} r="2" fill={colorMarca} opacity="0.85" />
      ) : null)}
    </svg>
  );
}

// ── TU AÑO (mapa de calor del modal de salud) ────────────────────
// Lógica pura en helpers (rejillaCalendario, estadoCelda, rachas); aquí solo se pinta.
const ANIO_MODOS     = [["bienestar", "Bienestar"], ["sueno", "Sueño"], ["pasos", "Pasos"]];
const ANIO_CORTES    = { bienestar: TRAMOS_BIENESTAR, sueno: TRAMOS_SUENO, pasos: TRAMOS_PASOS };
const ANIO_ETIQUETAS = {
  bienestar: ["Día excelente", "Buen día", "Día regular", "Día flojo"],
  sueno:     ["Excelente", "Bueno", "Regular", "Mejorable"],
  pasos:     ["10.000 o más", "8.000 o más", "6.000 o más", "menos de 6.000"],
};
const ANIO_CLAVE_MODO = "la_anio_modo";
// Geometría en unidades del viewBox: celda de 10 con 2 de separación, margen a la
// izquierda para «L X V» y arriba para los meses y la marca del cambio de aparato.
const ANIO_CELDA = 10, ANIO_PASO = 12, ANIO_X0 = 16, ANIO_Y0 = 20;
// Los colores salen de STAGE_TIPS al pintar, no aquí: STAGE_TIPS se declara más abajo en
// el fichero y leerlo al cargar el módulo reventaría (zona muerta de `const`).
const ANIO_FASES = [["deep", "Profundo"], ["rem", "REM"], ["core", "Core"], ["awake", "Despierto"]];

// Separador de miles fijo: `toLocaleString("es")` deja 6000 sin punto y 10.000 con él.
const milesAnio = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

function leerModoAnio() {
  try {
    const m = localStorage.getItem(ANIO_CLAVE_MODO);
    return ANIO_CORTES[m] ? m : "bienestar";
  } catch { return "bienestar"; }
}

function textoRachaAnio(r, neutras) {
  if (!r) return "";
  const rango = !r.maximaDesde ? ""
    : r.maximaDesde === r.maximaHasta ? ` (${fechaDiaMes(r.maximaDesde)})`
    : ` (${fechaDiaMes(r.maximaDesde)} – ${fechaDiaMes(r.maximaHasta)})`;
  if (r.actual > 0) {
    return `racha actual ${r.actual} · la más larga ${r.maxima}${rango}`
      + (r.neutrasActual > 0 ? ` · ${r.neutrasActual} ${neutras}, no cuentan` : "");
  }
  return r.maxima > 0 ? `sin racha ahora · la más larga ${r.maxima}${rango}` : "sin racha ahora · aún ninguna en el año";
}

function textoRelojAnio(reloj, fecha) {
  const est = reloj?.dias?.[fecha];
  if (relojPuesto(est)) return "reloj puesto";
  if (est === "sin_reloj") return "sin reloj: solo el móvil";
  return "sin datos de uso del reloj";
}

function FilaDesgloseAnio({ label, detail, pts, max, gris = false, indent = false }) {
  const color = gris ? "var(--muted2)"
    : pts < 0 ? "#d4645a" : pts === max && max > 0 ? "var(--green)" : pts > 0 ? "var(--accent)" : "var(--muted)";
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, paddingLeft: indent ? 12 : 0, opacity: gris ? 0.7 : 1 }}>
      <span style={{ color: gris || indent ? "var(--muted2)" : "var(--muted)", fontSize: indent ? 11 : 12, minWidth: 0 }}>{label}</span>
      <span style={{ display: "flex", gap: 8, flexShrink: 0, alignItems: "baseline" }}>
        {detail && <span style={{ color: gris ? "var(--muted2)" : "var(--text)", fontSize: 11 }}>{detail}</span>}
        <span style={{ fontFamily: "'DM Mono', monospace", minWidth: 34, textAlign: "right", fontSize: indent ? 11 : 12, color }}>
          {gris ? "" : pts > 0 && max > 0 ? `${pts}/${max}` : pts || ""}
        </span>
      </span>
    </div>
  );
}

function AnioEnCuadritos({ rejilla, historico, pasos, reloj, corte, rachas }) {
  const [modo, setModo] = useState(leerModoAnio);
  const [sel, setSel]   = useState(null);
  // Un id por instancia: el patrón de rayas se referencia por url(#id) y dos mapas en la
  // página (o un remontaje) no pueden pisarse el suyo.
  const idRayas = "anio-rayas-" + React.useId().replace(/[^a-zA-Z0-9_-]/g, "");

  const mapas = useMemo(() => ({
    bienestar: new Map((historico?.bienestar || []).map(p => [p.date, p])),
    sueno:     new Map((historico?.sueno || []).map(n => [n.date, n])),
    pasos:     new Map((pasos || []).filter(d => d && Number(d.value) > 0).map(d => [d.date, Number(d.value)])),
  }), [historico, pasos]);

  const columnas = useMemo(() => rejilla?.semanas || [], [rejilla]);
  const celdas = useMemo(
    () => columnas.flat().filter(c => !c.futuro).map(c => ({ ...c, ...estadoCelda(modo, c.fecha, { ...mapas, reloj }) })),
    [columnas, modo, mapas, reloj],
  );
  const porFecha  = useMemo(() => new Map(celdas.map(c => [c.fecha, c])), [celdas]);
  const conValor  = celdas.filter(c => c.estado !== "vacio").length;

  const cambiarModo = m => {
    setModo(m);
    try { localStorage.setItem(ANIO_CLAVE_MODO, m); } catch { /* sin storage: el modo dura lo que la sesión */ }
  };

  const W = ANIO_X0 + columnas.length * ANIO_PASO + 6;
  const H = ANIO_Y0 + 7 * ANIO_PASO;
  const xDe = col  => ANIO_X0 + col * ANIO_PASO;
  const yDe = fila => ANIO_Y0 + fila * ANIO_PASO;

  // UN solo manejador para todo el mapa, que elige la celda más cercana al toque. En un
  // móvil la celda mide unos 5-6 px: exigir acertar dentro de un <rect> haría el mapa
  // inusable con el dedo, y partirlo en trozos para agrandarla rompería el año de un
  // vistazo, que es lo único que este mapa tiene que dar.
  const alTocar = e => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width || !r.height || !columnas.length) return;
    const x = (e.clientX - r.left) * (W / r.width);
    const y = (e.clientY - r.top) * (H / r.height);
    const col  = Math.min(columnas.length - 1, Math.max(0, Math.round((x - ANIO_X0 - ANIO_CELDA / 2) / ANIO_PASO)));
    const fila = Math.min(6, Math.max(0, Math.round((y - ANIO_Y0 - ANIO_CELDA / 2) / ANIO_PASO)));
    const celda = columnas[col]?.[fila];
    if (!celda || celda.futuro) return;
    setSel(s => (s === celda.fecha ? null : celda.fecha));
  };

  const corteISO  = corte ? String(corte).slice(0, 10) : null;
  const celdaCorte = corteISO ? porFecha.get(corteISO) : null;

  const tituloCelda = c => {
    const f = fechaLargaCorta(c.fecha);
    if (c.estado === "vacio")    return `${f} · sin datos`;
    if (c.estado === "anulada")  return `${f} · noche anulada`;
    if (modo === "pasos")        return `${f} · ${milesAnio(c.valor)} pasos${c.estado === "sin_reloj" ? " (solo el móvil)" : ""}`;
    if (c.valor == null)         return `${f} · sin reloj`;
    return `${f} · ${c.valor}${modo === "sueno" ? " pts" : ""}${c.estado === "sin_reloj" ? " (sin reloj)" : ""}`;
  };

  const cortes = ANIO_CORTES[modo];
  const fmtCorte = n => (modo === "pasos" ? milesAnio(n) : String(n));
  const umbrales = [`<${fmtCorte(cortes[2])}`, fmtCorte(cortes[2]), fmtCorte(cortes[1]), `${fmtCorte(cortes[0])}+`];

  // Navegación del desglose: días del mapa en orden, sin salir del rango ni ir al futuro.
  const idxSel = sel ? celdas.findIndex(c => c.fecha === sel) : -1;
  const celdaSel = idxSel >= 0 ? celdas[idxSel] : null;
  const muestra = (fill, extra = null) => (
    <svg width="10" height="10" viewBox="0 0 10 10" style={{ display: "inline-block", verticalAlign: "-1px" }} aria-hidden="true">
      <rect x="0.5" y="0.5" width="9" height="9" rx="2" style={fill} />
      {extra}
    </svg>
  );

  const lineaRacha = { fontSize: 13, color: "var(--text)", lineHeight: 1.5 };
  const botonNav = activo => ({
    background: "transparent", border: "0.5px solid var(--border2)", borderRadius: 6,
    color: activo ? "var(--muted)" : "var(--border2)", fontSize: 13, lineHeight: 1,
    padding: "3px 9px", cursor: activo ? "pointer" : "default", fontFamily: "'DM Mono', monospace",
  });

  const desglose = () => {
    if (!celdaSel) return null;
    const fecha = celdaSel.fecha;
    const vacioTexto = reloj?.dias?.[fecha] && reloj.dias[fecha] !== "sin_datos"
      ? (modo === "sueno" ? "Esa noche no hay sueño que puntuar." : modo === "pasos" ? "Ese día no hay pasos registrados." : "Ese día no hay nada que puntuar.")
      : "Ese día no llegó nada del reloj ni del móvil";
    let cuerpo;
    if (modo === "bienestar") {
      const p = mapas.bienestar.get(fecha);
      if (!p || !p.desglose) cuerpo = <div style={{ color: "var(--muted)" }}>{vacioTexto}</div>;
      else {
        const total = scoreFromBreakdown(p.desglose).score;
        const t = tramo(total, TRAMOS_BIENESTAR);
        cuerpo = (
          <>
            {p.desglose.map((b, i) => (
              <FilaDesgloseAnio key={i} label={b.label} detail={b.sinDatos ? "sin datos" : b.detail}
                pts={b.pts} max={b.max} gris={b.sinDatos} />
            ))}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 3, paddingTop: 5, display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--muted)" }}>Total{t != null ? ` · ${ANIO_ETIQUETAS.bienestar[t]}` : ""}</span>
              <span style={{ fontFamily: "'DM Mono', monospace", fontWeight: 600, color: t != null ? COLOR_TRAMO[t] : "var(--muted)" }}>{total ?? "—"}</span>
            </div>
            {p.sinReloj && (
              <div style={{ color: "var(--muted2)", fontSize: 11, marginTop: 4 }}>
                Puntuado sin el reloj puesto: menos sensores, no peor día.
              </div>
            )}
          </>
        );
      }
    } else if (modo === "sueno") {
      const n = mapas.sueno.get(fecha);
      if (n && n.anulada) {
        cuerpo = <div style={{ color: "var(--muted)" }}>Noche anulada: no puntúa ni cuenta para la racha.</div>;
      } else if (!n || n.score == null) {
        cuerpo = <div style={{ color: "var(--muted)" }}>{celdaSel.estado === "sin_reloj" ? "Esa noche no se llevó el reloj: no hay sueño que puntuar." : vacioTexto}</div>;
      } else {
        const fases = ANIO_FASES
          .map(([k, label]) => [label, k === "awake" ? "var(--muted2)" : STAGE_TIPS[k].color, Number(n.fases[k]) || 0])
          .filter(f => f[2] > 0);
        // Si el reloj no dio todas las fases (sin core, p. ej.), lo que falta hasta las
        // horas dormidas se deja en gris: repartir la barra entre las que hay haría
        // parecer que el profundo y el REM ocuparon la noche entera.
        const sumaFases = fases.reduce((s, f) => s + f[2], 0);
        const anchoBarra = Math.max(sumaFases, (Number(n.horas) || 0) + (Number(n.fases.awake) || 0));
        const t = tramo(n.score, TRAMOS_SUENO);
        cuerpo = (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", color: "var(--muted2)", fontSize: 11, fontFamily: "'DM Mono', monospace" }}>
              <span>{n.sleepStart ? `se acostó ${String(n.sleepStart).slice(0, 5)}` : ""}</span>
              <span style={{ color: "var(--text)" }}>{hoursToHM(n.horas)}</span>
              <span>{n.sleepEnd ? `se levantó ${n.sleepEnd}` : ""}</span>
            </div>
            {sumaFases > 0 && (
              <>
                <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", margin: "4px 0 4px", background: "var(--border2)" }}>
                  {fases.map(([label, color, h]) => (
                    <div key={label} title={`${label}: ${hoursToHM(h)}`} style={{ width: `${(h / anchoBarra) * 100}%`, background: color }} />
                  ))}
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>
                  {fases.map(([label, color, h]) => (
                    <span key={label}><span style={{ color }}>●</span> {label} {hoursToHM(h)}</span>
                  ))}
                </div>
              </>
            )}
            {desgloseNoche(n).map((b, i) => (
              <FilaDesgloseAnio key={i} label={b.label} detail={b.detail} pts={b.pts} max={b.max} indent={b.indent} />
            ))}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 3, paddingTop: 5, display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--muted)" }}>Total{t != null ? ` · ${ANIO_ETIQUETAS.sueno[t]}` : ""}</span>
              <span style={{ fontFamily: "'DM Mono', monospace", fontWeight: 600, color: COLOR_TRAMO[t] }}>{n.score}</span>
            </div>
          </>
        );
      }
    } else {
      const v = mapas.pasos.get(fecha);
      if (!v) cuerpo = <div style={{ color: "var(--muted)" }}>{vacioTexto}</div>;
      else {
        const filaPasos = mapas.bienestar.get(fecha)?.desglose?.find(b => b.label === "🚶 Pasos");
        const t = tramo(v, TRAMOS_PASOS);
        cuerpo = (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 18, color: COLOR_TRAMO[t] }}>{milesAnio(v)} pasos</span>
              <span style={{ color: "var(--muted2)", fontSize: 11 }}>{ANIO_ETIQUETAS.pasos[t]}</span>
            </div>
            {filaPasos && !filaPasos.sinDatos && (
              <div style={{ color: "var(--muted)", fontSize: 12 }}>{filaPasos.pts}/{filaPasos.max} pts en el bienestar de ese día</div>
            )}
            {celdaSel.estado === "sin_reloj" && (
              <div style={{ color: "var(--muted2)", fontSize: 11 }}>Contados solo con el móvil: el reloj no estaba puesto, así que seguramente fueron más.</div>
            )}
          </>
        );
      }
    }
    return (
      <div style={{ marginTop: 10, background: "var(--surface2)", border: "0.5px solid var(--border)", borderRadius: 8, padding: "10px 12px", fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
          <button type="button" aria-label="Día anterior" disabled={idxSel <= 0} style={botonNav(idxSel > 0)}
            onClick={() => idxSel > 0 && setSel(celdas[idxSel - 1].fecha)}>‹</button>
          <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: "var(--text)" }}>{fechaLargaCorta(fecha)}</span>
          <button type="button" aria-label="Día siguiente" disabled={idxSel >= celdas.length - 1} style={botonNav(idxSel < celdas.length - 1)}
            onClick={() => idxSel < celdas.length - 1 && setSel(celdas[idxSel + 1].fecha)}>›</button>
          <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--muted2)" }}>{textoRelojAnio(reloj, fecha)}</span>
        </div>
        {cuerpo}
      </div>
    );
  };

  return (
    <div>
      {rachas && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 12 }}>
          <div style={lineaRacha}>😴 Noches de 7 h o más: <span style={{ color: "var(--muted)" }}>{textoRachaAnio(rachas.sueno, "sin reloj, anuladas o sin datos")}</span></div>
          <div style={lineaRacha}>🚶 Días de 8.000 pasos o más: <span style={{ color: "var(--muted)" }}>{textoRachaAnio(rachas.pasos, "sin reloj o sin datos")}</span></div>
        </div>
      )}

      <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        {ANIO_MODOS.map(([m, label]) => {
          const activo = m === modo;
          return (
            <button key={m} type="button" onClick={() => { if (!activo) cambiarModo(m); }} style={{
              flex: 1, padding: "6px 0",
              background: activo ? "rgba(200,169,110,0.15)" : "var(--surface2)",
              border: `0.5px solid ${activo ? "var(--accent)" : "var(--border2)"}`,
              borderRadius: 6, color: activo ? "var(--accent)" : "var(--muted)",
              fontSize: 12, fontWeight: activo ? 600 : 400,
              cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
            }}>{label}</button>
          );
        })}
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} width="100%" onClick={alTocar} role="img"
        aria-label={`Mapa del año: ${ANIO_MODOS.find(([m]) => m === modo)[1].toLowerCase()} por día`}
        style={{ display: "block", cursor: "pointer", fontFamily: "'DM Mono', monospace", touchAction: "manipulation" }}>
        <defs>
          <pattern id={idRayas} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="3" height="3" style={{ fill: "var(--surface2)" }} />
            <line x1="0" y1="0" x2="0" y2="3" style={{ stroke: "var(--muted2)", strokeWidth: 1.2 }} />
          </pattern>
        </defs>
        {(rejilla?.meses || []).map(m => (
          <text key={`${m.col}-${m.etiqueta}`} x={xDe(m.col)} y={15} fontSize="9" style={{ fill: "var(--muted2)" }}>{m.etiqueta}</text>
        ))}
        {[[0, "L"], [2, "X"], [4, "V"]].map(([fila, letra]) => (
          <text key={letra} x={ANIO_X0 - 4} y={yDe(fila) + 8} fontSize="8" textAnchor="end" style={{ fill: "var(--muted2)" }}>{letra}</text>
        ))}
        {celdas.map(c => {
          const x = xDe(c.col), y = yDe(c.fila);
          const titulo = <title>{tituloCelda(c)}</title>;
          if (c.estado === "medido") return (
            <rect key={c.fecha} x={x} y={y} width={ANIO_CELDA} height={ANIO_CELDA} rx="2"
              style={{ fill: COLOR_TRAMO[c.tramo], fillOpacity: OPACIDAD_TRAMO_MAPA[c.tramo] }}>{titulo}</rect>
          );
          if (c.estado === "sin_reloj") return (
            <rect key={c.fecha} x={x} y={y} width={ANIO_CELDA} height={ANIO_CELDA} rx="2" style={{ fill: `url(#${idRayas})` }}>{titulo}</rect>
          );
          if (c.estado === "anulada") return (
            <g key={c.fecha}>
              <rect x={x} y={y} width={ANIO_CELDA} height={ANIO_CELDA} rx="2" style={{ fill: "var(--surface2)" }}>{titulo}</rect>
              <line x1={x + 2.5} y1={y + 2.5} x2={x + ANIO_CELDA - 2.5} y2={y + ANIO_CELDA - 2.5} style={{ stroke: "var(--muted2)", strokeWidth: 1.2 }} />
              <line x1={x + ANIO_CELDA - 2.5} y1={y + 2.5} x2={x + 2.5} y2={y + ANIO_CELDA - 2.5} style={{ stroke: "var(--muted2)", strokeWidth: 1.2 }} />
            </g>
          );
          // Vacío: solo el borde. Con --border (7% de blanco) no se veía a 5 px de celda.
          return (
            <rect key={c.fecha} x={x + 0.5} y={y + 0.5} width={ANIO_CELDA - 1} height={ANIO_CELDA - 1} rx="2"
              style={{ fill: "none", stroke: "var(--border2)", strokeWidth: 0.8 }}>{titulo}</rect>
          );
        })}
        {celdaCorte && (() => {
          const x = xDe(celdaCorte.col) - 1;
          const alFinal = celdaCorte.col > columnas.length - 10;
          return (
            <g>
              <line x1={x} y1={9} x2={x} y2={H - 1} style={{ stroke: "var(--accent)", strokeWidth: 1 }} />
              <text x={alFinal ? x - 2 : x + 2} y={7} fontSize="7" textAnchor={alFinal ? "end" : "start"} style={{ fill: "var(--accent)" }}>aparato nuevo</text>
            </g>
          );
        })()}
        {celdaSel && (
          <rect x={xDe(celdaSel.col) - 0.75} y={yDe(celdaSel.fila) - 0.75} width={ANIO_CELDA + 1.5} height={ANIO_CELDA + 1.5} rx="2.5"
            style={{ fill: "none", stroke: "var(--text)", strokeWidth: 1.5, pointerEvents: "none" }} />
        )}
      </svg>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 10px", fontSize: 11, color: "var(--muted2)", marginTop: 8, lineHeight: 1.5 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          menos
          {[3, 2, 1, 0].map(t => <span key={t}>{muestra({ fill: COLOR_TRAMO[t], fillOpacity: OPACIDAD_TRAMO_MAPA[t] })}</span>)}
          más
        </span>
        <span style={{ fontFamily: "'DM Mono', monospace" }}>{umbrales.join(" · ")}</span>
        <span>{muestra({ fill: `url(#${idRayas})` })} sin reloj: menos sensores, no peor día</span>
        <span>{muestra({ fill: "var(--surface2)" }, (
          <>
            <line x1="2.5" y1="2.5" x2="7.5" y2="7.5" style={{ stroke: "var(--muted2)", strokeWidth: 1.2 }} />
            <line x1="7.5" y1="2.5" x2="2.5" y2="7.5" style={{ stroke: "var(--muted2)", strokeWidth: 1.2 }} />
          </>
        ))} noche anulada</span>
        <span>{muestra({ fill: "none", stroke: "var(--border2)", strokeWidth: 0.8 })} sin datos</span>
      </div>

      {conValor < 7 && (
        <div style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.5, marginTop: 10 }}>
          Aún hay pocos días para ver el año: el mapa se va llenando con cada sincronización.
        </div>
      )}

      {desglose()}
    </div>
  );
}

// Fuera del componente a propósito. Definido dentro, cada render de Dashboard creaba
// un TIPO de componente nuevo, así que React desmontaba y volvía a montar todo este
// subárbol en lugar de actualizarlo — dos veces por minuto solo por el tic del reloj,
// y cualquier estado propio que se le añadiera se habría perdido solo.
//
// `compacto` es para «Lo siguiente», que ya pinta la línea «Sal a las…» a su manera
// (con la fase y la barra): con una ruta ya calculada, aquí solo quedan los botones de
// modo y ↺. Sin él, «Hoy» y «Próximos eventos» siguen como siempre.
function DepartureWidget({ ev, departureMap, departureLoadingId, departurePickingId,
                           setDeparturePickingId, setDepartureMap, fetchDeparture, compacto = false }) {
  // Una reunión de Teams o un enlace no tienen ruta: pedirla a Google es pagar una
  // petición para recibir un NOT_FOUND.
  if (!ev?.loc || esUbicacionOnline(ev.loc)) return null;
  const key = ev.id || ev.start;
  const info = departureMap[key];
  const isLoading = departureLoadingId === key;
  const isPicking = departurePickingId === key;
  const btnBase = { border: "0.5px solid", borderRadius: 6, fontSize: 11, padding: "4px 10px", cursor: "pointer", fontFamily: "'DM Sans', sans-serif", letterSpacing: "0.04em" };
  const recalcular = e => {
    e.stopPropagation();
    setDepartureMap(prev => { const n = {...prev}; delete n[key]; return n; });
    setDeparturePickingId(key);
  };
  const botonRecalcular = (
    <button onClick={recalcular} title="Volver a calcular" aria-label="Recalcular la hora de salida" style={{
      ...btnBase, background: "transparent", borderColor: "transparent", color: "var(--muted)", padding: "2px 6px", marginLeft: 6, fontSize: 10,
    }}>↺</button>
  );
  if (compacto && info && !isLoading && !isPicking) {
    // El modo contrario al calculado se pide directamente: es un toque, no dos.
    const otro = info.mode === "walking" ? "driving" : "walking";
    return (
      <div style={{ marginTop: 4, display: "flex", alignItems: "center", gap: 2 }}>
        {!info.error && (
          <button onClick={e => { e.stopPropagation(); fetchDeparture(ev, otro); }}
            title={otro === "walking" ? "Calcular andando" : "Calcular en coche"} style={{
              ...btnBase, background: "transparent", borderColor: "var(--border2)", color: "var(--muted)", padding: "2px 8px", fontSize: 10,
            }}>{otro === "walking" ? "🚶 Andando" : "🚗 En coche"}</button>
        )}
        {botonRecalcular}
      </div>
    );
  }
  return (
    <div style={{ marginTop: 6 }}>
      {!info && !isLoading && !isPicking && (
        <button onClick={e => { e.stopPropagation(); setDeparturePickingId(key); }} style={{
          ...btnBase, background: "rgba(200,169,110,0.12)", borderColor: "rgba(200,169,110,0.3)", color: "var(--accent)",
        }}>¿A qué hora salir?</button>
      )}
      {isPicking && (
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button onClick={e => { e.stopPropagation(); fetchDeparture(ev, "driving"); }} style={{
            ...btnBase, background: "rgba(200,169,110,0.12)", borderColor: "rgba(200,169,110,0.3)", color: "var(--accent)",
          }}>🚗 En coche</button>
          <button onClick={e => { e.stopPropagation(); fetchDeparture(ev, "walking"); }} style={{
            ...btnBase, background: "rgba(100,180,130,0.12)", borderColor: "rgba(100,180,130,0.3)", color: "var(--green)",
          }}>🚶 Andando</button>
          <button onClick={e => { e.stopPropagation(); setDeparturePickingId(null); }} aria-label="Cancelar" style={{
            ...btnBase, background: "transparent", borderColor: "transparent", color: "var(--muted)", padding: "4px 6px",
          }}>✕</button>
        </div>
      )}
      {isLoading && <div style={{ fontSize: 11, color: "var(--muted)" }}>Calculando ruta...</div>}
      {info && !info.error && (
        <div style={{ fontSize: 12, color: "var(--text)", lineHeight: 1.6 }}>
          <span style={{ color: "var(--accent)", fontFamily: "'DM Mono', monospace", fontSize: 13 }}>
            {info.mode === "walking" ? "🚶" : "🚗"} Salir a las {info.departure_time}
          </span>
          <span style={{ color: "var(--muted)", marginLeft: 8 }}>
            {info.duration_text} · {info.distance_text}
          </span>
          {botonRecalcular}
        </div>
      )}
      {info?.error && (
        <div style={{ fontSize: 11, color: "#d4645a" }}>
          {textoErrorRuta(ev.loc, info.error)}
          {botonRecalcular}
        </div>
      )}
    </div>
  );
}

// ── LO SIGUIENTE ─────────────────────────────────────────────────
// Colores de la fase de salida: el acento mientras sobra tiempo, ámbar en el último
// cuarto de hora y el mismo rojo del error de DepartureWidget cuando ya toca o tarde.
const COLOR_FASE_SALIDA = {
  holgado: "var(--accent)",
  pronto:  "#e0a040",
  ya:      "#d4645a",
  tarde:   "#d4645a",
};
// Desde dónde se calculó la ruta (campo `origen` de /maps/departure). Importa: «sal a
// las 9:20» desde casa no sirve de nada si estás en la otra punta de la ciudad.
const TEXTO_ORIGEN_SALIDA = {
  dispositivo: "desde tu ubicación",
  presencia:   "desde donde dice la casa que estás",
  casa:        "desde casa",
};

// La memoria del modo de «Lo siguiente» (`la_salida_modo`, con la forma de
// `recordarModo`). Si localStorage no está o lanza, sin memoria: se calcula en coche.
function leerModoSalida() {
  try {
    const guardado = JSON.parse(localStorage.getItem("la_salida_modo") || "null");
    return guardado && typeof guardado === "object" ? guardado : {};
  } catch { return {}; /* mejor esfuerzo: sin memoria, en coche */ }
}

// A nivel de módulo por lo mismo que DepartureWidget: definido dentro de Dashboard,
// cada tic del reloj lo desmontaría y remontaría entero. No tiene estado propio que
// dependa del reloj: todo lo que se mueve (cuenta atrás, fase) sale de `ahora` en
// cada render, y la hora de salida la guarda `departureMap`, que es de Dashboard.
function SiguienteCompromiso({ ahora, compromiso, estadoAgenda, clasesFallo, origenTexto, propsSalida }) {
  const { actual, siguiente, huecoMin } = compromiso || {};
  const muted = { color: "var(--muted)", fontSize: 13 };
  const notaClases = clasesFallo ? (
    <div style={{ color: "var(--muted)", fontSize: 11, marginTop: 10 }}>No he podido mirar las clases</div>
  ) : null;

  // Cargando y error NO pueden parecerse a «no hay nada»: decir que no tienes nada
  // cuando en realidad no se ha podido mirar es justo lo que hace perder una cita.
  if (estadoAgenda === "cargando") {
    return <div style={muted}>Mirando la agenda…</div>;
  }
  if (estadoAgenda === "error") {
    return (
      <>
        <div style={muted}>No sé qué viene: Outlook no responde o no está conectado</div>
        {notaClases}
      </>
    );
  }
  if (!actual && !siguiente) {
    return (
      <>
        <div style={muted}>{`Nada con hora en los próximos ${HORIZONTE_DIAS} días`}</div>
        {notaClases}
      </>
    );
  }

  const hm = d => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const etiquetaClase = (
    <span style={{
      fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--accent2)",
      border: "0.5px solid rgba(139,180,212,0.35)", borderRadius: 4, padding: "1px 5px", marginLeft: 6,
      whiteSpace: "nowrap",
    }}>clase</span>
  );

  let filaSalida = null;
  if (siguiente?.lugar) {
    if (esUbicacionOnline(siguiente.lugar)) {
      filaSalida = <div style={{ ...muted, fontSize: 12, marginTop: 10 }}>💻 En línea: no hay que salir</div>;
    } else {
      const info = propsSalida.departureMap[siguiente.key];
      const ok   = info && !info.error && info.departure_time;
      const fase = ok ? faseSalida({ salida: info.departure_iso, empieza: siguiente.inicio, ahora }) : null;
      const color = fase ? COLOR_FASE_SALIDA[fase.fase] : "var(--accent)";
      filaSalida = (
        <div style={{ marginTop: 12 }}>
          {ok && (
            <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.6, overflowWrap: "anywhere" }}>
              <span style={{ color: "var(--text)", fontFamily: "'DM Mono', monospace", fontSize: 13, whiteSpace: "nowrap" }}>
                {info.mode === "walking" ? "🚶" : "🚗"} Sal a las {info.departure_time}
              </span>
              {[info.duration_text, info.distance_text, origenTexto].filter(Boolean).map(t => ` · ${t}`).join("")}
            </div>
          )}
          {fase && fase.fase !== "en_curso" && (
            <div style={{ marginTop: 6 }}>
              <div style={{ height: 4, borderRadius: 2, background: "var(--surface2)", overflow: "hidden" }}>
                <div style={{
                  height: "100%", width: `${Math.round(fase.porcentaje * 100)}%`, background: color,
                  borderRadius: 2, transition: "width 0.4s ease",
                }} />
              </div>
              <div style={{ fontSize: 12, color, marginTop: 4, fontWeight: 500 }}>{fase.texto}</div>
            </div>
          )}
          {info?.error && (
            <div style={{ ...muted, fontSize: 12, overflowWrap: "anywhere" }}>{textoErrorRuta(siguiente.lugar, info.error)}</div>
          )}
          <DepartureWidget ev={{ ...siguiente.raw, loc: siguiente.lugar }} {...propsSalida} compacto />
        </div>
      );
    }
  }

  return (
    <>
      {actual && (
        <div style={{
          display: "flex", alignItems: "baseline", gap: 8, fontSize: 12, color: "var(--muted)",
          paddingBottom: siguiente ? 10 : 0, marginBottom: siguiente ? 10 : 0,
          borderBottom: siguiente ? "0.5px solid var(--border)" : "none",
        }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            <span style={{ color: "var(--green)" }}>Ahora</span> · <span style={{ color: "var(--text)" }}>{actual.titulo}</span>
            {actual.tipo === "clase" && etiquetaClase}
          </span>
          <span style={{ fontFamily: "'DM Mono', monospace", flexShrink: 0 }}>{faltaPara(ahora, actual.fin)}</span>
        </div>
      )}
      {siguiente && (
        <div>
          <div style={{ fontSize: 16, fontWeight: 500, color: "var(--text)", lineHeight: 1.3, overflowWrap: "anywhere" }}>
            {siguiente.titulo}
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3, overflowWrap: "anywhere" }}>
            <span style={{ fontFamily: "'DM Mono', monospace" }}>{hm(siguiente.inicio)}–{hm(siguiente.fin)}</span>
            {siguiente.lugar ? ` · ${siguiente.lugar}` : ""}
            {siguiente.tipo === "clase" && etiquetaClase}
          </div>
          <div style={{
            fontFamily: "'DM Mono', monospace", fontSize: 27, lineHeight: 1.2, color: "var(--accent)",
            marginTop: 8, whiteSpace: "nowrap",
          }}>{cuentaAtras(ahora, siguiente.inicio)}</div>
          {actual && huecoMin != null && (
            <div style={{ ...muted, fontSize: 12, marginTop: 2 }}>{textoHueco(huecoMin)}</div>
          )}
        </div>
      )}
      {filaSalida}
      {notaClases}
    </>
  );
}

// ── EL MOMENTO DEL DÍA (cabecera) ────────────────────────────────
// Tonto a propósito: qué decir lo decide `momentoDelDia` (src/lib/momento.js), que es
// lo que se puede probar. Aquí solo se pinta, y cada chip trae ya si su widget se ve
// (`visible`) y cómo se llama (`etiqueta`): un chip hacia un widget oculto es un
// <span>, no un botón que no hace nada al pulsarlo.
function MomentoDelDia({ momento, onIr }) {
  const alerta = momento.tono === "alerta";
  return (
    <div data-testid="momento" className="header-momento" role="status" aria-live="polite">
      <div className="momento-texto">
        <span className="momento-saludo">{momento.saludo}, Mikel</span>
        {momento.frase && (
          <span className="momento-frase" title={momento.frase}
                style={{ color: alerta ? "#d4645a" : "var(--text)" }}>
            {momento.frase}
          </span>
        )}
      </div>
      {momento.chips.length > 0 && (
        <div className="momento-chips">
          {momento.chips.map(c => {
            const rojo  = c.tono === "alerta";
            const style = {
              background: rojo ? "rgba(212,100,90,0.12)" : "var(--surface2)",
              border: `0.5px solid ${rojo ? "rgba(212,100,90,0.5)" : "var(--border2)"}`,
              color: rojo ? "#d4645a" : c.visible ? "var(--text)" : "var(--muted)",
            };
            return c.visible ? (
              <button key={c.id} type="button" className="momento-chip" style={{ ...style, cursor: "pointer" }}
                      aria-label={`Ir a ${c.etiqueta}`} onClick={() => onIr(c.widget)}>
                {c.texto}
              </button>
            ) : (
              <span key={c.id} className="momento-chip" style={style}>{c.texto}</span>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── JARVIS ───────────────────────────────────────────────────────
// El componente es tonto a propósito: pinta mensajes y avisa hacia arriba. Toda la
// decisión (qué herramienta, qué se ejecuta, qué se propone) vive en el backend, para
// que el día que se le hable desde otro sitio no haya que reimplementarla aquí.

// Reconocimiento de voz del navegador. Es GRATIS —lo hace el propio dispositivo— frente
// a Whisper, que cuesta por minuto: para dictar una frase corta al chat no compensa
// pagar. Donde no exista (Firefox, algún WebView), simplemente no sale el botón y se
// escribe; no hay respaldo de pago a propósito.
const VOZ_NAVEGADOR = typeof window !== "undefined"
  ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
  : null;

// El espejo del micrófono: la voz de Jarvis también la pone el navegador, y también es
// gratis por lo mismo (la sintetiza el dispositivo). Nada de TTS de pago por carácter
// para leer dos frases. Donde no exista, el botón 🔊 no aparece y se lee.
const VOZ_SINTESIS = typeof window !== "undefined" && "speechSynthesis" in window
  ? window.speechSynthesis
  : null;

// La voz de pago, cuando la hay. Es una variable de módulo y no estado de React a
// propósito: `hablarJarvis` se llama desde callbacks del reconocimiento que nacieron
// hace varios renders, y leer estado desde ahí es justo el bug que el `cicloRef` de más
// abajo existe para evitar. Vale `null` mientras no haya llamada abierta con ElevenLabs
// configurado, que es el caso por defecto.
let vozDePago = null;

// La voz con la que se leen en alto las respuestas ESCRITAS (el 🔊), fuera de una
// llamada: la del backend, la misma que la de la llamada (Fish delante y Azure detrás,
// por `/voz/decir`), y no la robótica del navegador, que era lo que sonaba hasta el
// 2026-10-29. Variable de módulo por lo mismo que `vozDePago`. La abre el dashboard
// (`abrirVozLeida`), que es quien tiene la sesión; si se rinde, lo que quede se lee con
// la del navegador y no se vuelve a intentar hasta recargar.
let vozLeida = null;
let vozLeidaRendida = false;

function rendirVozLeida(sinDecir) {
  try { vozLeida?.cerrar(); } catch { /* mejor esfuerzo */ }
  vozLeida = null;
  vozLeidaRendida = true;
  sinDecir.forEach(([texto, alTerminar], i) => hablarJarvis(texto, alTerminar, { encolar: i > 0 }));
}

/** Lee la respuesta en voz alta. `alTerminar` se llama SIEMPRE, hable o no: el modo
 *  llamada encadena la escucha con él, y un camino que no avisara dejaría la llamada
 *  colgada en silencio esperando a alguien que ya no va a hablar.
 *
 *  Con `encolar` se pone a la cola en vez de cortar lo que esté sonando. Lo necesita el
 *  texto que llega a trozos mientras el modelo escribe: son frases seguidas de la MISMA
 *  respuesta, y si cada una cortase a la anterior solo se oiría la última. */
function hablarJarvis(texto, alTerminar, { encolar = false } = {}) {
  const fin = () => { try { alTerminar?.(); } catch { /* mejor esfuerzo */ } };
  // La voz de pago encola siempre por su cuenta (ver `decir` en vozEleven.js): cortar es
  // trabajo de `callar`, que es cosa del barge-in.
  if (vozDePago) { vozDePago.decir(texto, fin); return; }
  if (vozLeida) {
    if (!encolar) vozLeida.callar();
    // Por frases: `/voz/decir` no admite más de 600 caracteres, y así empieza a sonar la
    // primera sin esperar a que se sintetice el párrafo entero.
    const { trozos } = trocearParaVoz(textoParaVoz(texto), { fin: true });
    if (!trozos.length) { fin(); return; }
    trozos.forEach((t, i) => vozLeida.decir(t, i === trozos.length - 1 ? fin : undefined));
    return;
  }
  if (!VOZ_SINTESIS) { fin(); return; }
  try {
    // Una respuesta NUEVA corta a la anterior a media frase; un trozo más de la misma
    // respuesta, no.
    if (!encolar) VOZ_SINTESIS.cancel();
    const dicho = textoHablable(texto);
    if (!dicho) { fin(); return; }
    const u = new SpeechSynthesisUtterance(dicho);
    u.lang = "es-ES";
    // getVoices() puede venir vacío en la primera llamada (Chrome las carga en
    // diferido): entonces basta el lang y elige el navegador.
    const voz = elegirVozEspanola(VOZ_SINTESIS.getVoices());
    if (voz) u.voice = voz;
    u.onend   = fin;
    u.onerror = fin;
    VOZ_SINTESIS.speak(u);
  } catch { fin(); }
}

/** Lee un stream SSE y va llamando a `alEvento(tipo, datos)` según llegan.
 *
 *  Con `fetch` y no con `EventSource` porque éste no admite ni POST ni cabecera
 *  `Authorization`, y meter el JWT en la query string lo dejaría escrito en los logs de
 *  URLs del servidor. */
async function leerEventos(respuesta, alEvento) {
  const lector = respuesta.body?.getReader();
  if (!lector) return;
  const utf8 = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    // `stream: true` es lo que evita que un carácter acentuado partido entre dos
    // lecturas se convierta en basura: sin él, "mañana" a caballo de dos trozos sale
    // roto y además se dice roto.
    buffer += utf8.decode(value, { stream: true });
    const { eventos, resto } = partirEventosSse(buffer);
    buffer = resto;
    for (const [tipo, datos] of eventos) {
      try { alEvento(tipo, datos); } catch { /* un evento no puede tumbar el turno */ }
    }
  }
}

// Saca el motivo real de una respuesta de error de /jarvis. El detalle de FastAPI
// viene en `detail`; si el cuerpo no es JSON (un 502 del proxy, por ejemplo), basta con
// el código.
async function motivoJarvis(r) {
  let detalle = "";
  try {
    detalle = (await r.json())?.detail || "";
  } catch { /* mejor esfuerzo: cuerpo vacío o no-JSON */ }
  const e = new Error(jarvisMotivoError(r.status, typeof detalle === "string" ? detalle : ""));
  // Marca para distinguir "el backend contestó un error" de "no llegué a hablar con él":
  // sin esto, un fallo de red enseñaría el "Failed to fetch" del navegador.
  e.explicado = true;
  return e;
}

// Memorizado: el borrador de Jarvis vive en `Dashboard`, así que cada tecla —y cada
// transcripción parcial de una llamada— repinta el dashboard entero, y con él hasta
// cuarenta mensajes del historial que no han cambiado. Cada `m` es el mismo objeto
// mientras no se toque la conversación, que es justo lo que `memo` necesita.
const JarvisMensaje = React.memo(function JarvisMensaje({ m }) {
  const esUsuario = m.rol === "user";
  const esAviso   = m.rol === "aviso";
  if (esAviso) {
    return <div style={{ fontSize: 12, color: "#d4645a", textAlign: "center", padding: "2px 0" }}>{m.texto}</div>;
  }
  return (
    <div style={{ display: "flex", justifyContent: esUsuario ? "flex-end" : "flex-start" }}>
      <div style={{
        maxWidth: "85%",
        padding: "8px 12px",
        borderRadius: 10,
        fontSize: 14,
        lineHeight: 1.5,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        color: esUsuario ? "var(--bg)" : "var(--text)",
        background: esUsuario ? "var(--accent)" : "var(--surface2)",
        border: esUsuario ? "none" : "0.5px solid var(--border)",
      }}>
        {sinMarcaVieja(m.texto)}
        {!esUsuario && m.herramientas?.length > 0 && (
          <div style={{ marginTop: 6, fontSize: 10, color: "var(--muted2)", letterSpacing: "0.05em" }}>
            {m.herramientas.join(" · ")}
          </div>
        )}
      </div>
    </div>
  );
});

// Reaperturas seguidas del micrófono sin oír nada antes de colgar. Chrome cierra la
// sesión cada pocos segundos de silencio, así que esto son del orden de un minuto callado.
const REAPERTURAS_MAX = 8;

// El token de ElevenLabs vale 15 minutos. Se renueva a los 10 —con margen para que uno
// recién renovado aguante la llamada entera— y no se usa uno que pase de 14: abrir el
// socket con un token muerto es dejar a Jarvis sin voz de pago para toda la llamada.
const VOZ_TOKEN_RENUEVA_MS = 10 * 60 * 1000;
const VOZ_TOKEN_VIDA_MS    = 14 * 60 * 1000;
// Lo que la pantalla de llamada espera al permiso de voz antes de dejar descolgar igual.
// Generoso a propósito: cubre el arranque en frío de Fly (10-15 s), que es exactamente
// el caso, porque el aviso llega cuando hace rato que nadie toca el backend.
const VOZ_ESPERA_MAX_MS    = 18 * 1000;

// Cortar a Jarvis mientras habla. El umbral es el arranque, no la última palabra: si la
// cancelación de eco del dispositivo no da abasto —altavoz a tope, sala que retumba— se
// sube solo cuando un corte resulta haber sido en falso (ver `interrumpirAJarvis`).
const BARGE_UMBRAL      = 0.055;
const BARGE_SOSTENIDO_MS = 300;   // voz seguida antes de dar por bueno el corte
const BARGE_GRACIA_MS    = 400;   // décimas de cortesía al empezar a hablar
// Un corte de verdad va seguido de algo que decir. Si al cortar no se oye NADA en este
// rato, es que Jarvis se cortó a sí mismo y el umbral se queda corto para este sitio.
const BARGE_FALSO_MS     = 2500;
const BARGE_SUBIDA       = 1.6;   // cuánto se endurece el umbral tras un corte en falso
const BARGE_UMBRAL_MAX   = 0.4;   // tope: por encima de esto ya no cortaría ni gritando

// Qué se ve en cada fase de la llamada. El usuario tiene que saber si le están
// escuchando o no: un micrófono que parece abierto y no lo está es lo que hace que la
// gente repita la frase tres veces.
const FASES_LLAMADA = {
  escuchando: { texto: "Te escucho…", color: "var(--accent)" },
  pensando:   { texto: "Pensando…",   color: "var(--accent2)" },
  hablando:   { texto: "Hablando…",   color: "var(--green)" },
};

/** La pantalla de llamada: lo que ves al abrir el aviso del móvil, y **lo que sigues
 *  viendo mientras hablas**.
 *
 *  No se va al descolgar a propósito. Devolver el dashboard a mitad de frase convierte
 *  una llamada en una web con voz: en el coche lo que hace falta es una sola cosa en
 *  pantalla que se lea de un vistazo y diga si te están escuchando. Por eso ocupa todo y
 *  por eso los botones son grandes y separados: se tocan sin apuntar.
 *
 *  `estado` es "sonando" (dos botones) u "hablando" (la conversación y colgar). */
function PantallaLlamada({ estado, motivo, fase, parcial, lista, onContestar, onRechazar, onColgar }) {
  const enCurso = estado === "hablando";
  const f = FASES_LLAMADA[fase] || FASES_LLAMADA.escuchando;
  const boton = {
    width: 72, height: 72, borderRadius: "50%", border: "none",
    fontSize: 28, cursor: "pointer", color: "#fff", lineHeight: 1,
  };
  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 100,
      background: "var(--bg)", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", gap: 10, padding: 24,
    }}>
      <div style={{ fontSize: 13, color: "var(--muted)", letterSpacing: 1, textTransform: "uppercase" }}>
        {enCurso ? "En llamada" : "Llamada entrante"}
      </div>
      <div style={{
        fontSize: 34, fontWeight: 600, color: "var(--text)",
        animation: enCurso ? "none" : "pulse 1.5s infinite",
      }}>Jarvis</div>

      {enCurso ? (
        <>
          {/* Saber si te escuchan o no es lo único imprescindible aquí: un micrófono que
              parece abierto y no lo está es lo que hace repetir la frase tres veces. */}
          <div style={{ fontSize: 15, color: f.color, marginTop: 6 }}>{f.texto}</div>
          <div style={{
            fontSize: 17, color: "var(--text)", textAlign: "center", maxWidth: 460,
            minHeight: 52, lineHeight: 1.45, marginTop: 10,
          }}>{parcial}</div>
        </>
      ) : motivo && (
        <div style={{
          fontSize: 15, color: "var(--muted)", textAlign: "center",
          maxWidth: 420, lineHeight: 1.5, marginTop: 4,
        }}>{motivo}</div>
      )}

      <div style={{ display: "flex", gap: 56, marginTop: enCurso ? 30 : 40 }}>
        <div style={{ textAlign: "center" }}>
          <button onClick={enCurso ? onColgar : onRechazar} title={enCurso ? "Colgar" : "Ahora no"}
                  aria-label={enCurso ? "Colgar" : "Ahora no"}
                  style={{ ...boton, background: "var(--red, #d9534f)", transform: "rotate(135deg)" }}>✆</button>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>
            {enCurso ? "Colgar" : "Ahora no"}
          </div>
        </div>
        {!enCurso && (
          <div style={{ textAlign: "center" }}>
            {/* Deshabilitado hasta que llega el permiso de voz: descolgar antes deja la
                llamada entera con la voz del navegador. Ver `VOZ_ESPERA_MAX_MS`. */}
            <button onClick={onContestar} disabled={!lista} title="Contestar" aria-label="Contestar" style={{
              ...boton, background: "var(--green, #4caf50)",
              opacity: lista ? 1 : 0.4, cursor: lista ? "pointer" : "default",
            }}>✆</button>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>
              {lista ? "Contestar" : "Conectando…"}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function JarvisChat({
  mensajes, borrador, setBorrador, onEnviar, pensando,
  pendiente, onConfirmar, onDescartar, confirmando,
  escuchando, onDictar, habla, onHabla, finRef,
  enLlamada, faseLlamada, parcial, onLlamar, onColgar, contexto,
}) {
  const etiqueta = jarvisEtiquetaAccion(pendiente, contexto);
  const puedeEnviar = borrador.trim() && !pensando;
  const fase = FASES_LLAMADA[faseLlamada] || FASES_LLAMADA.escuchando;

  return (
    <>
      <div style={{
        display: "flex", flexDirection: "column", gap: 8,
        maxHeight: 340, overflowY: "auto", padding: "2px 0", marginBottom: 10,
      }}>
        {mensajes.length === 0 && (
          <div style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.6 }}>
            Pregúntale por tu agenda, tu sueño, el tiempo o el PC. También puede actuar:
            «enciende el PC», «apunta que tengo que llamar al dentista».
          </div>
        )}
        {mensajes.map((m, i) => <JarvisMensaje key={i} m={m} />)}
        {pensando && (
          <div style={{ fontSize: 13, color: "var(--accent)", animation: "pulse 1.5s infinite" }}>
            Pensando…
          </div>
        )}
        <div ref={finRef} />
      </div>

      {/* Lo que Jarvis propone pero no ejecuta. La etiqueta se construye con los
          argumentos reales, no con lo que el modelo haya dicho en su respuesta. */}
      {etiqueta && (
        <div style={{
          marginBottom: 10, padding: "10px 12px", borderRadius: 8,
          background: "var(--surface2)", border: "0.5px solid var(--accent2)",
        }}>
          <div style={{ fontSize: 13, color: "var(--text)", marginBottom: 8, whiteSpace: "pre-line" }}>{etiqueta}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onConfirmar} disabled={confirmando} style={{
              flex: 1, padding: "6px 10px", borderRadius: 6, fontSize: 13, cursor: "pointer",
              border: "none", background: "var(--accent)", color: "var(--bg)",
              opacity: confirmando ? 0.6 : 1,
            }}>{confirmando ? "Creando…" : "Confirmar"}</button>
            <button onClick={onDescartar} disabled={confirmando} style={{
              padding: "6px 10px", borderRadius: 6, fontSize: 13, cursor: "pointer",
              border: "0.5px solid var(--border)", background: "transparent", color: "var(--muted)",
            }}>Descartar</button>
          </div>
        </div>
      )}

      {/* En llamada no hay nada que escribir: el teclado sobra y lo que hace falta es
          ver en qué fase va y poder colgar de un toque. */}
      {enLlamada ? (
        <div style={{
          padding: "12px 14px", borderRadius: 10,
          background: "var(--surface2)", border: `0.5px solid ${fase.color}`,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{
              width: 8, height: 8, borderRadius: "50%", background: fase.color,
              animation: "pulse 1.5s infinite", flexShrink: 0,
            }} />
            <span style={{ fontSize: 13, color: fase.color, flex: 1 }}>{fase.texto}</span>
            <button type="button" onClick={onColgar} style={{
              padding: "6px 14px", borderRadius: 6, fontSize: 13, cursor: "pointer",
              border: "none", background: "#d4645a", color: "#fff", flexShrink: 0,
            }}>Colgar</button>
          </div>
          {parcial && (
            <div style={{ marginTop: 8, fontSize: 13, color: "var(--muted)", fontStyle: "italic" }}>
              {parcial}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={e => { e.preventDefault(); if (puedeEnviar) onEnviar(borrador); }}
              style={{ display: "flex", gap: 8 }}>
          <input
            value={borrador}
            onChange={e => setBorrador(e.target.value)}
            placeholder={escuchando ? "Escuchando…" : "Habla con Jarvis"}
            aria-label="Mensaje para Jarvis"
            disabled={pensando}
            style={{
              flex: 1, padding: "9px 12px", borderRadius: 8, fontSize: 14,
              border: "0.5px solid var(--border)", background: "var(--surface2)",
              color: "var(--text)", outline: "none", minWidth: 0,
            }}
          />
          {VOZ_NAVEGADOR && VOZ_SINTESIS && (
            <button type="button" onClick={onLlamar} title="Hablar como en una llamada" aria-label="Hablar como en una llamada" style={{
              padding: "0 12px", borderRadius: 8, fontSize: 15, cursor: "pointer",
              border: "0.5px solid var(--border)", background: "transparent",
              color: "var(--green)", flexShrink: 0,
            }}>📞</button>
          )}
          {VOZ_NAVEGADOR && (
            <button type="button" onClick={onDictar} title="Dictar" aria-label="Dictar" aria-pressed={escuchando} style={{
              padding: "0 12px", borderRadius: 8, fontSize: 15, cursor: "pointer",
              border: "0.5px solid var(--border)", background: escuchando ? "var(--accent)" : "transparent",
              color: escuchando ? "var(--bg)" : "var(--muted)", flexShrink: 0,
            }}>🎙</button>
          )}
          {VOZ_SINTESIS && (
            <button type="button" onClick={onHabla}
              title={habla ? "Silenciar a Jarvis" : "Que Jarvis conteste en voz alta"}
              aria-label="Que Jarvis conteste en voz alta" aria-pressed={habla} style={{
                padding: "0 12px", borderRadius: 8, fontSize: 15, cursor: "pointer",
                border: "0.5px solid var(--border)", background: habla ? "var(--accent)" : "transparent",
                color: habla ? "var(--bg)" : "var(--muted)", flexShrink: 0,
              }}>{habla ? "🔊" : "🔇"}</button>
          )}
          <button type="submit" disabled={!puedeEnviar} aria-label="Enviar" style={{
            padding: "0 14px", borderRadius: 8, fontSize: 14, flexShrink: 0,
            border: "none", background: "var(--accent)", color: "var(--bg)",
            cursor: puedeEnviar ? "pointer" : "default", opacity: puedeEnviar ? 1 : 0.4,
          }}>→</button>
        </form>
      )}
    </>
  );
}

// ── EL DÍA EN UNA LÍNEA DE TIEMPO ────────────────────────────────
// Eventos, sueño, entrenos, presencia, avisos y casa sobre un MISMO eje de 24 h, un
// carril por familia, con navegación a días anteriores. La razón de existir del
// widget es que se vean las COINCIDENCIAS —dormir mal la noche de una cita tarde—
// que hoy hay que cruzar a ojo entre seis widgets distintos.
//
// Toda la lógica (normalizar cada fuente, recortar lo que cruza la medianoche,
// resolver solapes y pasar a porcentajes) vive en src/lib/lineaTiempo.js; aquí solo
// se pinta. El componente está a nivel de módulo, no dentro de `Dashboard`, por la
// misma razón que el resto: uno definido en el cuerpo se recrearía como TIPO nuevo en
// cada tic del reloj y React remontaría su subárbol entero dos veces por minuto.
//
// Un carril del que no se sabe nada NO se pinta vacío: sale con el borde discontinuo
// y dice por qué no lo sabe. "No hay dato" y "no pasó nada" son cosas distintas y esa
// diferencia es el hilo conductor de todo el proyecto.
const LINEA_DIAS_ATRAS = 29;   // lo que cubre /health/metrics?days=30
const LINEA_ALTO_FILA  = 20;
const LINEA_ANCHO_MIN  = 640;  // en móvil el eje se desplaza en horizontal, no se aplasta

// AvisosDeHoy y DesgloseGasto se mudaron a src/components/dev/Estado.jsx con el resto
// del panel de estado del sistema (ver docs/ZONA_DEV.md).

function LineaCarril({ carril, ahora }) {
  const estado = textoEstadoCarril(carril);
  const alto   = Math.max(carril.filas, 1) * LINEA_ALTO_FILA + 4;
  return (
    <div style={{ marginBottom: 10 }}>
      {/* La etiqueta se queda pegada a la izquierda al desplazar el eje: sin esto, en
          móvil se pierde de vista justo cuando hace falta saber de qué carril es la
          barra que se está mirando. */}
      <div style={{
        position: "sticky", left: 0, width: "max-content", zIndex: 2,
        display: "flex", alignItems: "center", gap: 6, marginBottom: 3,
        background: "var(--surface)", paddingRight: 10,
      }}>
        <span style={{ fontSize: 12 }} aria-hidden="true">{carril.icono}</span>
        <span style={{
          fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase",
          color: "var(--muted2)",
        }}>{carril.etiqueta}</span>
        {estado && (
          <span style={{
            fontSize: 10, fontStyle: "italic",
            color: carril.conocido ? "var(--muted2)" : "var(--accent2)",
          }}>· {estado}</span>
        )}
        {carril.nota && (
          <span style={{ fontSize: 10, color: "var(--muted2)" }}>({carril.nota})</span>
        )}
      </div>
      <div
        role="group"
        aria-label={`${carril.etiqueta}: ${estado || `${carril.items.length + carril.sinHora.length} elementos`}`}
        style={{
          position: "relative", height: alto, borderRadius: 6,
          background: carril.conocido ? "var(--surface2)" : "transparent",
          border: carril.conocido ? "0.5px solid var(--border)" : "1px dashed var(--border2)",
        }}
      >
        {/* Rejilla cada 3 h: es lo que permite comparar de un vistazo dos carriles
            distintos sin seguir la barra hasta el eje de arriba. */}
        {[3, 6, 9, 12, 15, 18, 21].map(h => (
          <div key={h} style={{
            position: "absolute", left: `${(h / 24) * 100}%`, top: 0, bottom: 0,
            width: 1, background: "var(--border)",
          }} />
        ))}
        {ahora && (
          <div title="Ahora" style={{
            position: "absolute", left: `${ahora.izquierdaPct}%`, top: 0, bottom: 0,
            width: 1, background: "var(--accent)", opacity: 0.7,
          }} />
        )}
        {carril.items.map(it => (
          <div
            key={it.id}
            title={`${it.etiqueta} · ${it.horaTexto}${it.detalle ? ` · ${it.detalle}` : ""}`}
            aria-label={`${it.etiqueta}, ${it.horaTexto}${it.detalle ? `, ${it.detalle}` : ""}`}
            style={{
              position: "absolute",
              left: `${it.izquierdaPct}%`, width: `${it.anchoPct}%`,
              top: it.fila * LINEA_ALTO_FILA + 2, height: LINEA_ALTO_FILA - 4,
              background: it.tono === "atenuado" ? "transparent" : carril.color,
              border: `1px solid ${carril.color}`,
              opacity: it.tono === "atenuado" ? 0.55 : 0.9,
              // Esquina recta del lado por el que el tramo se sale del día: es lo que
              // hace visible que el sueño viene de ayer y no empezó a medianoche.
              borderRadius: 4,
              borderTopLeftRadius:     it.cortadoAntes   ? 0 : 4,
              borderBottomLeftRadius:  it.cortadoAntes   ? 0 : 4,
              borderTopRightRadius:    it.cortadoDespues ? 0 : 4,
              borderBottomRightRadius: it.cortadoDespues ? 0 : 4,
              overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis",
              fontSize: 10, lineHeight: `${LINEA_ALTO_FILA - 6}px`,
              color: it.tono === "atenuado" ? "var(--muted)" : "#14150f",
              padding: "0 4px",
            }}
          >{it.etiqueta}</div>
        ))}
      </div>
      {/* Lo que ocurrió pero no se sabe CUÁNDO. Va debajo del carril y no dentro: una
          sesión de entrenamiento sin hora colocada en un punto del eje sería una hora
          inventada, que es justo lo que este widget existe para no hacer. */}
      {carril.sinHora.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
          {carril.sinHora.map(it => (
            <span key={it.id} title={it.detalle || it.etiqueta} style={{
              fontSize: 10, padding: "1px 6px", borderRadius: 10,
              border: `1px dashed ${carril.color}`, color: "var(--muted)",
            }}>{it.etiqueta}{it.detalle ? ` · ${it.detalle}` : ""} · sin hora</span>
          ))}
        </div>
      )}
      {carril.resumen && (
        <div style={{ marginTop: 4, fontSize: 11, color: "var(--muted)" }}>
          {carril.resumen.texto}
          {carril.resumen.nota && (
            <span style={{ color: "var(--muted2)", fontStyle: "italic" }}> — {carril.resumen.nota}</span>
          )}
        </div>
      )}
    </div>
  );
}

// Memorizado: es el widget con más nodos del dashboard (seis carriles con sus tramos) y
// solo cambia cuando cambian sus datos o el minuto. Para que `memo` sirva, `Dashboard`
// le pasa `datos` y `cardStyle` con la misma identidad entre renders (ver `datosLinea`
// y `estilosTarjeta`); con objetos nuevos en cada render volvería a pintarse con cada
// tecla que se escribe a Jarvis.
const LineaDelDia = React.memo(function LineaDelDia({ dia, datos, onDia, cardStyle }) {
  const puedeAtras  = dia > desplazarDia(datos.hoy, -LINEA_DIAS_ATRAS);
  const puedeAlante = dia < datos.hoy;
  const botonNav = habilitado => ({
    background: "none", border: "0.5px solid var(--border)", borderRadius: 6,
    color: habilitado ? "var(--muted)" : "var(--muted2)", cursor: habilitado ? "pointer" : "default",
    fontSize: 13, padding: "2px 9px", opacity: habilitado ? 1 : 0.4,
  });
  return (
    <div style={cardStyle} data-card="dia_linea" key="dia_linea">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={s.sectionLabel}>El día · {etiquetaDia(dia, datos.hoy)}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 12 }}>
          <button type="button" aria-label="Día anterior" disabled={!puedeAtras}
                  onClick={() => onDia(desplazarDia(dia, -1))} style={botonNav(puedeAtras)}>‹</button>
          <button type="button" disabled={datos.esHoy} onClick={() => onDia(datos.hoy)}
                  style={{ ...botonNav(!datos.esHoy), fontSize: 11 }}>Hoy</button>
          <button type="button" aria-label="Día siguiente" disabled={!puedeAlante}
                  onClick={() => onDia(desplazarDia(dia, 1))} style={botonNav(puedeAlante)}>›</button>
        </div>
      </div>

      {/* Cuántos carriles se pudieron mirar de verdad. Un día con dos de seis carriles
          conocidos no es un día tranquilo: es un día sin datos, y hay que poder verlo
          antes de sacar ninguna conclusión de las coincidencias. */}
      <div style={{ fontSize: 11, color: "var(--muted2)", marginBottom: 8 }}>
        {datos.conocidos} de {datos.total} carriles con datos disponibles
      </div>

      <div
        role="region"
        tabIndex={0}
        aria-label={`Línea de tiempo de ${etiquetaDia(dia, datos.hoy)}`}
        className="la-linea-scroll"
        style={{ overflowX: "auto", overflowY: "hidden" }}
      >
        <div style={{ minWidth: LINEA_ANCHO_MIN, position: "relative" }}>
          <div style={{ position: "relative", height: 14, marginBottom: 4 }}>
            {datos.horas.map(h => (
              <span key={h.hora} style={{
                position: "absolute", left: `${h.izquierdaPct}%`,
                transform: h.izquierdaPct === 0 ? "none" : "translateX(-50%)",
                fontSize: 9, color: "var(--muted2)", fontFamily: "'DM Mono', monospace",
              }}>{h.etiqueta}</span>
            ))}
          </div>
          {datos.carriles.map(c => (
            <LineaCarril key={c.id} carril={c} ahora={datos.ahora} />
          ))}
        </div>
      </div>
    </div>
  );
});

// ── ESTILOS GLOBALES ─────────────────────────────────────────────
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@300;400;500&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  input, button, textarea, select { outline: none !important; box-shadow: none !important; -webkit-appearance: none; }
  /* La línea de arriba quita también el anillo del foco que llega con el tabulador, y
     sin él no hay forma de saber qué botón se va a pulsar. :focus-visible solo salta con
     el teclado, así que con el ratón o el dedo todo se ve igual que antes. */
  button:focus-visible, [role="button"]:focus-visible { outline: 1px solid var(--accent) !important; outline-offset: 2px; }
  input[type="search"]::-webkit-search-cancel-button { display: none; }
  :root {
    --bg: #0e0f11; --surface: #161719; --surface2: #1e1f22;
    --border: rgba(255,255,255,0.07); --border2: rgba(255,255,255,0.12);
    --text: #e8e6e0; --muted: #928f86; --muted2: #6e6b62;
    --accent: #c8a96e; --accent2: #8bb4d4; --green: #6aaa82;
    --node-line: rgba(200,169,110,0.3);
  }
  html, body, #root { height: 100%; background: var(--bg); }
  body { font-family: 'DM Sans', sans-serif; color: var(--text); }
  .la-time-input { transition: border-color 0.15s, box-shadow 0.15s; }
  .la-time-input:focus { border-color: var(--accent) !important; box-shadow: 0 0 0 3px rgba(200,169,110,0.14) !important; }
  .la-time-option { transition: background 0.1s, color 0.1s; }
  .la-time-option:hover { background: rgba(200,169,110,0.12); color: var(--accent); }
  ::-webkit-scrollbar { width: 4px; height: 4px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 2px; }
  @keyframes slideInRight { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
  @keyframes fadeInOverlay { from { opacity: 0; } to { opacity: 1; } }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
  @keyframes shimmer { 0% { background-position: -450px 0; } 100% { background-position: 450px 0; } }
  .la-skel { background: linear-gradient(90deg, rgba(255,255,255,0.03) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.03) 75%); background-size: 900px 100%; animation: shimmer 1.4s infinite linear; border-radius: 8px; }
  @keyframes nodeGlow { 0%, 100% { box-shadow: 0 0 8px rgba(200,169,110,0.4); } 50% { box-shadow: 0 0 16px rgba(200,169,110,0.7); } }
  body.resizing { cursor: se-resize !important; user-select: none !important; }
  body.dragging-widget { cursor: grabbing !important; user-select: none !important; }
  .widget-wrap { position: relative; min-width: 0; }
  .resize-handle {
    position: absolute; bottom: 5px; right: 5px;
    width: 20px; height: 20px; cursor: se-resize;
    display: flex; align-items: center; justify-content: center;
    opacity: 0; transition: opacity 0.15s; border-radius: 3px; z-index: 4;
  }
  .widget-wrap:hover .resize-handle { opacity: 0.35; }
  .resize-handle:hover { opacity: 1 !important; background: rgba(200,169,110,0.1); }
  .drag-handle {
    position: absolute; top: 8px; left: 8px; z-index: 5;
    cursor: grab; padding: 4px 5px; border-radius: 4px;
    opacity: 0; transition: opacity 0.15s;
    color: var(--muted); font-size: 11px; line-height: 1;
    background: rgba(14,15,17,0.7);
  }
  .widget-wrap:hover .drag-handle { opacity: 0.5; }
  .drag-handle:hover { opacity: 1 !important; color: var(--accent); }
  body.dragging-widget .drag-handle { opacity: 0 !important; }
  body.dragging-widget .resize-handle { opacity: 0 !important; }
  .snap-zone-bar { animation: fadeInOverlay 0.15s ease; }
  /* El eje del widget «El día» se desplaza en horizontal dentro de su card: en móvil
     un eje de 24 h no cabe, y aplastarlo haría ilegible justo lo que hay que ver.
     El foco se marca porque la región es desplazable con el teclado. */
  .la-linea-scroll { scrollbar-width: thin; -webkit-overflow-scrolling: touch; }
  .la-linea-scroll:focus-visible { outline: 1px solid var(--accent); outline-offset: 2px; }
  /* El momento del día, bajo el reloj. En escritorio todo en una línea que se parte si
     no cabe; en móvil (abajo) la frase no se parte nunca y los chips se desplazan. */
  .header-momento { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; min-width: 0; font-family: 'DM Sans', sans-serif; }
  .momento-texto { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; min-width: 0; font-size: 15px; line-height: 1.4; }
  .momento-saludo { color: var(--muted); white-space: nowrap; }
  .momento-frase { min-width: 0; }
  .momento-chips { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
  .momento-chip { flex-shrink: 0; padding: 6px 12px; border-radius: 999px; font-size: 12px; line-height: 1.3; font-family: 'DM Sans', sans-serif; white-space: nowrap; }
  button.momento-chip:hover { border-color: var(--accent) !important; color: var(--accent) !important; }
  button.momento-chip:focus-visible { outline: 1px solid var(--accent) !important; outline-offset: 2px; }
  @keyframes momentoDestello { 0% { box-shadow: 0 0 0 2px var(--accent); } 100% { box-shadow: 0 0 0 2px transparent; } }
  .momento-destello { animation: momentoDestello 1.2s ease-out; }
  @media (prefers-reduced-motion: reduce) {
    .momento-destello { animation: none; outline: 1px solid var(--accent); }
  }
  @media (max-width: 640px) {
    .clock { font-size: 42px !important; letter-spacing: -1px !important; }
    .dashboard-root { padding: 12px !important; gap: 12px !important; }
    /* «nowrap» no es redundante: una columna con «wrap» es multilínea, cada línea mide
       lo que su hijo más ancho y el stretch estira hasta ahí, así que la frase larga
       («Mañana empiezas a las…», de noche) desbordaba en vez de cortarse con elipsis. */
    .header-momento { flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: 8px; }
    .momento-texto { flex-direction: column; flex-wrap: nowrap; align-items: stretch; }
    .momento-saludo { font-size: 13px; }
    .momento-frase { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .momento-chips { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none; }
    .momento-chips::-webkit-scrollbar { display: none; }
    .momento-chip { min-height: 32px; display: inline-flex; align-items: center; }
    .timeline-inner { min-width: 280px !important; }
    .widget-wrap { width: 100% !important; }
    .col-left, .col-right { flex: 1 1 0 !important; min-width: 0 !important; }
    .col-divider { display: none !important; }
  }
`;

const DEFAULT_SPLITS  = { 2: [0.65], 3: [0.33, 0.67] };
const ACTIVE_COLUMNS  = { 2: ["left", "right"], 3: ["left", "center", "right"] };
const COLUMN_LABELS   = { left: "izquierda", center: "centro", right: "derecha" };

// Columna por defecto de cada widget. Tiene que cubrir TODOS los ids de
// ALL_DEFAULT_WIDGETS: quien no aparezca aquí cae en "left" al reconstruir una
// config guardada sin columna, aunque su default sea otro (le pasaba a
// `acciones_pc`, que nacía a la derecha y reaparecía a la izquierda).
const DEFAULT_COLUMNS = {
  jarvis:            "left",
  siguiente:         "left",
  timeline:          "left",
  dia_linea:         "left",
  weather:           "left",
  upcoming:          "left",
  entregas:          "right",
  uni:               "right",
  acciones_pc:       "right",
  casa:              "right",
  training:          "right",
  finanzas:          "right",
  ideas:             "right",
  clothing:          "right",
  libros:            "right",
  alarmas:           "left",
  health_wellness:   "left",
  health_sleep:      "right",
  health_heart:      "right",
  health_hrv:        "right",
  health_activity:   "right",
  health_workouts:   "right",
  health_hub:        "left",
  noche:             "left",
};

const ALL_DEFAULT_WIDGETS = [
  { id: "jarvis",            label: "Jarvis",            visible: true,  column: "left"  },
  { id: "siguiente",         label: "Lo siguiente",      visible: true,  column: "left"  },
  { id: "timeline",          label: "Hoy",               visible: true,  column: "left"  },
  { id: "dia_linea",         label: "El día",            visible: true,  column: "left"  },
  { id: "weather",           label: "Clima",             visible: true,  column: "left"  },
  { id: "upcoming",          label: "Próximos eventos",  visible: true,  column: "left"  },
  { id: "entregas",          label: "Entregas",          visible: true,  column: "right" },
  { id: "uni",               label: "Uni",               visible: true,  column: "right" },
  { id: "training",          label: "Entrenamiento",     visible: true,  column: "right" },
  { id: "finanzas",          label: "Finanzas",          visible: true,  column: "right" },
  { id: "ideas",             label: "Ideas",             visible: true,  column: "right" },
  { id: "clothing",          label: "Conteo ropa",       visible: true,  column: "right" },
  { id: "libros",            label: "Libros",            visible: true,  column: "right" },
  { id: "acciones_pc",       label: "Streaming PC",      visible: true,  column: "right" },
  { id: "casa",              label: "Casa",              visible: true,  column: "right" },
  { id: "alarmas",           label: "Alarmas",           visible: true,  column: "left"  },
  { id: "health_wellness",   label: "Bienestar semanal", visible: true,  column: "left"  },
  { id: "health_sleep",      label: "Sueño",             visible: true,  column: "right" },
  { id: "health_heart",      label: "Freq. cardíaca",    visible: false, column: "right" },
  { id: "health_hrv",        label: "HRV",               visible: false, column: "right" },
  { id: "health_activity",   label: "Actividad",         visible: false, column: "right" },
  { id: "health_workouts",   label: "Entrenamientos AW", visible: false, column: "right" },
  { id: "health_hub",        label: "Salud",             visible: true,  column: "left"  },
  { id: "noche",             label: "Anoche",            visible: true,  column: "left"  },
];

// Los widgets que viven de /health/metrics: [título de la tarjeta, de qué habla el
// «Reintentar»]. Si esa carga falla, todos se pintan como fallo (ver `renderWidget`).
const FALLO_SALUD = {
  health_wellness: ["Bienestar",          "el bienestar"],
  health_sleep:    ["Sueño",              "el sueño"],
  health_heart:    ["Frecuencia cardíaca", "la frecuencia cardíaca"],
  health_hrv:      ["HRV",                "la HRV"],
  health_activity: ["Actividad",          "la actividad"],
  health_workouts: ["Entrenamientos",     "los entrenamientos del reloj"],
  health_hub:      ["Salud",              "la salud"],
};

// Los botones de icono de cada alarma (✎, ✕). 44 px es el mínimo táctil de Apple: con
// 12 px, quitar la alarma de mañana estaba a un roce de pulsar «Editar».
const TOQUE_ALARMA = {
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  minWidth: 44, minHeight: 44, flexShrink: 0,
  fontSize: 15, color: "var(--muted2)", cursor: "pointer",
};

// «No lo sé» con su «Reintentar», para cualquier widget cuya lectura ha fallado. Es el
// camino de `FALLO_SALUD` sacado a componente: un fallo al leer se pinta como fallo,
// nunca como lista vacía. `que` nombra el botón («Reintentar leer el clima»): con varios
// widgets fallando a la vez, son varios «Reintentar» iguales en la misma pantalla.
function FalloLectura({ texto, que, onReintentar, estilo }) {
  return (
    <div style={{ color: "var(--muted)", fontSize: 13, ...estilo }}>
      {texto}{" "}
      <button
        onClick={onReintentar}
        aria-label={que ? `Reintentar leer ${que}` : undefined}
        style={{
          background: "none", border: "none", padding: 0, font: "inherit",
          color: "var(--accent)", cursor: "pointer",
        }}
      >
        Reintentar
      </button>
    </div>
  );
}

// Lo que dice una escritura que no ha entrado. Va al lado del botón que la lanzó: un
// aviso lejos de donde se tocó no se lee.
function AvisoEscritura({ texto, estilo }) {
  if (!texto) return null;
  return <div role="alert" style={{ fontSize: 12, color: "#d4645a", marginTop: 6, ...estilo }}>{texto}</div>;
}

// Pinta lo que devuelva `render`. Existe solo para que `renderWidget` ejecute el cuerpo
// del widget DENTRO de `WidgetProtegido`: un boundary atrapa lo que lanzan sus hijos al
// pintarse, no lo que lanza quien construye el JSX, y el switch de `renderWidget` corre
// en el render de `Dashboard`.
function Pintar({ render }) {
  return render();
}

// Un `ErrorBoundary` por widget (idea 6.4 de agosto). Sin él, una excepción en cualquier
// widget —un dato con una forma que no se esperaba— desmontaba el dashboard entero y
// dejaba la pantalla en negro, alarmas y Jarvis incluidos. Ahora se queda en su tarjeta
// con un «Reintentar», que vuelve a pintarlo con lo que haya en ese momento.
class WidgetProtegido extends React.Component {
  constructor(props) {
    super(props);
    this.state = { fallo: null };
  }

  static getDerivedStateFromError(fallo) {
    return { fallo };
  }

  render() {
    const { id, titulo, estilo, children } = this.props;
    if (!this.state.fallo) return children;
    return (
      <div style={estilo} data-card={id}>
        <div style={s.sectionLabel}>{titulo}</div>
        <div style={{ color: "var(--muted)", fontSize: 13 }}>
          «{titulo}» ha fallado al pintarse; el resto del dashboard sigue.{" "}
          <button
            onClick={() => this.setState({ fallo: null })}
            aria-label={`Reintentar pintar ${titulo}`}
            style={{
              background: "none", border: "none", padding: 0, font: "inherit",
              color: "var(--accent)", cursor: "pointer",
            }}
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }
}

// Carga una config de widgets desde localStorage, fusionándola con los defaults
// (para incorporar widgets nuevos que aún no estén guardados, en su sitio y no al
// final: ver `fusionarConfigWidgets`) y saneando cada entrada. Se usa tanto para el
// modo completo ("la_widget_config") como para el simplificado
// ("la_simple_widget_config"), que tienen selecciones independientes.
function loadWidgetConfig(storageKey) {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) return fusionarConfigWidgets(JSON.parse(saved), ALL_DEFAULT_WIDGETS, DEFAULT_COLUMNS);
  } catch { /* mejor esfuerzo: ignorar */ }
  return ALL_DEFAULT_WIDGETS.map(w => ({ ...w }));
}

// Los favoritos del widget «Casa»: una comodidad de quien mira, no estado compartido, así
// que van en localStorage. Si no se puede leer o escribir (modo privado, almacenamiento
// bloqueado), el widget sigue con los sugeridos por el backend.
const CLAVE_CASA_FAVORITOS = "la_casa_favoritos";
function leerFavoritosCasa() {
  try {
    const crudo = JSON.parse(localStorage.getItem(CLAVE_CASA_FAVORITOS) || "null");
    return Array.isArray(crudo) ? crudo.filter(x => typeof x === "string") : null;
  } catch { return null; }
}
function guardarFavoritosCasa(ids) {
  try {
    if (ids == null) localStorage.removeItem(CLAVE_CASA_FAVORITOS);
    else localStorage.setItem(CLAVE_CASA_FAVORITOS, JSON.stringify(ids));
  } catch { /* mejor esfuerzo: se quedan solo en esta pestaña */ }
}

// ── Constantes de presentación ────────────────────────────────────
// Todo esto vivía dentro del componente (o de `renderWidget`), así que se
// reconstruía entero en cada render — incluido el tic del reloj. Son valores fijos:
// aquí se crean una sola vez y además dejan de generar identidades nuevas que
// obligan a React a rehacer estilos en cada pasada.

// Etapas del job del agente PC, en orden: de ellas sale la barra de progreso.
const STAGES = ["heartbeat_online","job_claimed","login_ok","assignment_opened","enunciado_extracted","solver_started","result_saved","job_done"];
const STAGE_INDEX = new Map(STAGES.map((st, i) => [st, i]));
const STAGE_LABELS = {
  "heartbeat_online":     "Agente online",
  "job_claimed":          "Job recogido",
  "login_ok":             "Login en Alud OK",
  "assignment_opened":    "Entrega abierta",
  "enunciado_extracted":  "Enunciado de Moodle en el PC",
  "solver_started":       "Cowork iniciado",
  "result_saved":         "Instrucción enviada",
  "vpn_connecting":       "Conectando la VPN",
  "vpn_ready":            "VPN conectada",
  "vpn_error":            "VPN no disponible",
  "pantallas_ok":         "Pantallas preparadas",
  "pantallas_error":      "Pantallas sin cambiar",
  "streaming_starting":   "Lanzando Apollo",
  "streaming_ready":      "Apollo listo — abre Artemis",
  "job_done":             "Completado",
};
const JOB_STATUS_LABEL = {
  "pending":  "En cola — esperando agente",
  "claimed":  "Agente ha recogido el job",
  "running":  "En ejecución",
  "done":     "Completado",
  "failed":   "Error",
};

const INPUT_STYLE       = { padding: "9px 12px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 8, color: "var(--text)", fontSize: 13, fontFamily: "'DM Sans', sans-serif", width: "100%" };
const FIELD_LABEL_STYLE = { fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted2)", marginBottom: 6 };

// Qué hacer para ganar los puntos que faltan en cada componente del bienestar.
const POTENTIAL_VERBS = {
  "😴 Sueño": "Durmiendo más",
  "🚶 Pasos": "Caminando más pasos",
  "🔥 Energía": "Quemando más calorías activas",
  "🧍 De pie": "Pasando más horas de pie",
  "🪜 Pisos": "Subiendo más pisos",
  "❤️ HRV": "Mejorando tu recuperación (HRV)",
  "🫀 FC reposo": "Bajando tu FC en reposo",
  "💓 Recuperación cardio": "Mejorando tu recuperación cardio",
  "🫁 VO₂max": "Subiendo tu VO₂max",
  "🏃 FC caminando": "Bajando tu FC al caminar",
  "⚖️ % Grasa": "Bajando tu % de grasa",
  "☀️ Luz natural": "Saliendo más rato a la luz del día",
  "🌬️ Resp.": "Estabilizando tu frecuencia respiratoria",
};

// Explicación de cada fase del sueño (tooltip del widget).
const STAGE_TIPS = {
  deep: { label: "Sueño profundo (N3)", color: "#4a72b0", tip: "Restaura el cuerpo, consolida la memoria muscular y libera hormona del crecimiento. Es el más reparador. Óptimo: 13–23% del total (≈1–2h en 8h de sueño). Disminuye con la edad." },
  rem:  { label: "Sueño REM", color: "#8b68c4", tip: "Procesa emociones, consolida recuerdos y favorece la creatividad. Los sueños ocurren aquí. Óptimo: 20–25% del total (≈1.5–2h en 8h). Se acumula en la segunda mitad de la noche." },
  core: { label: "Sueño ligero (N1/N2)", color: "#4f8fa3", tip: "Fase de transición y procesamiento de información. Ocupa la mayor parte del sueño. Normal: 50–60% del total. Necesario para consolidar el ciclo de sueño." },
  awake:{ label: "Tiempo despierto", color: "var(--muted)", tip: "Microdespertares durante la noche. Normal: 10–30 min. Más de 45 min puede indicar apnea, estrés o mala higiene del sueño." },
};

// Color de cada tramo de `tramo()` (0 = mejor … 3 = peor). Los cortes viven en helpers
// (TRAMOS_*); aquí solo el color, para que ningún widget vuelva a llevar su copia de
// 85/70/55. Los dos primeros coinciden hoy (--green es #6aaa82): en los widgets
// siempre ha sido así, y el mapa del año los separa con la opacidad (OPACIDAD_TRAMO_MAPA).
const COLOR_TRAMO = ["var(--green)", "#6aaa82", "var(--accent)", "#d4645a"];
const OPACIDAD_TRAMO_MAPA = [1, 0.5, 0.9, 0.9];

const WORKOUT_ICONS = { Running:"🏃", Walking:"🚶", Cycling:"🚴", Swimming:"🏊", "Strength Training":"🏋️", HIIT:"⚡", Yoga:"🧘", Basketball:"🏀", Soccer:"⚽", Tennis:"🎾", Hiking:"🥾" };

// Widgets de salud que en modo simple se colapsan en un bloque con pestañas.
const HEALTH_TAB_LABELS = {
  health_wellness: "Bienestar",
  health_sleep:    "Sueño",
  health_activity: "Actividad",
  health_hrv:      "HRV",
  health_heart:    "FC",
  health_workouts: "Entrenos",
};

const DIAS_INICIAL = ["D","L","M","X","J","V","S"];

// Barra de mezcla de la cartera. Una clase que Indexa estrene y el backend no sepa
// clasificar cae en "otros" y se sigue viendo: desaparecer de la barra dejaría una
// cartera que no suma 100 % sin decir por qué.
const CLASES_CARTERA_COLOR = {
  acciones:  "var(--accent)",
  bonos:     "#4f8fa3",
  monetario: "#8b68c4",
  efectivo:  "#6aaa82",
  otros:     "var(--muted2)",
};
// Tipos de cuenta de Indexa. Un tipo nuevo cae a su nombre en crudo, que es feo pero
// cierto; inventarle una traducción sería peor.
const CUENTA_INDEXA_LABEL = {
  mutual: "Fondos", pension: "Pensiones", epsv: "EPSV", employment_plan: "Plan de empleo",
};
const CLASES_CARTERA_LABEL = {
  acciones: "Acciones", bonos: "Bonos", monetario: "Monetario",
  efectivo: "Efectivo", otros: "Otros",
};

// Colores del reparto del patrimonio (el donut). Paleta PROPIA y no la de la barra de
// mezcla a propósito: son dos preguntas distintas dentro de la misma tarjeta —una
// reparte por clase de activo, esta por sitio donde está el dinero— y compartir los
// colores haría que el oro de "acciones" significara otra cosa cinco líneas más abajo.
//
// El orden es fijo y cada porción se pinta por su POSICIÓN, no por su tamaño relativo:
// así el color de una fuente no cambia porque otra la adelante. Los tonos están
// elegidos para que dos contiguos se distingan también con daltonismo (comprobado con
// un validador de paletas: el par más justo queda en 8,9 ΔE en protanopia y 17,7 con
// visión normal). Son deliberadamente apagados, como el resto del dashboard.
//
// El oro (`--accent`) va en el quinto hueco y no en el primero justo por lo de arriba:
// es el color de "acciones" en la barra de mezcla, cuatro líneas más arriba en la misma
// tarjeta, y darlo también a la porción MÁS GRANDE del donut era pedir que se leyeran
// como lo mismo. En un hueco pequeño la coincidencia ya no salta a la vista.
//
// De la octava fuente en adelante todo cae en gris, que es lo mismo que hace la barra
// de mezcla con una clase de activo que no conoce.
const COLORES_PATRIMONIO = ["#7d9fd0", "#cf7a52", "#4fa38c", "#9b7fd4", "#c8a96e", "#c56f96", "#8aa85e"];
const colorPatrimonio = i => COLORES_PATRIMONIO[i] || "var(--muted2)";

/** Donut del reparto del patrimonio. Cada porción es un círculo con `stroke-dasharray`
 *  en vez de un `path` con arcos: la misma geometría sin trigonometría que revisar.
 *
 *  Fuera del componente principal por el mismo motivo que `DepartureWidget` (ver su
 *  comentario): definido dentro, cada render crearía un tipo de componente nuevo. */
function DonutPatrimonio({ tramos, tamano = 128 }) {
  // Qué porción tiene el puntero encima (su id), o `null` si ninguna. Es lo único que
  // hace falta guardar: el tooltip no sigue al ratón, se queda centrado sobre el donut.
  const [senalada, setSenalada] = useState(null);
  const R = 42, GROSOR = 15, C = 2 * Math.PI * R;
  // Hueco entre porciones para que dos colores contiguos no se toquen. Menos de los
  // 2 px de rigor porque con porciones del 0,7 % el hueco se comería la porción
  // entera: por debajo de 1,2 px de arco se deja ese mínimo visible antes que hacerla
  // desaparecer del dibujo (en la leyenda sale igual, con su porcentaje).
  const HUECO = 1.5;
  // Los arcos y su desfase se calculan ANTES de pintar, no acumulando dentro del map:
  // eso sería reasignar una variable del render desde un callback, que el compilador de
  // React prohíbe (y con razón — cuándo se llama ese callback no es cosa nuestra).
  const porciones = tramos.reduce((acc, t) => {
    const previa = acc[acc.length - 1];
    const arco   = (t.pct / 100) * C;
    return [...acc, { ...t, arco, desfase: previa ? previa.desfase + previa.arco : 0 }];
  }, []);
  const activa = porciones.find(t => t.id === senalada) || null;
  return (
    // `position: relative` porque el tooltip se coloca contra esta caja, no contra la
    // página: así no hay que calcular coordenadas del puntero ni corregir desbordes, y
    // el tooltip no puede salirse de la tarjeta por un lado.
    <div style={{ position: "relative", lineHeight: 0 }}
      onPointerLeave={() => setSenalada(null)}>
      {/* aria-hidden: la leyenda de al lado ya dice en texto lo mismo que el dibujo, con
          el nombre y el porcentaje de cada porción. Anunciarlo dos veces solo estorba, y
          el tooltip no añade ningún dato que no esté ya ahí salvo el importe. */}
      <svg viewBox="0 0 100 100" width={tamano} height={tamano} aria-hidden="true"
        data-donut="patrimonio" style={{ display: "block", flexShrink: 0 }}>
        {porciones.map((t, i) => {
          const largo = Math.max(t.arco - HUECO, 1.2);
          const viva  = t.id === senalada;
          return (
            // `onPointerDown` además de `onPointerEnter` por el móvil: sin ratón no hay
            // hover que valga, y el donut es justo donde están las porciones de un hilo
            // de ancho que no se pueden leer sin señalarlas.
            <circle key={t.id} cx="50" cy="50" r={R} fill="none"
              stroke={colorPatrimonio(i)}
              strokeWidth={viva ? GROSOR + 3 : GROSOR}
              strokeDasharray={`${largo.toFixed(2)} ${(C - largo).toFixed(2)}`}
              strokeDashoffset={(-t.desfase).toFixed(2)}
              transform="rotate(-90 50 50)"
              onPointerEnter={() => setSenalada(t.id)}
              onPointerDown={() => setSenalada(t.id)}
              // Las demás se apagan en vez de quedarse igual: con porciones de un 0,7 %
              // el engorde de 3 px no se ve, y el contraste con el resto sí.
              style={{ opacity: senalada && !viva ? 0.3 : 1, cursor: "default",
                transition: "opacity .12s ease, stroke-width .12s ease" }} />
          );
        })}
      </svg>
      {/* El tooltip va CENTRADO sobre el agujero del donut y no pegado al puntero: en un
          anillo de 128 px, uno que persiga al ratón tiembla más de lo que informa. El
          euro exacto viene aquí —ya no hay <title> nativo, que tardaba un segundo en
          salir y no se puede dar estilo— debajo del porcentaje, que es lo que se lee. */}
      {activa && (
        <div data-donut-tooltip="" style={{
          position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
          // `max-content` porque el contenedor mide lo que el donut (128 px) y sin esto
          // el tooltip hereda ese ancho y parte "12.500 €" en dos líneas. Sobresalir por
          // los lados del anillo es lo que se quiere: la tarjeta es mucho más ancha.
          pointerEvents: "none", width: "max-content", maxWidth: 200,
          textAlign: "center", lineHeight: 1.35,
          padding: "6px 9px", background: "var(--surface)", border: "0.5px solid var(--border2)",
          borderRadius: 6, boxShadow: "0 2px 10px rgba(0,0,0,0.35)",
        }}>
          <div style={{ fontSize: 11, color: "var(--text)" }}>{activa.etiqueta}</div>
          <div style={{ fontSize: 12, fontFamily: "'DM Mono', monospace", color: "var(--text)" }}>
            {formatoPorcentaje(activa.pct)}
          </div>
          <div style={{ fontSize: 10, fontFamily: "'DM Mono', monospace", color: "var(--muted2)" }}>
            {formatoEuros(activa.valor)}
          </div>
        </div>
      )}
    </div>
  );
}

const ROJO_FINANZAS = "#d4645a";
const colorSigno    = v => (v >= 0 ? "var(--green)" : ROJO_FINANZAS);

/** La serie de Indexa como dos líneas: lo que vale la cartera y lo que has puesto
 *  (aportado NETO), con el hueco relleno en verde o rojo. Debajo, de dónde salió el
 *  cambio del rango (lo puesto y lo que hizo el mercado) y los hitos de la plusvalía.
 *
 *  Fuera del componente principal por lo mismo que `DonutPatrimonio`: tiene estado
 *  propio (el rango y el punto señalado) y definido dentro lo perdería en cada render. */
function GraficaAportado({ serie, serieLarga, maximo }) {
  const W = 300, H = 110;
  const disponibles = useMemo(() => rangosDisponibles(serie, serieLarga), [serie, serieLarga]);
  // El rango se recuerda en el navegador por comodidad; si localStorage lanza (modo
  // privado, almacenamiento bloqueado) simplemente no se recuerda.
  const [elegido, setElegido] = useState(() => {
    try { return localStorage.getItem("la_finanzas_rango"); } catch { return null; }
  });
  // Uno guardado que ya no está disponible (la serie cambió, o viene de otra cuenta)
  // cae al de por defecto sin tocar lo guardado: si vuelve a estar, se vuelve a usar.
  const rango = disponibles.includes(elegido) ? elegido
    : disponibles.includes("1a") ? "1a" : (disponibles[0] || "3m");
  const [senalado, setSenalado] = useState(null);
  const elegir = id => {
    setElegido(id);
    setSenalado(null);
    try { localStorage.setItem("la_finanzas_rango", id); } catch { /* mejor esfuerzo: solo es una comodidad */ }
  };

  // Todo lo derivado va en un memo: el dashboard se re-renderiza con el tic del reloj y
  // esto recorre cientos de puntos. Los acumulados se calculan aquí dentro, no
  // reasignando variables del render desde un `map` (react-hooks/immutability).
  const g = useMemo(() => {
    const puntos = recortarSerie({ serie, serieLarga }, rango)
      .map(p => ({ ...p, t: Date.parse(p.fecha) }));
    const esc = escalaGrafica(puntos, W, H, 4);
    const xy  = (t, v) => `${esc.x(t).toFixed(2)},${esc.y(v).toFixed(2)}`;
    const conAportado = puntos.filter(p => p.aportado != null);
    // La línea de aportado se parte en cada día sin dato: unir los dos lados sería
    // dibujar un aportado que nadie ha dicho.
    const lineasAportado = [];
    let tramo = [];
    for (const p of puntos) {
      if (p.aportado == null) {
        if (tramo.length > 1) lineasAportado.push(tramo.join(" "));
        tramo = [];
      } else {
        tramo.push(xy(p.t, p.aportado));
      }
    }
    if (tramo.length > 1) lineasAportado.push(tramo.join(" "));
    const ultimoConAportado = conAportado[conAportado.length - 1];
    return {
      puntos,
      esc,
      xs:            puntos.map(p => esc.x(p.t)),
      lineaValor:    puntos.map(p => xy(p.t, p.valor)).join(" "),
      lineasAportado,
      poligonos:     tramosRelleno(puntos).map(tr => ({
        positivo: tr.positivo,
        puntos:   [...tr.puntos.map(p => xy(p.t, p.valor)),
                   ...[...tr.puntos].reverse().map(p => xy(p.t, p.aportado))].join(" "),
      })),
      hayAportado:   conAportado.length > 0,
      colorValor:    ultimoConAportado
        ? colorSigno(ultimoConAportado.valor - ultimoConAportado.aportado) : "var(--accent)",
      reparto:       repartoRango(puntos),
      caida:         mayorCaida(puntos),
      // El máximo es el de siempre, no el del rango: se compara con la serie entera.
      distancia:     distanciaMaximo(maximo, recortarSerie({ serie, serieLarga }, "todo")),
    };
  }, [serie, serieLarga, rango, maximo]);

  const senalar = e => {
    if (!g.xs.length) return;
    const caja = e.currentTarget.getBoundingClientRect();
    if (!caja.width) return;
    const x = ((e.clientX - caja.left) / caja.width) * W;
    const cerca = g.xs.reduce((mejor, xi, i) => (Math.abs(xi - x) < Math.abs(g.xs[mejor] - x) ? i : mejor), 0);
    setSenalado(cerca);
  };
  const punto   = senalado != null ? g.puntos[senalado] : null;
  const def     = RANGOS_CARTERA.find(r => r.id === rango);
  const esTodo  = rango === "todo";
  const mono    = { fontFamily: "'DM Mono', monospace" };
  const etiquetaEje = { position: "absolute", left: 0, fontSize: 10, color: "var(--muted2)", ...mono,
                        pointerEvents: "none", lineHeight: 1 };

  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11, marginBottom: 4, flexWrap: "wrap" }}>
        <span style={{ color: "var(--text)" }}>— Valor</span>
        {g.hayAportado ? (
          <span style={{ color: "var(--muted)" }}
            title="Lo que has metido menos lo que has sacado: descuenta retiradas y traspasos de salida">
            - - Aportado neto
          </span>
        ) : (
          <span style={{ color: "var(--muted2)" }}>Sin datos de aportaciones</span>
        )}
        {disponibles.length > 1 && (
          <span style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            {RANGOS_CARTERA.filter(r => disponibles.includes(r.id)).map(r => (
              <button key={r.id} onClick={() => elegir(r.id)} aria-pressed={r.id === rango}
                style={{
                  padding: "2px 8px", borderRadius: 5, fontSize: 11, letterSpacing: 0,
                  border: `0.5px solid ${r.id === rango ? "var(--accent)" : "var(--border2)"}`,
                  background: "transparent", cursor: "pointer",
                  color: r.id === rango ? "var(--accent)" : "var(--muted)",
                }}>{r.etiqueta}</button>
            ))}
          </span>
        )}
      </div>

      {/* pan-y: en el móvil, arrastrar en vertical sigue siendo hacer scroll de la página;
          solo el gesto horizontal recorre la gráfica. */}
      <div style={{ position: "relative", height: H, touchAction: "pan-y" }}
        onPointerMove={senalar} onPointerDown={senalar}
        onPointerLeave={() => setSenalado(null)} onPointerCancel={() => setSenalado(null)}>
        {/* aria-hidden: las líneas de debajo dicen en texto lo mismo que el dibujo. */}
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none"
          data-grafica="aportado" aria-hidden="true" style={{ display: "block" }}>
          {g.poligonos.map((pg, i) => (
            <polygon key={i} points={pg.puntos} opacity="0.18"
              fill={pg.positivo ? "var(--green)" : ROJO_FINANZAS} />
          ))}
          {g.lineasAportado.map((l, i) => (
            <polyline key={i} points={l} fill="none" stroke="var(--muted)" strokeWidth="1"
              strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          ))}
          <polyline points={g.lineaValor} fill="none" stroke={g.colorValor} strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {/* Las cifras del eje en HTML y no en <text>: con preserveAspectRatio="none" el
            texto del SVG se estiraría con la tarjeta. */}
        <span style={{ ...etiquetaEje, top: 0 }}>{formatoEuros(g.esc.max)}</span>
        <span style={{ ...etiquetaEje, bottom: 0 }}>{formatoEuros(g.esc.min)}</span>
        {punto && (
          <>
            <div style={{ position: "absolute", top: 0, bottom: 0, width: 0, pointerEvents: "none",
              left: `${(g.xs[senalado] / W) * 100}%`, borderLeft: "0.5px solid var(--border2)" }} />
            {/* Anclado arriba, en el lado contrario al punto, y no pegado al puntero: por
                lo mismo que el del donut, uno que persigue al dedo tiembla y lo tapa. */}
            <div data-grafica-tooltip="" style={{
              position: "absolute", top: 0, pointerEvents: "none", zIndex: 1,
              ...(g.xs[senalado] > W / 2 ? { left: 0 } : { right: 0 }),
              width: "max-content", maxWidth: 200, lineHeight: 1.45, fontSize: 11,
              padding: "6px 9px", background: "var(--surface)", border: "0.5px solid var(--border2)",
              borderRadius: 6, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", color: "var(--text)",
            }}>
              <div style={{ color: "var(--muted)" }}>{formatShortDate(punto.fecha)}</div>
              <div>Valor <span style={mono}>{formatoEuros(punto.valor)}</span></div>
              <div>Aportado <span style={mono}>{punto.aportado != null ? formatoEuros(punto.aportado) : "—"}</span></div>
              {punto.aportado != null && (
                <div>Mercado <span style={{ ...mono, color: colorSigno(punto.valor - punto.aportado) }}>
                  {formatoEuros(punto.valor - punto.aportado, { signo: true })}
                </span></div>
              )}
            </div>
          </>
        )}
      </div>

      {g.reparto && (
        <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6, lineHeight: 1.5 }}>
          {esTodo ? "Desde el inicio" : `En ${def?.etiqueta}`}: {formatoEuros(g.reparto.cambio, { signo: true })}
          {" · "}{formatoEuros(g.reparto.aportado, { signo: true })} puestos
          {" · "}<span style={{ color: colorSigno(g.reparto.mercado) }}>
            {formatoEuros(g.reparto.mercado, { signo: true })}
          </span> el mercado
        </div>
      )}

      {(g.distancia || g.caida) && (
        <div style={{ display: "flex", flexWrap: "wrap", columnGap: 4, fontSize: 11, color: "var(--muted2)",
          marginTop: 2, lineHeight: 1.5 }}>
          {/* El separador va pegado al final de la primera frase y no suelto: en una
              columna estrecha, un « · » suelto acababa solo en su propia línea. */}
          {g.distancia && (
            <span>
              {g.distancia.esHoy ? "Plusvalía en máximo histórico"
                : `A ${formatoEuros(g.distancia.euros)} del máximo de plusvalía (${formatShortDate(g.distancia.fecha)})`}
              {g.caida ? " ·" : ""}
            </span>
          )}
          {g.caida && (
            // En «Todo» los puntos antiguos son semanales y la caída sale por lo bajo: el
            // valle de un miércoles no está en la serie. Se dice en vez de callarlo.
            <span>
              Mayor caída{esTodo ? " (semanal)" : ""} del rango:{" "}
              {g.caida.pct != null ? formatoPorcentaje(g.caida.pct, { decimales: 1 }) : formatoEuros(g.caida.euros)}
              {" "}({formatShortDate(g.caida.desde)} → {formatShortDate(g.caida.hasta)}),{" "}
              {g.caida.recuperadaEn != null
                ? `recuperada en ${g.caida.recuperadaEn} ${g.caida.recuperadaEn === 1 ? "día" : "días"}`
                : "sin recuperar aún"}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// ── Preferencias de layout persistidas ───────────────────────────
// Se leen dos veces (estado + ref que usan los manejadores de arrastre), así que el
// parseo vive aquí una sola vez en lugar de copiado en cada inicializador.
function leerNumColumnas() {
  try { const s = localStorage.getItem("la_num_columns"); return s ? parseInt(s, 10) : 2; }
  catch { return 2; }
}

function leerColSplits() {
  try {
    const n = leerNumColumnas();
    const s = localStorage.getItem("la_col_splits");
    if (s) { const p = JSON.parse(s); if (Array.isArray(p) && p.length === n - 1) return p; }
    // migrar clave antigua
    const old = localStorage.getItem("la_column_split");
    if (old && n === 2) return [parseFloat(old)];
    return DEFAULT_SPLITS[n] || [0.65];
  }
  catch { return [0.65]; }
}

function leerBodyGoals() {
  try { const s = localStorage.getItem("la_body_goals"); return s ? JSON.parse(s) : {}; }
  catch { return {}; }
}

const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const totalMin = i * 30;
  return `${String(Math.floor(totalMin / 60)).padStart(2, "0")}:${String(totalMin % 60).padStart(2, "0")}`;
});

// Campo de fecha en formato DD/MM/AAAA fijo — independiente del locale del sistema/navegador
function DateInput({ value, onChange }) {
  const [text, setText] = useState(() => isoToDdMmYyyy(value));
  const nativoRef = useRef(null);
  // Resincronizar el texto cuando cambia la prop, sin efecto (evita un render en cascada)
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setText(isoToDdMmYyyy(value));
  }

  function commit(raw) {
    const m = /^\s*(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\s*$/.exec(raw);
    if (m) {
      const dd = parseInt(m[1], 10);
      const mm = parseInt(m[2], 10);
      const yyyy = m[3].length === 2 ? 2000 + parseInt(m[3], 10) : parseInt(m[3], 10);
      const d = new Date(yyyy, mm - 1, dd);
      if (d.getFullYear() === yyyy && d.getMonth() === mm - 1 && d.getDate() === dd) {
        const iso = `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
        setText(isoToDdMmYyyy(iso));
        if (iso !== value) onChange(iso);
        return;
      }
    }
    setText(isoToDdMmYyyy(value));
  }

  // El botón del calendario abre el selector nativo del navegador sin ceder el formato
  // del campo: lo que se ve y se escribe sigue siendo DD/MM/AAAA. `showPicker()` solo
  // se puede llamar sobre un `<input type="date">` de verdad, así que hay uno detrás,
  // invisible y sin recibir clics — el que los recibe es el botón.
  function abrirCalendario() {
    const el = nativoRef.current;
    if (!el) return;
    try { el.showPicker(); }
    catch { el.focus(); el.click(); }   // navegadores sin showPicker
  }

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <input
        type="text" inputMode="numeric" placeholder="DD/MM/AAAA" className="la-time-input"
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { commit(e.target.value); e.currentTarget.blur(); } }}
        style={{
          width: "100%", padding: "9px 32px 9px 12px", background: "var(--surface2)",
          border: "0.5px solid var(--border2)", borderRadius: 8, color: "var(--text)",
          fontSize: 14, fontFamily: "'DM Mono', monospace",
        }}
      />
      <input
        ref={nativoRef} type="date" tabIndex={-1} aria-hidden="true"
        value={value || ""}
        onChange={e => { if (e.target.value) onChange(e.target.value); }}
        style={{
          position: "absolute", top: 0, right: 0, width: 28, height: "100%",
          opacity: 0, pointerEvents: "none", border: "none", padding: 0,
        }}
      />
      <button type="button" onClick={abrirCalendario} title="Elegir en el calendario"
        aria-label="Elegir en el calendario"
        style={{
          position: "absolute", top: 0, right: 0, height: "100%", width: 30,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "transparent", border: "none", padding: 0, cursor: "pointer",
          color: "var(--muted)", fontSize: 13, lineHeight: 1,
        }}>
        📅
      </button>
    </div>
  );
}

// Campo de hora 24h: se puede escribir directamente o elegir de una lista pequeña y scrolleable
function TimeInput({ value, onChange }) {
  const [open, setOpen]   = useState(false);
  const [text, setText]   = useState(value || "");
  const wrapRef = useRef(null);
  // Resincronizar el texto cuando cambia la prop, sin efecto (evita un render en cascada)
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setText(value || "");
  }

  useEffect(() => {
    if (!open) return;
    const onOutside = e => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  function commit(raw) {
    const m = /^(\d{1,2})[:hH]?(\d{2})?$/.exec(raw.trim());
    if (m) {
      const hh = Math.min(23, parseInt(m[1], 10));
      const mm = m[2] ? Math.min(59, parseInt(m[2], 10)) : 0;
      const formatted = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
      setText(formatted);
      if (formatted !== value) onChange(formatted);
    } else {
      setText(value || "");
    }
  }

  return (
    <div ref={wrapRef} style={{ position: "relative", flex: 1 }}>
      <input
        type="text" className="la-time-input" inputMode="numeric" placeholder="HH:MM"
        value={text}
        onFocus={() => setOpen(true)}
        onChange={e => setText(e.target.value)}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { commit(e.target.value); setOpen(false); e.currentTarget.blur(); } }}
        style={{
          width: "100%", padding: "9px 10px", background: "var(--surface2)",
          border: "0.5px solid var(--border2)", borderRadius: 8, color: "var(--text)",
          fontSize: 14, fontFamily: "'DM Mono', monospace", textAlign: "center",
        }}
      />
      {open && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0,
          maxHeight: 160, overflowY: "auto", zIndex: 20,
          background: "var(--surface2)", border: "0.5px solid var(--border2)",
          borderRadius: 8, boxShadow: "0 12px 32px rgba(0,0,0,0.5)",
        }}>
          {TIME_OPTIONS.map(o => (
            <div key={o} className="la-time-option"
              onMouseDown={() => { commit(o); setOpen(false); }}
              style={{
                padding: "5px 10px", fontSize: 12, fontFamily: "'DM Mono', monospace",
                textAlign: "center", cursor: "pointer",
                color: o === text ? "var(--accent)" : "var(--text)",
              }}
            >{o}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── COMPONENTE PRINCIPAL ─────────────────────────────────────────
export default function Dashboard() {
  const [token]               = useState(() => localStorage.getItem("la_token") || "");
  const [now, setNow]         = useState(new Date());
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => {
    try { return localStorage.getItem("la_notifications") === "true" && Notification.permission === "granted"; } catch { return false; }
  });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [activeEventId, setActiveEventId] = useState(null);   // el id, no una copia: ver eventoDelDetalle
  // Por id y no por índice: con un filtro activo, el índice en la lista filtrada no es
  // el de la lista entera y se abría la tarjeta de otra idea.
  const [openIdea, setOpenIdea]       = useState(null);
  const [miembroAbierto, setMiembroAbierto] = useState(null);   // id de una fila de grupo desplegada
  const [busquedaIdeas, setBusquedaIdeas]   = useState("");
  const [etiquetaIdeas, setEtiquetaIdeas]   = useState(null);
  const [verTodasIdeas, setVerTodasIdeas]   = useState(false);
  const [grupoAbierto, setGrupoAbierto]     = useState(null);   // id de la cabeza del grupo
  const [borrandoIdea, setBorrandoIdea]     = useState(null);   // id pendiente del segundo toque
  const [grabarError, setGrabarError]       = useState("");     // por qué no se pudo empezar a grabar
  const [yaLoDijiste, setYaLoDijiste]       = useState(null);   // { nueva, anterior }
  // Empieza en "cargando" y no en null: así el efecto de carga no tiene que ponerlo a
  // mano (setState síncrono en un efecto, ver docs/FRONTEND.md).
  const [ideasEstado, setIdeasEstado]       = useState("cargando");   // "cargando" | "ok" | "error"
  // Preferencia de este navegador, como `la_training_days`: no viaja al backend.
  const [agruparIdeas, setAgruparIdeas]     = useState(() => {
    try { return localStorage.getItem("la_ideas_agrupar") === "1"; } catch { return false; }
  });
  const [borrarIdeaError, setBorrarIdeaError] = useState("");   // un borrado que el backend no confirmó
  const [allEvents, setAllEvents]     = useState([]);
  const [loading, setLoading]         = useState(true);
  const [slowBoot, setSlowBoot]       = useState(false);
  const [authNeeded, setAuthNeeded]   = useState(false);
  // Un fallo del calendario que NO es de sesión (Graph caído, backend desplegándose):
  // se dice con su texto en vez de ofrecer «Conectar Outlook», que no lo arregla.
  const [calendarError, setCalendarError] = useState("");
  const [ideas, setIdeas]             = useState([]);
  const [recording, setRecording]     = useState(false);
  const [processing, setProcessing]   = useState(false);
  // Sugerencia de evento detectada por GPT al capturar una idea ("el martes al
  // dentista"). Vive solo en la sesión: es una oferta de un toque justo después de
  // dictarla, no un dato que haya que persistir.
  const [eventoSugerido, setEventoSugerido] = useState(null);   // {ideaId, titulo, fecha, hora}
  const [sugerenciaEstado, setSugerenciaEstado] = useState(null); // null | "creando" | "ok" | "error"
  const [showTextIdea, setShowTextIdea]     = useState(false);
  const [textIdeaInput, setTextIdeaInput]   = useState("");
  const [textIdeaSubmitting, setTextIdeaSubmitting] = useState(false);
  const [textIdeaError, setTextIdeaError]   = useState(null);

  // ── Jarvis ──
  // La conversación vive en el cliente: el backend no guarda nada (ver /jarvis). Se
  // persiste en localStorage para que no se pierda al recargar, con el mismo try/catch
  // que el resto de claves `la_`.
  const [jarvisMensajes, setJarvisMensajes] = useState(() => {
    try {
      const guardado = JSON.parse(localStorage.getItem("la_jarvis_chat") || "[]");
      return Array.isArray(guardado) ? guardado.slice(-40) : [];
    } catch { return []; /* mejor esfuerzo: empezar en blanco */ }
  });
  const [jarvisBorrador, setJarvisBorrador]     = useState("");
  const [jarvisPensando, setJarvisPensando]     = useState(false);
  const [jarvisPendiente, setJarvisPendiente]   = useState(null);
  const [jarvisConfirmando, setJarvisConfirmando] = useState(false);
  const [jarvisEscuchando, setJarvisEscuchando] = useState(false);
  const [jarvisHabla, setJarvisHabla] = useState(() => {
    try { return localStorage.getItem("la_jarvis_voz") === "1"; } catch { return false; }
  });
  const jarvisFinRef = useRef(null);
  const jarvisVozRef = useRef(null);
  // La vista a pantalla completa (src/components/jarvis/) y su «potencia máxima»: el
  // turno lo piensa Opus en vez de Sonnet. Se recuerda porque es una preferencia, no un
  // estado de la conversación.
  const [jarvisHud, setJarvisHud] = useState(false);
  const [jacobo, setJacobo]   = useState(false);
  const [router, setRouter]   = useState(false);
  const [jarvisPotente, setJarvisPotente] = useState(() => {
    try { return localStorage.getItem("la_jarvis_potente") === "1"; } catch { return false; }
  });
  // Si la voz del navegador está leyendo una respuesta: es lo que mueve las barras del
  // reactor fuera de una llamada (en llamada lo dice `jarvisFase`).
  const [jarvisHablando, setJarvisHablando] = useState(false);
  // Lo que da el fotograma de la cámara de la vista J.A.R.V.I.S. cuando está encendida y
  // con «Jarvis ve»; null si no. En ref y no en estado: solo se lee al mandar un turno.
  const camaraRef = useRef(null);
  const ponerCapturador = useCallback((fn) => { camaraRef.current = fn; }, []);
  /** El fotograma de ahora, o nada. Va en el cuerpo del turno (`camara`). */
  const fotogramaCamara = () => {
    try {
      // Un texto (la frontal) o {b64, lado} (la trasera del móvil, «los ojos»).
      const f = camaraRef.current?.() || "";
      if (!f) return {};
      return typeof f === "string" ? { camara: f } : { camara: f.b64, camara_lado: f.lado };
    } catch { return {}; }
  };

  // ── Modo llamada ──
  // Hablar con Jarvis como por teléfono: escucha seguida, se envía solo al detectar que
  // has terminado la frase, contesta en voz y vuelve a escuchar. Todo el estado vivo va
  // en refs y no en useState porque lo leen los callbacks del reconocimiento de voz, que
  // se crean una vez y sobreviven a los renders: con estado normal leerían siempre el
  // valor del render en que nacieron.
  const [jarvisLlamada, setJarvisLlamada] = useState(false);
  const [jarvisFase, setJarvisFase]       = useState("escuchando");
  const [jarvisParcial, setJarvisParcial] = useState("");
  const llamadaRef  = useRef(false);   // la llamada sigue viva
  const recRef      = useRef(null);    // reconocimiento en curso
  const silencioRef = useRef(null);    // temporizador de "ha terminado de hablar"
  const buferRef    = useRef("");      // lo dicho en este turno
  const hablandoRef = useRef(false);   // Jarvis habla: el micro está cerrado (anti-eco)
  const reaperturasRef = useRef(0);    // veces seguidas que se ha reabierto sin oír nada
  // El barge-in: mientras Jarvis habla, el medidor de energía del micro (vozMicro.js).
  // No transcribe nada — solo decide si te has puesto a hablar encima.
  const bargeRef       = useRef(null);
  const bargeUmbralRef = useRef(BARGE_UMBRAL);   // se endurece solo si corta en falso
  const bargeFalsoRef  = useRef(null);           // temporizador del corte en falso
  // El transcriptor de pago, cuando lo hay. Mientras esté puesto, el micrófono NO se
  // cierra en toda la llamada: no hay `recRef` que abrir y cerrar por turnos, ni medidor
  // de energía que vigile, porque quien decide que te has puesto a hablar es el propio
  // transcriptor. Vale `null` cuando se escucha con el reconocimiento del navegador, que
  // sigue siendo el respaldo de todo esto (y el que no cuesta dinero).
  const scribeRef      = useRef(null);
  const scribePermisoRef = useRef(null);   // el token de un solo uso, pedido por adelantado
  // Lo que Jarvis LLEVA DICHO en voz alta este turno. Al cortarle, el evento `fin` no
  // llega nunca y sin esto su media respuesta no entraría en el historial: le dirías
  // «no, la otra» y el modelo no sabría de qué hablas.
  const dichoEnVozRef  = useRef("");
  const abortoTurnoRef = useRef(null);           // para cortar el SSE del turno cortado
  // Cada turno de voz lleva número. `speechSynthesis.cancel()` dispara el `onend` de lo
  // que estuviera sonando, así que sin esto el callback de una respuesta ya descartada
  // reabriría el micro justo cuando empieza a sonar la siguiente.
  const vozTurnoRef = useRef(0);
  // El número del último turno cuyo evento `fin` ya llegó. Cortarle antes o después de
  // `fin` no deja el historial igual: ver `historialTrasCorte`.
  const finDeTurnoRef = useRef(0);
  // La llamada entrante: lo que se ve al abrir el dashboard desde el aviso del móvil.
  // `null` es "no hay llamada". Con objeto se pinta la pantalla, y `estado` dice si está
  // sonando o si ya has descolgado — la pantalla NO se va al contestar: una llamada que
  // te devuelve a un panel de widgets a mitad de frase no es una llamada.
  const [llamadaEntrante, setLlamadaEntrante] = useState(null);
  // Por qué suena esta llamada, para poder decírselo al backend en cada turno. En una ref
  // y no en estado porque no se pinta: solo viaja en el cuerpo de `/jarvis`.
  const motivoLlamadaRef = useRef({ aviso: "", tipo: "" });
  // Lo que se contestó al botón «Arreglarlo» de la notificación, para poder enseñarlo.
  const [revisionAcuse, setRevisionAcuse] = useState("");
  // Si ya se puede descolgar. La máquina de Fly escala a cero, así que el permiso de voz
  // puede tardar 10-15 s en llegar mientras despierta; descolgar antes dejaba la llamada
  // ENTERA con la voz del navegador, porque `iniciarLlamada` mira el permiso una vez y
  // dentro del gesto (no puede esperar sin romper el desbloqueo de audio de iOS).
  const [vozLista, setVozLista] = useState(false);
  const [departureMap, setDepartureMap]           = useState({});
  const [departureLoadingId, setDepartureLoadingId] = useState(null);
  const [departurePickingId, setDeparturePickingId] = useState(null);
  const [classEvents, setClassEvents] = useState([]);
  const [clasesFallo, setClasesFallo] = useState(false);
  const [classesOpen, setClassesOpen] = useState(false);
  // Coche o andando, recordado por evento y con el último elegido de respaldo
  // (`recordarModo`). En un ref y no en estado: no se pinta, solo decide qué se pide.
  const [modoSalidaInicial] = useState(leerModoSalida);
  const modoSalidaRef = useRef(modoSalidaInicial);
  // Rutas ya pedidas solas, como `${key}|${modo}`: el efecto de «Lo siguiente» corre
  // con cada tic del reloj y esto es lo que le impide volver a pagar la misma.
  const salidaIntentosRef = useRef(new Set());

  // ── Widget «El día» ──
  // Qué jornada se está mirando, en ISO local. Arranca en hoy y se puede retroceder
  // hasta donde llegue /health/metrics (LINEA_DIAS_ATRAS).
  const [lineaDia, setLineaDia] = useState(() => fechaLocalISO(new Date()));
  // Estado de las fuentes que no carga nadie más. El `estado` importa tanto como el
  // dato: sin él, un carril vacío por un fallo de red se pintaría igual que una
  // jornada tranquila, que es justo la confusión que este widget no puede permitirse.
  const [lineaAvisos, setLineaAvisos] = useState({ estado: FUENTE_CARGANDO, datos: null });
  const [lineaTramos, setLineaTramos] = useState({ estado: FUENTE_CARGANDO, datos: null });
  const [lineaCasa, setLineaCasa]     = useState({ estado: FUENTE_CARGANDO, datos: null });
  const [lineaPresenciaAhora, setLineaPresenciaAhora] = useState(null);
  const [showCreateEvent, setShowCreateEvent] = useState(false);
  const [calendarsList, setCalendarsList]     = useState([]);
  const [eventForm, setEventForm] = useState({ subject: "", date: "", startTime: "", endTime: "", location: "", calendarId: "", alud_url: "" });
  const [eventCreating, setEventCreating]     = useState(false);
  const [eventCreateError, setEventCreateError] = useState(null);
  const [editingEventId, setEditingEventId]   = useState(null);
  const [wolModal, setWolModal]       = useState(null);   // entrega seleccionada
  const [wolStatus, setWolStatus]     = useState(null);   // 'loading' | 'ok' | 'error'
  const [pcModal, setPcModal]         = useState(false);  // panel "Streaming PC"
  const [pcStatus, setPcStatus]       = useState(null);   // 'loading' | 'ok' | 'error'
  const [pcError, setPcError]         = useState("");     // por qué no se pudo encolar
  const [pcAvisos, setPcAvisos]       = useState([]);     // encender/relanzar que el backend rechazó
  const [pcEstado, setPcEstado]       = useState(null);   // GET /pc/estado: lo que ha hecho caja
  const [pcMotores, setPcMotores]     = useState([]);     // quién recibió encender/relanzar: "caja" | "ha"
  const [pcDesde, setPcDesde]         = useState(0);      // cuándo se pidió el streaming (ms)
  const [pcReloj, setPcReloj]         = useState(0);      // la hora del último sondeo, para no leer Date.now() al pintar
  const [pcPower, setPcPower]         = useState(null);   // feedback apagar/suspender
  const [pcPowerMotor, setPcPowerMotor] = useState(null); // quién la ejecuta: "caja" | "ha"
  const [wolError, setWolError]       = useState("");     // por qué no se pudo encolar la entrega
  const [confirmShutdown, setConfirmShutdown] = useState(false); // confirmación de apagar
  const [weather, setWeather]         = useState(null);
  const [weatherFallo, setWeatherFallo] = useState(false);   // la última lectura del clima falló
  const [weatherIntento, setWeatherIntento] = useState(0);   // sube con cada «Reintentar»
  const [weatherExpanded, setWeatherExpanded] = useState(false);
  // {lat, lon} | false (sin permiso/soporte) | null (pendiente). Arranca en false
  // si el navegador no tiene geolocalización, para no hacer setState síncrono en el efecto.
  const [geo, setGeo] = useState(() =>
    (typeof navigator !== "undefined" && navigator.geolocation) ? null : false);
  const [agentState, setAgentState]   = useState(null);
  const [activeJobId, setActiveJobId] = useState(null);
  const [jobEvents, setJobEvents] = useState([]);
  const [jobTerminal, setJobTerminal] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [training, setTraining]           = useState(null);
  const [healthData, setHealthData]         = useState(null);
  // Con sesión iniciada, la carga de salud arranca en el mount: empezar ya en "cargando"
  // evita un setState síncrono dentro del efecto.
  const [healthLoading, setHealthLoading]   = useState(() => !!localStorage.getItem("la_token"));
  const [healthLastSync, setHealthLastSync] = useState(null);
  // Qué días estuvo puesto el reloj (lo calcula el backend en /health/metrics). Es la
  // diferencia entre "no hay dato" y "no se pudo medir", que hasta ahora solo sabía el
  // correo de la mañana.
  const [healthReloj, setHealthReloj]       = useState(null);
  // La última carga de /health/metrics falló (un 5xx o sin red). Sin esto, un 502 de
  // Supabase se guardaba como métricas vacías y siete widgets decían «Sin datos aún».
  const [healthFallo, setHealthFallo]       = useState(false);
  // Ajustes de salud: hoy solo la fecha del cambio de dispositivo. Las puntuaciones
  // comparan cada día contra la propia historia, así que sin este corte se estaría
  // midiendo la diferencia entre dos relojes y leyéndola como fisiología.
  const [healthAjustes, setHealthAjustes]   = useState(null);
  // Fecha a partir de la cual los datos son del aparato actual. `null` = nunca se ha
  // cambiado, y entonces todo se comporta igual que antes de que esto existiera.
  const corteDispositivo = healthAjustes?.cambio_dispositivo || null;
  const [dispositivoGuardando, setDispositivoGuardando] = useState(false);
  const [dispositivoError, setDispositivoError]         = useState("");   // el PATCH no entró
  const [dispositivoFecha, setDispositivoFecha] = useState("");
  const [dispositivoNombre, setDispositivoNombre] = useState("");
  const [wellnessView, setWellnessView]     = useState("weekly");
  const [scoreTooltip, setScoreTooltip]       = useState(false);
  const [sleepScoreTooltip, setSleepScoreTooltip] = useState(false);
  const [sleepExcluding, setSleepExcluding]       = useState(null); // date string being toggled
  const [sleepExcluirError, setSleepExcluirError] = useState("");   // anular/restaurar que no entró
  // Los tres salen del mismo `la_body_goals`: se lee una vez en vez de parsearlo
  // por separado en cada inicializador.
  const [bodyGoals, setBodyGoals] = useState(() => {
    const g = leerBodyGoals();
    return { targetWeight: g.targetWeight ?? 67, targetBodyFat: g.targetBodyFat ?? null };
  });
  const [bodyGoalWeight, setBodyGoalWeight] = useState(() => leerBodyGoals().targetWeight ?? 67);
  const [bodyGoalFat, setBodyGoalFat]       = useState(() => leerBodyGoals().targetBodyFat ?? "");
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [sessionDate, setSessionDate]     = useState(() => isoHoy());
  const [sessionHours, setSessionHours]   = useState("1");
  const [trainingLoading, setTrainingLoading] = useState(false);
  const [trainingError, setTrainingError]     = useState("");   // la última escritura que no entró
  const [trainingFallo, setTrainingFallo]     = useState(false); // la última lectura del resumen no llegó
  const [showSettings, setShowSettings]   = useState(false);
  const [sysStatus, setSysStatus]         = useState(null);   // panel de estado del sistema
  const [sysLoading, setSysLoading]       = useState(false);
  // `resumenEstado` de src/lib/dev.js, que llega al abrir ⚙ (ver el import de arriba).
  const [resumenEstado, setResumenEstado] = useState(null);
  // La zona de desarrollo (docs/ZONA_DEV.md). Es una vista aparte, no un modal: cuando
  // está abierta el dashboard no se pinta, pero su estado sigue vivo — por eso puede
  // pasarle las filas del semáforo que solo el dashboard conoce, sin volver a pedirlas.
  const [zonaDev, setZonaDev]             = useState(false);
  // Interruptor del resumen diario. Vive en el backend (Supabase) y no en localStorage:
  // quien manda el correo es el backend, que no ve el localStorage, y un flag en memoria
  // suya se borraría en el próximo cold start de Fly.
  const [briefCfg, setBriefCfg]           = useState(null);
  const [briefGuardando, setBriefGuardando] = useState(false);
  const [briefError, setBriefError]         = useState("");      // el PATCH del resumen no entró
  const [healthModalOpen, setHealthModalOpen] = useState(false);
  // Histórico largo, solo para el panel de patrones del modal (ver efecto de carga).
  const [healthLargo, setHealthLargo]         = useState(null);
  const [healthLargoFallo, setHealthLargoFallo] = useState(false);
  // El `reloj` de esa misma respuesta: el mapa del año lo necesita para no pintar como
  // días malos los que se midieron sin el reloj. Viene gratis en la petición que ya hay.
  const [healthLargoReloj, setHealthLargoReloj] = useState(null);
  const healthLargoPedido                     = useRef(false);
  const [simpleMode, setSimpleMode]       = useState(() => localStorage.getItem("la_simple_mode") === "1");
  // Dónde estás (`GET /presencia`), para el orden del modo simple en la uni y en el
  // gimnasio (`src/lib/lugares.js`). Y si ese orden está puesto: se puede quitar desde el
  // propio aviso de arriba, y se recuerda.
  const [presenciaAhora, setPresenciaAhora] = useState(null);
  const [ordenPorLugar, setOrdenPorLugar]   = useState(() => {
    try { return localStorage.getItem("la_orden_por_lugar") !== "0"; } catch { return true; }
  });
  const [simpleHealthTab, setSimpleHealthTab] = useState("health_wellness");
  const [orientation, setOrientation]     = useState(() =>
    (typeof window !== "undefined" && window.matchMedia("(orientation: portrait)").matches) ? "portrait" : "landscape");
  const [trainingSettingsPrice, setTrainingSettingsPrice] = useState("");
  const [trainingSettingsSpp, setTrainingSettingsSpp]     = useState("");
  const [trainingSettingsSaving, setTrainingSettingsSaving] = useState(false);
  const [trainingDays, setTrainingDays] = useState(() => {
    try { return JSON.parse(localStorage.getItem("la_training_days") || "[1,3,4,0]"); } catch { return [1,3,4,0]; }
  });
  // Conteo de ropa (widget temporal). Se persiste en el backend (Supabase); las
  // fotos van como data URL redimensionada en el navegador antes de subirlas.
  const [finanzas, setFinanzas]                 = useState(null);
  const [finanzasCargando, setFinanzasCargando] = useState(false);
  const [finanzasDetalle, setFinanzasDetalle]   = useState(false);   // posiciones desplegadas

  // Cartera manual de ETFs (Revolut, precio real vía Yahoo Finance).
  const [carteraEtf, setCarteraEtf]                 = useState(null);
  // Alarmas de respaldo. `null` mientras no se sabe: un widget que enseña "no tienes
  // ninguna" antes de haber preguntado le está diciendo a alguien que no va a sonar.
  const [alarmas, setAlarmas]                       = useState(null);
  // Que la última consulta de /alarmas falló. Aparte de `alarmas` a propósito: tratar el
  // fallo como lista vacía pintaba «Ninguna puesta» con una alarma a las 7:00.
  const [alarmasError, setAlarmasError]             = useState(false);
  // El parte del turno de noche. `null` mientras no se sabe y `{}` cuando no hay
  // ninguno: son cosas distintas y el widget dice una u otra, no la misma.
  const [parteNoche, setParteNoche]                 = useState(null);
  const [nocheError, setNocheError]                 = useState(null);   // {id, texto}: «Visto»/«Descartar» que no entró
  // `repetir`: días ISO (1 = lunes) en los que se repite. Vacío = una sola vez, y
  // entonces sí hace falta la fecha. `editando`: el id de la alarma que se está
  // cambiando — el mismo formulario sirve para poner y para editar, que es lo que evita
  // tener dos sitios donde escribir una hora y que uno de los dos valide distinto.
  const [alarmaError, setAlarmaError]               = useState("");     // una acción sobre una alarma que no entró
  const [borrandoAlarma, setBorrandoAlarma]         = useState(null);   // id pendiente del segundo toque del ✕
  const [alarmaForm, setAlarmaForm]                 = useState({ fecha: "", hora: "", etiqueta: "", repetir: [], editando: "", guardando: false, error: "" });
  // Cuánto se espera antes de despertar a la casa. Lo dice el backend (es suyo, va por
  // variable de entorno) para que la frase del widget no se quede mintiendo si cambia.
  const [alarmaEspera, setAlarmaEspera]             = useState(2);
  // «Déjame dormir»: qué día se saltaría y si ya está puesto. Lo calcula el backend
  // (es el que sabe la zona horaria); `null` = no hay nada que saltar en 24 h.
  const [alarmaDormir, setAlarmaDormir]             = useState(null);
  // El mando de la casa. `casaPedidos`: lo que se acaba de tocar y todavía no ha vuelto en
  // /casa/estado, por entidad ({ id, servicio, momento }); es lo que hace que la ficha
  // diga «pedido…» al instante. `casaAvisos`: el error de una ficha o el acuse de una
  // escena, que se borra solo a los pocos segundos.
  const [casa, setCasa]                             = useState({ estado: FUENTE_CARGANDO, datos: null });
  const [casaPedidos, setCasaPedidos]               = useState({});
  const [casaEditando, setCasaEditando]             = useState(false);
  const [casaBusca, setCasaBusca]                   = useState("");
  const [casaConfirmar, setCasaConfirmar]           = useState(null);
  const [casaAvisos, setCasaAvisos]                 = useState({});
  const [casaFavoritos, setCasaFavoritos]           = useState(leerFavoritosCasa);
  const [carteraEtfCargando, setCarteraEtfCargando] = useState(false);
  // Formulario de "+ Añadir aportación", uno por ticker: { [ticker]: { abierto, fecha, importe, guardando } }
  const [etfAportForm, setEtfAportForm] = useState({});

  const [clothing, setClothing]                 = useState([]);
  const [showClothingForm, setShowClothingForm] = useState(false);
  const [clothingName, setClothingName]         = useState("");
  const [clothingPrice, setClothingPrice]       = useState("");
  const [clothingCurrency, setClothingCurrency] = useState("EUR");
  const [clothingPhoto, setClothingPhoto]       = useState(null);
  const [clothingSaving, setClothingSaving]     = useState(false);
  const [clothingError, setClothingError]       = useState(null); // mensaje de fallo al guardar
  const [clothingZoom, setClothingZoom]         = useState(null); // data URL en pantalla completa

  // Uni: las asignaturas de este curso con nota y entregas (`GET /moodle/uni`).
  const [uni, setUni]                           = useState(null);
  const [uniEstado, setUniEstado]               = useState("cargando"); // cargando | ok | error

  // Libros leídos: la lista, el formulario de alta y el autocompletado del título.
  const [libros, setLibros]                     = useState([]);
  const [librosEstado, setLibrosEstado]         = useState("cargando"); // cargando | ok | error
  const [showLibroForm, setShowLibroForm]       = useState(false);
  const [libroTitulo, setLibroTitulo]           = useState("");
  const [libroAutor, setLibroAutor]             = useState("");
  const [libroPortada, setLibroPortada]         = useState(null);       // viene de la sugerencia elegida
  const [libroEstadoNuevo, setLibroEstadoNuevo] = useState("leyendo");  // leyendo | terminado | pendiente
  const [libroEmpezado, setLibroEmpezado]       = useState(() => isoHoy());
  const [libroTerminado, setLibroTerminado]     = useState(() => isoHoy());
  const [libroSugerencias, setLibroSugerencias] = useState([]);
  const [libroSaving, setLibroSaving]           = useState(false);
  const [libroError, setLibroError]             = useState(null);
  const [libroEditando, setLibroEditando]       = useState(null);       // id del libro con las fechas abiertas
  const [isEditMode, setIsEditMode]       = useState(false);
  const [draggingId, setDraggingId]       = useState(null);
  const [dragPos, setDragPos]             = useState(null);
  const [dragOverId, setDragOverId]       = useState(null);
  const [dragOverSide, setDragOverSide]   = useState("after");
  const [numColumns, setNumColumns] = useState(leerNumColumnas);
  const numColumnsRef               = useRef(leerNumColumnas());
  const [colSplits, setColSplits]   = useState(leerColSplits);
  const colSplitsRef                = useRef(leerColSplits());
  // Dos selecciones de widgets independientes: la del modo completo y la del
  // modo simplificado. El panel de ajustes edita la que corresponde al modo
  // activo, así cada modo recuerda sus propios widgets.
  const [widgetConfig, setWidgetConfig]             = useState(() => loadWidgetConfig("la_widget_config"));
  const [simpleWidgetConfig, setSimpleWidgetConfig] = useState(() => loadWidgetConfig("la_simple_widget_config"));

  const mediaRecorderRef = useRef(null);
  const chunksRef        = useRef([]);
  // Eventos de los que ya se ha lanzado la notificación de "en 15 min".
  const notificadosRef   = useRef(new Set());
  // Cuándo empezó a seguirse el job actual, para el techo de una hora.
  const jobInicioRef     = useRef({ id: null, t: 0 });
  // Sondeos que llevan viendo el job fallado sin el motivo todavía (ver cierreDeJob).
  const jobSinMotivoRef  = useRef(0);
  // Un doble toque en «Abrir streaming» creaba dos jobs: el segundo toque llega antes de
  // que el modal tape el botón.
  const streamingEnCursoRef = useRef(false);
  const resizeDragRef    = useRef(null);
  const dragStateRef     = useRef(null);

  useEffect(() => { colSplitsRef.current = colSplits; numColumnsRef.current = numColumns; }, [colSplits, numColumns]);

  // CSS global
  useEffect(() => {
    if (document.getElementById("dashboard-global-css")) return;
    const style = document.createElement("style");
    style.id = "dashboard-global-css";
    style.textContent = GLOBAL_CSS;
    document.head.appendChild(style);
  }, []);

  // Reloj. Se engancha al cambio de minuto en vez de tirar cada 30 s: el reloj muestra
  // HH:MM, así que la mitad de aquellos tics no cambiaba nada y la otra mitad llegaba
  // con hasta 30 s de retraso. Cada tic re-renderiza el dashboard entero (de `now`
  // cuelgan los estados "en curso"/"pasado" de los eventos), así que el ahorro es real
  // y además la hora pasa a cambiar en el segundo exacto.
  useEffect(() => {
    let id;
    const programarSiguienteMinuto = () => {
      const ahora = new Date();
      const restanteMs = 60_000 - (ahora.getSeconds() * 1000 + ahora.getMilliseconds());
      id = setTimeout(() => { setNow(new Date()); programarSiguienteMinuto(); }, restanteMs);
    };
    programarSiguienteMinuto();
    return () => clearTimeout(id);
  }, []);

  // Cerrar ajustes / modal de salud con Escape
  useEffect(() => {
    const handler = e => { if (e.key === "Escape") { setShowSettings(false); setHealthModalOpen(false); } };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  // Detectar orientación del dispositivo (para el modo simplificado)
  useEffect(() => {
    const mq = window.matchMedia("(orientation: portrait)");
    const handler = e => setOrientation(e.matches ? "portrait" : "landscape");
    mq.addEventListener?.("change", handler);
    return () => mq.removeEventListener?.("change", handler);
  }, []);

  function toggleSimpleMode() {
    setSimpleMode(v => {
      const nv = !v;
      localStorage.setItem("la_simple_mode", nv ? "1" : "0");
      if (nv) setIsEditMode(false);
      return nv;
    });
  }

  // Cargar eventos. Como el resto de cargas, solo con sesión: sin token la pantalla
  // que se pinta es la de login, y estas llamadas solo servían para despertar la
  // máquina de Fly y recibir un 401.
  function loadEvents() {
    return apiFetch(`${API}/calendar/events`, { headers: authHeaders() })
      // Un 5xx con cuerpo JSON (`{detail}`) no trae `error` ni `events`, y `leerCalendario`
      // lo habría leído como una agenda vacía: «Sin eventos» con el backend roto.
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(data => {
        // Las dos marcas se reescriben en CADA carga, también en la buena: antes solo se
        // ponían a true, y un fallo pasajero dejaba «Conectar Outlook» pegado hasta
        // recargar la página aunque las cargas siguientes trajeran los eventos.
        const cal = leerCalendario(data);
        setAuthNeeded(cal.reconectar);
        setCalendarError(cal.error);
        if (cal.eventos) setAllEvents(cal.eventos);
        setLoading(false);
      })
      .catch(() => {
        // Sin respuesta legible (backend caído o desplegándose, página de error del
        // túnel) no se sabe nada de la sesión de Outlook, así que no se toca.
        setCalendarError("No se ha podido cargar el calendario");
        setLoading(false);
      });
  }
  useEffect(() => { if (token) loadEvents(); }, [token]);

  // El backend (Fly.io) escala a cero: el primer arranque tarda ~10-15s. Si la carga
  // inicial se demora, avisamos de que se está "despertando el servidor".
  useEffect(() => {
    // El aviso solo se pinta dentro del skeleton (gated por `loading`), así que
    // basta con cancelar el timeout al terminar la carga.
    if (!loading) return;
    const id = setTimeout(() => setSlowBoot(true), 4000);
    return () => clearTimeout(id);
  }, [loading]);

  function openCreateEvent() {
    setEventForm({ subject: "", date: isoHoy(), startTime: "09:00", endTime: "09:30", allDay: false, dias: 1, location: "", calendarId: "", alud_url: "" });
    setEditingEventId(null);
    setEventCreateError(null);
    setShowCreateEvent(true);
    if (calendarsList.length === 0) {
      apiFetch(`${API}/calendar/calendars`, { headers: authHeaders() })
        .then(r => r.json())
        .then(data => { if (Array.isArray(data)) setCalendarsList(data); })
        .catch(() => {});
    }
  }

  function openEditEvent(ev) {
    setEventForm(formularioDesdeEvento(ev));
    setEditingEventId(ev.id);
    setEventCreateError(null);
    setShowCreateEvent(true);
  }

  function closeEventModal() {
    if (eventCreating) return;
    setShowCreateEvent(false);
    setEditingEventId(null);
  }

  async function submitCreateEvent() {
    if (eventCreating) return;
    const { subject, date, startTime, endTime, calendarId, allDay } = eventForm;
    if (!subject.trim() || !date || (!allDay && (!startTime || !endTime))) {
      setEventCreateError(allDay ? "Completa título y fecha" : "Completa título, fecha y horas");
      return;
    }
    setEventCreating(true);
    setEventCreateError(null);
    try {
      const payload = cuerpoEvento(eventForm);
      let r;
      if (editingEventId) {
        r = await apiFetch(`${API}/calendar/events/${editingEventId}`, {
          method: "PATCH",
          headers: jsonHeaders(),
          body: JSON.stringify(payload),
        });
      } else {
        payload.calendar_id = calendarId || null;
        r = await apiFetch(`${API}/calendar/events`, {
          method: "POST",
          headers: jsonHeaders(),
          body: JSON.stringify(payload),
        });
      }
      // Un 422 (la validación del backend) trae `{detail}` y no `error`: mirando solo
      // `error`, se cerraba el formulario como si el evento se hubiera creado.
      const data = await r.json().catch(() => ({}));
      if (!r.ok || data.error) {
        setEventCreateError(data.error || textoErrorApi(r.status, data));
      } else {
        setShowCreateEvent(false);
        setEditingEventId(null);
        await loadEvents();
      }
    } catch {
      setEventCreateError("Error de conexión con el backend");
    }
    setEventCreating(false);
  }

  // Cargar clases. «Lo siguiente» y «Entregas» lo dicen si falla: sin esto, una clase (o
  // una entrega del calendario de clases) que no se pudo leer se quedaría fuera sin
  // rastro, y el widget afirmaría otra cosa con toda seguridad. El fallo se reescribe en
  // cada carga, también en la buena, para que un reintento que sale bien lo quite.
  function loadClases() {
    return apiFetch(`${API}/calendar/classes`, { headers: authHeaders() })
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(data => {
        if (Array.isArray(data.events)) setClassEvents(data.events);
        setClasesFallo(!!data.error || !Array.isArray(data.events));
      })
      .catch(() => setClasesFallo(true));
  }
  useEffect(() => { if (token) loadClases(); }, [token]);

  // Las entregas salen de los dos calendarios: se relee el que falló.
  function reintentarEntregas() {
    if (authNeeded || calendarError) loadEvents();
    if (clasesFallo) loadClases();
  }

  // Cargar resumen entrenamiento
  useEffect(() => { if (token) loadTraining(); }, [token]);

  // Cargar la cartera de Indexa
  useEffect(() => { if (token) loadFinanzas(); }, [token]);

  // Cargar la cartera manual de ETFs
  useEffect(() => { if (token) loadCarteraEtf(); }, [token]);
  useEffect(() => { if (token) loadAlarmas(); }, [token]);
  // El parte se carga una vez y no se refresca solo: lo escribe un proceso que
  // corre a las tres de la mañana, así que no cambia mientras lo miras.
  useEffect(() => { if (token) loadParteNoche(); }, [token]);
  // Mientras haya alguna alarma viva, el widget se refresca cada minuto: si no, una
  // alarma que empieza a insistir no se vería moverse en una pantalla ya abierta, que
  // es exactamente cuando la estás mirando. Sin nada vivo no hay temporizador.
  // Con la última consulta fallida también: si no, un fallo en la primera carga no se
  // corregía nunca solo.
  useEffect(() => {
    if (!token || (!alarmas?.length && !alarmasError)) return;
    const t = setInterval(loadAlarmas, 60000);
    return () => clearInterval(t);
  }, [token, alarmas?.length, alarmasError]);

  // Cargar datos de salud
  useEffect(() => { if (token) loadHealth(); }, [token]);

  // Mismo criterio que `loadTraining`: `apiFetch` no lanza con un 5xx, así que sin mirar
  // `r.ok` el `{detail}` de un 502 se leía como respuesta buena, `data.metrics` salía
  // `undefined` y se guardaba `{}`: siete widgets diciendo «Sin datos aún» con el
  // histórico entero en Supabase. Un fallo deja lo que hubiera y se dice.
  async function loadHealth() {
    try {
      const r = await apiFetch(`${API}/health/metrics?days=30`, { headers: authHeaders() });
      if (!r.ok) { setHealthFallo(true); return; }
      const data = await r.json();
      setHealthData(data.metrics || {});
      setHealthLastSync(data.last_sync || null);
      // Qué días estuvo puesto el reloj. `null` si el backend no lo manda (no es lo
      // mismo que "no lo llevaste": es que no se sabe), y las conclusiones lo tratan
      // como tal.
      setHealthReloj(data.reloj || null);
      setHealthAjustes(data.ajustes || null);
      setHealthFallo(false);
    } catch {
      setHealthFallo(true);
    } finally {
      setHealthLoading(false);
    }
  }

  function reintentarSalud() {
    setHealthLoading(true);
    loadHealth();
  }

  // Histórico largo para el panel de patrones. Se pide APARTE y solo al abrir el
  // modal, no en la carga inicial: un año de métricas es bastante más payload que 30
  // días y no hace falta para pintar el dashboard. Se pide una sola vez por sesión.
  //
  // El guard de "ya pedido" va en un ref y no en un estado a propósito: marcarlo con
  // setState obligaría a llamarlo en el cuerpo del efecto, que es justo lo que
  // prohíbe react-hooks. El estado de carga se deriva más abajo, no se guarda.
  useEffect(() => {
    if (!token || !healthModalOpen || healthLargoPedido.current) return;
    healthLargoPedido.current = true;
    apiFetch(`${API}/health/metrics?days=${HEALTH_DIAS_PATRONES}`, { headers: authHeaders() })
      // Un 5xx también es fallo, no un año vacío (el mismo error que la carga de arriba).
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(data => { setHealthLargo(data.metrics || {}); setHealthLargoReloj(data.reloj || null); })
      .catch(() => setHealthLargoFallo(true));
  }, [token, healthModalOpen]);

  // ¿Está puesto el widget «El día»? Sus dos llamadas propias solo se hacen si se va a
  // pintar: son datos que ningún otro widget necesita y no tienen por qué pesar en la
  // carga inicial de quien lo tenga oculto.
  const lineaVisible = useMemo(
    () => (simpleMode ? simpleWidgetConfig : widgetConfig)
      .some(w => w.id === "dia_linea" && w.visible !== false),
    [simpleMode, simpleWidgetConfig, widgetConfig],
  );

  // ── «Lo siguiente» ──
  // Lo próximo con hora, recalculado con el tic del reloj: lo que está en curso deja de
  // estarlo y lo siguiente pasa a ser otra cosa sin que nadie recargue nada.
  const compromiso = useMemo(
    () => proximoCompromiso(allEvents, classEvents, now, { marcadorEntregas: ENTREGAS_MARKER }),
    [allEvents, classEvents, now],
  );
  const estadoAgenda = authNeeded ? "error" : loading ? "cargando" : "ok";
  // Mismo patrón que `lineaVisible`: oculto en el modo activo, no pide nada.
  const siguienteVisible = useMemo(
    () => (simpleMode ? simpleWidgetConfig : widgetConfig)
      .some(w => w.id === "siguiente" && w.visible !== false),
    [simpleMode, simpleWidgetConfig, widgetConfig],
  );

  // La hora de salida del siguiente se pide SOLA, una vez, cuando entra en la ventana
  // de las reglas de «sal ya» (VENTANA_SALIDA_MIN): la misma en que el backend la
  // calcula para avisar, así que con su caché de 10 min las dos cosas son una sola
  // petición a Google. El efecto corre con cada tic, pero el Set de intentos hace que
  // el tic no vuelva a pedir: una ruta nueva solo llega con ↺ (a mano) o recargando.
  // Espera a la geolocalización, igual que el clima, para no calcular dos veces.
  const siguienteSalida = compromiso.siguiente;
  useEffect(() => {
    if (!token || !siguienteVisible || geo === null || !siguienteSalida) return;
    const { key, lugar, inicio, raw } = siguienteSalida;
    if (!lugar || esUbicacionOnline(lugar)) return;
    const faltan = (inicio.getTime() - now.getTime()) / 60000;
    if (faltan <= 0 || faltan > VENTANA_SALIDA_MIN) return;
    if (departureMap[key] || departureLoadingId !== null || departurePickingId === key) return;
    const modo = modoPara(modoSalidaRef.current, key);
    if (salidaIntentosRef.current.has(`${key}|${modo}`)) return;
    fetchDeparture({ ...raw, loc: lugar }, modo, { automatico: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a propósito: ver arriba
  }, [token, siguienteVisible, geo, siguienteSalida?.key, now]);

  useEffect(() => {
    if (!token || !lineaVisible) return;
    let vivo = true;
    // /avisos/enviados y no /avisos/estado: éste solo da el recuento del día en curso,
    // aquél da la hora real de cada aviso (de cualquier día) — es lo que permite
    // colocar un punto en el eje en vez de un simple resumen.
    apiFetch(`${API}/avisos/enviados?dia=${lineaDia}`, { headers: authHeaders() })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => { if (vivo) setLineaAvisos({ estado: FUENTE_OK, datos: d.avisos || [] }); })
      .catch(() => { if (vivo) setLineaAvisos({ estado: FUENTE_ERROR, datos: null }); });
    // Los tramos de presencia y las acciones de la casa: las dos fuentes con hora de
    // esos dos carriles. Piden por día, igual que los avisos.
    apiFetch(`${API}/presencia/tramos?dia=${lineaDia}`, { headers: authHeaders() })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => { if (vivo) setLineaTramos({ estado: FUENTE_OK, datos: d.tramos || [] }); })
      .catch(() => { if (vivo) setLineaTramos({ estado: FUENTE_ERROR, datos: null }); });
    apiFetch(`${API}/casa/acciones?dia=${lineaDia}`, { headers: authHeaders() })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => { if (vivo) setLineaCasa({ estado: FUENTE_OK, datos: d.acciones || [] }); })
      .catch(() => { if (vivo) setLineaCasa({ estado: FUENTE_ERROR, datos: null }); });
    // La presencia de AHORA, solo como matiz del carril del día en curso: la serie
    // diaria (time_at_home) ya viene dentro de /health/metrics.
    apiFetch(`${API}/presencia`, { headers: authHeaders() })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (vivo) setLineaPresenciaAhora(d); })
      .catch(() => { /* mejor esfuerzo: el carril se pinta igual, sin el matiz */ });
    return () => { vivo = false; };
  }, [token, lineaVisible, lineaDia]);

  // La presencia para el orden del modo simple: solo en modo simple, que es el único que
  // la usa, al cargar, cada cinco minutos con la pestaña a la vista y al volver a ella.
  // `/presencia` no cuesta nada (el backend la tiene en memoria), pero no se pregunta a
  // ciegas: con la pestaña oculta no hay nada que reordenar.
  useEffect(() => {
    if (!token || !simpleMode) return;
    let vivo = true;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      apiFetch(`${API}/presencia`, { headers: authHeaders() })
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (vivo) setPresenciaAhora(d); })
        .catch(() => { /* sin dato, el orden de siempre */ });
    };
    pedir();
    const t = setInterval(pedir, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", pedir);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", pedir); };
  }, [token, simpleMode]);

  function cambiarOrdenPorLugar(nv) {
    setOrdenPorLugar(nv);
    try { localStorage.setItem("la_orden_por_lugar", nv ? "1" : "0"); } catch { /* sin almacenamiento, vale para esta sesión */ }
  }

  // El mando de la casa, con el mismo criterio que «El día»: si está oculto, no pregunta.
  const casaVisible = useMemo(
    () => (simpleMode ? simpleWidgetConfig : widgetConfig)
      .some(w => w.id === "casa" && w.visible !== false),
    [simpleMode, simpleWidgetConfig, widgetConfig],
  );
  useEffect(() => { if (token && casaVisible) loadCasa(); }, [token, casaVisible]);
  // Solo con el widget puesto y la pestaña a la vista, y a un ritmo que depende de lo que
  // haya (`intervaloRefrescoCasa`): cada 5 s mientras alguna orden siga sin resolver —es
  // lo que hace que la ficha pase de «pedido…» a «HA la recogió» sin tocar nada—, cada
  // 10 s con Home Assistant en directo, y cada minuto si el dato es del catálogo, que no
  // cambia más que cada hora. /casa/estado no llama a nada de pago, pero aun así no se
  // pregunta a ciegas. Tras una orden hecha en directo, también cada 5 s hasta que una
  // lectura posterior a la gracia diga cómo quedó (`hayHechaReciente`).
  const casaAhoraMs   = Math.max(now.getTime(), casa.leidoMs || 0);
  const casaIntervalo = intervaloRefrescoCasa(casa.datos, casaAhoraMs);
  useEffect(() => {
    if (!token || !casaVisible) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") loadCasa();
    }, casaIntervalo);
    // Al volver a la pestaña, lo de ahora: el último dato puede ser de hace una hora.
    const alVolver = () => { if (document.visibilityState === "visible") loadCasa(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", alVolver); };
  }, [token, casaVisible, casaIntervalo]);

  // Cargar ideas. Un fallo NO deja la lista vacía sin más: antes se tragaba el error y
  // el widget decía «Sin ideas todavía», que es mentira cuando lo que pasa es que el
  // backend no ha contestado. Un !ok o un cuerpo que no es lista cuentan como fallo.
  function pedirIdeas() {
    return apiFetch(`${API}/ideas`, { headers: authHeaders() })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(data => {
        if (!Array.isArray(data)) throw new Error("respuesta sin lista");
        setIdeas(data);
        setIdeasEstado("ok");
      })
      .catch(() => setIdeasEstado("error"));
  }
  function cargarIdeas() {
    setIdeasEstado("cargando");
    pedirIdeas();
  }
  useEffect(() => { if (token) pedirIdeas(); }, [token]);

  // La lista tal y como está AHORA, para los manejadores asíncronos de captura: el
  // `onstop` del grabador nace al empezar a grabar y leería `ideas` de entonces. Se
  // escribe en un efecto, no en el render (regla de refs de react-hooks v7).
  const ideasRef = useRef(ideas);
  useEffect(() => { ideasRef.current = ideas; }, [ideas]);

  // Comparar todos los pares es O(n²): solo se hace con el interruptor encendido y una
  // vez por cambio de la lista, no en cada render.
  const gruposIdeas    = useMemo(() => (agruparIdeas ? agruparParecidas(ideas) : null), [ideas, agruparIdeas]);
  const etiquetasIdeas = useMemo(() => etiquetasConCuenta(ideas), [ideas]);

  // El «¿Borrar?» se retira solo a los 4 s o al tocar en cualquier otro sitio: un ✕
  // armado que se queda esperando es una trampa para el siguiente toque.
  useEffect(() => {
    if (!borrandoIdea) return;
    const t = setTimeout(() => setBorrandoIdea(null), 4000);
    const fuera = () => setBorrandoIdea(null);
    document.addEventListener("click", fuera);
    return () => { clearTimeout(t); document.removeEventListener("click", fuera); };
  }, [borrandoIdea]);

  // Lo mismo para el ✕ de una alarma.
  useEffect(() => {
    if (!borrandoAlarma) return;
    const t = setTimeout(() => setBorrandoAlarma(null), 4000);
    const fuera = () => setBorrandoAlarma(null);
    document.addEventListener("click", fuera);
    return () => { clearTimeout(t); document.removeEventListener("click", fuera); };
  }, [borrandoAlarma]);

  function cambiarAgruparIdeas(valor) {
    setAgruparIdeas(valor);
    try { localStorage.setItem("la_ideas_agrupar", valor ? "1" : "0"); } catch { /* mejor esfuerzo: la preferencia vive solo en esta sesión */ }
  }

  // Tras capturar una idea: ¿ya estaba dicha? Se mira contra la lista de ANTES de
  // añadirla. Solo avisa: nunca borra ni fusiona nada por su cuenta.
  function avisarSiYaLoDijiste(nueva) {
    const anterior = parecidaA(nueva, ideasRef.current);
    setYaLoDijiste(anterior ? { nueva, anterior } : null);
  }

  // «Ver» del aviso: enseña el grupo de la idea nueva, desplegado y sin filtros que lo
  // puedan esconder ni recorte que lo deje por debajo del «Ver más».
  function verYaLoDijiste() {
    if (!yaLoDijiste) return;
    const grupo = agruparParecidas(ideas).find(g => g.miembros.some(m => m.id === yaLoDijiste.nueva.id));
    cambiarAgruparIdeas(true);
    setGrupoAbierto(grupo ? grupo.cabeza.id : null);
    setBusquedaIdeas("");
    setEtiquetaIdeas(null);
    setVerTodasIdeas(true);
    setYaLoDijiste(null);
  }

  // Cargar conteo de ropa
  useEffect(() => {
    if (!token) return;
    apiFetch(`${API}/clothing`, { headers: authHeaders() })
      .then(r => r.json())
      .then(data => Array.isArray(data) && setClothing(data))
      .catch(() => {});
  }, [token]);

  // Cargar la uni. Una vez por sesión: el backend ya guarda copia diez minutos, y las
  // notas no cambian de un minuto a otro.
  useEffect(() => {
    if (!token) return;
    apiFetch(`${API}/moodle/uni`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status))))
      .then(data => { setUni(data); setUniEstado("ok"); })
      .catch(() => setUniEstado("error"));
  }, [token]);

  // Cargar los libros
  useEffect(() => {
    if (!token) return;
    apiFetch(`${API}/libros`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status))))
      .then(data => { if (Array.isArray(data)) { setLibros(data); setLibrosEstado("ok"); } })
      .catch(() => setLibrosEstado("error"));
  }, [token]);

  // Autocompletado del título: espera a que pares de escribir (350 ms) y descarta la
  // respuesta si mientras tanto el texto cambió, para que una búsqueda lenta no pise a
  // otra más nueva.
  useEffect(() => {
    if (!token || !showLibroForm || libroPortada || !puedeBuscar(libroTitulo)) {
      setLibroSugerencias([]);
      return;
    }
    let vigente = true;
    const espera = setTimeout(() => {
      apiFetch(`${API}/libros/buscar?q=${encodeURIComponent(libroTitulo.trim())}`, { headers: authHeaders() })
        .then(r => r.ok ? r.json() : { resultados: [] })
        .then(d => { if (vigente) setLibroSugerencias(Array.isArray(d.resultados) ? d.resultados : []); })
        .catch(() => { if (vigente) setLibroSugerencias([]); });
    }, 350);
    return () => { vigente = false; clearTimeout(espera); };
  }, [token, showLibroForm, libroTitulo, libroPortada]);

  // Geolocalización del dispositivo (para clima y origen del cálculo de salida).
  // Solo se pide con sesión iniciada (si no, el prompt saldría en la pantalla de
  // login). Si el usuario no da permiso o no hay soporte, geo = false → se usan los
  // valores fijos de siempre (WEATHER_LAT/LON y HOME_ADDRESS).
  useEffect(() => {
    if (!token || !navigator.geolocation) return;   // geo ya arranca en false
    navigator.geolocation.getCurrentPosition(
      pos => setGeo({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => setGeo(false),
      { timeout: 8000, maximumAge: 600000 },
    );
  }, [token]);

  // Cargar clima — con las coordenadas del dispositivo si las hay, si no las fijas.
  // Espera a que la geolocalización se resuelva (coords o false) para no pedir dos veces.
  // Un fallo se apunta aparte (`weatherFallo`) y no tocando `weather`: lo que ya se veía
  // se queda, y la tarjeta distingue «cargando» de «no contestó». Antes las dos cosas
  // eran «Sin datos de clima», sin forma de reintentar; el «Reintentar» sube
  // `weatherIntento`, que vuelve a lanzar este efecto.
  useEffect(() => {
    if (!token || geo === null) return;
    const q = geo ? `?lat=${geo.lat}&lon=${geo.lon}` : "";
    apiFetch(`${API}/weather${q}`, { headers: authHeaders() })
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(data => {
        if (!data || typeof data.temp !== "number") throw new Error("clima sin temperatura");
        setWeather(data);
        setWeatherFallo(false);
      })
      .catch(() => setWeatherFallo(true));
  }, [geo, token, weatherIntento]);

  // Estado del agente PC (heartbeat). Solo se sondea con el modal de encendido abierto:
  // es el único sitio donde se pinta (isAgentOnline). Sondear siempre, cada 10s, mantenía
  // despierta la máquina de Fly las 24 h y anulaba su auto_stop_machines / min_machines_running=0.
  const wolModalAbierto = !!wolModal;
  // Cualquiera de los dos modales muestra el progreso del job en vivo.
  const jobModalAbierto = wolModalAbierto || pcModal;
  useEffect(() => {
    if (!token || !wolModalAbierto) return;

    let mounted = true;
    async function loadAgent() {
      try {
        const r = await apiFetch(`${API}/agents/${AGENT_ID}`, { headers: authHeaders() });
        const data = await r.json();
        if (mounted) setAgentState(data);
      } catch {
        if (mounted) setAgentState({ status: "offline", offline: true });
      }
    }

    loadAgent();   // sin esperar los 10s: el modal necesita el estado ya
    const id = setInterval(loadAgent, 10000);
    return () => { mounted = false; clearInterval(id); };
  }, [token, wolModalAbierto]);

  // Notificaciones del navegador — solicitar permiso
  useEffect(() => {
    if (!token || !notificationsEnabled) return;
    if (permisoNotificaciones() === "default") {
      Notification.requestPermission().then(perm => {
        if (perm === "granted") {
          localStorage.setItem("la_notifications", "true");
          setNotificationsEnabled(true);
        } else {
          localStorage.setItem("la_notifications", "false");
          setNotificationsEnabled(false);
        }
      });
    }
  }, [token, notificationsEnabled]);

  // Notificaciones — eventos próximos (15 min antes).
  // El registro de "ya avisado" vive en un ref y no dentro del efecto: `allEvents`
  // está en las dependencias (recargar la agenda tras crear un evento lo cambia), y
  // con el Set local eso lo vaciaba y volvía a notificar eventos ya avisados.
  useEffect(() => {
    if (!token || !notificationsEnabled) return;
    const notified = notificadosRef.current;

    function checkUpcoming() {
      const now = new Date();
      const fifteenMin = new Date(now.getTime() + 15 * 60 * 1000);
      for (const ev of allEvents) {
        if (ev.isAllDay) continue;
        const start = new Date(ev.start.replace("Z", "+00:00"));
        if (start > now && start <= fifteenMin) {
          const key = ev.id || ev.start;
          if (!notified.has(key)) {
            notified.add(key);
            try {
              new Notification("Life Assistant — Evento en 15 min", {
                body: ev.title,
                icon: "/favicon.svg",
              });
            } catch { /* mejor esfuerzo: ignorar */ }
          }
        }
      }
    }

    // Chequear cada minuto
    const id = setInterval(checkUpcoming, 60000);
    checkUpcoming();
    return () => clearInterval(id);
  }, [token, notificationsEnabled, allEvents]);

  // Notificaciones — job completado
  useEffect(() => {
    if (!token || !notificationsEnabled) return;
    if (jobTerminal?.status === "done") {
      try {
        new Notification("Life Assistant — Job completado", {
          body: `La entrega se ha completado correctamente.`,
          icon: "/favicon.svg",
        });
      } catch { /* mejor esfuerzo: ignorar */ }
    }
    // Solo debe disparar cuando el job pasa a "done"; añadir token/notificationsEnabled
    // notificaría tarde al activar las notificaciones con un job ya completado.
  }, [jobTerminal?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!scoreTooltip) return;
    const handler = () => setScoreTooltip(false);
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [scoreTooltip]);

  useEffect(() => {
    if (!sleepScoreTooltip) return;
    const handler = () => setSleepScoreTooltip(false);
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [sleepScoreTooltip]);

  // Audio
  async function startRecording() {
    // Sin permiso, sin micrófono o en un navegador que no graba, antes no pasaba nada: la
    // promesa rechazada se perdía en la consola y el botón parecía roto. Ahora se dice por
    // qué, y lo de escribir la idea sigue a un toque.
    setGrabarError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setGrabarError(textoErrorMicro("sin_soporte"));
      return;
    }
    let stream, mr;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mr = new MediaRecorder(stream);
    } catch (e) {
      stream?.getTracks().forEach(t => t.stop());
      setGrabarError(textoErrorMicro(e));
      return;
    }
    chunksRef.current = [];
    mr.ondataavailable = e => chunksRef.current.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      setProcessing(true);
      const blob = new Blob(chunksRef.current, { type: "audio/webm" });
      const fd = new FormData();
      fd.append("audio", blob, "audio.webm");
      let data = null;
      try {
        const res = await apiFetch(`${API}/ideas/audio`, { method: "POST", headers: authHeaders(), body: fd });
        data = await res.json();
      } catch { /* sin respuesta legible: data se queda en null y cae en el rescate */ }
      if (data?.ok) {
        avisarSiYaLoDijiste(data.idea);
        setIdeas(prev => [data.idea, ...prev]);
        recogerSugerencia(data);
      } else {
        // Un fallo aquí ya ha cobrado Whisper y GPT: callarse perdía la nota sin que
        // nadie se enterase. Se abre el formulario de texto con lo que se dijo (si el
        // backend lo devolvió) para reintentar por /ideas/text sin volver a dictar.
        const rescate = rescateNotaDeVoz(data);
        setTextIdeaInput(rescate.texto);
        setTextIdeaError(rescate.error);
        setShowTextIdea(true);
      }
      setProcessing(false);
    };
    mr.start();
    mediaRecorderRef.current = mr;
    setRecording(true);
  }
  function stopRecording() { mediaRecorderRef.current?.stop(); setRecording(false); }

  // ── Idea → evento de Outlook ─────────────────────────────────────────────
  // El backend detecta si la nota llevaba una cita ("el martes al dentista") y valida
  // la fecha antes de proponerla. Aquí solo se ofrece: crear un evento en el calendario
  // es una acción hacia fuera, así que la dispara el usuario con un toque, no sola.
  function recogerSugerencia(data) {
    const ev = data?.evento_sugerido;
    if (!ev?.fecha) return;
    setEventoSugerido({ ...ev, ideaId: data.idea?.id });
    setSugerenciaEstado(null);
  }

  async function crearEventoDesdeIdea() {
    if (!eventoSugerido || sugerenciaEstado === "creando") return;
    setSugerenciaEstado("creando");
    // Sin hora concreta se coloca a las 9:00 como marcador del día; con hora, una hora de duración.
    const inicio = eventoSugerido.hora || "09:00";
    const [hh, mm] = inicio.split(":").map(Number);
    const fin = `${String((hh + 1) % 24).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    try {
      const r = await apiFetch(`${API}/calendar/events`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({
          subject: eventoSugerido.titulo,
          start: `${eventoSugerido.fecha}T${inicio}:00`,
          end: `${eventoSugerido.fecha}T${fin}:00`,
        }),
      });
      const data = await r.json();
      if (r.ok && !data.error) {
        setSugerenciaEstado("ok");
        await loadEvents();   // que aparezca ya en la agenda
      } else {
        setSugerenciaEstado("error");
      }
    } catch {
      setSugerenciaEstado("error");
    }
  }

  function openTextIdea() {
    setTextIdeaInput("");
    setTextIdeaError(null);
    setShowTextIdea(true);
  }

  async function submitTextIdea() {
    if (textIdeaSubmitting) return;
    const text = textIdeaInput.trim();
    if (!text) {
      setTextIdeaError("Escribe algo primero");
      return;
    }
    setTextIdeaSubmitting(true);
    setTextIdeaError(null);
    try {
      const res = await apiFetch(`${API}/ideas/text`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (data.ok) {
        avisarSiYaLoDijiste(data.idea);
        setIdeas(prev => [data.idea, ...prev]);
        recogerSugerencia(data);
        setShowTextIdea(false);
      } else {
        setTextIdeaError("No se pudo guardar la idea");
      }
    } catch {
      setTextIdeaError("Error de conexión con el backend");
    }
    setTextIdeaSubmitting(false);
  }

  // Descarga un backup JSON con todos los datos personales (ideas, entrenamiento,
  // salud, ropa). El backend nunca incluye tokens ni la cola de jobs.
  async function exportData() {
    if (exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const res = await apiFetch(`${API}/export`, { headers: authHeaders() });
      const data = await res.json();
      // Un 502 de /export trae JSON válido (`{detail}`): sin esta comprobación se
      // descargaba con nombre de copia de seguridad y creías tener una que no existía.
      if (!res.ok) {
        setExportError(`No se ha hecho la copia: ${textoErrorApi(res.status, data)}`);
        setExporting(false);
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      a.download = `life-assistant-backup-${isoHoy()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError("No se ha hecho la copia: sin respuesta legible del backend");
    }
    setExporting(false);
  }

  async function fetchDeparture(ev, mode, { automatico = false } = {}) {
    if (!ev?.loc || !ev?.start) return;
    const key = ev.id || ev.start;
    // Cualquier petición cuenta como intento, también la del botón: si no, al cancelar
    // el selector tras un ↺ el cálculo automático volvería a pedir en el siguiente tic.
    salidaIntentosRef.current.add(`${key}|${mode}`);
    if (!automatico) {
      // Lo que elige el usuario se recuerda para ese evento y como preferencia general.
      modoSalidaRef.current = recordarModo(modoSalidaRef.current, key, mode);
      try { localStorage.setItem("la_salida_modo", JSON.stringify(modoSalidaRef.current)); }
      catch { /* mejor esfuerzo: sin memoria, se sigue calculando igual */ }
    }
    setDeparturePickingId(null);
    setDepartureLoadingId(key);
    try {
      // Origen = ubicación del dispositivo si hay geolocalización; si no, el backend
      // usa HOME_ADDRESS por defecto (no mandamos 'origin').
      const body = { destination: ev.loc, event_time: ev.start, mode };
      if (geo) body.origin = `${geo.lat},${geo.lon}`;
      const res = await apiFetch(`${API}/maps/departure`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      // Un 400/502 trae `{detail}` y no la ruta: guardarlo como si fuera una ruta era lo
      // que pintaba «Salir a las undefined».
      if (!res.ok || !data?.departure_time) {
        setDepartureMap(prev => ({ ...prev, [key]: { error: data?.detail || "No se pudo calcular la ruta" } }));
      } else {
        setDepartureMap(prev => ({ ...prev, [key]: { ...data, mode } }));
      }
    } catch {
      setDepartureMap(prev => ({ ...prev, [key]: { error: "Error al calcular" } }));
    }
    setDepartureLoadingId(null);
  }


  async function wakePC() {
    // Sin URL no hay nada que resolver: el agente cerraría el job como "acción
    // desconocida" desde el PC, minutos después y sin decir qué faltaba.
    if (!wolModal?.alud_url) { setWolStatus("sin_url"); return; }
    setWolStatus("loading");
    setWolError("");
    setPcAvisos([]);
    try {
      // 1. El job PRIMERO — es lo crítico, y el orden importa: `caja` enciende el PC y
      // arranca el agente en el acto, y un agente que arranca antes de que exista el job
      // mira la cola vacía y se cierra.
      // La acción va EXPLÍCITA: el agente solo deduce "resolver_alud" a partir de
      // `alud_url` por compatibilidad con jobs antiguos, y si esa URL falta el payload
      // se queda sin nada que despachar.
      const jobRes = await apiFetch(`${API}/jobs`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({
          dedupe_key: `entrega-${wolModal.title}-${Date.now()}`,
          payload: {
            accion: "resolver_alud",
            titulo: wolModal.title,
            alud_url: wolModal.alud_url,
          },
        }),
      });
      const jobData = await jobRes.json().catch(() => null);
      if (!jobRes.ok) {
        setWolError(detalleDeError(jobData) || `El backend respondió ${jobRes.status}`);
        setWolStatus("error");
        return;
      }
      setActiveJobId(jobData?.job?.id || null);
      setJobEvents([]);
      setJobTerminal(null);
      setJobStatus("pending");

      // 2. Después, encender el PC y relanzar el agente. El agente es EFÍMERO: si el PC
      // ya estaba encendido, el de su último arranque terminó y el WOL no despierta a
      // nadie. Sin el relanzado, encolar con el PC encendido no hacía nada.
      setPcAvisos((await despertarAgente()).avisos);
      setWolStatus("ok");
    } catch {
      setWolError("No hay conexión con el backend");
      setWolStatus("error");
    }
  }

  // Pide encender el PC y relanzar el agente, y devuelve lo que el backend haya
  // rechazado. `apiFetch` no lanza con un 4xx/5xx: tragarse la respuesta, como se hacía,
  // dejaba el modal esperando a un agente al que nadie había llamado. No es fatal —el job
  // ya existe y el PC puede estar encendido con el agente vivo—, así que se avisa sin
  // cortar el flujo.
  // Devuelve también el `motor` de cada respuesta: es lo único que dice si ESTE pedido
  // llegó a caja o se cayó al flag de HA, y el modal lo cruza con `/pc/estado`.
  async function despertarAgente() {
    const avisos = [];
    const motores = [];
    for (const [ruta, que] of [["wake-pc", "encender el PC"], ["relaunch-agent", "arrancar el agente"]]) {
      try {
        const r = await apiFetch(`${API}/${ruta}`, { method: "POST", headers: authHeaders() });
        const cuerpo = await r.json().catch(() => null);
        if (!r.ok) {
          avisos.push(`No se ha podido pedir ${que}: ${detalleDeError(cuerpo) || `el backend respondió ${r.status}`}`);
        } else if (typeof cuerpo?.motor === "string") {
          motores.push(cuerpo.motor);
        }
      } catch {
        avisos.push(`No se ha podido pedir ${que}: sin conexión con el backend`);
      }
    }
    return { avisos, motores };
  }

  // ── Streaming PC ─────────────────────────────────────────────────────────
  // El agente es efímero: se encola el job y se enciende el PC (o se relanza el agente,
  // si ya estaba encendido). El agente ve el job de streaming y lanza Apollo (que queda
  // corriendo), luego se cierra. Conectas con Artemis desde el móvil.
  async function abrirStreaming() {
    if (streamingEnCursoRef.current) return;
    streamingEnCursoRef.current = true;
    const desde = Date.now();
    setPcModal(true);
    setPcStatus("loading");
    setPcError("");
    setPcAvisos([]);
    setPcMotores([]);
    setPcEstado(null);
    setPcDesde(desde);
    setPcReloj(desde);
    setActiveJobId(null);
    setJobEvents([]);
    setJobTerminal(null);
    setJobStatus("pending");
    try {
      // 1. El job PRIMERO: con `caja` el agente arranca en el acto, y si lo hiciera antes
      // de que exista el job vería la cola vacía y se cerraría. Antes iba al revés.
      const jobRes = await apiFetch(`${API}/jobs`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({
          dedupe_key: `abrir_streaming-${desde}`,
          payload: { accion: "abrir_streaming" },
        }),
      });
      const jobData = await jobRes.json().catch(() => null);
      if (!jobRes.ok) {
        setPcError(detalleDeError(jobData) || `El backend respondió ${jobRes.status}`);
        setPcStatus("error");
        return;
      }
      setActiveJobId(jobData?.job?.id || null);

      // 2. Después, encender el PC y arrancar el agente.
      const { avisos, motores } = await despertarAgente();
      setPcAvisos(avisos);
      setPcMotores(motores);
      setPcStatus("ok");
    } catch {
      setPcError("No hay conexión con el backend");
      setPcStatus("error");
    } finally {
      streamingEnCursoRef.current = false;
    }
  }

  // Apagar/suspender: no pasa por el agente (efímero). Lo ejecuta por SSH `caja` (o Home
  // Assistant, de respaldo); la respuesta dice cuál. accion: "shutdown" | "suspend".
  async function pcPowerAction(accion) {
    setConfirmShutdown(false);
    setPcPower(accion === "shutdown" ? "shutting" : "suspending");
    try {
      const r = await apiFetch(`${API}/${accion === "shutdown" ? "shutdown-pc" : "suspend-pc"}`, {
        method: "POST",
        headers: authHeaders(),
      });
      const datos = await r.json().catch(() => null);
      setPcPowerMotor(datos?.motor || null);
      setPcPower(r.ok ? (accion === "shutdown" ? "shutdown_sent" : "suspend_sent") : "error");
    } catch {
      setPcPower("error");
    }
  }

  // Sin `catch`, un fallo de red era una promesa rechazada en la consola; sin mirar
  // `r.ok`, un 502 dejaba la noche como estaba sin decir nada. Las dos cosas se dicen.
  async function excludeSleepNight(date) {
    setSleepExcluding(date);
    setSleepExcluirError("");
    const queNoSeHizo = `No se ha cambiado la noche del ${isoToDdMmYyyy(date)}`;
    try {
      const r = await apiFetch(`${API}/health/sleep/${date}/exclude`, {
        method: "PATCH",
        headers: authHeaders(),
      });
      const { ok, cuerpo, error } = await leerEscritura(r);
      if (!ok) {
        setSleepExcluirError(`${queNoSeHizo}: ${error}`);
      } else {
        const { excluded } = cuerpo;
        setHealthData(prev => {
          if (!prev?.sleep_analysis) return prev;
          return {
            ...prev,
            sleep_analysis: prev.sleep_analysis.map(row =>
              row.date === date
                ? { ...row, extra: { ...(row.extra || {}), excluded } }
                : row
            ),
          };
        });
      }
    } catch {
      setSleepExcluirError(`${SIN_CONEXION}. ${queNoSeHizo}.`);
    } finally {
      setSleepExcluding(null);
    }
  }

  // Solo se quita de la lista lo que el backend dice haber borrado: DELETE /ideas
  // responde 200 con `{ok: false}` si falla Supabase, y quitarla igual hacía que la idea
  // desapareciera de la pantalla y volviera a salir al recargar.
  async function deleteIdea(id) {
    setBorrarIdeaError("");
    try {
      const r = await apiFetch(`${API}/ideas/${id}`, { method: "DELETE", headers: authHeaders() });
      const cuerpo = await r.json().catch(() => ({}));
      if (!borradoConfirmado(r.status, cuerpo)) {
        setBorrarIdeaError(r.ok ? "No se ha podido borrar la idea" : textoErrorApi(r.status, cuerpo));
        return;
      }
      setIdeas(prev => prev.filter(i => i.id !== id));
      // El aviso «Ya lo dijiste» habla de estas dos ideas: sin una de ellas ya no dice nada.
      setYaLoDijiste(y => (y && (y.nueva.id === id || y.anterior.id === id) ? null : y));
    } catch {
      setBorrarIdeaError("Sin conexión con el backend: la idea sigue ahí");
    }
  }

  // ── Jarvis ───────────────────────────────────────────────────────────────
  /** Un turno. Devuelve el texto de la respuesta (o null si falló), que es lo que
   *  encadena el modo llamada para leerlo y volver a escuchar. En llamada la lee siempre,
   *  esté como esté el interruptor 🔊: para eso has llamado. */
  async function enviarAJarvis(texto, { voz = false } = {}) {
    const mensaje = (texto || "").trim();
    if (!mensaje || jarvisPensando) return null;
    // Desde el gesto de enviar, como el toggle: el audio se desbloquea dentro de uno.
    if (jarvisHabla && !voz) abrirVozLeida();
    // El historial se toma ANTES de añadir el turno nuevo: el mensaje va aparte en el
    // cuerpo, y mandarlo también dentro del historial lo duplicaría.
    const historial = jarvisHistorial(jarvisMensajes);
    setJarvisMensajes(prev => [...prev, { rol: "user", texto: mensaje }]);
    setJarvisBorrador("");
    setJarvisPendiente(null);
    setJarvisPensando(true);
    const inicio = Date.now();
    // La potencia solo vale por escrito: hablando, el turno lo piensa OpenAI igualmente.
    const potente = jarvisPotente && !voz;
    try {
      // El motivo va solo en llamada: es lo único que lo trae, y por escrito el backend
      // ni siquiera mira el contexto de lo pendiente.
      const motivo = voz ? motivoLlamadaRef.current : { aviso: "", tipo: "" };
      const r = await apiFetch(`${API}/jarvis`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ mensaje, historial, voz, ...motivo, ...(potente ? { potente } : {}),
                               ...fotogramaCamara() }),
      });
      if (!r.ok) throw await motivoJarvis(r);
      const d = await r.json();
      setJarvisMensajes(prev => [
        ...prev,
        // Si el chat lo piensa Claude Code y no ha contestado, responde OpenAI: se dice,
        // porque una respuesta peor sin saber por qué es justo lo que no tiene que pasar.
        // Va como aviso, que se pinta distinto y no viaja en el historial.
        ...(d.motor_aviso ? [{ rol: "aviso", texto: d.motor_aviso }] : []),
        {
          rol: "assistant",
          texto: d.respuesta || "(sin respuesta)",
          herramientas: d.herramientas || [],
          // Lo que enseña la vista de Jarvis debajo de cada respuesta: quién la pensó y
          // cuánto tardó. No viaja al backend (jarvisHistorial solo manda rol y texto).
          motor: d.motor || "", modelo: d.modelo || "", ms: Date.now() - inicio, potente,
        },
      ]);
      setJarvisPendiente(d.pendiente || null);
      // En llamada habla el ciclo de la llamada, para poder encadenar con la escucha.
      if (jarvisHabla && !voz) {
        setJarvisHablando(true);
        hablarJarvis(d.respuesta || "", () => setJarvisHablando(false));
      }
      return d.respuesta || "";
    } catch (e) {
      // Un fallo no puede parecerse a una respuesta: se marca como aviso, que se pinta
      // distinto y queda fuera del historial que viaja al backend. Y DICE QUÉ PASÓ: un
      // "no he podido responder" a secas mandaba a mirar la red cuando el problema real
      // era un backend sin desplegar. Es el mismo error que tapó el 400 del Watch.
      setJarvisMensajes(prev => [...prev, {
        rol: "aviso",
        texto: e?.explicado ? e.message : jarvisMotivoError(0),
      }]);
      return null;
    } finally {
      setJarvisPensando(false);
    }
  }

  /** Vacía la conversación visible y lo que viaja como contexto en el próximo turno.
   *  No toca la memoria persistente (`jarvis_memoria`): eso es aparte y sigue en pie —
   *  esto solo es el historial de turnos que se manda en cada petición a /jarvis. */
  function nuevaConversacionJarvis() {
    if (jarvisPensando) return;
    setJarvisMensajes([]);
    setJarvisPendiente(null);
    setJarvisBorrador("");
    try { localStorage.removeItem("la_jarvis_chat"); } catch { /* mejor esfuerzo */ }
  }

  async function confirmarAccionJarvis() {
    if (!jarvisPendiente || jarvisConfirmando) return;
    setJarvisConfirmando(true);
    try {
      const r = await apiFetch(`${API}/jarvis/ejecutar`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify(jarvisPendiente),
      });
      if (!r.ok) throw await motivoJarvis(r);
      const d = await r.json();
      const bien = Boolean(d?.ok);
      // Como en confirmarEnLlamada: lo que trae su frase la dice tal cual. Reservar varios
      // bloques puede salir a medias, y un «Hecho.» taparía los que no entraron.
      const dicho = d?.resultado?.dile_al_usuario_literalmente || "Hecho.";
      setJarvisMensajes(prev => [...prev, {
        rol:   bien ? "assistant" : "aviso",
        texto: bien ? dicho : `No se pudo: ${d?.resultado?.motivo || "error del servidor"}`,
      }]);
      if (bien) {
        setJarvisPendiente(null);
        if (jarvisHabla) hablarJarvis(dicho);
        loadEvents();   // el evento nuevo tiene que aparecer ya en el resto del dashboard
      }
    } catch (e) {
      setJarvisMensajes(prev => [...prev, {
        rol: "aviso",
        texto: e?.explicado ? e.message : jarvisMotivoError(0),
      }]);
    } finally {
      setJarvisConfirmando(false);
    }
  }

  // El toggle habla DESDE el gesto del usuario a propósito: iOS solo desbloquea el
  // audio de speechSynthesis dentro de un toque, y de paso se oye qué voz va a sonar.
  function alternarVozJarvis() {
    const ahora = !jarvisHabla;
    setJarvisHabla(ahora);
    try { localStorage.setItem("la_jarvis_voz", ahora ? "1" : "0"); } catch { /* mejor esfuerzo */ }
    if (ahora) { abrirVozLeida(); hablarJarvis("Voz activada."); }
    else { vozLeida?.callar(); VOZ_SINTESIS?.cancel(); }
  }

  /** Abre la voz del backend para leer las respuestas escritas (ver `vozLeida`). */
  function abrirVozLeida() {
    if (vozLeida || vozLeidaRendida) return;
    vozLeida = abrirVozAzure({ pedirAudio: pedirAudioVoz, alFallar: rendirVozLeida });
  }

  function alternarPotenciaJarvis() {
    const ahora = !jarvisPotente;
    setJarvisPotente(ahora);
    try { localStorage.setItem("la_jarvis_potente", ahora ? "1" : "0"); } catch { /* mejor esfuerzo */ }
  }

  // Dictado con el reconocimiento del navegador: no cuesta nada y no sale del
  // dispositivo. Rellena el borrador en vez de enviar solo, para poder corregir antes.
  function dictarAJarvis() {
    if (!VOZ_NAVEGADOR) return;
    if (jarvisVozRef.current) {
      jarvisVozRef.current.stop();
      jarvisVozRef.current = null;
      setJarvisEscuchando(false);
      return;
    }
    try {
      const rec = new VOZ_NAVEGADOR();
      rec.lang = "es-ES";
      rec.interimResults = false;
      rec.onresult = e => {
        const dicho = Array.from(e.results).map(r => r[0].transcript).join(" ").trim();
        if (dicho) setJarvisBorrador(prev => (prev ? `${prev} ${dicho}` : dicho));
      };
      rec.onend = () => { jarvisVozRef.current = null; setJarvisEscuchando(false); };
      rec.onerror = () => { jarvisVozRef.current = null; setJarvisEscuchando(false); };
      rec.start();
      jarvisVozRef.current = rec;
      setJarvisEscuchando(true);
    } catch {
      setJarvisEscuchando(false);   // mejor esfuerzo: si el navegador lo niega, se escribe
    }
  }

  // ── Modo llamada ─────────────────────────────────────────────────────────
  // El ciclo: escuchar → detectar que has terminado → enviar → contestar en voz →
  // escuchar otra vez, hasta que cuelgues. Dos cosas lo sostienen y no son opcionales:
  //
  //   1. EL MICRÓFONO SE CIERRA MIENTRAS JARVIS HABLA. Por altavoz se oye a sí mismo, se
  //      transcribe y se contesta solo: una llamada infinita que además cuesta dinero.
  //   2. EL FIN DE FRASE LO DECIDE EL SILENCIO, no el `isFinal` del navegador, que llega
  //      a la primera pausa y trocearía una frase pensada en tres mensajes sueltos.

  /** Deja de escuchar ESTE turno. Con Scribe eso es solo apagar el reloj del silencio:
   *  el micrófono no se cierra hasta colgar, que es el punto entero del cambio. */
  function pararEscucha() {
    if (silencioRef.current) { clearTimeout(silencioRef.current); silencioRef.current = null; }
    const rec = recRef.current;
    recRef.current = null;
    try { rec?.stop(); } catch { /* mejor esfuerzo: ya estaba parado */ }
  }

  /** Jarvis empieza a hablar: se cierra el micro del reconocimiento (regla 1 de arriba)
   *  y se abre en su lugar el medidor que permite cortarle.
   *
   *  El medidor se pide con `await` pero NO se espera a nada: abrirlo tarda unos
   *  milisegundos y la voz no puede quedarse esperando al micrófono. Si para cuando
   *  llega ya se ha dejado de hablar, se tira. */
  function empezarAHablar() {
    hablandoRef.current = true;
    // Con Scribe no hay nada que abrir ni que vigilar: el micrófono sigue puesto y quien
    // avisa de que le has cortado es el propio transcriptor (`parcialDeScribe`). Abrir
    // aquí el medidor sería una SEGUNDA captura del micrófono, que es lo que se rompe en
    // iOS y en los WebView, y encima para decidir lo mismo dos veces.
    //
    // Vale también mientras Scribe se está montando ("pidiendo"). El precio, si al final
    // no viene, es que ESE turno se queda sin poder cortarse — en la práctica el saludo
    // de apertura. Es mejor que la alternativa: abrir el medidor y que sea la segunda
    // captura del micrófono justo en el momento en que Scribe pide la suya.
    if (scribeRef.current) return;
    if (bargeRef.current) return;   // ya vigilando: los rellenos no reabren nada
    const miTurno = vozTurnoRef.current;
    bargeRef.current = "pidiendo";  // marca para que dos frases seguidas no pidan dos micros
    vigilarInterrupcion({
      umbral:       bargeUmbralRef.current,
      msSostenidos: BARGE_SOSTENIDO_MS,
      msGracia:     BARGE_GRACIA_MS,
      alHablar:     () => {
        bargeRef.current = null;    // el vigilante ya se paró él solo antes de avisar
        if (vozTurnoRef.current !== miTurno) return;
        interrumpirAJarvis();
      },
    }).then((vigilante) => {
      // Colgar y volver a llamar en la ventana en la que esto sigue en vuelo deja a
      // `bargeRef.current` en "pidiendo" otra vez, pero de OTRA llamada: ese valor no
      // distingue a quién pertenece la petición, el número de turno sí (como en
      // `alHablar`). Sin este chequeo, el micro de la llamada vieja podía acabar activo
      // en vez del de la nueva.
      if (vozTurnoRef.current !== miTurno) { vigilante?.parar(); return; }
      // Llegó tarde: o se dejó de hablar, o la llamada se colgó mientras se abría.
      if (bargeRef.current !== "pidiendo" || !hablandoRef.current || !llamadaRef.current) {
        vigilante?.parar();
        if (bargeRef.current === "pidiendo") bargeRef.current = null;
        return;
      }
      // `null` es que no hay micro (permiso denegado, navegador sin getUserMedia). No se
      // avisa de nada: la llamada sigue funcionando por turnos, como toda la vida.
      bargeRef.current = vigilante;
    }).catch(() => {
      // Sin barge-in y sin ruido: la llamada sigue por turnos, que es como funcionaba
      // antes de todo esto.
      if (vozTurnoRef.current !== miTurno) return;
      if (bargeRef.current === "pidiendo") bargeRef.current = null;
    });
  }

  /** Jarvis deja de hablar (haya terminado o le hayan cortado). */
  function dejarDeHablar() {
    hablandoRef.current = false;
    const vigilante = bargeRef.current;
    bargeRef.current = null;
    if (vigilante && vigilante !== "pidiendo") { try { vigilante.parar(); } catch { /* mejor esfuerzo */ } }
  }

  /** Te has puesto a hablar encima: Jarvis se calla a media frase y pasa a escucharte.
   *
   *  Lo importante aquí no es callar —eso es una línea— sino no dejar la conversación
   *  incoherente: se guarda en el historial lo que llevaba dicho (marcado como cortado,
   *  para que el modelo sepa que no llegó a terminar), se aborta el turno en el backend
   *  para no seguir pagando texto que nadie va a oír, y se invalida el número de turno
   *  para que ningún callback en vuelo reabra el micro por su cuenta. */
  function interrumpirAJarvis() {
    if (!llamadaRef.current || !hablandoRef.current) return;
    const turnoCerrado = finDeTurnoRef.current === vozTurnoRef.current;
    vozTurnoRef.current++;            // todo lo que estuviera en el aire queda descartado
    try { vozDePago?.callar(); } catch { /* mejor esfuerzo */ }
    try { VOZ_SINTESIS?.cancel(); } catch { /* mejor esfuerzo */ }
    try { abortoTurnoRef.current?.abort(); } catch { /* mejor esfuerzo */ }
    abortoTurnoRef.current = null;
    const dicho = dichoEnVozRef.current.trim();
    dichoEnVozRef.current = "";
    if (dicho) setJarvisMensajes(prev => historialTrasCorte(prev, dicho, turnoCerrado));
    setJarvisPensando(false);
    dejarDeHablar();
    // La vigilancia del corte en falso: si de aquí a un rato no se ha oído una palabra,
    // es que le cortó su propio eco y no una persona. No se puede deshacer —el audio ya
    // está cancelado—, pero sí evitar que se repita el resto de la llamada.
    if (bargeFalsoRef.current) clearTimeout(bargeFalsoRef.current);
    // Lo cancela el primer `onresult` del reconocimiento, parcial incluido: en cuanto se
    // oye media palabra, el corte era de verdad. Mirar el búfer no bastaría, porque a los
    // 2,5 s una frase normal todavía puede ir por el parcial y aún no haberse cerrado.
    bargeFalsoRef.current = setTimeout(() => {
      bargeFalsoRef.current = null;
      if (!llamadaRef.current) return;
      bargeUmbralRef.current = Math.min(bargeUmbralRef.current * BARGE_SUBIDA, BARGE_UMBRAL_MAX);
    }, BARGE_FALSO_MS);
    setJarvisFase("escuchando");
    cicloRef.current.escuchar?.();
  }

  function colgarLlamada(aviso) {
    llamadaRef.current  = false;
    buferRef.current    = "";
    vozTurnoRef.current++;          // invalida los callbacks de voz que estén en vuelo
    dejarDeHablar();                // cierra de paso el medidor del barge-in
    if (bargeFalsoRef.current) { clearTimeout(bargeFalsoRef.current); bargeFalsoRef.current = null; }
    // El turno que quedara a medias se corta de verdad: el SSE sigue vivo si nadie lo
    // aborta, y el backend seguiría dando vueltas de herramientas para una llamada que
    // ya ha colgado.
    try { abortoTurnoRef.current?.abort(); } catch { /* mejor esfuerzo */ }
    abortoTurnoRef.current = null;
    dichoEnVozRef.current  = "";
    pararEscucha();
    // Scribe cobra micrófono abierto, silencios incluidos: un socket que sobreviva a la
    // llamada es dinero corriendo sin que nadie lo vea. Se cierra aquí, que es el único
    // sitio por el que pasan todas las formas de terminar una llamada.
    // Ojo con la marca: mientras vale "pidiendo" no hay nada que parar todavía, pero el
    // `.then()` que está en vuelo sí mira `llamadaRef` y cierra lo que llegue tarde.
    try { scribeRef.current?.parar?.(); } catch { /* mejor esfuerzo */ }
    scribeRef.current = null;
    try { VOZ_SINTESIS?.cancel(); } catch { /* mejor esfuerzo */ }
    // Cerrar, no solo callar: el socket abierto seguiría vivo y el AudioContext también.
    // Y el token ya está gastado, así que no sirve de nada guardárselo.
    try { vozDePago?.cerrar(); } catch { /* mejor esfuerzo */ }
    vozDePago = null;
    setJarvisLlamada(false);
    setJarvisParcial("");
    if (aviso) setJarvisMensajes(prev => [...prev, { rol: "aviso", texto: aviso }]);
  }

  /** Lo que Jarvis ha dejado propuesto, en un ref.
   *
   *  El ciclo de la llamada corre desde callbacks de audio y de WebSocket, que ven el
   *  estado de React congelado en el render en el que se crearon. Todo lo que la llamada
   *  necesita saber vive en refs por esa razón, y esto no es una excepción. */
  const pendienteRef = useRef(null);
  useEffect(() => { pendienteRef.current = jarvisPendiente; }, [jarvisPendiente]);

  /** Ejecutar hablando lo que estaba propuesto. El «sí» dicho ES el botón.
   *
   *  Va al MISMO endpoint que el botón (`/jarvis/ejecutar`), y eso es lo que mantiene en
   *  pie la garantía de las acciones que se confirman: quien decide es una persona. Lo
   *  único que cambia es cómo dice que sí — con el dedo o con la boca—, y por teléfono
   *  solo hay una de las dos. El modelo no participa en esta decisión: no puede llegar
   *  aquí ni proponerse a sí mismo la confirmación. */
  async function confirmarEnLlamada() {
    const pendiente = pendienteRef.current;
    if (!pendiente) { cicloRef.current.escuchar?.(); return; }
    const miTurno = ++vozTurnoRef.current;
    dichoEnVozRef.current = "";
    empezarAHablar();
    setJarvisFase("pensando");
    // Igual que en un turno normal: se llama SIEMPRE, salga bien o mal. Un camino que no
    // pase por aquí deja la llamada muda para siempre.
    const seguir = () => {
      if (vozTurnoRef.current !== miTurno || !llamadaRef.current) return;
      dejarDeHablar();
      cicloRef.current.escuchar?.();
    };

    let frase;
    try {
      const r = await apiFetch(`${API}/jarvis/ejecutar`, {
        method:  "POST",
        headers: jsonHeaders(),
        body:    JSON.stringify(pendiente),
      });
      if (!r.ok) throw await motivoJarvis(r);
      const d    = await r.json();
      const bien = Boolean(d?.ok);
      // Las herramientas que tienen algo concreto que decir lo traen escrito para
      // decirlo tal cual («Hecho, se lo encargo. Te aviso cuando esté.»). Un «Hecho.»
      // a secas se entiende leyéndolo en el chat, pero por el altavoz no dice si lo que
      // pediste está en marcha o ya terminado.
      frase = bien
        ? (d?.resultado?.dile_al_usuario_literalmente || "Hecho.")
        : `No he podido: ${d?.resultado?.motivo || "ha fallado"}`;
      if (bien) setJarvisPendiente(null);
      // Entra en el historial que se manda en el turno siguiente. Sin esto el modelo no
      // se entera de que ya está hecho y lo vuelve a ofrecer, que es la mitad del bucle
      // que esto viene a cortar.
      setJarvisMensajes(prev => [...prev, { rol: bien ? "assistant" : "aviso", texto: frase }]);
      if (bien) loadEvents();
    } catch (e) {
      frase = e?.explicado ? e.message : "No he podido hacerlo.";
      setJarvisMensajes(prev => [...prev, { rol: "aviso", texto: frase }]);
    }
    if (vozTurnoRef.current !== miTurno || !llamadaRef.current) return;
    setJarvisFase("hablando");
    hablarJarvis(frase, seguir);
  }

  /** Y el «no»: se descarta lo propuesto y se sigue hablando.
   *
   *  Descartar hace tanta falta como aceptar. Sin esto, «no, déjalo» iba al modelo con la
   *  acción todavía pendiente y volvía a ofrecerla: el mismo bucle por el otro lado. */
  function descartarEnLlamada() {
    setJarvisPendiente(null);
    setJarvisMensajes(prev => [...prev, { rol: "assistant", texto: "Vale, lo dejo." }]);
    const miTurno = ++vozTurnoRef.current;
    dichoEnVozRef.current = "";
    empezarAHablar();
    setJarvisFase("hablando");
    hablarJarvis("Vale, lo dejo.", () => {
      if (vozTurnoRef.current !== miTurno || !llamadaRef.current) return;
      dejarDeHablar();
      cicloRef.current.escuchar?.();
    });
  }

  function finDeFrase() {
    const dicho = buferRef.current.trim();
    if (!dicho) return;             // silencio sin nada dicho: se sigue escuchando
    buferRef.current = "";
    setJarvisParcial("");
    if (esFinDeLlamada(dicho)) { colgarLlamada(); return; }
    // Un «sí» o un «no» a secas deciden sobre lo que Jarvis dejó propuesto, sin pasar por
    // el modelo. Por teléfono no hay botón que pulsar, y antes de esto el «sí» volvía al
    // modelo, que no puede ejecutar lo que está pendiente de confirmar y se limitaba a
    // proponerlo otra vez: la conversación se quedaba dando vueltas y cada vuelta costaba
    // una llamada. Solo entra lo inequívoco (ver `esConfirmacionHablada`); un «sí, pero
    // cambia el título» sigue su camino normal hasta el modelo.
    if (pendienteRef.current) {
      // Las palabras de lo propuesto valen de relleno: «sí, llama a Saioa» a «¿Llamo a Saioa?».
      const propuesta = JSON.stringify(pendienteRef.current.argumentos || {});
      if (esConfirmacionHablada(dicho, propuesta)) { pararEscucha(); cicloRef.current.confirmar?.(); return; }
      if (esNegacionHablada(dicho, propuesta))     { pararEscucha(); cicloRef.current.descartar?.(); return; }
    }
    pararEscucha();
    cicloRef.current.turno?.(dicho);
  }

  /** Lo que el transcriptor va entendiendo. Se pisa entero: no se acumula.
   *
   *  Y es AQUÍ donde vive ahora el barge-in. Antes lo decidía un medidor de energía que
   *  no entendía nada (`vozMicro.js`) y por eso hacía falta esperar ~300 ms de voz
   *  sostenida para no confundir una tos con una persona; ahora quien avisa es el mismo
   *  que transcribe, así que "te has puesto a hablar" y "esto es lo que has dicho" son el
   *  mismo evento. De paso desaparece el fallo que se documentó y no se pudo arreglar:
   *  el principio de tu frase ya no se pierde, porque el micro nunca se cerró. */
  function parcialDeScribe(texto) {
    if (!llamadaRef.current) return;
    if (hablandoRef.current) {
      // La segunda defensa contra el acople. La primera es `echoCancellation`; esta mira
      // si lo que se ha oído es Jarvis oyéndose a sí mismo, y ante la duda decide que NO
      // —tragarse una interrupción de verdad se nota mucho más que cortar de más.
      if (pareceEco(texto, dichoEnVozRef.current)) return;
      interrumpirAJarvis();
    }
    // Se ha oído algo de verdad: si veníamos de cortar a Jarvis, queda demostrado que le
    // cortó una persona y no su eco, y el umbral no se endurece.
    if (bargeFalsoRef.current) { clearTimeout(bargeFalsoRef.current); bargeFalsoRef.current = null; }
    reaperturasRef.current = 0;
    setJarvisParcial(`${buferRef.current} ${texto}`.trim());
    if (silencioRef.current) clearTimeout(silencioRef.current);
    silencioRef.current = setTimeout(() => cicloRef.current.fin?.(), JARVIS_SILENCIO_MS);
  }

  /** Una frase cerrada por el VAD de ElevenLabs. Esto SÍ se acumula.
   *
   *  El fin de frase lo sigue decidiendo el silencio de este lado (`JARVIS_SILENCIO_MS`)
   *  y no el `committed` del transcriptor, por la misma razón por la que no se usaba el
   *  `isFinal` del navegador: cierra a la primera pausa y trocearía una frase pensada en
   *  tres mensajes sueltos. */
  function cerradaDeScribe(texto) {
    if (!llamadaRef.current) return;
    if (hablandoRef.current) {
      if (pareceEco(texto, dichoEnVozRef.current)) return;
      interrumpirAJarvis();
    }
    buferRef.current = `${buferRef.current} ${texto}`.trim();
    setJarvisParcial(buferRef.current);
    if (silencioRef.current) clearTimeout(silencioRef.current);
    silencioRef.current = setTimeout(() => cicloRef.current.fin?.(), JARVIS_SILENCIO_MS);
  }

  function escucharEnLlamada() {
    // Con el transcriptor de pago no hay nada que abrir: el micrófono lleva abierto desde
    // que descolgaste y sigue abierto mientras Jarvis habla. Lo único que cambia por
    // turnos es lo que se pinta.
    // Con Scribe ya montado no hay nada que abrir. Y con Scribe MONTÁNDOSE tampoco: se
    // espera a saber si viene, en vez de abrir un micro que sobraría en medio segundo y
    // que mientras tanto sería una segunda captura. Si al final no viene, `alNavegador`
    // vuelve a llamar aquí con la marca ya quitada.
    if (scribeRef.current) {
      if (llamadaRef.current && !hablandoRef.current) setJarvisFase("escuchando");
      return;
    }
    if (!llamadaRef.current || hablandoRef.current || recRef.current || !VOZ_NAVEGADOR) return;
    let rec;
    try { rec = new VOZ_NAVEGADOR(); }
    catch { colgarLlamada("Este navegador no sabe escuchar."); return; }
    rec.lang           = "es-ES";
    rec.continuous     = true;   // una llamada es seguida, no frase a frase
    rec.interimResults = true;   // para ir enseñando lo que entiende mientras hablas

    rec.onresult = e => {
      reaperturasRef.current = 0;   // se ha oído algo: la cuenta atrás vuelve a empezar
      // Y si veníamos de cortar a Jarvis, queda demostrado que le cortó una persona y no
      // su propio eco: el umbral se queda como está.
      if (bargeFalsoRef.current) { clearTimeout(bargeFalsoRef.current); bargeFalsoRef.current = null; }
      let parcial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const trozo = e.results[i][0]?.transcript || "";
        if (e.results[i].isFinal) buferRef.current = `${buferRef.current} ${trozo}`.trim();
        else parcial += trozo;
      }
      setJarvisParcial(`${buferRef.current} ${parcial}`.trim());
      if (silencioRef.current) clearTimeout(silencioRef.current);
      silencioRef.current = setTimeout(() => cicloRef.current.fin?.(), JARVIS_SILENCIO_MS);
    };
    rec.onend = () => {
      // Chrome cierra la sesión él solo cada pocos segundos. Mientras la llamada siga y
      // no estemos hablando, se reabre: sin esto la llamada se queda sorda sin avisar.
      if (recRef.current !== rec) return;
      recRef.current = null;
      if (!llamadaRef.current || hablandoRef.current) return;
      // Cada reapertura sin haber oído nada suma. Cubre dos cosas a la vez: una llamada
      // olvidada abierta con el micro encendido, y un error que se repite (sin red, el
      // reconocimiento falla y termina en bucle) reabriendo cinco veces por segundo.
      reaperturasRef.current += 1;
      if (reaperturasRef.current > REAPERTURAS_MAX) {
        colgarLlamada("He colgado: llevabas un rato sin decir nada.");
        return;
      }
      setTimeout(() => cicloRef.current.escuchar?.(), 200);
    };
    rec.onerror = ev => {
      if (recRef.current === rec) recRef.current = null;
      const motivo = ev?.error || "";
      // Un permiso denegado no se arregla reintentando, y reintentar en bucle es peor que
      // colgar: se dice qué pasa. Lo transitorio (no-speech, network) lo reabre onend.
      if (motivo === "not-allowed" || motivo === "service-not-allowed") {
        colgarLlamada("No tengo permiso para usar el micrófono.");
      } else if (motivo === "audio-capture") {
        colgarLlamada("No encuentro ningún micrófono.");
      }
    };
    try {
      rec.start();
      recRef.current = rec;
      setJarvisFase("escuchando");
    } catch { /* start() sobre uno que ya arrancó: lo reabre onend */ }
  }

  /** Un turno de llamada, retransmitido.
   *
   *  Va contra `/jarvis/voz` y no contra `/jarvis` porque el silencio mientras Jarvis
   *  trabaja es el problema que más se nota por teléfono: una pregunta que toca el
   *  calendario son cinco segundos de nada. Este endpoint avisa antes de usar cada
   *  herramienta y con eso se dice en voz alta "déjame mirar el calendario" mientras el
   *  turno sigue su curso. Lo demás —historial, mensajes, errores— funciona igual.
   *
   *  Y la respuesta se va diciendo SEGÚN SE ESCRIBE: los trozos llegan por el evento
   *  `texto` y se mandan al sintetizador sin esperar al final del turno. Es lo que hace
   *  que hablar y pensar dejen de sumarse — antes la síntesis no arrancaba hasta que el
   *  modelo había terminado, y eran dos segundos largos de silencio en cada respuesta.
   */
  async function turnoDeLlamada(dicho) {
    setJarvisFase("pensando");
    const historial = jarvisHistorial(jarvisMensajes);
    setJarvisMensajes(prev => [...prev, { rol: "user", texto: dicho }]);
    setJarvisPensando(true);
    const miTurno = ++vozTurnoRef.current;
    dichoEnVozRef.current = "";
    empezarAHablar();

    // Se llama SIEMPRE, salga bien o mal: el ciclo de la llamada encadena la escucha con
    // esto, y cualquier camino que no pase por aquí deja la llamada muda para siempre.
    const seguir = () => {
      if (vozTurnoRef.current !== miTurno || !llamadaRef.current) return;
      dejarDeHablar();
      cicloRef.current.escuchar?.();
    };

    // Con mando de apagado: si le cortas a media respuesta, el turno se aborta de verdad
    // en vez de seguir corriendo en el backend —gastando modelo y herramientas— para un
    // texto que ya nadie va a oír. Fuera del `try` porque el `finally` lo necesita.
    const aborto = typeof AbortController !== "undefined" ? new AbortController() : null;
    abortoTurnoRef.current = aborto;

    try {
      const r = await apiFetch(`${API}/jarvis/voz`, {
        method:  "POST",
        headers: jsonHeaders(),
        // El motivo de la llamada acompaña a cada turno, no solo al primero: el prompt
        // se arma de cero en cada uno, así que olvidarlo aquí es olvidarlo siempre.
        body:    JSON.stringify({ mensaje: dicho, historial, voz: true,
                                  ...motivoLlamadaRef.current, ...fotogramaCamara() }),
        signal:  aborto?.signal,
      });
      if (!r.ok) throw await motivoJarvis(r);
      setJarvisFase("hablando");

      // El texto del modelo llega a chorros irregulares —a veces media palabra— y eso no
      // es una frase decible: `trocearParaVoz` decide dónde se corta para que suene a
      // persona, y lo que no da todavía para un trozo digno se queda aquí esperando.
      let porTrocear = "";
      // Trozos mandados a hablar y todavía sin terminar. Solo cuando se vacíe la cola y
      // el turno haya cerrado toca volver a escuchar: encadenar la escucha con el primer
      // trozo dejaría a Jarvis oyéndose a sí mismo decir el resto.
      let sonando    = 0;
      let cerrado    = false;
      let seguido    = false;

      const escucharSiTocaYa = () => {
        if (seguido || !cerrado || sonando > 0) return;
        seguido = true;
        seguir();
      };
      const decirTrozos = (trozos) => {
        for (const trozo of trozos) {
          sonando++;
          // Se apunta al MANDARLO, no al terminarlo: si te pones a hablar encima, lo que
          // estaba sonando en ese instante es justo lo que hay que dejar en el historial,
          // y esperar a su `onended` sería perder la frase que provocó el corte. A cambio
          // puede apuntarse media frase de más, que es el error barato de los dos.
          dichoEnVozRef.current = `${dichoEnVozRef.current} ${trozo}`.trim();
          hablarJarvis(trozo, () => { sonando--; escucharSiTocaYa(); }, { encolar: true });
        }
      };

      await leerEventos(r, (tipo, datos) => {
        if (vozTurnoRef.current !== miTurno) return;
        // Lo que se dice mientras trabaja. No espera a nada ni encadena la escucha: es
        // relleno, no la respuesta. Encolado, para que no corte lo que Jarvis ya iba
        // diciendo antes de ponerse a mirar nada.
        //
        // Antes del relleno se suelta lo que el modelo escribió antes de pedir la
        // herramienta («Déjame mirar el calendario.»): esa vuelta ya terminó, y el punto
        // del final se quedaba en el buffer esperando un espacio que solo llega cuando
        // la herramienta acaba. Sonaba después del relleno y pegado a la respuesta.
        if (tipo === "herramienta") {
          decirTrozos(trocearParaVoz(porTrocear, { fin: true }).trozos);
          porTrocear = "";
          if (datos.decir) hablarJarvis(datos.decir, null, { encolar: true });
        }
        if (tipo === "texto") {
          porTrocear += datos.delta || "";
          const { trozos, resto } = trocearParaVoz(porTrocear);
          porTrocear = resto;
          decirTrozos(trozos);
        }
        if (tipo === "error") {
          setJarvisMensajes(prev => [...prev, { rol: "aviso", texto: datos.detalle || jarvisMotivoError(0) }]);
        }
        if (tipo === "fin") {
          finDeTurnoRef.current = miTurno;
          setJarvisMensajes(prev => [...prev, {
            rol:          "assistant",
            texto:        datos.respuesta || "(sin respuesta)",
            herramientas: datos.herramientas || [],
          }]);
          setJarvisPendiente(datos.pendiente || null);
          // `por_decir` es lo que el backend sabe que NO ha salido ya por el altavoz:
          // vacío cuando la respuesta se fue diciendo mientras se escribía, y la
          // respuesta entera cuando no hubo deltas (el modelo se quedó mudo y el backend
          // puso otro texto en su lugar). Decir `respuesta` a secas la repetiría entera.
          const queda = datos.por_decir ?? datos.respuesta ?? "";
          decirTrozos(trocearParaVoz(porTrocear + queda, { fin: true }).trozos);
          porTrocear = "";
          cerrado    = true;
          escucharSiTocaYa();   // por si no quedaba nada que decir
        }
      });
      // El stream se cortó sin evento de cierre (red caída a media respuesta): nadie iba
      // a encadenar la escucha, así que la llamada se quedaría oyendo el silencio.
      cerrado = true;
      escucharSiTocaYa();
    } catch (e) {
      // Cortar a Jarvis aborta este fetch, y eso llega aquí como un error que NO lo es:
      // avisar de un fallo cada vez que le interrumpes sería absurdo, y `seguir()` volvería
      // a abrir el micro que `interrumpirAJarvis` acaba de abrir. El turno ya está
      // invalidado, así que basta con salir sin ruido.
      if (vozTurnoRef.current !== miTurno) return;
      setJarvisMensajes(prev => [...prev, {
        rol: "aviso", texto: e?.explicado ? e.message : jarvisMotivoError(0),
      }]);
      seguir();
    } finally {
      if (abortoTurnoRef.current === aborto) abortoTurnoRef.current = null;
      setJarvisPensando(false);
    }
  }

  // El permiso para hablar con ElevenLabs, pedido POR ADELANTADO. Dos motivos, y los dos
  // son de latencia: el token dura 15 minutos y se consume al abrir el socket, así que
  // pedirlo al pulsar "llamar" metería una ida y vuelta antes de la primera palabra; y
  // como el backend escala a cero, esa ida y vuelta puede ser el arranque en frío de
  // 10–15 segundos de Fly. Pidiéndolo antes, el backend ya está despierto cuando llamas.
  const vozPermisoRef  = useRef(null);
  const vozPidiendoRef = useRef(false);
  // `true` cuando el backend ha dicho que no hay voz de pago (503) o no se le ha podido
  // preguntar. Distinto de "aún no ha contestado", que es lo que se espera al descolgar.
  const vozNoDisponibleRef = useRef(false);

  async function pedirPermisoVoz() {
    if (vozPidiendoRef.current) return;   // ya hay uno en vuelo: pedir dos gasta dos
    vozPidiendoRef.current = true;
    try {
      const r = await apiFetch(`${API}/voz/token`, {
        method:  "POST",
        headers: jsonHeaders(),
        body:    JSON.stringify({ tipo: "tts_websocket" }),
      });
      // 503 es la respuesta normal cuando la voz de pago no está configurada, que es el
      // caso por defecto. No es un error: se sigue con la voz del navegador.
      vozPermisoRef.current = r.ok ? { ...await r.json(), pedidoEn: Date.now() } : null;
      // Que no haya voz de pago es una respuesta, no un fallo, y hay que distinguirla de
      // "todavía no ha llegado": la pantalla de llamada espera al permiso antes de dejar
      // descolgar, y sin esto esperaría el timeout entero cada vez para nada. Se limpia al
      // acertar, porque un 401 de paso no puede condenar la voz para el resto de la sesión.
      vozNoDisponibleRef.current = !r.ok;
    } catch { vozPermisoRef.current = null; vozNoDisponibleRef.current = true; }
    finally { vozPidiendoRef.current = false; }
  }

  /** El permiso para escuchar con Scribe. Token de un solo uso, como el de la voz.
   *
   *  Va aparte de `pedirPermisoVoz` y no dentro porque son dos tokens distintos y con
   *  suertes distintas: la voz puede estar en Azure —que no necesita permiso ninguno— y
   *  la escucha seguir siendo de ElevenLabs, que es justo la combinación de hoy. Pedir
   *  los dos en el mismo sitio ataría una a la otra sin motivo.
   *
   *  Un 503 aquí es la respuesta normal si no hay ElevenLabs configurado, y no es un
   *  fallo: se escucha con el reconocimiento del navegador, como toda la vida.
   */
  async function pedirPermisoEscucha() {
    try {
      const r = await apiFetch(`${API}/voz/token`, {
        method:  "POST",
        headers: jsonHeaders(),
        body:    JSON.stringify({ tipo: "realtime_scribe" }),
      });
      scribePermisoRef.current = r.ok ? { ...await r.json(), pedidoEn: Date.now() } : null;
    } catch { scribePermisoRef.current = null; }
  }

  /** Arranca el micrófono continuo de la llamada. No se espera: si tarda o falla, la
   *  llamada ya está escuchando con el navegador y esto solo la mejora cuando llega. Se
   *  llama UNA vez por llamada, no por turno.
   *
   *  El primero que se prueba es el Whisper de jacobo, por el puente `/voz/oido`: gratis
   *  y el mismo oído que el teléfono. Si jacobo no contesta al empezar, se pasa a Scribe
   *  sin decir nada; si se cae a media llamada, se dice y se pasa a Scribe, y si tampoco
   *  hay Scribe, al reconocimiento del navegador. */
  function abrirEscuchaDeJacobo() {
    const miTurno = vozTurnoRef.current;
    // La misma marca que usa Scribe: mientras se monta, el reconocimiento del navegador
    // espera en vez de abrir un segundo micrófono (ver abrirEscuchaDeScribe).
    scribeRef.current = "pidiendo";
    const aScribe = () => {
      if (scribeRef.current === "pidiendo") scribeRef.current = null;
      if (!llamadaRef.current) return;
      abrirEscuchaDeScribe();
      // Sin permiso de Scribe no hay nada en vuelo: que escuche el navegador.
      if (!scribeRef.current && !hablandoRef.current) cicloRef.current.escuchar?.();
    };
    escucharConOido({
      url:   urlDelOido(API),
      token: (() => { try { return localStorage.getItem("la_token") || ""; } catch { return ""; } })(),
      alParcial: (texto) => cicloRef.current.parcial?.(texto),
      alCerrar:  (texto) => cicloRef.current.cerrada?.(texto),
      alFallar:  (motivo) => {
        scribeRef.current = null;
        if (!llamadaRef.current) return;
        setJarvisMensajes(prev => [...prev, {
          rol: "aviso", texto: `He perdido el oído de jacobo (${motivo}); sigo escuchando por otra vía.`,
        }]);
        aScribe();
      },
    }).then((escucha) => {
      if (!escucha) { aScribe(); return; }
      if (!llamadaRef.current || vozTurnoRef.current < miTurno) {
        escucha.parar();
        if (scribeRef.current === "pidiendo") scribeRef.current = null;
        return;
      }
      scribeRef.current = escucha;
      pararEscucha();   // dos capturas del micro a la vez se rompen en iOS
    }).catch(() => { aScribe(); });
  }

  /** El de reserva: Scribe de ElevenLabs, de pago por minuto de micro abierto (0,39 $/h)
   *  hasta que se cuelgue. */
  function abrirEscuchaDeScribe() {
    const permiso = scribePermisoRef.current;
    // El token vale 15 minutos y el de la voz ya enseñó lo que pasa al estrenar uno
    // pasado de fecha: el socket lo acepta y lo cierra acto seguido con `invalid_token`.
    // Uno viejo no se estrena; se tira y se pide otro para la próxima.
    if (!permiso?.token || Date.now() - (permiso.pedidoEn || 0) >= VOZ_TOKEN_VIDA_MS) {
      scribePermisoRef.current = null;
      pedirPermisoEscucha();
      return;
    }
    const miTurno = vozTurnoRef.current;
    scribePermisoRef.current = null;   // de un solo uso: gastado
    // Marca mientras se monta, con el mismo truco que `bargeRef`. Sin ella hay una
    // ventana —desde que se descuelga hasta que el socket abre— en la que el
    // reconocimiento del navegador ya está escuchando y Scribe está pidiendo el
    // micrófono: DOS capturas a la vez, que es exactamente lo que este repositorio tiene
    // documentado que se rompe en iOS y en los WebView. Con la marca, quien escucha
    // espera en vez de abrir un micro que va a sobrar en medio segundo.
    scribeRef.current = "pidiendo";
    /** Renunciar a Scribe en esta llamada y volver al micrófono del navegador. Se pasa
     *  por aquí en TODOS los caminos que no acaban en un socket vivo: si alguno se
     *  dejara la marca puesta, la llamada se quedaría sorda para siempre esperando a un
     *  transcriptor que no viene, y sin un solo error en ninguna consola. */
    const alNavegador = () => {
      if (scribeRef.current !== "pidiendo") return;
      scribeRef.current = null;
      if (llamadaRef.current && !hablandoRef.current) cicloRef.current.escuchar?.();
    };
    escucharConScribe({
      token:  permiso.token,
      modelo: permiso.model_id,
      alParcial: (texto) => cicloRef.current.parcial?.(texto),
      alCerrar:  (texto) => cicloRef.current.cerrada?.(texto),
      alFallar:  (motivo) => {
        // No se cuelga: se cae al reconocimiento del navegador y se dice, que es lo que
        // hace la voz cuando ElevenLabs se queda muda. Quedarse sordo en silencio es el
        // fallo que ha costado dos tardes en este fichero.
        scribeRef.current = null;
        if (!llamadaRef.current) return;
        setJarvisMensajes(prev => [...prev, {
          rol: "aviso", texto: `No he podido escucharle con ElevenLabs (${motivo}); sigo con el micrófono del navegador.`,
        }]);
        if (!hablandoRef.current) cicloRef.current.escuchar?.();
      },
    }).then((escucha) => {
      // Colgar mientras esto seguía en vuelo dejaría un micrófono abierto y pagándose
      // para una llamada que ya no existe. El número de turno dice de quién es.
      // `null` es "aquí no hay Scribe" (sin micro, sin permiso, sin WebSocket): no es un
      // fallo que anunciar, es esta llamada escuchando como toda la vida.
      if (!escucha) { alNavegador(); return; }
      if (!llamadaRef.current || vozTurnoRef.current < miTurno) { escucha.parar(); alNavegador(); return; }
      scribeRef.current = escucha;
      // Y se cierra el del navegador por si llegó a abrirse: dos capturas del micrófono
      // a la vez es lo que se rompe en iOS y en los WebView.
      pararEscucha();
      pedirPermisoEscucha();   // el de la siguiente llamada, ya
    }).catch(() => { alNavegador(); });
  }

  /** El audio de una frase, para la voz de Azure. Se le pasa a `abrirVozAzure`, que no
   *  sabe de red ni de sesión: solo llama a esto y reproduce lo que le devuelva.
   *
   *  La `señal` llega desde el barge-in — al cortar a Jarvis se aborta lo que hubiera
   *  pedido y no se espera un audio que ya no viene a cuento. */
  async function pedirAudioVoz(texto, señal) {
    const r = await apiFetch(`${API}/voz/decir`, {
      method:  "POST",
      headers: jsonHeaders(),
      body:    JSON.stringify({ texto }),
      signal:  señal,
    });
    // Un 503 aquí es "esta voz no está puesta" y un 502 es "Azure no ha contestado"; los
    // dos acaban igual, en la voz del navegador, así que no hace falta distinguirlos.
    if (!r.ok) throw new Error(`voz/decir devolvió ${r.status}`);
    return await r.arrayBuffer();
  }

  // Con `token`, y no al montar a secas: este componente se monta TAMBIÉN en la
  // pantalla de login —devuelve <LoginScreen/> al final, pero los hooks corren igual—
  // y sin la guarda pedía el permiso sin sesión, con lo que cada carga dejaba un 401
  // en la consola del navegador. El resto de efectos de datos llevan esta misma
  // guarda; a este se le olvidó.
  //
  // Y no basta con pedirlo una vez: EL TOKEN CADUCA A LOS 15 MINUTOS. En el móvil lo
  // normal es abrir el dashboard, guardarse el teléfono y llamar mucho después; con el
  // token muerto, ElevenLabs cierra el socket con `invalid_token` y Jarvis se queda sin
  // su voz. Así que se renueva al volver a la pestaña (que es justo lo que pasa al
  // desbloquear el móvil) y, mientras siga a la vista, cada diez minutos.
  useEffect(() => {
    if (!token) return;
    const caducado = () => {
      const p = vozPermisoRef.current;
      return !p || Date.now() - (p.pedidoEn || 0) > VOZ_TOKEN_RENUEVA_MS;
    };
    const renovar = () => {
      if (caducado()) pedirPermisoVoz();
      // El de escuchar caduca igual y por el mismo reloj: se renueva a la vez para no
      // duplicar temporizadores ni oyentes de `visibilitychange`.
      const e = scribePermisoRef.current;
      if (!e || Date.now() - (e.pedidoEn || 0) > VOZ_TOKEN_RENUEVA_MS) pedirPermisoEscucha();
    };
    renovar();
    // Con la pestaña oculta el tic no pide nada: son dos tokens cada diez minutos para
    // una pestaña que nadie mira —toda la noche, si se queda abierta— y `alVolver`
    // renueva lo caducado en cuanto vuelve a verse, que es cuando se va a llamar.
    const reloj = setInterval(() => {
      if (document.visibilityState !== "hidden") renovar();
    }, VOZ_TOKEN_RENUEVA_MS);
    const alVolver = () => { if (document.visibilityState === "visible") renovar(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(reloj);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [token]);

  /** Abre la llamada. `apertura` es lo primero que se dice: por defecto «Dime.», porque
   *  la llamas tú y ya sabes a qué; con texto cuando la llamada la ha provocado algo
   *  (un arreglo esperando permiso) y hay que contarlo antes de escuchar. */
  function iniciarLlamada(apertura) {
    if (!VOZ_NAVEGADOR || !VOZ_SINTESIS || llamadaRef.current) return;
    // Dentro del gesto y sin `await` de por medio A PROPÓSITO: iOS solo desbloquea el
    // AudioContext dentro de un toque del usuario, y cualquier espera antes de crearlo
    // deja la llamada muda en el móvil. Por eso el permiso se pidió por adelantado.
    const permiso = vozPermisoRef.current;
    // Un token pasado de fecha no se estrena: el socket lo rechazaría con
    // `invalid_token` y la llamada empezaría con un aviso rojo y la voz robótica. Se
    // tira y se pide otro para la siguiente; esta va con la del navegador desde el
    // principio, sin dar el rodeo.
    // El permiso de Fish y el de Azure no caducan porque no hay tal permiso: su audio lo
    // sirve el backend (`/voz/decir`) con el JWT de siempre. Solo el de ElevenLabs tiene
    // fecha.
    const porBackend = permiso && (permiso.proveedor === "fish" || permiso.proveedor === "azure");
    const fresco  = permiso && (porBackend
      || Date.now() - (permiso.pedidoEn || 0) < VOZ_TOKEN_VIDA_MS);
    if (permiso && !fresco) { vozPermisoRef.current = null; pedirPermisoVoz(); }
    // Lo que se estuviera leyendo de una respuesta escrita se calla al descolgar.
    vozLeida?.callar();
    // Cualquiera de las dos voces de pago puede quedarse muda a media llamada, y las dos
    // se rinden igual: se renuncia a ella para el resto de la llamada y se dice con la
    // del navegador todo lo que quedó sin decir. Una voz robótica es mucho mejor que el
    // silencio, y el silencio es el fallo que no se ve.
    const caerAlNavegador = (quien) => (sinDecir) => {
      const primera = vozDePago !== null;
      vozDePago = null;
      if (primera) {
        setJarvisMensajes(prev => [...prev, {
          rol: "aviso", texto: `La voz de ${quien} no ha sonado; sigo con la del navegador.`,
        }]);
      }
      // En orden y encolando: son frases seguidas de la misma respuesta, y si cada una
      // cortara a la anterior solo se oiría la última.
      sinDecir.forEach(([texto, alTerminar], i) => {
        hablarJarvis(texto, alTerminar, { encolar: i > 0 });
      });
    };
    if (fresco && porBackend) {
      // Sin token que gastar ni que renovar: por eso aquí no se vuelve a pedir permiso,
      // al revés que en la rama de ElevenLabs. El reproductor es el mismo para Azure y
      // Fish; si la primera falla en una frase, el backend ya la ha dicho con la otra.
      vozDePago = abrirVozAzure({
        pedirAudio: pedirAudioVoz,
        alFallar:   caerAlNavegador(permiso.proveedor === "fish" ? "Fish Audio" : "Azure"),
      });
    } else if (fresco) {
      vozDePago = abrirVozEleven({
        token:   permiso.token,
        voiceId: permiso.voice_id,
        modelId: permiso.model_id,
        formato: permiso.formato,
        // Aquí el mudo tiene además una causa propia: ElevenLabs termina el turno sin
        // mandar audio y sin error con una voz de la biblioteca en plan gratuito.
        alFallar: caerAlNavegador("ElevenLabs"),
      });
      // El token se acaba de gastar: se pide el de la siguiente llamada ya.
      vozPermisoRef.current = null;
      pedirPermisoVoz();
    }
    llamadaRef.current     = true;
    buferRef.current       = "";
    reaperturasRef.current = 0;
    // El micrófono de pago se abre UNA vez por llamada y desde el gesto, como el audio:
    // en iOS un AudioContext creado fuera de un toque nace suspendido. No se espera a que
    // esté —la llamada arranca escuchando con el navegador— y cuando llega, sustituye.
    abrirEscuchaDeJacobo();
    setJarvisLlamada(true);
    setJarvisParcial("");
    setJarvisFase("hablando");
    // Se saluda DESDE el toque a propósito: iOS solo desbloquea el audio de
    // speechSynthesis dentro de un gesto del usuario, y si el primer `speak` llegara
    // después del primer fetch la llamada sería muda en el móvil. De paso confirma que
    // el audio va antes de ponerse a hablar solo.
    const miTurno = ++vozTurnoRef.current;
    const primera = (typeof apertura === "string" && apertura.trim()) || "Dime.";
    // La apertura entra en el historial cuando la hay: es Jarvis diciendo algo, y sin
    // esto tu «sí, despliégalo» llegaría al modelo sin la pregunta a la que contesta.
    if (primera !== "Dime.") {
      setJarvisMensajes(prev => [...prev, { rol: "assistant", texto: primera }]);
    }
    dichoEnVozRef.current = "";
    empezarAHablar();
    hablarJarvis(primera, () => {
      if (vozTurnoRef.current !== miTurno) return;
      dejarDeHablar();
      cicloRef.current.escuchar?.();
    });
  }

  // ── La llamada entrante ───────────────────────────────────────────────────
  // El aviso del móvil abre el dashboard con `?llamada=1` y eso pinta una pantalla de
  // llamada, no una pestaña más. Existe por una razón concreta y no estética: **iOS solo
  // desbloquea el audio dentro de un gesto del usuario**, así que la llamada no puede
  // arrancar sola al cargar. Hacía falta un toque de todas formas, y un botón verde de
  // «Contestar» es la forma honesta de pedirlo: convierte la limitación del navegador en
  // la parte que hace que esto se parezca a coger el teléfono.
  useEffect(() => {
    if (!token || !llamadaEntranteDeUrl(window.location.search)) return;
    let vivo = true;
    // El id se lee ANTES de limpiar la barra, que es lo que se hace justo debajo.
    const cual = avisoDeLlamadaDeUrl(window.location.search);
    const clase = tipoDeLlamadaDeUrl(window.location.search);
    const porLaNoche = nocheDeLlamadaDeUrl(window.location.search);
    // Y se guardan, porque no valen solo para descolgar: acompañan a CADA turno de la
    // conversación. El prompt de Jarvis mira lo mismo que esta pantalla, y sin el id
    // vuelve a resolver «lo más reciente» — que es cómo acababa descolgando para hablarte
    // de un despliegue cuando habías pulsado «Hablarlo» sobre un issue.
    motivoLlamadaRef.current = { aviso: cual, tipo: clase };
    // Se quitan los parámetros ya: si te quedas en el dashboard y recargas más tarde, no
    // debe volver a sonar una llamada que ya contestaste.
    try {
      const limpia = new URL(window.location.href);
      limpia.searchParams.delete("llamada");
      limpia.searchParams.delete("aviso");
      limpia.searchParams.delete("tipo");
      limpia.searchParams.delete("noche");
      window.history.replaceState({}, "", limpia);
    } catch { /* mejor esfuerzo: no vale tirar la llamada por no poder limpiar la barra */ }
    (async () => {
      let pendiente = null;
      try {
        // `/llamada/pendiente` y no `/despliegue/pendiente`: la pantalla ya no sabe por
        // qué suena. Un permiso de despliegue, un aviso que dejó una sesión de Claude
        // Code, o lo que venga después — quien ordena qué se anuncia primero es el
        // backend, que es el único que los conoce todos.
        // Con `aviso` se anuncia ESA decisión y no la que gane ese orden: el botón
        // «Hablarlo» de una revisión trae el id de la que tenías en la mano, y entre
        // pulsarlo y descolgar pueden haber entrado otras.
        const consulta = cual
          ? `?aviso=${cual}${clase ? `&tipo=${clase}` : ""}`
          : porLaNoche ? "?noche=1" : "";
        const r = await apiFetch(`${API}/llamada/pendiente${consulta}`,
                                 { headers: authHeaders() });
        if (r.ok) pendiente = (await r.json())?.pendiente || null;
      } catch { /* sin red se descuelga igual, con la frase de respaldo */ }
      if (vivo) {
        setLlamadaEntrante({ ...(pendiente || {}), estado: "sonando",
                             apertura: aperturaDeLlamada(pendiente) });
      }
    })();
    return () => { vivo = false; };
  }, [token]);

  // Esperar al permiso de voz ANTES de dejar descolgar, y esperarlo aquí, que es donde
  // esperar no molesta: un teléfono también tarda un momento en dar línea. Antes se podía
  // descolgar en el acto y, con la máquina de Fly despertando, el permiso llegaba tarde:
  // la llamada salía con la voz del navegador y parecía que ElevenLabs no funcionaba.
  useEffect(() => {
    if (llamadaEntrante?.estado !== "sonando") return;
    setVozLista(false);
    const desde = Date.now();
    const mirar = () => {
      // Se descuelga en cuanto hay permiso, o si ya se sabe que no hay voz de pago, o si
      // tarda demasiado: quedarse sin poder contestar es peor que contestar con la voz
      // del navegador. La llamada nunca se bloquea por esto.
      if (vozPermisoRef.current || vozNoDisponibleRef.current
          || Date.now() - desde > VOZ_ESPERA_MAX_MS) {
        setVozLista(true);
        clearInterval(reloj);
      }
    };
    const reloj = setInterval(mirar, 250);
    mirar();
    return () => clearInterval(reloj);
  }, [llamadaEntrante?.estado]);

  // Colgar hablando («adiós») cierra la llamada por dentro, pero la pantalla se quedaría
  // puesta tapando el dashboard. Se cierra cuando la llamada deja de estar viva.
  useEffect(() => {
    if (llamadaEntrante?.estado === "hablando" && !jarvisLlamada) setLlamadaEntrante(null);
  }, [jarvisLlamada, llamadaEntrante?.estado]);

  /** Descolgar. Todo lo de dentro va SIN `await` por delante: es el gesto que desbloquea
   *  el audio en iOS y cualquier espera antes de hablar deja la llamada muda en el móvil,
   *  que es el mismo motivo por el que `iniciarLlamada` saluda desde el toque. */
  function contestarLlamada() {
    if (!vozLista) return;
    iniciarLlamada(llamadaEntrante?.apertura);
    // Solo se pasa a "hablando" si la llamada ha arrancado de verdad: `iniciarLlamada` se
    // sale sin hacer nada en un navegador que no sabe escuchar, y dejar la pantalla puesta
    // sería quedarse mirando un «Te escucho…» que no escucha a nadie.
    setLlamadaEntrante(prev => (prev && llamadaRef.current ? { ...prev, estado: "hablando" } : null));
  }

  // Los callbacks del reconocimiento y de la síntesis nacen en un render y siguen vivos
  // muchos renders después. Sin esta indirección leerían el `jarvisMensajes` del momento
  // en que empezó la llamada, y Jarvis perdería el hilo de su propia conversación a
  // partir del segundo turno.
  const cicloRef = useRef({});
  useEffect(() => {
    cicloRef.current = {
      escuchar: escucharEnLlamada, turno: turnoDeLlamada, fin: finDeFrase,
      parcial:  parcialDeScribe,   cerrada: cerradaDeScribe,
      confirmar: confirmarEnLlamada, descartar: descartarEnLlamada,
    };
  });

  // Salir del dashboard con una llamada abierta dejaría el micro escuchando y la voz
  // sonando sola. Solo toca refs: nada de estado sobre un componente ya desmontado.
  useEffect(() => () => {
    llamadaRef.current = false;
    if (silencioRef.current) clearTimeout(silencioRef.current);
    if (bargeFalsoRef.current) clearTimeout(bargeFalsoRef.current);
    try { recRef.current?.stop(); } catch { /* mejor esfuerzo */ }
    try { scribeRef.current?.parar?.(); } catch { /* mejor esfuerzo */ }
    try { VOZ_SINTESIS?.cancel(); } catch { /* mejor esfuerzo */ }
    // El medidor del barge-in tiene un micrófono abierto: sin cerrarlo aquí, el punto
    // rojo de "esta pestaña te está grabando" se queda puesto al salir del dashboard.
    try { abortoTurnoRef.current?.abort(); } catch { /* mejor esfuerzo */ }
    if (bargeRef.current && bargeRef.current !== "pidiendo") {
      try { bargeRef.current.parar(); } catch { /* mejor esfuerzo */ }
    }
    bargeRef.current = null;
    // El WebSocket y el AudioContext de ElevenLabs no se cierran solos al desmontar: sin
    // esto se quedaría un socket abierto por cada vez que entras y sales.
    try { vozDePago?.cerrar(); } catch { /* mejor esfuerzo */ }
    vozDePago = null;
    try { vozLeida?.cerrar(); } catch { /* mejor esfuerzo */ }
    vozLeida = null;
  }, []);

  // La conversación sobrevive a una recarga, acotada: guardar el hilo entero llenaría
  // la cuota de localStorage con algo que nadie va a releer.
  useEffect(() => {
    try {
      // Los avisos NO se guardan. Cuentan algo de la sesión en curso ("la voz no ha
      // sonado", "he colgado porque llevabas un rato callado") y al volver a entrar se
      // leen como si estuviera pasando ahora: abrías el dashboard en el móvil y lo
      // primero que veías era un error en rojo de una llamada de anteayer.
      const guardable = jarvisMensajes.filter(m => m.rol !== "aviso").slice(-40);
      localStorage.setItem("la_jarvis_chat", JSON.stringify(guardable));
    } catch { /* mejor esfuerzo: cuota llena o modo privado */ }
  }, [jarvisMensajes]);

  useEffect(() => {
    jarvisFinRef.current?.scrollIntoView({ block: "nearest" });
  }, [jarvisMensajes, jarvisPensando]);

  // ── Conteo de ropa (widget temporal, persistido en el backend) ───────────
  // Redimensiona la foto elegida a máx. 600px y la convierte a JPEG en base64,
  // para no subir imágenes de varios MB al backend.
  function onClothingPhoto(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 600;
        let { width, height } = img;
        if (width > max || height > max) {
          const r = Math.min(max / width, max / height);
          width  = Math.round(width  * r);
          height = Math.round(height * r);
        }
        try {
          const canvas = document.createElement("canvas");
          canvas.width = width; canvas.height = height;
          canvas.getContext("2d").drawImage(img, 0, 0, width, height);
          setClothingPhoto(canvas.toDataURL("image/jpeg", 0.7));
        } catch { setClothingPhoto(reader.result); }
      };
      img.onerror = () => setClothingPhoto(reader.result);
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // Cierra el formulario de alta y limpia sus campos (guardado con éxito y Cancelar).
  function closeClothingForm() {
    setShowClothingForm(false);
    setClothingError(null);
    setClothingName(""); setClothingPrice(""); setClothingPhoto(null);
  }

  async function addClothing() {
    if (clothingSaving) return;
    const price = parseFloat(String(clothingPrice).replace(",", "."));
    setClothingSaving(true);
    setClothingError(null);
    try {
      const r = await apiFetch(`${API}/clothing`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({
          name:     clothingName.trim(),
          price:    Number.isFinite(price) ? price : 0,
          currency: clothingCurrency,
          photo:    clothingPhoto,
        }),
      });
      let data = {};
      try { data = await r.json(); } catch { /* respuesta sin cuerpo JSON */ }
      if (r.ok && data.ok && data.item) {
        setClothing(prev => [data.item, ...prev]);
        closeClothingForm();
      } else {
        // Mostrar el fallo: el código de estado dice qué pasó (404 = backend sin
        // desplegar los endpoints, 502 = problema con la tabla, 401/403 = sesión).
        setClothingError(`No se pudo guardar (error ${r.status})${data.detail ? `: ${data.detail}` : ""}`);
      }
    } catch {
      setClothingError("No se pudo conectar con el servidor.");
    }
    finally { setClothingSaving(false); }
  }

  async function deleteClothing(id) {
    try {
      const r = await apiFetch(`${API}/clothing/${id}`, { method: "DELETE", headers: authHeaders() });
      if (r.ok) setClothing(prev => prev.filter(c => c.id !== id));
    } catch { /* mejor esfuerzo: ignorar */ }
  }

  function cerrarLibroForm() {
    setShowLibroForm(false);
    setLibroError(null);
    setLibroTitulo(""); setLibroAutor(""); setLibroPortada(null); setLibroSugerencias([]);
    setLibroEstadoNuevo("leyendo");
    setLibroEmpezado(isoHoy()); setLibroTerminado(isoHoy());
  }

  function elegirSugerenciaLibro(sug) {
    setLibroTitulo(sug.titulo || "");
    setLibroAutor(sug.autor || "");
    setLibroPortada(sug.portada || null);
    setLibroSugerencias([]);
  }

  async function addLibro() {
    if (libroSaving || !libroTitulo.trim()) return;
    setLibroSaving(true);
    setLibroError(null);
    const leyendo    = libroEstadoNuevo !== "pendiente";
    const terminado  = libroEstadoNuevo === "terminado";
    try {
      const r = await apiFetch(`${API}/libros`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({
          titulo:    libroTitulo.trim(),
          autor:     libroAutor.trim() || null,
          portada:   libroPortada,
          empezado:  leyendo && libroEmpezado ? libroEmpezado : null,
          terminado: terminado && libroTerminado ? libroTerminado : null,
        }),
      });
      let data = {};
      try { data = await r.json(); } catch { /* respuesta sin cuerpo JSON */ }
      if (r.ok && data.ok && data.libro) {
        setLibros(prev => [data.libro, ...prev]);
        cerrarLibroForm();
      } else {
        const detalle = typeof data.detail === "string" ? `: ${data.detail}` : "";
        setLibroError(`No se pudo guardar (error ${r.status})${detalle}`);
      }
    } catch {
      setLibroError("No se pudo conectar con el servidor.");
    }
    finally { setLibroSaving(false); }
  }

  // Cambia solo las fechas que se le pasen; `null` borra la fecha (desmarcar «terminado»).
  async function fechasLibro(id, cambios) {
    try {
      const r = await apiFetch(`${API}/libros/${id}`, {
        method: "PATCH", headers: jsonHeaders(), body: JSON.stringify(cambios),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.libro) setLibros(prev => prev.map(l => l.id === id ? data.libro : l));
      else setLibroError(typeof data.detail === "string" ? data.detail : `No se pudo actualizar (error ${r.status})`);
    } catch {
      setLibroError("No se pudo conectar con el servidor.");
    }
  }

  async function deleteLibro(id) {
    try {
      const r = await apiFetch(`${API}/libros/${id}`, { method: "DELETE", headers: authHeaders() });
      if (r.ok) setLibros(prev => prev.filter(l => l.id !== id));
    } catch { /* mejor esfuerzo: ignorar */ }
  }

  // ── Estado del sistema ───────────────────────────────────────────────────
  // Las señales de si algo va mal ya existían, pero repartidas: si el backend
  // responde, si la sesión de Outlook sigue viva, cuándo sincronizó el Watch, si el
  // agente contesta. Juntarlas evita tener que abrir logs para saber qué se ha caído.

  // La línea de resumen de ⚙ necesita `resumenEstado`, que vive con la lógica de la zona
  // dev y va en su chunk: se descarga la primera vez que se abre ⚙, en paralelo con las
  // consultas de `cargarEstadoSistema`, que tardan más. Si la descarga falla (un
  // despliegue con la pestaña abierta, sin red), la línea lo dice en vez de quedarse
  // esperando.
  function cargarResumenEstado() {
    if (resumenEstado) return;
    import("../lib/dev").then(
      m  => setResumenEstado(() => m.resumenEstado),
      () => setResumenEstado(() => () => ({ tono: "muted", texto: "no se ha podido cargar el resumen" })),
    );
  }

  // Se refresca al abrir ajustes y con el botón, nunca en bucle. Las consultas son las
  // mismas que las de la pestaña Estado de la zona dev, y por eso salen de la misma
  // función: aquí había una copia a mano que no guardaba `brief`, y la línea de ⚙ decía
  // «todo responde» con el resumen diario pausado mientras la zona dev lo pintaba en
  // ámbar. `leerEstadoSistema` no lanza: lo que no responde se queda en null.
  async function cargarEstadoSistema() {
    if (sysLoading) return;
    setSysLoading(true);
    try {
      const datos = await leerEstadoSistema(AGENT_ID);
      // El interruptor del resumen diario pinta lo que diga el backend; si esta vez no
      // ha contestado, se queda lo último que dijo.
      if (datos.brief) setBriefCfg(datos.brief);
      setSysStatus(datos);
    } finally {
      setSysLoading(false);
    }
  }

  // Enciende, apaga o pausa el resumen diario. La respuesta del PATCH ya trae el estado
  // completo (incluida la pausa vencida, que el backend reporta como si no existiera),
  // así que se pinta lo que diga el backend y no lo que creamos haber puesto.
  async function guardarBriefAjustes(cambios) {
    if (briefGuardando) return;
    setBriefGuardando(true);
    setBriefError("");
    // Si no entra, se dice: el interruptor sigue pintando lo que diga el backend, así que
    // sin aviso el toque simplemente «no hacía nada».
    try {
      const r = await apiFetch(`${API}/brief/ajustes`, {
        method: "PATCH", headers: jsonHeaders(), body: JSON.stringify(cambios),
      });
      const { ok, cuerpo, error } = await leerEscritura(r);
      if (ok) setBriefCfg(cuerpo);
      else setBriefError(`No se ha guardado: ${error}`);
    } catch {
      setBriefError(`${SIN_CONEXION}: no se ha guardado`);
    }
    setBriefGuardando(false);
  }

  // Fecha del cambio de dispositivo de salud. Se guarda en el servidor y no en
  // localStorage porque el corte lo necesitan también las líneas base que calcula el
  // backend para el resumen de la mañana, no solo este navegador.
  async function guardarCambioDispositivo(cambios) {
    if (dispositivoGuardando) return;
    setDispositivoGuardando(true);
    setDispositivoError("");
    try {
      const r = await apiFetch(`${API}/health/ajustes`, {
        method: "PATCH", headers: jsonHeaders(), body: JSON.stringify(cambios),
      });
      const { ok, cuerpo: d, error } = await leerEscritura(r);
      if (ok) setHealthAjustes({ cambio_dispositivo: d.cambio_dispositivo, dispositivo: d.dispositivo });
      else setDispositivoError(`No se ha guardado: ${error}`);
    } catch {
      setDispositivoError(`${SIN_CONEXION}: no se ha guardado`);
    }
    setDispositivoGuardando(false);
  }

  // «Probar aviso» y «vaciar el registro» se mudaron a la zona dev (docs/ZONA_DEV.md).

  // La cartera de Indexa. El backend la guarda en memoria unas horas (Indexa valora una
  // vez al día), así que la carga normal no sale a la red; `refrescar` es lo que la
  // obliga a preguntar de verdad, y por eso es un botón y no algo automático.
  async function loadFinanzas({ refrescar = false } = {}) {
    setFinanzasCargando(true);
    try {
      const r = await apiFetch(`${API}/finanzas/resumen${refrescar ? "?refrescar=true" : ""}`,
                               { headers: authHeaders() });
      // Un 502 (Indexa caído) trae `{detail}` y no `{configurado}`: sin mirar el estado,
      // ese cuerpo se pintaba como "no está conectado", que manda a mirar el .env cuando
      // el token está perfectamente puesto.
      if (!r.ok) throw new Error("finanzas");
      setFinanzas(await r.json());
    } catch {
      // Si ya había datos en pantalla se quedan: son de hace unas horas y siguen siendo
      // ciertos. Solo cuando no hay nada que enseñar se dice que falló.
      setFinanzas(previo => previo || { error: true });
    }
    setFinanzasCargando(false);
  }

  // La cartera manual de ETFs (Revolut). Igual que Indexa: el precio actual se cachea
  // unas horas en el backend, `refrescar` es lo que fuerza a preguntar de verdad.
  async function loadCarteraEtf({ refrescar = false } = {}) {
    setCarteraEtfCargando(true);
    try {
      const r = await apiFetch(`${API}/finanzas/etfs${refrescar ? "?refrescar=true" : ""}`,
                               { headers: authHeaders() });
      if (!r.ok) throw new Error("cartera-etf");
      setCarteraEtf(await r.json());
    } catch {
      setCarteraEtf(previo => previo || { error: true });
    }
    setCarteraEtfCargando(false);
  }

  // ── El parte del turno de noche ────────────────────────────────────────────
  async function loadParteNoche() {
    try {
      const r = await apiFetch(`${API}/noche/parte`, { headers: authHeaders() });
      if (!r.ok) throw new Error("noche");
      setParteNoche(await r.json() || {});
    } catch {
      // `{}` es «no hay ninguno»; un fallo es otra cosa. Con `{}` aquí el widget decía
      // «Todavía no hay ningún parte» con los borradores de anoche esperando.
      setParteNoche(previo => previo || { error: true });
    }
  }

  // Aprobar aquí NO envía nada: quiere decir «visto y me vale». El correo lo mandas tú
  // desde Borradores, que es donde está el borrador. La lista se actualiza en local sin
  // recargar el parte entero: la decisión ya la ha confirmado el backend.
  // Si no entra, se dice bajo el propio item y los botones se quedan: antes un fallo
  // dejaba el item igual sin una palabra, y el segundo toque parecía el primero.
  async function decidirItemNoche(id, accion) {
    setNocheError(null);
    try {
      const r = await apiFetch(`${API}/noche/items/${id}/decidir`, {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ accion }),
      });
      const { ok, error } = await leerEscritura(r);
      if (!ok) { setNocheError({ id, texto: error }); return; }
      setParteNoche(previo => previo && ({
        ...previo,
        items: (previo.items || []).map(i => (i.id === id ? { ...i, estado: accion } : i)),
      }));
    } catch {
      setNocheError({ id, texto: `${SIN_CONEXION}: no se ha guardado` });
    }
  }

  // ── Alarmas de respaldo ────────────────────────────────────────────────────
  // El widget se recarga solo cada minuto mientras hay algo vivo: sin eso, una alarma
  // que empieza a insistir no se vería moverse en una pantalla ya abierta, que es
  // justo cuando quieres mirarla.
  async function loadAlarmas() {
    try {
      const r = await apiFetch(`${API}/alarmas`, { headers: authHeaders() });
      if (!r.ok) throw new Error("alarmas");
      const datos = await r.json();
      setAlarmas(datos.alarmas || []);
      setAlarmaDormir(datos.dejame_dormir || null);
      setAlarmasError(false);
      if (datos.espera_min) setAlarmaEspera(datos.espera_min);
    } catch {
      // Lo que ya se sabía se queda; lo que no, sigue sin saberse. Un fallo NO es una
      // lista vacía.
      setAlarmasError(true);
    }
  }

  // Con días marcados la fecha sobra: la primera vez la calcula el backend (el próximo
  // día que toque), que es el único que sabe en qué zona horaria vive la alarma.
  function alarmaListaParaPonerse(f) {
    return !f.guardando && !!f.hora && (!!f.fecha || f.repetir.length > 0);
  }

  const ALARMA_FORM_VACIO = { fecha: "", hora: "", etiqueta: "", repetir: [], editando: "", guardando: false, error: "" };

  // Cargar una alarma en el formulario es toda la edición que hace falta: se cambia
  // arriba y el botón pasa a decir «Guardar».
  function editarAlarma(a) {
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(a.cuando || "");
    setAlarmaForm({
      ...ALARMA_FORM_VACIO,
      // De una semanal la fecha no se rescata: la vuelve a calcular el backend a partir
      // de los días, que es de donde salía.
      fecha:    a.repetir?.length ? "" : (m ? m[1] : ""),
      hora:     m ? m[2] : "",
      etiqueta: a.etiqueta || "",
      repetir:  a.repetir || [],
      editando: a.id,
    });
  }

  async function guardarAlarma() {
    if (!alarmaListaParaPonerse(alarmaForm)) return;
    const editando = alarmaForm.editando;
    setAlarmaForm(f => ({ ...f, guardando: true, error: "" }));
    try {
      const r = await apiFetch(`${API}/alarmas${editando ? `/${editando}` : ""}`, {
        method: editando ? "PATCH" : "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ fecha: alarmaForm.repetir.length ? "" : alarmaForm.fecha,
                               hora: alarmaForm.hora,
                               etiqueta: alarmaForm.etiqueta,
                               repetir: alarmaForm.repetir }),
      });
      if (!r.ok) {
        // Sin esto el botón solo se volvía a habilitar y la alarma parecía puesta.
        const error = textoErrorApi(r.status, await r.json().catch(() => ({})));
        setAlarmaForm(f => ({ ...f, guardando: false, error }));
        return;
      }
      setAlarmaForm(ALARMA_FORM_VACIO);
      await loadAlarmas();
    } catch {
      setAlarmaForm(f => ({ ...f, guardando: false, error: "Sin conexión con el backend: la alarma no se ha puesto" }));
    }
  }

  // Toda acción sobre una alarma termina releyendo, que es lo que dice cómo ha quedado
  // de verdad. Pero releer no basta: con «Estoy despierto» fallando, la alarma seguía
  // sonando en pantalla sin una palabra de por qué. Si el backend no la confirma, se dice
  // en el widget. Devuelve si entró.
  async function accionAlarma(ruta, metodo, queNoSeHizo) {
    setAlarmaError("");
    let ok = false;
    try {
      const r = await apiFetch(`${API}/alarmas${ruta}`, { method: metodo, headers: authHeaders() });
      const leido = await leerEscritura(r);
      ok = leido.ok;
      if (!ok) setAlarmaError(`${queNoSeHizo}: ${leido.error}`);
    } catch {
      setAlarmaError(`${SIN_CONEXION}. ${queNoSeHizo}.`);
    }
    await loadAlarmas();
    return ok;
  }

  // Se llega aquí desde el segundo toque del ✕ («¿Quitar?»): quitar la alarma de mañana
  // por un roce con el dedo es justo lo que una alarma de respaldo no se puede permitir.
  async function borrarAlarma(id) {
    const ok = await accionAlarma(`/${id}`, "DELETE", "No se ha quitado la alarma");
    // Si la que se quita es la que se estaba editando, el formulario se vacía: guardar
    // después habría intentado editar una alarma que ya no está.
    if (ok) setAlarmaForm(f => (f.editando === id ? ALARMA_FORM_VACIO : f));
  }

  // «Estoy reventado, déjame dormir»: la próxima mañana no suena nada y las semanales
  // vuelven la vez siguiente. Se puede deshacer, que es por lo que no pide confirmación.
  function dejameDormir(deshacer) {
    return accionAlarma(`/dejame-dormir${deshacer ? "/deshacer" : ""}`, "POST",
                        deshacer ? "No se ha deshecho «Déjame dormir»" : "No se ha puesto «Déjame dormir»");
  }

  // El mismo botón que trae la notificación del móvil, para cuando la tienes delante.
  function confirmarDespierto(id) {
    return accionAlarma(`/${id}/despierto`, "POST", "No se ha callado: sigue sonando");
  }

  // «5 min más»: el segundo botón de la notificación, también aquí.
  function posponerAlarma(id) {
    return accionAlarma(`/${id}/posponer`, "POST", "No se ha pospuesto");
  }

  // ── Casa: el mando ─────────────────────────────────────────────────────────
  // Un refresco que falla no borra lo que ya se estaba viendo: el error solo se pinta si
  // no hay nada que enseñar. Lo de antes, con su edad, dice más que «no se pudo leer».
  // `leidoMs` es cuándo llegó la lectura: es el «ahora» con el que la ficha mide la gracia
  // de una orden recién hecha, para que la cierre una lectura POSTERIOR y no el reloj del
  // minuto (`now`), que puede ir casi un minuto por detrás y alargaba o acortaba la gracia
  // según cayera.
  async function loadCasa() {
    try {
      const r = await apiFetch(`${API}/casa/estado`, { headers: authHeaders() });
      if (!r.ok) throw new Error("casa");
      const datos = await r.json();
      setCasa({ estado: FUENTE_OK, datos, leidoMs: Date.now() });
    } catch {
      setCasa(previo => (previo.datos ? previo : { estado: FUENTE_ERROR, datos: null }));
    }
  }

  // Lo de debajo de una ficha (un error, el «✓ enviada» de una escena) dura unos segundos:
  // es un acuse, no un estado.
  function avisoCasa(entidad, texto, tipo = "error", ms = 6000) {
    setCasaAvisos(a => ({ ...a, [entidad]: { texto, tipo } }));
    setTimeout(() => setCasaAvisos(a => {
      if (a[entidad]?.texto !== texto) return a;
      const resto = { ...a };
      delete resto[entidad];
      return resto;
    }), ms);
  }

  function quitarPedidoCasa(entidad, momento) {
    setCasaPedidos(p => {
      if (p[entidad]?.momento !== momento) return p;
      const resto = { ...p };
      delete resto[entidad];
      return resto;
    });
  }

  async function ordenarCasa(entidad, accion, confirmado = false) {
    const servicio = ACCIONES_POR_DOMINIO[entidad.split(".")[0]]?.[accion] || "";
    const momento  = Date.now();
    // Antes del fetch: la ficha tiene que decir «pedido…» al instante, no cuando conteste
    // el backend.
    setCasaPedidos(p => ({ ...p, [entidad]: { id: null, entidad, servicio, momento } }));
    try {
      const r = await apiFetch(`${API}/casa/orden`, {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ entidad, accion, confirmado }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        // Con HA en directo la respuesta ya dice en qué quedó (`hecha`) y, si HA lo dijo al
        // contestar, cómo está el aparato. Durante la gracia manda lo pedido (estadoFicha):
        // el loadCasa de justo aquí puede traer todavía el estado de antes.
        setCasaPedidos(p => (p[entidad]?.momento === momento
          ? { ...p, [entidad]: { ...p[entidad], id: d.orden?.id ?? null,
                                 estado: d.orden?.estado || "en_cola",
                                 estadoEntidad: d.estado_entidad || null } } : p));
        if (accion === "activar") {
          const acuse = acuseActivar(d.orden?.estado);
          avisoCasa(entidad, acuse.texto, acuse.tipo, acuse.tipo === "ok" ? 4000 : 8000);
        }
        loadCasa();
        return;
      }
      quitarPedidoCasa(entidad, momento);
      // El backend pide confirmar algo que aquí no se había previsto: se pregunta igual.
      if (r.status === 409) {
        setCasaConfirmar({ entidad, accion, etiqueta: etiquetaAccion(accion) });
        return;
      }
      avisoCasa(entidad, typeof d.detail === "string" ? d.detail : "No se pudo mandar la orden");
      // Si HA la rechazó, el backend la tiene en el historial como `rechazada`: el
      // refresco es lo que deja la marca en la ficha cuando el aviso se va.
      loadCasa();
    } catch {
      quitarPedidoCasa(entidad, momento);
      avisoCasa(entidad, "No se pudo mandar la orden");
    }
  }

  function tocarFichaCasa(entidad, estadoVisto) {
    // Un segundo toque mientras el primero viaja mandaría la misma orden dos veces.
    if (casaPedidos[entidad.id] && casaPedidos[entidad.id].id === null) return;
    const a = accionAlTocar(entidad, estadoVisto);
    if (!a) return;
    if (a.confirmar) { setCasaConfirmar({ entidad: entidad.id, accion: a.accion, etiqueta: a.etiqueta }); return; }
    ordenarCasa(entidad.id, a.accion);
  }

  function alternarFavoritoCasa(id, actuales) {
    const nuevos = actuales.includes(id)
      ? actuales.filter(x => x !== id)
      : [...actuales, id].slice(0, CASA_MAX_FAVORITOS);
    setCasaFavoritos(nuevos);
    guardarFavoritosCasa(nuevos);
  }

  // El botón «Estoy despierto» de la notificación NO abre esto (llevó un `uri` al
  // dashboard un solo día, ver `_alarma_acciones` en el backend): quitar una alarma pasa
  // entero de fondo, y lo que dice que ha entrado es la notificación de vuelta. Desde
  // aquí se confirma pulsando el botón del widget, que es otra cosa: aquí ya estás
  // mirando la pantalla.

  // ── «Arreglarlo» desde la notificación ────────────────────────────────────
  // Segundo camino del botón: el evento del móvil a Home Assistant se pierde en silencio
  // y entonces pulsar «Arreglarlo» no lanza ninguna sesión, sin que nada lo diga en
  // ninguna parte. Aquí se decide con el JWT del dashboard, sin pasar por HA. Que aquí
  // se abra el dashboard es parte de lo que se ha pedido —quieres ver qué se ha roto—,
  // al revés que en la alarma, donde abrir algo era el problema.
  //
  // Y se ACUSA en pantalla, que es la otra mitad: un botón que dispara algo invisible es
  // indistinguible de uno roto, que es justo lo que había. El backend además manda su
  // aviso al móvil, pero eso llega después y por otro sitio.
  useEffect(() => {
    const decision = revisionDeUrl(window.location.search);
    if (!token || !decision) return;
    // El parámetro se quita ya: recargar más tarde no debe volver a decidir nada.
    try {
      const limpia = new URL(window.location.href);
      limpia.searchParams.delete("revision");
      limpia.searchParams.delete("accion");
      window.history.replaceState({}, "", limpia);
    } catch { /* mejor esfuerzo: no vale dejar de decidir por no poder limpiar la barra */ }
    decidirRevision(decision.id, decision.accion);
  }, [token]);

  async function decidirRevision(id, accion) {
    setRevisionAcuse("Lanzando el arreglo…");
    try {
      const r = await apiFetch(`${API}/revision/${id}/accion`, {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ accion }),
      });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok) {
        setRevisionAcuse(`No se ha podido lanzar el arreglo: ${datos?.detail || r.status}`);
      } else if (accion === "nada") {
        setRevisionAcuse("Descartado, no hago nada.");
      } else if (!datos?.hecho) {
        // Ni error ni arreglo: esa decisión ya estaba tomada. Decirlo importa, porque es
        // lo que pasa al pulsar el botón dos veces o al llegar por los dos caminos.
        setRevisionAcuse(datos?.motivo || "Esa revisión ya estaba decidida.");
      } else {
        setRevisionAcuse("Voy a por ello. Habrá un PR cuando termine.");
      }
    } catch {
      setRevisionAcuse("No se ha podido lanzar el arreglo: sin conexión con el backend.");
    }
  }

  async function submitEtfAportacion(ticker) {
    const form = etfAportForm[ticker];
    if (!form || form.guardando) return;
    setEtfAportForm(f => ({ ...f, [ticker]: { ...f[ticker], guardando: true } }));
    try {
      const r = await apiFetch(`${API}/finanzas/etfs/${ticker}/aportaciones`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ fecha: form.fecha, importe_eur: parseFloat(form.importe), hora: form.hora || null }),
      });
      if (!r.ok) throw new Error("aportacion");
      setEtfAportForm(f => ({ ...f, [ticker]: { abierto: false, fecha: "", importe: "", hora: "", guardando: false } }));
      await loadCarteraEtf();
    } catch {
      setEtfAportForm(f => ({ ...f, [ticker]: { ...f[ticker], guardando: false, error: true } }));
    }
  }

  // `/training/summary` responde 502 a propósito cuando no puede leer el cliente, el pago
  // o las sesiones (docs/ENTRENAMIENTO.md). Guardar ese cuerpo como resumen lo convertía
  // en «Sin datos», que es lo que se pinta cuando NO hay cliente, y además pisaba el
  // resumen bueno que ya hubiera tras apuntar una sesión. Un fallo deja el último resumen
  // bueno y se dice.
  async function loadTraining() {
    try {
      const r = await apiFetch(`${API}/training/summary`, { headers: authHeaders() });
      if (!r.ok) { setTrainingFallo(true); return; }
      setTraining(await r.json());
      setTrainingFallo(false);
    } catch {
      setTrainingFallo(true);
    }
  }

  // Las escrituras de entrenamiento pasan todas por aquí para que un rechazo se VEA.
  // Antes no se miraba la respuesta: un 422 (fecha vacía) o un 502 cerraban el
  // formulario como si la sesión hubiera entrado, y la sesión dada se perdía sin aviso.
  // El «mejor esfuerzo: ignorar» vale para leer el resumen, no para escribir un dato.
  // Devuelve si entró.
  async function escribirEntrenamiento(url, opciones, { esBorrado = false } = {}) {
    setTrainingError("");
    try {
      const r = await apiFetch(url, opciones);
      const cuerpo = await r.json().catch(() => ({}));
      // DELETE /training/sessions responde 200 con `{ok: false}` si falla Supabase.
      if (esBorrado ? borradoConfirmado(r.status, cuerpo) : r.ok) return true;
      setTrainingError(r.ok ? "No se ha podido borrar la sesión" : textoErrorApi(r.status, cuerpo));
    } catch {
      setTrainingError("Sin conexión con el backend: no se ha guardado");
    }
    return false;
  }

  async function submitSession() {
    if (trainingLoading) return;
    setTrainingLoading(true);
    const entro = await escribirEntrenamiento(`${API}/training/sessions`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ date: sessionDate, duration_hours: parseFloat(sessionHours) }),
    });
    // Si no entró, el formulario se queda abierto con lo escrito para corregirlo.
    if (entro) {
      setShowSessionForm(false);
      await loadTraining();
    }
    setTrainingLoading(false);
  }

  async function deleteTrainingSession(sessionId) {
    await escribirEntrenamiento(`${API}/training/sessions/${sessionId}`,
                                { method: "DELETE", headers: authHeaders() }, { esBorrado: true });
    await loadTraining();
  }

  async function updateTrainingClient(patch) {
    if (trainingSettingsSaving) return;
    setTrainingSettingsSaving(true);
    const entro = await escribirEntrenamiento(`${API}/training/client`, {
      method: "PATCH",
      headers: jsonHeaders(),
      body: JSON.stringify(patch),
    });
    if (entro) await loadTraining();
    setTrainingSettingsSaving(false);
  }

  async function submitPayment() {
    if (trainingLoading) return;
    setTrainingLoading(true);
    const today = isoHoy();
    const entro = await escribirEntrenamiento(`${API}/training/payments`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ date: today }),
    });
    if (entro) await loadTraining();
    setTrainingLoading(false);
  }

  function saveWidgetConfig(cfg) {
    setWidgetConfig(cfg);
    localStorage.setItem("la_widget_config", JSON.stringify(cfg));
  }
  function saveSimpleWidgetConfig(cfg) {
    setSimpleWidgetConfig(cfg);
    localStorage.setItem("la_simple_widget_config", JSON.stringify(cfg));
  }
  // Los ajustes de widgets (activar/desactivar y reordenar) actúan sobre la
  // config del modo activo: en simplificado se edita la selección simple.
  function activeWidgetCtx() {
    return simpleMode
      ? { cfg: simpleWidgetConfig, save: saveSimpleWidgetConfig }
      : { cfg: widgetConfig,       save: saveWidgetConfig };
  }
  function toggleWidget(id) {
    const { cfg, save } = activeWidgetCtx();
    save(cfg.map(w => w.id === id ? { ...w, visible: !w.visible } : w));
  }
  function moveWidget(id, dir) {
    const { cfg, save } = activeWidgetCtx();
    const idx = cfg.findIndex(w => w.id === id);
    if (idx + dir < 0 || idx + dir >= cfg.length) return;
    const next = [...cfg];
    [next[idx], next[idx + dir]] = [next[idx + dir], next[idx]];
    save(next);
  }
  function resetWidgetSize(id) {
    // widthPct también, o el doble clic no devolvía el ancho a su valor por defecto.
    saveWidgetConfig(widgetConfig.map(w => w.id === id
      ? { ...w, width: undefined, height: undefined, widthPct: undefined }
      : w));
  }

  function handleDividerDrag(e, idx) {
    e.preventDefault();
    const containerEl = document.getElementById("widget-grid-container");
    if (!containerEl) return;
    const startX    = e.clientX;
    const containerW = containerEl.offsetWidth;
    const startSplit = colSplitsRef.current[idx];
    const minVal = idx > 0 ? colSplitsRef.current[idx - 1] + 0.08 : 0.08;
    const maxVal = idx < colSplitsRef.current.length - 1 ? colSplitsRef.current[idx + 1] - 0.08 : 0.92;
    document.body.classList.add("resizing");

    function onMouseMove(me) {
      const delta = (me.clientX - startX) / containerW;
      const newVal = Math.max(minVal, Math.min(maxVal, startSplit + delta));
      const updated = [...colSplitsRef.current];
      updated[idx] = newVal;
      colSplitsRef.current = updated;
      setColSplits([...updated]);
    }
    function onMouseUp() {
      document.body.classList.remove("resizing");
      localStorage.setItem("la_col_splits", JSON.stringify(colSplitsRef.current));
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    }
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function getColumnAtX(clientX, rect) {
    const splits = colSplitsRef.current;
    const cols   = ACTIVE_COLUMNS[numColumnsRef.current];
    const relX   = (clientX - rect.left) / rect.width;
    for (let i = 0; i < splits.length; i++) {
      if (relX < splits[i]) return cols[i];
    }
    return cols[cols.length - 1];
  }

  function changeNumColumns(n) {
    const newSplits = DEFAULT_SPLITS[n] || [0.65];
    let newConfig;
    if (n > numColumnsRef.current) {
      // 2→3: widgets en "right" pasan a "center"; "right" queda vacía
      newConfig = widgetConfig.map(w => {
        const col = w.column || DEFAULT_COLUMNS[w.id] || "left";
        return col === "right" ? { ...w, column: "center" } : w;
      });
    } else {
      // 3→2: "center" y "right" pasan a "right"
      newConfig = widgetConfig.map(w => {
        const col = w.column || DEFAULT_COLUMNS[w.id] || "left";
        return (col === "center" || col === "right") ? { ...w, column: "right" } : w;
      });
    }
    setNumColumns(n);
    numColumnsRef.current = n;
    setColSplits(newSplits);
    colSplitsRef.current = newSplits;
    saveWidgetConfig(newConfig);
    localStorage.setItem("la_num_columns", String(n));
    localStorage.setItem("la_col_splits", JSON.stringify(newSplits));
  }

  function handleResizeMouseDown(e, widgetId) {
    e.preventDefault();
    e.stopPropagation();
    const wrapEl = document.getElementById(`widget-wrap-${widgetId}`);
    if (!wrapEl) return;
    const startW = wrapEl.offsetWidth;
    const startH = wrapEl.offsetHeight;
    resizeDragRef.current = { widgetId, startX: e.clientX, startY: e.clientY, startW, startH };
    document.body.classList.add("resizing");

    const SNAP_PX = 10;
    const GUIDE_COLOR = "var(--accent2)";

    function computeSnap(wid, rawW, rawH) {
      const el = document.getElementById(`widget-wrap-${wid}`);
      if (!el) return { w: rawW, h: rawH, guides: [] };
      const elRect = el.getBoundingClientRect();
      const pRight  = elRect.left + rawW;
      const pBottom = elRect.top  + rawH;
      let snapW = rawW, snapH = rawH;
      const guides = [];

      const others = Array.from(document.querySelectorAll(".widget-wrap[data-widget-id]"))
        .filter(o => o.dataset.widgetId !== wid);

      for (const other of others) {
        const r = other.getBoundingClientRect();
        // Snap borde derecho a borde izquierdo/derecho del otro
        if (Math.abs(pRight - r.left) < SNAP_PX) {
          snapW = r.left - elRect.left;
          guides.push({ type: "v", x: r.left, y1: Math.min(elRect.top, r.top), y2: Math.max(elRect.top + rawH, r.bottom) });
        } else if (Math.abs(pRight - r.right) < SNAP_PX) {
          snapW = r.right - elRect.left;
          guides.push({ type: "v", x: r.right, y1: Math.min(elRect.top, r.top), y2: Math.max(elRect.top + rawH, r.bottom) });
        }
        // Snap borde inferior a borde superior/inferior del otro
        if (Math.abs(pBottom - r.top) < SNAP_PX) {
          snapH = r.top - elRect.top;
          guides.push({ type: "h", y: r.top, x1: Math.min(elRect.left, r.left), x2: Math.max(pRight, r.right) });
        } else if (Math.abs(pBottom - r.bottom) < SNAP_PX) {
          snapH = r.bottom - elRect.top;
          guides.push({ type: "h", y: r.bottom, x1: Math.min(elRect.left, r.left), x2: Math.max(pRight, r.right) });
        }
      }
      return { w: Math.max(120, snapW), h: Math.max(60, snapH), guides };
    }

    function renderGuides(guides) {
      const c = document.getElementById("snap-guides");
      if (!c) return;
      while (c.firstChild) c.removeChild(c.firstChild);
      for (const g of guides) {
        const d = document.createElement("div");
        d.style.cssText = g.type === "v"
          ? `position:fixed;left:${g.x - 0.5}px;top:${g.y1}px;width:1px;height:${g.y2 - g.y1}px;background:${GUIDE_COLOR};opacity:.9;pointer-events:none;z-index:802;box-shadow:0 0 4px ${GUIDE_COLOR};`
          : `position:fixed;left:${g.x1}px;top:${g.y - 0.5}px;width:${g.x2 - g.x1}px;height:1px;background:${GUIDE_COLOR};opacity:.9;pointer-events:none;z-index:802;box-shadow:0 0 4px ${GUIDE_COLOR};`;
        c.appendChild(d);
      }
    }

    function clearGuides() {
      const c = document.getElementById("snap-guides");
      if (c) while (c.firstChild) c.removeChild(c.firstChild);
    }

    function onMouseMove(me) {
      if (!resizeDragRef.current) return;
      const { startX, startY, startW: sw, startH: sh, widgetId: wid } = resizeDragRef.current;
      const rawW = Math.max(120, sw + me.clientX - startX);
      const rawH = Math.max(60,  sh + me.clientY - startY);
      const { w, h, guides } = computeSnap(wid, rawW, rawH);
      const el = document.getElementById(`widget-wrap-${wid}`);
      if (el) { el.style.width = `${w}px`; el.style.height = `${h}px`; }
      renderGuides(guides);
    }

    function onMouseUp(me) {
      if (!resizeDragRef.current) return;
      const { widgetId: wid, startX, startY, startW: sw, startH: sh } = resizeDragRef.current;
      const rawW = Math.max(120, sw + me.clientX - startX);
      const rawH = Math.max(60,  sh + me.clientY - startY);
      const { w, h } = computeSnap(wid, rawW, rawH);
      resizeDragRef.current = null;
      document.body.classList.remove("resizing");
      clearGuides();
      const el = document.getElementById(`widget-wrap-${wid}`);
      const colW = el?.parentElement?.offsetWidth || w;
      const widthPct = Math.round((w / colW) * 1000) / 1000;
      saveWidgetConfig(widgetConfig.map(c => c.id === wid ? { ...c, widthPct, width: undefined, height: h } : c));
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function handleDragHandleMouseDown(e, widgetId) {
    e.preventDefault();
    e.stopPropagation();
    const cfg = widgetConfig.find(c => c.id === widgetId) || {};
    dragStateRef.current = {
      id: widgetId,
      targetColumn: cfg.column || DEFAULT_COLUMNS[widgetId] || "left",
      targetBefore: null,
    };
    setDraggingId(widgetId);
    setDragPos({ x: e.clientX, y: e.clientY });
    document.body.classList.add("dragging-widget");

    function onMouseMove(me) {
      setDragPos({ x: me.clientX, y: me.clientY });
      const containerEl = document.getElementById("widget-grid-container");
      if (!containerEl) return;
      const rect = containerEl.getBoundingClientRect();
      const targetCol = getColumnAtX(me.clientX, rect);

      let targetBefore = null;
      const colWidgets = Array.from(document.querySelectorAll(`.widget-wrap[data-column="${targetCol}"]`));
      for (const el of colWidgets) {
        if (el.dataset.widgetId === dragStateRef.current?.id) continue;
        const r = el.getBoundingClientRect();
        if (me.clientY < r.top + r.height / 2) { targetBefore = el.dataset.widgetId; break; }
      }

      if (dragStateRef.current) {
        dragStateRef.current.targetColumn = targetCol;
        dragStateRef.current.targetBefore = targetBefore;
      }
      setDragOverId(targetCol);
      setDragOverSide(targetBefore || "__end__");
    }

    function onMouseUp() {
      const ds = dragStateRef.current;
      if (!ds) return;
      dragStateRef.current = null;
      document.body.classList.remove("dragging-widget");
      const { id, targetColumn, targetBefore } = ds;
      const moved = { ...widgetConfig.find(w => w.id === id), column: targetColumn };
      const without = widgetConfig.filter(w => w.id !== id);
      if (targetBefore && targetBefore !== "__end__") {
        const idx = without.findIndex(w => w.id === targetBefore);
        if (idx >= 0) without.splice(idx, 0, moved);
        else without.push(moved);
      } else {
        const lastInCol = without.reduce((last, w, i) =>
          (w.column || DEFAULT_COLUMNS[w.id] || "left") === targetColumn ? i : last, -1);
        without.splice(lastInCol + 1, 0, moved);
      }
      saveWidgetConfig(without);
      setDraggingId(null); setDragPos(null); setDragOverId(null); setDragOverSide(null);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  // Seguimiento del job. El sondeo es solo de lectura: el job ya vive en Supabase y el
  // agente lo recoge consultándola por su cuenta, así que esto no lo empuja ni lo frena
  // — cerrar el modal no cancela nada. Pero sí alimenta `jobTerminal`, de donde cuelga
  // la notificación de "job completado", así que sigue en marcha con el modal cerrado
  // (más despacio) en vez de cortarse ahí. Antes no paraba nunca, ni siquiera al acabar.
  useEffect(() => {
    if (!activeJobId || !token || jobTerminal) return;   // terminal: ya no hay nada que mirar
    // El cronómetro se reinicia por job, no al abrir o cerrar el modal.
    if (jobInicioRef.current.id !== activeJobId) {
      jobInicioRef.current = { id: activeJobId, t: Date.now() };
      jobSinMotivoRef.current = 0;
    }
    let mounted = true;
    const id = setInterval(async () => {
      if (Date.now() - jobInicioRef.current.t > JOB_POLL_MAX_MS) {
        if (mounted) setActiveJobId(null);   // el agente ya no lo va a recoger
        return;
      }
      try {
        const [evRes, jobRes] = await Promise.all([
          apiFetch(`${API}/jobs/${activeJobId}/events`, { headers: authHeaders() }),
          apiFetch(`${API}/jobs/by-id/${activeJobId}`, { headers: authHeaders() }),
        ]);
        const evData = await evRes.json();
        const jobData = await jobRes.json();
        if (!mounted) return;
        const eventos = evData?.events || [];
        setJobEvents(eventos);
        const st = jobData?.job?.status;
        if (st) setJobStatus(st);
        // El motivo de un fallo llega en la etapa job_done, que el agente reporta DESPUÉS
        // de cerrar el job: se espera un par de sondeos a que aparezca (cierreDeJob).
        const cierre = cierreDeJob(st, eventos, jobSinMotivoRef.current);
        if (cierre) setJobTerminal(cierre);
        else if (st === "done" || st === "failed") jobSinMotivoRef.current += 1;
      } catch { /* mejor esfuerzo: ignorar */ }
    }, jobModalAbierto ? JOB_POLL_ACTIVO_MS : JOB_POLL_FONDO_MS);
    return () => { mounted = false; clearInterval(id); };
  }, [activeJobId, token, jobTerminal, jobModalAbierto]);

  // Lo que ha hecho `caja` con el PC, mientras el modal del streaming espera al agente.
  // Sin esto, un PC al que no se llega y un agente que no arranca se veían igual: un
  // «encendiendo…» para siempre. Se para al cerrar el modal o al terminar el job. Anota
  // además la hora de cada sondeo (`pcReloj`), que es con lo que el modal decide si el
  // agente ya debería haber arrancado sin leer el reloj mientras pinta.
  useEffect(() => {
    if (!pcModal || pcStatus !== "ok" || jobTerminal || !token) return;
    let vivo = true;
    const mirar = async () => {
      try {
        const r = await apiFetch(`${API}/pc/estado`, { headers: authHeaders() });
        const datos = r.ok ? await r.json() : null;
        if (!vivo) return;
        if (datos) setPcEstado(datos);
      } catch { /* mejor esfuerzo: la línea de caja es informativa */ }
      if (vivo) setPcReloj(Date.now());
    };
    const primero = setTimeout(mirar, 0);
    const id = setInterval(mirar, PC_ESTADO_POLL_MS);
    return () => { vivo = false; clearTimeout(primero); clearInterval(id); };
  }, [pcModal, pcStatus, jobTerminal, token]);

  const maxStage = jobEvents.reduce((max, ev) => Math.max(max, STAGE_INDEX.get(ev.stage) ?? -1), -1);
  const progressPct = maxStage < 0 ? 0 : Math.round(((maxStage + 1) / STAGES.length) * 100);
  // IP de la VPN para meterla en Artemis cuando no estás en casa.
  const ipArtemis = hostStreaming(jobEvents);
  // Lo que ha hecho `caja` y si el agente ya debería haber dado señales, para el modal.
  const lineaCaja = pcModal && pcStatus === "ok" && !jobTerminal ? textoEstadoCaja(pcEstado, pcDesde, pcMotores) : null;
  const agenteNoArranca = pcModal && !jobTerminal
    && agenteSinArrancar({ desde: pcDesde, ahora: pcReloj, status: jobStatus, eventos: jobEvents });

  // Derivados
  const todayEvents = allEvents
    .filter(e => isToday(e.start))
    .map(e => ({ ...e, time: formatTime(e.start), title: e.title || "(Sin título)", loc: e.location || "", past: isPast(e.end), active: isActive(e.start, e.end) }));

  const upcomingEvents = allEvents
    .filter(e => !isToday(e.start) && isFuture(e.start) && daysUntil(e.start) <= 7)
    .slice(0, 5)
    .map(e => ({ ...e, time: formatUpcomingTime(e.start), title: e.title || "(Sin título)", loc: e.location || "" }));

  const entregas = [...allEvents, ...classEvents]
    .filter(e => e.title && e.title.includes(ENTREGAS_MARKER) && (isFuture(e.start) || isToday(e.start)))
    .map(e => ({ title: e.title.replace(ENTREGAS_MARKER, "").trim(), subject: e.title, days: daysUntil(e.start), alud_url: e.alud_url || null }))
    .sort((a, b) => a.days - b.days);

  const displayActive = eventoDelDetalle(todayEvents, activeEventId);
  const todayClasses  = classEvents.filter(e => isToday(e.start));

  // Timeline combinado: eventos normales + nodo de clases, ordenado por hora
  const classesNodeTime = todayClasses.length > 0
    ? todayClasses.reduce((min, e) => e.start < min ? e.start : min, todayClasses[0].start)
    : null;
  const timelineNodes = [
    ...todayEvents.map(ev => ({ type: "event", ev })),
    ...(todayClasses.length > 0 ? [{ type: "classes", start: classesNodeTime }] : []),
  ].sort((a, b) => {
    const ta = a.type === "event" ? a.ev.start : a.start;
    const tb = b.type === "event" ? b.ev.start : b.start;
    return new Date(ta) - new Date(tb);
  });

  const hh      = String(now.getHours()).padStart(2, "0");
  const mm      = String(now.getMinutes()).padStart(2, "0");
  const dateStr = `${DAYS_ES[now.getDay()]}, ${now.getDate()} de ${MONTHS_ES[now.getMonth()]} de ${now.getFullYear()}`;

  // El momento del día (cabecera). Todo sale de lo ya cargado: ni una llamada nueva, y
  // `departureMap` solo se LEE (la hora de salida es Google Maps de pago y va a demanda).
  // `now` en las dependencias es lo que la refresca con el tic del minuto, sin intervalo
  // propio.
  const momento = useMemo(() => momentoDelDia({
    ahora: now, eventos: allEvents, clases: classEvents, marcadorEntregas: ENTREGAS_MARKER,
    cargandoAgenda: loading, sinAgenda: authNeeded, alarmas, parteNoche,
    healthData, healthCargando: healthLoading, reloj: healthReloj, clima: weather, salidas: departureMap,
  }), [now, allEvents, classEvents, loading, authNeeded, alarmas, parteNoche, healthData, healthLoading,
       healthReloj, weather, departureMap]);
  // Cada chip sabe si su widget se está pintando: durante la carga inicial no hay
  // ninguno (está el skeleton), y un widget oculto en ⚙ no es destino.
  const momentoVista = useMemo(() => ({
    ...momento,
    chips: momento.chips.map(c => ({
      ...c,
      visible:  !loading && destinoDeWidget(c.widget, { simpleMode, widgetConfig, simpleWidgetConfig, pestanasSalud: HEALTH_TAB_LABELS }).visible,
      etiqueta: ALL_DEFAULT_WIDGETS.find(w => w.id === c.widget)?.label || c.widget,
    })),
  }), [momento, loading, simpleMode, widgetConfig, simpleWidgetConfig]);
  useEffect(() => {
    document.title = momento.titulo;
    return () => { document.title = "Life Assistant"; };
  }, [momento.titulo]);

  // Salto desde un chip al card de su widget. Se busca por `data-card`, que existe en
  // los dos modos (`#widget-wrap-*` solo en el completo). En modo simple la salud va en
  // pestañas: primero se cambia la pestaña y el salto espera al siguiente frame, cuando
  // el card ya está pintado.
  const destelloRef = useRef(null);
  useEffect(() => () => clearTimeout(destelloRef.current?.t), []);
  function irAWidget(id) {
    const destino = destinoDeWidget(id, { simpleMode, widgetConfig, simpleWidgetConfig, pestanasSalud: HEALTH_TAB_LABELS });
    if (!destino.visible) return;
    if (destino.pestanaSalud) setSimpleHealthTab(destino.pestanaSalud);
    requestAnimationFrame(() => {
      const card = document.querySelector(`[data-card="${id}"]`);
      if (!card) return;
      let reducir = false;
      try { reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* sin matchMedia: con animación */ }
      card.scrollIntoView({ behavior: reducir ? "auto" : "smooth", block: "start" });
      // Un segundo toque antes de que acabe el destello lo reinicia en vez de dejar la
      // clase puesta en un card y el temporizador apuntando a otro.
      if (destelloRef.current) {
        clearTimeout(destelloRef.current.t);
        destelloRef.current.el.classList.remove("momento-destello");
        void card.offsetWidth;
      }
      card.classList.add("momento-destello");
      const t = setTimeout(() => { card.classList.remove("momento-destello"); destelloRef.current = null; }, 1200);
      destelloRef.current = { el: card, t };
    });
  }

  const isAgentOnline = agentState?.status === "online" && !agentState?.offline;

  // Lo que necesita DepartureWidget, que ahora vive fuera del componente (ver M1).
  const propsSalida = {
    departureMap, departureLoadingId, departurePickingId,
    setDeparturePickingId, setDepartureMap, fetchDeparture,
  };

  // El motor de conclusiones recorre todas las series y cruza varias entre sí. Lo
  // llamaban por separado el widget compacto y el modal, así que se ejecutaba dos
  // veces por render; ahora una vez por cambio de datos y compartido.
  // El día de hoy, estable dentro de la jornada. Las ventanas de las conclusiones van
  // por fecha real, así que el tic del reloj (dos veces por minuto) no debe rehacerlas
  // pero pasar la medianoche sí. A mediodía para que el cambio de hora no lo mueva.
  const diaActual = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const hoyConclusiones = useMemo(() => {
    const [a, m, d] = diaActual.split("-").map(Number);
    return new Date(a, m, d, 12);
  }, [diaActual]);
  const conclusionesSalud = useMemo(
    // Con el corte: sin él, las tendencias y la firma de malestar comparaban la semana del
    // aparato nuevo contra el mes del viejo, que es justo lo que el corte existe para evitar.
    () => healthConclusions(healthData, hoyConclusiones, { reloj: healthReloj, corte: corteDispositivo }),
    [healthData, healthReloj, hoyConclusiones, corteDispositivo],
  );
  // Estado del reloj HOY. Se usa solo como matiz de la puntuación diaria: a media
  // mañana "sin señal todavía" es de lo más normal y no es una conclusión de nada.
  // Hoy en ISO con los componentes locales. Lo comparten el estado del reloj de hoy, la
  // nota de sueño y el mapa del año: si cada uno sacara su "hoy" por su cuenta, entre
  // las 00:00 y las 02:00 podrían no estar de acuerdo en qué día es.
  const isoHoyConclusiones = useMemo(() => isoHoy(hoyConclusiones), [hoyConclusiones]);
  const relojHoy = useMemo(() => {
    const mapa = healthReloj?.dias;
    if (!mapa) return null;
    const estado = mapa[isoHoyConclusiones] || "sin_datos";
    return { estado, puesto: relojPuesto(estado) };
  }, [healthReloj, isoHoyConclusiones]);
  const veredictoSalud    = useMemo(() => healthOverall(conclusionesSalud), [conclusionesSalud]);
  // Patrones sobre el histórico largo: mismas fórmulas que las conclusiones, pero
  // exigiendo mucha más muestra por grupo (ver HEALTH_MIN_MUESTRA_PATRONES).
  const patronesLargos = useMemo(
    () => (healthLargo ? healthCorrelations(healthLargo, { minPorGrupo: HEALTH_MIN_MUESTRA_PATRONES }) : []),
    [healthLargo],
  );
  const diasPatrones = useMemo(() => healthCoverageDays(healthLargo), [healthLargo]);
  // «Tu año»: todo sale del histórico largo, así que solo se calcula con el modal abierto
  // y no cuesta nada en la carga inicial. El corte de dispositivo solo afecta a las
  // referencias (como en el resto del módulo): los días anteriores se pintan igual.
  const historicoAnual = useMemo(
    () => (healthLargo ? {
      bienestar: wellnessHistory(healthLargo, { dias: 400, reloj: healthLargoReloj, corte: corteDispositivo, conDesglose: true }),
      sueno:     sleepHistory(healthLargo, { dias: 400, corte: corteDispositivo, hoy: isoHoyConclusiones }),
    } : null),
    [healthLargo, healthLargoReloj, corteDispositivo, isoHoyConclusiones],
  );
  const rejillaAnual = useMemo(() => rejillaCalendario({ hoy: isoHoyConclusiones }), [isoHoyConclusiones]);
  const pasosAnuales = useMemo(() => (healthLargo ? findMetric(healthLargo, "step_count", "steps") : []), [healthLargo]);
  const rachasAnuales = useMemo(
    () => (historicoAnual ? {
      sueno: rachaSueno(historicoAnual.sueno, healthLargoReloj, { hoy: isoHoyConclusiones }),
      pasos: rachaPasos(pasosAnuales, healthLargoReloj, { hoy: isoHoyConclusiones }),
    } : null),
    [historicoAnual, pasosAnuales, healthLargoReloj, isoHoyConclusiones],
  );

  // Histórico de la puntuación diaria de bienestar, reconstruido de las mismas series
  // (no se guarda nada aparte). Recorre ~30 días con sus quince métricas, así que va
  // memoizado como el resto: solo cambia cuando llega una sincronización nueva.
  const historicoBienestar = useMemo(
    () => wellnessHistory(healthData, { reloj: healthReloj, corte: corteDispositivo }),
    [healthData, healthReloj, corteDispositivo],
  );
  // La nota de sueño de las últimas noches, con la referencia de recuperación anclada a
  // cada fecha. De aquí leen la cabecera del widget y sus siete barras, así que no pueden
  // decir cosas distintas de la misma noche.
  const historicoSueno = useMemo(
    () => sleepHistory(healthData, { dias: 30, corte: corteDispositivo, hoy: isoHoyConclusiones }),
    [healthData, corteDispositivo, isoHoyConclusiones],
  );
  // Componentes que llevan dos semanas sin traer nada: no es un hueco, es que este
  // aparato no los mide. Se sacan del desglose en vez de dejarlos en gris pidiendo
  // cada día un dato que ya no va a llegar.
  const componentesNoMedidos = useMemo(
    () => metricasMuertas(healthData, { corte: corteDispositivo }),
    [healthData, corteDispositivo],
  );
  const tendenciaBienestar = useMemo(
    () => historicoBienestar.length >= 7 ? seriesTrend(historicoBienestar, 7, 30) : null,
    [historicoBienestar],
  );
  // Solo se busca mientras el corte no esté puesto: con el ajuste ya guardado la
  // sugerencia no aporta nada y las métricas muertas por el aparato viejo la seguirían
  // disparando para siempre.
  const cambioSugerido = useMemo(
    () => corteDispositivo ? null : fechaCambioSugerida(healthData),
    [healthData, corteDispositivo],
  );

  // ── Derivación de las métricas de salud (M2) ───────────────────────────
  // Esto son ~17 findMetric, decenas de slice y todas las medias. Antes se rehacía
  // entero en CADA render del Dashboard — o sea dos veces por minuto solo por el tic
  // del reloj — sobre datos que únicamente cambian cuando llega la sincronización.
  // `diaActual` (definido arriba, con las conclusiones) está en las dependencias para
  // que lo que depende del día de hoy (daysSinceWorkout, la semana desde el lunes) se
  // recalcule al pasar la medianoche.
  const datosSalud = useMemo(() => {
          // ── datos base ──
          const wSleepRaw     = findMetric(healthData, "sleep_analysis", "sleep").filter(d => !d.extra?.excluded).map(d => ({ ...d, value: sleepHours(d) }));
          const wStepsRaw     = findMetric(healthData, "step_count", "steps");
          const wHrvRaw       = findMetric(healthData, "heart_rate_variability", "heartRateVariability");
          const wRhrRaw       = findMetric(healthData, "resting_heart_rate");
          const wAeRaw        = findMetric(healthData, "active_energy");
          const wWorkRaw      = findMetric(healthData, "workouts");
          const wExerciseRaw  = findMetric(healthData, "apple_exercise_time", "exercise_time");
          const wStandRaw     = findMetric(healthData, "apple_stand_hour", "stand_hour");
          const wCardioRecRaw = findMetric(healthData, "cardio_recovery");
          const wVo2Raw       = findMetric(healthData, "vo2_max", "cardioFitness");
          const wWalkHrRaw    = findMetric(healthData, "walking_heart_rate_average");
          const wDaylightRaw  = findMetric(healthData, "time_in_daylight");
          const wRespRaw      = findMetric(healthData, "respiratory_rate");
          const wWeightRaw    = findMetric(healthData, "weight_body_mass", "weight");
          const wBodyFatRaw   = findMetric(healthData, "body_fat_percentage");
          const wLeanMassRaw  = findMetric(healthData, "lean_body_mass");
          const wFlightsRaw   = findMetric(healthData, "flights_climbed");

          const avg7 = arr => arr.length ? arr.reduce((s,d)=>s+(d.value||0),0)/arr.length : null;

          // Semana actual desde el lunes
          const todayMidnight = new Date(); todayMidnight.setHours(0,0,0,0);
          const todayStr = `${todayMidnight.getFullYear()}-${String(todayMidnight.getMonth()+1).padStart(2,'0')}-${String(todayMidnight.getDate()).padStart(2,'0')}`;
          const dayOfWeek = todayMidnight.getDay(); // 0=dom, 1=lun, ..., 6=sab
          const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
          const weekStart = new Date(todayMidnight); weekStart.setDate(todayMidnight.getDate() - daysToMonday);
          const thisWeekWork = wWorkRaw.filter(d => new Date(d.date + "T00:00:00") >= weekStart);
          const weekWorkoutCount = thisWeekWork.reduce((sum, d) => sum + (d.extra?.workouts?.length || 0), 0);

          // Días de entrenamiento planificados (configurables)
          const trainingDaysSet = new Set(trainingDays);
          let expectedByNow = 0;
          for (let i = 0; i <= daysToMonday; i++) {
            if (trainingDaysSet.has((1 + i) % 7)) expectedByNow++;
          }

          // ── promedios semanales ──
          // Los siete DÍAS que terminan hoy, no los siete últimos registros (ver
          // `mediaDeLaSemana` en helpers): con la serie agujereada, `slice(-7)` mezclaba
          // la semana con medidas de hace un mes y lo llamaba «media de la semana». Lo
          // que no tiene nada en la ventana sale como `null` y el desglose lo da por
          // «sin datos», en vez de puntuar con lo último que llegó.
          const semana      = serie => mediaDeLaSemana(serie, todayStr);
          const last7Sleep  = filasDeLaSemana(wSleepRaw, todayStr);
          const avgSleep    = semana(wSleepRaw);
          const avgSteps    = semana(wStepsRaw);
          const avgHrv      = semana(wHrvRaw);
          // Por FECHA y respetando el corte de dispositivo, no por número de registros
          // (ver `refHrv` en helpers): con la serie agujereada las "últimas 7 medidas"
          // pueden abarcar meses, y sin el corte la referencia se hacía con el aparato
          // anterior justo cuando más importa no mezclarlos.
          const avgHrvPrev  = refHrv(wHrvRaw, todayStr, corteDispositivo);
          const avgRhr      = semana(wRhrRaw);
          const avgAe       = semana(wAeRaw);
          const avgExercise = semana(wExerciseRaw);
          const avgStand    = semana(wStandRaw);
          const avgWalkHr   = semana(wWalkHrRaw);
          const avgDaylight = semana(wDaylightRaw);
          const avgResp     = semana(wRespRaw);
          const avgFlights  = semana(wFlightsRaw);
          const allWorkoutDates  = wWorkRaw.flatMap(d => (d.extra?.workouts||[]).map(w => (w.start||"").slice(0,10))).filter(Boolean).sort();
          const lastWorkoutDate  = allWorkoutDates[allWorkoutDates.length - 1];
          const daysSinceWorkout = lastWorkoutDate ? Math.floor((new Date() - new Date(lastWorkoutDate + "T12:00:00")) / 86400000) : null;
          // VO2 max y cardio recovery: último valor disponible (actualizan infrecuente)
          const lastVo2      = wVo2Raw.length ? wVo2Raw[wVo2Raw.length - 1].value : null;
          const thisWeekRecov = wCardioRecRaw.filter(d => new Date(d.date + "T00:00:00") >= weekStart);
          const avgCardioRec = thisWeekRecov.length ? avg7(thisWeekRecov) : (wCardioRecRaw.length ? wCardioRecRaw[wCardioRecRaw.length - 1].value : null);

          // ── valores diarios ──
          // Solo la fila de HOY (`valorDelDia`). Antes, sin ella, se cogía la última de
          // la serie —la de ayer, o la de hace tres semanas— y se puntuaba como si fuera
          // de hoy sin decirlo. Lo que aún no ha llegado sale como «sin datos», que es lo
          // que el tooltip ya sabe contar («Calculado sobre N de M componentes»), y es
          // también lo que hace `wellnessHistory` con el punto de hoy de la sparkline.
          const hoy               = serie => valorDelDia(serie, todayStr);
          const todaySleep        = hoy(wSleepRaw);
          const todaySteps        = hoy(wStepsRaw);
          const todayHrv          = hoy(wHrvRaw);
          // Para PUNTUAR se usa la media de tres días, no el valor suelto: es el mismo
          // suavizado que aplica el histórico y por la misma razón (ver HRV_SUAVIZADO_DIAS
          // en helpers). La tarjeta sigue enseñando `todayHrv`, que es el dato del día.
          const todayHrvMedia     = mediaReciente(wHrvRaw, todayStr, { corte: corteDispositivo });
          const todayRhr          = hoy(wRhrRaw);
          const todayAe           = hoy(wAeRaw);
          const todayWorkEntry    = wWorkRaw.find(d => d.date === todayStr);
          const todayWorkoutCount = todayWorkEntry?.extra?.workouts?.length || 0;
          const todayExercise     = hoy(wExerciseRaw);
          const todayStand        = hoy(wStandRaw);
          const todayFlights      = hoy(wFlightsRaw);
          const todayWalkHr       = hoy(wWalkHrRaw);
          const todayDaylight     = hoy(wDaylightRaw);
          const todayResp         = hoy(wRespRaw);

          // ── peso y composición corporal ──
          // Cada uno contra su medida más cercana a una semana ANTES DE LA ÚLTIMA, no
          // contra el octavo registro (ver `cambioSemanal`): uno no se pesa a diario, y
          // el octavo registro hacia atrás podían ser dos meses. Anclado a la última
          // medida, un día sin pesada no mueve la flecha.
          const cambioPeso    = cambioSemanal(wWeightRaw);
          const cambioGrasa   = cambioSemanal(wBodyFatRaw);
          const cambioMagra   = cambioSemanal(wLeanMassRaw);
          const currentWeight = cambioPeso?.valor ?? null;
          const weightDelta   = cambioPeso?.delta ?? null;
          const weightDeltaDias = cambioPeso?.diasAtras ?? null;
          const currentBodyFat = cambioGrasa?.valor ?? null;
          const bodyFatDelta  = cambioGrasa?.delta ?? null;
          const currentLean   = cambioMagra?.valor ?? null;
          const leanDelta     = cambioMagra?.delta ?? null;
          const targetWeight  = bodyGoals.targetWeight;
          const targetBodyFat = bodyGoals.targetBodyFat;
          const weightToGoal  = currentWeight != null && targetWeight ? currentWeight - targetWeight : null;

          // ── línea base personal de las métricas que se puntúan contra uno mismo ──
          // Anclada a HOY, que es el día que se está puntuando (la vista semanal puntúa
          // la semana que termina hoy). El histórico de la sparkline calcula la suya por
          // día dentro de wellnessHistory, para que cada día puntúe como puntuó entonces.
          // El corte por cambio de aparato NO es opcional aquí: sin él la FC en reposo y
          // la FC caminando se puntúan contra los percentiles del reloj anterior, que es
          // justo lo que el ajuste existe para evitar. El histórico ya lo pasaba; el
          // número que se ve cada día, no.
          const baselines = wellnessBaselines(healthData, todayStr, { corte: corteDispositivo });

    return { avgAe, avgCardioRec, avgDaylight, avgExercise, avgFlights, avgHrv, avgHrvPrev, avgResp, avgRhr, avgSleep, avgStand, avgSteps, avgWalkHr, baselines, bodyFatDelta, currentBodyFat, currentLean, currentWeight, daysSinceWorkout, daysToMonday, expectedByNow, last7Sleep, lastVo2, leanDelta, targetBodyFat, targetWeight, todayAe, todayDaylight, todayExercise, todayFlights, todayHrv, todayHrvMedia, todayResp, todayRhr, todaySleep, todayStand, todaySteps, todayStr, todayWalkHr, todayWorkoutCount, wAeRaw, wBodyFatRaw, wCardioRecRaw, wDaylightRaw, wExerciseRaw, wFlightsRaw, wHrvRaw, wLeanMassRaw, wRespRaw, wRhrRaw, wSleepRaw, wStandRaw, wStepsRaw, wVo2Raw, wWalkHrRaw, wWeightRaw, wWorkRaw, weekStart, weekWorkoutCount, weightDelta, weightDeltaDias, weightToGoal };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [healthData, trainingDays, bodyGoals, diaActual, corteDispositivo]);

  // ── Widget «El día»: todo lo del día sobre un mismo eje ──
  // Cada fuente entra con su ESTADO, no solo con sus datos: es lo único que separa
  // "no pasó nada" de "no lo sé", y sin esa distinción una coincidencia que no está
  // se lee igual que una que nadie ha podido comprobar.
  const hoyLinea = useMemo(() => fechaLocalISO(hoyConclusiones), [hoyConclusiones]);
  // `lineaDia` se fija al montar y solo lo mueven los botones: al pasar la medianoche con
  // la página abierta hay que llevarlo al día nuevo si estabas mirando hoy. Ajuste
  // durante el render, como DateInput (nada de setState dentro de un efecto).
  const [hoyLineaPrevio, setHoyLineaPrevio] = useState(hoyLinea);
  if (hoyLinea !== hoyLineaPrevio) {
    setHoyLineaPrevio(hoyLinea);
    setLineaDia(dia => diaTrasCambioDeHoy(dia, hoyLineaPrevio, hoyLinea));
  }
  const lineaDatos = useMemo(() => construirLineaTiempo({
    dia: lineaDia,
    hoy: hoyLinea,
    fuentes: {
      // /calendar/classes se pide desde la medianoche de hoy, pero /calendar/events desde
      // AHORA (ver el backend): de un día pasado el calendario no sabe nada, y de hoy le
      // faltan las reuniones que ya terminaron. Decir "sin eventos" en cualquiera de los
      // dos casos sería afirmar algo que nadie ha comprobado.
      eventos: authNeeded ? { estado: FUENTE_ERROR, nota: "Outlook sin conectar" }
             : calendarError ? { estado: FUENTE_ERROR, nota: calendarError }
             : loading    ? { estado: FUENTE_CARGANDO }
             : lineaDia < hoyLinea
               ? { estado: FUENTE_PARCIAL, nota: "el calendario solo se consulta desde hoy" }
               : lineaDia === hoyLinea
                 ? { estado: FUENTE_OK, parcial: true, datos: [...allEvents, ...classEvents],
                     nota: "Outlook solo desde ahora: lo ya terminado hoy no sale" }
                 : { estado: FUENTE_OK, datos: [...allEvents, ...classEvents] },
      sueno: healthLoading ? { estado: FUENTE_CARGANDO }
           : !healthData   ? { estado: FUENTE_ERROR }
           : { estado: FUENTE_OK, datos: findMetric(healthData, "sleep_analysis") },
      entrenos: healthLoading ? { estado: FUENTE_CARGANDO }
              : !healthData   ? { estado: FUENTE_ERROR }
              : { estado: FUENTE_OK,
                  datos: {
                    workouts: findMetric(healthData, "workouts", "workout"),
                    sesiones: training?.all_recent_sessions || [],
                  },
                  nota: training ? "sesiones: solo las 10 últimas"
                                 : "sin las sesiones de entrenamiento personal" },
      // El total del día (time_at_home) va de resumen debajo del carril; los tramos con
      // hora, que son lo que se dibuja, llegan aparte en `presenciaTramos`.
      presencia: healthLoading ? { estado: FUENTE_CARGANDO }
               : !healthData   ? { estado: FUENTE_ERROR }
               : { estado: FUENTE_OK,
                   datos: { filas: findMetric(healthData, "time_at_home") },
                   nota: lineaDia === hoyLinea ? notaPresenciaAhora(lineaPresenciaAhora) : "" },
      presenciaTramos: lineaTramos,
      // lineaAvisos viene de /avisos/enviados: trae la hora real de cada aviso del día
      // pedido, así que el carril coloca un punto por aviso igual que el resto.
      avisos: lineaAvisos,
      // `/casa/acciones`: lo que se le PIDIÓ a la casa, con su hora. No es lo mismo que
      // lo que la casa hizo —eso solo lo sabe Home Assistant— y por eso el carril habla
      // de órdenes. Antes esto era `FUENTE_AUSENTE` escrito a mano: la cola de órdenes
      // vive en memoria y se vacía en cuanto HA se la lleva, así que no quedaba rastro.
      casa: lineaCasa,
    },
  }), [lineaDia, hoyLinea, authNeeded, calendarError, loading, allEvents, classEvents,
       healthLoading, healthData, training, lineaAvisos, lineaTramos, lineaCasa,
       lineaPresenciaAhora]);

  // La línea del "ahora" se recalcula con el tic del reloj, pero aparte: meterla en el
  // memo de arriba rehaced todo el día dos veces por minuto para mover un píxel.
  const lineaAhora = useMemo(
    () => (lineaDatos.esHoy ? posicionAhora(lineaDatos.dia, now) : null),
    [lineaDatos, now],
  );
  // Lo que recibe `LineaDelDia`, con la misma identidad mientras no cambie nada: es lo
  // que deja a su `memo` saltarse los renders que no le tocan.
  const datosLinea = useMemo(() => ({ ...lineaDatos, ahora: lineaAhora }), [lineaDatos, lineaAhora]);

  // Las dos formas posibles de la tarjeta, creadas una vez. Antes salía un objeto nuevo
  // por widget y por render, y eso bastaba para que ningún widget memorizado pudiera
  // saltarse un render: sus props cambiaban siempre aunque dijeran lo mismo.
  const estilosTarjeta = useMemo(() => ({
    libre: { ...s.card },
    fija:  { ...s.card, height: "100%", overflowY: "auto" },
  }), []);

  // Cada widget va dentro de su `WidgetProtegido`, y su cuerpo (`pintarWidget`) se ejecuta
  // dentro de él a través de `Pintar`: así una excepción en un widget se queda en su
  // tarjeta en vez de desmontar el dashboard. Todos los sitios que pintan widgets (modo
  // completo, modo simple, el modal de salud) pasan por aquí.
  function renderWidget(id, cfg = {}) {
    const cardStyle = typeof cfg.height === "number" ? estilosTarjeta.fija : estilosTarjeta.libre;
    const titulo = ALL_DEFAULT_WIDGETS.find(w => w.id === id)?.label || id;
    return (
      <WidgetProtegido key={id} id={id} titulo={titulo} estilo={cardStyle}>
        <Pintar render={() => pintarWidget(id, cfg)} />
      </WidgetProtegido>
    );
  }

  function pintarWidget(id, cfg = {}) {
    const fixedH = typeof cfg.height === "number";
    const cardStyle = fixedH ? estilosTarjeta.fija : estilosTarjeta.libre;

    // Si /health/metrics falló, los siete widgets de salud lo dicen con su «Reintentar»
    // en vez de pintarse vacíos: «Sin datos aún» con el histórico entero en Supabase era
    // mentir. Va aquí, antes del switch, para que ninguno se quede sin el camino. El
    // nombre del botón lleva el widget: son siete «Reintentar» iguales en la pantalla.
    const falloSalud = !healthLoading && healthFallo && FALLO_SALUD[id];
    if (falloSalud) {
      const [titulo, que] = falloSalud;
      return (
        <div style={cardStyle} data-card={id} key={id}>
          <div style={s.sectionLabel}>{titulo}</div>
          <FalloLectura texto="No se han podido leer los datos de salud." que={que} onReintentar={reintentarSalud} />
        </div>
      );
    }

    switch (id) {
      case "siguiente": return (
        <div
          style={estadoAgenda === "error" ? { ...cardStyle, border: "1px dashed var(--border2)" } : cardStyle}
          data-card={id} key="siguiente"
        >
          <div style={s.sectionLabel}>Lo siguiente</div>
          <SiguienteCompromiso
            ahora={now}
            compromiso={compromiso}
            estadoAgenda={estadoAgenda}
            clasesFallo={clasesFallo}
            origenTexto={TEXTO_ORIGEN_SALIDA[departureMap[compromiso.siguiente?.key]?.origen] || ""}
            propsSalida={propsSalida}
          />
        </div>
      );
      case "dia_linea": return (
        <LineaDelDia
          key="dia_linea"
          dia={lineaDia}
          onDia={setLineaDia}
          datos={datosLinea}
          cardStyle={cardStyle}
        />
      );
      case "timeline": return (
        <div style={cardStyle} data-card={id} key="timeline">
          <div style={s.sectionLabel}>Hoy</div>
          {loading ? (
            <div style={{ color: "var(--muted)", fontSize: 13, padding: "16px 0" }}>Cargando eventos...</div>
          ) : authNeeded ? (
            <div style={{ color: "var(--muted)", fontSize: 13, padding: "8px 0" }}>
              <button
                onClick={conectarOutlook}
                style={{
                  background: "none", border: "none", padding: 0, font: "inherit",
                  color: "var(--accent)", cursor: "pointer",
                }}
              >
                → Conectar Outlook
              </button>
            </div>
          ) : calendarError ? (
            <FalloLectura texto={`${calendarError}.`} que="el calendario" onReintentar={loadEvents}
              estilo={{ padding: "8px 0" }} />
          ) : todayEvents.length === 0 && todayClasses.length === 0 ? (
            <div style={{ color: "var(--muted)", fontSize: 13, padding: "8px 0" }}>Sin eventos hoy</div>
          ) : (
            <>
              <div style={s.timelineWrapper}>
                <div style={s.timeline} className="timeline-inner">
                  {timelineNodes.map((node, i) => (
                    <div key={i} style={s.timelineItem} onClick={() => {
                      if (node.type === "event") setActiveEventId(node.ev.id);
                      else setClassesOpen(true);
                    }}>
                      {i < timelineNodes.length - 1 && <div style={s.connectorLine} />}
                      {node.type === "event" ? (
                        <>
                          <div style={{
                            ...s.node,
                            ...(node.ev.active ? s.nodeActive : {}),
                            ...(node.ev.past   ? s.nodePast   : {}),
                            ...(!node.ev.active && !node.ev.past ? s.nodeFuture : {}),
                            // El color de su tipo, salvo lo ya pasado, que se apaga igual.
                            ...(!node.ev.past ? {
                              borderColor: colorTipoEvento(node.ev.tipo),
                              ...(node.ev.active ? { background: colorTipoEvento(node.ev.tipo) } : {}),
                            } : {}),
                          }} />
                          <div style={s.nodeLabel}>
                            <div style={s.nodeTime}>{node.ev.time}</div>
                            <div style={{ ...s.nodeTitle, ...(node.ev.active ? s.nodeTitleActive : {}) }}>{node.ev.title}</div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={{ ...s.node, background: "#8bb4d4", border: "1.5px solid #8bb4d4", boxShadow: "0 0 8px rgba(139,180,212,0.5)" }} />
                          <div style={s.nodeLabel}>
                            <div style={s.nodeTime}>🎓</div>
                            <div style={{ ...s.nodeTitle, color: "var(--accent2)" }}>Clases ({todayClasses.length})</div>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              {displayActive && (
                <div style={s.eventDetail}>
                  <div style={{ flex: 1 }}>
                    <div style={s.eventDetailTitle}>{displayActive.title}</div>
                    <div style={s.eventDetailSub}>{displayActive.loc}</div>
                    <DepartureWidget ev={displayActive} {...propsSalida} />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={s.eventDetailTime}>{displayActive.time}</div>
                    <span {...comoBoton(() => openEditEvent(displayActive), { etiqueta: "Editar evento" })} title="Editar evento" style={{
                      cursor: "pointer", fontSize: 12, color: "var(--muted)", padding: "2px 4px",
                    }}>✎</span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      );
      case "upcoming": return (
        <div style={cardStyle} data-card={id} key="upcoming">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={s.sectionLabel}>Próximos eventos</div>
            <span {...comoBoton(openCreateEvent)} title="Crear evento en Outlook" style={{
              cursor: "pointer", fontSize: 14, color: "var(--accent)", lineHeight: 1,
              padding: "2px 8px", borderRadius: 6, border: "0.5px solid rgba(200,169,110,0.3)",
              background: "rgba(200,169,110,0.1)", marginBottom: 12,
            }}>+ Evento</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
            {/* «Sin eventos próximos» solo cuando se SABE: sin Outlook o con el
                calendario caído, la lista vacía no dice nada de tu semana. */}
            {loading ? (
              <div style={{ color: "var(--muted2)", fontSize: 13 }}>Cargando eventos…</div>
            ) : authNeeded ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>
                Outlook no está conectado: no sé qué tienes.{" "}
                <button onClick={conectarOutlook} style={{
                  background: "none", border: "none", padding: 0, font: "inherit",
                  color: "var(--accent)", cursor: "pointer",
                }}>Conectar Outlook</button>
              </div>
            ) : calendarError ? (
              <FalloLectura texto={`${calendarError}.`} que="los próximos eventos" onReintentar={loadEvents} />
            ) : upcomingEvents.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin eventos próximos</div>
            ) : upcomingEvents.map((ev, i) => (
              <div key={i} style={{ ...s.eventRow, flexWrap: "wrap", alignItems: "flex-start" }}>
                <div style={{ ...s.eventDot, background: colorTipoEvento(ev.tipo) }} />
                <div style={s.eventRowTime}>{ev.time}</div>
                <div style={{ flex: 1 }}>
                  <div style={s.eventRowTitle}>{ev.title}</div>
                  {ev.loc && <div style={s.eventRowLoc}>{ev.loc}</div>}
                  <DepartureWidget ev={ev} {...propsSalida} />
                </div>
                <span {...comoBoton(() => openEditEvent(ev), { etiqueta: `Editar ${ev.title}` })} title="Editar evento" style={{
                  cursor: "pointer", fontSize: 12, color: "var(--muted)", padding: "2px 4px", flexShrink: 0,
                }}>✎</span>
              </div>
            ))}
          </div>
        </div>
      );
      case "entregas": return (
        <div style={cardStyle} data-card={id} key="entregas">
          <div style={s.sectionLabel}>Entregas pendientes</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
            {/* Salen de los DOS calendarios: si falla cualquiera, «sin entregas» no se
                puede afirmar. Lo que sí se leyó se sigue enseñando, con la nota debajo. */}
            {loading ? (
              <div style={{ color: "var(--muted2)", fontSize: 13 }}>Cargando entregas…</div>
            ) : authNeeded && entregas.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>
                Outlook no está conectado: no sé qué entregas tienes.{" "}
                <button onClick={conectarOutlook} style={{
                  background: "none", border: "none", padding: 0, font: "inherit",
                  color: "var(--accent)", cursor: "pointer",
                }}>Conectar Outlook</button>
              </div>
            ) : calendarError && entregas.length === 0 ? (
              <FalloLectura texto={`${calendarError}.`} que="las entregas" onReintentar={reintentarEntregas} />
            ) : clasesFallo && entregas.length === 0 ? (
              <FalloLectura texto="No se han podido leer las clases: puede haber entregas que no veo."
                que="las entregas" onReintentar={reintentarEntregas} />
            ) : entregas.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>{`Sin entregas con ${ENTREGAS_MARKER} en el título`}</div>
            ) : entregas.map((e, i) => {
              const color = urgencyColor(e.days);
              return (
                <div key={i} style={s.entregaRow} onClick={() => { setWolModal(e); setWolStatus(null); }}>
                  <div style={{ ...s.urgencyBar, background: color }} />
                  <div style={{ flex: 1 }}>
                    <div style={s.entregaTitle}>{e.title}</div>
                    <div style={s.entregaSubject}>{e.subject}</div>
                  </div>
                  <div style={s.entregaCountdown}>
                    <div style={{ ...s.daysNum, color }}>{e.days}</div>
                    <span style={s.daysLabel}>días</span>
                  </div>
                </div>
              );
            })}
            {entregas.length > 0 && !loading && (authNeeded || calendarError || clasesFallo) && (
              <FalloLectura texto={authNeeded ? "Outlook no está conectado: puede faltar alguna."
                                              : "Falta un calendario por leer: puede faltar alguna."}
                que="las entregas" onReintentar={reintentarEntregas} estilo={{ fontSize: 12 }} />
            )}
          </div>
        </div>
      );
      case "uni": {
        const asignaturas = uni?.activo ? ordenarAsignaturas(uni.asignaturas) : [];
        const aviso = uni?.activo ? avisoIncompleto(uni.incompleto) : "";
        return (
          <div style={cardStyle} data-card={id} key="uni">
            <div style={s.sectionLabel}>Uni</div>
            {uniEstado === "cargando" && (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Preguntando a Moodle…</div>
            )}
            {/* Un fallo no es «no tienes asignaturas»: se dice cuál de las dos cosas es. */}
            {uniEstado === "error" && (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>No se ha podido consultar Moodle.</div>
            )}
            {uniEstado === "ok" && !uni?.activo && (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>{uni?.motivo || "Moodle no está conectado."}</div>
            )}
            {uniEstado === "ok" && uni?.activo && asignaturas.length === 0 && (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin asignaturas este curso.</div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
              {asignaturas.map(a => {
                const detalle = detalleAsignatura(a, now);
                return (
                  <a
                    key={a.id} href={a.url} target="_blank" rel="noopener noreferrer"
                    style={{ ...s.entregaRow, textDecoration: "none", color: "inherit" }}
                    aria-label={`${a.nombre}${notaUni(a) ? `, nota ${notaUni(a).valor}${a.nota_10 ? " sobre 10" : ""}` : ""}. Abrir en Moodle`}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ ...s.entregaTitle, fontSize: 14 }}>{a.nombre}</div>
                      {detalle && (
                        <div style={{
                          ...s.entregaSubject,
                          color: a.pendientes > 0 && a.proxima?.vencida ? "var(--red, #e05555)" : "var(--muted)",
                        }}>{detalle}</div>
                      )}
                      {a.progreso !== null && a.progreso !== undefined && (
                        <div
                          role="progressbar" aria-valuenow={a.progreso} aria-valuemin={0} aria-valuemax={100}
                          aria-label={`Progreso ${a.progreso}%`}
                          style={{ height: 3, borderRadius: 2, background: "var(--border)", marginTop: 6 }}
                        >
                          <div style={{ width: `${a.progreso}%`, height: "100%", borderRadius: 2, background: "var(--accent)" }} />
                        </div>
                      )}
                    </div>
                    <div style={s.entregaCountdown} title={notaUni(a)?.original || undefined}>
                      <div style={{ ...s.daysNum, fontSize: 20, color: a.nota ? "var(--text)" : "var(--muted2)" }}>
                        {notaUni(a)?.valor || "—"}
                      </div>
                      <span style={s.daysLabel}>{notaUni(a)?.etiqueta || "sin nota"}</span>
                    </div>
                  </a>
                );
              })}
            </div>
            {aviso && <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 8 }}>{aviso}</div>}
          </div>
        );
      }
      case "training": return (
        <div style={cardStyle} data-card={id} key="training">
          <div style={s.sectionLabel}>Entrenamiento</div>
          {/* Un fallo no es «no hay cliente»: decir «Sin datos» aquí sería mentir. */}
          {!training?.client && trainingFallo ? (
            <div style={{ color: "var(--muted)", fontSize: 13 }}>
              No se ha podido consultar el entrenamiento.{" "}
              <button
                onClick={loadTraining}
                aria-label="Reintentar leer el entrenamiento"
                style={{
                  background: "none", border: "none", padding: 0, font: "inherit",
                  color: "var(--accent)", cursor: "pointer",
                }}
              >
                Reintentar
              </button>
            </div>
          ) : !training?.client ? (
            <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin datos</div>
          ) : (() => {
            const { sessions_since_payment: sess, hours_since_payment: hrs, amount_owed, sessions_per_payment: spp, last_payment_date, last_session_date } = training;
            const pct = Math.min((sess / spp) * 100, 100);
            const warn = sess >= spp;
            const barColor = warn ? "#d4645a" : "var(--accent)";
            return (
              <>
                <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 6 }}>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 31, color: barColor, lineHeight: 1 }}>{sess}</span>
                  <span style={{ fontSize: 14, color: "var(--muted)" }}>/ {spp} sesiones</span>
                  <span style={{ marginLeft: "auto", fontFamily: "'DM Mono', monospace", fontSize: 17, color: warn ? "#d4645a" : "var(--text)" }}>{amount_owed}€</span>
                </div>
                <div style={{ height: 2, background: "var(--border)", borderRadius: 1, marginBottom: 8 }}>
                  <div style={{ height: "100%", borderRadius: 1, background: barColor, width: `${pct}%`, transition: "width 0.4s" }} />
                </div>
                <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 10, lineHeight: 1.7 }}>
                  {hrs > 0 && <span>{hrs}h acumuladas</span>}
                  {last_session_date && <span style={{ marginLeft: hrs > 0 ? 8 : 0 }}>· Última: {formatShortDate(last_session_date)}</span>}
                  {last_payment_date && <><br />Cobro: {formatShortDate(last_payment_date)}</>}
                </div>
                {showSessionForm ? (
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <input type="date" value={sessionDate} onChange={e => setSessionDate(e.target.value)}
                      style={{ flex: 1, minWidth: 120, padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                    <select value={sessionHours} onChange={e => setSessionHours(e.target.value)}
                      style={{ padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }}>
                      {["0.5","1","1.5","2","2.5","3"].map(h => <option key={h} value={h}>{h}h</option>)}
                    </select>
                    <button onClick={submitSession} disabled={trainingLoading} aria-label="Guardar sesión" style={{ padding: "6px 12px", background: "var(--accent)", border: "none", borderRadius: 6, color: "#0e0f11", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>✓</button>
                    <button onClick={() => setShowSessionForm(false)} aria-label="Cancelar" style={{ padding: "6px 10px", background: "transparent", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--muted)", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>✕</button>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button onClick={() => { setSessionDate(isoHoy()); setShowSessionForm(true); }}
                      style={{ flex: 1, padding: "7px 0", background: "rgba(200,169,110,0.12)", border: "0.5px solid rgba(200,169,110,0.3)", borderRadius: 6, color: "var(--accent)", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>+ Sesión</button>
                    {sess > 0 && (
                      <button onClick={submitPayment} disabled={trainingLoading}
                        style={{ flex: 1, padding: "7px 0", background: "rgba(106,170,130,0.12)", border: "0.5px solid rgba(106,170,130,0.3)", borderRadius: 6, color: "var(--green)", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>Cobrado ({amount_owed}€)</button>
                    )}
                  </div>
                )}
                {trainingError && (
                  <div style={{ fontSize: 12, color: "#d4645a", marginTop: 8 }}>{trainingError}</div>
                )}
              </>
            );
          })()}
        </div>
      );
      case "finanzas": return (
        <div style={cardStyle} data-card={id} key="finanzas">
          <div style={{ ...s.sectionLabel, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span>Finanzas</span>
            {(finanzas?.configurado || finanzas?.revolut?.configurado || carteraEtf?.etfs?.length > 0) && (
              <button onClick={() => { loadFinanzas({ refrescar: true }); loadCarteraEtf({ refrescar: true }); }}
                disabled={finanzasCargando || carteraEtfCargando}
                title="Volver a preguntar a Indexa, Revolut y los precios de los ETFs (el dato normal es de hace unas horas)"
                aria-label="Actualizar finanzas"
                style={{
                  padding: "2px 8px", borderRadius: 5, fontSize: 11, textTransform: "none",
                  letterSpacing: 0, border: "0.5px solid var(--border2)", background: "transparent",
                  color: "var(--muted)", cursor: (finanzasCargando || carteraEtfCargando) ? "default" : "pointer",
                  opacity: (finanzasCargando || carteraEtfCargando) ? 0.5 : 1,
                }}>↻</button>
            )}
          </div>
          {!finanzas ? (
            <div style={{ color: "var(--muted)", fontSize: 13, padding: "8px 0" }}>Cargando cartera...</div>
          ) : (
            <>
              {finanzas.error ? (
                <div style={{ color: "var(--muted)", fontSize: 13, padding: "8px 0" }}>No se pudo consultar Indexa</div>
              ) : !finanzas.configurado ? (
                <div style={{ color: "var(--muted)", fontSize: 13, padding: "8px 0", lineHeight: 1.6 }}>
                  Sin conectar. {finanzas.motivo || "Falta el token de Indexa Capital."}
                </div>
              ) : (() => {
            const { total, serie, cuentas = [] } = finanzas;
            const variacion = variacionCartera(serie);
            const positiva  = (total?.plusvalia ?? 0) >= 0;
            const colorPl   = positiva ? "var(--green)" : "#d4645a";
            const tramos    = mezclaCartera(
              cuentas.reduce((acc, c) => {
                for (const [clase, valor] of Object.entries(c.distribucion || {})) {
                  acc[clase] = (acc[clase] || 0) + valor;
                }
                return acc;
              }, {}),
            );
            // La fecha de valoración es la misma para todas las cuentas salvo que a una le
            // falte: se enseña la más antigua, que es hasta dónde llega lo que se sabe.
            const fechaValores = cuentas.map(c => c.fecha_valores).filter(Boolean).sort()[0];
            return (
              <>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 31, color: "var(--text)", lineHeight: 1 }}>
                    {formatoEuros(total?.valor)}
                  </span>
                  <span style={{ marginLeft: "auto", fontFamily: "'DM Mono', monospace", fontSize: 15, color: colorPl }}>
                    {formatoEuros(total?.plusvalia, { signo: true })}
                  </span>
                  <span style={{ fontSize: 13, color: colorPl }}>
                    {formatoPorcentaje(total?.plusvalia_pct, { signo: true })}
                  </span>
                </div>

                <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10, lineHeight: 1.7 }}>
                  {variacion && (
                    <span style={{ color: variacion.valor >= 0 ? "var(--green)" : "#d4645a" }}>
                      {formatoEuros(variacion.valor, { signo: true })} desde {formatShortDate(variacion.desde)}
                    </span>
                  )}
                  {total?.aportado != null && (
                    <span style={{ marginLeft: variacion ? 8 : 0 }}>· Aportado {formatoEuros(total.aportado)}</span>
                  )}
                  {/* La rentabilidad anualizada de Indexa (ponderada por tiempo) no es la
                      plusvalía dividida entre los años: descuenta el efecto de cuándo
                      metiste cada aportación. Con una sola cuenta cabe aquí; con varias
                      va en cada fila, que es donde significa algo. */}
                  {cuentas.length === 1 && cuentas[0].rentabilidad_anual != null && (
                    <span style={{ marginLeft: 8 }}>· {formatoRentabilidad(cuentas[0].rentabilidad_anual)} anual</span>
                  )}
                  {/* Que falte el rendimiento de una cuenta cambia lo que significan estos
                      números, así que se dice aquí y no solo en el detalle. */}
                  {total && total.completo === false && (
                    <><br /><span style={{ color: "var(--muted2)" }}>Sin datos de rendimiento de alguna cuenta</span></>
                  )}
                </div>

                {serie?.length > 1 && (
                  <GraficaAportado serie={serie} serieLarga={finanzas.serie_larga}
                    maximo={finanzas.maximo_plusvalia} />
                )}

                {tramos.length > 0 && (
                  <>
                    <div style={{ display: "flex", height: 6, borderRadius: 3, overflow: "hidden", marginBottom: 6 }}>
                      {tramos.map(t => (
                        <div key={t.clase} title={`${CLASES_CARTERA_LABEL[t.clase] || t.clase}: ${formatoEuros(t.valor)}`}
                          style={{ width: `${t.pct}%`, background: CLASES_CARTERA_COLOR[t.clase] || CLASES_CARTERA_COLOR.otros }} />
                      ))}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11, color: "var(--muted)", marginBottom: 10 }}>
                      {tramos.map(t => (
                        <span key={t.clase} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <span style={{ width: 6, height: 6, borderRadius: 3, background: CLASES_CARTERA_COLOR[t.clase] || CLASES_CARTERA_COLOR.otros }} />
                          {CLASES_CARTERA_LABEL[t.clase] || t.clase} {formatoPorcentaje(t.pct, { decimales: 0 })}
                        </span>
                      ))}
                    </div>
                  </>
                )}

                {cuentas.length > 1 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 10 }}>
                    {cuentas.map(c => (
                      <div key={c.numero} style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 12, minWidth: 0 }}
                        title={c.rentabilidad_anual != null ? `${formatoRentabilidad(c.rentabilidad_anual)} anual` : undefined}>
                        <span style={{ color: "var(--muted)" }}>{CUENTA_INDEXA_LABEL[c.tipo] || c.tipo || c.numero}</span>
                        <span style={{ marginLeft: "auto", fontFamily: "'DM Mono', monospace" }}>{formatoEuros(c.valor)}</span>
                        <span style={{ color: (c.plusvalia ?? 0) >= 0 ? "var(--green)" : "#d4645a", minWidth: 52, textAlign: "right" }}>
                          {formatoPorcentaje(c.plusvalia_pct, { signo: true })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {finanzasDetalle && cuentas.flatMap(c => c.posiciones || []).length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                    {cuentas.flatMap(c => (c.posiciones || []).map(p => ({ ...p, cuenta: c.numero }))).map(p => (
                      <div key={`${p.cuenta}-${p.identificador || p.nombre}`} style={{ fontSize: 12, lineHeight: 1.5 }}>
                        <div style={{ display: "flex", gap: 8, minWidth: 0 }}>
                          {/* minWidth:0 para que el nombre largo se recorte en vez de
                              estirar la tarjeta: un elemento flex no baja de su ancho
                              de contenido si no se le dice. */}
                          <span style={{ flex: 1, minWidth: 0, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {p.nombre}
                          </span>
                          <span style={{ marginLeft: "auto", fontFamily: "'DM Mono', monospace", color: "var(--muted)" }}>
                            {formatoEuros(p.valor)}
                          </span>
                          <span style={{ color: (p.plusvalia ?? 0) >= 0 ? "var(--green)" : "#d4645a", minWidth: 62, textAlign: "right" }}>
                            {formatoEuros(p.plusvalia, { signo: true })}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--muted2)" }}>
                  {/* Indexa valora una vez al día y con retraso: sin esta fecha, una cartera
                      del viernes se lee como la de hoy. */}
                  <span>{fechaValores ? `Valores del ${formatShortDate(fechaValores)}` : "Sin fecha de valoración"}</span>
                  {cuentas.some(c => (c.posiciones || []).length > 0) && (
                    <button onClick={() => setFinanzasDetalle(v => !v)}
                      style={{
                        marginLeft: "auto", background: "none", border: "none", padding: 0,
                        font: "inherit", color: "var(--accent)", cursor: "pointer",
                      }}>{finanzasDetalle ? "Ocultar posiciones" : "Ver posiciones"}</button>
                  )}
                </div>
              </>
            );
          })()}

              {/* Revolut y la cartera manual de ETFs son otras dos cuentas, no otra
                  cartera de inversión: se enseñan con la misma fila compacta que ya
                  usan las cuentas de Indexa cuando hay más de una, en vez de cada una
                  con su propia caja y su propio título — es la misma información, solo
                  que antes se veía como tres widgets pegados y ahora como una sola
                  tarjeta. Siguen sin sumarse entre sí: inversión con plusvalía, saldo
                  de cuenta corriente y una cartera llevada a mano no dan un total que
                  signifique nada juntos. */}
              {(finanzas.revolut || (carteraEtf && !carteraEtf.error)) && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: "0.5px solid var(--border2)", display: "flex", flexDirection: "column", gap: 10 }}>
                  {finanzas.revolut && (
                    !finanzas.revolut.configurado ? (
                      <div style={{ color: "var(--muted)", fontSize: 12, lineHeight: 1.6 }}>
                        Revolut sin conectar. {finanzas.revolut.motivo}
                      </div>
                    ) : (
                      <div>
                        <div style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 12, minWidth: 0 }}>
                          <span style={{ color: "var(--text)" }}>Revolut</span>
                          <span style={{ marginLeft: "auto", fontFamily: "'DM Mono', monospace" }}>
                            {formatoEuros(finanzas.revolut.saldo)}
                          </span>
                        </div>
                        {/* Solo se ve la cuenta corriente: la de ahorro (vault) de Revolut no
                            tiene IBAN propio y no aparece como cuenta separada en el
                            consentimiento — no es un fallo de esta integración, Revolut no
                            la expone por esta vía. */}
                        {finanzas.revolut.cuentas.length > 1 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 2 }}>
                            {finanzas.revolut.cuentas.map((c, i) => (
                              <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted2)" }}>
                                <span>{c.nombre || "Cuenta"}</span>
                                <span style={{ fontFamily: "'DM Mono', monospace" }}>{formatoEuros(c.saldo)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  )}

                  {carteraEtf && !carteraEtf.error && carteraEtf.etfs.map(e => {
                    const form = etfAportForm[e.ticker] || {};
                    const positivaEtf = (e.ganancia_eur ?? 0) >= 0;
                    return (
                      <div key={e.ticker}>
                        <div style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: 12, minWidth: 0 }}>
                          <span style={{ color: "var(--text)" }}>{e.ticker}</span>
                          <span style={{ marginLeft: "auto", fontFamily: "'DM Mono', monospace" }}>
                            {formatoEuros(e.valor_actual)}
                          </span>
                          <span style={{ color: positivaEtf ? "var(--green)" : "#d4645a", minWidth: 52, textAlign: "right" }}>
                            {formatoRentabilidad(e.ganancia_pct, { signo: true })}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: "var(--muted2)", marginTop: 2 }}>
                          {e.precio_actual != null ? `${formatoEuros(e.precio_actual, { decimales: 2 })}/particip.` : "Sin precio actual"}
                          {" · "}Aportado {formatoEuros(e.aportado_eur)}
                        </div>

                        {form.abierto ? (
                          <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                            <input type="date" value={form.fecha || ""}
                              onChange={ev => setEtfAportForm(f => ({ ...f, [e.ticker]: { ...f[e.ticker], fecha: ev.target.value } }))}
                              style={{ flex: 1, minWidth: 120, padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                            {/* Opcional: con la hora, el backend pide el precio horario de
                                Yahoo Finance (más preciso) en vez del cierre del día. */}
                            <input type="time" value={form.hora || ""} title="Hora de la compra (opcional, más precisión)"
                              onChange={ev => setEtfAportForm(f => ({ ...f, [e.ticker]: { ...f[e.ticker], hora: ev.target.value } }))}
                              style={{ width: 84, padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                            <input type="number" min="0" step="0.01" placeholder="Importe €" value={form.importe || ""}
                              onChange={ev => setEtfAportForm(f => ({ ...f, [e.ticker]: { ...f[e.ticker], importe: ev.target.value } }))}
                              style={{ width: 90, padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                            <button onClick={() => submitEtfAportacion(e.ticker)} disabled={form.guardando || !form.fecha || !form.importe}
                              aria-label="Guardar aportación" style={{ padding: "6px 12px", background: "var(--accent)", border: "none", borderRadius: 6, color: "#0e0f11", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>✓</button>
                            <button onClick={() => setEtfAportForm(f => ({ ...f, [e.ticker]: { abierto: false } }))}
                              aria-label="Cancelar" style={{ padding: "6px 10px", background: "transparent", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--muted)", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>✕</button>
                            {form.error && (
                              <div style={{ width: "100%", fontSize: 11, color: "#d4645a" }}>No se pudo guardar la aportación.</div>
                            )}
                          </div>
                        ) : (
                          <button onClick={() => setEtfAportForm(f => ({ ...f, [e.ticker]: { abierto: true, fecha: isoHoy(), importe: "" } }))}
                            style={{ marginTop: 4, padding: "4px 0", background: "none", border: "none", font: "inherit", fontSize: 11, color: "var(--accent)", cursor: "pointer" }}>
                            + Añadir aportación
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {carteraEtf && !carteraEtf.error && carteraEtf.etfs.length === 0 && (
                    <div style={{ color: "var(--muted)", fontSize: 12 }}>Sin ETFs dados de alta.</div>
                  )}
                </div>
              )}

              {/* El reparto del patrimonio: en qué SITIO está el dinero, contando las
                  tres fuentes juntas. Esto no contradice que arriba no se sumen en un
                  total —eso sigue sin significar nada— porque un porcentaje contesta a
                  otra pregunta: no "cuánto tengo" sino "cuánto de lo que tengo está
                  aquí". Por eso no hay ningún euro en el dibujo, solo pesos.
                  Con una sola fuente no se pinta: un círculo entero de un color no
                  reparte nada. */}
              {(() => {
                const reparto = repartoPatrimonio({ finanzas, carteraEtf });
                if (reparto.tramos.length < 2) return null;
                return (
                  <div style={{ marginTop: 12, paddingTop: 10, borderTop: "0.5px solid var(--border2)" }}>
                    <div style={{ fontSize: 11, color: "var(--muted2)", marginBottom: 8 }}>
                      Dónde está el dinero
                    </div>
                    {/* La leyenda va ARRIBA y lleva el porcentaje pegado al nombre: es
                        lo que se lee, el donut solo da la proporción de un vistazo. Así
                        la identidad de cada porción nunca depende solo del color. */}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>
                      {reparto.tramos.map((t, i) => (
                        <span key={t.id} style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}
                          title={formatoEuros(t.valor)}>
                          <span style={{ width: 6, height: 6, borderRadius: 3, flexShrink: 0, background: colorPatrimonio(i) }} />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.etiqueta}</span>
                          <span style={{ fontFamily: "'DM Mono', monospace", color: "var(--muted2)" }}>
                            {formatoPorcentaje(t.pct)}
                          </span>
                        </span>
                      ))}
                    </div>
                    <div style={{ display: "flex", justifyContent: "center" }}>
                      <DonutPatrimonio tramos={reparto.tramos} />
                    </div>
                    {/* Unos porcentajes sobre una parte del patrimonio presentados como
                        si fueran sobre el todo mienten sin que se note. */}
                    {!reparto.completo && (
                      <div style={{ fontSize: 11, color: "var(--muted2)", marginTop: 6, textAlign: "center" }}>
                        Falta el valor de alguna fuente: el reparto es de lo que se sabe
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      );
      case "jarvis": return (
        <div style={cardStyle} data-card={id} key="jarvis">
          <div style={{ ...s.sectionLabel, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span>Jarvis</span>
            <span style={{ display: "flex", gap: 6 }}>
            {jarvisMensajes.length > 0 && !jarvisLlamada && (
              <button onClick={nuevaConversacionJarvis} disabled={jarvisPensando}
                title="Empezar una conversación nueva (no borra lo que Jarvis recuerda de ti)"
                style={{
                  padding: "2px 8px", borderRadius: 5, fontSize: 11, textTransform: "none",
                  letterSpacing: 0, border: "0.5px solid var(--border2)", background: "transparent",
                  color: "var(--muted)", cursor: jarvisPensando ? "default" : "pointer",
                  opacity: jarvisPensando ? 0.5 : 1,
                }}>Nueva conversación</button>
            )}
              <button onClick={() => setJarvisHud(true)} title="Abrir Jarvis a pantalla completa"
                aria-label="Abrir Jarvis a pantalla completa"
                style={{
                  padding: "2px 8px", borderRadius: 5, fontSize: 11, textTransform: "none",
                  letterSpacing: 0, border: "0.5px solid var(--border2)", background: "transparent",
                  color: "var(--accent)", cursor: "pointer",
                }}>⤢ Pantalla completa</button>
            </span>
          </div>
          <JarvisChat
            mensajes={jarvisMensajes}
            borrador={jarvisBorrador}
            setBorrador={setJarvisBorrador}
            onEnviar={enviarAJarvis}
            pensando={jarvisPensando}
            pendiente={jarvisPendiente}
            onConfirmar={confirmarAccionJarvis}
            onDescartar={() => setJarvisPendiente(null)}
            confirmando={jarvisConfirmando}
            escuchando={jarvisEscuchando}
            onDictar={dictarAJarvis}
            habla={jarvisHabla}
            onHabla={alternarVozJarvis}
            finRef={jarvisFinRef}
            enLlamada={jarvisLlamada}
            faseLlamada={jarvisFase}
            parcial={jarvisParcial}
            onLlamar={() => iniciarLlamada()}
            onColgar={() => colgarLlamada()}
            // Para traducir el id de una acción propuesta al nombre real de lo que toca:
            // el botón de confirmar no puede fiarse de cómo lo haya redactado el modelo.
            contexto={{ eventos: [...allEvents, ...classEvents], ideas }}
          />
        </div>
      );

      case "ideas": {
        const consultaIdeas  = busquedaIdeas.trim();
        const hayFiltroIdeas = consultaIdeas !== "" || etiquetaIdeas != null;
        const ideasError     = ideasEstado === "error";
        const filtradas      = filtrarIdeas(ideas, { consulta: consultaIdeas, etiqueta: etiquetaIdeas });
        // Agrupado, el filtro va DESPUÉS de agrupar: un grupo sale si alguno de sus
        // miembros pasa, para que buscar una palabra de la redacción vieja siga llevando
        // al grupo. Sin agrupar, cada idea es su propio grupo de uno.
        const pasanFiltro = new Set(filtradas.map(i => i.id));
        const entradas = gruposIdeas
          ? gruposIdeas.filter(g => g.miembros.some(m => pasanFiltro.has(m.id)))
          : filtradas.map(idea => ({ cabeza: idea, miembros: [idea], primera: idea.created_at }));
        const visibles = verTodasIdeas ? entradas : entradas.slice(0, IDEAS_VISIBLES);
        // Con menos de 5 ideas buscar no aporta nada; pero si hay una búsqueda o una
        // etiqueta puesta, se sigue enseñando para poder quitarla.
        const verBusqueda  = !ideasError && (ideas.length >= 5 || busquedaIdeas !== "");
        const verChips     = !ideasError && (etiquetasIdeas.length >= 2 || etiquetaIdeas != null);
        const verFilaChips = verChips || (!ideasError && ideas.length >= 2);
        const avisoRepetida = yaLoDijiste && ideas.some(i => i.id === yaLoDijiste.nueva.id) ? yaLoDijiste : null;
        const quitarFiltros = () => { setBusquedaIdeas(""); setEtiquetaIdeas(null); setVerTodasIdeas(false); };
        const enlace = { background: "none", border: "none", color: "var(--muted)", fontSize: 12, cursor: "pointer", padding: 0, textDecoration: "underline", fontFamily: "'DM Sans', sans-serif" };

        const resaltar = texto => tramosCoincidencia(texto, consultaIdeas).map((t, k) => (t.marca
          ? <mark key={k} style={{ background: "rgba(200,169,110,0.25)", color: "inherit", borderRadius: 2, padding: 0 }}>{t.texto}</mark>
          : <React.Fragment key={k}>{t.texto}</React.Fragment>));

        // Dos toques: el primero arma («¿Borrar?»), el segundo borra. Con los grupos
        // desplegados hay varias ✕ muy juntas y antes borraba al primer toque.
        const botonBorrar = ideaId => (borrandoIdea === ideaId ? (
          <span {...comoBoton(e => { e.stopPropagation(); setBorrandoIdea(null); deleteIdea(ideaId); })}
            style={{ fontSize: 11, color: "#d4645a", cursor: "pointer", padding: "4px 6px", margin: "-4px 0", whiteSpace: "nowrap" }}>¿Borrar?</span>
        ) : (
          <span {...comoBoton(e => { e.stopPropagation(); setBorrandoIdea(ideaId); }, { etiqueta: "Borrar idea" })}
            style={{ fontSize: 10, color: "var(--muted2)", cursor: "pointer", padding: "4px 6px", margin: "-4px 0" }}>✕</span>
        ));

        const tarjetaIdea = ({ cabeza: idea, miembros, primera }) => {
          // Si lo buscado no está en el título, la tarjeta sale abierta con el texto
          // resaltado: si no, aparece una idea que no se sabe por qué está ahí. Tocarla
          // la cierra igual que abre las demás.
          const soloEnTexto = consultaIdeas !== "" && !coincideEnTitulo(idea, consultaIdeas);
          const abierta     = soloEnTexto ? openIdea !== idea.id : openIdea === idea.id;
          const enGrupo     = miembros.length > 1;
          const desplegado  = enGrupo && grupoAbierto === idea.id;
          const cuando      = primera ? haceCuanto(primera, now) : "";
          return (
            <div key={idea.id} style={s.ideaCard}
              onClick={e => { if (!e.target.closest?.("[data-grupo]")) setOpenIdea(openIdea === idea.id ? null : idea.id); }}>
              <div style={s.ideaKey}>
                <span style={{ flex: 1 }}>{resaltar(idea.key)}</span>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
                  <span style={s.ideaTag}>{idea.tag}</span>
                  {botonBorrar(idea.id)}
                  <span style={{ ...s.ideaChevron, transform: abierta ? "rotate(90deg)" : "rotate(0deg)" }}>▶</span>
                </div>
              </div>
              {/* La marca va en su propia línea y no junto a la etiqueta: en el ancho del
                  móvil, «×2 · la primera, hace 4 meses» se comía el título. */}
              {enGrupo && (
                <button data-grupo onClick={() => setGrupoAbierto(desplegado ? null : idea.id)} style={{
                  marginTop: 6, padding: "2px 8px", borderRadius: 4, fontSize: 11, cursor: "pointer",
                  background: "rgba(200,169,110,0.1)", border: "0.5px solid rgba(200,169,110,0.3)",
                  color: "var(--accent)", fontFamily: "'DM Sans', sans-serif",
                }}>
                  ×{miembros.length}{cuando ? ` · la primera, ${cuando}` : ""} {desplegado ? "▾" : "▸"}
                </button>
              )}
              {abierta && <div style={s.ideaFull}>{soloEnTexto ? resaltar(idea.full_text) : idea.full_text}</div>}
              {desplegado && (
                <div data-grupo style={{ marginTop: 8, paddingTop: 6, borderTop: "0.5px solid var(--border)", display: "flex", flexDirection: "column" }}>
                  {miembros.map(m => (
                    <div key={m.id}>
                      <div onClick={() => setMiembroAbierto(miembroAbierto === m.id ? null : m.id)}
                        style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", cursor: "pointer", fontSize: 13 }}>
                        <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", flexShrink: 0, minWidth: 44 }}>
                          {fechaCorta(m.created_at, now)}
                        </span>
                        <span style={{ flex: 1, minWidth: 0, color: "var(--text)" }}>{resaltar(m.key)}</span>
                        {botonBorrar(m.id)}
                      </div>
                      {miembroAbierto === m.id && (
                        <div style={{ ...s.ideaFull, fontSize: 13, marginTop: 0, marginBottom: 6 }}>{resaltar(m.full_text)}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        };

        return (
        <div style={cardStyle} data-card={id} key="ideas">
          <div style={s.sectionLabel}>Ideas</div>
          {verBusqueda && (
            <div style={{ position: "relative", marginBottom: 8 }}>
              <input type="search" value={busquedaIdeas} placeholder="Buscar en tus ideas…" aria-label="Buscar en tus ideas"
                onChange={e => { setBusquedaIdeas(e.target.value); setVerTodasIdeas(false); }}
                style={{ ...INPUT_STYLE, border: "0.5px solid var(--border)", paddingRight: 34 }} />
              {busquedaIdeas && (
                <button aria-label="Vaciar la búsqueda" onClick={() => { setBusquedaIdeas(""); setVerTodasIdeas(false); }} style={{
                  position: "absolute", right: 2, top: "50%", transform: "translateY(-50%)",
                  background: "none", border: "none", color: "var(--muted2)", fontSize: 12,
                  cursor: "pointer", padding: "6px 10px",
                }}>✕</button>
              )}
            </div>
          )}
          {verFilaChips && (
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 8 }}>
              {verChips && (<div style={{ display: "flex", flexWrap: "nowrap", overflowX: "auto", gap: 6, flex: "1 1 160px", minWidth: 0, paddingBottom: 2 }}>
                {etiquetasIdeas.map(({ etiqueta, cuenta }) => {
                  const activa = etiquetaIdeas === etiqueta;
                  return (
                    <button key={etiqueta} aria-pressed={activa}
                      onClick={() => { setEtiquetaIdeas(activa ? null : etiqueta); setVerTodasIdeas(false); }}
                      style={{
                        ...s.ideaTag, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "'DM Sans', sans-serif",
                        background: activa ? "rgba(200,169,110,0.12)" : "var(--surface2)",
                        border: `0.5px solid ${activa ? "var(--accent)" : "var(--border)"}`,
                        color: activa ? "var(--accent)" : "var(--muted)",
                      }}>
                      {etiqueta}<span style={{ color: activa ? "var(--accent)" : "var(--muted2)", marginLeft: 5 }}>{cuenta}</span>
                    </button>
                  );
                })}
              </div>)}
              <button aria-pressed={agruparIdeas} onClick={() => cambiarAgruparIdeas(!agruparIdeas)}
                title="Junta bajo una marca las ideas que dicen casi lo mismo. Solo cambia cómo se ven: no borra ni fusiona nada."
                style={{
                  marginLeft: "auto", flexShrink: 0, padding: "2px 8px", borderRadius: 4, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap",
                  fontFamily: "'DM Sans', sans-serif",
                  background: agruparIdeas ? "rgba(200,169,110,0.12)" : "transparent",
                  border: `0.5px solid ${agruparIdeas ? "var(--accent)" : "var(--border2)"}`,
                  color: agruparIdeas ? "var(--accent)" : "var(--muted)",
                }}>{agruparIdeas ? "✓ " : ""}Agrupar parecidas</button>
            </div>
          )}
          {hayFiltroIdeas && !ideasError && filtradas.length > 0 && (
            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>
              {filtradas.length} de {ideas.length} ideas
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
            {ideasEstado === "cargando" && ideas.length === 0 && (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando ideas…</div>
            )}
            {/* Un fallo no es una lista vacía: decir «Sin ideas todavía» aquí sería mentir. */}
            {ideasError && (
              <div style={{ color: "var(--muted)", fontSize: 13, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span>No he podido cargar las ideas.</span>
                <button onClick={cargarIdeas} style={{
                  padding: "4px 12px", borderRadius: 6, fontSize: 12, cursor: "pointer",
                  background: "rgba(139,180,212,0.15)", border: "0.5px solid var(--accent2)",
                  color: "var(--accent2)", fontFamily: "'DM Sans', sans-serif",
                }}>Reintentar</button>
              </div>
            )}
            {ideasEstado === "ok" && ideas.length === 0 && !processing && (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin ideas todavía. ¡Graba una!</div>
            )}
            {processing && (
              <div style={{ color: "var(--accent)", fontSize: 13, padding: "8px 0", animation: "pulse 1.5s infinite" }}>
                Procesando audio...
              </div>
            )}
            {borrarIdeaError && (
              <div style={{ fontSize: 12, color: "#d4645a" }}>{borrarIdeaError}</div>
            )}
            {hayFiltroIdeas && ideas.length > 0 && filtradas.length === 0 && (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>
                Nada coincide{consultaIdeas ? ` con «${consultaIdeas}»` : ""}{etiquetaIdeas ? ` en ${etiquetaIdeas}` : ""}.{" "}
                <button onClick={quitarFiltros} style={enlace}>Quitar filtros</button>
              </div>
            )}
            {visibles.map(tarjetaIdea)}
            {entradas.length > IDEAS_VISIBLES && (
              <button onClick={() => setVerTodasIdeas(v => !v)} style={{ ...enlace, alignSelf: "flex-start", padding: "2px 0" }}>
                {verTodasIdeas ? "Ver menos" : `Ver ${entradas.length - visibles.length} más`}
              </button>
            )}
          </div>
          {/* Lo que se acaba de capturar se parece a algo ya guardado. Solo se avisa:
              juntar o borrar lo decide quien lo lee. */}
          {avisoRepetida && (
            <div style={{
              marginTop: 10, padding: "10px 12px", borderRadius: 8,
              background: "rgba(200,169,110,0.08)", border: "0.5px solid rgba(200,169,110,0.3)",
            }}>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 2 }}>
                Ya lo dijiste{fechaLarga(avisoRepetida.anterior.created_at, now) ? ` el ${fechaLarga(avisoRepetida.anterior.created_at, now)}` : ""}:
              </div>
              <div style={{ fontSize: 14, color: "var(--text)", marginBottom: 8 }}>«{avisoRepetida.anterior.key}»</div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button onClick={verYaLoDijiste} style={{
                  padding: "5px 12px", borderRadius: 6, fontSize: 12, cursor: "pointer",
                  background: "rgba(200,169,110,0.15)", border: "0.5px solid var(--accent)",
                  color: "var(--accent)", fontFamily: "'DM Sans', sans-serif",
                }}>Ver</button>
                <button onClick={() => setYaLoDijiste(null)} style={{
                  background: "none", border: "none", color: "var(--muted)", fontSize: 12,
                  cursor: "pointer", padding: "5px 4px", fontFamily: "'DM Sans', sans-serif",
                }}>Vale</button>
              </div>
            </div>
          )}
          {/* La nota traía una cita: se ofrece pasarla al calendario de un toque */}
          {eventoSugerido && (
            <div style={{
              marginTop: 10, padding: "10px 12px", borderRadius: 8,
              background: "rgba(139,180,212,0.08)", border: "0.5px solid rgba(139,180,212,0.3)",
            }}>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 2 }}>Esto parece una cita</div>
              <div style={{ fontSize: 14, color: "var(--text)", marginBottom: 8 }}>
                {eventoSugerido.titulo}
                <span style={{ color: "var(--accent2)", fontFamily: "'DM Mono', monospace", marginLeft: 6 }}>
                  {formatShortDate(eventoSugerido.fecha)}{eventoSugerido.hora ? ` · ${eventoSugerido.hora}` : ""}
                </span>
              </div>
              {sugerenciaEstado === "ok" ? (
                <div style={{ fontSize: 12, color: "var(--green)" }}>
                  ✓ Añadido a Outlook
                  <button onClick={() => { setEventoSugerido(null); setSugerenciaEstado(null); }} style={{
                    background: "none", border: "none", color: "var(--muted2)", fontSize: 11,
                    cursor: "pointer", marginLeft: 8, textDecoration: "underline", padding: 0,
                  }}>Cerrar</button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button onClick={crearEventoDesdeIdea} disabled={sugerenciaEstado === "creando"} style={{
                    padding: "5px 12px", borderRadius: 6, fontSize: 12, cursor: "pointer",
                    background: "rgba(139,180,212,0.15)", border: "0.5px solid var(--accent2)",
                    color: "var(--accent2)", fontFamily: "'DM Sans', sans-serif",
                  }}>{sugerenciaEstado === "creando" ? "Añadiendo…" : "Añadir al calendario"}</button>
                  <button onClick={() => { setEventoSugerido(null); setSugerenciaEstado(null); }} style={{
                    background: "none", border: "none", color: "var(--muted)", fontSize: 12,
                    cursor: "pointer", padding: "5px 4px", fontFamily: "'DM Sans', sans-serif",
                  }}>Ahora no</button>
                  {sugerenciaEstado === "error" && (
                    <span style={{ fontSize: 11, color: "#d4645a" }}>No se pudo crear</span>
                  )}
                </div>
              )}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button style={{ ...s.newIdeaBtn, flex: 1, marginTop: 0, ...(recording ? { borderColor: "#d4645a", color: "#d4645a" } : {}) }}
              onClick={recording ? stopRecording : startRecording} disabled={processing}>
              {processing ? "Procesando..." : recording ? "⏹ Parar grabación" : "● Grabar idea"}
            </button>
            <button style={{ ...s.newIdeaBtn, flex: 1, marginTop: 0 }}
              onClick={openTextIdea} disabled={processing || recording}>
              ✎ Escribir idea
            </button>
          </div>
          <AvisoEscritura texto={grabarError} />
        </div>
        );
      }
      case "noche": {
        // Lo que se enseña es lo que HAY, no lo que se hizo: por eso lo primero son los
        // borradores esperando y no un registro de actividad. Un parte que solo dice
        // «he trabajado» no sirve para nada a las ocho y media de la mañana.
        const parte = agruparParteNoche(parteNoche);
        return (
          <div style={cardStyle} data-card={id} key="noche">
            <div style={s.sectionLabel}>Anoche</div>
            {parteNoche === null ? (
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 6 }}>Cargando…</div>
            ) : parteNoche.error ? (
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 6 }}>
                No se ha podido consultar el parte.{" "}
                <span onClick={loadParteNoche} style={{ color: "var(--accent)", cursor: "pointer" }}>
                  Reintentar
                </span>
              </div>
            ) : !parte.total ? (
              // Una noche en blanco tiene que decir QUÉ se miró, no solo que no había
              // nada: si no, "no hubo nada que hacer" y "esto está roto" se leen igual,
              // y lo que se acaba creyendo es que no te escribe nadie.
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 6 }}>
                {parteNoche?.fecha ? fraseParteNoche(parteNoche) : "Todavía no hay ningún parte."}
              </div>
            ) : (
              <>
                <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 6 }}>
                  {fraseParteNoche(parteNoche)}
                </div>
                {parte.grupos.map(grupo => (
                  <div key={grupo.id} style={{ marginTop: 12 }}>
                    <div style={{ fontSize: 11, color: "var(--text-dim)", textTransform: "uppercase",
                      letterSpacing: 0.5, marginBottom: 6 }}>
                      {grupo.label}
                    </div>
                    {grupo.items.map(item => (
                      <div key={item.id} style={{ padding: "8px 0",
                        borderTop: "0.5px solid var(--border)",
                        opacity: item.estado === "pendiente" ? 1 : 0.5 }}>
                        <div style={{ fontSize: 13, color: "var(--text)" }}>{item.titulo}</div>
                        {item.datos?.de && (
                          <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 2 }}>
                            {item.datos.de}
                          </div>
                        )}
                        {item.datos?.borrador && (
                          <div style={{ fontSize: 11, color: "var(--accent)", marginTop: 4 }}>
                            ✎ Respuesta redactada, esperándote en Borradores
                          </div>
                        )}
                        {!item.datos?.borrador && item.datos?.no_responder && (
                          // Por qué este NO lleva borrador. Sin esto, un correo que la
                          // puerta frenó a propósito se lee igual que uno olvidado.
                          <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 4 }}>
                            {motivoNoResponder(item.datos.no_responder)}
                          </div>
                        )}
                        {item.enlace && (
                          <a href={item.enlace} target="_blank" rel="noreferrer"
                            style={{ fontSize: 11, color: "var(--accent)" }}>
                            Abrirlo
                          </a>
                        )}
                        {item.estado === "pendiente" ? (
                          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                            <button style={s.botonNoche}
                              onClick={() => decidirItemNoche(item.id, "aprobado")}>
                              Visto
                            </button>
                            <button style={s.botonNoche}
                              onClick={() => decidirItemNoche(item.id, "descartado")}>
                              Descartar
                            </button>
                          </div>
                        ) : (
                          <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 4 }}>
                            {item.estado === "aprobado" ? "Visto" : "Descartado"}
                          </div>
                        )}
                        {nocheError?.id === item.id && <AvisoEscritura texto={nocheError.texto} />}
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
            {parteNoche?.creado_at && (
              // La hora a la que corrió es la prueba de vida del turno, y la única que
              // sigue estando cuando no hay nada más que enseñar.
              <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 10 }}>
                Corrió a las {formatTime(parteNoche.creado_at)}
              </div>
            )}
          </div>
        );
      }
      case "alarmas": {
        const sonando = alarmaSonando(alarmas);
        return (
          <div style={cardStyle} data-card={id} key="alarmas">
            <div style={s.sectionLabel}>Alarmas</div>

            {/* Cuando una alarma está sonando, lo único que quieres de esta pantalla es
                callarla: el botón se come el widget y la lista se queda debajo. */}
            {sonando && (
              <div style={{ marginTop: 6, padding: 12, borderRadius: 8, background: "var(--surface)",
                border: "0.5px solid var(--accent)" }}>
                <div style={{ fontSize: 13, color: "var(--text)", marginBottom: 10 }}>
                  {sonando.etiqueta || "Es la hora"} — {alarmaEstadoTexto(sonando)}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => confirmarDespierto(sonando.id)}
                    style={{ flex: 1, padding: "10px 12px", background: "var(--accent)", border: "none",
                      borderRadius: 6, color: "#0e0f11", fontSize: 14, fontWeight: 600, cursor: "pointer",
                      fontFamily: "'DM Sans', sans-serif" }}>
                    Estoy despierto
                  </button>
                  {/* «5 min más»: solo mientras suena; una pospuesta ya está callada. */}
                  {sonando.estado !== "pospuesta" && (
                    <button onClick={() => posponerAlarma(sonando.id)}
                      style={{ padding: "10px 12px", background: "var(--surface2)",
                        border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)",
                        fontSize: 14, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                      5 min más
                    </button>
                  )}
                </div>
              </div>
            )}

            <AvisoEscritura texto={alarmaError} estilo={{ marginTop: 10 }} />

            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
              {alarmas === null && !alarmasError && (
                <div style={{ color: "var(--muted2)", fontSize: 13 }}>Cargando…</div>
              )}
              {alarmasError && (
                <div style={{ color: "var(--muted)", fontSize: 13 }}>
                  {alarmas === null ? "No se han podido consultar las alarmas."
                                    : "No se han podido actualizar: esto es lo último que se sabe."}{" "}
                  <span onClick={loadAlarmas} style={{ color: "var(--accent)", cursor: "pointer" }}>
                    Reintentar
                  </span>
                </div>
              )}
              {alarmas?.length === 0 && (
                <div style={{ color: "var(--muted)", fontSize: 13 }}>Ninguna puesta.</div>
              )}
              {alarmaDormir && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px",
                  borderRadius: 8, background: "var(--surface)",
                  border: `0.5px solid ${alarmaDormir.puesto ? "var(--accent)" : "var(--border2)"}` }}>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 12,
                    color: alarmaDormir.puesto ? "var(--text)" : "var(--muted2)" }}>
                    {alarmaDormirDiaTexto(alarmaDormir.dia, now, true)}{" "}
                    {alarmaDormir.puesto ? "duermes: no suena ninguna"
                      : alarmaDormir.alarmas === 1 ? "suena 1" : `suenan ${alarmaDormir.alarmas}`}
                  </div>
                  {alarmaDormir.puesto ? (
                    <span {...comoBoton(() => dejameDormir(true), { etiqueta: "Deshacer déjame dormir" })}
                      style={{ fontSize: 12, color: "var(--accent)", cursor: "pointer", flexShrink: 0 }}>
                      Deshacer
                    </span>
                  ) : (
                    <button onClick={() => dejameDormir(false)}
                      title="Se salta todo lo de ese día; las que se repiten vuelven la vez siguiente"
                      style={{ ...s.newIdeaBtn, width: "auto", marginTop: 0, flexShrink: 0, padding: "6px 10px" }}>
                      😴 Déjame dormir
                    </button>
                  )}
                </div>
              )}
              {alarmas?.map(a => (
                <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {/* Toda la fila abre la edición: el lápiz es la pista, no el único
                      sitio donde se puede pinchar. */}
                  <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => editarAlarma(a)}>
                    <div style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: alarmaForm.editando === a.id ? "var(--accent)" : "var(--text)" }}>
                      {alarmaCuandoTexto(a)}{a.etiqueta ? ` · ${a.etiqueta}` : ""}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--muted2)" }}>
                      {alarmaForm.editando === a.id ? "editándola abajo" : alarmaEstadoTexto(a)}
                    </div>
                  </div>
                  <span title="Editar" style={TOQUE_ALARMA}
                    {...comoBoton(() => editarAlarma(a), { etiqueta: "Editar alarma" })}>✎</span>
                  {/* Dos toques, como el borrado de ideas: el primero arma «¿Quitar?» y el
                      segundo quita. Antes era un ✕ de 12 px que quitaba al primer roce. */}
                  {borrandoAlarma === a.id ? (
                    <span title="Quitar" style={{ ...TOQUE_ALARMA, color: "#d4645a", fontSize: 12, whiteSpace: "nowrap" }}
                      {...comoBoton(e => { e.stopPropagation(); setBorrandoAlarma(null); borrarAlarma(a.id); },
                                    { etiqueta: "Confirmar quitar alarma" })}>¿Quitar?</span>
                  ) : (
                    <span title="Quitar" style={TOQUE_ALARMA}
                      {...comoBoton(e => { e.stopPropagation(); setBorrandoAlarma(a.id); }, { etiqueta: "Quitar alarma" })}>✕</span>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12, paddingTop: 10,
              borderTop: "0.5px solid var(--border2)" }}>
              {/* Con días marcados la fecha no pinta nada (la primera vez la calcula el
                  backend), así que desaparece en vez de quedarse pidiendo un dato que
                  ya no se manda. */}
              {alarmaForm.repetir.length === 0 && (
                <div style={{ flex: "1 1 120px", minWidth: 0 }}>
                  <DateInput value={alarmaForm.fecha}
                    onChange={v => setAlarmaForm(f => ({ ...f, fecha: v }))} />
                </div>
              )}
              {/* Los campos propios del proyecto, no `<input type="date|time">`: el del
                  navegador pinta AM/PM y mm/dd/aaaa en cuanto el navegador va en inglés,
                  y el `lang` de la página no siempre le convence (Firefox lo ignora del
                  todo). Aquí la hora es 24h porque la escribimos nosotros. */}
              <div style={{ flex: "0 1 92px", minWidth: 0, display: "flex" }}>
                <TimeInput value={alarmaForm.hora}
                  onChange={v => setAlarmaForm(f => ({ ...f, hora: v }))} />
              </div>
              <input type="text" placeholder="Para qué (opcional)" value={alarmaForm.etiqueta}
                onChange={e => setAlarmaForm(f => ({ ...f, etiqueta: e.target.value }))}
                style={{ ...INPUT_STYLE, flex: "1 1 120px", minWidth: 0 }} />
            </div>

            {/* El botón en su propia línea: con los tres campos arriba, en la misma se
                partía a un renglón suelto en cuanto la columna se estrechaba. */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
              <button onClick={guardarAlarma} disabled={!alarmaListaParaPonerse(alarmaForm)}
                style={{ ...s.newIdeaBtn, marginTop: 0, flex: 1 }}>
                {alarmaForm.editando ? "Guardar" : "Poner"}
              </button>
              {alarmaForm.editando && (
                <span {...comoBoton(() => setAlarmaForm(ALARMA_FORM_VACIO))}
                  style={{ fontSize: 12, color: "var(--muted2)", cursor: "pointer", flexShrink: 0 }}>
                  Cancelar
                </span>
              )}
            </div>
            {alarmaForm.error && (
              <div style={{ fontSize: 12, color: "#d4645a", marginTop: 6 }}>{alarmaForm.error}</div>
            )}

            {/* Marcar un día convierte la alarma en semanal. Se pintan siempre, también
                sin marcar: si la repetición se escondiera detrás de un interruptor, la
                mitad de las veces se pondría una alarma suelta sin saber que se podía. */}
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", marginTop: 8 }}>
              {["L", "M", "X", "J", "V", "S", "D"].map((letra, i) => {
                const dia    = i + 1;
                const puesto = alarmaForm.repetir.includes(dia);
                return (
                  <span key={dia} title={DIAS_SEMANA[i]}
                    {...comoBoton(() => setAlarmaForm(f => ({ ...f,
                      repetir: puesto ? f.repetir.filter(d => d !== dia)
                                      : [...f.repetir, dia].sort((a, b) => a - b) })),
                      { etiqueta: DIAS_SEMANA[i], pulsado: puesto })}
                    style={{ width: 24, height: 24, lineHeight: "24px", textAlign: "center",
                      borderRadius: "50%", fontSize: 11, cursor: "pointer", userSelect: "none",
                      background: puesto ? "var(--accent)" : "var(--surface)",
                      color: puesto ? "#0e0f11" : "var(--muted2)",
                      border: `0.5px solid ${puesto ? "var(--accent)" : "var(--border2)"}` }}>
                    {letra}
                  </span>
                );
              })}
              <span style={{ fontSize: 11, color: "var(--muted2)", marginLeft: 4 }}>
                {alarmaRepeticionTexto(alarmaForm.repetir) || "una sola vez"}
              </span>
            </div>
            {/* Lo que hace distinta a esta alarma de la del móvil, dicho donde se pone. */}
            <div style={{ fontSize: 11, color: "var(--muted2)", marginTop: 8 }}>
              {alarmaForm.editando
                ? "Al guardar se vuelve a armar desde cero (si estaba sonando, se calla)."
                : `Es un respaldo: si no confirmas, a los ${alarmaEspera} minutos te despierta la casa.`}
            </div>
          </div>
        );
      }

      case "casa": {
        const d          = casa.datos;
        const conocido   = !!d?.catalogo?.conocido;
        const entidades  = d?.entidades || [];
        const porId      = Object.fromEntries(entidades.map(e => [e.id, e]));
        const ahoraMs    = casaAhoraMs;
        const ordenes    = ordenVigentePorEntidad(d?.ordenes);
        const favoritos  = favoritosEfectivos(casaFavoritos, d?.sugeridas, entidades);
        const escenas    = escenasYScripts(entidades);
        const fuente     = textoFuenteCasa(d);
        const confirmar  = casaConfirmar && porId[casaConfirmar.entidad] ? casaConfirmar : null;
        const botonCabecera = {
          padding: "2px 8px", borderRadius: 5, fontSize: 11, textTransform: "none",
          letterSpacing: 0, border: "0.5px solid var(--border2)", background: "transparent",
          color: "var(--muted)", cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
        };
        // En edición, sin buscar nada: primero lo que ya está puesto, para poder quitarlo.
        const listaEdicion = casaBusca.trim()
          ? filtrarCatalogo(entidades, casaBusca)
          : [...favoritos.map(id => porId[id]).filter(Boolean),
             ...filtrarCatalogo(entidades.filter(e => !favoritos.includes(e.id)), "", 50)];
        return (
          <div style={cardStyle} data-card={id} key="casa">
            <div style={{ ...s.sectionLabel, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span>Casa</span>
              {conocido && (
                <button onClick={() => { setCasaEditando(e => !e); setCasaBusca(""); }} style={botonCabecera}>
                  {casaEditando ? "Hecho" : "Editar"}
                </button>
              )}
            </div>

            {casa.estado === FUENTE_CARGANDO && (
              <div style={{ color: "var(--muted2)", fontSize: 13 }}>Cargando…</div>
            )}
            {casa.estado === FUENTE_ERROR && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--muted)" }}>
                <span>No se pudo leer la casa.</span>
                {/* Nombre propio: con Ideas también caída habría dos «Reintentar» iguales
                    y un lector de pantalla no sabría cuál es cuál. */}
                <button onClick={() => { setCasa({ estado: FUENTE_CARGANDO, datos: null }); loadCasa(); }}
                  aria-label="Reintentar leer la casa"
                  style={botonCabecera}>Reintentar</button>
              </div>
            )}

            {d && (
              <>
                {/* Dónde estás y de dónde sale lo que se ve: en directo de Home Assistant o
                    del catálogo, que llega cada hora, y un «encendida» de hace dos no es un
                    dato de ahora. Si HA debería contestar y no lo hace, se dice. */}
                <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5, marginBottom: 10 }}>
                  {textoPresencia(d.presencia)}
                  {fuente.texto && (
                    <span style={{ color: fuente.aviso ? "var(--accent)" : "var(--muted2)" }}>
                      {` · ${fuente.texto}`}
                    </span>
                  )}
                </div>

                {!conocido && (
                  <div style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>
                    Home Assistant todavía no ha mandado el catálogo de la casa. Llega al arrancar HA y cada hora.
                  </div>
                )}

                {/* La confirmación va dentro del widget y no en un window.confirm: en la PWA
                    el diálogo del sistema tapa la pantalla entera por una persiana. */}
                {confirmar && (
                  <div style={{ padding: 12, borderRadius: 8, background: "var(--surface2)",
                    border: "0.5px solid var(--accent)", marginBottom: 10 }}>
                    <div style={{ fontSize: 13, color: "var(--text)", marginBottom: 10 }}>
                      ¿{confirmar.etiqueta} {porId[confirmar.entidad].nombre}?
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <button onClick={() => { const c = confirmar; setCasaConfirmar(null); ordenarCasa(c.entidad, c.accion, true); }}
                        style={{ flex: "1 1 90px", minWidth: 0, padding: "8px 10px", background: "var(--accent)", border: "none",
                          borderRadius: 6, color: "#0e0f11", fontSize: 13, fontWeight: 600, cursor: "pointer",
                          fontFamily: "'DM Sans', sans-serif" }}>
                        Sí, {confirmar.etiqueta.toLowerCase()}
                      </button>
                      <button onClick={() => setCasaConfirmar(null)}
                        style={{ flex: "1 1 90px", minWidth: 0, padding: "8px 10px", background: "transparent",
                          border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--muted)",
                          fontSize: 13, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                {conocido && !casaEditando && escenas.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                    {escenas.map(e => {
                      const enviando = casaPedidos[e.id]?.id === null;
                      const aviso    = casaAvisos[e.id];
                      return (
                        <button key={e.id} disabled={enviando} title={e.nombre}
                          onClick={() => ordenarCasa(e.id, "activar")}
                          style={{ flex: "1 1 120px", minWidth: 0, padding: "8px 10px", borderRadius: 8,
                            background: "var(--surface2)", fontFamily: "'DM Sans', sans-serif", fontSize: 12,
                            border: `0.5px solid ${aviso?.tipo === "ok" ? "var(--green)" : "var(--border2)"}`,
                            color: aviso ? (aviso.tipo === "ok" ? "var(--green)"
                              : aviso.tipo === "aviso" ? "var(--accent)" : "#d4645a") : "var(--text)",
                            cursor: enviando ? "default" : "pointer",
                            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {enviando ? "…" : aviso ? aviso.texto : `${iconoDominio(dominioDe(e))} ${e.nombre}`}
                        </button>
                      );
                    })}
                  </div>
                )}

                {conocido && !casaEditando && favoritos.length === 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--muted)" }}>
                    <span>Elige qué quieres tener a mano</span>
                    <button onClick={() => setCasaEditando(true)} style={botonCabecera}>Editar</button>
                  </div>
                )}

                {conocido && !casaEditando && favoritos.length > 0 && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 8 }}>
                    {favoritos.map(fid => {
                      const e = porId[fid];
                      const dominio = dominioDe(e);
                      const orden = ordenEfectiva(ordenes[fid], casaPedidos[fid], ahoraMs);
                      const { estadoVisto, fase, texto } = estadoFicha(e, orden, ahoraMs);
                      const accion  = accionAlTocar(e, estadoVisto);
                      const activo  = estadoActivo(estadoVisto);
                      const apagado = !accion;
                      const aviso   = casaAvisos[fid];
                      return (
                        <button key={fid} onClick={() => tocarFichaCasa(e, estadoVisto)}
                          disabled={apagado} title={accion ? `${accion.etiqueta} ${e.nombre}` : e.nombre}
                          style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 3,
                            minWidth: 0, padding: "10px 10px 8px", borderRadius: 8, textAlign: "left",
                            fontFamily: "'DM Sans', sans-serif", color: "var(--text)",
                            background: activo ? "rgba(200,169,110,0.12)" : "var(--surface2)",
                            border: `0.5px solid ${activo ? "var(--accent)" : "var(--border2)"}`,
                            opacity: apagado ? 0.45 : 1, cursor: apagado ? "default" : "pointer" }}>
                          <span style={{ fontSize: 18, lineHeight: 1, filter: activo ? "none" : "grayscale(0.6)" }}>
                            {iconoDominio(dominio)}
                          </span>
                          <span style={{ fontSize: 13, width: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {e.nombre}
                          </span>
                          <span style={{ fontSize: 11, color: activo ? "var(--accent)" : "var(--muted2)" }}>
                            {textoEstado(dominio, estadoVisto) || " "}
                          </span>
                          {(aviso || texto) && (
                            <span style={{ fontSize: 10.5, lineHeight: 1.3, width: "100%",
                              color: aviso?.tipo === "error" || (!aviso && tonoFase(fase) === "error") ? "#d4645a"
                                : aviso?.tipo === "ok" ? "var(--green)"
                                : aviso?.tipo === "aviso" || (!aviso && tonoFase(fase) === "aviso") ? "var(--accent)"
                                : "var(--muted)" }}>
                              {aviso ? aviso.texto : texto}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {conocido && casaEditando && (
                  <div>
                    <input type="text" placeholder="Buscar dispositivo…" value={casaBusca}
                      onChange={ev => setCasaBusca(ev.target.value)}
                      style={{ ...INPUT_STYLE, width: "100%", marginBottom: 8 }} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 280, overflowY: "auto" }}>
                      {listaEdicion.length === 0 && (
                        <div style={{ color: "var(--muted)", fontSize: 13, padding: "6px 0" }}>Nada coincide.</div>
                      )}
                      {listaEdicion.map(e => {
                        const puesto = favoritos.includes(e.id);
                        return (
                          // Casilla propia y no un <input type="checkbox">: el reset global
                          // (`-webkit-appearance: none`) la deja invisible en Safari.
                          <button key={e.id} role="checkbox" aria-checked={puesto}
                            onClick={() => alternarFavoritoCasa(e.id, favoritos)}
                            style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 2px",
                              fontSize: 13, cursor: "pointer", minWidth: 0, width: "100%", textAlign: "left",
                              background: "transparent", border: "none", color: "var(--text)",
                              fontFamily: "'DM Sans', sans-serif" }}>
                            <span style={{ width: 16, height: 16, lineHeight: "16px", flexShrink: 0, borderRadius: 4,
                              textAlign: "center", fontSize: 11, color: "#0e0f11",
                              background: puesto ? "var(--accent)" : "transparent",
                              border: `0.5px solid ${puesto ? "var(--accent)" : "var(--border2)"}` }}>
                              {puesto ? "✓" : ""}
                            </span>
                            <span style={{ flexShrink: 0 }}>{iconoDominio(dominioDe(e))}</span>
                            {/* El nombre puede partirse: aquí es lo único que hay que leer, y
                                en una columna estrecha cortado con «…» no se distingue una luz
                                de otra. */}
                            <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", lineHeight: 1.3,
                              color: puesto ? "var(--text)" : "var(--muted)" }}>
                              {e.nombre}
                              {e.solo_lectura && <span style={{ fontSize: 11, color: "var(--muted2)" }}> · solo mirar</span>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <button onClick={() => { setCasaFavoritos(null); guardarFavoritosCasa(null); }}
                      style={{ ...s.newIdeaBtn, marginTop: 10, fontSize: 12 }}>
                      Volver a los sugeridos
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        );
      }

      case "clothing": {
        const totals       = clothingTotals(clothing);
        const totalEntries = Object.entries(totals);
        return (
          <div style={cardStyle} data-card={id} key="clothing">
            <div style={s.sectionLabel}>Conteo ropa</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
              {clothing.length === 0 && !showClothingForm && (
                <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin prendas todavía. ¡Añade la primera!</div>
              )}
              {clothing.map(item => (
                <div key={item.id} style={{ ...s.ideaCard, cursor: "default", display: "flex", alignItems: "center", gap: 12 }}>
                  {item.photo ? (
                    <img src={item.photo} alt={item.name || "Prenda"} onClick={() => setClothingZoom(item.photo)}
                      style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 6, flexShrink: 0, cursor: "zoom-in", border: "0.5px solid var(--border2)" }} />
                  ) : (
                    <div style={{ width: 44, height: 44, borderRadius: 6, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--surface)", border: "0.5px solid var(--border2)", fontSize: 20 }}>👕</div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500, color: item.name ? "var(--text)" : "var(--muted2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.name || "Sin nombre"}
                    </div>
                    <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 13, color: "var(--accent)", marginTop: 2 }}>
                      {formatMoney(item.price, item.currency)}
                    </div>
                  </div>
                  <span style={{ fontSize: 12, color: "var(--muted2)", cursor: "pointer", padding: "0 4px", flexShrink: 0 }}
                    onClick={() => deleteClothing(item.id)}>✕</span>
                </div>
              ))}
            </div>

            {totalEntries.length > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 12, paddingTop: 12, borderTop: "0.5px solid var(--border2)" }}>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>
                  {clothing.length} {clothing.length === 1 ? "prenda" : "prendas"}
                </span>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  {totalEntries.map(([cur, sum]) => (
                    <span key={cur} style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text)" }}>
                      {formatMoney(sum, cur)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {showClothingForm ? (
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <input style={INPUT_STYLE} placeholder="Nombre (opcional)" value={clothingName}
                  onChange={e => setClothingName(e.target.value)} />
                <div style={{ display: "flex", gap: 8 }}>
                  <input style={{ ...INPUT_STYLE, flex: 1 }} type="text" inputMode="decimal" placeholder="Precio"
                    value={clothingPrice} onChange={e => setClothingPrice(e.target.value)} />
                  <div style={{ display: "flex", gap: 4 }}>
                    {Object.entries(CLOTHING_CURRENCIES).map(([code, sym]) => (
                      <button key={code} type="button"
                        style={{ ...s.newIdeaBtn, marginTop: 0, padding: "0 12px", minWidth: 40,
                          ...(clothingCurrency === code ? { borderStyle: "solid", borderColor: "var(--accent)", color: "var(--accent)" } : {}) }}
                        onClick={() => setClothingCurrency(code)}>
                        {sym}
                      </button>
                    ))}
                  </div>
                </div>
                <label style={{ ...s.newIdeaBtn, marginTop: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, cursor: "pointer" }}>
                  {clothingPhoto ? "✓ Foto añadida" : "📷 Añadir foto (opcional)"}
                  <input type="file" accept="image/*" style={{ display: "none" }}
                    onChange={e => onClothingPhoto(e.target.files?.[0])} />
                </label>
                {clothingPhoto && (
                  <img src={clothingPhoto} alt="Vista previa" style={{ width: "100%", maxHeight: 160, objectFit: "contain", borderRadius: 8, background: "var(--surface)" }} />
                )}
                {clothingError && (
                  <div style={{ fontSize: 12, color: "#d4645a", lineHeight: 1.4 }}>{clothingError}</div>
                )}
                <div style={{ display: "flex", gap: 8 }}>
                  <button style={{ ...s.newIdeaBtn, flex: 1, marginTop: 0 }}
                    onClick={closeClothingForm}>
                    Cancelar
                  </button>
                  <button style={{ ...s.newIdeaBtn, flex: 1, marginTop: 0,
                    ...(String(clothingPrice).trim() ? { borderStyle: "solid", borderColor: "var(--accent)", color: "var(--accent)" } : {}) }}
                    onClick={addClothing} disabled={!String(clothingPrice).trim() || clothingSaving}>
                    {clothingSaving ? "Guardando..." : "Añadir"}
                  </button>
                </div>
              </div>
            ) : (
              <button style={s.newIdeaBtn} onClick={() => { setClothingError(null); setShowClothingForm(true); }}>
                + Añadir prenda
              </button>
            )}
          </div>
        );
      }
      case "libros": {
        const grupos     = agruparLibros(libros);
        const hoyLibros  = isoHoy();
        const esteAnio   = terminadosEnAnio(libros, Number(hoyLibros.slice(0, 4)));
        const secciones  = [
          ["Leyendo", grupos.leyendo], ["Pendientes", grupos.pendientes], ["Leídos", grupos.terminados],
        ].filter(([, l]) => l.length > 0);
        const miniBtn = { background: "none", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--accent)", fontSize: 11, padding: "3px 8px", cursor: "pointer", flexShrink: 0 };
        return (
          <div style={cardStyle} data-card={id} key="libros">
            <div style={s.sectionLabel}>Libros</div>
            {librosEstado === "error" && (
              <div style={{ color: "var(--muted)", fontSize: 13, marginTop: 4 }}>No se han podido cargar los libros.</div>
            )}
            {librosEstado === "ok" && libros.length === 0 && !showLibroForm && (
              <div style={{ color: "var(--muted)", fontSize: 13, marginTop: 4 }}>Sin libros todavía. ¡Apunta el primero!</div>
            )}
            {secciones.map(([titulo, lista]) => (
              <div key={titulo} style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                <div style={{ fontSize: 11, color: "var(--muted2)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{titulo}</div>
                {lista.map(libro => {
                  const dur = textoDuracion(libro, hoyLibros);
                  return (
                    <div key={libro.id} style={{ ...s.ideaCard, cursor: "default" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        {libro.portada ? (
                          <img src={libro.portada} alt="" loading="lazy"
                            style={{ width: 36, height: 52, objectFit: "cover", borderRadius: 4, flexShrink: 0, border: "0.5px solid var(--border2)" }} />
                        ) : (
                          <div style={{ width: 36, height: 52, borderRadius: 4, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--surface)", border: "0.5px solid var(--border2)", fontSize: 18 }}>📖</div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 14, fontWeight: 500, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{libro.titulo}</div>
                          {libro.autor && <div style={{ fontSize: 12, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{libro.autor}</div>}
                          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", marginTop: 2, cursor: "pointer" }}
                            onClick={() => setLibroEditando(libroEditando === libro.id ? null : libro.id)}>
                            {libro.empezado ? `${fechaLibro(libro.empezado)}${libro.terminado ? ` → ${fechaLibro(libro.terminado)}` : " → …"}` : "Sin empezar"}
                            {dur && ` · ${dur}`}
                          </div>
                        </div>
                        {!libro.empezado && (
                          <button style={miniBtn} onClick={() => fechasLibro(libro.id, { empezado: hoyLibros })}>Empezar</button>
                        )}
                        {libro.empezado && !libro.terminado && (
                          <button style={miniBtn} onClick={() => fechasLibro(libro.id, { terminado: hoyLibros })}>Terminado</button>
                        )}
                        <span style={{ fontSize: 12, color: "var(--muted2)", cursor: "pointer", padding: "0 4px", flexShrink: 0 }}
                          onClick={() => deleteLibro(libro.id)}>✕</span>
                      </div>
                      {libroEditando === libro.id && (
                        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                          <label style={{ fontSize: 11, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 130 }}>
                            Empezado
                            <input style={INPUT_STYLE} type="date" value={libro.empezado || ""}
                              onChange={e => fechasLibro(libro.id, { empezado: e.target.value || null })} />
                          </label>
                          <label style={{ fontSize: 11, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 130 }}>
                            Terminado
                            <input style={INPUT_STYLE} type="date" value={libro.terminado || ""} min={libro.empezado || undefined}
                              onChange={e => fechasLibro(libro.id, { terminado: e.target.value || null })} />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}

            {esteAnio > 0 && (
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 12, paddingTop: 12, borderTop: "0.5px solid var(--border2)" }}>
                {esteAnio} {esteAnio === 1 ? "libro leído" : "libros leídos"} este año
              </div>
            )}

            {showLibroForm ? (
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ position: "relative" }}>
                  <input style={INPUT_STYLE} placeholder="Título del libro" value={libroTitulo} autoComplete="off"
                    onChange={e => { setLibroTitulo(e.target.value); setLibroPortada(null); }} />
                  {libroSugerencias.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", marginTop: 4, background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 8, overflow: "hidden" }}>
                      {libroSugerencias.map((sug, i) => (
                        <button key={`${sug.titulo}-${sug.autor}-${i}`} type="button"
                          onClick={() => elegirSugerenciaLibro(sug)}
                          style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, textAlign: "left", background: "none", border: "none", borderTop: i ? "0.5px solid var(--border)" : "none", padding: "8px 12px", cursor: "pointer", color: "var(--text)", fontFamily: "'DM Sans', sans-serif" }}>
                          <span style={{ fontSize: 13 }}>{sug.titulo}</span>
                          <span style={{ fontSize: 11, color: "var(--muted)" }}>
                            {[sug.autor, sug.anio, sug.origen === "mis_libros" ? "ya apuntado" : null].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input style={INPUT_STYLE} placeholder="Autor (opcional)" value={libroAutor}
                  onChange={e => setLibroAutor(e.target.value)} />
                <div style={{ display: "flex", gap: 4 }}>
                  {[["leyendo", "Leyendo"], ["terminado", "Terminado"], ["pendiente", "Pendiente"]].map(([val, txt]) => (
                    <button key={val} type="button"
                      style={{ ...s.newIdeaBtn, marginTop: 0, flex: 1, padding: "8px 4px",
                        ...(libroEstadoNuevo === val ? { borderStyle: "solid", borderColor: "var(--accent)", color: "var(--accent)" } : {}) }}
                      onClick={() => setLibroEstadoNuevo(val)}>
                      {txt}
                    </button>
                  ))}
                </div>
                {libroEstadoNuevo !== "pendiente" && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <label style={{ fontSize: 11, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 130 }}>
                      Empezado
                      <input style={INPUT_STYLE} type="date" value={libroEmpezado} onChange={e => setLibroEmpezado(e.target.value)} />
                    </label>
                    {libroEstadoNuevo === "terminado" && (
                      <label style={{ fontSize: 11, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 130 }}>
                        Terminado
                        <input style={INPUT_STYLE} type="date" value={libroTerminado} min={libroEmpezado || undefined}
                          onChange={e => setLibroTerminado(e.target.value)} />
                      </label>
                    )}
                  </div>
                )}
                {libroError && <div style={{ fontSize: 12, color: "#d4645a", lineHeight: 1.4 }}>{libroError}</div>}
                <div style={{ display: "flex", gap: 8 }}>
                  <button style={{ ...s.newIdeaBtn, flex: 1, marginTop: 0 }} onClick={cerrarLibroForm}>Cancelar</button>
                  <button style={{ ...s.newIdeaBtn, flex: 1, marginTop: 0,
                    ...(libroTitulo.trim() ? { borderStyle: "solid", borderColor: "var(--accent)", color: "var(--accent)" } : {}) }}
                    onClick={addLibro} disabled={!libroTitulo.trim() || libroSaving}>
                    {libroSaving ? "Guardando..." : "Añadir"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {libroError && <div style={{ fontSize: 12, color: "#d4645a", marginTop: 8 }}>{libroError}</div>}
                <button style={s.newIdeaBtn} onClick={() => { setLibroError(null); setShowLibroForm(true); }}>
                  + Añadir libro
                </button>
              </>
            )}
          </div>
        );
      }
      case "acciones_pc": return (
        <div style={cardStyle} data-card={id} key="acciones_pc">
          <div style={s.sectionLabel}>Streaming PC</div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4, marginBottom: 12, lineHeight: 1.5 }}>
            Enciende el PC y abre Apollo para conectar con Artemis desde el móvil.
          </div>
          <button
            style={{ ...s.newIdeaBtn, width: "100%", marginTop: 0 }}
            onClick={abrirStreaming}
          >
            🎮 Abrir streaming
          </button>
          {/* Apagar / suspender: los ejecuta caja (o HA, de respaldo) por SSH; el agente es efímero */}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button
              style={{ ...s.newIdeaBtn, flex: 1, marginTop: 0, fontSize: 12 }}
              onClick={() => pcPowerAction("suspend")}
              disabled={pcPower === "suspending" || pcPower === "shutting"}
            >
              ⏸ Suspender
            </button>
            <button
              style={{
                ...s.newIdeaBtn, flex: 1, marginTop: 0, fontSize: 12,
                ...(confirmShutdown ? { borderColor: "#d4645a", color: "#d4645a" } : {}),
              }}
              onClick={() => confirmShutdown ? pcPowerAction("shutdown") : setConfirmShutdown(true)}
              disabled={pcPower === "suspending" || pcPower === "shutting"}
            >
              {confirmShutdown ? "¿Seguro? Apagar" : "⏻ Apagar"}
            </button>
          </div>
          {pcPower && (
            <div style={{
              fontSize: 11, marginTop: 8, textAlign: "center",
              color: pcPower === "error" ? "#d4645a" : "var(--muted)",
            }}>
              {pcPower === "suspending" ? "Enviando suspensión..."
                : pcPower === "shutting" ? "Enviando apagado..."
                : pcPower === "suspend_sent" ? `Suspensión enviada — la ejecutará ${pcPowerMotor === "caja" ? "caja" : "Home Assistant"}`
                : pcPower === "shutdown_sent" ? `Apagado enviado — lo ejecutará ${pcPowerMotor === "caja" ? "caja" : "Home Assistant"}`
                : "No se pudo enviar la orden"}
            </div>
          )}
        </div>
      );
      case "weather": {
        if (!weather) {
          // Sin dato: o todavía no ha llegado (la geolocalización va antes) o no contestó.
          // Son cosas distintas y la segunda se reintenta.
          return (
            <div style={cardStyle} data-card={id} key="weather">
              <div style={s.sectionLabel}>Clima</div>
              {weatherFallo ? (
                <FalloLectura texto="No se ha podido consultar el clima." que="el clima"
                  onReintentar={() => setWeatherIntento(n => n + 1)} estilo={{ marginTop: 4 }} />
              ) : (
                <div style={{ color: "var(--muted2)", fontSize: 13, marginTop: 4 }}>Cargando el clima…</div>
              )}
            </div>
          );
        }
        const { emoji, label } = weatherFromCode(weather.code);
        const stats = [];
        if (weather.feels_like != null) stats.push(["Sensación", `${weather.feels_like}°`]);
        if (weather.humidity   != null) stats.push(["Humedad", `${weather.humidity}%`]);
        if (weather.wind       != null) stats.push(["Viento", `${weather.wind} km/h`]);
        const hoyProb = weather.daily?.[0]?.precip_prob;
        if (hoyProb != null) stats.push(["Lluvia", `${hoyProb}%`]);
        return (
          <div style={{ ...cardStyle, cursor: "pointer" }} data-card={id} key="weather"
               onClick={() => setWeatherExpanded(v => !v)}
               title={weatherExpanded ? "Contraer" : "Ver más"}>
            <div style={s.sectionLabel}>Clima</div>
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 6 }}>
              <span style={{ fontSize: 40, lineHeight: 1 }}>{emoji}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 28, color: "var(--text)", lineHeight: 1 }}>
                  {weather.temp}°
                </div>
                <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 2 }}>{label}</div>
              </div>
              <div style={{ textAlign: "right", fontSize: 13, color: "var(--muted)" }}>
                <div>máx <span style={{ color: "var(--text)" }}>{weather.temp_max}°</span></div>
                <div>mín <span style={{ color: "var(--text)" }}>{weather.temp_min}°</span></div>
              </div>
              <span style={{ fontSize: 11, color: "var(--muted2)", flexShrink: 0,
                transform: weatherExpanded ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.2s" }}>▶</span>
            </div>

            {weatherExpanded && (
              <>
                {stats.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: 14, paddingTop: 14, borderTop: "0.5px solid var(--border2)" }}>
                    {stats.map(([k, v]) => (
                      <div key={k} style={{ fontSize: 12, color: "var(--muted)" }}>
                        {k} <span style={{ color: "var(--text)" }}>{v}</span>
                      </div>
                    ))}
                  </div>
                )}
                {weather.daily?.length > 1 && (
                  <div style={{ display: "flex", gap: 10, marginTop: 14, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
                    {weather.daily.map((d, i) => {
                      const w = weatherFromCode(d.code);
                      return (
                        <div key={d.date} style={{ flexShrink: 0, textAlign: "center", minWidth: 46 }}>
                          <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>{i === 0 ? "Hoy" : weekdayShort(d.date)}</div>
                          <div style={{ fontSize: 22, lineHeight: 1 }}>{w.emoji}</div>
                          <div style={{ fontSize: 12, color: "var(--text)", marginTop: 4 }}>{d.max}°</div>
                          <div style={{ fontSize: 11, color: "var(--muted2)" }}>{d.min}°</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        );
      }
      case "health_wellness": {
        // Derivado una sola vez por cambio de datos, no por render (ver datosSalud).
        const {
          avgAe,
          avgCardioRec,
          avgDaylight,
          avgExercise,
          avgFlights,
          avgHrv,
          avgHrvPrev,
          avgResp,
          avgRhr,
          avgSleep,
          avgStand,
          avgSteps,
          avgWalkHr,
          baselines,
          bodyFatDelta,
          currentBodyFat,
          currentLean,
          currentWeight,
          daysSinceWorkout,
          expectedByNow,
          last7Sleep,
          lastVo2,
          leanDelta,
          targetBodyFat,
          targetWeight,
          todayAe,
          todayDaylight,
          todayExercise,
          todayFlights,
          todayHrv,
          todayHrvMedia,
          todayResp,
          todayRhr,
          todaySleep,
          todayStand,
          todaySteps,
          todayWalkHr,
          todayWorkoutCount,
          wWeightRaw,
          weekWorkoutCount,
          weightDelta,
          weightDeltaDias,
          weightToGoal,
        } = datosSalud;

        const isDaily = wellnessView === "daily";

        // ── valores según vista ──
        const sleepVal    = isDaily ? todaySleep    : avgSleep;
        const stepsVal    = isDaily ? todaySteps    : avgSteps;
        const hrvVal      = isDaily ? todayHrv      : avgHrv;
        // Lo que PUNTÚA: la media de tres días en la vista diaria (misma vara que la
        // referencia de siete), la media semanal en la semanal, que ya lo está.
        const hrvScoreVal = isDaily ? (todayHrvMedia?.valor ?? null) : avgHrv;
        const hrvScoreN   = isDaily ? (todayHrvMedia?.n ?? 1) : 1;
        const rhrVal      = isDaily ? todayRhr      : avgRhr;
        const aeVal       = isDaily ? todayAe       : avgAe;
        const exerciseVal = isDaily ? todayExercise : avgExercise;
        const standVal    = isDaily ? todayStand    : avgStand;
        const flightsVal  = isDaily ? todayFlights  : avgFlights;
        const walkHrVal   = isDaily ? todayWalkHr   : avgWalkHr;
        const daylightVal = isDaily ? todayDaylight : avgDaylight;
        const respVal     = isDaily ? todayResp     : avgResp;
        const workVal     = isDaily ? todayWorkoutCount : weekWorkoutCount;

        // ── puntuación ──
        // Todos los umbrales viven en wellnessBreakdown (helpers), fuera del render.
        // El desglose es la única fuente de verdad y el total sale de sumarlo, así que
        // no se puede volver a sumar un componente sin que aparezca en el detalle.
        // Lo que este aparato no mide sale ANTES de sumar (`desgloseMedible`): antes solo
        // se escondía del tooltip y seguía puntuando con su último valor conocido.
        const breakdown = desgloseMedible(wellnessBreakdown({
          isDaily, expectedByNow,
          sleep:        sleepVal,
          work:         workVal,
          exercise:     exerciseVal,
          steps:        stepsVal,
          activeEnergy: aeVal,
          stand:        standVal,
          flights:      flightsVal,
          hrv:          hrvScoreVal,
          hrvN:         hrvScoreN,
          hrvPrev:      avgHrvPrev,
          rhr:          rhrVal,
          cardioRec:    avgCardioRec,
          vo2:          lastVo2,
          walkHr:       walkHrVal,
          bodyFat:      currentBodyFat,
          daylight:     daylightVal,
          resp:         respVal,
          // FC en reposo y FC caminando se puntúan contra los percentiles del propio
          // histórico cuando lo hay (ver "Línea base personal" en helpers): un umbral
          // fijo ahí premia la constitución, no el progreso. El desglose dice en cada
          // fila con cuál de los dos se ha puntuado.
          baselines,
        }), componentesNoMedidos);

        // Normalizado a 100: la vista diaria puntúa sobre más componentes que la semanal,
        // así que con umbrales fijos "Semana excelente" era casi inalcanzable y "Día
        // excelente" bastante fácil. Sobre 100 las dos vistas significan lo mismo.
        const { pts: scorePts, max: scoreMax, score,
                componentes: scoreComponentes, sinDatos: scoreSinDatos } = scoreFromBreakdown(breakdown);
        const scoreLabel = isDaily
          ? (score >= 80 ? "Día excelente" : score >= 65 ? "Buen día" : score >= 50 ? "Día regular" : "Día flojo")
          : (score >= 80 ? "Semana excelente" : score >= 65 ? "Buena semana" : score >= 50 ? "Semana regular" : "Semana floja");
        // Sin nota cae al último tramo, igual que hacía la cadena de comparaciones.
        const scoreColor = COLOR_TRAMO[tramo(score, TRAMOS_BIENESTAR) ?? 3];

        // ── potencial: componente con más margen de mejora ──
        // El verbo de "💪 Entreno" depende de la vista, el resto son fijos (POTENTIAL_VERBS).
        const improvable = breakdown.filter(b => b.pts < b.max && !b.sinDatos);
        let potential = null;
        if (improvable.length > 0) {
          const top = improvable.reduce((a, b) => (b.max - b.pts) > (a.max - a.pts) ? b : a);
          const gap = top.max - top.pts;
          if (gap >= 2) {
            const verb = top.label === "💪 Entreno"
              ? (isDaily ? "Entrenando hoy" : "Sumando otra sesión de entreno")
              : POTENTIAL_VERBS[top.label] || `Mejorando ${top.label.replace(/^\S+\s/, "")}`;
            potential = `${verb} podrías sumar hasta ${gap} pts más (ahora ${top.pts}/${top.max} en ${top.label.replace(/^\S+\s/, "")}).`;
          }
        }

        // ── insights ──
        const insights = [];
        if (sleepVal != null) {
          if (isDaily) {
            if      (sleepVal >= 7.5) insights.push({ icon: "😴", color: "var(--green)",   text: `Noche excelente — ${hoursToHM(sleepVal)} de sueño` });
            else if (sleepVal >= 7)   insights.push({ icon: "😴", color: "#6aaa82",         text: `Buena noche — ${hoursToHM(sleepVal)} de sueño` });
            else if (sleepVal >= 6)   insights.push({ icon: "😴", color: "var(--accent)",   text: `Noche justa — ${hoursToHM(sleepVal)}. Intenta acostarte antes` });
            else                      insights.push({ icon: "😴", color: "#d4645a",         text: `Noche corta — ${hoursToHM(sleepVal)}. Prioriza descansar esta noche` });
          } else {
            const goodNights = last7Sleep.filter(d => d.value >= 7).length;
            if      (sleepVal >= 7.5) insights.push({ icon: "😴", color: "var(--green)",   text: `Sueño excelente — media de ${hoursToHM(sleepVal)}, ${goodNights} noches >7h` });
            else if (sleepVal >= 7)   insights.push({ icon: "😴", color: "#6aaa82",         text: `Sueño bueno — media de ${hoursToHM(sleepVal)}` });
            else if (sleepVal >= 6)   insights.push({ icon: "😴", color: "var(--accent)",   text: `Sueño justo — media de ${hoursToHM(sleepVal)}. Intenta acostarte antes` });
            else                      insights.push({ icon: "😴", color: "#d4645a",         text: `Sueño insuficiente — media de ${hoursToHM(sleepVal)}. Prioriza descansar` });
          }
        }
        if (isDaily) {
          if (todayWorkoutCount >= 1) insights.push({ icon: "💪", color: "var(--green)",  text: `${todayWorkoutCount > 1 ? todayWorkoutCount + " entrenamientos hoy" : "Entrenamiento completado hoy"} — objetivo diario cumplido` });
          else if (exerciseVal != null && exerciseVal >= 15) insights.push({ icon: "💪", color: exerciseVal >= 30 ? "#6aaa82" : "var(--muted)", text: `${Math.round(exerciseVal)} min de ejercicio hoy${exerciseVal >= 30 ? " — día activo" : ""}` });
          else if (todayHrv != null && todayHrv >= 70) insights.push({ icon: "💪", color: "var(--muted)", text: `Día de descanso — recuperación buena (HRV ${Math.round(todayHrv)}ms)` });
          else if (daysSinceWorkout != null) insights.push({ icon: "💪", color: daysSinceWorkout >= 3 ? "#d4645a" : "var(--muted)", text: `Sin entrenamiento hoy — llevas ${daysSinceWorkout} día${daysSinceWorkout !== 1 ? "s" : ""} de descanso` });
        } else {
          const remaining = Math.max(0, 4 - workVal);
          if      (workVal >= 5) insights.push({ icon: "💪", color: "var(--green)",   text: `${workVal} entrenamientos esta semana — objetivo superado` });
          else if (workVal === 4) insights.push({ icon: "💪", color: "var(--green)",   text: `4/4 entrenamientos esta semana — objetivo cumplido` });
          else if (workVal === 3) insights.push({ icon: "💪", color: "#6aaa82",        text: `3/4 entrenamientos — te queda ${remaining} para el objetivo` });
          else if (workVal === 2) insights.push({ icon: "💪", color: "var(--accent)",  text: `2/4 entrenamientos — te quedan ${remaining} esta semana` });
          else if (workVal === 1) insights.push({ icon: "💪", color: "#d4645a",        text: `1/4 entrenamientos — te quedan ${remaining} para cumplir el objetivo` });
          else if (daysSinceWorkout != null) insights.push({ icon: "💪", color: "#d4645a", text: `0/4 entrenamientos esta semana — llevas ${daysSinceWorkout} días sin ir al gym` });
        }
        if (stepsVal != null) {
          if (isDaily) {
            if      (stepsVal >= 9000) insights.push({ icon: "🚶", color: "var(--green)",  text: `Muy activo hoy — ${Math.round(stepsVal).toLocaleString("es")} pasos` });
            else if (stepsVal >= 6000) insights.push({ icon: "🚶", color: "#6aaa82",       text: `Actividad moderada — ${Math.round(stepsVal).toLocaleString("es")} pasos` });
            else                       insights.push({ icon: "🚶", color: "var(--accent)", text: `Poca actividad — ${Math.round(stepsVal).toLocaleString("es")} pasos hoy` });
          } else {
            if      (stepsVal >= 9000) insights.push({ icon: "🚶", color: "var(--green)",  text: `Muy activo — ${Math.round(stepsVal).toLocaleString("es")} pasos de media` });
            else if (stepsVal >= 6000) insights.push({ icon: "🚶", color: "#6aaa82",       text: `Actividad moderada — ${Math.round(stepsVal).toLocaleString("es")} pasos de media` });
            else                       insights.push({ icon: "🚶", color: "var(--accent)", text: `Poca actividad — ${Math.round(stepsVal).toLocaleString("es")} pasos. Intenta caminar más` });
          }
        }
        if (hrvVal != null) {
          const hrvTrendUp = avgHrvPrev && hrvVal > avgHrvPrev * 1.03;
          const hrvTrendDn = avgHrvPrev && hrvVal < avgHrvPrev * 0.97;
          if      (hrvTrendUp) insights.push({ icon: "❤️", color: "var(--green)",  text: `HRV en subida (${Math.round(hrvVal)}ms) — buena recuperación` });
          else if (hrvTrendDn) insights.push({ icon: "❤️", color: "#d4645a",       text: `HRV bajando (${Math.round(hrvVal)}ms) — quizás necesitas más descanso` });
          else                 insights.push({ icon: "❤️", color: "var(--muted)",  text: `HRV estable en ${Math.round(hrvVal)}ms` });
        }
        if (rhrVal != null) {
          if      (rhrVal <= 50) insights.push({ icon: "🫀", color: "var(--green)",  text: `FC en reposo excelente — ${Math.round(rhrVal)} lpm` });
          else if (rhrVal <= 60) insights.push({ icon: "🫀", color: "#6aaa82",       text: `FC en reposo buena — ${Math.round(rhrVal)} lpm` });
          else if (rhrVal <= 70) insights.push({ icon: "🫀", color: "var(--muted)",  text: `FC en reposo normal — ${Math.round(rhrVal)} lpm` });
          else                   insights.push({ icon: "🫀", color: "#d4645a",       text: `FC en reposo elevada — ${Math.round(rhrVal)} lpm` });
        }
        if (aeVal != null) {
          if (isDaily) {
            if      (aeVal >= 600) insights.push({ icon: "🔥", color: "var(--green)",  text: `Muy activo — ${Math.round(aeVal)} kcal quemadas hoy` });
            else if (aeVal >= 400) insights.push({ icon: "🔥", color: "#6aaa82",       text: `Buen gasto calórico — ${Math.round(aeVal)} kcal activas` });
            else if (aeVal >= 200) insights.push({ icon: "🔥", color: "var(--muted)",  text: `${Math.round(aeVal)} kcal activas hoy` });
          } else {
            if      (aeVal >= 500) insights.push({ icon: "🔥", color: "var(--green)",  text: `Gasto calórico alto — media de ${Math.round(aeVal)} kcal/día` });
            else if (aeVal >= 350) insights.push({ icon: "🔥", color: "#6aaa82",       text: `Gasto calórico moderado — media de ${Math.round(aeVal)} kcal/día` });
            else                   insights.push({ icon: "🔥", color: "var(--muted)",  text: `Gasto calórico bajo — media de ${Math.round(aeVal)} kcal/día` });
          }
        }

        // Composición corporal: insight de peso
        if (currentWeight != null) {
          const wSign = weightDelta != null ? (weightDelta > 0 ? "+" : "") : "";
          // «Semana pasada» solo si son siete días: con la holgura de `cambioSemanal`
          // pueden ser de cuatro a diez, y se dice cuántos.
          const wHace = weightDeltaDias === 7 ? "semana pasada" : `hace ${weightDeltaDias} días`;
          const wTrend = weightDelta != null ? ` (${wSign}${weightDelta.toFixed(1)} kg vs ${wHace})` : "";
          if (weightToGoal != null && Math.abs(weightToGoal) < 0.5) {
            insights.push({ icon: "⚖️", color: "var(--green)", text: `Peso objetivo alcanzado — ${currentWeight.toFixed(1)} kg${wTrend}` });
          } else if (weightToGoal != null && weightToGoal > 0) {
            // En definición: bajar peso es positivo
            const color = weightDelta != null && weightDelta < -0.1 ? "#6aaa82" : weightDelta != null && weightDelta > 0.1 ? "#d4645a" : "var(--muted)";
            insights.push({ icon: "⚖️", color, text: `${currentWeight.toFixed(1)} kg — faltan ${weightToGoal.toFixed(1)} kg para el objetivo${wTrend}` });
          } else if (weightToGoal != null && weightToGoal < 0) {
            insights.push({ icon: "⚖️", color: "var(--accent)", text: `${currentWeight.toFixed(1)} kg — ${Math.abs(weightToGoal).toFixed(1)} kg por debajo del objetivo${wTrend}` });
          } else {
            const color = weightDelta != null && weightDelta < -0.1 ? "#6aaa82" : weightDelta != null && weightDelta > 0.1 ? "#d4645a" : "var(--muted)";
            insights.push({ icon: "⚖️", color, text: `Peso: ${currentWeight.toFixed(1)} kg${wTrend}` });
          }
        }

        // ── recomendación ──
        let rec = null;
        if (daysSinceWorkout != null && daysSinceWorkout >= 2 && hrvVal && hrvVal > 50)
          rec = "Hoy es buen día para entrenar — llevas días de descanso y la recuperación es correcta.";
        else if (hrvVal && hrvVal < 45)
          rec = "Hoy mejor descanso activo — tu HRV indica que el cuerpo necesita recuperarse.";
        else if (sleepVal && sleepVal < 6.5)
          rec = isDaily
            ? "Noche corta. Intenta acostarte 30 min antes esta noche."
            : "Esta semana el sueño ha sido escaso. Intenta acostarte 30 min antes esta noche.";
        else if (!isDaily && workVal >= 4)
          rec = "Semana intensa de entrenamiento. Asegúrate de incluir un día de descanso.";
        else if (daylightVal != null && daylightVal < 15)
          rec = "Muy poca exposición a la luz natural. Salir 20-30 min al día mejora el ritmo circadiano y el estado de ánimo.";

        const hasAnyData = sleepVal != null || stepsVal != null || rhrVal != null || aeVal != null || (isDaily ? todayWorkoutCount > 0 : weekWorkoutCount > 0);

        const toggleStyle = (active) => ({
          padding: "2px 8px", borderRadius: 4, fontSize: 11, cursor: "pointer", border: "none",
          background: active ? "var(--accent)" : "transparent",
          color: active ? "var(--bg)" : "var(--muted)",
          fontFamily: "'DM Mono', monospace", letterSpacing: "0.03em", transition: "background 0.15s, color 0.15s",
        });

        return (
          <div style={cardStyle} data-card={id} key="health_wellness">
            <div style={{ ...s.sectionLabel, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>{isDaily ? "Bienestar hoy" : "Bienestar semanal"}</span>
                <div style={{ display: "flex", background: "rgba(255,255,255,0.05)", borderRadius: 5, padding: 2, gap: 2 }}>
                  <button style={toggleStyle(!isDaily)} onClick={() => setWellnessView("weekly")}>Semana</button>
                  <button style={toggleStyle(isDaily)}  onClick={() => setWellnessView("daily")}>Hoy</button>
                </div>
              </div>
              {hasAnyData && (
                <div style={{ position: "relative" }}
                  onClick={e => { e.stopPropagation(); setScoreTooltip(v => !v); }}
                >
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: scoreColor, letterSpacing: "0.04em", cursor: "pointer", borderBottom: "1px dotted currentColor" }}>
                    {score}/100 — {scoreLabel}
                  </span>
                  {scoreTooltip && (
                    <div style={{
                      position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 100,
                      background: "var(--surface2)", border: "0.5px solid var(--border)",
                      borderRadius: 8, padding: "10px 14px", minWidth: 220,
                      boxShadow: "0 4px 16px rgba(0,0,0,0.4)", fontSize: 12,
                      display: "flex", flexDirection: "column", gap: 5,
                    }}>
                      {breakdown.map((b, i) => (
                        <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, opacity: b.sinDatos ? 0.45 : 1 }}>
                          <span style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>{b.label}</span>
                          <span style={{ display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
                            <span style={{ color: "var(--text-2)", fontSize: 11 }}>{b.detail}</span>
                            {/* Sin dato no suma ni resta: se marca con — para que las filas visibles cuadren con el total */}
                            <span style={{ fontFamily: "'DM Mono', monospace", color: b.sinDatos ? "var(--muted2)" : b.pts === b.max ? "var(--green)" : b.pts > 0 ? "var(--accent)" : "var(--muted)", minWidth: 36, textAlign: "right" }}>
                              {b.sinDatos ? "—" : `${b.pts}/${b.max}`}
                            </span>
                          </span>
                        </div>
                      ))}
                      <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 3, paddingTop: 5, display: "flex", justifyContent: "space-between", gap: 12 }}>
                        <span style={{ color: "var(--muted)" }}>Total</span>
                        <span style={{ display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
                          <span style={{ color: "var(--muted2)", fontSize: 11, fontFamily: "'DM Mono', monospace" }}>{scorePts}/{scoreMax}</span>
                          <span style={{ fontFamily: "'DM Mono', monospace", color: scoreColor, fontWeight: 600 }}>{score}/100</span>
                        </span>
                      </div>
                      {/* Normalizar a 100 hace comparables un día con nueve componentes
                          y otro con cuatro, pero también los deja indistinguibles. Esta
                          línea es la que dice sobre cuánto está calculado. */}
                      {scoreSinDatos > 0 && (
                        <div style={{ fontSize: 11, color: "var(--muted2)", lineHeight: 1.4 }}>
                          Calculado sobre {scoreComponentes} de {scoreComponentes + scoreSinDatos} componentes
                          {isDaily && relojHoy && !relojHoy.puesto ? " — hoy sin señal del reloj" : ""}.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            {healthLoading ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando...</div>
            ) : !hasAnyData ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>
                {/* La vista «Hoy» ya no tira de la fila de ayer: a primera hora, antes
                    de sincronizar, lo normal es que de hoy no haya nada todavía. */}
                {isDaily
                  ? "Aún no ha llegado nada de hoy — mira la semana mientras tanto."
                  : "Sin datos todavía — los insights aparecerán cuando haya varios días de datos."}
              </div>
            ) : (
              <>
                {potential && (
                  <div style={{ textAlign: "center", fontSize: 13, color: "var(--muted)", marginBottom: 12 }}>
                    💡 {potential}
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: rec ? 12 : 0 }}>
                  {insights.map((ins, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                      <span style={{ fontSize: 16, lineHeight: 1.4, flexShrink: 0 }}>{ins.icon}</span>
                      <span style={{ fontSize: 15, color: "var(--text)", lineHeight: 1.5 }}>
                        <span style={{ color: ins.color, fontWeight: 500 }}>
                          {ins.text.split("—")[0]}
                        </span>
                        {ins.text.includes("—") && <span style={{ color: "var(--muted)" }}> — {ins.text.split("—").slice(1).join("—")}</span>}
                      </span>
                    </div>
                  ))}
                </div>
                {/* ── Evolución de la puntuación ──
                    El número de arriba es la foto de hoy (o de la semana); esto dice si
                    el mes va a mejor. Se reconstruye de las mismas series, sin guardar
                    nada aparte. */}
                {historicoBienestar.length >= 3 && (() => {
                  const serie   = historicoBienestar;
                  const primera = serie[0];
                  const ultima  = serie[serie.length - 1];
                  const dir     = tendenciaBienestar ? trendDirection(tendenciaBienestar.deltaPct, true, 3) : null;
                  const tonoDir = dir?.tone === "bien" ? "var(--green)" : dir?.tone === "mal" ? "#d4645a" : "var(--muted2)";
                  return (
                    <div style={{ marginTop: 14, borderTop: "0.5px solid var(--border)", paddingTop: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
                        <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase" }}>
                          Evolución · {serie.length} días
                        </span>
                        {tendenciaBienestar && (
                          <span style={{ fontSize: 10, color: tonoDir, fontFamily: "'DM Mono', monospace" }}>
                            {dir.arrow} media 7d {Math.round(tendenciaBienestar.avgShort)} vs {Math.round(tendenciaBienestar.avgLong)} del mes
                          </span>
                        )}
                      </div>
                      <Sparkline data={serie} color="var(--accent2)" height={40} relleno
                        marcar={d => d.sinReloj} />
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--muted2)", fontFamily: "'DM Mono', monospace", marginTop: 3 }}>
                        <span>{formatShortDate(primera.date)} · {primera.value}</span>
                        <span>{formatShortDate(ultima.date)} · {ultima.value}</span>
                      </div>
                      {/* Un día sin reloj puntúa sobre cuatro componentes en vez de
                          sobre nueve: la línea baja porque falta medida, no porque el
                          día fuera peor. */}
                      {serie.filter(d => d.sinReloj).length > 0 && (
                        <div style={{ fontSize: 10, color: "var(--muted2)", marginTop: 4, lineHeight: 1.4 }}>
                          ● {serie.filter(d => d.sinReloj).length} día(s) puntuados sin el reloj puesto — menos sensores, no peor día.
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* ── Composición corporal ── */}
                {(currentWeight != null || currentBodyFat != null || currentLean != null) && (
                  <div style={{ marginTop: 14, borderTop: "0.5px solid var(--border)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 2 }}>Composición corporal</div>
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                      {currentWeight != null && (() => {
                        // Verde si se acerca al objetivo, rojo si se aleja
                        const goingRight = weightToGoal != null && weightDelta != null
                          ? (weightToGoal > 0 ? weightDelta < -0.05 : weightDelta > 0.05)
                          : weightDelta != null && weightDelta < -0.05;
                        const goingWrong = weightToGoal != null && weightDelta != null
                          ? (weightToGoal > 0 ? weightDelta > 0.05 : weightDelta < -0.05)
                          : weightDelta != null && weightDelta > 0.05;
                        const arrow = weightDelta != null ? (weightDelta < -0.05 ? "↓" : weightDelta > 0.05 ? "↑" : "→") : "";
                        const arrowColor = goingRight ? "var(--green)" : goingWrong ? "#d4645a" : "var(--muted)";
                        return (
                          <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
                            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text-2)" }}>{currentWeight.toFixed(1)}<span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 2 }}>kg</span></span>
                            {weightDelta != null && <span style={{ fontSize: 11, color: arrowColor, fontFamily: "'DM Mono', monospace" }}>{arrow} {Math.abs(weightDelta).toFixed(1)}</span>}
                          </div>
                        );
                      })()}
                      {currentBodyFat != null && (() => {
                        const arrow = bodyFatDelta != null ? (bodyFatDelta < -0.1 ? "↓" : bodyFatDelta > 0.1 ? "↑" : "→") : "";
                        const color = bodyFatDelta != null ? (bodyFatDelta < -0.1 ? "var(--green)" : bodyFatDelta > 0.1 ? "#d4645a" : "var(--muted)") : "var(--muted)";
                        const goalText = targetBodyFat ? (currentBodyFat <= targetBodyFat ? " · obj ✓" : ` · obj ${targetBodyFat}%`) : "";
                        return (
                          <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
                            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text-2)" }}>{currentBodyFat.toFixed(1)}<span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 2 }}>% grasa</span></span>
                            {bodyFatDelta != null && <span style={{ fontSize: 11, color, fontFamily: "'DM Mono', monospace" }}>{arrow} {Math.abs(bodyFatDelta).toFixed(1)}</span>}
                            {goalText && <span style={{ fontSize: 11, color: "var(--muted2)" }}>{goalText}</span>}
                          </div>
                        );
                      })()}
                      {currentLean != null && (() => {
                        const arrow = leanDelta != null ? (leanDelta > 0.1 ? "↑" : leanDelta < -0.1 ? "↓" : "→") : "";
                        const color = leanDelta != null ? (leanDelta > 0.1 ? "var(--green)" : leanDelta < -0.1 ? "#d4645a" : "var(--muted)") : "var(--muted)";
                        return (
                          <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
                            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text-2)" }}>{currentLean.toFixed(1)}<span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 2 }}>kg magra</span></span>
                            {leanDelta != null && <span style={{ fontSize: 11, color, fontFamily: "'DM Mono', monospace" }}>{arrow} {Math.abs(leanDelta).toFixed(1)}</span>}
                          </div>
                        );
                      })()}
                    </div>
                    {/* Mantenimiento MEDIDO, no estimado. Las fórmulas (Mifflin,
                        Katch-McArdle) fallan ±300 kcal según lo musculado que estés;
                        esto sale de tu ingesta contra la pendiente de tu peso, que es
                        lo único que no supone nada. Solo aparece cuando hay datos
                        suficientes, y dice qué falta cuando no. */}
                    {(() => {
                      const m = mantenimientoEstimado(healthData);
                      if (m.kcal == null) {
                        const queFalta = {
                          ingesta:   `registra lo que comes (${m.diasIngesta}/${m.minimos.ingesta} días)`,
                          peso:      `pésate más a menudo (${m.pesadas}/${m.minimos.pesadas} pesadas)`,
                          recorrido: `hacen falta ${m.minimos.recorrido} días entre la primera pesada y la última`,
                          datos:     "los datos dan un resultado imposible: revisa las unidades",
                        }[m.falta];
                        // Sin ingesta registrada no hay nada que enseñar y decirlo cada
                        // día sería ruido: solo se avisa si ya se ha empezado a registrar.
                        if (m.falta === "ingesta" && m.diasIngesta === 0) return null;
                        return (
                          <div style={{ marginTop: 10, fontSize: 11, color: "var(--muted2)", lineHeight: 1.5 }}>
                            Mantenimiento: {queFalta}
                          </div>
                        );
                      }
                      const etiqueta = { alta: "", media: " · confianza media", baja: " · pocos datos aún" }[m.confianza];
                      const kgSem = m.pendienteKgSemana;
                      const rumbo = kgSem == null ? "" :
                        Math.abs(kgSem) < 0.05 ? "peso estable" :
                        `${kgSem < 0 ? "↓" : "↑"} ${Math.abs(kgSem).toFixed(2)} kg/sem`;
                      return (
                        <div style={{ marginTop: 10, paddingTop: 10, borderTop: "0.5px solid var(--border)" }}>
                          <div style={{ fontSize: 10, color: "var(--muted2)", fontFamily: "'DM Mono', monospace", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 3 }}>Mantenimiento medido</div>
                          <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text-2)" }}>
                              {m.kcal.toLocaleString("es")}<span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 2 }}>kcal</span>
                            </span>
                            {rumbo && <span style={{ fontSize: 11, color: "var(--muted)", fontFamily: "'DM Mono', monospace" }}>{rumbo}</span>}
                          </div>
                          <div style={{ fontSize: 10, color: "var(--muted2)", marginTop: 2 }}>
                            {Math.round(m.mediaIngesta).toLocaleString("es")} kcal/día comidos · {m.diasIngesta} días{etiqueta}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Serie de peso con la línea del objetivo: el número de hoy no dice
                        si vas hacia él o te alejas; la curva sí. */}
                    {wWeightRaw.length >= 3 && (() => {
                      const serie   = wWeightRaw.slice(-30);
                      const primera = serie[0];
                      const ultima  = serie[serie.length - 1];
                      return (
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
                            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 10, color: "var(--muted2)", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                              Peso · {serie.length} registros
                            </span>
                            {targetWeight && (
                              <span style={{ fontSize: 10, color: "var(--green)", fontFamily: "'DM Mono', monospace" }}>
                                — — objetivo {targetWeight} kg
                              </span>
                            )}
                          </div>
                          <Sparkline data={serie} color="var(--accent)" height={46}
                            objetivo={targetWeight || null} relleno />
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--muted2)", fontFamily: "'DM Mono', monospace", marginTop: 3 }}>
                            <span>{formatShortDate(primera.date)}</span>
                            <span>{formatShortDate(ultima.date)}</span>
                          </div>
                        </div>
                      );
                    })()}
                    {/* Barra de progreso hacia objetivo de peso */}
                    {weightToGoal != null && currentWeight != null && (() => {
                      const startWeight = Math.max(currentWeight, targetWeight + 5);
                      const pct = Math.min(100, Math.max(0, ((startWeight - currentWeight) / (startWeight - targetWeight)) * 100));
                      const remaining = Math.abs(weightToGoal);
                      const reached = pct >= 100 || remaining < 0.1;
                      // ¿La tendencia reciente acerca o aleja del objetivo?
                      const approaching = weightDelta != null && Math.abs(weightDelta) > 0.05
                        ? (weightToGoal > 0 ? weightDelta < 0 : weightDelta > 0)
                        : null;
                      const barColor = reached ? "var(--green)"
                        : approaching === true  ? "var(--green)"
                        : approaching === false ? "#d4645a"
                        : "var(--accent)";
                      const trendLabel = reached ? "objetivo alcanzado"
                        : approaching === true  ? "acercándote"
                        : approaching === false ? "alejándote"
                        : null;
                      return (
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--muted2)", marginBottom: 4, fontFamily: "'DM Mono', monospace" }}>
                            <span>objetivo {targetWeight} kg</span>
                            <span style={{ color: barColor }}>
                              {reached ? "✓ objetivo" : `faltan ${remaining.toFixed(1)} kg`}
                              {trendLabel && !reached && <span style={{ color: "var(--muted2)" }}> · {trendLabel}</span>}
                            </span>
                          </div>
                          <div style={{ height: 4, background: "rgba(255,255,255,0.06)", borderRadius: 2, overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${pct}%`, background: barColor, borderRadius: 2, transition: "width 0.6s ease, background 0.3s" }} />
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
                {rec && (
                  <div style={{
                    marginTop: 4, padding: "10px 14px",
                    background: "rgba(200,169,110,0.06)", borderLeft: "2px solid var(--accent)",
                    borderRadius: "0 8px 8px 0", fontSize: 14, color: "var(--muted)", lineHeight: 1.6,
                  }}>
                    <span style={{ color: "var(--accent)", fontWeight: 500 }}>Hoy → </span>{rec}
                  </div>
                )}
                {healthLastSync && (() => {
                  const diff = Math.floor((Date.now() - new Date(healthLastSync)) / 60000);
                  const label = diff < 2 ? "ahora mismo" : diff < 60 ? `hace ${diff} min` : diff < 1440 ? `hace ${Math.floor(diff/60)}h` : `hace ${Math.floor(diff/1440)}d`;
                  return (
                    <div style={{ marginTop: 10, fontSize: 12, color: "var(--muted2)", textAlign: "right", fontFamily: "'DM Mono', monospace" }}>
                      sync {label}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        );
      }
      case "health_sleep": {
        // Todo sale de `historicoSueno` (sleepHistory): la nota de cada noche ya viene
        // calculada con su referencia anclada, así que la cabecera y las barras leen la
        // MISMA nota en vez de calcular cada una la suya.
        const sleepData    = historicoSueno.filter(n => !n.anulada);
        const ultimas7     = historicoSueno.slice(-7);
        // La «media 7d» son las noches de los siete últimos DÍAS, no las siete últimas
        // filas: con noches sin reloj, `slice(-7)` se iba semanas atrás (`mediaDeLaSemana`).
        const avg7         = mediaDeLaSemana(sleepData.map(n => ({ date: n.date, value: n.horas })), isoHoyConclusiones);
        const latest       = sleepData[sleepData.length - 1];
        const sleepColor = v => v >= 7 ? "var(--green)" : v >= 6 ? "var(--accent)" : "#d4645a";

        // latestDisplay: noche más reciente (para mostrar, incluso si está excluida)
        const latestDisplay = historicoSueno[historicoSueno.length - 1];
        const lvd  = latestDisplay?.horas || 0;
        const ldd  = latestDisplay?.fases.deep  ?? null;
        const lrd  = latestDisplay?.fases.rem   ?? null;
        const lcd  = latestDisplay?.fases.core  ?? null;
        const lawd = latestDisplay?.fases.awake ?? null;
        const latestExcluded = latestDisplay?.anulada ?? false;

        // La fila de sueño lleva la fecha del día en que uno se DESPIERTA, así que la
        // noche de esta madrugada es la de hoy. Cuando falta (el reloj aún no ha
        // sincronizado), la última fila es de una noche anterior y hay que decirlo: el
        // widget la llamaba "anoche" igual, y enseñaba el sueño de anteayer como si
        // fuera el de esta noche sin ninguna pista de que no lo era.
        const sleepTodayStr  = new Date().toLocaleDateString("sv");
        const nochesAtras    = latestDisplay
          ? Math.round((new Date(sleepTodayStr + "T12:00:00") - new Date(latestDisplay.date + "T12:00:00")) / 86400000)
          : 0;
        const etiquetaNoche  = nochesAtras <= 0 ? "anoche"
                             : nochesAtras === 1 ? "hace 2 noches"
                             : `hace ${nochesAtras + 1} noches`;

        // La recuperación (HRV/FC/respiración contra su referencia D-30..D-1) ya viene
        // dentro de cada noche. El respaldo "último valor conocido si la noche es la de
        // hoy" lo aplica `sleepHistory` con su `hoy` (solo a esa fila), así que la última
        // barra y el número de la cabecera salen del mismo cálculo y coinciden siempre.
        const score = latest ? latest.score : null;
        const tramoSueno = tramo(score, TRAMOS_SUENO);
        const scoreLabel = tramoSueno == null ? null : ["Excelente", "Bueno", "Regular", "Mejorable"][tramoSueno];
        const scoreColor = tramoSueno == null ? null : COLOR_TRAMO[tramoSueno];

        // Desglose del score para el tooltip: las mismas filas que suman la nota, más las
        // subfilas de recuperación y el techo por duración (`desgloseNoche`).
        const desgloseSueno = desgloseNoche(latest);

        return (
          <div style={cardStyle} data-card={id} key="health_sleep">
            <div style={{ ...s.sectionLabel, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span>Sueño</span>
              {score != null && (
                <div style={{ position: "relative" }}
                  onClick={e => { e.stopPropagation(); setSleepScoreTooltip(v => !v); }}
                >
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: scoreColor, letterSpacing: "0.04em", textTransform: "none", cursor: "pointer", borderBottom: "1px dotted currentColor" }}>
                    {score} — {scoreLabel}
                  </span>
                  {sleepScoreTooltip && desgloseSueno.length > 0 && (
                    <div style={{
                      position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 100,
                      background: "var(--surface2)", border: "0.5px solid var(--border)",
                      borderRadius: 8, padding: "10px 14px", minWidth: 240,
                      boxShadow: "0 4px 16px rgba(0,0,0,0.4)", fontSize: 12,
                      display: "flex", flexDirection: "column", gap: 4,
                    }}>
                      {desgloseSueno.map((b, i) => (
                        <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16,
                          paddingLeft: b.indent ? 12 : 0, opacity: b.indent ? 0.85 : 1 }}>
                          <span style={{ color: b.indent ? "var(--muted2)" : "var(--muted)", whiteSpace: "nowrap", fontSize: b.indent ? 11 : 12 }}>{b.label}</span>
                          <span style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                            {b.detail && <span style={{ color: "var(--text-2)", fontSize: 11, whiteSpace: "nowrap" }}>{b.detail}</span>}
                            <span style={{ fontFamily: "'DM Mono', monospace", minWidth: 34, textAlign: "right", fontSize: b.indent ? 11 : 12,
                              color: b.pts < 0 ? "#d4645a" : b.pts === b.max && b.max > 0 ? "var(--green)" : b.pts > 0 ? "var(--accent)" : "var(--muted)" }}>
                              {b.pts > 0 ? `${b.pts}/${b.max}` : b.pts || ""}
                            </span>
                          </span>
                        </div>
                      ))}
                      <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 2, paddingTop: 5, display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "var(--muted)" }}>Total</span>
                        <span style={{ fontFamily: "'DM Mono', monospace", color: scoreColor, fontWeight: 600 }}>{score}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            {healthLoading ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando...</div>
            ) : ultimas7.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin datos de sueño aún</div>
            ) : (
              <>
                {latestDisplay && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                      <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 33, color: latestExcluded ? "var(--muted2)" : sleepColor(lvd), lineHeight: 1, opacity: latestExcluded ? 0.5 : 1, textDecoration: latestExcluded ? "line-through" : "none" }}>
                        {hoursToHM(lvd)}
                      </span>
                      <span style={{ fontSize: 13, color: "var(--muted)" }}>
                        {latestExcluded ? `${etiquetaNoche} (anulada)` : etiquetaNoche}
                      </span>
                      {avg7 != null && (
                        <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--muted)", fontFamily: "'DM Mono', monospace" }}>
                          media 7d: {hoursToHM(avg7)}
                        </span>
                      )}
                    </div>
                    {nochesAtras > 0 && (
                      <div style={{ fontSize: 11, color: "var(--accent)", marginTop: 4 }}>
                        El sueño de esta noche aún no ha llegado del reloj
                      </div>
                    )}
                    <button
                      onClick={() => excludeSleepNight(latestDisplay.date)}
                      disabled={sleepExcluding === latestDisplay.date}
                      style={{ marginTop: 4, fontSize: 11, color: latestExcluded ? "var(--accent)" : "var(--muted2)", background: "none", border: "none", cursor: "pointer", padding: 0, textDecoration: "underline" }}
                    >
                      {sleepExcluding === latestDisplay.date ? "…" : latestExcluded ? "Restaurar noche" : "Anular noche"}
                    </button>
                    <AvisoEscritura texto={sleepExcluirError} estilo={{ marginTop: 4 }} />
                  </div>
                )}
                {latestDisplay && (ldd != null || lrd != null || lcd != null) && !latestExcluded && (
                  <div style={{ display: "flex", gap: 10, marginBottom: 12, fontSize: 13, flexWrap: "wrap" }}>
                    {ldd != null && (
                      <SleepStageTooltip label={STAGE_TIPS.deep.label} color={STAGE_TIPS.deep.color} tip={STAGE_TIPS.deep.tip}>
                        <span style={{ color: "var(--muted)" }}>
                          <span style={{ color: "#4a72b0" }}>●</span> Profundo{" "}
                          <b style={{ color: "var(--text)", fontFamily: "'DM Mono', monospace" }}>{hoursToHM(ldd)}</b>
                        </span>
                      </SleepStageTooltip>
                    )}
                    {lrd != null && (
                      <SleepStageTooltip label={STAGE_TIPS.rem.label} color={STAGE_TIPS.rem.color} tip={STAGE_TIPS.rem.tip}>
                        <span style={{ color: "var(--muted)" }}>
                          <span style={{ color: "#8b68c4" }}>●</span> REM{" "}
                          <b style={{ color: "var(--text)", fontFamily: "'DM Mono', monospace" }}>{hoursToHM(lrd)}</b>
                        </span>
                      </SleepStageTooltip>
                    )}
                    {lcd != null && (
                      <SleepStageTooltip label={STAGE_TIPS.core.label} color={STAGE_TIPS.core.color} tip={STAGE_TIPS.core.tip}>
                        <span style={{ color: "var(--muted)" }}>
                          <span style={{ color: "#4f8fa3" }}>●</span> Core{" "}
                          <b style={{ color: "var(--text)", fontFamily: "'DM Mono', monospace" }}>{hoursToHM(lcd)}</b>
                        </span>
                      </SleepStageTooltip>
                    )}
                    {lawd != null && (
                      <SleepStageTooltip label={STAGE_TIPS.awake.label} color={STAGE_TIPS.awake.color} tip={STAGE_TIPS.awake.tip}>
                        <span style={{ color: "var(--muted)" }}>
                          <span style={{ color: "var(--muted2)" }}>●</span> Despierto{" "}
                          <b style={{ color: "var(--text)", fontFamily: "'DM Mono', monospace" }}>{hoursToHM(lawd)}</b>
                        </span>
                      </SleepStageTooltip>
                    )}
                  </div>
                )}
                {ultimas7.length > 1 && (
                  <div style={{ display: "flex", gap: 5, marginTop: 4 }}>
                    {ultimas7.map((d, i) => {
                      const excl = d.anulada;
                      const sc = d.score;
                      const c  = excl || sc == null ? "var(--border2)" : COLOR_TRAMO[tramo(sc, TRAMOS_SUENO)];
                      const date = new Date(d.date + "T12:00:00");
                      const day  = DIAS_INICIAL[date.getDay()];
                      const isExcluding = sleepExcluding === d.date;
                      return (
                        <div key={i} style={{ flex: 1, textAlign: "center", position: "relative", cursor: "pointer" }}
                          title={excl ? `${day}: anulada` : `${day}: ${hoursToHM(d.horas)}${sc != null ? ` · ${sc}pts` : ""}`}
                          onClick={() => !isExcluding && excludeSleepNight(d.date)}
                        >
                          <div style={{ height: 3, borderRadius: 2, background: c, opacity: excl ? 0.3 : 0.8 }} />
                          <div style={{ fontSize: 9, color: excl ? "var(--muted2)" : "var(--muted2)", marginTop: 3, fontFamily: "'DM Mono', monospace", opacity: excl ? 0.5 : 1 }}>
                            {isExcluding ? "·" : excl ? "×" : day}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        );
      }
      case "health_heart": {
        // La FC en reposo NO es un alias de la FC: es el respaldo si no llega ninguna. Con
        // `findMetric` fusionando por fecha, pasarla como tercer nombre mezclaría las dos
        // en la misma gráfica los días que falte una.
        const hrFc   = findMetric(healthData, "heart_rate", "heartRate");
        const hrData = hrFc.length ? hrFc : findMetric(healthData, "resting_heart_rate");
        const last30 = hrData.slice(-30);
        const latest = hrData[hrData.length - 1];
        const vals   = last30.map(d => d.value).filter(Boolean);
        const hrMin  = vals.length ? Math.min(...vals) : null;
        const hrMax  = vals.length ? Math.max(...vals) : null;
        return (
          <div style={cardStyle} data-card={id} key="health_heart">
            <div style={s.sectionLabel}>Frecuencia cardíaca</div>
            {healthLoading ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando...</div>
            ) : last30.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin datos de FC aún</div>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 33, color: "var(--accent)", lineHeight: 1 }}>
                    {latest?.value?.toFixed(0)}
                  </span>
                  <span style={{ fontSize: 13, color: "var(--muted)" }}>bpm</span>
                  {hrMin && hrMax && (
                    <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--muted)", fontFamily: "'DM Mono', monospace" }}>
                      {hrMin}–{hrMax} (30d)
                    </span>
                  )}
                </div>
                <Sparkline data={last30} color="var(--accent)" height={42} />
              </>
            )}
          </div>
        );
      }
      case "health_hrv": {
        const hrvData = findMetric(healthData, "heart_rate_variability", "heartRateVariability", "hrv");
        const last30  = hrvData.slice(-30);
        const latest  = hrvData[hrvData.length - 1];
        // Por días, no por registros: con huecos, las «7 últimas» y las «30 últimas»
        // acababan siendo casi las mismas medidas y la flecha comparaba algo consigo mismo.
        const avg7    = mediaDeLaSemana(hrvData, isoHoyConclusiones);
        const avg30   = mediaDeLaSemana(hrvData, isoHoyConclusiones, 30);
        const trend   = avg7 && avg30 ? (avg7 > avg30 * 1.03 ? "↑" : avg7 < avg30 * 0.97 ? "↓" : "→") : null;
        const trendColor = trend === "↑" ? "var(--green)" : trend === "↓" ? "#d4645a" : "var(--muted)";
        return (
          <div style={cardStyle} data-card={id} key="health_hrv">
            <div style={s.sectionLabel}>HRV <span style={{ fontSize: 12, color: "var(--muted2)", textTransform: "none", letterSpacing: 0 }}>variabilidad cardíaca</span></div>
            {healthLoading ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando...</div>
            ) : last30.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin datos de HRV aún</div>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 33, color: "var(--accent2)", lineHeight: 1 }}>
                    {latest?.value?.toFixed(0)}
                  </span>
                  <span style={{ fontSize: 13, color: "var(--muted)" }}>ms</span>
                  {trend && <span style={{ fontSize: 20, color: trendColor, fontFamily: "'DM Mono', monospace" }}>{trend}</span>}
                  {avg7 != null && (
                    <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--muted)", fontFamily: "'DM Mono', monospace" }}>
                      media 7d: {avg7.toFixed(0)}ms
                    </span>
                  )}
                </div>
                <Sparkline data={last30} color="var(--accent2)" height={42} />
              </>
            )}
          </div>
        );
      }
      case "health_activity": {
        const stepsData   = findMetric(healthData, "step_count", "steps", "stepCount");
        const caloriesData = findMetric(healthData, "active_energy", "activeEnergy");
        const last7       = stepsData.slice(-7);
        const todayStr    = new Date().toLocaleDateString("sv"); // YYYY-MM-DD
        const latest      = stepsData.find(d => d.date === todayStr) || null;
        const latestCal   = caloriesData.find(d => d.date === todayStr) || null;
        const maxSteps    = Math.max(...last7.map(d => d.value || 0), 10000);
        return (
          <div style={cardStyle} data-card={id} key="health_activity">
            <div style={s.sectionLabel}>Actividad</div>
            {healthLoading ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando...</div>
            ) : last7.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin datos de actividad aún</div>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 12 }}>
                  <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 29, color: "var(--green)", lineHeight: 1 }}>
                    {(latest?.value || 0).toLocaleString("es")}
                  </span>
                  <span style={{ fontSize: 13, color: "var(--muted)" }}>pasos hoy</span>
                  {latestCal?.value && (
                    <span style={{ marginLeft: "auto", fontSize: 15, color: "var(--muted)", fontFamily: "'DM Mono', monospace" }}>
                      {latestCal.value.toFixed(0)} kcal
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 48 }}>
                  {last7.map((d, i) => {
                    const h = Math.max(2, ((d.value || 0) / maxSteps) * 40);
                    const today_ = isToday(d.date + "T12:00:00");
                    const date = new Date(d.date + "T12:00:00");
                    const day = DIAS_INICIAL[date.getDay()];
                    return (
                      <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}
                        title={`${d.date}: ${(d.value || 0).toLocaleString("es")} pasos`}>
                        <div style={{ width: "100%", height: h, background: today_ ? "var(--green)" : "rgba(106,170,130,0.4)", borderRadius: "2px 2px 0 0" }} />
                        <div style={{ fontSize: 9, color: "var(--muted2)", fontFamily: "'DM Mono', monospace" }}>{day}</div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        );
      }
      case "health_workouts": {
        const wData  = findMetric(healthData, "workouts", "workout");
        const recent = wData.flatMap(d => (d.extra?.workouts || []).map(w => ({ ...w, _date: d.date }))).slice(-10).reverse();
        return (
          <div style={cardStyle} data-card={id} key="health_workouts">
            <div style={s.sectionLabel}>Entrenamientos</div>
            {healthLoading ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando...</div>
            ) : recent.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin entrenamientos registrados</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {recent.map((w, i) => {
                  const type = w.name || w.workoutActivityType || w.type || "Entrenamiento";
                  const icon = WORKOUT_ICONS[type] || "💪";
                  const rawDur = Number(w.duration);
                  const mins = !isNaN(rawDur) ? Math.round(rawDur > 300 ? rawDur / 60 : rawDur) : null;
                  const rawCal = w.activeEnergy?.qty ?? w.activeEnergy ?? w.totalEnergyBurned?.qty ?? w.totalEnergyBurned ?? w.activeEnergyBurned?.qty ?? w.activeEnergyBurned;
                  const cal = !isNaN(Number(rawCal)) && rawCal != null ? Number(rawCal) : null;
                  return (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: "var(--surface2)", borderRadius: 8, border: "0.5px solid var(--border)" }}>
                      <span style={{ fontSize: 18 }}>{icon}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13, color: "var(--text)", fontWeight: 500 }}>{type}</div>
                        <div style={{ fontSize: 11, color: "var(--muted)" }}>{formatShortDate((w.start || w._date || "").slice(0, 10))}</div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        {mins && <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: "var(--accent)" }}>{mins}min</div>}
                        {cal  && <div style={{ fontSize: 11, color: "var(--muted)" }}>{Math.round(cal)}kcal</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      }
      case "health_hub": {
        // Widget compacto: veredicto general + top conclusiones. Al pulsar abre el
        // modal con el análisis completo (todas las conclusiones + widgets de detalle).
        const conclusions = conclusionesSalud;
        const overall     = veredictoSalud;
        const dot         = { good: "var(--green)", warn: "var(--accent)", bad: "#d4645a", info: "var(--muted)" };
        return (
          <div style={{ ...cardStyle, cursor: "pointer" }} data-card={id} key="health_hub"
            onClick={() => setHealthModalOpen(true)} title="Ver análisis completo">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={s.sectionLabel}>Salud</div>
              <span style={{ fontSize: 16, color: "var(--muted2)", lineHeight: 1 }}>›</span>
            </div>
            {healthLoading ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando...</div>
            ) : conclusions.length === 0 ? (
              <div style={{ color: "var(--muted)", fontSize: 13 }}>Sin datos de salud aún</div>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: dot[overall.tone], flexShrink: 0 }} />
                  <span style={{ fontSize: 17, color: dot[overall.tone], fontWeight: 500 }}>{overall.label}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {conclusions.slice(0, 3).map((c, i) => (
                    <div key={i} style={{ display: "flex", gap: 8, fontSize: 12.5, color: "var(--text)", lineHeight: 1.45 }}>
                      <span style={{ color: dot[c.tone], flexShrink: 0 }}>•</span>
                      <span>{c.text}</span>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 12, fontSize: 11, color: "var(--accent2)" }}>
                  Toca para ver el análisis completo →
                </div>
              </>
            )}
          </div>
        );
      }
      default: return null;
    }
  }

  function wrapResizable(w) {
    const cfg       = widgetConfig.find(c => c.id === w.id) || w;
    const widthPx   = typeof cfg.widthPct === "number" ? `${Math.round(cfg.widthPct * 100)}%` : "100%";
    const heightPx  = typeof cfg.height === "number" ? `${cfg.height}px` : "auto";
    const isDragged = draggingId === w.id;
    const col       = cfg.column || DEFAULT_COLUMNS[w.id] || "left";
    const showIndicator = isEditMode && draggingId && dragOverId === col && dragOverSide === w.id;

    return (
      <div
        key={w.id}
        id={`widget-wrap-${w.id}`}
        data-widget-id={w.id}
        data-column={col}
        className="widget-wrap"
        style={{
          width: widthPx,
          height: heightPx,
          minHeight: 80,
          opacity: isDragged ? 0.3 : 1,
          transition: "opacity 0.15s",
          position: "relative",
        }}
      >
        {showIndicator && (
          <div style={{ position:"absolute", top:-9, left:0, right:0, height:3, background:"var(--accent)", borderRadius:2, zIndex:10 }} />
        )}
        {isEditMode && (
          <div className="drag-handle" onMouseDown={e => handleDragHandleMouseDown(e, w.id)} title="Arrastrar para mover">⠿</div>
        )}
        {renderWidget(w.id, cfg)}
        {isEditMode && (
          <div
            className="resize-handle"
            onMouseDown={e => handleResizeMouseDown(e, w.id)}
            onDoubleClick={() => resetWidgetSize(w.id)}
            title="Arrastrar para cambiar tamaño · doble clic para restablecer"
          >
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <line x1="10" y1="2" x2="2" y2="10" stroke="var(--accent)" strokeWidth="1.4" strokeLinecap="round"/>
              <line x1="10" y1="6" x2="6" y2="10" stroke="var(--accent)" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
          </div>
        )}
      </div>
    );
  }

  // ── SKELETON DE CARGA INICIAL ──────────────────────────────────
  // Se muestra mientras llega la primera carga de eventos (cold start de Fly.io).
  function renderBootSkeleton() {
    const line = (w, h = 12, mt = 0) => (
      <div className="la-skel" style={{ width: w, height: h, marginTop: mt }} />
    );
    const skelCard = (rows, key) => (
      <div style={{ ...s.card, display: "flex", flexDirection: "column", gap: 10 }} key={key}>
        {line("40%", 10)}
        {line("70%", 22, 4)}
        {rows > 1 && line("90%", 12, 6)}
        {rows > 2 && line("55%", 12)}
      </div>
    );
    const col = (keys) => (
      <div style={{ flex: "1 1 280px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
        {keys.map((k, i) => skelCard((i % 3) + 1, k))}
      </div>
    );
    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12 }}>
        {slowBoot && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--muted)", fontSize: 12, fontFamily: "'DM Mono', monospace" }}>
            <span style={{ animation: "pulse 1.2s infinite", color: "var(--accent)" }}>●</span>
            Despertando el servidor…
          </div>
        )}
        <div style={{ display: "flex", gap: 16, flex: 1, alignItems: "flex-start", flexWrap: "wrap" }}>
          {col(["sk-l1", "sk-l2"])}
          {col(["sk-r1", "sk-r2", "sk-r3"])}
        </div>
      </div>
    );
  }

  // ── MODO SIMPLIFICADO (móvil) ──────────────────────────────────
  // Muestra los widgets marcados en la selección propia del modo simple
  // (independiente de la del modo completo), en el orden configurado.
  // Vertical: una sola columna. Horizontal: dos columnas según la columna
  // asignada a cada widget.
  function renderSimple() {
    const portrait = orientation === "portrait";

    // Los widgets de salud se colapsan en un único bloque con pestañas
    // (HEALTH_TAB_LABELS) — más navegable en móvil que apilar seis tarjetas grandes.
    // En la uni o en el gimnasio, lo de ese sitio sube y lo de casa baja
    // (`ordenarPorLugar`). Solo aquí: el modo completo es una distribución hecha a mano.
    const lugarSimple = lugarDePresencia(presenciaAhora);
    const enOrdenDeLugar = ordenPorLugar && reordenaEn(lugarSimple);
    const visiblesEnOrden = simpleWidgetConfig.filter(w => w.visible);
    const porId = new Map(visiblesEnOrden.map(w => [w.id, w]));
    const visibleWidgets = enOrdenDeLugar
      ? ordenarPorLugar(visiblesEnOrden.map(w => w.id), lugarSimple).map(id => porId.get(id))
      : visiblesEnOrden;
    const avisoLugar = reordenaEn(lugarSimple) ? (
      <div key="simple-lugar" style={{
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
        fontSize: 12, color: "var(--muted)", fontFamily: "'DM Sans', sans-serif",
      }}>
        <span>📍 {NOMBRES_LUGAR[lugarSimple]}{enOrdenDeLugar ? ": lo de aquí, arriba" : ""}</span>
        <button
          onClick={() => cambiarOrdenPorLugar(!enOrdenDeLugar)}
          style={{
            background: "none", border: "0.5px solid var(--border2)", borderRadius: 999,
            color: "var(--muted)", fontSize: 11, padding: "3px 10px", cursor: "pointer",
            fontFamily: "inherit",
          }}
        >{enOrdenDeLugar ? "Orden de siempre" : "Ordenar para aquí"}</button>
      </div>
    ) : null;
    const healthTabs = visibleWidgets
      .filter(w => w.id in HEALTH_TAB_LABELS)
      .map(w => ({ id: w.id, label: HEALTH_TAB_LABELS[w.id] }));

    // Si la pestaña activa ya no está entre las visibles, cae en la primera.
    const activeHealthTab = healthTabs.some(t => t.id === simpleHealthTab)
      ? simpleHealthTab
      : healthTabs[0]?.id;

    const healthBlock = healthTabs.length ? (
      <div key="simple-health" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {healthTabs.length > 1 && (
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2, WebkitOverflowScrolling: "touch" }}>
            {healthTabs.map(t => {
              const active = activeHealthTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSimpleHealthTab(t.id)}
                  style={{
                    flexShrink: 0, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
                    fontSize: 12, fontFamily: "'DM Sans', sans-serif",
                    background: active ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                    border: `0.5px solid ${active ? "var(--accent)" : "var(--border2)"}`,
                    color: active ? "var(--accent)" : "var(--muted)",
                  }}
                >{t.label}</button>
              );
            })}
          </div>
        )}
        {renderWidget(activeHealthTab)}
      </div>
    ) : null;

    // Lista ordenada de bloques a renderizar. Los widgets de salud se sustituyen
    // por el bloque de pestañas, insertado en la posición del primero visible.
    const items = [];
    let healthInserted = false;
    for (const w of visibleWidgets) {
      const column = w.column || DEFAULT_COLUMNS[w.id] || "left";
      if (w.id in HEALTH_TAB_LABELS) {
        if (!healthInserted) {
          items.push({ key: "simple-health", column, node: healthBlock });
          healthInserted = true;
        }
        continue;
      }
      items.push({ key: w.id, column, node: renderWidget(w.id) });
    }

    if (items.length === 0) {
      return (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 40 }}>
          <div style={{ color: "var(--muted)", fontSize: 13, textAlign: "center", lineHeight: 1.5 }}>
            No hay widgets activos en el modo simple.<br />Actívalos en ajustes ⚙
          </div>
        </div>
      );
    }

    if (portrait) {
      return (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
          {avisoLugar}
          {items.map(it => <React.Fragment key={it.key}>{it.node}</React.Fragment>)}
        </div>
      );
    }

    // Horizontal: dos columnas (la columna "centro" del modo completo cuenta
    // como derecha, porque el modo simple solo maneja izquierda/derecha).
    const leftItems  = items.filter(it => it.column === "left");
    const rightItems = items.filter(it => it.column !== "left");
    return (
      <div style={{ flex: 1, display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        {avisoLugar && <div style={{ flex: "1 1 100%" }}>{avisoLugar}</div>}
        <div style={{ flex: "1 1 300px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          {leftItems.map(it => <React.Fragment key={it.key}>{it.node}</React.Fragment>)}
        </div>
        <div style={{ flex: "1 1 300px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          {rightItems.map(it => <React.Fragment key={it.key}>{it.node}</React.Fragment>)}
        </div>
      </div>
    );
  }

  // Las filas del semáforo que dependen de lo que el dashboard ya tiene cargado. Las
  // demás (backend, agente, presencia, avisos, registro, gasto) se las pide la zona dev
  // por su cuenta; éstas se le pasan porque volver a pedirlas sería repetir media carga
  // del dashboard para pintar cuatro líneas.
  const filasEstadoDelDashboard = useMemo(() => {
    const filas = [];

    filas.push({
      nombre: "Outlook",
      tono: authNeeded ? "red" : calendarError ? "accent" : allEvents.length ? "green" : "accent",
      detalle: authNeeded ? "sesión caducada — vuelve a conectar"
        : calendarError ? calendarError
        : `${allEvents.length} eventos cargados`,
    });

    const minutos = healthLastSync ? Math.floor((Date.now() - new Date(healthLastSync)) / 60000) : null;
    filas.push({
      nombre: "Salud (Watch)",
      tono: minutos == null ? "muted" : minutos < 120 ? "green" : minutos < 1440 ? "accent" : "red",
      detalle: minutos == null ? "sin datos aún"
        : minutos < 2 ? "sincronizado ahora mismo"
        : minutos < 60 ? `última sync hace ${minutos} min`
        : minutos < 1440 ? `última sync hace ${Math.floor(minutos / 60)} h`
        : `última sync hace ${Math.floor(minutos / 1440)} días`,
    });

    // La fila de arriba responde "¿llegan datos?", que es la pregunta del sistema. Ésta
    // responde "¿se pudieron medir?", que es la del usuario: sin ella, un mes de HRV
    // plano por tener el reloj en un cajón parece una avería.
    if (healthReloj) {
      const cob      = relojCobertura(healthReloj, { dias: 7 });
      const racha    = relojRachaSinReloj(healthReloj);
      const medibles = cob.dias - cob.sinDatos;
      filas.push({
        nombre: "Uso del reloj",
        tono: !medibles ? "muted" : racha >= 2 ? "red" : cob.noche < medibles ? "accent" : "green",
        detalle: !medibles ? "sin datos de los que deducirlo"
          : racha >= 2 ? `${racha} días seguidos sin ponértelo`
          : `${cob.noche}/${medibles} noches y ${cob.dia}/${medibles} días esta semana`
            + (cob.sinDatos ? ` · ${cob.sinDatos} día(s) sin datos` : ""),
      });
    }

    filas.push({
      nombre: "Entrenamiento",
      tono: trainingFallo ? "accent" : training?.client ? "green" : "muted",
      detalle: trainingFallo ? "no se ha podido consultar"
        : training?.client
        ? `${training.sessions_since_payment}/${training.sessions_per_payment} sesiones · ${training.amount_owed}€`
        : "sin cliente configurado",
    });

    return filas;
  }, [authNeeded, calendarError, allEvents.length, healthLastSync, healthReloj, training, trainingFallo]);

  if (!token) return <LoginScreen />;

  if (zonaDev) {
    return (
      <Suspense fallback={
        <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "var(--bg)", color: "var(--muted, #94a3b8)" }}>
          Cargando la zona dev…
        </div>
      }>
        <ZonaDev
          onSalir={() => setZonaDev(false)}
          agentId={AGENT_ID}
          filasExtra={filasEstadoDelDashboard}
        />
      </Suspense>
    );
  }

  return (
    <>
      {/* La vista de Jarvis tapa el dashboard pero no lo desmonta: la conversación, la
          llamada y la voz son las de la tarjeta, y siguen vivas al salir. La pantalla de
          llamada entrante va por encima (z-index 100 frente a 95). */}
      {jacobo && (
        <Suspense fallback={<div style={{ position: "fixed", inset: 0, zIndex: 96, background: "#000" }} />}>
          <JacoboChat onSalir={() => setJacobo(false)} />
        </Suspense>
      )}
      {router && (
        <Suspense fallback={<div style={{ position: "fixed", inset: 0, zIndex: 96, background: "#000" }} />}>
          <RouterChat onSalir={() => setRouter(false)} />
        </Suspense>
      )}
      {jarvisHud && (
        <Suspense fallback={<div style={{ position: "fixed", inset: 0, zIndex: 95, background: "#02060b" }} />}>
          <JarvisHUD
            mensajes={jarvisMensajes}
            borrador={jarvisBorrador}
            setBorrador={setJarvisBorrador}
            onEnviar={enviarAJarvis}
            pensando={jarvisPensando}
            etiquetaPendiente={jarvisEtiquetaAccion(jarvisPendiente, { eventos: [...allEvents, ...classEvents], ideas })}
            onConfirmar={confirmarAccionJarvis}
            onDescartar={() => setJarvisPendiente(null)}
            confirmando={jarvisConfirmando}
            escuchando={jarvisEscuchando}
            onDictar={dictarAJarvis}
            habla={jarvisHabla}
            onHabla={alternarVozJarvis}
            hablando={jarvisHablando}
            enLlamada={jarvisLlamada}
            faseLlamada={jarvisFase}
            parcial={jarvisParcial}
            onLlamar={() => iniciarLlamada()}
            onColgar={() => colgarLlamada()}
            potente={jarvisPotente}
            onPotente={alternarPotenciaJarvis}
            onNueva={nuevaConversacionJarvis}
            onSalir={() => setJarvisHud(false)}
            host={hostDeApi}
            onCapturador={ponerCapturador}
            briefing={{
              frase:  momento.frase || momento.saludo,
              clima:  weather?.temp != null
                ? `${weather.temp}°${weather.temp_max != null ? ` · máx ${weather.temp_max}° · mín ${weather.temp_min}°` : ""}`
                : "",
              lineas: momento.chips.map(c => c.texto).slice(0, 5),
            }}
          />
        </Suspense>
      )}

      {/* Va antes que el dashboard y por encima de todo: mientras la llamada dure, es lo
          único que importa. Se cierra al colgar —con el botón o diciendo «adiós»— y la
          conversación queda debajo, en la tarjeta de Jarvis. */}
      {llamadaEntrante && (
        <PantallaLlamada
          estado={llamadaEntrante.estado}
          motivo={llamadaEntrante.motivo}
          fase={jarvisFase}
          parcial={jarvisParcial}
          lista={vozLista}
          onContestar={contestarLlamada}
          onRechazar={() => setLlamadaEntrante(null)}
          onColgar={() => { colgarLlamada(); setLlamadaEntrante(null); }}
        />
      )}

      {/* La respuesta al botón «Arreglarlo» de la notificación. No se va sola: lo que
          dice es el resultado de una decisión que acabas de tomar, y desvanecerse a los
          tres segundos es exactamente cómo se pierde el «no he podido lanzarlo». */}
      {revisionAcuse && (
        <div style={{
          position: "fixed", top: 12, left: "50%", transform: "translateX(-50%)",
          zIndex: 90, maxWidth: "min(92vw, 460px)",
          background: "var(--surface2)", color: "var(--text)",
          border: "0.5px solid var(--border2)", borderRadius: 10,
          padding: "10px 14px", fontSize: 14, lineHeight: 1.45,
          boxShadow: "0 6px 20px rgba(0,0,0,.25)",
          display: "flex", gap: 12, alignItems: "center",
        }}>
          {/* En mayúscula porque algunos de estos textos son el `motivo` del backend,
              escrito para ir dentro de una frase («no se pudo lanzar: …»). */}
          <span style={{ flex: 1 }}>🔧 {revisionAcuse.charAt(0).toUpperCase() + revisionAcuse.slice(1)}</span>
          <button onClick={() => setRevisionAcuse("")} title="Cerrar" style={{
            background: "none", border: "none", color: "var(--muted)",
            fontSize: 18, cursor: "pointer", lineHeight: 1,
          }}>×</button>
        </div>
      )}

      {/* ── DASHBOARD PRINCIPAL ── */}
      <div style={s.dashboard} className="dashboard-root">

        {/* HEADER: reloj, fecha y controles; debajo, el momento del día */}
        <div style={s.headerBloque}>
        <div style={s.header}>
          <div>
            <div style={s.clock} className="clock">{hh}:{mm}</div>
            <div style={s.date}>{dateStr}</div>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 12, minWidth: 0 }}>
            {/* En móvil no caben todos en una fila: pasan a otra en vez de desbordar. */}
            <div className="header-controls" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
              {/* La zona dev, en una esquinita y sin llamar la atención: se entra a
                  diario mientras se desarrolla y nunca durante el uso normal. */}
              <button onClick={() => setZonaDev(true)} title="Zona de desarrollo" aria-label="Zona de desarrollo" style={{
                background: "transparent", border: "0.5px solid rgba(255,255,255,0.12)",
                borderRadius: 7, color: "var(--muted2)", fontSize: 13, cursor: "pointer",
                padding: "3px 8px", fontFamily: "inherit", lineHeight: 1,
              }}>🛠</button>
              <button onClick={() => setJarvisHud(true)} title="Jarvis a pantalla completa" aria-label="Jarvis a pantalla completa" style={{
                background: "transparent", border: "0.5px solid rgba(94,231,255,0.35)",
                borderRadius: 7, color: "#5ee7ff", fontSize: 12, cursor: "pointer",
                padding: "3px 8px", fontFamily: "inherit", lineHeight: 1, letterSpacing: "0.12em",
              }}>J.A.R.V.I.S.</button>
              <button onClick={() => setJacobo(true)} title="Hablar con Jacobo (el Qwen de casa)" aria-label="Hablar con Jacobo" style={{
                background: "transparent", border: "0.5px solid rgba(255,255,255,0.35)",
                borderRadius: 7, color: "#f2f2f2", fontSize: 12, cursor: "pointer",
                padding: "3px 8px", fontFamily: "inherit", lineHeight: 1, letterSpacing: "0.08em",
              }}>JACOBO</button>
              <button onClick={() => setRouter(true)} title="Router: Qwen o Opus de jefe, según la tarea" aria-label="Abrir el router" style={{
                background: "transparent", border: "0.5px solid rgba(255,255,255,0.35)",
                borderRadius: 7, color: "#f2f2f2", fontSize: 12, cursor: "pointer",
                padding: "3px 8px", fontFamily: "inherit", lineHeight: 1, letterSpacing: "0.08em",
              }}>ROUTER</button>
              <button onClick={() => {
                setTrainingSettingsPrice(String(training?.client?.price_per_hour ?? ""));
                setTrainingSettingsSpp(String(training?.client?.sessions_per_payment ?? ""));
                setShowSettings(true);
                cargarResumenEstado();
                cargarEstadoSistema();
              }} style={{
                background: "transparent", border: "0.5px solid rgba(255,255,255,0.12)",
                borderRadius: 7, color: "var(--muted)", fontSize: 14, cursor: "pointer",
                padding: "3px 8px", fontFamily: "inherit", lineHeight: 1,
              }} title="Ajustes de widgets" aria-label="Ajustes">⚙</button>
            </div>
          </div>
        </div>
        <MomentoDelDia momento={momentoVista} onIr={irAWidget} />
        </div>

        {/* CONTENIDO: skeleton mientras carga · modo simplificado · grid completo */}
        {loading ? renderBootSkeleton() : simpleMode ? renderSimple() : (() => {
          const activeCols = ACTIVE_COLUMNS[numColumns];
          const colWidgetMap = {};
          for (const col of activeCols) {
            colWidgetMap[col] = widgetConfig.filter(w => w.visible && (w.column || DEFAULT_COLUMNS[w.id] || "left") === col);
          }

          function getColFlex(i) {
            const lo = i > 0 ? colSplits[i - 1] : 0;
            const hi = i < colSplits.length ? colSplits[i] : 1;
            return hi - lo;
          }

          return (
            <div
              id="widget-grid-container"
              style={{ display: "flex", gap: 0, flex: 1, alignItems: "stretch", position: "relative" }}
            >
              {activeCols.map((col, i) => (
                <React.Fragment key={col}>
                  {/* COLUMN */}
                  <div
                    className={`col-${col}`}
                    style={{
                      flex: `${getColFlex(i)} 1 0`,
                      minWidth: 0,
                      display: "flex", flexDirection: "column", gap: 16,
                      outline: isEditMode && draggingId && dragOverId === col ? "2px solid rgba(200,169,110,0.5)" : "none",
                      borderRadius: 8, padding: isEditMode && draggingId && dragOverId === col ? 6 : 0,
                      transition: "outline 0.1s, padding 0.1s",
                    }}
                  >
                    {colWidgetMap[col].map(w => wrapResizable(w))}
                    {isEditMode && draggingId && dragOverId === col && dragOverSide === "__end__" && (
                      <div style={{ height: 3, background: "var(--accent)", borderRadius: 2, opacity: 0.7 }} />
                    )}
                  </div>

                  {/* DIVIDER (entre columnas, no tras la última) */}
                  {i < activeCols.length - 1 && (
                    <div
                      key={`divider-${i}`}
                      className="col-divider"
                      onMouseDown={ev => handleDividerDrag(ev, i)}
                      style={{
                        width: 16, flexShrink: 0, cursor: "col-resize",
                        display: "flex", alignItems: "center", justifyContent: "center",
                      }}
                    >
                      <div style={{ width: 3, height: 40, borderRadius: 2, background: "rgba(255,255,255,0.08)", transition: "background 0.15s" }}
                        onMouseEnter={e => e.target.style.background = "rgba(200,169,110,0.4)"}
                        onMouseLeave={e => e.target.style.background = "rgba(255,255,255,0.08)"}
                      />
                    </div>
                  )}
                </React.Fragment>
              ))}

              {/* SNAP ZONE OVERLAY (edit mode drag) */}
              {isEditMode && draggingId && (
                <div style={{
                  position: "absolute", inset: 0, display: "flex",
                  pointerEvents: "none", zIndex: 50, borderRadius: 8, overflow: "hidden",
                }}>
                  {activeCols.map((col, i) => {
                    const isOver = dragOverId === col;
                    const isFirst = i === 0;
                    const isLast  = i === activeCols.length - 1;
                    return (
                      <div key={col} style={{
                        flex: getColFlex(i),
                        background: isOver ? "rgba(200,169,110,0.08)" : "transparent",
                        border: isOver ? "2px solid rgba(200,169,110,0.4)" : "2px solid transparent",
                        borderRadius: isFirst ? "8px 0 0 8px" : isLast ? "0 8px 8px 0" : 0,
                        transition: "all 0.12s",
                        display: "flex", alignItems: "flex-end", justifyContent: "center", paddingBottom: 12,
                      }}>
                        {isOver && (
                          <span style={{ fontSize: 11, color: "var(--accent)", fontFamily: "'DM Mono'", opacity: 0.8 }}>
                            {COLUMN_LABELS[col]}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* GHOST LABEL */}
        {isEditMode && draggingId && dragPos && (
          <div style={{
            position: "fixed", left: dragPos.x + 14, top: dragPos.y + 10,
            zIndex: 901, pointerEvents: "none",
            background: "var(--surface)", border: "1px solid var(--accent)",
            borderRadius: 8, padding: "5px 12px", fontSize: 11,
            color: "var(--accent)", fontFamily: "'DM Mono'", letterSpacing: "0.04em",
            boxShadow: "0 6px 20px rgba(0,0,0,0.5)",
          }}>
            {widgetConfig.find(w => w.id === draggingId)?.label}
          </div>
        )}

        {/* BOTÓN SALIR EDICIÓN */}
        {isEditMode && (
          <div style={{
            position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)",
            zIndex: 800, background: "rgba(22,23,25,0.96)", backdropFilter: "blur(8px)",
            border: "0.5px solid rgba(200,169,110,0.4)", borderRadius: 10,
            padding: "10px 20px", display: "flex", gap: 10, alignItems: "center",
            boxShadow: "0 4px 24px rgba(0,0,0,0.4)",
          }}>
            <span style={{ fontSize: 12, color: "var(--muted)", fontFamily: "'DM Sans'" }}>
              ⠿ mover · ◢ altura · arrastra el divisor central para el ancho
            </span>
            <button onClick={() => setIsEditMode(false)} style={{
              padding: "5px 14px", background: "var(--accent)", border: "none",
              borderRadius: 6, color: "#0e0f11", fontSize: 12, fontWeight: 600,
              cursor: "pointer", fontFamily: "'DM Sans'",
            }}>Listo</button>
          </div>
        )}

        {/* FOOTER */}
        <div style={s.footer}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ display: "flex", gap: 3 }}>
              <span style={s.appTabActive}>LA</span>
              {HA_DISPONIBLE && (
                <span style={s.appTabInactive} onClick={() => { window.top.location.href = HA_URL; }}>HA</span>
              )}
            </div>
            <span>
              <span style={s.statusDot} />
              {loading ? "Cargando..." : authNeeded ? "Outlook no conectado"
                : calendarError ? "Calendario sin cargar" : `${allEvents.length} eventos cargados`}
            </span>
          </div>
          <span>Life Assistant v0.1</span>
        </div>
      </div>

      {/* ── FOTO DE PRENDA A PANTALLA COMPLETA ── */}
      {clothingZoom && (
        <div onClick={() => setClothingZoom(null)} style={{
          position: "fixed", inset: 0, zIndex: 300,
          background: "rgba(0,0,0,0.85)", backdropFilter: "blur(6px)",
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 24, cursor: "zoom-out", animation: "fadeInOverlay 0.2s ease",
        }}>
          <img src={clothingZoom} alt="Prenda" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 12 }} />
        </div>
      )}

      {/* ── MODAL WAKE ON LAN ── */}
      {wolModal && (
        <>
          <div onClick={() => { setWolModal(null); setWolStatus(null); }} style={{
            position: "fixed", inset: 0,
            background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)",
            zIndex: 200, animation: "fadeInOverlay 0.2s ease",
          }} />
          <div style={{
            position: "fixed", top: "50%", left: "50%",
            transform: "translate(-50%, -50%)",
            background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
            borderRadius: 16, padding: "32px 36px", zIndex: 201,
            width: "min(400px, 90vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
            animation: "fadeInOverlay 0.2s ease",
          }}>

            {wolStatus === null && (
              <>
                <div style={{ fontSize: 32, marginBottom: 16, textAlign: "center" }}>💻</div>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text)", marginBottom: 6, textAlign: "center" }}>
                  ¿Encender PC?
                </div>
                <div style={{ fontSize: 12, color: "var(--muted)", textAlign: "center", marginBottom: 24, lineHeight: 1.6 }}>
                  {wolModal.title}
                  <br />
                  <span style={{ color: urgencyColor(wolModal.days) }}>{wolModal.days} días restantes</span>
                  <br />
                  <span style={{ color: isAgentOnline ? "var(--green)" : "#d4645a" }}>
                    Agente: {isAgentOnline ? "online" : "offline / no listo"}
                  </span>
                  {!wolModal.alud_url && (
                    <>
                      <br />
                      <span style={{ color: "#d4645a" }}>
                        Sin alud_url en el evento — no hay entrega que abrir
                      </span>
                    </>
                  )}
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  <button onClick={() => { setWolModal(null); setWolStatus(null); }} style={{
                    flex: 1, padding: "10px 0", background: "transparent",
                    border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
                    color: "var(--muted)", fontSize: 13, cursor: "pointer",
                    fontFamily: "'DM Sans', sans-serif",
                  }}>Cancelar</button>
                  <button
                    onClick={wolModal.alud_url ? wakePC : undefined}
                    disabled={!wolModal.alud_url}
                    title={!wolModal.alud_url
                      ? "El evento no tiene 'alud_url: https://...' en su descripción"
                      : isAgentOnline
                        ? "Encolar la entrega — el agente está online y la cogerá"
                        : "Encender el PC y encolar la entrega"}
                    style={{
                      flex: 1, padding: "10px 0",
                      background: wolModal.alud_url ? "var(--accent)" : "rgba(255,255,255,0.08)",
                      border: "none", borderRadius: 8,
                      color: wolModal.alud_url ? "#0e0f11" : "var(--muted)",
                      fontSize: 13, fontWeight: 600,
                      cursor: wolModal.alud_url ? "pointer" : "not-allowed",
                      fontFamily: "'DM Sans', sans-serif",
                      opacity: wolModal.alud_url ? 1 : 0.5,
                      transition: "all 0.2s",
                    }}
                  >{isAgentOnline ? "Resolver" : "Encender"}</button>
                </div>
                {!wolModal.alud_url && (
                  <div style={{ fontSize: 11, color: "var(--muted)", textAlign: "center", marginTop: 8, lineHeight: 1.5 }}>
                    Añade <code>alud_url: https://...</code> a la descripción del evento
                    en Outlook (o edítalo desde aquí) y vuelve a intentarlo.
                  </div>
                )}
              </>
            )}

            {wolStatus === "loading" && (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 12, animation: "pulse 1s infinite" }}>⚡</div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>Enviando señal WOL...</div>
              </div>
            )}

            {wolStatus === "sin_url" && (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>🔗</div>
                <div style={{ fontSize: 13, color: "#d4645a", lineHeight: 1.6 }}>
                  Esta entrega no tiene <code>alud_url</code> en la descripción del
                  evento, así que el agente no sabría qué abrir.
                </div>
              </div>
            )}

            {wolStatus === "ok" && (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>
                  {jobTerminal?.status === "done" ? "✅" : jobTerminal?.status === "failed" ? "❌" : "⚡"}
                </div>
                <div style={{ fontSize: 14, color: "var(--green)", fontWeight: 500, marginBottom: 4 }}>
                  {jobTerminal?.status === "done" ? "¡Entrega completada!" : jobTerminal?.status === "failed" ? "El agente ha fallado" : "Job enviado"}
                </div>
                <div style={{
                  display: "inline-block", fontSize: 10, padding: "2px 10px", borderRadius: 99,
                  background: jobStatus === "running" ? "rgba(106,170,130,0.15)" : "rgba(255,255,255,0.06)",
                  color: jobStatus === "running" ? "var(--green)" : "var(--muted)",
                  border: `0.5px solid ${jobStatus === "running" ? "rgba(106,170,130,0.4)" : "rgba(255,255,255,0.1)"}`,
                  marginBottom: 12, letterSpacing: "0.05em",
                }}>
                  {JOB_STATUS_LABEL[jobStatus] || jobStatus || "—"}
                </div>
                <div style={{ width: "100%", height: 6, background: "rgba(255,255,255,0.08)", borderRadius: 999, overflow: "hidden", marginBottom: 10 }}>
                  <div style={{ width: `${progressPct}%`, height: "100%", background: "var(--accent)", transition: "width 0.5s" }} />
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 10 }}>
                  {progressPct}%
                </div>
                <div style={{ textAlign: "left", fontSize: 11, color: "var(--muted)", maxHeight: 140, overflowY: "auto" }}>
                  {jobEvents.length === 0
                    ? <span style={{ color: "var(--muted2)", animation: "pulse 1.5s infinite", display: "inline-block" }}>Esperando al agente...</span>
                    : jobEvents.map((ev, i) => (
                      <div key={i} style={{ marginBottom: 5, display: "flex", gap: 6, alignItems: "baseline" }}>
                        <span style={{ color: "var(--accent)", flexShrink: 0 }}>·</span>
                        <span style={{ color: i === jobEvents.length - 1 ? "var(--text)" : "var(--muted)" }}>
                          {STAGE_LABELS[ev.stage] || ev.stage}
                          {ev.message ? <span style={{ color: "var(--muted2)" }}> — {ev.message}</span> : null}
                        </span>
                      </div>
                    ))
                  }
                </div>
                {jobTerminal?.status === "failed" && (
                  <div style={{ marginTop: 8, fontSize: 11, color: "#d4645a", textAlign: "left" }}>
                    {jobTerminal.reason || "El agente no ha dicho por qué."}
                  </div>
                )}
                {pcAvisos.map((aviso, i) => (
                  <div key={i} style={{ marginTop: 8, fontSize: 11, color: "#d4645a", textAlign: "left" }}>{aviso}</div>
                ))}
              </div>
            )}

            {wolStatus === "error" && (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>❌</div>
                <div style={{ fontSize: 14, color: "#d4645a", fontWeight: 500 }}>No se ha podido encolar la entrega</div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6, marginBottom: 16 }}>{wolError || "El backend no ha dicho por qué."}</div>
                <button onClick={() => { setWolModal(null); setWolStatus(null); }} style={{
                  padding: "8px 20px", background: "transparent",
                  border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
                  color: "var(--muted)", fontSize: 12, cursor: "pointer",
                  fontFamily: "'DM Sans', sans-serif",
                }}>Cerrar</button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── STREAMING PC ── */}
      {pcModal && (
        <>
          <div onClick={() => { setPcModal(false); setPcStatus(null); }} style={{
            position: "fixed", inset: 0,
            background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)",
            zIndex: 200, animation: "fadeInOverlay 0.2s ease",
          }} />
          <div style={{
            position: "fixed", top: "50%", left: "50%",
            transform: "translate(-50%, -50%)",
            background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
            borderRadius: 16, padding: "32px 36px", zIndex: 201,
            width: "min(400px, 90vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
            animation: "fadeInOverlay 0.2s ease",
          }}>

            {pcStatus === "loading" && (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 12, animation: "pulse 1s infinite" }}>⚡</div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>Encolando el streaming...</div>
              </div>
            )}

            {pcStatus === "ok" && (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>
                  {jobTerminal?.status === "done" ? "🎮" : jobTerminal?.status === "failed" || agenteNoArranca ? "❌" : "⚡"}
                </div>
                <div style={{
                  fontSize: 14, fontWeight: 500, marginBottom: 12,
                  color: jobTerminal?.status === "failed" || agenteNoArranca ? "#d4645a" : "var(--green)",
                }}>
                  {jobTerminal?.status === "done" ? "Apollo listo — abre Artemis"
                    : jobTerminal?.status === "failed" ? "No se ha podido abrir el streaming"
                    : agenteNoArranca ? "El agente no ha arrancado"
                    : "Abriendo streaming"}
                </div>
                <div style={{
                  display: "inline-block", fontSize: 10, padding: "2px 10px", borderRadius: 99,
                  background: jobStatus === "running" ? "rgba(106,170,130,0.15)" : "rgba(255,255,255,0.06)",
                  color: jobStatus === "running" ? "var(--green)" : "var(--muted)",
                  border: `0.5px solid ${jobStatus === "running" ? "rgba(106,170,130,0.4)" : "rgba(255,255,255,0.1)"}`,
                  marginBottom: 12, letterSpacing: "0.05em",
                }}>
                  {JOB_STATUS_LABEL[jobStatus] || jobStatus || "—"}
                </div>
                {ipArtemis && (
                  <div style={{
                    marginBottom: 12, padding: "8px 10px", borderRadius: 8,
                    background: "rgba(106,170,130,0.1)", border: "0.5px solid rgba(106,170,130,0.3)",
                  }}>
                    <div style={{ fontSize: 10, color: "var(--muted2)", letterSpacing: "0.08em", textTransform: "uppercase" }}>Host para Artemis</div>
                    <div style={{ fontSize: 15, fontFamily: "monospace", color: "var(--green)", marginTop: 2 }}>{ipArtemis}</div>
                  </div>
                )}
                <div style={{ textAlign: "left", fontSize: 11, color: "var(--muted)", maxHeight: 140, overflowY: "auto" }}>
                  {jobEvents.length === 0
                    ? (agenteNoArranca
                      ? <span style={{ color: "#d4645a" }}>
                          En {Math.round(AGENTE_ARRANQUE_MAX_MS / 60_000)} minutos nadie ha recogido el
                          job: o el PC no ha llegado a encenderse, o no se ha podido lanzar el agente.
                          El job sigue en cola y se hará en cuanto el agente arranque.
                        </span>
                      : <span style={{ color: "var(--muted2)", animation: "pulse 1.5s infinite", display: "inline-block" }}>Esperando a que el agente arranque en el PC...</span>)
                    : jobEvents.map((ev, i) => (
                      <div key={i} style={{ marginBottom: 5, display: "flex", gap: 6, alignItems: "baseline" }}>
                        <span style={{ color: "var(--accent)", flexShrink: 0 }}>·</span>
                        <span style={{ color: i === jobEvents.length - 1 ? "var(--text)" : "var(--muted)" }}>
                          {STAGE_LABELS[ev.stage] || ev.stage}
                          {ev.message ? <span style={{ color: "var(--muted2)" }}> — {ev.message}</span> : null}
                        </span>
                      </div>
                    ))
                  }
                </div>
                {lineaCaja && (
                  <div style={{ marginTop: 8, fontSize: 11, textAlign: "left", color: lineaCaja.ok ? "var(--muted)" : "#d4645a" }}>
                    {lineaCaja.texto}
                  </div>
                )}
                {jobTerminal?.status === "failed" && (
                  <div style={{ marginTop: 8, fontSize: 11, color: "#d4645a", textAlign: "left" }}>
                    {jobTerminal.reason || "El agente no ha dicho por qué."}
                  </div>
                )}
                {pcAvisos.map((aviso, i) => (
                  <div key={i} style={{ marginTop: 8, fontSize: 11, color: "#d4645a", textAlign: "left" }}>{aviso}</div>
                ))}

                <button onClick={() => { setPcModal(false); setPcStatus(null); }} style={{
                  width: "100%", marginTop: 12, padding: "10px 0", background: "transparent",
                  border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
                  color: "var(--muted)", fontSize: 13, cursor: "pointer",
                  fontFamily: "'DM Sans', sans-serif",
                }}>Cerrar</button>
              </div>
            )}

            {pcStatus === "error" && (
              <div style={{ textAlign: "center", padding: "16px 0" }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>❌</div>
                <div style={{ fontSize: 14, color: "#d4645a", fontWeight: 500 }}>No se ha podido encolar el streaming</div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6, marginBottom: 16 }}>{pcError || "El backend no ha dicho por qué."}</div>
                <button onClick={() => { setPcModal(false); setPcStatus(null); }} style={{
                  padding: "8px 20px", background: "transparent",
                  border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
                  color: "var(--muted)", fontSize: 12, cursor: "pointer",
                  fontFamily: "'DM Sans', sans-serif",
                }}>Cerrar</button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── CREAR EVENTO ── */}
      {showCreateEvent && (
        <>
          <div onClick={closeEventModal} style={{
            position: "fixed", inset: 0,
            background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)",
            zIndex: 200, animation: "fadeInOverlay 0.2s ease",
          }} />
          <div style={{
            position: "fixed", top: "50%", left: "50%",
            transform: "translate(-50%, -50%)",
            background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
            borderRadius: 16, padding: "28px 32px", zIndex: 201,
            width: "min(420px, 90vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
            animation: "fadeInOverlay 0.2s ease",
          }}>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text)", marginBottom: 18, textAlign: "center" }}>
              {editingEventId ? "Editar evento de Outlook" : "Nuevo evento en Outlook"}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <input type="text" placeholder="Título" value={eventForm.subject}
                onChange={e => setEventForm(f => ({ ...f, subject: e.target.value }))}
                style={{ ...INPUT_STYLE, fontSize: 15, padding: "11px 12px" }} />

              <div>
                <div style={FIELD_LABEL_STYLE}>Fecha</div>
                <DateInput value={eventForm.date} onChange={v => setEventForm(f => ({ ...f, date: v }))} />
                <div style={{ fontSize: 11, color: "var(--muted2)", marginTop: 5 }}>
                  {eventForm.date ? formatShortDate(eventForm.date) : ""}
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={FIELD_LABEL_STYLE}>Hora</div>
                  {/* Casilla propia y no un <input type="checkbox">: el reset global
                      (`-webkit-appearance: none`) la deja invisible en Safari. */}
                  <button type="button" role="checkbox" aria-checked={!!eventForm.allDay}
                    onClick={() => setEventForm(f => ({ ...f, allDay: !f.allDay }))}
                    style={{ display: "flex", alignItems: "center", gap: 6, padding: 0, marginBottom: 6,
                      background: "transparent", border: "none", cursor: "pointer",
                      color: eventForm.allDay ? "var(--text)" : "var(--muted)", fontSize: 12,
                      fontFamily: "'DM Sans', sans-serif" }}>
                    <span style={{ width: 14, height: 14, lineHeight: "14px", borderRadius: 4,
                      textAlign: "center", fontSize: 10, color: "#0e0f11",
                      background: eventForm.allDay ? "var(--accent)" : "transparent",
                      border: `0.5px solid ${eventForm.allDay ? "var(--accent)" : "var(--border2)"}` }}>
                      {eventForm.allDay ? "✓" : ""}
                    </span>
                    Todo el día
                  </button>
                </div>
                {!eventForm.allDay && (
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <TimeInput value={eventForm.startTime} onChange={v => setEventForm(f => {
                    const [hh, mm] = v.split(":").map(Number);
                    const total = (hh * 60 + mm + 30) % (24 * 60);
                    const endTime = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
                    return { ...f, startTime: v, endTime };
                  })} />
                  <span style={{ color: "var(--muted2)", fontSize: 13 }}>→</span>
                  <TimeInput value={eventForm.endTime} onChange={v => setEventForm(f => ({ ...f, endTime: v }))} />
                </div>
                )}
              </div>

              <div>
                <div style={FIELD_LABEL_STYLE}>Ubicación</div>
                <input type="text" placeholder="Opcional" value={eventForm.location}
                  onChange={e => setEventForm(f => ({ ...f, location: e.target.value }))}
                  style={INPUT_STYLE} />
              </div>

              {!editingEventId && (
                <div>
                  <div style={FIELD_LABEL_STYLE}>Calendario</div>
                  <select value={eventForm.calendarId}
                    onChange={e => setEventForm(f => ({ ...f, calendarId: e.target.value }))}
                    style={INPUT_STYLE}>
                    <option value="">Por defecto</option>
                    {calendarsList.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}

              <div>
                <div style={FIELD_LABEL_STYLE}>URL de Alud (opcional)</div>
                <input type="url" placeholder="https://alud.deusto.es/mod/assign/view.php?id=XXXXX" value={eventForm.alud_url}
                  onChange={e => setEventForm(f => ({ ...f, alud_url: e.target.value }))}
                  style={INPUT_STYLE} />
              </div>
            </div>
            {eventCreateError && (
              <div style={{ fontSize: 12, color: "#d4645a", marginTop: 10, textAlign: "center" }}>{eventCreateError}</div>
            )}
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={closeEventModal} disabled={eventCreating} style={{
                flex: 1, padding: "10px 0", background: "transparent",
                border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
                color: "var(--muted)", fontSize: 13, cursor: "pointer",
                fontFamily: "'DM Sans', sans-serif",
              }}>Cancelar</button>
              <button onClick={submitCreateEvent} disabled={eventCreating} style={{
                flex: 1, padding: "10px 0",
                background: "var(--accent)", border: "none", borderRadius: 8,
                color: "#0e0f11", fontSize: 13, fontWeight: 600,
                cursor: eventCreating ? "not-allowed" : "pointer",
                fontFamily: "'DM Sans', sans-serif", opacity: eventCreating ? 0.6 : 1,
                transition: "all 0.2s",
              }}>{eventCreating ? (editingEventId ? "Guardando..." : "Creando...") : (editingEventId ? "Guardar" : "Crear")}</button>
            </div>
          </div>
        </>
      )}

      {/* ── ESCRIBIR IDEA ── */}
      {showTextIdea && (
        <>
          <div onClick={() => !textIdeaSubmitting && setShowTextIdea(false)} style={{
            position: "fixed", inset: 0,
            background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)",
            zIndex: 200, animation: "fadeInOverlay 0.2s ease",
          }} />
          <div style={{
            position: "fixed", top: "50%", left: "50%",
            transform: "translate(-50%, -50%)",
            background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
            borderRadius: 16, padding: "28px 32px", zIndex: 201,
            width: "min(420px, 90vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
            animation: "fadeInOverlay 0.2s ease",
          }}>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text)", marginBottom: 18, textAlign: "center" }}>
              Nueva idea por escrito
            </div>
            <textarea
              placeholder="Escribe tu idea..."
              value={textIdeaInput}
              onChange={e => setTextIdeaInput(e.target.value)}
              autoFocus
              rows={5}
              style={{ ...INPUT_STYLE, fontSize: 14, padding: "11px 12px", resize: "vertical", fontFamily: "'DM Sans', sans-serif" }}
            />
            {textIdeaError && (
              <div style={{ fontSize: 12, color: "#d4645a", marginTop: 10, textAlign: "center" }}>{textIdeaError}</div>
            )}
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setShowTextIdea(false)} disabled={textIdeaSubmitting} style={{
                flex: 1, padding: "10px 0", background: "transparent",
                border: "0.5px solid rgba(255,255,255,0.12)", borderRadius: 8,
                color: "var(--muted)", fontSize: 13, cursor: "pointer",
                fontFamily: "'DM Sans', sans-serif",
              }}>Cancelar</button>
              <button onClick={submitTextIdea} disabled={textIdeaSubmitting} style={{
                flex: 1, padding: "10px 0",
                background: "var(--accent)", border: "none", borderRadius: 8,
                color: "#0e0f11", fontSize: 13, fontWeight: 600,
                cursor: textIdeaSubmitting ? "not-allowed" : "pointer",
                fontFamily: "'DM Sans', sans-serif", opacity: textIdeaSubmitting ? 0.6 : 1,
                transition: "all 0.2s",
              }}>{textIdeaSubmitting ? "Guardando..." : "Guardar"}</button>
            </div>
          </div>
        </>
      )}

      {/* ── AJUSTES ── */}
      {healthModalOpen && (() => {
        const conclusions = conclusionesSalud;
        const overall     = veredictoSalud;
        const dot = { good: "var(--green)", warn: "var(--accent)", bad: "#d4645a", info: "var(--muted)" };
        // Agrupar las conclusiones por dominio para leerlas por bloques.
        const byDomain = {};
        for (const c of conclusions) (byDomain[c.domain] ||= []).push(c);
        return (
          <>
            <div onClick={() => setHealthModalOpen(false)} style={{
              position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)", zIndex: 200,
            }} />
            <div style={{
              position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
              background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
              borderRadius: 16, padding: "24px 26px", zIndex: 201,
              width: "min(560px, 94vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
              maxHeight: "90vh", overflowY: "auto",
            }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 18 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: dot[overall.tone] }} />
                  <div>
                    <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 15, color: "var(--text)", letterSpacing: "0.04em" }}>Análisis de salud</div>
                    <div style={{ fontSize: 12, color: dot[overall.tone] }}>{overall.label}</div>
                  </div>
                </div>
                <button onClick={() => setHealthModalOpen(false)} aria-label="Cerrar" style={{
                  background: "transparent", border: "0.5px solid var(--border2)", borderRadius: 8,
                  color: "var(--muted)", fontSize: 18, lineHeight: 1, cursor: "pointer", padding: "4px 10px",
                }}>×</button>
              </div>

              {conclusions.length === 0 ? (
                <div style={{ color: "var(--muted)", fontSize: 13, padding: "20px 0" }}>
                  Aún no hay datos de salud suficientes para sacar conclusiones. En cuanto el Apple Watch sincronice unos días, esto se irá llenando.
                </div>
              ) : (
                <>
                  {/* ── Conclusiones por dominio ── */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 22 }}>
                    {Object.entries(byDomain).map(([domain, items]) => (
                      <div key={domain}>
                        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>{domain}</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {items.map((c, i) => (
                            <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                              <span style={{ width: 7, height: 7, borderRadius: "50%", background: dot[c.tone], marginTop: 6, flexShrink: 0 }} />
                              <span style={{ fontSize: 13.5, color: "var(--text)", lineHeight: 1.5 }}>{c.text}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* ── Patrones sobre el histórico largo ── */}
                  {/* Se separan de las conclusiones de arriba a propósito: aquellas
                      miran los últimos 30 días, estas hasta un año. Al llevar la
                      ventana y la muestra escritas, se ve de un vistazo cuánto
                      respaldo tiene cada patrón. */}
                  <div style={{ borderTop: "0.5px solid var(--border)", paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12, gap: 10 }}>
                      <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase" }}>Patrones a largo plazo</div>
                      {diasPatrones > 0 && (
                        <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 10.5, color: "var(--muted2)" }}>
                          {diasPatrones} días de datos
                        </div>
                      )}
                    </div>
                    {!healthLargo && !healthLargoFallo ? (
                      <div style={{ color: "var(--muted)", fontSize: 13 }}>Analizando el histórico…</div>
                    ) : healthLargoFallo ? (
                      <div style={{ color: "var(--muted)", fontSize: 13 }}>No se pudo cargar el histórico largo.</div>
                    ) : patronesLargos.length === 0 ? (
                      <div style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>
                        Todavía no hay un patrón que aguante con el histórico entero. Hacen falta
                        al menos {HEALTH_MIN_MUESTRA_PATRONES} días en cada lado de la comparación
                        para que no sea casualidad.
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {patronesLargos.map(p => (
                          <div key={p.id} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                            <span style={{ width: 7, height: 7, borderRadius: "50%", background: dot[p.tone], marginTop: 6, flexShrink: 0 }} />
                            <span style={{ fontSize: 13.5, color: "var(--text)", lineHeight: 1.5 }}>
                              {p.text}{" "}
                              <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", whiteSpace: "nowrap" }}>
                                n={p.n}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* ── Tu año: mapa de calor y rachas sobre el mismo histórico largo ── */}
                  {/* Sin petición propia: usa la de "Patrones a largo plazo", así que
                      comparte sus estados de carga y de fallo. */}
                  <div style={{ borderTop: "0.5px solid var(--border)", paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Tu año</div>
                    {!healthLargo && !healthLargoFallo ? (
                      <div style={{ color: "var(--muted)", fontSize: 13 }}>Cargando el año…</div>
                    ) : healthLargoFallo ? (
                      <div style={{ color: "var(--muted)", fontSize: 13 }}>No se pudo cargar el histórico largo.</div>
                    ) : (
                      <AnioEnCuadritos rejilla={rejillaAnual} historico={historicoAnual} pasos={pasosAnuales}
                        reloj={healthLargoReloj} corte={corteDispositivo} rachas={rachasAnuales} />
                    )}
                  </div>

                  {/* ── Detalle: reutiliza los widgets de salud existentes ── */}
                  <div style={{ borderTop: "0.5px solid var(--border)", paddingTop: 18 }}>
                    <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 14 }}>Detalle</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                      {["health_wellness", "health_sleep", "health_hrv", "health_heart", "health_activity", "health_workouts"].map(wid => (
                        <div key={wid}>{renderWidget(wid)}</div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        );
      })()}

      {showSettings && (
        <>
          <div onClick={() => setShowSettings(false)} style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)", zIndex: 200,
          }} />
          <div style={{
            position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
            background: "#161719", border: "0.5px solid rgba(255,255,255,0.1)",
            borderRadius: 16, padding: "28px 32px", zIndex: 201,
            width: "min(340px, 90vw)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
            maxHeight: "90vh", overflowY: "auto",
          }}>
            <div style={{ marginBottom: 18, paddingBottom: 16, borderBottom: "0.5px solid var(--border)" }}>
              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Modo de vista</div>
              <div style={{ display: "flex", gap: 6 }}>
                {[["full", "Completo"], ["simple", "Simple"]].map(([mode, label]) => {
                  const active = mode === "simple" ? simpleMode : !simpleMode;
                  return (
                    <button key={mode} onClick={() => { if (active) return; toggleSimpleMode(); }} aria-pressed={active} style={{
                      flex: 1, padding: "6px 0",
                      background: active ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                      border: `0.5px solid ${active ? "var(--accent)" : "var(--border2)"}`,
                      borderRadius: 6, color: active ? "var(--accent)" : "var(--muted)",
                      fontSize: 12, fontWeight: active ? 600 : 400,
                      cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
                    }}>{label}</button>
                  );
                })}
              </div>
              <div style={{ fontSize: 10, color: "var(--muted2)", marginTop: 6, lineHeight: 1.4 }}>
                Cada modo recuerda sus propios widgets. {simpleMode
                  ? "El modo simple se adapta a la orientación del móvil (vertical / horizontal)."
                  : "Estás editando los del modo completo."}
              </div>
            </div>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 13, color: "var(--text)", marginBottom: 14, letterSpacing: "0.04em" }}>
              Widgets · {simpleMode ? "modo simple" : "modo completo"}
            </div>
            {/* Columnas y distribución solo aplican al grid del modo completo. */}
            {!simpleMode && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Columnas</div>
                <div style={{ display: "flex", gap: 6 }}>
                  {[2, 3].map(n => (
                    <button key={n} onClick={() => changeNumColumns(n)} aria-label={`${n} columnas`} aria-pressed={numColumns === n} style={{
                      flex: 1, padding: "6px 0",
                      background: numColumns === n ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                      border: `0.5px solid ${numColumns === n ? "var(--accent)" : "var(--border2)"}`,
                      borderRadius: 6, color: numColumns === n ? "var(--accent)" : "var(--muted)",
                      fontSize: 12, fontWeight: numColumns === n ? 600 : 400,
                      cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
                    }}>{n}</button>
                  ))}
                </div>
              </div>
            )}
            {!simpleMode && (
              <button onClick={() => { setShowSettings(false); setIsEditMode(true); }} style={{
                width: "100%", marginBottom: 14, padding: "9px 0",
                background: "rgba(200,169,110,0.1)", border: "0.5px solid rgba(200,169,110,0.35)",
                borderRadius: 8, color: "var(--accent)", fontSize: 12, cursor: "pointer",
                fontFamily: "'DM Sans', sans-serif", letterSpacing: "0.03em",
              }}>Editar distribución →</button>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {(simpleMode ? simpleWidgetConfig : widgetConfig).map((w, i, arr) => (
                <div key={w.id} style={{
                  display: "flex", alignItems: "center", gap: 10,
                  padding: "8px 10px", borderRadius: 8,
                  background: "rgba(255,255,255,0.03)", border: "0.5px solid rgba(255,255,255,0.06)",
                }}>
                  {/* Pinta una casilla, así que se anuncia como tal: sin esto era un botón
                      sin nombre ni estado, imposible de distinguir de los otros veinte. */}
                  <button onClick={() => toggleWidget(w.id)} role="checkbox" aria-checked={w.visible}
                    aria-label={`Mostrar ${w.label}`} style={{
                    width: 16, height: 16, borderRadius: 4,
                    border: `0.5px solid ${w.visible ? "var(--accent)" : "rgba(255,255,255,0.2)"}`,
                    background: w.visible ? "var(--accent)" : "transparent",
                    cursor: "pointer", flexShrink: 0, padding: 0,
                  }} />
                  <span style={{ flex: 1, fontSize: 13, color: w.visible ? "var(--text)" : "var(--muted)", fontFamily: "'DM Sans', sans-serif" }}>{w.label}</span>
                  <div style={{ display: "flex", gap: 0 }}>
                    <button onClick={() => moveWidget(w.id, -1)} disabled={i === 0} aria-label={`Subir ${w.label}`} style={{
                      background: "transparent", border: "none",
                      color: i === 0 ? "rgba(255,255,255,0.15)" : "var(--muted)",
                      cursor: i === 0 ? "default" : "pointer", fontSize: 13, padding: "2px 6px",
                    }}>↑</button>
                    <button onClick={() => moveWidget(w.id, 1)} disabled={i === arr.length - 1} aria-label={`Bajar ${w.label}`} style={{
                      background: "transparent", border: "none",
                      color: i === arr.length - 1 ? "rgba(255,255,255,0.15)" : "var(--muted)",
                      cursor: i === arr.length - 1 ? "default" : "pointer", fontSize: 13, padding: "2px 6px",
                    }}>↓</button>
                  </div>
                </div>
              ))}
            </div>
            {/* ── Sección entrenamiento ── */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Entrenamiento</div>

              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Días de entrenamiento</div>
                <div style={{ display: "flex", gap: 4 }}>
                  {[["L",1],["M",2],["X",3],["J",4],["V",5],["S",6],["D",0]].map(([label, d]) => {
                    const active = trainingDays.includes(d);
                    return (
                      <button key={d} aria-label={DAYS_ES[d]} aria-pressed={active} onClick={() => {
                        const next = active ? trainingDays.filter(x => x !== d) : [...trainingDays, d];
                        setTrainingDays(next);
                        localStorage.setItem("la_training_days", JSON.stringify(next));
                      }} style={{
                        width: 30, height: 30, borderRadius: 6, border: "0.5px solid",
                        borderColor: active ? "var(--accent)" : "var(--border2)",
                        background: active ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                        color: active ? "var(--accent)" : "var(--muted)",
                        fontSize: 11, fontWeight: active ? 600 : 400,
                        cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
                      }}>{label}</button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>€ / hora</div>
                  <input type="number" min="0" step="0.5" value={trainingSettingsPrice}
                    onChange={e => setTrainingSettingsPrice(e.target.value)}
                    style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Sesiones / cobro</div>
                  <input type="number" min="1" step="1" value={trainingSettingsSpp}
                    onChange={e => setTrainingSettingsSpp(e.target.value)}
                    style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                </div>
                <div style={{ display: "flex", alignItems: "flex-end" }}>
                  <button disabled={trainingSettingsSaving} onClick={() => updateTrainingClient({
                    price_per_hour: parseFloat(trainingSettingsPrice),
                    sessions_per_payment: parseInt(trainingSettingsSpp),
                  })} style={{ padding: "6px 12px", background: "var(--accent)", border: "none", borderRadius: 6, color: "#0e0f11", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                    Guardar
                  </button>
                </div>
              </div>
              {trainingError && (
                <div style={{ fontSize: 12, color: "#d4645a", marginBottom: 10 }}>{trainingError}</div>
              )}

              <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>Sesiones recientes</div>
              {(!training?.all_recent_sessions || training.all_recent_sessions.length === 0) ? (
                <div style={{ fontSize: 12, color: "var(--muted2)" }}>Sin sesiones</div>
              ) : training.all_recent_sessions.map((s, i, arr) => (
                <div key={s.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "5px 0", borderBottom: i < arr.length - 1 ? "0.5px solid var(--border)" : "none" }}>
                  <div>
                    <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: "var(--text)" }}>{formatShortDate(s.date)}</span>
                    <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 8 }}>{s.duration_hours}h</span>
                  </div>
                  <button onClick={() => deleteTrainingSession(s.id)} aria-label={`Borrar la sesión del ${formatShortDate(s.date)}`} style={{
                    background: "transparent", border: "none", color: "var(--muted2)", fontSize: 12,
                    cursor: "pointer", padding: "2px 6px", lineHeight: 1,
                  }}>✕</button>
                </div>
              ))}
            </div>

            {/* ── Sección composición corporal ── */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Composición corporal</div>
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Objetivo peso (kg)</div>
                  <input type="number" min="40" max="150" step="0.1" value={bodyGoalWeight}
                    onChange={e => setBodyGoalWeight(e.target.value)}
                    style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Objetivo % grasa</div>
                  <input type="number" min="3" max="40" step="0.1" value={bodyGoalFat} placeholder="—"
                    onChange={e => setBodyGoalFat(e.target.value)}
                    style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                </div>
                <div style={{ display: "flex", alignItems: "flex-end" }}>
                  <button onClick={() => {
                    const goals = { targetWeight: parseFloat(bodyGoalWeight) || 67, targetBodyFat: bodyGoalFat !== "" ? parseFloat(bodyGoalFat) : null };
                    setBodyGoals(goals);
                    localStorage.setItem("la_body_goals", JSON.stringify(goals));
                  }} style={{ padding: "6px 12px", background: "var(--accent)", border: "none", borderRadius: 6, color: "#0e0f11", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                    Guardar
                  </button>
                </div>
              </div>
              <div style={{ fontSize: 11, color: "var(--muted2)", lineHeight: 1.5 }}>Fase de definición: el dashboard prioriza bajar % grasa conservando masa magra.</div>
            </div>

            {/* ── Cambio de dispositivo de salud ── */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Dispositivo de salud</div>
              {corteDispositivo ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <div style={{ fontSize: 12, color: "var(--text)" }}>
                    Datos del aparato actual desde <strong>{isoToDdMmYyyy(corteDispositivo)}</strong>
                    {healthAjustes?.dispositivo ? ` · ${healthAjustes.dispositivo}` : ""}
                  </div>
                  <button onClick={() => guardarCambioDispositivo({ cambio_dispositivo: null, dispositivo: null })}
                    disabled={dispositivoGuardando}
                    style={{ marginLeft: "auto", padding: "4px 10px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--muted)", fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                    Quitar
                  </button>
                </div>
              ) : (
                <>
                {cambioSugerido && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, padding: "8px 10px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6 }}>
                    <div style={{ fontSize: 11, color: "var(--muted)", lineHeight: 1.5 }}>
                      Parece que cambiaste de aparato el <strong style={{ color: "var(--text)" }}>{isoToDdMmYyyy(cambioSugerido.fecha)}</strong>:
                      {" "}{cambioSugerido.etiquetas.join(", ")} dejaron de llegar a la vez y el resto sigue entrando.
                    </div>
                    <button onClick={() => setDispositivoFecha(cambioSugerido.fecha)}
                      style={{ marginLeft: "auto", flexShrink: 0, padding: "4px 10px", background: "var(--surface)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                      Usar
                    </button>
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Fecha del cambio</div>
                    <input type="date" value={dispositivoFecha} max={isoHoy()}
                      onChange={e => setDispositivoFecha(e.target.value)}
                      style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Aparato</div>
                    <input type="text" value={dispositivoNombre} maxLength={64} placeholder="Amazfit Helio Strap"
                      onChange={e => setDispositivoNombre(e.target.value)}
                      style={{ width: "100%", padding: "6px 8px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 6, color: "var(--text)", fontSize: 12, fontFamily: "'DM Sans', sans-serif" }} />
                  </div>
                  <div style={{ display: "flex", alignItems: "flex-end" }}>
                    <button onClick={() => guardarCambioDispositivo({ cambio_dispositivo: dispositivoFecha, dispositivo: dispositivoNombre })}
                      disabled={dispositivoGuardando || !dispositivoFecha}
                      style={{ padding: "6px 12px", background: dispositivoFecha ? "var(--accent)" : "var(--surface2)", border: "none", borderRadius: 6, color: dispositivoFecha ? "#0e0f11" : "var(--muted2)", fontSize: 12, fontWeight: 600, cursor: dispositivoFecha ? "pointer" : "default", fontFamily: "'DM Sans', sans-serif" }}>
                      Guardar
                    </button>
                  </div>
                </div>
                </>
              )}
              <AvisoEscritura texto={dispositivoError} estilo={{ marginTop: 0, marginBottom: 8 }} />
              <div style={{ fontSize: 11, color: "var(--muted2)", lineHeight: 1.5 }}>
                Las puntuaciones comparan cada día contra tu propia historia (HRV, respiración, FC en reposo).
                Marcar el cambio evita que la referencia se haga con datos del aparato anterior, que mide distinto.
                El histórico no se borra: sigue en las gráficas, solo deja de servir de referencia.
              </div>
            </div>

            {/* ── Notificaciones ── */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Notificaciones</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <button disabled={permisoNotificaciones() === "no_hay"} onClick={() => {
                  const permiso = permisoNotificaciones();
                  if (permiso === "default") {
                    Notification.requestPermission().then(perm => {
                      if (perm === "granted") {
                        localStorage.setItem("la_notifications", "true");
                        setNotificationsEnabled(true);
                      } else {
                        localStorage.setItem("la_notifications", "false");
                        setNotificationsEnabled(false);
                      }
                    });
                  } else if (permiso === "granted") {
                    localStorage.setItem("la_notifications", "false");
                    setNotificationsEnabled(false);
                  }
                }} style={{
                  padding: "6px 12px",
                  background: notificationsEnabled ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                  border: `0.5px solid ${notificationsEnabled ? "var(--accent)" : "var(--border2)"}`,
                  borderRadius: 6,
                  color: notificationsEnabled ? "var(--accent)" : "var(--muted)",
                  fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
                }}>
                  {notificationsEnabled ? "Activadas" : "Desactivadas"}
                </button>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                  {{
                    granted: "Evento en 15 min, job completado",
                    denied:  "Permisos denegados",
                    default: "Pulsa para solicitar permiso",
                    // Safari en el iPhone solo tiene notificaciones con la app instalada.
                    no_hay:  "Este navegador no tiene notificaciones (en el iPhone, solo con la app en la pantalla de inicio)",
                  }[permisoNotificaciones()]}
                </span>
              </div>
            </div>

            {/* ── Resumen diario ── */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Resumen diario</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <button
                  onClick={() => guardarBriefAjustes({ activo: !briefCfg?.activo })}
                  disabled={!briefCfg || briefGuardando}
                  style={{
                    padding: "6px 12px",
                    background: briefCfg?.activo ? "rgba(200,169,110,0.15)" : "var(--surface2)",
                    border: `0.5px solid ${briefCfg?.activo ? "var(--accent)" : "var(--border2)"}`,
                    borderRadius: 6,
                    color: briefCfg?.activo ? "var(--accent)" : "var(--muted)",
                    fontSize: 12, cursor: !briefCfg || briefGuardando ? "default" : "pointer",
                    fontFamily: "'DM Sans', sans-serif",
                  }}>
                  {!briefCfg ? "Comprobando…" : briefCfg.activo ? "Activado" : "Desactivado"}
                </button>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                  {!briefCfg ? "abre y actualiza el estado del sistema"
                    : briefCfg.activo ? "El correo con los datos del día sale al despertarte"
                    : "No saldrá ningún correo hasta que lo vuelvas a activar"}
                </span>
              </div>
              {/* La pausa se agota sola: es lo que separa "me voy una semana" de
                  "no lo quiero más", y evita tener que acordarse de reactivarlo. */}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>Pausar hasta</span>
                <div style={{ width: 130 }}>
                  <DateInput
                    value={briefCfg?.pausado_hasta || ""}
                    onChange={iso => guardarBriefAjustes({ pausado_hasta: iso })}
                  />
                </div>
                {briefCfg?.pausado && (
                  <button onClick={() => guardarBriefAjustes({ pausado_hasta: null })} disabled={briefGuardando} style={{
                    background: "transparent", border: "none", padding: 0,
                    cursor: briefGuardando ? "default" : "pointer",
                    color: "var(--accent)", fontSize: 11, fontFamily: "'DM Sans', sans-serif",
                  }}>Quitar pausa</button>
                )}
              </div>
              <div style={{ fontSize: 11, color: "var(--muted2)", marginTop: 6 }}>
                Último día sin resumen, incluido. Después vuelve solo.
              </div>
              <AvisoEscritura texto={briefError} />
            </div>

            {/* ── Estado del sistema ── */}
            {/* El panel entero se mudó a la zona dev (docs/ZONA_DEV.md). Aquí queda el
                semáforo de una línea, que es lo que se mira deprisa desde el móvil: si
                dice que algo va mal, el detalle está a un toque. */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase" }}>Estado del sistema</div>
                <button onClick={cargarEstadoSistema} disabled={sysLoading} style={{
                  background: "transparent", border: "0.5px solid var(--border2)", borderRadius: 6,
                  color: "var(--muted)", fontSize: 11, cursor: sysLoading ? "default" : "pointer",
                  padding: "3px 8px", fontFamily: "'DM Sans', sans-serif",
                }}>{sysLoading ? "Comprobando…" : "Actualizar"}</button>
              </div>
              {(() => {
                const resumen = resumenEstado
                  ? resumenEstado(sysStatus, filasEstadoDelDashboard)
                  : { tono: "muted", texto: "comprobando…" };
                const color = { green: "var(--green)", accent: "var(--accent)", red: "#d4645a", muted: "var(--muted2)" };
                return (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: color[resumen.tono], flexShrink: 0 }} />
                    <span style={{ fontSize: 12, color: "var(--muted)", flex: 1 }}>{resumen.texto}</span>
                    <button onClick={() => { setShowSettings(false); setZonaDev(true); }} style={{
                      background: "transparent", border: "none", padding: 0, cursor: "pointer",
                      color: "var(--accent)", fontSize: 11, fontFamily: "'DM Sans', sans-serif",
                    }}>Zona dev →</button>
                  </div>
                );
              })()}
            </div>

            {/* ── Datos ── */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 11, color: "var(--muted2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12 }}>Datos</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button onClick={exportData} disabled={exporting} style={{
                  padding: "6px 12px",
                  background: "var(--surface2)", border: "0.5px solid var(--border2)",
                  borderRadius: 6, color: exporting ? "var(--muted2)" : "var(--muted)",
                  fontSize: 12, cursor: exporting ? "default" : "pointer", fontFamily: "'DM Sans', sans-serif",
                }}>
                  {exporting ? "Exportando…" : "Exportar backup"}
                </button>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>Descarga un JSON con todos tus datos</span>
              </div>
              {exportError && (
                <div style={{ fontSize: 12, color: "#d4645a", marginTop: 8 }}>{exportError}</div>
              )}
            </div>

            {/* ── Logout ── */}
            <div style={{ borderTop: "0.5px solid var(--border)", marginTop: 16, paddingTop: 16 }}>
              <button onClick={() => {
                localStorage.removeItem("la_token");
                window.location.reload();
              }} style={{
                width: "100%", padding: "9px 0",
                background: "rgba(212,100,90,0.1)", border: "0.5px solid rgba(212,100,90,0.3)",
                borderRadius: 8, color: "#d4645a", fontSize: 13, cursor: "pointer",
                fontFamily: "'DM Sans', sans-serif", fontWeight: 500,
              }}>
                Cerrar sesión
              </button>
            </div>

            <button onClick={() => setShowSettings(false)} style={{
              marginTop: 12, width: "100%", padding: "9px 0",
              background: "transparent", border: "0.5px solid rgba(255,255,255,0.12)",
              borderRadius: 8, color: "var(--muted)", fontSize: 13, cursor: "pointer",
              fontFamily: "'DM Sans', sans-serif",
            }}>Cerrar</button>
          </div>
        </>
      )}

      {/* ── PANEL LATERAL DE CLASES ── */}
      {classesOpen && (
        <>
          <div onClick={() => setClassesOpen(false)} style={{
            position: "fixed", inset: 0,
            background: "rgba(0,0,0,0.55)", backdropFilter: "blur(4px)",
            zIndex: 100, animation: "fadeInOverlay 0.25s ease",
          }} />
          <div style={{
            position: "fixed", top: 0, right: 0, bottom: 0,
            width: "min(420px, 92vw)", background: "#161719",
            borderLeft: "0.5px solid rgba(255,255,255,0.08)",
            zIndex: 101, display: "flex", flexDirection: "column",
            animation: "slideInRight 0.3s cubic-bezier(0.22,1,0.36,1)",
            boxShadow: "-20px 0 60px rgba(0,0,0,0.4)",
          }}>
            {/* Header panel */}
            <div style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "24px 24px 16px", borderBottom: "0.5px solid rgba(255,255,255,0.07)",
            }}>
              <div>
                <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 16, color: "var(--accent2)" }}>
                  🎓 Clases de hoy
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                  {todayClasses.length} {todayClasses.length === 1 ? "clase" : "clases"}
                </div>
              </div>
              <button onClick={() => setClassesOpen(false)} aria-label="Cerrar" style={{
                background: "none", border: "none", color: "var(--muted)",
                fontSize: 20, cursor: "pointer", padding: "4px 8px", borderRadius: 6, lineHeight: 1,
              }}
                onMouseEnter={e => e.target.style.color = "var(--text)"}
                onMouseLeave={e => e.target.style.color = "var(--muted)"}
              >×</button>
            </div>

            {/* Timeline clases */}
            <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px" }}>
              <div style={{ display: "flex", flexDirection: "column" }}>
                {todayClasses
                  .sort((a, b) => new Date(a.start) - new Date(b.start))
                  .map((ev, i, arr) => {
                    const past   = isPast(ev.end);
                    const active = isActive(ev.start, ev.end);
                    const nodeColor = active ? "var(--accent2)" : past ? "var(--muted2)" : "#8bb4d4";
                    return (
                      <div key={ev.id || i} style={{ display: "flex", gap: 16, position: "relative", paddingBottom: i < arr.length - 1 ? 24 : 0 }}>
                        {i < arr.length - 1 && (
                          <div style={{ position: "absolute", left: 7, top: 18, width: 1, bottom: 0, background: "rgba(139,180,212,0.2)" }} />
                        )}
                        <div style={{ flexShrink: 0, marginTop: 2 }}>
                          <div style={{
                            width: 15, height: 15, borderRadius: "50%", background: nodeColor,
                            boxShadow: active ? "0 0 10px rgba(139,180,212,0.7)" : "none",
                            animation: active ? "nodeGlow 2s infinite" : "none",
                            border: `1.5px solid ${nodeColor}`,
                          }} />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 4 }}>
                            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: active ? "var(--accent2)" : "var(--muted)" }}>
                              {formatTime(ev.start)} – {formatTime(ev.end)}
                            </span>
                            {active && (
                              <span style={{ fontSize: 9, background: "rgba(139,180,212,0.15)", color: "var(--accent2)", borderRadius: 4, padding: "1px 6px", letterSpacing: "0.06em", textTransform: "uppercase" }}>
                                En curso
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 500, color: past ? "var(--muted)" : "var(--text)", marginBottom: ev.location ? 2 : 0 }}>
                            {ev.title}
                          </div>
                          {ev.location && (
                            <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>📍 {ev.location}</div>
                          )}
                          <DepartureWidget ev={{ ...ev, loc: ev.location }} {...propsSalida} />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Contenedor de guías de alineación (snap guides) */}
      <div id="snap-guides" style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 801 }} />
    </>
  );
}

// ── ESTILOS ───────────────────────────────────────────────────────
const s = {
  dashboard: { display: "flex", flexDirection: "column", minHeight: "100vh", padding: 20, gap: 16, background: "var(--bg)" },
  headerBloque: { display: "flex", flexDirection: "column", gap: 12, paddingBottom: 16, borderBottom: "0.5px solid var(--border)", minWidth: 0 },
  header: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12 },
  clock: { fontFamily: "'DM Mono', monospace", fontSize: 56, fontWeight: 400, letterSpacing: -2, color: "var(--text)", lineHeight: 1 },
  date: { fontSize: 15, color: "var(--muted)", marginTop: 4, letterSpacing: "0.05em", textTransform: "uppercase" },
  card: { background: "var(--surface)", border: "0.5px solid var(--border)", borderRadius: 12, padding: "16px 20px", boxSizing: "border-box", width: "100%" },
  sectionLabel: { fontSize: 12, fontWeight: 500, letterSpacing: "0.15em", textTransform: "uppercase", color: "var(--muted2)", marginBottom: 12 },
  timelineWrapper: { overflowX: "auto", paddingBottom: 4 },
  timeline: { display: "flex", alignItems: "flex-start", minWidth: 500, padding: "8px 0 16px", position: "relative" },
  timelineItem: { display: "flex", flexDirection: "column", alignItems: "center", flex: 1, position: "relative", cursor: "pointer" },
  connectorLine: { position: "absolute", top: 9, left: "50%", width: "100%", height: 0.5, background: "var(--node-line)", zIndex: 0 },
  node: { width: 18, height: 18, borderRadius: "50%", border: "1.5px solid var(--accent)", background: "var(--bg)", zIndex: 1, position: "relative", flexShrink: 0, transition: "all 0.2s", cursor: "pointer" },
  nodeActive: { background: "var(--accent)", animation: "nodeGlow 2s infinite" },
  nodePast: { borderColor: "var(--muted2)", background: "var(--muted2)", width: 12, height: 12, margin: "3px 0" },
  nodeFuture: { borderColor: "var(--border2)" },
  nodeLabel: { marginTop: 10, textAlign: "center", maxWidth: 80 },
  nodeTime:  { fontFamily: "'DM Mono', monospace", fontSize: 12, color: "var(--muted)" },
  nodeTitle: { fontSize: 13, color: "var(--text)", marginTop: 2, lineHeight: 1.3 },
  nodeTitleActive: { color: "var(--accent)", fontWeight: 500 },
  eventDetail: { background: "var(--surface2)", border: "0.5px solid var(--border2)", borderLeft: "2px solid var(--accent)", borderRadius: 8, padding: "12px 16px", marginTop: 4, display: "flex", justifyContent: "space-between", alignItems: "center" },
  eventDetailTitle: { fontSize: 17, fontWeight: 500, color: "var(--text)" },
  eventDetailSub:   { fontSize: 14, color: "var(--muted)", marginTop: 3 },
  eventDetailTime:  { fontFamily: "'DM Mono', monospace", fontSize: 24, color: "var(--accent)" },
  eventRow: { display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 8, border: "0.5px solid var(--border)", background: "var(--surface2)", cursor: "pointer" },
  eventDot: { width: 6, height: 6, borderRadius: "50%", background: "var(--accent2)", flexShrink: 0 },
  eventRowTime:  { fontFamily: "'DM Mono', monospace", fontSize: 13, color: "var(--muted)", minWidth: 88 },
  eventRowTitle: { fontSize: 15, color: "var(--text)", flex: 1 },
  eventRowLoc:   { fontSize: 13, color: "var(--muted)" },
  entregaRow: { display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 8, border: "0.5px solid var(--border)", background: "var(--surface2)", cursor: "pointer" },
  urgencyBar: { width: 3, height: 36, borderRadius: 2, flexShrink: 0 },
  entregaTitle:    { fontSize: 15, fontWeight: 500, color: "var(--text)" },
  entregaSubject:  { fontSize: 13, color: "var(--muted)", marginTop: 2 },
  entregaCountdown: { textAlign: "right", flexShrink: 0 },
  daysNum:  { fontFamily: "'DM Mono', monospace", fontSize: 24, fontWeight: 400, lineHeight: 1 },
  daysLabel: { fontSize: 12, color: "var(--muted)", display: "block", marginTop: 1 },
  ideaCard: { background: "var(--surface2)", border: "0.5px solid var(--border)", borderRadius: 8, padding: "12px 14px", cursor: "pointer" },
  ideaKey: { fontSize: 15, fontWeight: 500, color: "var(--text)", display: "flex", alignItems: "center", gap: 8, justifyContent: "space-between" },
  ideaTag: { fontSize: 12, color: "var(--muted)", background: "var(--surface)", padding: "2px 8px", borderRadius: 4, letterSpacing: "0.05em", flexShrink: 0 },
  ideaChevron: { fontSize: 12, color: "var(--muted2)", transition: "transform 0.3s", flexShrink: 0 },
  ideaFull: { fontSize: 14, color: "var(--muted)", marginTop: 8, lineHeight: 1.6 },
  // Los dos botones de cada cosa del parte de la noche. No es `newIdeaBtn`: ése nace a
  // ancho completo porque es el de «Grabar idea», que se come el widget entero, y aquí
  // hay DOS por cada cosa de una lista — a ancho completo el parte se convertía en una
  // columna de botones gigantes con los asuntos perdidos entre medias.
  botonNoche: { marginTop: 0, padding: "4px 12px", background: "transparent",
    border: "0.5px dashed rgba(255,255,255,0.12)", borderRadius: 8, color: "#5a5850",
    fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
    transition: "all 0.2s" },
  newIdeaBtn: { width: "100%", marginTop: 10, padding: 8, background: "transparent", border: "0.5px dashed rgba(255,255,255,0.12)", borderRadius: 8, color: "#5a5850", fontSize: 14, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", transition: "all 0.2s" },
  footer: { display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 12, borderTop: "0.5px solid var(--border)", fontSize: 13, color: "var(--muted2)" },
  statusDot: { display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: "var(--green)", marginRight: 6, animation: "pulse 2s infinite", verticalAlign: "middle" },
  appTabActive: { fontFamily: "'DM Mono', monospace", fontSize: 12, padding: "2px 8px", borderRadius: 4, background: "var(--accent)", color: "#0e0f11", letterSpacing: "0.05em", userSelect: "none" },
  appTabInactive: { fontFamily: "'DM Mono', monospace", fontSize: 12, padding: "2px 8px", borderRadius: 4, border: "0.5px solid var(--border2)", color: "var(--muted)", cursor: "pointer", letterSpacing: "0.05em", transition: "color 0.15s, border-color 0.15s" },
};


