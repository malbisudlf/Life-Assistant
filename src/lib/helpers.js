// ── HELPERS PUROS DEL DASHBOARD ──────────────────────────────────
// Extraídos de Dashboard.jsx para poder testearlos de forma aislada.

import { marcaDeCorte } from "./voz.js";

// ── Fechas ───────────────────────────────────────────────────────
export function isToday(dateStr) {
  const d = new Date(dateStr);
  const t = new Date();
  return d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() && d.getDate() === t.getDate();
}
export function isFuture(dateStr) { return new Date(dateStr) > new Date(); }
export function isPast(dateStr) { return new Date(dateStr) < new Date(); }
export function isActive(startStr, endStr) {
  const now = new Date();
  return new Date(startStr) <= now && new Date(endStr) >= now;
}
/** El evento que enseña el detalle del widget «Hoy»: el que se pulsó, si sigue estando
 *  entre los de hoy; si no, el que está en curso, y si tampoco, el primero.
 *
 *  Se busca por id en los eventos de ESTE render, nunca se guarda una copia: la copia se
 *  quedaba con la hora vieja tras editar el evento, y el ✎ volvía a rellenar el
 *  formulario con ella, así que guardar sin mirar deshacía la edición. */
export function eventoDelDetalle(eventosDeHoy, idElegido) {
  const lista = eventosDeHoy || [];
  return (idElegido != null && lista.find(e => e.id === idElegido))
    || lista.find(e => e.active) || lista[0];
}
export function daysUntil(dateStr) {
  return Math.ceil((new Date(dateStr) - new Date()) / (1000 * 60 * 60 * 24));
}
export function formatTime(dateStr) {
  const d = new Date(dateStr);
  return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
}
export function formatUpcomingTime(dateStr) {
  const d = new Date(dateStr);
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const DAYS = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];
  if (isToday(dateStr)) return formatTime(dateStr);
  if (d.toDateString() === tomorrow.toDateString()) return `Mañana ${formatTime(dateStr)}`;
  return `${DAYS[d.getDay()]} ${formatTime(dateStr)}`;
}
export function urgencyColor(days) {
  if (days <= 3) return "#d4645a";
  if (days <= 7) return "#c8a45a";
  return "#6aaa82";
}
export function formatShortDate(dateStr) {
  if (!dateStr) return "";
  const [, m, d] = dateStr.split("-").map(Number);
  // No toda fecha que llega aquí viene garantizada como "YYYY-MM-DD" (p.ej. la serie de
  // Indexa Capital): un mes fuera de 1-12 rompía toda la página, porque MONTHS_ES[m-1]
  // salía undefined y .slice petaba sin que nada por encima lo capturara (entonces no
  // había ErrorBoundary; hoy lo hay por widget, pero sigue siendo mejor "—" que un widget
  // caído).
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isFinite(d)) return "—";
  return `${d} ${MONTHS_ES[m - 1].slice(0, 3)}`;
}

export const DAYS_ES       = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
export const DAYS_SHORT_ES = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];
export const MONTHS_ES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];

// Día de la semana corto ("Lun", "Mar"…) de una fecha ISO "YYYY-MM-DD".
// Se parsea como medianoche LOCAL para que no baile de día según la zona.
export function weekdayShort(isoDate) {
  const d = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : DAYS_SHORT_ES[d.getDay()];
}

export function isoToDdMmYyyy(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Marca de tiempo de una entrada del registro del backend, en hora local. Lo de hoy
// solo lleva la hora: lo que se busca casi siempre es "¿y esto cuándo ha sido?", y las
// entradas van ordenadas de más reciente a más antigua.
export function formatLogTime(iso, ahora = new Date()) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hora = `${formatTime(d)}:${String(d.getSeconds()).padStart(2, "0")}`;
  if (d.toDateString() === ahora.toDateString()) return hora;
  return `${d.getDate()} ${MONTHS_ES[d.getMonth()].slice(0, 3)} ${hora}`;
}

// ── Salud ────────────────────────────────────────────────────────
export function hoursToHM(h) {
  if (h == null || isNaN(h)) return "—";
  // A minutos ANTES de separar horas: truncar primero y redondear después dejaba
  // «7h 60m» en los últimos 30 s de cada hora, y las medias de sueño caen ahí a menudo.
  const total = Math.round(h * 60);
  const hrs   = Math.floor(total / 60);
  const mins  = total % 60;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

// Horas de sueño efectivas de una fila de sleep_analysis: el valor guardado si lo
// hay y, si no, la suma de las fases. Vivía copiado en tres sitios (el motor de
// conclusiones, el memo de métricas del Dashboard y el widget de sueño), con el
// riesgo de que las copias se separaran.
export function sleepHours(d) {
  if (!d) return 0;
  if (d.value && d.value > 0) return Number(d.value);
  if (d.extra?.asleep > 0) return Number(d.extra.asleep);
  return (Number(d.extra?.deep)  || 0) + (Number(d.extra?.rem)  || 0)
       + (Number(d.extra?.light) || 0) + (Number(d.extra?.core) || 0);
}

// Desglose de la puntuación de sueño. Mismo patrón que `wellnessBreakdown`: el
// desglose es la ÚNICA fuente de verdad de los umbrales y `sleepScore` se limita a
// sumarlo. Cuando el tooltip del widget tenía su propia copia de estas reglas se le
// coló otra vez el bug histórico del `h >= 1` en la hora de acostarse: enseñaba una
// penalización de -10 pts para las 22:00–23:00 que la puntuación real no aplicaba,
// así que las filas no cuadraban con su propio total. Con una sola fuente ya no
// puede volver a desincronizarse.
// Devuelve null si no hay noche suficiente que puntuar, y `{ filas, cap }` si la hay.
export function sleepBreakdown(total, deep, rem, awake, sleepStart) {
  if (!total || total < 0.5) return null;
  const filas = [];
  // Un valor de fase 0 (o ausente) no puntúa como "mal", sino como "sin dato".
  const pct = parte => parte ? (parte / total) * 100 : null;

  // Duración (40 pts) — objetivo 8h para adulto joven
  const durPts = total >= 8 && total <= 9.5 ? 40 : total >= 7.5 ? 34 : total >= 7 ? 26 : total >= 6 ? 16 : 6;
  filas.push({ label: "Duración", detail: hoursToHM(total), pts: durPts, max: 40 });

  // Sueño profundo (25 pts)
  const dp = pct(deep);
  const deepPts = dp == null ? 12 : dp >= 13 && dp <= 23 ? 25 : dp >= 10 ? 19 : dp >= 7 ? 13 : 6;
  filas.push({ label: "Sueño profundo", detail: deep != null ? `${Math.round(dp ?? 0)}% · ${hoursToHM(deep)}` : "–", pts: deepPts, max: 25 });

  // REM (25 pts)
  const rp = pct(rem);
  const remPts = rp == null ? 12 : rp >= 20 && rp <= 25 ? 25 : rp >= 15 ? 19 : rp >= 10 ? 13 : 6;
  filas.push({ label: "REM", detail: rem != null ? `${Math.round(rp ?? 0)}% · ${hoursToHM(rem)}` : "–", pts: remPts, max: 25 });

  // Tiempo despierto (10 pts)
  const ap = awake ? (awake / total) * 100 : 0;
  const awakePts = ap < 5 ? 10 : ap < 10 ? 7 : ap < 15 ? 4 : 0;
  filas.push({ label: "Tiempo despierto", detail: awake != null ? `${Math.round(ap)}% · ${hoursToHM(awake)}` : "–", pts: awakePts, max: 10 });

  // Penalización por hora de acostarse. Las horas 0–5 son "pasada medianoche"; de
  // las 6 en adelante es tarde/noche del día anterior y NO se penaliza (el `h >= 1`
  // "equivalente" castigaba las 22:00 igual que la 01:00 — ver CLAUDE.md).
  if (sleepStart) {
    const h = parseInt(String(sleepStart).slice(0, 2), 10);
    const pen = h >= 2 && h < 6 ? -15 : h === 1 ? -10 : h === 0 ? -5 : 0;
    if (pen < 0) filas.push({ label: "Hora de acostarse", detail: String(sleepStart).slice(0, 5), pts: pen, max: 0 });
  }

  // Techo por duración: dormir poco no puede dar una nota alta por muy buenas que
  // sean las fases.
  const cap = total >= 8 ? 100 : total >= 7.5 ? 82 : total >= 7 ? 68 : 52;
  return { filas, cap };
}

export function sleepScore(total, deep, rem, awake, sleepStart, recoveryMod = 0) {
  const b = sleepBreakdown(total, deep, rem, awake, sleepStart);
  if (!b) return null;
  const bruto = b.filas.reduce((s, f) => s + f.pts, 0);
  return Math.min(b.cap, Math.max(0, Math.round(bruto + recoveryMod)));
}

// Penalización por señales fisiológicas de recuperación deficiente (hasta -20 pts).
// Compara HRV, FC reposo y frecuencia respiratoria contra baseline de 30 días.
export function calcRecoveryMod(hrv, rhr, resp, hrvBase, rhrBase, respBase) {
  let mod = 0;
  // HRV bajo → recuperación deficiente (hasta -8 pts)
  if (hrv != null && hrvBase > 0) {
    const pct = (hrv - hrvBase) / hrvBase * 100;
    if      (pct < -25) mod -= 8;
    else if (pct < -15) mod -= 6;
    else if (pct < -5)  mod -= 3;
  }
  // FC reposo elevada → carga acumulada (hasta -7 pts)
  if (rhr != null && rhrBase > 0) {
    const pct = (rhr - rhrBase) / rhrBase * 100;
    if      (pct > 15) mod -= 7;
    else if (pct > 10) mod -= 5;
    else if (pct > 5)  mod -= 3;
  }
  // Frecuencia respiratoria elevada → estrés/inflamación (hasta -5 pts)
  if (resp != null && respBase > 0) {
    const pct = (resp - respBase) / respBase * 100;
    if      (pct > 15) mod -= 5;
    else if (pct > 10) mod -= 3;
    else if (pct > 5)  mod -= 2;
  }
  return mod;
}

// ── Tendencias de salud ──────────────────────────────────────────
// Compara la media de una ventana corta (por defecto 7 días) contra una larga
// (30 días) para detectar señales tempranas: HRV cayendo, FC en reposo subiendo,
// peso derivando, etc. `data` es la serie ya ordenada por fecha ascendente tal
// como la sirve el backend ([{ date, value }, ...]). Devuelve null si no hay datos.
//
// `corte` (fecha del cambio de dispositivo) deja fuera lo anterior en las DOS ventanas:
// una tendencia que compara la semana del aparato nuevo contra el mes del viejo mide la
// diferencia entre dos sensores, no la fisiología. Recién cambiado, la ventana larga se
// queda corta y quien llama cae en «sin base», que es lo correcto.
export function seriesTrend(data, shortDays = 7, longDays = 30, { hoy = null, corte = null } = {}) {
  const desdeCorte = corte ? String(corte).slice(0, 10) : null;
  const clean = (data || []).filter(d => d && d.value != null && !isNaN(Number(d.value))
    && (desdeCorte == null || d.date == null || String(d.date) >= desdeCorte));
  if (!clean.length) return null;
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  const fin = hoy || _isoHoy();

  // Las ventanas van por FECHA REAL, no por número de registros. Con la serie
  // agujereada —que es lo que deja un mes sin llevar el reloj— `slice(-7)` no coge los
  // últimos siete días: coge las últimas siete MEDIDAS, que pueden abarcar dos meses, y
  // `slice(-30)` puede abarcar el histórico entero. Así la "media de 7d" y la de "30d"
  // acababan siendo casi el mismo dato y salía una tendencia de la comparación de algo
  // consigo mismo. Es exactamente el bug que ya se corrigió en el correo (`_media`
  // promediaba los últimos N registros), aquí un piso más arriba y peor: el correo daba
  // una cifra sin base y esto AFIRMA ("tu HRV está un 12% por debajo de tu media").
  const conFecha = clean.filter(d => _sumarDias(String(d.date), 0) != null);
  if (!conFecha.length) {
    // Serie sin fechas utilizables (la del histórico de bienestar en algunos tests, o
    // cualquier serie ya recortada por quien llama): se mantiene el conteo por
    // registros. No se puede hacer mejor sin fechas, pero tampoco se puede fingir.
    const nums = clean.map(d => Number(d.value));
    const avgShort = avg(nums.slice(-shortDays));
    const avgLong  = avg(nums.slice(-longDays));
    return {
      latest: nums[nums.length - 1], avgShort, avgLong,
      deltaPct: avgLong ? ((avgShort - avgLong) / avgLong) * 100 : 0,
      n: clean.length, nCorto: Math.min(shortDays, nums.length), nLargo: Math.min(longDays, nums.length),
      porFecha: false,
    };
  }

  const desde = n => _sumarDias(fin, -(n - 1));
  const enVentana = n => conFecha.filter(d => String(d.date) >= desde(n) && String(d.date) <= fin)
    .map(d => Number(d.value));
  const cortos = enVentana(shortDays);
  const largos = enVentana(longDays);
  // Sin nada reciente no hay tendencia que contar. Devolver una calculada sobre datos
  // viejos sería el error de antes con otra cara.
  if (!cortos.length || !largos.length) return null;
  const avgShort = avg(cortos);
  const avgLong  = avg(largos);
  const ultimo   = conFecha[conFecha.length - 1];
  return {
    latest: Number(ultimo.value), avgShort, avgLong,
    deltaPct: avgLong ? ((avgShort - avgLong) / avgLong) * 100 : 0,
    n: clean.length, nCorto: cortos.length, nLargo: largos.length,
    porFecha: true,
  };
}

// Dirección de una tendencia teniendo en cuenta si "más es mejor" (HRV, sueño) o
// "menos es mejor" (FC reposo, frec. respiratoria, peso si se quiere bajar). Un
// cambio por debajo de `threshold` (en %) se considera estable. Devuelve el signo
// del cambio y su valoración ("bien" | "mal" | "estable") para colorear la flecha.
export function trendDirection(deltaPct, higherIsBetter = true, threshold = 2) {
  if (deltaPct == null || Math.abs(deltaPct) < threshold) {
    return { arrow: "→", tone: "estable" };
  }
  const up = deltaPct > 0;
  const good = up === higherIsBetter;
  return { arrow: up ? "↑" : "↓", tone: good ? "bien" : "mal" };
}

// Correlación simple entre la hora de acostarse y la HRV de esa misma noche.
// Agrupa las noches en "temprano" (acostarse antes de `cutoffHour`, tratando las
// horas 18–23 como temprano y 0..cutoff como pasada medianoche pero aún temprano)
// y "tarde", y compara la HRV media de cada grupo. `sleepData` son filas de
// sleep_analysis (con extra.sleep_start "HH:MM"); `hrvData`, la serie de HRV.
// Devuelve null si no hay muestras suficientes en ambos grupos (mín. 3 cada uno).
export function bedtimeHrvInsight(sleepData, hrvData, cutoffHour = 1) {
  const hrvByDate = {};
  for (const d of hrvData || []) {
    if (d && d.value != null) hrvByDate[d.date] = Number(d.value);
  }
  const early = [], late = [];
  for (const s of sleepData || []) {
    if (!s || s.extra?.excluded) continue;
    const start = s.extra?.sleep_start;
    const hrv   = hrvByDate[s.date];
    if (!start || hrv == null || isNaN(hrv)) continue;
    const h = parseInt(String(start).slice(0, 2), 10);
    if (isNaN(h)) continue;
    // Temprano: tarde/noche antes de medianoche (18–23) o madrugada antes del corte.
    const isEarly = h >= 18 || h < cutoffHour;
    (isEarly ? early : late).push(hrv);
  }
  if (early.length < 3 || late.length < 3) return null;
  const avg      = a => a.reduce((x, y) => x + y, 0) / a.length;
  const avgEarly = avg(early);
  const avgLate  = avg(late);
  const deltaPct = avgLate ? ((avgEarly - avgLate) / avgLate) * 100 : 0;
  return { avgEarly, avgLate, deltaPct, earlyN: early.length, lateN: late.length };
}

// ── Correlaciones entre series ───────────────────────────────────
// bedtimeHrvInsight demostró el patrón que más valor da de estos datos: cruzar dos
// series y contar algo que ninguna dice por separado. Esto lo generaliza para poder
// añadir cruces nuevos sin repetir la fontanería.

// Suma días a una fecha ISO "YYYY-MM-DD". Se trabaja a mediodía UTC para que el
// cambio de hora no desplace el día.
// Hoy en ISO "YYYY-MM-DD" con los componentes LOCALES: `toISOString()` desplaza el día
// hacia atrás en Europe/Madrid al convertir a UTC (el mismo error que daba eventos
// creados un día antes de lo pedido).
function _isoHoy(ahora = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}`;
}

// La misma, para el resto de la app. Estaba privada y el dashboard seguía haciendo
// `new Date().toISOString().slice(0, 10)` en once sitios: entre las 00:00 y las 02:00
// una sesión de entrenamiento se apuntaba con la fecha de ayer y el selector de fecha no
// dejaba elegir hoy.
export const isoHoy = _isoHoy;

function _sumarDias(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  if (isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Días enteros entre dos fechas ISO, o null si alguna no lo es.
function _diasEntre(desde, hasta) {
  const a = new Date(`${desde}T12:00:00Z`), b = new Date(`${hasta}T12:00:00Z`);
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return null;
  return Math.round((b - a) / 86400000);
}

// Empareja dos series por fecha. `desfase` desplaza la serie `b`: con 1, el valor de
// `a` del día D se cruza con el de `b` del día D+1 — que es lo que hace falta para
// preguntas del tipo "lo que hago hoy, ¿cómo me afecta mañana?".
export function pairByDate(a, b, desfase = 0) {
  const porFecha = {};
  for (const d of b || []) {
    if (d && d.date != null && d.value != null) porFecha[d.date] = Number(d.value);
  }
  const out = [];
  for (const d of a || []) {
    if (!d || d.date == null || d.value == null) continue;
    const fechaB = desfase ? _sumarDias(d.date, desfase) : d.date;
    const y = fechaB == null ? undefined : porFecha[fechaB];
    if (y == null || isNaN(y)) continue;
    const x = Number(d.value);
    if (isNaN(x)) continue;
    out.push({ date: d.date, x, y });
  }
  return out;
}

// Parte los pares en dos grupos según `x` y compara la media de `y` entre ellos.
// Sin `umbral` corta por la mediana (útil para métricas continuas como los pasos);
// con `umbral` corta ahí (p. ej. 0 para separar "entrené" de "no entrené").
// Devuelve null si algún grupo no llega a `minPorGrupo` — con menos muestras la
// comparación es ruido, no señal.
export function splitCompare(pares, { umbral = null, minPorGrupo = 3 } = {}) {
  const limpios = (pares || []).filter(p => p && !isNaN(p.x) && !isNaN(p.y));
  if (limpios.length < minPorGrupo * 2) return null;
  let corte = umbral;
  if (corte == null) {
    const xs = limpios.map(p => p.x).sort((m, n) => m - n);
    const mid = Math.floor(xs.length / 2);
    corte = xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  }
  const alto = limpios.filter(p => p.x > corte).map(p => p.y);
  const bajo = limpios.filter(p => p.x <= corte).map(p => p.y);
  if (alto.length < minPorGrupo || bajo.length < minPorGrupo) return null;
  const media = a => a.reduce((s, v) => s + v, 0) / a.length;
  const altoAvg = media(alto);
  const bajoAvg = media(bajo);
  return {
    corte, altoAvg, bajoAvg,
    altoN: alto.length, bajoN: bajo.length,
    deltaPct: bajoAvg ? ((altoAvg - bajoAvg) / bajoAvg) * 100 : 0,
  };
}

// ── Catálogo de cruces entre series ─────────────────────────────
// Los cruces estaban escritos a mano, uno detrás de otro, dentro de
// healthConclusions. Al declararlos aquí, el MISMO cruce sirve para dos ventanas
// distintas sin duplicar la fórmula: la de 30 días que alimenta las conclusiones del
// día a día, y la larga (hasta un año) del panel de patrones. Antes, ampliar la
// ventana habría significado tener dos copias de cada fórmula que se podían
// desincronizar y llegar a decir cosas contrarias en la misma pantalla.
//
// Cada entrada declara qué serie enfrenta a cuál, con qué desfase, a partir de qué
// efecto merece contarse, y cómo se redacta. `minEfecto` va por cruce porque no
// todos tienen la misma escala: un 3% en la FC en reposo es mucho, un 3% en el
// sueño profundo es ruido.

const _serieSueno = h => findMetric(h, "sleep_analysis", "sleep")
  .filter(d => !d.extra?.excluded)
  .map(d => ({ ...d, value: sleepHours(d) }))
  .filter(d => d.value > 0);

const _serieProfundo = h => _serieSueno(h)
  .filter(d => Number(d.extra?.deep) > 0)
  .map(d => ({ date: d.date, value: Number(d.extra.deep) }));

const _positiva = (...nombres) => h => findMetric(h, ...nombres).filter(d => d.value > 0);

// Horas fuera de casa (las manda Home Assistant a `time_at_home`: `value` son las horas
// en casa y `extra.fuera` las de fuera). Solo cuentan los días con COBERTURA_PRESENCIA
// horas contabilizadas o más: si HA estuvo caído media jornada, ese día sale con pocas
// horas en las dos columnas y sin el filtro se colaría como "día tranquilo en casa",
// que es justo lo contrario de lo que dice el dato — no dice nada.
export const COBERTURA_PRESENCIA = 16;

const _serieFuera = h => findMetric(h, "time_at_home")
  .map(d => ({ date: d.date, casa: Number(d.value) || 0, value: Number(d.extra?.fuera) || 0 }))
  .filter(d => d.casa + d.value >= COBERTURA_PRESENCIA);

const _r = n => Math.round(n);
const _miles = n => _r(n).toLocaleString("es");

const _CRUCES = [
  {
    id: "acostarse_hrv",
    // No pasa por pairByDate/splitCompare: agrupa por hora de acostarse, no por
    // mediana de un valor continuo. Por eso trae su propio cálculo.
    calcular: (h, { minPorGrupo }) => {
      const r = bedtimeHrvInsight(findMetric(h, "sleep_analysis", "sleep"),
        _positiva("heart_rate_variability", "heartRateVariability")(h));
      if (!r || r.earlyN < minPorGrupo || r.lateN < minPorGrupo) return null;
      return { ...r, altoN: r.earlyN, bajoN: r.lateN, n: r.earlyN + r.lateN };
    },
    minEfecto: 5,
    texto: r => ({
      tone: "info",
      text: `Las noches que te acuestas antes de la 01:00 tu HRV es un ${r.deltaPct > 0 ? "+" : ""}${_r(r.deltaPct)}% ${r.deltaPct > 0 ? "más alta" : "más baja"} (${r.earlyN} vs ${r.lateN} noches).`,
    }),
  },
  {
    // Desfase 1: el sueño de la noche del día D queda registrado en la fecha D+1.
    id: "pasos_sueno",
    causa: _positiva("step_count", "steps"),
    efecto: _serieSueno,
    desfase: 1,
    minEfecto: 5,
    texto: r => ({
      tone: r.deltaPct > 0 ? "good" : "info",
      text: `Los días que superas los ${_miles(r.corte)} pasos duermes ${hoursToHM(r.altoAvg)} frente a ${hoursToHM(r.bajoAvg)} — un ${Math.abs(_r(r.deltaPct))}% ${r.deltaPct > 0 ? "más" : "menos"} (${r.altoN} vs ${r.bajoN} días).`,
    }),
  },
  {
    // Umbral 0: separa los días con entreno de los de descanso.
    id: "entreno_rhr",
    causa: h => findMetric(h, "workouts", "workout"),
    efecto: _positiva("resting_heart_rate"),
    desfase: 1,
    umbral: 0,
    minEfecto: 3,
    texto: r => ({
      tone: r.deltaPct > 0 ? "info" : "good",
      text: `El día después de entrenar tu FC en reposo ${r.deltaPct > 0 ? "sube" : "baja"} a ${_r(r.altoAvg)} bpm frente a ${_r(r.bajoAvg)} los días de descanso${r.deltaPct > 0 ? " — es el coste normal del esfuerzo, salvo que se mantenga días" : " — señal de que estás asimilando bien la carga"}.`,
    }),
  },
  {
    id: "luz_sueno",
    causa: _positiva("time_in_daylight"),
    efecto: _serieSueno,
    desfase: 1,
    minEfecto: 5,
    // Solo se cuenta si va a favor: que dormir menos con más luz sería un hallazgo
    // raro, y casi siempre es ruido de muestra pequeña.
    soloPositivo: true,
    texto: r => ({
      tone: "good",
      text: `Los días que pasas más de ${_r(r.corte)} min al aire libre duermes ${hoursToHM(r.altoAvg)} frente a ${hoursToHM(r.bajoAvg)} — la luz de día ordena el ritmo circadiano.`,
    }),
  },
  {
    // El sueño profundo es la fase que más se asocia a la recuperación física, así
    // que es donde debería notarse el ejercicio. Se cruza contra los minutos y no
    // contra "entrené sí/no" porque aquí importa la dosis, no el hecho.
    id: "ejercicio_profundo",
    causa: _positiva("apple_exercise_time", "exercise_time"),
    efecto: _serieProfundo,
    desfase: 1,
    minEfecto: 8,
    texto: r => ({
      tone: r.deltaPct > 0 ? "good" : "info",
      text: `Los días que pasas de ${_r(r.corte)} min de ejercicio duermes ${hoursToHM(r.altoAvg)} de sueño profundo frente a ${hoursToHM(r.bajoAvg)} — un ${Math.abs(_r(r.deltaPct))}% ${r.deltaPct > 0 ? "más" : "menos"} (${r.altoN} vs ${r.bajoN} días).`,
    }),
  },
  {
    // Complementa el cruce de entrenos: recoge la carga del día a día (andar mucho),
    // que no aparece como entrenamiento pero también deja huella al día siguiente.
    id: "pasos_rhr",
    causa: _positiva("step_count", "steps"),
    efecto: _positiva("resting_heart_rate"),
    desfase: 1,
    minEfecto: 3,
    texto: r => ({
      tone: r.deltaPct > 0 ? "info" : "good",
      text: `Tras los días de más de ${_miles(r.corte)} pasos tu FC en reposo ${r.deltaPct > 0 ? "sube" : "baja"} a ${_r(r.altoAvg)} bpm frente a ${_r(r.bajoAvg)}${r.deltaPct > 0 ? " — moverte mucho también es carga" : " — el movimiento suave te está sentando bien"}.`,
    }),
  },
  {
    // La luz de día ordena el ritmo circadiano, y eso se ve tanto en cuánto duermes
    // (cruce de arriba) como en cómo te recuperas esa noche.
    id: "luz_hrv",
    causa: _positiva("time_in_daylight"),
    efecto: _positiva("heart_rate_variability", "heartRateVariability"),
    desfase: 1,
    minEfecto: 5,
    texto: r => ({
      tone: r.deltaPct > 0 ? "good" : "info",
      text: `Los días con más de ${_r(r.corte)} min de luz natural tu HRV nocturna es de ${_r(r.altoAvg)}ms frente a ${_r(r.bajoAvg)}ms — un ${Math.abs(_r(r.deltaPct))}% ${r.deltaPct > 0 ? "más alta" : "más baja"} (${r.altoN} vs ${r.bajoN} días).`,
    }),
  },
  {
    // Lo que peor se ve mirando una sola métrica: dormir poco hoy y recuperarse peor
    // mañana. Solo aparece con ventana larga porque hacen falta bastantes noches
    // malas para que los dos grupos tengan muestra suficiente.
    id: "sueno_hrv",
    causa: _serieSueno,
    efecto: _positiva("heart_rate_variability", "heartRateVariability"),
    desfase: 1,
    minEfecto: 5,
    texto: r => ({
      tone: r.deltaPct > 0 ? "info" : "warn",
      text: `Las noches que duermes más de ${hoursToHM(r.corte)} tu HRV del día siguiente es de ${_r(r.altoAvg)}ms frente a ${_r(r.bajoAvg)}ms — un ${Math.abs(_r(r.deltaPct))}% ${r.deltaPct > 0 ? "más alta" : "más baja"} (${r.altoN} vs ${r.bajoN} noches).`,
    }),
  },
  {
    id: "sueno_rhr",
    causa: _serieSueno,
    efecto: _positiva("resting_heart_rate"),
    desfase: 1,
    minEfecto: 3,
    texto: r => ({
      tone: r.deltaPct > 0 ? "warn" : "good",
      text: `Tras dormir más de ${hoursToHM(r.corte)} tu FC en reposo queda en ${_r(r.altoAvg)} bpm frente a ${_r(r.bajoAvg)} las noches cortas (${r.altoN} vs ${r.bajoN} noches).`,
    }),
  },
  {
    // Las horas fuera de casa son la única serie que no sale del Watch: la manda HA.
    // Aporta el contexto que ninguna métrica de Apple recoge — un día de pocos pasos
    // encerrado en casa y uno de pocos pasos en clase se parecen en todo lo demás.
    id: "fuera_sueno",
    causa: _serieFuera,
    efecto: _serieSueno,
    desfase: 1,
    minEfecto: 5,
    texto: r => ({
      tone: r.deltaPct > 0 ? "info" : "warn",
      text: `Los días que pasas más de ${_r(r.corte)} h fuera de casa duermes ${hoursToHM(r.altoAvg)} frente a ${hoursToHM(r.bajoAvg)} — un ${Math.abs(_r(r.deltaPct))}% ${r.deltaPct > 0 ? "más" : "menos"} (${r.altoN} vs ${r.bajoN} días).`,
    }),
  },
  {
    id: "fuera_hrv",
    causa: _serieFuera,
    efecto: _positiva("heart_rate_variability", "heartRateVariability"),
    desfase: 1,
    minEfecto: 5,
    texto: r => ({
      tone: r.deltaPct > 0 ? "good" : "warn",
      text: `Tras los días de más de ${_r(r.corte)} h fuera de casa tu HRV es de ${_r(r.altoAvg)}ms frente a ${_r(r.bajoAvg)}ms — un ${Math.abs(_r(r.deltaPct))}% ${r.deltaPct > 0 ? "más alta" : "más baja"} (${r.altoN} vs ${r.bajoN} días).`,
    }),
  },
];

// Ejecuta el catálogo de cruces sobre las series que se le den.
//
// `minPorGrupo` es la palanca que separa los dos usos: con 3 (por defecto) sirve para
// la ventana de 30 días de las conclusiones diarias; el panel de patrones lo sube
// porque con un año de datos un grupo de 3 días ya no es un hallazgo, es una
// casualidad que la muestra grande debería haber diluido.
//
// Devuelve, por cruce que supere el listón: el texto ya redactado, el tamaño de
// muestra y el efecto — para poder ordenarlos por fuerza y para que quien lo lea
// juzgue cuánto fiarse.
export function healthCorrelations(healthData, { minPorGrupo = 3 } = {}) {
  const salida = [];
  for (const cruce of _CRUCES) {
    let r;
    if (cruce.calcular) {
      r = cruce.calcular(healthData, { minPorGrupo });
    } else {
      const pares = pairByDate(cruce.causa(healthData), cruce.efecto(healthData), cruce.desfase);
      r = splitCompare(pares, { umbral: cruce.umbral ?? null, minPorGrupo });
      if (r) r = { ...r, n: r.altoN + r.bajoN };
    }
    if (!r) continue;
    if (cruce.soloPositivo ? r.deltaPct < cruce.minEfecto : Math.abs(r.deltaPct) < cruce.minEfecto) continue;
    const { tone, text } = cruce.texto(r);
    salida.push({ id: cruce.id, domain: "Patrón", tone, text, deltaPct: r.deltaPct, n: r.n });
  }
  // Lo que más se desvía primero: con varios patrones a la vez, el orden por fuerza
  // del efecto es el que pone arriba lo que de verdad mueve la aguja.
  salida.sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));
  return salida;
}

// Días distintos con dato en la serie más larga: es el respaldo real del análisis,
// que no tiene por qué coincidir con los días pedidos a la API (puede haber huecos).
export function healthCoverageDays(healthData) {
  const fechas = new Set();
  for (const serie of Object.values(healthData || {})) {
    for (const d of serie || []) if (d?.date) fechas.add(d.date);
  }
  return fechas.size;
}

// ── Uso del reloj ────────────────────────────────────────────────
// El backend manda en /health/metrics un `reloj` con `dias` (fecha → estado) y
// `fuentes` (métrica → "dia"|"noche"). La CLASIFICACIÓN de métricas se queda allí a
// propósito: repetirla aquí crearía dos listas que se desincronizan a la primera
// métrica nueva, que es la trampa que ya sortea `findMetric` recibiendo los alias en
// vez de conocerlos.
//
// Estados: "ambos" | "dia" | "noche" (reloj puesto) · "sin_reloj" (hubo datos del
// móvil, o sea que el reloj estaba en un cajón) · "sin_datos" (no llegó nada de nada:
// no se sabe si fue el reloj o la sincronización, y no se puede dar por ninguna).
const _PUESTO = { ambos: ["dia", "noche"], dia: ["dia"], noche: ["noche"] };

export function relojPuesto(estado, fuente = null) {
  const cubre = _PUESTO[estado];
  if (!cubre) return false;
  return fuente ? cubre.includes(fuente) : true;
}

// Cobertura del reloj en los últimos `dias`: cuántos se llevó puesto (de día y de
// noche), cuántos no, y cuántos no se sabe. `medibles` es el denominador honesto de
// cualquier media del Watch — los días sin datos de nada NO cuentan como días sin
// reloj, pero tampoco como medibles: son un "no lo sé" y se cuentan aparte.
export function relojCobertura(reloj, { dias = 7, hoy = null } = {}) {
  const fin  = hoy || _isoHoy();
  const mapa = (reloj && reloj.dias) || {};
  const out  = { dias, dia: 0, noche: 0, sinReloj: 0, sinDatos: 0, ultimoDia: null, ultimaNoche: null, hay: false };
  for (let i = 0; i < dias; i++) {
    const f = _sumarDias(fin, -i);
    if (f == null) break;
    const estado = mapa[f];
    if (estado == null || estado === "sin_datos") { out.sinDatos++; continue; }
    out.hay = true;
    if (relojPuesto(estado, "dia"))   { out.dia++;   out.ultimoDia   = out.ultimoDia   || f; }
    if (relojPuesto(estado, "noche")) { out.noche++; out.ultimaNoche = out.ultimaNoche || f; }
    if (!relojPuesto(estado))          out.sinReloj++;
  }
  return out;
}

// Días seguidos, contando desde AYER, con datos del móvil pero ninguno del reloj. Hoy
// queda fuera porque la jornada está a medias: contarla se inventaría una racha que aún
// no ha pasado. Un día "sin_datos" ni suma ni rompe — no se sabe qué pasó.
export function relojRachaSinReloj(reloj, { hoy = null, max = 60 } = {}) {
  const fin  = hoy || _isoHoy();
  const mapa = (reloj && reloj.dias) || {};
  let racha = 0;
  for (let i = 1; i <= max; i++) {
    const f = _sumarDias(fin, -i);
    if (f == null) break;
    const estado = mapa[f];
    if (estado == null || estado === "sin_datos") continue;
    if (relojPuesto(estado)) break;
    racha++;
  }
  return racha;
}

// ── Análisis de salud: conclusiones en lenguaje claro ───────────
// Motor puro que exprime TODAS las métricas del Apple Watch y devuelve
// conclusiones accionables (no solo números). Cada una lleva dominio, tono
// (good|warn|bad|info) y texto. El widget compacto muestra el veredicto y las
// principales; el modal las muestra todas. Se apoya en findMetric/seriesTrend/
// bedtimeHrvInsight de este mismo fichero.

const _avgVal = arr => (arr && arr.length) ? arr.reduce((s, d) => s + (Number(d.value) || 0), 0) / arr.length : null;

// Prioridad de tono para ordenar (lo más accionable primero).
const _TONE_ORDER = { bad: 0, warn: 1, good: 2, info: 3 };

// ── Firma de "algo va mal" ──────────────────────────────────────
// FC en reposo ARRIBA + HRV ABAJO + frecuencia respiratoria ARRIBA, las tres a la vez
// contra su media de 30 días. Por separado cada una se mueve por ruido casi a diario y
// no dice nada; juntas y en la misma dirección son la señal más fiable que da el Watch,
// y suelen adelantarse un día o dos a notar el resfriado o el exceso de carga.
//
// Los umbrales de entrada (3% / -5% / 3%) son más BAJOS que los que cada métrica exige
// para hablar por su cuenta (5% / -8% / 6%): que las tres coincidan es precisamente la
// evidencia que a cada una por separado le falta. Los `claro*` son el segundo escalón,
// el que separa un "ojo con esto" (warn) de un "esto está pasando" (bad).
const _FIRMA = { rhr: 3, hrv: -5, resp: 3, claroRhr: 6, claroHrv: -10, claroResp: 6, minNoches: 3 };

// Devuelve `{ tone, text }` o null. No afirma nunca sin base: si las tres apuntan a peor
// pero alguna tendencia no tiene fondo a los dos lados —o el reloj estuvo en el cajón la
// mayoría de las noches—, lo que sale es "no hay base", sin porcentajes. Un aviso de
// enfermedad calculado sobre dos noches sueltas es justo lo que enseña a ignorarlos.
function _firmaMalestar({ tRhr, tHrv, tResp, fiable, nochesReloj = null }) {
  if (!tRhr || !tHrv || !tResp) return null;
  const apuntanMal = tRhr.deltaPct >= _FIRMA.rhr
    && tHrv.deltaPct  <= _FIRMA.hrv
    && tResp.deltaPct >= _FIRMA.resp;
  if (!apuntanMal) return null;

  const pct    = n => `${n > 0 ? "+" : ""}${Math.round(n)}%`;
  // Sobre cuántas noches se apoya la pata más débil: la firma no puede presumir del
  // respaldo de la métrica mejor medida. Si el reloj estuvo puesto menos noches de las
  // que hay datos, manda el reloj — el resto lo escribió el teléfono.
  let noches = Math.min(tRhr.nCorto, tHrv.nCorto, tResp.nCorto);
  if (nochesReloj != null) noches = Math.min(noches, nochesReloj);

  const conBase = fiable(tRhr) && fiable(tHrv) && fiable(tResp)
    && (nochesReloj == null || nochesReloj >= _FIRMA.minNoches);
  if (!conBase) {
    return {
      tone: "info",
      text: `Las tres señales de recuperación (FC en reposo, HRV y respiración) apuntan a peor a la vez, pero solo hay ${noches} noche${noches === 1 ? "" : "s"} medida${noches === 1 ? "" : "s"} detrás — no hay base para afirmarlo. Ponte el reloj estas noches y se sabrá.`,
    };
  }
  const claro = tRhr.deltaPct >= _FIRMA.claroRhr
    && tHrv.deltaPct  <= _FIRMA.claroHrv
    && tResp.deltaPct >= _FIRMA.claroResp;
  return {
    tone: claro ? "bad" : "warn",
    text: `Las tres señales de recuperación se han movido a la vez sobre ${noches} noches medidas: FC en reposo ${pct(tRhr.deltaPct)}, HRV ${pct(tHrv.deltaPct)} y respiración ${pct(tResp.deltaPct)} frente a tu media de 30 días — es la firma de estar incubando algo o de haberte pasado de carga. ${claro ? "Descansa hoy" : "Baja intensidad"} y vigílalo mañana.`,
  };
}

// `now` es inyectable para poder testear el cómputo de "últimos 7 días". `reloj` es lo
// que manda /health/metrics: con él, las conclusiones saben cuándo NO se pudo medir y
// dejan de confundirlo con "no ha pasado nada". `corte` es la fecha del cambio de
// dispositivo: las TENDENCIAS (y con ellas la firma de malestar) no lo cruzan. Los
// valores de la semana se siguen diciendo con todo lo que hay, como en el resto del
// módulo: el corte quita la referencia, no el dato.
export function healthConclusions(healthData, now = new Date(), { reloj = null, corte = null } = {}) {
  const C = [];
  const push = (domain, tone, text) => C.push({ domain, tone, text });
  const round = n => Math.round(n);
  const hoy = _isoHoy(now);

  // Todas las ventanas van por FECHA, no por número de registros. Con la serie
  // agujereada, `slice(-7)` no da "los últimos 7 días": da las últimas 7 medidas, que
  // pueden abarcar meses. Es el bug que ya se corrigió en el correo, y aquí es peor
  // porque estas frases AFIRMAN en vez de listar cifras.
  const ventana = (serie, dias = 7) => {
    const desde = _sumarDias(hoy, -(dias - 1));
    return (serie || []).filter(d => String(d.date) >= desde && String(d.date) <= hoy);
  };
  // Una tendencia necesita fondo a los dos lados: con dos medidas sueltas comparadas
  // contra otras dos, el % que sale es ruido con aspecto de hallazgo.
  const fiable = t => !!t && t.nCorto >= 3 && t.nLargo >= 7;
  const base = n => n === 1 ? "1 noche medida" : `${n} noches medidas`;

  // ── Reloj: qué se ha podido medir esta semana ──
  // Va primero porque condiciona todo lo que viene después. Sin esto, una semana con el
  // reloj en el cajón se lee como una semana sin novedad.
  const cob = reloj ? relojCobertura(reloj, { dias: 7, hoy }) : null;
  if (cob && (cob.hay || cob.sinDatos)) {
    const medibles = cob.dias - cob.sinDatos;
    const racha    = relojRachaSinReloj(reloj, { hoy });
    if (medibles > 0 && cob.noche === 0 && cob.dia === 0) {
      push("Reloj", "warn", `Sin rastro del reloj en los últimos ${medibles} día${medibles === 1 ? "" : "s"} — sueño, HRV y FC en reposo no se han podido medir.`);
    } else if (medibles > 0 && cob.noche < medibles) {
      push("Reloj", "info", `Llevaste el reloj ${cob.noche} de las ${medibles} noches: el sueño, la HRV y la FC en reposo de esta semana se apoyan solo en esas.`);
    }
    if (racha >= 2) push("Reloj", "warn", `Llevas ${racha} días seguidos sin ponerte el reloj — lo de esas noches ya no se puede recuperar.`);
    // "No llegó nada" no es "no llevabas el reloj": puede ser la sincronización caída, y
    // darlo por hábito del usuario sería el error de siempre por el otro lado.
    if (cob.sinDatos >= 2) push("Reloj", "warn", `${cob.sinDatos} de los últimos 7 días no llegó ningún dato: ahí no se sabe si fue el reloj o la sincronización.`);
  }

  // ── Sueño ──
  const sleep = findMetric(healthData, "sleep_analysis", "sleep")
    .filter(d => !d.extra?.excluded)
    .map(d => ({ ...d, value: sleepHours(d) }))
    .filter(d => d.value > 0);
  const sleep7 = ventana(sleep);
  if (sleep7.length) {
    const a7 = _avgVal(sleep7);
    const t  = seriesTrend(sleep, 7, 30, { hoy, corte });
    const tone = a7 >= 7.5 ? "good" : a7 >= 6.5 ? "warn" : "bad";
    let text = `Duermes de media ${hoursToHM(a7)} ${sleep7.length >= 7 ? "las últimas 7 noches" : `sobre ${base(sleep7.length)} esta semana`}`;
    if      (a7 < 6.5)  text += " — por debajo de lo recomendable, prioriza descansar";
    else if (a7 < 7.5)  text += " — algo justo, intenta acostarte antes";
    else                text += " — buen descanso";
    if (fiable(t) && Math.abs(t.deltaPct) >= 8) text += t.deltaPct > 0 ? "; mejorando frente al mes" : "; empeorando frente al mes";
    push("Sueño", tone, text);

    // Fases (si hay desglose): sueño profundo bajo mantenido.
    const withPhases = sleep7.filter(d => Number(d.extra?.deep) > 0);
    if (withPhases.length >= 3) {
      const deepPct = _avgVal(withPhases.map(d => ({ value: (Number(d.extra.deep) / sleepHours(d)) * 100 })));
      if (deepPct != null && deepPct < 10) push("Sueño", "warn", `Tu sueño profundo está bajo (${round(deepPct)}% del total) — se asocia a peor recuperación física.`);
    }
  }

  // ── Recuperación: HRV ──
  const hrv  = findMetric(healthData, "heart_rate_variability", "heartRateVariability").filter(d => d.value > 0);
  const hrv7 = ventana(hrv);
  const tHrv = seriesTrend(hrv, 7, 30, { hoy, corte });
  if (hrv7.length) {
    const a7 = _avgVal(hrv7);
    if      (fiable(tHrv) && tHrv.deltaPct <= -8) push("Recuperación", "bad",  `Tu HRV está un ${Math.abs(round(tHrv.deltaPct))}% por debajo de tu media de 30 días (${round(a7)}ms) — señal de fatiga o estrés. Baja intensidad y prioriza el sueño.`);
    else if (fiable(tHrv) && tHrv.deltaPct >= 8)  push("Recuperación", "good", `Tu HRV va al alza, un ${round(tHrv.deltaPct)}% sobre tu media de 30 días (${round(a7)}ms) — buena recuperación.`);
    else if (fiable(tHrv))                        push("Recuperación", "info", `HRV estable en torno a ${round(a7)}ms.`);
    // Sin fondo no se afirma tendencia ninguna: se dice el valor y sobre qué se apoya.
    else                                          push("Recuperación", "info", `HRV en ${round(a7)}ms, sobre ${base(hrv7.length)} — sin base para hablar de tendencia.`);
  }

  // ── Recuperación: FC en reposo ──
  const rhr  = findMetric(healthData, "resting_heart_rate").filter(d => d.value > 0);
  const rhr7 = ventana(rhr);
  const tRhr = seriesTrend(rhr, 7, 30, { hoy, corte });
  if (rhr7.length) {
    const a7 = _avgVal(rhr7);
    if (fiable(tRhr) && tRhr.deltaPct >= 5) push("Recuperación", "warn", `Tu FC en reposo ha subido un ${round(tRhr.deltaPct)}% (${round(a7)} bpm) — puede indicar carga acumulada, falta de sueño o algo incubándose.`);
    else                                    push("Recuperación", "good", `FC en reposo en ${round(a7)} bpm${fiable(tRhr) && tRhr.deltaPct <= -3 ? ", bajando (buena señal)" : ""}.`);
  }

  // ── Recuperación: frecuencia respiratoria y firma de "algo va mal" ──
  const resp  = findMetric(healthData, "respiratory_rate").filter(d => d.value > 0);
  const tResp = seriesTrend(resp, 7, 30, { hoy, corte });
  // La firma vive AQUÍ y no en el catálogo `_CRUCES` a propósito. Aquel cruza dos series
  // entre sí para describir un hábito estable ("los días que…") y lo ejecuta también el
  // panel de patrones sobre la ventana larga, donde esto no significaría nada: una firma
  // de enfermedad de hace ocho meses no es un hallazgo, es una gripe que ya se pasó.
  // Esto no es un patrón, es un ESTADO de ahora mismo contra la propia línea base, y
  // caduca en cuanto la semana avanza. El sitio de eso son las conclusiones.
  const firma = _firmaMalestar({ tRhr, tHrv, tResp, fiable, nochesReloj: cob ? cob.noche : null });
  // La conclusión suelta de respiración dice lo mismo que la firma, con menos contexto y
  // sin número: si la firma ha saltado, sobra. Se mantiene cuando no hay firma, porque la
  // respiración subiendo sola también es señal, solo que más débil.
  if (ventana(resp).length && fiable(tResp) && tResp.deltaPct >= 6 && !(firma && firma.tone !== "info")) {
    push("Recuperación", "warn", `Tu frecuencia respiratoria nocturna ha subido frente a tu media — a veces precede a un resfriado o refleja estrés.`);
  }
  if (firma) push("Recuperación", firma.tone, firma.text);

  // ── Actividad: pasos ──
  const steps7 = ventana(findMetric(healthData, "step_count", "steps").filter(d => d.value > 0));
  if (steps7.length) {
    const a7 = _avgVal(steps7);
    const tone = a7 >= 10000 ? "good" : a7 >= 7000 ? "info" : "warn";
    push("Actividad", tone, `Media de ${round(a7).toLocaleString("es")} pasos al día${a7 >= 10000 ? " — objetivo cumplido" : a7 < 7000 ? " — algo bajo, intenta moverte más" : ""}.`);
  }

  // ── Actividad: minutos de ejercicio ──
  const ex7 = ventana(findMetric(healthData, "apple_exercise_time", "exercise_time").filter(d => d.value > 0));
  if (ex7.length) {
    const a7 = _avgVal(ex7);
    push("Actividad", a7 >= 30 ? "good" : "info", `${round(a7)} min de ejercicio al día de media.`);
  }

  // ── Forma física: VO2 max ──
  const vo2 = findMetric(healthData, "vo2_max", "cardioFitness").filter(d => d.value > 0);
  if (vo2.length) {
    const v = vo2[vo2.length - 1].value;
    const cat = v >= 50 ? "excelente" : v >= 45 ? "muy bueno" : v >= 40 ? "bueno" : v >= 35 ? "normal" : "mejorable";
    push("Forma física", v >= 40 ? "good" : "info", `VO₂max de ${v.toFixed(1)} ml/kg/min — nivel ${cat}.`);
  }

  // ── Composición corporal: peso ──
  const weight = findMetric(healthData, "weight_body_mass", "weight").filter(d => d.value > 0);
  if (weight.length >= 2) {
    // La referencia se busca por FECHA (la última pesada de hace 7 días o más), no
    // contando ocho registros hacia atrás: uno no se pesa a diario, así que ese octavo
    // registro podía ser de hace un mes y la frase seguía diciendo "hace ~1 semana".
    // La semana se cuenta desde la ÚLTIMA pesada, no desde hoy: anclado a hoy, quien no
    // se había pesado esta semana tenía la última pesada ya antes del corte, se comparaba
    // consigo misma y salía «estable» con kilos de diferencia.
    const ultimo = weight[weight.length - 1];
    const corte  = _sumarDias(String(ultimo.date).slice(0, 10), -7);
    const previo = weight.slice(0, -1).reverse().find(d => String(d.date) <= corte) || weight[0];
    const cur = ultimo.value;
    const d   = cur - previo.value;
    const dias = _diasEntre(previo.date, ultimo.date);
    const cuando = dias == null ? "la medida anterior"
      : dias >= 6 && dias <= 9 ? "hace ~1 semana"
      : `hace ${dias} días`;
    if (Math.abs(d) >= 0.3) push("Composición", "info", `Peso ${cur.toFixed(1)} kg (${d > 0 ? "+" : ""}${d.toFixed(1)} kg vs ${cuando}).`);
    else                    push("Composición", "info", `Peso estable en ${cur.toFixed(1)} kg.`);
  }

  // ── Entrenamientos (últimos 7 días) ──
  const work = findMetric(healthData, "workouts", "workout");
  if (work.length) {
    // Por `ventana`, como todo lo demás: el corte en hoy−7 inclusive eran OCHO días.
    const count = ventana(work).reduce((s, d) => s + (d.extra?.workouts?.length || 0), 0);
    push("Entrenamiento", count >= 4 ? "good" : count >= 2 ? "info" : "warn",
      `${count} entrenamiento${count !== 1 ? "s" : ""} en los últimos 7 días${count >= 4 ? " — buen ritmo" : count === 0 ? " — toca moverse" : ""}.`);
  }

  // ── Patrones (cruces entre series) ──
  // Todos salen del catálogo `_CRUCES`, para que el panel de patrones de ventana
  // larga use exactamente las mismas fórmulas que estas conclusiones del día a día.
  for (const p of healthCorrelations(healthData)) push(p.domain, p.tone, p.text);

  C.sort((a, b) => _TONE_ORDER[a.tone] - _TONE_ORDER[b.tone]);
  return C;
}

// Veredicto general a partir de las conclusiones: rojo si hay algo que atender,
// ámbar si hay matices, verde si todo va bien.
export function healthOverall(conclusions) {
  const has = tone => conclusions.some(c => c.tone === tone);
  if (has("bad"))          return { tone: "bad",  label: "Requiere atención" };
  if (has("warn"))         return { tone: "warn", label: "Bien, con matices" };
  if (conclusions.length)  return { tone: "good", label: "Todo en orden" };
  return { tone: "info", label: "Sin datos suficientes" };
}

// ── Línea base personal ─────────────────────────────────────────
// Los umbrales fijos de `wellnessBreakdown` ("FC en reposo ≤50 = 8 pts") premian la
// constitución, no el progreso: con una basal de 62 esos puntos no se sacan nunca por
// mucho que se mejore, y con 48 se sacan durmiendo mal. Donde eso pasa, el listón sale de
// los percentiles del propio histórico — que es exactamente lo que ya hacía el componente
// de HRV con su referencia de la semana anterior y no hacía ningún otro.
//
// Dos reglas que no se pueden relajar:
//  1. La ventana se ancla a la FECHA QUE SE PUNTÚA, nunca a hoy. Con una baseline
//     calculada "a día de hoy" el mismo día puntúa distinto según cuándo se mire y el
//     histórico de `wellnessHistory` deja de ser reproducible. Es la misma solución que
//     `_refHrv`, que ancla la referencia de HRV a la ventana D-14..D-8 de ESE día.
//  2. Sin histórico suficiente se cae al umbral fijo de siempre. Un p25 sacado de cinco
//     medidas no es una línea base: es la más baja de cinco. Y el desglose lo DICE, para
//     que quien mira el tooltip sepa contra qué se le está puntuando.
//
// La ventana termina el día ANTERIOR al que se puntúa: incluir el propio día convertiría
// la comparación en una consigo misma. En la vista semanal quedan solapados los 7 días
// que se promedian, que sobre 90 son el 8% de la muestra y no mueven un percentil.
export const BASELINE_DIAS     = 90;
export const BASELINE_MIN_DIAS = 21;

// Percentil con interpolación lineal sobre una lista YA ordenada.
function _percentil(ordenados, p) {
  if (!ordenados.length) return null;
  const pos = (ordenados.length - 1) * (p / 100);
  const lo  = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? ordenados[lo] : ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (pos - lo);
}

// Percentiles del propio histórico de una serie en la ventana anclada a `fecha`.
// Devuelve null —y quien llama vuelve al umbral fijo— si no hay días suficientes.
export function baselinePersonal(serie, fecha, {
  dias = BASELINE_DIAS, minDias = BASELINE_MIN_DIAS, corte = null,
} = {}) {
  const hasta = fecha ? _sumarDias(fecha, -1)    : null;
  let   desde = fecha ? _sumarDias(fecha, -dias) : null;
  if (hasta == null || desde == null) return null;
  // El corte por cambio de dispositivo manda sobre la ventana. Los días anteriores
  // siguen enteros en la tabla y en las gráficas: lo que dejan de poder hacer es servir
  // de referencia, porque los midió otro sensor. Si eso deja la muestra por debajo de
  // `minDias`, la función devuelve null y quien llama cae al umbral fijo — que es
  // exactamente lo que debe pasar mientras el aparato nuevo no tenga historia propia.
  if (corte && String(corte) > desde) desde = String(corte);
  const vals = (serie || [])
    .filter(d => d && d.date != null && String(d.date) >= desde && String(d.date) <= hasta)
    .map(d => Number(d.value))
    // Un 0 en estas métricas es "no se midió" (el Atajo de iOS guarda ceros los días sin
    // reloj): colarlo en los percentiles hundiría la línea base entera.
    .filter(v => !isNaN(v) && v > 0)
    .sort((a, b) => a - b);
  if (vals.length < minDias) return null;
  return {
    p25: _percentil(vals, 25), p50: _percentil(vals, 50), p75: _percentil(vals, 75),
    n: vals.length, dias,
  };
}

// Qué componentes se puntúan contra uno mismo, y por qué solo estos:
//  - FC en reposo y FC caminando son FISIOLOGÍA: su valor absoluto es sobre todo
//    constitución, y lo que dice algo del día es dónde cae respecto a tu propio rango.
//  - Sueño, pasos, energía, pisos y de pie son CONDUCTA: los decides tú. Puntuarlos
//    contra la propia media es calificar en curva — premiaría a quien lleva un mes en el
//    sofá por un día un poco menos sedentario, y 7,5 h de sueño son 7,5 h para cualquiera.
//  - La HRV ya va contra su referencia (`hrvPrev`) desde siempre: no se toca.
//  - La respiración se queda fuera a propósito aunque sea fisiológica: su desviación
//    contra la baseline ya la mide `calcRecoveryMod`, y meterla aquí también dejaría dos
//    reglas distintas para la misma señal, que es como se cuelan las incoherencias.
const _SERIES_BASELINE = {
  rhr:    h => findMetric(h, "resting_heart_rate"),
  walkHr: h => findMetric(h, "walking_heart_rate_average"),
};

export function wellnessBaselines(healthData, fecha, opts = {}) {
  const out = {};
  for (const [clave, serie] of Object.entries(_SERIES_BASELINE)) {
    out[clave] = baselinePersonal(serie(healthData), fecha, opts);
  }
  return out;
}

// ── HRV: el día promediado, no el día suelto ─────────────────────
// El componente de HRV compara el valor de UN día contra la media de SIETE (D-14..D-8).
// Esa asimetría es la que convierte el ruido en puntuación: el numerador se mueve solo y
// el denominador no, así que cruzar el ±5% de la banda depende tanto del azar como de la
// fisiología. La HRV día a día es ruidosa con cualquier aparato, y con uno que solo
// exporta tres o cuatro lecturas sueltas al día en vez de la serie nocturna entera —el
// caso de Zepp escribiendo en Apple Health— deja de ser una señal y pasa a ser un sorteo.
//
// La corrección no es tocar los umbrales ni el peso del componente: es medir los dos
// lados con la misma vara. Promediando el día contra sus dos anteriores la varianza cae
// ~3× y la comparación vuelve a hablar de recuperación. Vale para cualquier aparato, así
// que no hay nada específico de fabricante que mantener.
export const HRV_SUAVIZADO_DIAS = 3;

// Media de los días con dato en la ventana que termina en `fecha`. Devuelve
// `{ valor, n }` —`n` es cuántos días entraron de verdad, que el desglose enseña— o null.
function _mediaVentana(porFecha, fecha, dias, corte) {
  let desde = _sumarDias(fecha, -(dias - 1));
  if (desde == null) return null;
  if (corte && String(corte) > desde) desde = String(corte);
  const vals = [];
  for (let f = desde; f != null && f <= String(fecha); f = _sumarDias(f, 1)) {
    const v = porFecha.get(f);
    // Un 0 es "no se midió", igual que en el resto del módulo.
    if (v != null && v > 0) vals.push(v);
  }
  if (!vals.length) return null;
  return { valor: vals.reduce((s, v) => s + v, 0) / vals.length, n: vals.length };
}

// La misma media sobre una serie `[{ date, value }]`, para quien no tenga el índice.
export function mediaReciente(serie, fecha, { dias = HRV_SUAVIZADO_DIAS, corte = null } = {}) {
  return _mediaVentana(_porFecha(serie), fecha, dias, corte);
}

// Referencia de HRV (media de D-14..D-8) sobre una serie, respetando el corte de
// dispositivo. El widget la calculaba por su cuenta con `slice(-14,-7)` —últimas siete
// MEDIDAS, no últimos siete días: con la serie agujereada que deja un mes sin reloj eso
// puede abarcar meses— y sin corte, así que justo después de cambiar de aparato comparaba
// el HRV nuevo contra la referencia del viejo. Dos reglas distintas para la misma señal:
// ahora las dos salen de aquí.
export function refHrv(serie, fecha, corte = null) {
  return _refHrv(_porFecha(serie), fecha, corte);
}

// ── Puntuación de bienestar ──────────────────────────────────────
// El desglose (`breakdown`) es la única fuente de verdad: el total se deriva de él en
// vez de acumularse aparte. Antes el widget hacía `score += x` en 14 sitios pero solo
// registraba 12 filas, así que VO₂max y luz natural sumaban al número grande sin
// aparecer en el detalle y el tooltip no cuadraba con su propio total.
//
// Además normaliza a 100: la vista semanal y la diaria no puntúan sobre el mismo máximo
// (la diaria añade VO₂max, FC caminando, % grasa, luz y respiración), y usar los mismos
// umbrales para ambas hacía que "Semana excelente" exigiera el 97% y "Día excelente" el 75%.
// Construye el desglose de la puntuación de bienestar a partir de los valores ya
// resueltos según la vista (diaria o semanal). Es lógica pura — todos los umbrales
// viven aquí, fuera del render, para poder testearlos.
//
// Máximos: sueño 25 · entreno 15 · pasos 8 · energía 5 · de pie 2 · pisos 2 ·
// HRV 12 · FC reposo 8 · recuperación cardio 5 · y, solo en la vista diaria,
// VO₂max 6 · FC caminando 4 · % grasa 4 · luz natural 5 · respiración 5.
// El total se saca con scoreFromBreakdown, que normaliza a 100.
// `baselines` es lo que devuelve `wellnessBaselines` para la fecha que se puntúa. Sin
// él (o con histórico corto) los componentes que lo admiten caen al umbral fijo.
export function wellnessBreakdown({
  isDaily = false, expectedByNow = 0,
  sleep = null, work = 0, exercise = null, steps = null, activeEnergy = null,
  stand = null, flights = null, hrv = null, hrvPrev = null, hrvN = 1, rhr = null,
  cardioRec = null, vo2 = null, walkHr = null, bodyFat = null,
  daylight = null, resp = null, baselines = null,
} = {}) {
  const b = [];
  const add = (label, pts, max, detail, sinDatos = false) => b.push({ label, pts, max, detail, sinDatos });

  // Sueño (25)
  let sPts = 0;
  if (sleep != null) {
    if      (sleep >= 7.5) sPts = 25;
    else if (sleep >= 7)   sPts = 21;
    else if (sleep >= 6.5) sPts = 15;
    else if (sleep >= 6)   sPts = 9;
    else                   sPts = 4;
  }
  add("😴 Sueño", sPts, 25, sleep != null ? hoursToHM(sleep) : "sin datos", sleep == null);

  // Entreno / ejercicio (15). En semanal se escala por los días de entreno que ya
  // han pasado, para no puntuar como fallado un objetivo que aún no toca cumplir.
  let wPts = 0;
  if (isDaily) {
    if      (work >= 1)                         wPts = 15;
    else if (exercise != null && exercise >= 30) wPts = 9;
    else if (exercise != null && exercise >= 15) wPts = 5;
    else if (hrv != null && hrv >= 70)          wPts = 3;
    else if (hrv != null && hrv >= 50)          wPts = 2;
    else                                        wPts = 1;
  } else {
    const escalado = expectedByNow > 0 ? Math.min(4, (work / expectedByNow) * 4) : work;
    if      (escalado >= 4) wPts = 15;
    else if (escalado >= 3) wPts = 11;
    else if (escalado >= 2) wPts = 7;
    else if (escalado >= 1) wPts = 3;
  }
  add("💪 Entreno", wPts, 15,
    isDaily
      ? (work >= 1 ? `${work} entreno` : exercise != null ? `${Math.round(exercise)}min ejercicio` : "descanso")
      : `${work}/4 ses.`);

  // Pasos (8)
  let stPts = 0;
  if (steps != null) {
    if      (steps >= 10000) stPts = 8;
    else if (steps >= 8000)  stPts = 6;
    else if (steps >= 6000)  stPts = 4;
    else if (steps >= 4000)  stPts = 2;
    else                     stPts = 1;
  }
  add("🚶 Pasos", stPts, 8, steps != null ? `${Math.round(steps).toLocaleString("es")}` : "sin datos", steps == null);

  // Energía activa (5)
  let aePts = 0;
  if (activeEnergy != null) {
    if      (activeEnergy >= 600) aePts = 5;
    else if (activeEnergy >= 400) aePts = 4;
    else if (activeEnergy >= 250) aePts = 3;
    else if (activeEnergy >= 100) aePts = 1;
  }
  add("🔥 Energía", aePts, 5, activeEnergy != null ? `${Math.round(activeEnergy)} kcal` : "sin datos", activeEnergy == null);

  // Horas de pie (2)
  let sdPts = 0;
  if (stand != null) {
    if      (stand >= 12) sdPts = 2;
    else if (stand >= 8)  sdPts = 1;
  }
  add("🧍 De pie", sdPts, 2, stand != null ? `${Math.round(stand)}h` : "sin datos", stand == null);

  // Pisos subidos (2)
  let flPts = 0;
  if (flights != null) {
    if      (flights >= 10) flPts = 2;
    else if (flights >= 5)  flPts = 1;
  }
  add("🪜 Pisos", flPts, 2, flights != null ? `${Math.round(flights)} pisos` : "sin datos", flights == null);

  // HRV (12), contra la referencia de la semana anterior. `hrv` llega ya promediado
  // sobre los últimos `hrvN` días (ver "HRV: el día promediado, no el día suelto"): los
  // dos lados de la comparación se miden con la misma vara, y el detalle lo dice para
  // que el tooltip no parezca contradecir a la gráfica, que sigue enseñando el día.
  let hrvPts = 0;
  if (hrv != null && hrvPrev != null) {
    if      (hrv >= hrvPrev * 1.05) hrvPts = 12;
    else if (hrv >= hrvPrev * 0.95) hrvPts = 8;
    else                            hrvPts = 4;
  } else if (hrv != null) hrvPts = 6;
  add("❤️ HRV", hrvPts, 12,
    hrv != null
      ? `${Math.round(hrv)}ms${hrvN > 1 ? ` (media ${hrvN}d)` : ""}`
        + `${hrvPrev != null ? ` · ref ${Math.round(hrvPrev)}ms` : ""}`
      : "sin datos",
    hrv == null);

  // FC en reposo (8) — contra la línea base propia cuando la hay (ver arriba). Es el
  // caso de manual: 50 lpm es un número, no un logro.
  let rhrPts = 0;
  let rhrDetalle = "sin datos";
  const bRhr = baselines && baselines.rhr;
  if (rhr != null && bRhr) {
    // Por cuartiles de tu propio histórico. El suelo es 2 y no 0 a propósito: estar por
    // encima de tu p75 es un mal día para ti, no una urgencia.
    if      (rhr <= bRhr.p25) rhrPts = 8;
    else if (rhr <= bRhr.p50) rhrPts = 6;
    else if (rhr <= bRhr.p75) rhrPts = 4;
    else                      rhrPts = 2;
    rhrDetalle = `${Math.round(rhr)} lpm · tu rango ${Math.round(bRhr.p25)}–${Math.round(bRhr.p75)} (n=${bRhr.n})`;
  } else if (rhr != null) {
    if      (rhr <= 50) rhrPts = 8;
    else if (rhr <= 55) rhrPts = 7;
    else if (rhr <= 60) rhrPts = 6;
    else if (rhr <= 65) rhrPts = 4;
    else if (rhr <= 70) rhrPts = 3;
    else if (rhr <= 80) rhrPts = 1;
    rhrDetalle = `${Math.round(rhr)} lpm · umbral general`;
  }
  add("🫀 FC reposo", rhrPts, 8, rhrDetalle, rhr == null);

  // Recuperación cardio (5) — solo si el Watch la reporta
  if (cardioRec != null) {
    let crPts = 0;
    if      (cardioRec >= 30) crPts = 5;
    else if (cardioRec >= 20) crPts = 4;
    else if (cardioRec >= 15) crPts = 3;
    else if (cardioRec >= 10) crPts = 1;
    add("💓 Recuperación cardio", crPts, 5, `${Math.round(cardioRec)} lpm/min`);
  }

  // Forma física y estilo de vida: solo en la vista diaria, porque son métricas que
  // el Watch actualiza de forma esporádica y promediarlas por semana no dice nada.
  if (isDaily) {
    if (vo2 != null) {
      let vo2Pts;   // todas las ramas asignan, incluida la final
      if      (vo2 >= 50) vo2Pts = 6;
      else if (vo2 >= 45) vo2Pts = 5;
      else if (vo2 >= 40) vo2Pts = 4;
      else if (vo2 >= 35) vo2Pts = 3;
      else                vo2Pts = 1;
      add("🫁 VO₂max", vo2Pts, 6, `${vo2.toFixed(1)} ml/kg/min`);
    }
    if (walkHr != null) {
      // Mismo criterio que la FC en reposo: andar a 68 lpm o a 84 depende del corazón
      // que te tocó tanto como de la forma física, y lo que informa del día es dónde cae
      // respecto a tu propio rango.
      const bWalk = baselines && baselines.walkHr;
      let whrPts = 0;
      let whrDetalle;
      if (bWalk) {
        if      (walkHr <= bWalk.p25) whrPts = 4;
        else if (walkHr <= bWalk.p50) whrPts = 3;
        else if (walkHr <= bWalk.p75) whrPts = 2;
        else                          whrPts = 1;
        whrDetalle = `${Math.round(walkHr)} lpm · tu rango ${Math.round(bWalk.p25)}–${Math.round(bWalk.p75)} (n=${bWalk.n})`;
      } else {
        if      (walkHr <= 70)  whrPts = 4;
        else if (walkHr <= 80)  whrPts = 3;
        else if (walkHr <= 90)  whrPts = 2;
        else if (walkHr <= 100) whrPts = 1;
        whrDetalle = `${Math.round(walkHr)} lpm · umbral general`;
      }
      add("🏃 FC caminando", whrPts, 4, whrDetalle);
    }
    if (bodyFat != null) {
      let bfPts = 0;
      if      (bodyFat < 12) bfPts = 4;
      else if (bodyFat < 18) bfPts = 3;
      else if (bodyFat < 25) bfPts = 2;
      else if (bodyFat < 30) bfPts = 1;
      add("⚖️ % Grasa", bfPts, 4, `${bodyFat.toFixed(1)}%`);
    }
    if (daylight != null) {
      let dlPts = 0;
      if      (daylight >= 60) dlPts = 5;
      else if (daylight >= 30) dlPts = 4;
      else if (daylight >= 15) dlPts = 2;
      else if (daylight >= 5)  dlPts = 1;
      add("☀️ Luz natural", dlPts, 5, `${Math.round(daylight)} min`);
    }
    if (resp != null) {
      let respPts = 1;
      if      (resp >= 12 && resp <= 16) respPts = 5;
      else if (resp > 16 && resp <= 18)  respPts = 4;
      else if (resp > 18 && resp <= 20)  respPts = 3;
      else if (resp < 12)                respPts = 4;
      add("🌬️ Resp.", respPts, 5, `${resp.toFixed(1)} rpm`);
    }
  }

  return b;
}

// ── Métricas que este aparato no mide ────────────────────────────
// Hay dos cosas que el desglose pinta igual y no son lo mismo: "hoy no hay dato" —un
// hueco, se arregla llevando el reloj puesto— y "tu aparato no mide esto", que no se
// arregla nunca. Al cambiar de dispositivo media docena de componentes pasan a la
// segunda categoría de golpe y para siempre: el Apple Watch DERIVA horas de pie,
// minutos de ejercicio, recuperación cardíaca, FC caminando y luz natural, y ningún
// otro fabricante escribe eso en Apple Health.
//
// Sin distinguirlas, el desglose se queda con seis filas en gris reclamando cada día
// un dato que no va a llegar: una lista de reproches imposibles de cumplir.
//
// Se decide MIRANDO LOS DATOS, no con una lista fija de "lo que mide un Amazfit". Así
// vale para cualquier aparato, y si el usuario vuelve al reloj de antes las filas
// reaparecen solas en cuanto llegue una medida. Una lista fija habría que mantenerla a
// mano cada vez que cambie el catálogo del fabricante, y nadie se acuerda de eso.
export const METRICA_MUERTA_DIAS = 14;

// Con un cambio de aparato confirmado la espera es más corta, porque el cambio es una
// EXPLICACIÓN: una métrica que llegaba todos los días, que deja de llegar justo el día
// que cambias de pulsera y sigue sin llegar cinco días seguidos, no es un hueco. Sin esa
// explicación catorce días son lo mínimo para no confundir "métrica muerta" con "semana
// sin llevar el reloj"; con ella, esperar dos semanas solo sirve para que el desglose
// pase ese tiempo reclamando datos que ya sabemos que no van a llegar.
//
// La ventana corta se gana, no se regala: solo la usan las métricas que llegaban con
// REGULARIDAD antes del corte. Las esporádicas —VO₂max, % grasa, recuperación cardíaca—
// pueden pasarse cinco días sin dar señal con el aparato viejo puesto, así que para ellas
// cinco días no prueban nada y se quedan con los catorce de siempre.
export const METRICA_MUERTA_DIAS_TRAS_CAMBIO = 5;
export const METRICA_REGULAR_MIN_FRACCION    = 0.5;

// ¿Este punto de la serie trae una medida de verdad? Un 0 es "no se midió" (el Atajo de
// iOS guarda ceros los días sin reloj), y los entrenos vienen en `extra`, no en `value`.
function _tieneMedida(d) {
  return Number(d.value) > 0 || (d.extra?.workouts?.length || 0) > 0;
}

// ¿La métrica llegaba con regularidad en los `dias` anteriores al corte?
function _eraRegular(serie, corte, dias, minFraccion = METRICA_REGULAR_MIN_FRACCION) {
  const hasta = _sumarDias(corte, -1);
  const desde = _sumarDias(corte, -dias);
  if (hasta == null || desde == null) return false;
  const fechas = new Set();
  for (const d of serie || []) {
    if (!d || d.date == null) continue;
    const f = String(d.date);
    if (f >= desde && f <= hasta && _tieneMedida(d)) fechas.add(f);
  }
  return fechas.size >= Math.ceil(dias * minFraccion);
}

// Qué métricas alimentan cada fila del desglose. Un test comprueba que las claves de
// aquí son exactamente las etiquetas que `wellnessBreakdown` puede emitir: si alguien
// añade un componente y se olvida de esta tabla, salta ahí y no en producción.
export const METRICAS_DEL_DESGLOSE = {
  "😴 Sueño":               ["sleep_analysis", "sleep"],
  "💪 Entreno":             ["workouts", "workout", "apple_exercise_time", "exercise_time"],
  "🚶 Pasos":               ["step_count", "steps"],
  "🔥 Energía":             ["active_energy"],
  "🧍 De pie":              ["apple_stand_hour", "stand_hour"],
  "🪜 Pisos":               ["flights_climbed"],
  "❤️ HRV":                 ["heart_rate_variability", "heartRateVariability"],
  "🫀 FC reposo":           ["resting_heart_rate"],
  "💓 Recuperación cardio": ["cardio_recovery"],
  "🫁 VO₂max":              ["vo2_max", "cardioFitness"],
  "🏃 FC caminando":        ["walking_heart_rate_average"],
  "⚖️ % Grasa":             ["body_fat_percentage"],
  "☀️ Luz natural":         ["time_in_daylight"],
  "🌬️ Resp.":               ["respiratory_rate"],
};

// Lo que nunca se da por "no medido". Dos semanas sin entrenos ni minutos de ejercicio
// son también dos semanas sin ir al gimnasio, y desde los datos no hay forma de separar
// una cosa de la otra. Mientras el desglose solo escondía la fila daba igual; desde que
// lo no medido deja también de puntuar (`desgloseMedible`), sacarlo del total premiaría
// justo no entrenar. Por eso el componente tampoco se marca nunca `sinDatos`.
const _SIEMPRE_MEDIBLES = new Set(["💪 Entreno"]);

// Conjunto de etiquetas del desglose cuyas métricas llevan sin traer nada el tiempo
// suficiente como para darlas por muertas.
//
// Hay dos ventanas, y una métrica muere por la que se cumpla antes:
//  - La LARGA (`dias`) vale siempre, con cambio de aparato o sin él, pero no puede
//    empezar antes del corte: recién cambiado no ha dado tiempo a acumular `dias` de
//    nada, y dar por muerta una métrica el primer día sería tan falso como darla por
//    viva.
//  - La CORTA (`diasTrasCambio`) solo existe habiendo corte, y solo para las métricas
//    que llegaban a diario antes de él (ver `METRICA_MUERTA_DIAS_TRAS_CAMBIO`).
export function metricasMuertas(healthData, {
  hoy = null, dias = METRICA_MUERTA_DIAS, corte = null,
  diasTrasCambio = METRICA_MUERTA_DIAS_TRAS_CAMBIO,
} = {}) {
  const hasta = hoy || _isoHoy();
  const desdeLargo = _sumarDias(hasta, -(dias - 1));
  if (desdeLargo == null) return new Set();
  const corteStr   = corte ? String(corte) : null;
  const desdeCorto = _sumarDias(hasta, -(diasTrasCambio - 1));

  const muertas = new Set();
  for (const [etiqueta, nombres] of Object.entries(METRICAS_DEL_DESGLOSE)) {
    if (_SIEMPRE_MEDIBLES.has(etiqueta)) continue;
    const serie = findMetric(healthData, ...nombres);
    const hayEn = (desde, fin) => serie.some(
      d => d && d.date != null && String(d.date) >= desde && String(d.date) <= fin && _tieneMedida(d));

    if ((corteStr == null || corteStr <= desdeLargo) && !hayEn(desdeLargo, hasta)) {
      muertas.add(etiqueta);
      continue;
    }
    // La ventana corta tiene que caber ENTERA después del corte: mirar días del aparato
    // anterior sería contar como prueba justo lo que se quiere descartar.
    if (corteStr != null && desdeCorto != null && desdeCorto >= corteStr
        && !hayEn(desdeCorto, hasta) && _eraRegular(serie, corteStr, dias)) {
      muertas.add(etiqueta);
    }
  }
  return muertas;
}

// ── Sugerir la fecha del cambio de aparato ───────────────────────
// El corte solo sirve si está puesto, y ponerlo exige acordarse del día exacto en que
// dejaste el reloj anterior. La fecha está en los propios datos: cambiar de aparato deja
// una firma inconfundible —VARIAS métricas mueren el mismo día mientras OTRAS siguen
// llegando— que no se parece a nada más. Una semana sin llevar nada mata todas a la vez;
// una métrica que falla por su cuenta mata una sola.
//
// Por eso no hay lista de "lo que mide cada fabricante", igual que en `metricasMuertas`:
// lo que se detecta es el corte simultáneo, no el catálogo de nadie.
export const CAMBIO_MIN_METRICAS = 3;   // cuántas tienen que morir a la vez
export const CAMBIO_MIN_DIAS     = 3;   // sin datos, para no confundirlo con un retraso de sync
export const CAMBIO_VENTANA_DIAS = 2;   // holgura: no todas dejan de llegar el mismo día

// Devuelve `{ fecha, etiquetas }` con el primer día del aparato nuevo, o null si los
// datos no dibujan un cambio de aparato. Nunca decide sola: alimenta la sugerencia del
// panel ⚙, que el usuario confirma.
export function fechaCambioSugerida(healthData, {
  hoy = null, minMetricas = CAMBIO_MIN_METRICAS, minDias = CAMBIO_MIN_DIAS,
  ventana = CAMBIO_VENTANA_DIAS,
} = {}) {
  const hasta = hoy || _isoHoy();
  const limite = _sumarDias(hasta, -minDias);
  if (limite == null) return null;

  const ultimas = new Map();
  for (const [etiqueta, nombres] of Object.entries(METRICAS_DEL_DESGLOSE)) {
    const fechas = findMetric(healthData, ...nombres)
      .filter(d => d && d.date != null && _tieneMedida(d))
      .map(d => String(d.date));
    if (fechas.length) ultimas.set(etiqueta, fechas.reduce((a, b) => (a > b ? a : b)));
  }

  const paradas = [...ultimas].filter(([, f]) => f <= limite);
  // Si no sigue llegando NADA es que no llevas aparato, no que hayas cambiado de uno.
  if (paradas.length === 0 || paradas.length === ultimas.size) return null;

  // El grupo se ancla a la última de las que murieron: es el borde del cambio.
  const borde   = paradas.reduce((a, [, f]) => (f > a ? f : a), "");
  const minimo  = _sumarDias(borde, -ventana);
  if (minimo == null) return null;
  const grupo = paradas.filter(([, f]) => f >= minimo).map(([etiqueta]) => etiqueta).sort();
  if (grupo.length < minMetricas) return null;

  return { fecha: _sumarDias(borde, 1), etiquetas: grupo };
}

export function scoreFromBreakdown(breakdown) {
  // `sinDatos` queda fuera de la fracción entera: no tener el sensor de una métrica
  // no debe puntuar como tenerlo y sacar un cero.
  const todas = (breakdown || []).filter(b => b && Number(b.max) > 0);
  const filas = todas.filter(b => !b.sinDatos);
  const pts   = filas.reduce((s, b) => s + (Number(b.pts) || 0), 0);
  const max   = filas.reduce((s, b) => s + (Number(b.max) || 0), 0);
  const maxTotal = todas.reduce((s, b) => s + (Number(b.max) || 0), 0);
  // Sobre cuánto de lo puntuable se ha medido de verdad. Normalizar a 100 hace
  // comparables un día con nueve componentes y otro con cuatro, pero los deja también
  // INDISTINGUIBLES: un 78 medido con medio reloj se pinta a la misma altura que un 78
  // completo. La cobertura es lo que permite decirlo sin romper la comparación.
  return {
    pts, max,
    score:     max > 0 ? Math.round((pts / max) * 100) : null,
    cobertura: maxTotal > 0 ? max / maxTotal : null,
    componentes: filas.length,
    sinDatos:    todas.length - filas.length,
  };
}

// El desglose sin los componentes que este aparato no mide (`metricasMuertas`). Antes
// solo se escondían en el tooltip y seguían sumando al total: el % de grasa o el VO₂max
// arrastran su último valor conocido, así que una medida de hace semanas del reloj
// anterior puntuaba cada día sin verse, y las filas del tooltip no cuadraban con el
// número grande. Quien pinta el desglose y quien saca el total usan ESTA lista.
export function desgloseMedible(breakdown, noMedidos) {
  if (!noMedidos || !noMedidos.size) return breakdown || [];
  return (breakdown || []).filter(b => b && !noMedidos.has(b.label));
}

// ── El widget de bienestar: días, no registros ───────────────────
// Las medias «de la semana» del widget salían de `slice(-7)` y el «vs semana pasada» del
// peso, del octavo registro hacia atrás. Es el fallo que ya se había corregido en el
// correo (`_media`) y en el motor de conclusiones (`seriesTrend`), y que aquí seguía
// vivo: con la serie agujereada, siete registros pueden ser dos meses, y uno no se pesa
// a diario. Todo va por FECHA, con el «hoy» por parámetro para poder probarlo.
export const BIENESTAR_SEMANA_DIAS = 7;

// El valor de UN día, o null. La vista «Hoy» caía a la última fila de la serie cuando
// no había la de hoy —la de ayer, o la de hace tres semanas— y la puntuaba como si fuera
// de hoy sin decirlo. Un 0 es «no se midió», como en el resto del módulo.
export function valorDelDia(serie, dia) {
  if (!dia) return null;
  let v = null;
  for (const d of serie || []) {
    if (d && String(d.date) === String(dia)) v = Number(d.value);
  }
  return v != null && !isNaN(v) && v > 0 ? v : null;
}

// Las filas de los `dias` días que terminan en `hoy` (incluido).
export function filasDeLaSemana(serie, hoy, dias = BIENESTAR_SEMANA_DIAS) {
  const desde = _sumarDias(hoy, -(dias - 1));
  if (desde == null) return [];
  return (serie || []).filter(d => d && d.date != null
    && String(d.date) >= desde && String(d.date) <= String(hoy));
}

// Media de los días con dato de esa misma ventana, o null si no hay ninguno: nunca la de
// hace un mes con otro nombre. Es `mediaReciente` con la ventana de la semana.
export function mediaDeLaSemana(serie, hoy, dias = BIENESTAR_SEMANA_DIAS) {
  const m = mediaReciente(serie, hoy, { dias });
  return m ? m.valor : null;
}

// El «vs semana pasada» del peso, la grasa y la masa magra: la última medida contra la
// más cercana a `dias` días ANTES DE ELLA, dentro de una holgura. Anclado a la última
// medida y no a hoy a propósito: así un día sin pesada no cambia nada (ni la flecha ni su
// color), y la comparación solo se mueve cuando llega una medida nueva. Sin una medida
// dentro de la holgura no hay delta: comparar con la de hace un mes y llamarlo «semana
// pasada» es la mentira de antes. `diasAtras` dice cuántos días son de verdad.
export const CAMBIO_SEMANAL_HOLGURA = 3;

export function cambioSemanal(serie, { dias = 7, holgura = CAMBIO_SEMANAL_HOLGURA } = {}) {
  const medidas = (serie || [])
    .filter(d => d && d.date != null && Number(d.value) > 0 && _sumarDias(String(d.date), 0) != null)
    .map(d => ({ fecha: String(d.date), valor: Number(d.value) }))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  if (!medidas.length) return null;
  const ultima = medidas[medidas.length - 1];
  let ref = null;
  for (const m of medidas) {
    const atras = _diasEntre(m.fecha, ultima.fecha);
    if (atras == null || atras <= 0 || Math.abs(atras - dias) > holgura) continue;
    // Gana la más cercana a `dias`; a igualdad, la más antigua (la que cubre la semana).
    const mejor = ref == null || Math.abs(atras - dias) < Math.abs(ref.atras - dias)
      || (Math.abs(atras - dias) === Math.abs(ref.atras - dias) && atras > ref.atras);
    if (mejor) ref = { ...m, atras };
  }
  return {
    valor: ultima.valor, fecha: ultima.fecha,
    delta:         ref ? ultima.valor - ref.valor : null,
    diasAtras:     ref ? ref.atras : null,
    fechaAnterior: ref ? ref.fecha : null,
  };
}

// ── Histórico de la puntuación de bienestar ─────────────────────
// El widget solo enseña la foto de hoy o de la semana, así que no se ve si el mes va
// a mejor o a peor. Esto reconstruye la puntuación DIARIA de cada día a partir de las
// mismas series que ya sirve /health/metrics y con las mismas reglas
// (`wellnessBreakdown` en modo diario + `scoreFromBreakdown`): el histórico se deriva
// de lo que ya hay, sin tabla nueva ni nada que guardar.
//
// Como el score va normalizado a 100, los días con menos sensores siguen siendo
// comparables con los que los tienen todos.

// Índice fecha → valor numérico de una serie.
function _porFecha(serie) {
  const m = new Map();
  for (const d of serie || []) {
    if (d && d.date != null && d.value != null && !isNaN(Number(d.value))) m.set(d.date, Number(d.value));
  }
  return m;
}

// Referencia de HRV de un día: media de la ventana que va de D-14 a D-8. Es la misma
// que usa la vista diaria del widget (`slice(-14, -7)`), pero anclada a esa fecha en
// vez de a hoy, para que el día puntúe como habría puntuado entonces.
function _refHrv(hrvPorFecha, fecha, corte = null) {
  const vals = [];
  for (let i = 14; i >= 8; i--) {
    const f = _sumarDias(fecha, -i);
    if (f == null || (corte && f < String(corte))) continue;
    const v = hrvPorFecha.get(f);
    if (v != null && v > 0) vals.push(v);
  }
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}

// `conDesglose` añade a cada punto el desglose con el que se puntuó (el mapa del año lo
// enseña al tocar un día). Va detrás de una opción para que la forma de siempre —la
// que usan la sparkline y los tests— no cambie ni cargue 400 arrays que nadie mira.
export function wellnessHistory(healthData, { dias = 30, reloj = null, corte = null, conDesglose = false } = {}) {
  const series = {
    sleep: _porFecha(findMetric(healthData, "sleep_analysis", "sleep")
      .filter(d => !d.extra?.excluded)
      .map(d => ({ date: d.date, value: sleepHours(d) }))),
    work: _porFecha(findMetric(healthData, "workouts", "workout")
      .map(d => ({ date: d.date, value: d.extra?.workouts?.length || 0 }))),
    exercise: _porFecha(findMetric(healthData, "apple_exercise_time", "exercise_time")),
    steps:    _porFecha(findMetric(healthData, "step_count", "steps")),
    energia:  _porFecha(findMetric(healthData, "active_energy")),
    stand:    _porFecha(findMetric(healthData, "apple_stand_hour", "stand_hour")),
    flights:  _porFecha(findMetric(healthData, "flights_climbed")),
    hrv:      _porFecha(findMetric(healthData, "heart_rate_variability", "heartRateVariability")),
    rhr:      _porFecha(findMetric(healthData, "resting_heart_rate")),
    walkHr:   _porFecha(findMetric(healthData, "walking_heart_rate_average")),
    daylight: _porFecha(findMetric(healthData, "time_in_daylight")),
    resp:     _porFecha(findMetric(healthData, "respiratory_rate")),
  };
  // El Watch actualiza estas de higos a brevas: para cada día vale el último valor
  // conocido hasta esa fecha, que es lo que el widget habría mostrado ese día.
  const esporadicas = {
    vo2:       _porFecha(findMetric(healthData, "vo2_max", "cardioFitness")),
    bodyFat:   _porFecha(findMetric(healthData, "body_fat_percentage")),
    cardioRec: _porFecha(findMetric(healthData, "cardio_recovery")),
  };

  const fechas = new Set();
  for (const m of [...Object.values(series), ...Object.values(esporadicas)]) {
    for (const f of m.keys()) fechas.add(f);
  }
  const ordenadas = [...fechas].sort();

  const ultimo = { vo2: null, bodyFat: null, cardioRec: null };
  const salida = [];
  for (const fecha of ordenadas) {
    for (const k of Object.keys(ultimo)) {
      const v = esporadicas[k].get(fecha);
      if (v != null && v > 0) ultimo[k] = v;
    }

    // Un 0 en estas series es "no hubo dato", no "hubo cero" (igual que en el widget).
    const val = k => {
      const v = series[k].get(fecha);
      return v != null && v > 0 ? v : null;
    };
    const work     = series.work.get(fecha) || 0;
    const hrvMedia = _mediaVentana(series.hrv, fecha, HRV_SUAVIZADO_DIAS, corte);
    const sleep   = val("sleep");
    const steps   = val("steps");
    const rhr     = val("rhr");
    const energia = val("energia");
    // Mismo criterio de "hay algo que puntuar" que el widget: si no, saldría un número
    // construido casi entero a base de "sin datos".
    if (sleep == null && steps == null && rhr == null && energia == null && work === 0) continue;

    const desglose = wellnessBreakdown({
      isDaily: true,
      sleep, work, steps, rhr,
      exercise:     val("exercise"),
      activeEnergy: energia,
      stand:        val("stand"),
      flights:      val("flights"),
      hrv:          hrvMedia ? hrvMedia.valor : null,
      hrvN:         hrvMedia ? hrvMedia.n : 1,
      hrvPrev:      _refHrv(series.hrv, fecha, corte),
      // Anclada a ESTE día, no a hoy: si no, el mismo día del histórico puntuaría
      // distinto cada vez que se abre el dashboard y la sparkline dejaría de ser
      // comparable consigo misma. Misma razón que `_refHrv`.
      baselines:    wellnessBaselines(healthData, fecha, { corte }),
      cardioRec:    ultimo.cardioRec,
      vo2:          ultimo.vo2,
      walkHr:       val("walkHr"),
      bodyFat:      ultimo.bodyFat,
      daylight:     val("daylight"),
      resp:         val("resp"),
    });
    const { score, cobertura, sinDatos } = scoreFromBreakdown(desglose);
    // Cada punto lleva con qué se midió, no solo cuánto puntuó: un día sin reloj puntúa
    // sobre cuatro componentes en vez de sobre nueve, y en la sparkline eso se pinta
    // exactamente igual que un día malo. `estadoReloj` es null cuando no hay dato de
    // uso del reloj (histórico viejo o backend sin la sección), que no es lo mismo que
    // "sin_datos" — ahí sabemos que no llegó nada; aquí no sabemos nada.
    const estadoReloj = (reloj && reloj.dias) ? (reloj.dias[fecha] || "sin_datos") : null;
    if (score != null) salida.push({
      date: fecha, value: score, cobertura, sinDatos,
      estadoReloj, sinReloj: estadoReloj != null && !relojPuesto(estadoReloj),
      ...(conDesglose ? { desglose } : {}),
    });
  }
  return salida.slice(-dias);
}

// ── Tramos de color de las puntuaciones ──────────────────────────
// Los cortes vivían copiados inline en cada sitio que pintaba una nota (cabecera del
// sueño, barras de las 7 noches, número de bienestar): tres copias de 85/70/55 que solo
// coincidían porque nadie había tocado ninguna. El mapa del año los necesitaba otra vez,
// para tres métricas, y una cuarta copia era la que acabaría desincronizándose.
// `tramo` devuelve el índice del tramo: 0 es el mejor y `cortes.length` el peor.
export const TRAMOS_SUENO     = [85, 70, 55];        // Excelente / Bueno / Regular / Mejorable
export const TRAMOS_BIENESTAR = [80, 65, 50];        // Día excelente / Buen día / regular / flojo
export const TRAMOS_PASOS     = [10000, 8000, 6000]; // los mismos saltos que puntúa wellnessBreakdown

export function tramo(valor, cortes) {
  if (valor == null || cortes == null) return null;
  const v = Number(valor);
  if (isNaN(v)) return null;
  for (let i = 0; i < cortes.length; i++) if (v >= cortes[i]) return i;
  return cortes.length;
}

// ── Nota de sueño con la referencia anclada a su fecha ───────────
// La penalización de recuperación (`calcRecoveryMod`) compara la HRV, la FC en reposo y
// la respiración de una noche contra su media. Esa media la calculaba el widget con
// TODO lo que hubiera cargado, sin mirar la fecha: la misma noche puntuaba distinto con
// 30 días de datos que con 365, y distinto hoy que dentro de un mes, porque los días
// POSTERIORES entraban en su propia referencia. Ahora es la ventana D-30..D-1 de cada
// noche —la misma invariante que `_refHrv` y `baselinePersonal`—, así que una noche
// puntúa siempre como habría puntuado la mañana siguiente.
export const SUENO_REF_DIAS = 30;

const _SERIES_RECUPERACION = {
  hrv:  ["heart_rate_variability", "heartRateVariability"],
  rhr:  ["resting_heart_rate"],
  resp: ["respiratory_rate"],
};

function _indicesRecuperacion(healthData) {
  const out = {};
  for (const [k, nombres] of Object.entries(_SERIES_RECUPERACION)) {
    out[k] = _porFecha(findMetric(healthData, ...nombres));
  }
  return out;
}

// Media de los valores > 0 entre D-dias y D-1, sin cruzar el corte de dispositivo.
function _mediaReferencia(porFecha, fecha, dias, corte) {
  const hasta = _sumarDias(fecha, -1);
  let   desde = _sumarDias(fecha, -dias);
  if (hasta == null || desde == null) return null;
  if (corte && String(corte) > desde) desde = String(corte);
  let suma = 0, n = 0;
  for (const [f, v] of porFecha) {
    // Un 0 es "no se midió" (días sin reloj), igual que en el resto del módulo.
    if (f >= desde && f <= hasta && v > 0) { suma += v; n++; }
  }
  return n ? suma / n : null;
}

function _refDeIndices(indices, fecha, corte, dias) {
  const out = {};
  for (const k of Object.keys(_SERIES_RECUPERACION)) out[k] = _mediaReferencia(indices[k], fecha, dias, corte);
  return out;
}

export function refRecuperacion(healthData, fecha, { corte = null, dias = SUENO_REF_DIAS } = {}) {
  return _refDeIndices(_indicesRecuperacion(healthData), fecha, corte, dias);
}

// Hora "HH:MM" de un texto de fecha y hora cualquiera ("2026-03-14 07:12:00 +0100",
// ISO...). Health Auto Export manda `sleepEnd` tal cual en `extra`.
function _horaDeTexto(texto) {
  const m = /(\d{2}):(\d{2})/.exec(String(texto || ""));
  return m ? `${m[1]}:${m[2]}` : null;
}

// Una entrada por fila de sueño, ordenada por fecha, con su nota ya calculada. Es la
// ÚNICA fuente de la nota de sueño: la cabecera del widget, sus siete barras y el mapa
// del año leen de aquí, así que la barra de la última noche y el número grande no pueden
// volver a decir cosas distintas.
//
// `hoy` activa un respaldo que ya tenía el widget: si la noche de HOY aún no tiene su
// HRV/FC/respiración (el reloj sincroniza esas métricas más tarde que el sueño), se usa
// el último valor conocido. Solo para esa fila: con una noche vieja acabaría midiendo su
// descanso contra la recuperación de otro día.
export function sleepHistory(healthData, { dias = 30, corte = null, hoy = null } = {}) {
  const filas = findMetric(healthData, "sleep_analysis", "sleep")
    .filter(d => d && d.date != null)
    .sort((a, b) => (String(a.date) < String(b.date) ? -1 : String(a.date) > String(b.date) ? 1 : 0));
  if (!filas.length) return [];
  const indices = _indicesRecuperacion(healthData);

  const ultimoConocido = (porFecha, limite) => {
    let mejor = null, valor = null;
    for (const [f, v] of porFecha) if (v > 0 && f <= limite && (mejor == null || f > mejor)) { mejor = f; valor = v; }
    return valor;
  };
  const num = v => (v != null && !isNaN(Number(v)) ? Number(v) : null);

  const salida = filas.map(d => {
    const date    = String(d.date);
    const extra   = d.extra || {};
    const anulada = !!extra.excluded;
    const horas   = sleepHours(d);
    const fases   = {
      deep:  num(extra.deep),
      rem:   num(extra.rem),
      core:  num(extra.core ?? extra.light),
      awake: num(extra.awake),
    };
    const sleepStart = extra.sleep_start ?? null;
    const sleepEnd   = _horaDeTexto(extra.sleepEnd);
    const base = sleepBreakdown(horas, fases.deep, fases.rem, fases.awake, sleepStart);

    let recoveryMod = 0, recuperacion = null;
    if (!anulada && base) {
      const ref = _refDeIndices(indices, date, corte, SUENO_REF_DIAS);
      const delDia = k => {
        const v = indices[k].get(date);
        if (v != null && v > 0) return v;
        return hoy && date === String(hoy) ? ultimoConocido(indices[k], date) : null;
      };
      const valores = { hrv: delDia("hrv"), rhr: delDia("rhr"), resp: delDia("resp") };
      // Sin ninguna referencia la penalización vale 0: `calcRecoveryMod` ignora cada
      // métrica cuya base no es > 0, que es justo lo que hacía el widget.
      recoveryMod  = calcRecoveryMod(valores.hrv, valores.rhr, valores.resp, ref.hrv ?? 0, ref.rhr ?? 0, ref.resp ?? 0);
      recuperacion = { ...valores, ref };
    }
    return {
      date, anulada, horas,
      // Una noche anulada no puntúa, pero se devuelve: el mapa pinta su aspa y la tira
      // de siete noches su ×.
      score: anulada ? null : sleepScore(horas, fases.deep, fases.rem, fases.awake, sleepStart, recoveryMod),
      fases, sleepStart, sleepEnd, recoveryMod, recuperacion,
      filas: base ? base.filas : [],
      cap:   base ? base.cap : null,
    };
  });
  return salida.slice(-dias);
}

// Filas del desglose de una noche de `sleepHistory`, tal como las enseñan el tooltip del
// widget y el mapa del año: las de `sleepBreakdown`, la recuperación con una subfila por
// métrica penalizada (`indent`) y el techo por duración si recortó el total. Las filas
// sin `indent` suman exactamente la nota: si no cuadran consigo mismas, el desglose
// miente (fue el bug del tooltip de sueño).
export function desgloseNoche(noche) {
  if (!noche || noche.anulada || !noche.filas || !noche.filas.length) return [];
  const filas = [...noche.filas];
  const mod   = noche.recoveryMod || 0;
  if (mod < 0) {
    filas.push({ label: "Recuperación", detail: "", pts: mod, max: 0 });
    const r = noche.recuperacion || {}, ref = r.ref || {};
    const pct = (v, base) => (v - base) / base * 100;
    if (r.hrv != null && ref.hrv > 0) {
      const p = pct(r.hrv, ref.hrv), pts = p < -25 ? -8 : p < -15 ? -6 : p < -5 ? -3 : 0;
      if (pts < 0) filas.push({ label: "HRV", detail: `${Math.round(r.hrv)} vs ${Math.round(ref.hrv)} ms`, pts, max: 0, indent: true });
    }
    if (r.rhr != null && ref.rhr > 0) {
      const p = pct(r.rhr, ref.rhr), pts = p > 15 ? -7 : p > 10 ? -5 : p > 5 ? -3 : 0;
      if (pts < 0) filas.push({ label: "FC reposo", detail: `${Math.round(r.rhr)} vs ${Math.round(ref.rhr)} bpm`, pts, max: 0, indent: true });
    }
    if (r.resp != null && ref.resp > 0) {
      const p = pct(r.resp, ref.resp), pts = p > 15 ? -5 : p > 10 ? -3 : p > 5 ? -2 : 0;
      if (pts < 0) filas.push({ label: "Freq. resp.", detail: `${r.resp.toFixed(1)} vs ${ref.resp.toFixed(1)} rpm`, pts, max: 0, indent: true });
    }
  }
  // El techo por duración también tiene que verse: con una noche corta y fases buenas
  // recortaba el total sin aparecer en ninguna fila.
  const bruto = noche.filas.reduce((s, f) => s + f.pts, 0) + mod;
  if (noche.score != null && bruto > noche.score) {
    filas.push({ label: "Techo por duración", detail: `máx ${noche.cap} con ${hoursToHM(noche.horas)}`, pts: noche.score - bruto, max: 0 });
  }
  return filas;
}

// ── Rejilla del año (mapa de calor) ──────────────────────────────
// 53 columnas de lunes a domingo; la última es la semana que contiene `hoy`. Toda la
// aritmética va por `_sumarDias` (mediodía UTC): con `Date` local, los dos domingos de
// cambio de hora duplicaban o se comían un día y la rejilla se descolocaba desde ahí.
// La rejilla no sabe nada de valores: eso lo decide `estadoCelda`.
export const MESES_CORTOS_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const _DIAS_CORTOS_ES = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

// 0 = lunes … 6 = domingo.
function _filaSemana(iso) {
  return (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;
}

export function rejillaCalendario({ hoy = null, semanas = 53 } = {}) {
  const fin = hoy ? String(hoy) : _isoHoy();
  if (_sumarDias(fin, 0) == null || semanas < 1) return { semanas: [], meses: [] };
  const lunesFinal = _sumarDias(fin, -_filaSemana(fin));
  let f = _sumarDias(lunesFinal, -7 * (semanas - 1));
  const columnas = [], meses = [];
  for (let col = 0; col < semanas; col++) {
    const celdas = [];
    for (let fila = 0; fila < 7; fila++) {
      const futuro = f > fin;
      celdas.push({ fecha: f, col, fila, futuro });
      // Un mes cuyo día 1 aún no ha llegado no se rotula: la columna estaría vacía.
      if (f.endsWith("-01") && !futuro) meses.push({ col, etiqueta: MESES_CORTOS_ES[Number(f.slice(5, 7)) - 1] });
      f = _sumarDias(f, 1);
    }
    columnas.push(celdas);
  }
  return { semanas: columnas, meses };
}

// "mar 14 mar 2026".
export function fechaLargaCorta(iso) {
  if (_sumarDias(String(iso || ""), 0) == null) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  return `${_DIAS_CORTOS_ES[d.getUTCDay()]} ${d.getUTCDate()} ${MESES_CORTOS_ES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// "14 mar".
export function fechaDiaMes(iso) {
  if (_sumarDias(String(iso || ""), 0) == null) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  return `${d.getUTCDate()} ${MESES_CORTOS_ES[d.getUTCMonth()]}`;
}

// Estado de una celda del mapa en un modo: 'medido' | 'sin_reloj' | 'anulada' | 'vacio'.
// 'sin_reloj' existe para no pintar como día malo un día que simplemente se midió con
// menos sensores: el valor se conserva (sale en el desglose) pero la celda va rayada.
export function estadoCelda(modo, fecha, { bienestar = null, sueno = null, pasos = null, reloj = null } = {}) {
  const mapaReloj = reloj && reloj.dias ? reloj.dias : null;
  const vacio = punto => ({ estado: "vacio", valor: null, tramo: null, punto: punto || null });

  if (modo === "bienestar") {
    const p = bienestar ? bienestar.get(fecha) : null;
    if (!p) return vacio();
    return { estado: p.sinReloj ? "sin_reloj" : "medido", valor: p.value, tramo: tramo(p.value, TRAMOS_BIENESTAR), punto: p };
  }

  if (modo === "sueno") {
    const n = sueno ? sueno.get(fecha) : null;
    if (n && n.anulada) return { estado: "anulada", valor: null, tramo: null, punto: n };
    if (n && n.score != null) return { estado: "medido", valor: n.score, tramo: tramo(n.score, TRAMOS_SUENO), punto: n };
    // Sin noche que puntuar. Solo se afirma "sin reloj" si consta que ese día llegó algo
    // y ninguna métrica de noche: "sin_datos" es no saber, y se queda en vacío.
    const est = mapaReloj ? mapaReloj[fecha] : null;
    if (est != null && est !== "sin_datos" && !relojPuesto(est, "noche")) {
      return { estado: "sin_reloj", valor: null, tramo: null, punto: n || null };
    }
    return vacio(n);
  }

  if (modo === "pasos") {
    const v = pasos ? pasos.get(fecha) : null;
    if (v == null || !(v > 0)) return vacio();
    // Sin mapa de reloj, o sin entrada para ese día, no se sabe: se da por medido en vez
    // de inventar un "solo con el móvil".
    const est = mapaReloj ? mapaReloj[fecha] : null;
    const puesto = est == null || relojPuesto(est);
    return { estado: puesto ? "medido" : "sin_reloj", valor: v, tramo: tramo(v, TRAMOS_PASOS), punto: null };
  }
  return vacio();
}

// ── Rachas ───────────────────────────────────────────────────────
// Una racha se recorre por FECHA REAL, del día más antiguo a `hoy`, y distingue tres
// clases de día:
//  - cumple: suma.
//  - neutro: ni suma ni rompe. Un día sin reloj, una noche anulada o un día sin datos no
//    dicen nada de si se cumplió; romper la racha por ellos castigaría no llevar el
//    reloj, y sumarlos sería contar algo que no se midió.
//  - medido y no cumple: rompe.
// Dos matices:
//  - Más de RACHA_HUECO_MAX neutros seguidos también la cortan: tras una semana sin datos
//    ya no se puede afirmar que la racha seguía.
//  - Si `hoyAbierto`, un `hoy` que aún no cumple es neutro, porque la jornada está a
//    medias (mismo criterio que `relojRachaSinReloj`). Ni suma al hueco ni se cuenta
//    entre las neutras de la racha: todavía no ha pasado.
export const RACHA_HUECO_MAX   = 7;
export const RACHA_SUENO_HORAS = 7;
export const RACHA_PASOS       = 8000;

export function racha(dias, { hoy = null, cumple, neutro, hoyAbierto = true } = {}) {
  const fin = hoy ? String(hoy) : _isoHoy();
  const porFecha = new Map();
  for (const d of dias || []) if (d && d.fecha != null && String(d.fecha) <= fin) porFecha.set(String(d.fecha), d);
  const vacia = { actual: 0, neutrasActual: 0, maxima: 0, maximaDesde: null, maximaHasta: null };
  if (!porFecha.size) return vacia;
  const inicio = [...porFecha.keys()].sort()[0];

  let len = 0, desde = null, neutras = 0, hueco = 0;
  const out = { ...vacia };
  for (let f = inicio; f != null && f <= fin; f = _sumarDias(f, 1)) {
    const d = porFecha.get(f) || { fecha: f, valor: null, estado: "vacio" };
    const esHoy = f === fin;
    if (cumple(d)) {
      if (len === 0) desde = f;
      len++; hueco = 0;
      if (len >= out.maxima) { out.maxima = len; out.maximaDesde = desde; out.maximaHasta = f; }
      continue;
    }
    // Un hoy sin nada todavía está pendiente, no es un hueco: tampoco con `hoyAbierto`
    // apagado se cuenta entre las neutras.
    if (esHoy && (hoyAbierto || d.estado === "vacio")) continue;
    if (neutro(d)) {
      if (len > 0) {
        hueco++; neutras++;
        if (hueco > RACHA_HUECO_MAX) { len = 0; neutras = 0; hueco = 0; }
      }
      continue;
    }
    len = 0; neutras = 0; hueco = 0;
  }
  out.actual = len;
  out.neutrasActual = len > 0 ? neutras : 0;
  return out;
}

// Noches de RACHA_SUENO_HORAS o más. La noche de hoy ya está cerrada cuando llega (la
// fila lleva la fecha del despertar), así que aquí `hoy` NO es neutro por estar a
// medias: una noche corta hoy rompe como cualquier otra. Si aún no ha llegado, está
// pendiente y no cuenta para nada.
export function rachaSueno(sleepHist, reloj, { hoy = null } = {}) {
  const mapaReloj = reloj && reloj.dias ? reloj.dias : null;
  const dias = (sleepHist || []).map(n => {
    const est = mapaReloj ? mapaReloj[n.date] : null;
    const sinReloj = est != null && est !== "sin_datos" && !relojPuesto(est, "noche");
    return {
      fecha: n.date, valor: n.horas,
      estado: n.anulada ? "anulada" : !(n.horas > 0) ? "vacio" : sinReloj ? "sin_reloj" : "medido",
    };
  });
  return racha(dias, {
    hoy, hoyAbierto: false,
    cumple: d => d.estado === "medido" && d.valor >= RACHA_SUENO_HORAS,
    neutro: d => d.estado !== "medido",
  });
}

// Días de RACHA_PASOS pasos o más. Un día sin reloj cuenta de menos (el móvil en el
// bolsillo no ve todo lo que se anda): si aun así llega, suma; si no llega, no rompe,
// porque no se sabe si fue por andar poco o por no llevar el reloj.
export function rachaPasos(serieStepCount, reloj, { hoy = null } = {}) {
  const mapaReloj = reloj && reloj.dias ? reloj.dias : null;
  const dias = [];
  for (const d of serieStepCount || []) {
    const v = d && d.value != null ? Number(d.value) : null;
    if (!d || d.date == null || v == null || isNaN(v) || v <= 0) continue;
    const est = mapaReloj ? mapaReloj[d.date] : null;
    dias.push({ fecha: String(d.date), valor: v, estado: est == null || relojPuesto(est) ? "medido" : "sin_reloj" });
  }
  return racha(dias, {
    hoy,
    cumple: d => d.valor != null && d.valor >= RACHA_PASOS,
    neutro: d => d.estado !== "medido",
  });
}

// ── Conteo de ropa (widget temporal) ────────────────────────────
// Monedas soportadas: euro y baht tailandés (símbolo ฿).
// ── Calorías de mantenimiento MEDIDAS ────────────────────────────
// Las fórmulas (Mifflin-St Jeor, Katch-McArdle, Cunningham) estiman el gasto a partir
// de peso, altura, edad y masa magra, y se equivocan en ±300 kcal según lo musculado
// que estés y cuánto te muevas fuera del gimnasio. El mantenimiento real no hay que
// estimarlo: se deduce de dos series que ya están en la tabla.
//
// Si en una ventana comes una media de I kcal/día y tu peso sigue una pendiente de P
// kg/día, la diferencia entre lo que comes y lo que gastas es justo lo que explica ese
// movimiento del peso:
//
//     TDEE = I − P × KCAL_POR_KG
//
// El signo despista hasta que se piensa: si adelgazas, P es NEGATIVA, así que se RESTA
// un número negativo y el gasto sale por encima de la ingesta. Correcto — adelgazar es
// gastar más de lo que se come.
//
// La pendiente sale por mínimos cuadrados sobre todas las pesadas, no de restar la
// primera a la última: uno no se pesa siempre en las mismas condiciones y un solo día
// con retención de líquidos en cualquiera de los dos extremos se llevaría el número por
// delante. Con la regresión, una pesada rara es un punto más entre veinte.
//
// 7.700 kcal por kilo es la convención (≈7,7 kcal por gramo de tejido adiposo). No es
// exacta —parte del peso perdido es agua y glucógeno, sobre todo las dos primeras
// semanas— y por eso la ventana mínima es de dos semanas y la función avisa de la
// confianza que merece lo que devuelve.
export const KCAL_POR_KG = 7700;

// Pendiente de una serie (fecha, valor) por mínimos cuadrados, en unidades por día.
// Devuelve null si no hay al menos dos puntos en fechas distintas.
function _pendientePorDia(puntos) {
  if (!puntos || puntos.length < 2) return null;
  const base = puntos[0].date;
  const xs = [], ys = [];
  for (const p of puntos) {
    const x = _diasEntre(base, p.date);
    if (x == null) continue;
    xs.push(x);
    ys.push(p.value);
  }
  if (xs.length < 2) return null;
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den === 0 ? null : num / den;
}

// Qué le falta al cálculo para poder darse, en orden de lo que más cuesta conseguir.
// Se devuelve siempre (no solo cuando falla) para que la interfaz pueda decir "te
// faltan 4 días de registro" en vez de un hueco mudo, que es lo que hace que nadie
// entienda por qué el widget no enseña nada.
export function mantenimientoEstimado(healthData, {
  dias = 28, hoy = null,
  minDiasIngesta = 10, minPesadas = 5, minRecorridoDias = 14,
} = {}) {
  const hasta = hoy || _isoHoy();
  const desde = _sumarDias(hasta, -(dias - 1));
  const enVentana = serie => (serie || [])
    .filter(d => d && d.date != null && d.value != null)
    .filter(d => String(d.date) >= desde && String(d.date) <= hasta)
    .map(d => ({ date: String(d.date), value: Number(d.value) }))
    .filter(d => !isNaN(d.value) && d.value > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const ingesta = enVentana(findMetric(healthData, "dietary_energy"));
  const peso    = enVentana(findMetric(healthData, "weight_body_mass", "weight"));

  const mediaIngesta = ingesta.length
    ? ingesta.reduce((s, d) => s + d.value, 0) / ingesta.length
    : null;
  const recorrido = peso.length >= 2
    ? _diasEntre(peso[0].date, peso[peso.length - 1].date)
    : 0;
  const pendiente = _pendientePorDia(peso);

  const base = {
    kcal: null, confianza: null, falta: null,
    desde, hasta, dias,
    // Los mínimos viajan con el resultado para que la interfaz pueda decir "4 de 10
    // días" sin tener que conocerlos por su cuenta: dos copias de un umbral es como
    // empieza siempre la desincronización.
    minimos: { ingesta: minDiasIngesta, pesadas: minPesadas, recorrido: minRecorridoDias },
    diasIngesta: ingesta.length, mediaIngesta,
    pesadas: peso.length, recorridoDias: recorrido,
    pendienteKgSemana: pendiente == null ? null : pendiente * 7,
  };

  if (ingesta.length < minDiasIngesta) return { ...base, falta: "ingesta" };
  if (peso.length    < minPesadas)     return { ...base, falta: "peso" };
  if (recorrido == null || recorrido < minRecorridoDias || pendiente == null) {
    return { ...base, falta: "recorrido" };
  }

  const kcal = Math.round(mediaIngesta - pendiente * KCAL_POR_KG);
  // Un número imposible es un dato malo, no un metabolismo raro: una ingesta a medio
  // registrar o una báscula que mandó un valor en libras salen por aquí. Enseñarlo
  // sería peor que no enseñar nada, porque encima parece medido.
  if (kcal < 800 || kcal > 6000) return { ...base, falta: "datos" };

  const confianza =
    ingesta.length >= 21 && peso.length >= 10 && recorrido >= 21 ? "alta"  :
    ingesta.length >= 14 && peso.length >= 7  && recorrido >= 14 ? "media" : "baja";

  return { ...base, kcal, confianza };
}

export const CLOTHING_CURRENCIES = { EUR: "€", THB: "฿" };

// Formatea un importe con su símbolo de moneda al estilo español: coma decimal
// y sin decimales si el importe es entero.
export function formatMoney(amount, currency) {
  const sym = CLOTHING_CURRENCIES[currency] || "";
  const n   = Number(amount) || 0;
  const txt = Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ",");
  return `${txt} ${sym}`.trim();
}

// Suma los precios de las prendas agrupados por moneda. Devuelve un objeto
// { EUR: 12.5, THB: 450 } solo con las monedas presentes en la lista.
export function clothingTotals(items) {
  const totals = {};
  for (const it of items || []) {
    const cur   = it.currency || "EUR";
    const price = Number(it.price) || 0;
    totals[cur] = (totals[cur] || 0) + price;
  }
  return totals;
}

// ── Streaming PC ─────────────────────────────────────────────────────────
// La IP a la que hay que apuntar Artemis cuando estás fuera de casa. El agente
// la reporta en el mensaje del stage `vpn_ready` (Tailscale da una IP fija por
// máquina), así que se saca de ahí en vez de guardarla en ningún sitio: si el
// túnel no llegó a levantar, no hay evento y no hay IP que enseñar.
const RE_IPV4 = /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/;

export function hostStreaming(eventos) {
  for (let i = (eventos?.length || 0) - 1; i >= 0; i--) {
    const ev = eventos[i];
    if (ev?.stage !== "vpn_ready") continue;
    const m = RE_IPV4.exec(ev.message || "");
    if (m && m.slice(1).every(oct => Number(oct) <= 255)) return m[0];
  }
  return null;
}

// Por qué ha fallado un job del PC. El motivo viaja en el mensaje de la etapa `job_done`
// ("failed: …"), que es lo único que el agente reporta: el job no tiene ningún campo de
// error, y el modal leía un `error_reason` que no ha existido nunca — así que un fallo
// salía siempre sin explicar. "" si no hay motivo (o el job no ha fallado).
export function motivoFalloJob(eventos) {
  for (let i = (eventos?.length || 0) - 1; i >= 0; i--) {
    const ev = eventos[i];
    if (ev?.stage !== "job_done") continue;
    const msg = String(ev.message || "").trim();
    if (!/^failed\b/i.test(msg)) return "";
    return msg.replace(/^failed:?\s*/i, "").trim();
  }
  return "";
}

// Sondeos que se espera al motivo después de ver el job fallado.
export const JOB_GRACIA_MOTIVO = 2;

// Si el job ha terminado, con qué y por qué: `{status, reason}` o null si hay que seguir
// mirando. El agente cierra el job ANTES de reportar la etapa `job_done`, así que el
// sondeo que ve "failed" puede no traer todavía el motivo; y con el job terminado se deja
// de sondear, de modo que darlo por cerrado en ese momento dejaba el fallo sin explicar
// para siempre. Se esperan `JOB_GRACIA_MOTIVO` sondeos más antes de cerrarlo sin él.
export function cierreDeJob(status, eventos, sondeosSinMotivo = 0) {
  if (status !== "done" && status !== "failed") return null;
  const cerrado = (eventos || []).some(ev => ev?.stage === "job_done");
  if (status === "failed" && !cerrado && sondeosSinMotivo < JOB_GRACIA_MOTIVO) return null;
  return { status, reason: status === "failed" ? motivoFalloJob(eventos) : "" };
}

// Lo que `caja` ya ha hecho, por orden. En `pc.sh` las órdenes se llaman así (el nombre
// del fichero del pedido).
const CAJA_HECHO = {
  wol:       "encendido enviado",
  relanzar:  "agente lanzado",
  suspender: "PC suspendido",
  apagar:    "PC apagándose",
};
// Margen para comparar la hora de `caja` con la del navegador: son relojes distintos.
export const CAJA_MARGEN_MS = 30_000;

// La línea que enseña el modal del streaming con lo que ha hecho quien gobierna el PC
// (`GET /pc/estado`). `desde` es cuándo se pidió (ms): un resultado anterior es de otra
// orden y no dice nada de esta. `{ok, texto}` o null si no hay nada que decir.
//
// Existe porque «el PC no llega» y «el agente no arranca» se veían igual —un «encendiendo…»
// sin fin—, y el primero es justo el fallo que duró semanas sin que nadie lo viera.
//
// `motoresPedido` son los `motor` con que respondieron `/wake-pc` y `/relaunch-agent` al
// pedirlo. Si alguno dice "ha" es que ESE pedido no llegó a caja, aunque ahora el estado
// diga "caja" (el volumen ha vuelto, o el fallo no se ve en el directorio): sin cruzarlos,
// la pantalla decía «caja: trabajando en el pedido…» de algo que caja no había recibido.
export const CAJA_SIN_PEDIDO =
  "caja no ha recibido la orden: el backend no ha podido dejarle el pedido (¿está montado " +
  "/pc, y con escritura?). Ha ido a Home Assistant, de respaldo";

export function textoEstadoCaja(estado, desde, motoresPedido = []) {
  if (!estado) return null;
  const pedidoPorHa = Array.isArray(motoresPedido) && motoresPedido.includes("ha");
  if (estado.motor === "caja_sin_montar" || (estado.motor === "caja" && pedidoPorHa)) {
    return { ok: false, texto: CAJA_SIN_PEDIDO };
  }
  if (estado.motor !== "caja") {
    return { ok: true, texto: "Home Assistant lo recogerá en su próximo sondeo" };
  }
  const u = estado.ultimo;
  const t = Date.parse(u?.cuando || "");
  const reciente = Boolean(u) && Number.isFinite(t) && (!desde || t >= desde - CAJA_MARGEN_MS);
  const pendientes = Array.isArray(estado.pendientes) ? estado.pendientes : [];
  if (reciente) {
    const detalle = u.detalle ? `: ${u.detalle}` : "";
    if (!u.ok) {
      return {
        ok: false,
        texto: u.accion === "wol" ? `caja no ha podido enviar el encendido${detalle}`
                                  : `caja no llega al PC${detalle}`,
      };
    }
    const cola = pendientes.length ? ` · en cola: ${pendientes.join(", ")}` : "";
    return { ok: true, texto: `caja: ${CAJA_HECHO[u.accion] || u.accion || "hecho"}${cola}` };
  }
  if (pendientes.length) return { ok: true, texto: `caja: en cola (${pendientes.join(", ")})` };
  // Ni pendiente ni resultado: `pc.sh` borra el pedido ANTES de ejecutarlo, así que está
  // en ello (el relanzado espera hasta que el PC conteste por SSH).
  return { ok: true, texto: "caja: trabajando en el pedido…" };
}

// Cuánto se espera a que el agente reclame el job antes de decir que no ha arrancado:
// un PC apagado tarda en encender, y `caja` insiste por SSH un par de minutos más.
export const AGENTE_ARRANQUE_MAX_MS = 5 * 60_000;

// Si el agente debería haber reclamado ya el job y no lo ha hecho. Sin esto el modal
// seguía con «el PC se está encendiendo…» para siempre, aunque el PC no fuera a llegar.
export function agenteSinArrancar({ desde, ahora, status, eventos } = {}) {
  if (!desde || !ahora) return false;
  if (status && status !== "pending") return false;
  if ((eventos || []).length) return false;
  return ahora - desde > AGENTE_ARRANQUE_MAX_MS;
}

// Las filas de una métrica que las dos fuentes escriben con nombres distintos (Health
// Auto Export `apple_exercise_time`, el Atajo `exercise_time`), FUSIONADAS POR FECHA. Si
// las dos escribieron el mismo día, gana la primera de `names`. Es la misma regla que
// `_filas_por_alias` en el backend. Hasta octubre de 2026 devolvía solo el primer alias
// con filas —y los docs decían que fusionaba—: bastaba un día suelto escrito por una
// fuente para tapar meses guardados por la otra. Con un solo alias con filas devuelve esa
// serie tal cual (misma referencia), que es el caso de casi todas las métricas.
export function findMetric(metrics, ...names) {
  if (!metrics) return [];
  const conFilas = names.filter(n => metrics[n]?.length);
  if (conFilas.length <= 1) return conFilas.length ? metrics[conFilas[0]] : [];
  const porFecha = new Map();
  const sinFecha = [];
  for (const n of conFilas) {
    for (const f of metrics[n]) {
      if (f?.date == null) { sinFecha.push(f); continue; }
      const k = String(f.date).slice(0, 10);
      if (!porFecha.has(k)) porFecha.set(k, f);
    }
  }
  return [...[...porFecha.keys()].sort().map(k => porFecha.get(k)), ...sinFecha];
}

// Traduce el código WMO de Open-Meteo a icono + texto en español.
// Los códigos se agrupan por familia (grupos de la especificación WMO 4677).
export function weatherFromCode(code) {
  const map = {
    0:  ["☀️", "Despejado"],
    1:  ["🌤️", "Poco nuboso"],
    2:  ["⛅", "Parcialmente nuboso"],
    3:  ["☁️", "Nublado"],
    45: ["🌫️", "Niebla"],
    48: ["🌫️", "Niebla helada"],
    51: ["🌦️", "Llovizna ligera"],
    53: ["🌦️", "Llovizna"],
    55: ["🌦️", "Llovizna intensa"],
    56: ["🌧️", "Llovizna helada"],
    57: ["🌧️", "Llovizna helada"],
    61: ["🌧️", "Lluvia ligera"],
    63: ["🌧️", "Lluvia"],
    65: ["🌧️", "Lluvia fuerte"],
    66: ["🌧️", "Lluvia helada"],
    67: ["🌧️", "Lluvia helada"],
    71: ["🌨️", "Nieve ligera"],
    73: ["🌨️", "Nieve"],
    75: ["❄️", "Nieve fuerte"],
    77: ["🌨️", "Aguanieve"],
    80: ["🌦️", "Chubascos"],
    81: ["🌧️", "Chubascos"],
    82: ["⛈️", "Chubascos fuertes"],
    85: ["🌨️", "Chubascos de nieve"],
    86: ["❄️", "Chubascos de nieve"],
    95: ["⛈️", "Tormenta"],
    96: ["⛈️", "Tormenta con granizo"],
    99: ["⛈️", "Tormenta con granizo"],
  };
  const [emoji, label] = map[code] || ["🌡️", "—"];
  return { emoji, label };
}

// ── Jarvis ───────────────────────────────────────────────────────
// Tope de turnos que se mandan al backend. Tiene que ser <= JARVIS_MAX_HISTORIAL del
// backend (si no, el 422 llega en mitad de una conversación) y es lo único que hace
// crecer el coste de un turno: el historial viaja entero en cada petición.
export const JARVIS_MAX_HISTORIAL = 10;

// Tope de caracteres por turno. Tiene que ser <= JARVIS_MAX_MENSAJE del backend, que
// valida cada turno del historial con el mismo límite que el mensaje nuevo (`JarvisTurno.
// texto`, no solo `JarvisIn.mensaje`). Sin este recorte, una respuesta larga de Jarvis se
// queda en el historial y el 422 lo dispara ella, no el mensaje que estás escribiendo
// ahora — pero el error que se enseña dice "el mensaje es demasiado largo" igualmente,
// porque `detail` de FastAPI para un 422 de validación es una lista, no un string, y
// `motivoJarvis()` la descarta. Bloqueaba la conversación hasta que ese turno saliera de
// la ventana de los últimos JARVIS_MAX_HISTORIAL.
export const JARVIS_MAX_TURNO = 2000;

/** Turnos que se mandan como contexto: solo los que tienen texto, y solo los últimos.
 *  Los mensajes de sistema (errores de red, avisos de la UI) no son conversación y no
 *  deben viajar: pagarlos por token cada turno para que el modelo lea "Error de
 *  conexión" no aporta nada. */
export function jarvisHistorial(mensajes, max = JARVIS_MAX_HISTORIAL) {
  return (mensajes || [])
    .filter(m => (m?.rol === "user" || m?.rol === "assistant") && (m?.texto || "").trim())
    .slice(-max)
    // La marca del corte va al final y por fuera del recorte: si se cortara con el
    // texto, una respuesta larga perdería justo lo que dice que no se oyó entera.
    .map(m => {
      const marca = marcaDeCorte(m);
      return { rol: m.rol, texto: marca
        ? `${m.texto.slice(0, JARVIS_MAX_TURNO - marca.length - 1)} ${marca}`
        : m.texto.slice(0, JARVIS_MAX_TURNO) };
    });
}

/** El color de cada tipo de evento (`tipo` lo pone el backend: deporte, clase, uni u
 *  otro). Los mismos tonos que ya usaban los entrenos y las clases en el resto del
 *  dashboard, para que «verde» signifique deporte en todas partes. */
export const COLORES_TIPO_EVENTO = {
  deporte: "#6aaa82",
  clase:   "#8bb4d4",
  uni:     "#d9925a",
  otro:    "#c8a96e",
};

export function colorTipoEvento(tipo) {
  return COLORES_TIPO_EVENTO[tipo] || COLORES_TIPO_EVENTO.otro;
}

/** Fecha ISO a DD/MM/AAAA para las etiquetas de confirmación. */
function _fechaLegible(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Descripción legible de la acción que Jarvis deja propuesta, para el botón de
 *  confirmar. Sale de los ARGUMENTOS que ya viajan en la respuesta, no de cómo lo haya
 *  redactado el modelo: el usuario tiene que poder ver qué aprueba.
 *
 *  `contexto` trae lo que el dashboard YA tiene cargado (eventos, ideas) para traducir
 *  un id a su nombre real. Un id de Graph no se puede leer, así que sin esto la etiqueta
 *  de "borrar evento" sería un botón de confirmar a ciegas — y el nombre no puede salir
 *  del modelo, que es justo de quien hay que desconfiar aquí. */
export function jarvisEtiquetaAccion(pendiente, contexto = {}) {
  if (!pendiente) return null;
  const a = pendiente.argumentos || {};
  const nombreDe = (lista, id, campo) => {
    const encontrado = (lista || []).find(x => x?.id === id);
    return encontrado ? `"${encontrado[campo]}"` : "(uno que no está en la lista de ahora)";
  };

  switch (pendiente.herramienta) {
    case "crear_evento": {
      const titulo = (a.titulo || "").trim();
      if (!titulo) return null;
      const partes = [`Crear "${titulo}"`];
      const fecha = _fechaLegible(a.fecha);
      const hasta = _fechaLegible(a.repetir_hasta);
      // Una serie se aprueba con el mismo botón que un evento suelto: tiene que verse que
      // se repite y hasta cuándo, o se aprueba una cosa creyendo que es otra.
      if (fecha && hasta) {
        const [y, m, d] = a.fecha.split("-").map(Number);
        const dia = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][
          new Date(y, m - 1, d).getDay()];
        partes.push(`cada ${dia} del ${fecha} al ${hasta}`);
      } else if (fecha) partes.push(`el ${fecha}`);
      if (/^\d{2}:\d{2}$/.test(a.hora_inicio || "")) partes.push(`a las ${a.hora_inicio}`);
      else partes.push("(todo el día)");
      if ((a.lugar || "").trim()) partes.push(`en ${a.lugar.trim()}`);
      return partes.join(" ");
    }
    case "crear_tarea": {
      const titulo = (a.titulo || "").trim();
      if (!titulo) return null;
      const fecha = _fechaLegible(a.fecha);
      return `Apuntar en To Do "${titulo}"${fecha ? `, para el ${fecha}` : ""}`;
    }
    case "editar_evento": {
      if (!a.evento_id) return null;
      const cambios = [];
      if ((a.titulo || "").trim()) cambios.push(`título "${a.titulo.trim()}"`);
      const fecha = _fechaLegible(a.fecha);
      if (fecha && /^\d{2}:\d{2}$/.test(a.hora_inicio || "")) cambios.push(`${fecha} a las ${a.hora_inicio}`);
      if ((a.lugar || "").trim()) cambios.push(`en ${a.lugar.trim()}`);
      if (!cambios.length) return null;
      return `Cambiar el evento ${nombreDe(contexto.eventos, a.evento_id, "title")}: ${cambios.join(", ")}`;
    }
    case "reservar_bloques": {
      // Una línea por bloque, sacada de los argumentos: se aprueban varios eventos con un
      // solo botón y cada uno tiene que verse. Lo que no tenga forma válida se dice aquí,
      // para que el botón no aparente aprobar algo que el backend va a rechazar.
      const bloques = Array.isArray(a.bloques) ? a.bloques : [];
      if (!bloques.length) return null;
      const n = bloques.length;
      const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
      const lineas = [`Reservar ${n} bloque${n === 1 ? "" : "s"} en el calendario:`];
      for (const b of bloques) {
        const titulo = String(b?.titulo || "").trim();
        const fecha  = _fechaLegible(String(b?.fecha || "").trim());
        const ini    = String(b?.hora_inicio || "").trim();
        const fin    = String(b?.hora_fin || "").trim();
        const valido = titulo && fecha && hora.test(ini) && hora.test(fin) && fin > ini;
        lineas.push(valido
          ? `• "${titulo}" el ${fecha} de ${ini} a ${fin}`
          : `• "${titulo || "(sin título)"}" (fecha u hora no válidas: no se reservará)`);
      }
      if (n > 6) lineas.push("(son más de 6: no se reservará ninguno)");
      return lineas.join("\n");
    }
    case "ordenar_calendario":
      // Solo llega aquí con simular=false: simular es directo y no deja nada pendiente.
      return "Mover a su calendario (Deporte, Uni) los eventos que Jarvis acaba de enseñarte";
    case "borrar_evento":
      if (!a.evento_id) return null;
      return `Borrar del calendario el evento ${nombreDe(contexto.eventos, a.evento_id, "title")}`;
    case "borrar_idea":
      if (!a.idea_id) return null;
      return `Borrar la nota ${nombreDe(contexto.ideas, a.idea_id, "key")}`;
    case "cobrar_entrenamiento":
      return "Marcar como cobradas las sesiones pendientes de entrenamiento";
    case "encargar_proyecto": {
      // Se aprueba trabajo de un programador con terminal: tiene que verse qué y dónde.
      const titulo = String(a.titulo || "").trim();
      const encargo = String(a.encargo || "").replace(/\s+/g, " ").trim();
      if (!titulo || !encargo) return null;
      const repo = String(a.repo || "").trim();
      const proyecto = String(a.proyecto || "").trim();
      const donde = repo ? ` sobre ${repo} (rama y PR, sin tocar main)`
        : proyecto ? ` (sigue el proyecto ${proyecto})` : " (proyecto nuevo, en caja)";
      return `Encargar al programador "${titulo}"${donde}: ${encargo.slice(0, 300)}${encargo.length > 300 ? "…" : ""}`;
    }
    case "jellyfin_reproducir": {
      // El título lo escribe el modelo, pero el backend comprueba al ejecutar que es el
      // del elemento que va a poner: si no casa, no pone nada (`_jellyfin_cuadra`).
      const titulo = String(a.titulo || "").trim();
      if (!titulo || !String(a.item_id || "").trim()) return null;
      const donde = String(a.dispositivo || "").trim();
      return `Poner en Jellyfin "${titulo}" ${donde ? `en "${donde}"` : "en el cliente que esté abierto"}`;
    }
    case "arreglar_revision":
      // Sin argumentos que enseñar: lo que se aprueba es lanzar un agente que va a
      // tocar el repositorio, así que la etiqueta dice exactamente eso.
      return "Lanzar el agente que arregla los hallazgos de la última revisión nocturna "
        + "(abrirá un PR y lo mergeará si el CI pasa)";
    case "casa_ordenar": {
      // Solo llega aquí lo que no es un interruptor (cerraduras, persianas, alarma): se
      // enseña el servicio y la entidad tal cual van a viajar a Home Assistant.
      const servicio = String(a.servicio || "").trim();
      const entidad  = String(a.entidad || "").trim();
      if (!servicio || !entidad) return null;
      return `En casa: ejecutar ${servicio} sobre ${entidad}`;
    }
    case "mcp_conectar": {
      const nombre = String(a.nombre || "").trim();
      const url    = String(a.url || "").trim();
      if (!nombre || !url) return null;
      // El token NUNCA se enseña: solo si lo lleva. Esta etiqueta acaba en pantalla.
      const cred = String(a.token || "").trim() ? "con la credencial que le has dado" : "sin credencial";
      return `Conectar el servidor MCP "${nombre}" (${url.slice(0, 120)}), ${cred}`;
    }
    case "pelis_limpiar": {
      // Se borra con sus ficheros: tienen que verse los títulos. El backend vuelve a
      // calcular al ejecutar y solo borra lo que casa con estos títulos.
      const titulos = (Array.isArray(a.titulos) ? a.titulos : [])
        .map(t => String(t || "").trim()).filter(Boolean);
      if (!titulos.length) return null;
      const lista = titulos.slice(0, 8).map(t => `"${t}"`).join(", ")
        + (titulos.length > 8 ? ` y ${titulos.length - 8} más` : "");
      return `Borrar con sus ficheros (no hay papelera): ${lista}`;
    }
    case "mcp_desconectar":
      if (!String(a.nombre || "").trim()) return null;
      return `Desconectar el servidor MCP "${String(a.nombre).trim()}"`;
    case "mcp_usar": {
      // Acción sobre un servidor MCP: se enseña el servidor, la herramienta y los
      // argumentos TAL CUAL van a viajar — es lo que el usuario está aprobando.
      const servidor = String(a.servidor || "").trim();
      const util     = String(a.herramienta || "").trim();
      if (!servidor || !util) return null;
      const args  = JSON.stringify(a.argumentos || {});
      const extra = args && args !== "{}" ? ` con ${args.slice(0, 160)}` : "";
      return `Ejecutar "${util}" en el servidor ${servidor}${extra}`;
    }
    default:
      return null;
  }
}

/** Traduce un fallo de /jarvis a algo que se pueda leer y accionar.
 *  Un "no he podido responder" a secas mandaba a mirar la red cuando el problema real
 *  era un backend sin desplegar: cada código dice una cosa distinta y solo uno de ellos
 *  se arregla reintentando. */
export function jarvisMotivoError(status, detalle = "") {
  const d = (detalle || "").trim();
  if (status === 0)   return "No he podido conectar con el backend. ¿Está levantado?";
  if (status === 404) return "Este backend todavía no tiene Jarvis: falta desplegarlo (fly deploy).";
  if (status === 503) return d || "Falta configurar OPENAI_API_KEY en el backend.";
  if (status === 429) return "Demasiadas peticiones seguidas. Espera un momento.";
  if (status === 413 || status === 422) return d || "El mensaje es demasiado largo.";
  if (status >= 500)  return `El backend ha fallado (${status}). Mira el registro en ajustes.`;
  return d || `No he podido responder (error ${status}).`;
}

/** La mejor voz en español de las que ofrece el navegador (speechSynthesis.getVoices()).
 *  Preferencias, por orden: es-ES sobre otras variantes, y las voces "Natural"/"Neural"
 *  (las de Edge y Windows 11, mucho mejores que las clásicas) sobre las locales de
 *  sistema. Devuelve null si no hay ninguna en español: el que llama pone entonces solo
 *  `lang`, y el navegador elige. */
export function elegirVozEspanola(voces) {
  const candidatas = (voces || []).filter(v =>
    (v?.lang || "").toLowerCase().replace("_", "-").startsWith("es"));
  if (!candidatas.length) return null;
  const puntos = v => {
    const lang   = (v.lang || "").toLowerCase().replace("_", "-");
    const nombre = (v.name || "").toLowerCase();
    return (lang === "es-es" ? 4 : 0)
      + (/natural|neural/.test(nombre) ? 2 : 0)
      + (v.localService === false ? 1 : 0);
  };
  return candidatas.reduce((mejor, v) => (puntos(v) > puntos(mejor) ? v : mejor));
}

/** Prepara una respuesta de Jarvis para leerla en voz alta: las URLs deletreadas son
 *  insufribles y los adornos de markdown no se pronuncian. Acotado: una respuesta
 *  kilométrica tampoco se escucha entera. */
export function textoHablable(texto, max = 600) {
  return String(texto || "")
    .replace(/https?:\/\/\S+/g, "(enlace)")
    .replace(/[*_#`]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Silencio que se espera antes de dar por terminada una frase en el modo llamada.
 *
 *  Es la única pieza que decide si la conversación fluye o interrumpe. Demasiado corto y
 *  te corta a mitad de frase mientras piensas; demasiado largo y cada turno arrastra un
 *  silencio incómodo. 1,3 s es el punto donde una pausa normal al hablar todavía no
 *  cuenta como final. No se fía del `isFinal` del navegador: Chrome lo emite muy pronto y
 *  trocea una frase en tres. */
export const JARVIS_SILENCIO_MS = 1300;

/** Si lo que se ha dicho es una despedida, para colgar sin tocar el botón.
 *
 *  Deliberadamente corta y anclada al principio de la frase: "adiós" suelto cuelga, pero
 *  "dile adiós a las vacaciones" no. Colgar por error a media conversación molesta más
 *  que tener que pulsar. */
export function esFinDeLlamada(texto) {
  const t = String(texto || "")
    .toLowerCase()
    .normalize("NFD").replace(/\p{Diacritic}/gu, "")   // adiós → adios
    .replace(/[.,;!?¡¿]/g, " ")
    .trim();
  return /^(adios|chao|chau|cuelga|corta( la llamada)?|hasta luego|hasta ahora|nos vemos)( |$)/.test(t);
}

// ── El sí que se entiende ──────────────────────────────────────────────────────
// Mikel, el 2026-11-18: «que no solo le valga un sí, sino también un sí hazlo, un sí
// dale…». La misma lógica que `_respuesta_si_no` del backend y `siONo` de la voice-app
// (lib/confirmacion.js): si cambia una, cambian las tres.
//   - Frases hechas que se reducen a una palabra («por supuesto», «ni de coña»), y luego
//     palabra a palabra: las de sí y las de no deciden, el relleno solo no dice nada, y
//     mezclar sí y no es «no lo sé».
//   - Un imperativo con su pronombre es un sí («llámala», «bórralas», «mándaselo»), menos
//     los que deshacen («cancélalo», «déjalo»). De verbos conocidos: «pastilla» acaba igual.
//   - Las palabras de la propia propuesta (`contexto`) también son relleno: a «¿Llamo a
//     Saioa?», «sí, llama a Saioa» es un sí entero.
//   - Lo que matiza («pero», «mejor», «espera», «cambia») nunca es un sí: va al modelo.
//   - Las opiniones no son órdenes: «perfecto», «correcto», «exacto» o «eso es» se dicen al
//     oír una propuesta sin haber decidido nada, y solos no confirman.
const SN_FRASES = [
  ["por supuesto", "claro"], ["sin duda", "claro"], ["claro que si", "si"], ["como no", "claro"],
  ["de acuerdo", "vale"], ["a tope", "vale"], ["venga va", "venga"], ["dale cana", "dale"],
  ["adelante con ello", "adelante"], ["manos a la obra", "vale"], ["ni de cona", "no"],
  ["ni hablar", "no"], ["para nada", "no"], ["mejor no", "no"], ["ahora no", "no"],
  ["todavia no", "no"], ["aun no", "no"], ["no lo hagas", "no"], ["no hagas nada", "no"],
  ["dejalo estar", "dejalo"], ["que va", "no"],
];
const SN_SI = new Set(`si sii sip sisi vale venga va dale adelante claro hazlo confirmo
  confirmado ok okey oka okay okis procede tira afirmativo obvio obviamente vamos yes llama
  borra abre cierra enciende apaga pon manda envia crea apunta reserva programa guarda pide
  lanza`.split(/\s+/));
const SN_NO = new Set(`no nop dejalo deja cancela cancelalo cancelala anula anulalo olvidalo
  olvidate quita para negativo nunca`.split(/\s+/));
const SN_RELLENO = new Set(`anda ando tio tia hombre joder hostia ostia cono ya pues eh ah oye
  mira bueno perfecto que senor ahora mismo todo toda todos todas eso esto lo la los las le
  les a al el ella ellas ellos tambien rapido cuando puedas porfa gracias genial muy bien y e
  con de`.split(/\s+/));
const SN_MATIZA = new Set("pero mejor espera cambia aunque antes despues luego nada otro otra".split(" "));
const SN_PRONOMBRE = "[ae]?(?:me|te|se)?(?:lo|la|los|las|le|les)$";
const SN_IMPERATIVO_SI = new RegExp("^(?:llam|borr|quit|abr|cierr|enciend|apag|pon|mand|envi|cre|apunt"
  + "|reserv|program|guard|pid|lanz|met|anad|agreg|compr|descarg|hazl?)" + SN_PRONOMBRE);
const SN_IMPERATIVO_NO = new RegExp("^(?:cancel|anul|olvid|dej|par|qued)" + SN_PRONOMBRE);
// «¡Que lo mandes!»: el subjuntivo de los mismos verbos (parche 56 del teléfono, 2026-12-09).
const SN_SUBJUNTIVO_SI = /^(?:mand|envi|llam|hag|pong|cre|apunt|reserv|borr|abr|enciend|apagu|guard|pid|lanc)(?:e|es|a|as)$/;

function snNormalizar(texto) {
  let t = String(texto || "")
    .toLowerCase()
    .normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\b(por favor|porfa|porfi|jarvis)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [frase, una] of SN_FRASES) t = t.replace(new RegExp(`\\b${frase}\\b`, "g"), una);
  return t;
}

/** "si", "no" o null (no está claro, o dice otra cosa). `contexto`: el texto de lo que se
 *  propuso, cuyas palabras cuentan como relleno. */
export function respuestaHablada(texto, contexto = "") {
  const palabras = snNormalizar(texto).split(" ").filter(Boolean);
  if (!palabras.length || palabras.length > 12) return null;
  const dePropuesta = new Set(snNormalizar(contexto).split(" ").filter(Boolean));
  let si = false, no = false;
  for (const p of palabras) {
    if (SN_MATIZA.has(p)) return null;
    if (SN_NO.has(p) || SN_IMPERATIVO_NO.test(p)) no = true;
    else if (SN_SI.has(p) || SN_IMPERATIVO_SI.test(p) || SN_SUBJUNTIVO_SI.test(p)) si = true;
    else if (!SN_RELLENO.has(p) && !dePropuesta.has(p)) return null;
  }
  if (si === no) return null;
  return si ? "si" : "no";
}

/** Si lo dicho es un «sí»: el equivalente hablado de pulsar «Confirmar».
 *
 *  Existe porque por teléfono NO HAY BOTÓN. Hasta que esto se escribió, una acción
 *  propuesta en el modo llamada solo se podía ejecutar tocando la pantalla: decías «sí»,
 *  el turno volvía al modelo, y el modelo —que no puede ejecutar lo que está pendiente de
 *  confirmar— volvía a proponer lo mismo. Un bucle en el que la conversación se quedaba
 *  atascada y cada vuelta costaba dinero.
 *
 *  «Sí, pero cambia el título» no confirma nada: lleva un matiz, así que va al modelo como
 *  cualquier otra frase — que es exactamente lo que hay que hacer con un sí que trae
 *  condiciones. Aquí solo pasa lo inequívoco (`respuestaHablada`).
 *
 *  Y la garantía de fondo no se toca: quien decide sigue siendo una persona. Lo que se
 *  reconoce aquí es su decisión dicha en voz alta, y acaba en el MISMO endpoint que el
 *  botón (`/jarvis/ejecutar`). El modelo no puede autoconfirmarse por este camino. */
export function esConfirmacionHablada(texto, contexto = "") {
  return respuestaHablada(texto, contexto) === "si";
}

/** Lo contrario: un «no» descarta la acción propuesta.
 *
 *  Sin esto, decir «no, déjalo» mandaba el turno al modelo con la acción todavía
 *  pendiente, y volvía a ofrecerla. Descartar es tan necesario como aceptar para que la
 *  conversación pueda seguir a otra cosa. */
export function esNegacionHablada(texto, contexto = "") {
  return respuestaHablada(texto, contexto) === "no";
}

// ── Finanzas (cartera de Indexa Capital) ─────────────────────────
// Todo lo que llega del backend puede venir a `null`, y ahí `null` significa "no se
// sabe" (Indexa no respondió a la parte de rendimiento), nunca cero. De ahí que los tres
// formateadores devuelvan "—" en vez de "0 €": un cero es una afirmación sobre el dinero
// de alguien y esa afirmación no la tenemos.

/** Euros con separador de miles español. `signo` antepone el + a los positivos, que es
 *  lo que quiere una plusvalía y no un saldo. */
export function formatoEuros(valor, { decimales = 0, signo = false } = {}) {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return "—";
  const txt = valor.toLocaleString("es-ES", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
  return `${signo && valor > 0 ? "+" : ""}${txt} €`;
}

/** Un porcentaje que YA viene en porcentaje (13.64 → "13,6 %"). */
export function formatoPorcentaje(pct, { decimales = 1, signo = false } = {}) {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return "—";
  const txt = pct.toLocaleString("es-ES", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
  return `${signo && pct > 0 ? "+" : ""}${txt} %`;
}

/** Las rentabilidades de Indexa vienen en FRACCIÓN (0.0523 = 5,23 %). Existe esta función
 *  aparte para que la conversión esté en un solo sitio: multiplicar por 100 a ojo en cada
 *  sitio donde se pinte es la forma segura de que algún día se muestre un 0,05 %. */
export function formatoRentabilidad(fraccion, opciones = {}) {
  if (typeof fraccion !== "number" || !Number.isFinite(fraccion)) return "—";
  return formatoPorcentaje(fraccion * 100, opciones);
}

// Orden fijo de las clases de activo en la barra de mezcla. Fijo y no por tamaño a
// propósito: si los tramos se reordenaran cada vez que una clase adelanta a otra, la
// barra dejaría de poder compararse de un vistazo con la de la semana pasada.
export const CLASES_CARTERA = ["acciones", "bonos", "monetario", "efectivo", "otros"];

/** Distribución {clase: euros} → tramos ordenados con su peso en la cartera.
 *  Las clases sin dinero no salen; una clase que el backend no conozca va al final. */
export function mezclaCartera(distribucion) {
  const entradas = Object.entries(distribucion || {})
    .filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0);
  const total = entradas.reduce((acc, [, v]) => acc + v, 0);
  if (!total) return [];
  return entradas
    .sort((a, b) => {
      const ia = CLASES_CARTERA.indexOf(a[0]), ib = CLASES_CARTERA.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([clase, valor]) => ({ clase, valor, pct: (valor / total) * 100 }));
}

/** Cuánto se ha movido la cartera desde el día anterior de la serie.
 *
 *  Se compara con el ÚLTIMO DÍA CON DATO, no con "ayer" del calendario: Indexa no valora
 *  fines de semana ni festivos, así que restar contra una fecha que no existe en la serie
 *  daría siempre 0 en lunes — un "no se movió" que sería mentira. */
export function variacionCartera(serie) {
  const puntos = (serie || []).filter(p => p && typeof p.valor === "number");
  if (puntos.length < 2) return null;
  const [anterior, ultimo] = [puntos[puntos.length - 2], puntos[puntos.length - 1]];
  const delta = ultimo.valor - anterior.valor;
  return {
    desde: anterior.fecha,
    valor: delta,
    pct:   anterior.valor ? (delta / anterior.valor) * 100 : null,
  };
}

// ── Finanzas: lo que pusiste frente a lo que puso el mercado ─────
// La gráfica de la cartera de Indexa con dos líneas: el valor y el aportado NETO
// (descuenta retiradas y traspasos de salida). Todo lo que mide subidas y caídas lo
// hace sobre la plusvalía (valor − aportado), nunca sobre el valor: con el valor, cada
// aportación sería una subida y cada retirada una caída, y ninguna de las dos la ha
// hecho el mercado. Y `aportado: null` es "no se sabe" (falló /performance), nunca 0:
// pintarlo como cero dibujaría una plusvalía igual a toda la cartera.

const DIA_MS = 86400000;

/** Los rangos del selector. `dias` son naturales y cuentan desde el último punto. */
export const RANGOS_CARTERA = [
  { id: "3m",   etiqueta: "3M",   dias: 92 },
  { id: "1a",   etiqueta: "1A",   dias: 366 },
  { id: "todo", etiqueta: "Todo", dias: null },
];

const _numeroFinito = v => typeof v === "number" && Number.isFinite(v);

/** Los puntos utilizables de una serie (valor numérico y fecha que se entiende), con su
 *  instante en `t` para no volver a parsear la fecha en cada cálculo. En orden. */
function _puntosCartera(serie) {
  return (serie || [])
    .map(p => (p && _numeroFinito(p.valor) ? { ...p, t: Date.parse(p.fecha) } : null))
    .filter(p => p && Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t);
}

// Lo que sale de recortarSerie tiene la forma de la serie del backend, sin el `t` interno.
const _sinT = p => { const q = { ...p }; delete q.t; return q; };

/** Los ids de los rangos que tiene sentido ofrecer: los que tienen al menos dos puntos
 *  y enseñan algo que otro rango no enseña ya. 1A con menos de 92 días sería 3M otra
 *  vez, y «Todo» solo aporta si la serie semanal empieza antes que la diaria. */
export function rangosDisponibles(serie, serieLarga) {
  const diaria = _puntosCartera(serie);
  const larga  = _puntosCartera(serieLarga);
  const fuera  = [];
  if (diaria.length >= 2) {
    fuera.push("3m");
    if (diaria[diaria.length - 1].t - diaria[0].t > 92 * DIA_MS) fuera.push("1a");
  }
  if (larga.length >= 2 && (!diaria.length || larga[0].t < diaria[0].t)) fuera.push("todo");
  return fuera;
}

/** Los puntos de un rango. 3M y 1A recortan la serie diaria contando desde la fecha del
 *  ÚLTIMO punto y no desde hoy: Indexa valora con un par de días de retraso y contar
 *  desde hoy le quitaría esos días al rango. «Todo» es la semanal hasta donde empieza la
 *  diaria y la diaria desde ahí, sin fechas repetidas. */
export function recortarSerie({ serie, serieLarga } = {}, rango) {
  const diaria = _puntosCartera(serie);
  const def    = RANGOS_CARTERA.find(r => r.id === rango);
  if (!def) return diaria.map(_sinT);
  if (def.dias == null) {
    const larga = _puntosCartera(serieLarga);
    if (!diaria.length) return larga.map(_sinT);
    const inicio = diaria[0].t;
    return [...larga.filter(p => p.t < inicio), ...diaria].map(_sinT);
  }
  if (!diaria.length) return [];
  const corte = diaria[diaria.length - 1].t - def.dias * DIA_MS;
  return diaria.filter(p => p.t >= corte).map(_sinT);
}

const _conAportado = puntos => _puntosCartera(puntos).filter(p => _numeroFinito(p.aportado));

/** Cuánto cambió la cartera en el rango y de dónde salió: lo puesto y lo que hizo el
 *  mercado (`mercado = cambio − aportado`). Mide entre el primer y el último punto con
 *  aportado conocido, porque sin él no hay forma de separar una cosa de la otra. */
export function repartoRango(puntos) {
  const pts = _conAportado(puntos);
  if (pts.length < 2) return null;
  const [ini, fin] = [pts[0], pts[pts.length - 1]];
  const cambio   = fin.valor - ini.valor;
  const aportado = fin.aportado - ini.aportado;
  return { desde: ini.fecha, hasta: fin.fecha, cambio, aportado, mercado: cambio - aportado };
}

// Plusvalía redondeada al céntimo: restar dos importes en coma flotante deja restos del
// orden de 1e-12, y una "caída" de una billonésima de euro no es una caída.
const _plusvalia = p => Math.round((p.valor - p.aportado) * 100) / 100;

/** La mayor caída de la plusvalía en los puntos: del pico al valle posterior más bajo.
 *  `recuperadaEn` son los días NATURALES del valle a la primera fecha en que la
 *  plusvalía vuelve a la del pico, o null si no ha vuelto dentro de los puntos. Una
 *  aportación en plena caída no la tapa y una retirada no la crea: ninguna de las dos
 *  mueve la plusvalía. */
export function mayorCaida(puntos) {
  const pts = _conAportado(puntos).map(p => ({ ...p, p: _plusvalia(p) }));
  if (pts.length < 2) return null;
  let pico = 0, mejor = null;
  pts.forEach((pt, i) => {
    if (pt.p >= pts[pico].p) { pico = i; return; }
    const euros = pt.p - pts[pico].p;
    if (!mejor || euros < mejor.euros) mejor = { pico, valle: i, euros };
  });
  if (!mejor || mejor.euros === 0) return null;
  const picoPt  = pts[mejor.pico], vallePt = pts[mejor.valle];
  const vuelta  = pts.slice(mejor.valle + 1).find(pt => pt.p >= picoPt.p);
  return {
    desde:        picoPt.fecha,
    hasta:        vallePt.fecha,
    euros:        mejor.euros,
    pct:          picoPt.valor ? (mejor.euros / picoPt.valor) * 100 : null,
    recuperadaEn: vuelta ? Math.round((vuelta.t - vallePt.t) / DIA_MS) : null,
  };
}

/** Lo lejos que está la plusvalía de hoy (el último punto con aportado) de su máximo
 *  histórico, que calcula el backend sobre la serie diaria entera. `euros` ≤ 0. */
export function distanciaMaximo(maximo, puntos) {
  if (!maximo || !_numeroFinito(maximo.plusvalia)) return null;
  const pts = _conAportado(puntos);
  if (!pts.length) return null;
  const ultimo = pts[pts.length - 1];
  const actual = _plusvalia(ultimo);
  const esHoy  = ultimo.fecha === maximo.fecha || actual >= maximo.plusvalia;
  return { fecha: maximo.fecha, euros: esHoy ? 0 : actual - maximo.plusvalia, esHoy };
}

/** Los polígonos del relleno entre las dos líneas: verde donde el valor va por encima
 *  de lo aportado y rojo donde va por debajo. En cada cruce se mete el punto de corte
 *  interpolado en los DOS tramos, para que los polígonos se toquen justo ahí y no quede
 *  ni un hueco ni un solape. Un día sin aportado corta el tramo: ese hueco no se rellena,
 *  porque rellenarlo sería inventarse cuánto había puesto. */
export function tramosRelleno(puntos) {
  const tramos = [];
  let actual = null;
  for (const p of _puntosCartera(puntos)) {
    if (!_numeroFinito(p.aportado)) { actual = null; continue; }
    const q = { t: p.t, valor: p.valor, aportado: p.aportado };
    const positivo = q.valor >= q.aportado;
    if (actual && actual.positivo !== positivo) {
      const prev = actual.puntos[actual.puntos.length - 1];
      const d0 = prev.valor - prev.aportado, d1 = q.valor - q.aportado;
      const f  = d0 / (d0 - d1);
      const v  = prev.valor + f * (q.valor - prev.valor);
      // En el cruce valor y aportado son el mismo número; se pone el mismo en los dos
      // en vez de interpolar cada uno y fiarse de que la coma flotante coincida.
      const cruce = { t: prev.t + f * (q.t - prev.t), valor: v, aportado: v };
      actual.puntos.push(cruce);
      actual = { positivo, puntos: [cruce] };
      tramos.push(actual);
    } else if (!actual) {
      actual = { positivo, puntos: [] };
      tramos.push(actual);
    }
    actual.puntos.push(q);
  }
  // Un tramo de un solo punto (un día con aportado entre dos huecos) no encierra área.
  return tramos.filter(tr => tr.puntos.length >= 2);
}

/** Las escalas de la gráfica. X va por TIEMPO y no por índice: en «Todo» se juntan
 *  puntos semanales y diarios, y por índice la parte diaria ocuparía cinco veces lo que
 *  le toca. Y va entre el mínimo y el máximo de las dos líneas con un 6 % de aire, sin
 *  arrancar en 0: lo que se mira es el hueco entre ellas, no su altura. */
export function escalaGrafica(puntos, ancho, alto, margen = 0) {
  const pts = _puntosCartera(puntos);
  const valores = pts.flatMap(p => (_numeroFinito(p.aportado) ? [p.valor, p.aportado] : [p.valor]));
  const t0 = pts.length ? pts[0].t : 0;
  const t1 = pts.length ? pts[pts.length - 1].t : 0;
  const min = valores.length ? Math.min(...valores) : 0;
  const max = valores.length ? Math.max(...valores) : 0;
  const aire = (max - min) * 0.06 || Math.abs(max) * 0.01 || 1;
  const lo = min - aire, hi = max + aire;
  const x = t => (t1 === t0 ? ancho / 2 : margen + ((t - t0) / (t1 - t0)) * (ancho - 2 * margen));
  const y = v => alto - margen - ((v - lo) / (hi - lo)) * (alto - 2 * margen);
  return { x, y, min, max };
}

// ── Finanzas: reparto del patrimonio ─────────────────────────────
// Indexa, Revolut y la cartera manual de ETFs siguen SIN sumarse en un total a la
// vista: "cuánto tengo" mezclando inversión con plusvalía, saldo de cuenta corriente y
// una cartera llevada a mano es un número que no responde a ninguna pregunta. Pero
// "DÓNDE está el dinero" sí es una pregunta legítima y distinta, y es la única que
// contesta este reparto: devuelve pesos relativos, y el widget pinta porcentajes.
//
// Lo que no se sabe NO cuenta como cero, igual que en el resto del módulo: si a un ETF
// le falta el precio (Yahoo falló) o Indexa no respondió, el reparto sale marcado como
// incompleto para que el widget lo diga. Unos porcentajes calculados sobre una parte
// del patrimonio y presentados como si fueran sobre el todo mienten sin que se note.

/** `{finanzas, carteraEtf}` (las respuestas tal cual de `/finanzas/resumen` y
 *  `/finanzas/etfs`) → `{ tramos: [{id, etiqueta, valor, pct}], total, completo }`.
 *
 *  De mayor a menor, no en un orden fijo como la barra de mezcla por clase de activo:
 *  ahí las clases son siempre las mismas cinco y conviene poder comparar la barra de
 *  hoy con la de la semana pasada, mientras que aquí las fuentes entran y salen (un ETF
 *  nuevo, una cuenta que se cierra) y no hay orden canónico que preservar. */
export function repartoPatrimonio({ finanzas, carteraEtf } = {}) {
  const numero = v => typeof v === "number" && Number.isFinite(v);
  const tramos = [];
  let completo = true;

  // Indexa entra como UNA porción aunque haya varias cuentas: esto dice en qué sitios
  // está el dinero, y el desglose por cuenta ya está en las filas de justo encima.
  if (finanzas?.error) {
    completo = false;
  } else if (finanzas?.configurado) {
    const valor = finanzas?.total?.valor;
    if (numero(valor)) {
      if (valor > 0) tramos.push({ id: "indexa", etiqueta: "Indexa Capital", valor });
    } else {
      completo = false;
    }
  }
  // `configurado: false` (sin token) no es un hueco: es una fuente que no existe. Solo
  // cuenta como incompleto lo que sí debería tener valor y no lo tiene.

  const revolut = finanzas?.revolut;
  if (revolut?.configurado) {
    const cuentas = revolut.cuentas || [];
    if (cuentas.length > 1) {
      cuentas.forEach((c, i) => {
        if (numero(c?.saldo)) {
          if (c.saldo > 0) tramos.push({ id: `revolut-${i}`, etiqueta: c.nombre || "Revolut", valor: c.saldo });
        } else {
          completo = false;
        }
      });
    } else if (numero(revolut.saldo)) {
      if (revolut.saldo > 0) tramos.push({ id: "revolut", etiqueta: "Revolut", valor: revolut.saldo });
    } else {
      completo = false;
    }
  }

  if (carteraEtf?.error) {
    completo = false;
  } else {
    for (const e of carteraEtf?.etfs || []) {
      if (numero(e?.valor_actual)) {
        if (e.valor_actual > 0) tramos.push({ id: `etf-${e.ticker}`, etiqueta: e.nombre || e.ticker, valor: e.valor_actual });
      } else if (numero(e?.participaciones) && e.participaciones > 0) {
        // Hay participaciones pero Yahoo no dio precio: el ETF existe y no se sabe
        // cuánto vale. Un ETF dado de alta y sin comprar todavía no es un hueco.
        completo = false;
      }
    }
  }

  const total = tramos.reduce((acc, t) => acc + t.valor, 0);
  if (!total) return { tramos: [], total: 0, completo };
  return {
    tramos: tramos
      .sort((a, b) => b.valor - a.valor)
      .map(t => ({ ...t, pct: (t.valor / total) * 100 })),
    total,
    completo,
  };
}

// ── Alarmas de respaldo ──────────────────────────────────────────────────────
// El backend devuelve `cuando` ya en hora local, como "YYYY-MM-DD HH:MM": no hay que
// volver a convertir nada aquí (y hacerlo sería el bug de zona horaria de siempre, en
// una pantalla donde equivocarse por una hora es equivocarse del todo).

/** Los días de la semana en orden ISO: el 1 es el lunes, igual que en el backend
 *  (`isoweekday`) y que en la fila de `alarmas`. Nada de empezar en domingo aquí: la
 *  única traducción a la numeración de JavaScript (`getDay()`) vive en `lineaTiempo`. */
export const DIAS_SEMANA = ["lunes", "martes", "miércoles", "jueves", "viernes",
                            "sábado", "domingo"];

/** Cómo se lee una alarma: "mañana a las 08:30", "hoy a las 08:30", "el vie 12 a las 07:00".
 *  La hora va SIEMPRE en 24h y con dos dígitos: "8:30" a secas se lee como "las ocho y
 *  media" sin saber de cuál de las dos, y este es el widget donde equivocarse de mitad
 *  del día es equivocarse del todo.
 *  `hoy` se pasa para poder probarlo sin depender del reloj de la máquina. */
export function alarmaEnPalabras(cuando, hoy = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(cuando || ""));
  if (!m) return "";
  const [, a, mes, d, hh, mm] = m;
  // Comparar por día del calendario, no por diferencia de horas: entre las 23:00 de hoy
  // y las 00:30 de mañana hay hora y media, y son días distintos.
  const dia    = new Date(Number(a), Number(mes) - 1, Number(d));
  const cero   = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const dias   = Math.round((dia - cero) / 86400000);
  const laHora = `${hh}:${mm}`;
  if (dias === 0) return `hoy a las ${laHora}`;
  if (dias === 1) return `mañana a las ${laHora}`;
  const nombre = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][dia.getDay()];
  return `el ${nombre} ${Number(d)} a las ${laHora}`;
}

/** Los días de una alarma que se repite, en palabras: "todos los lunes", "los lunes,
 *  miércoles y viernes", "todos los días". Vacío si no se repite. */
export function alarmaRepeticionTexto(repetir) {
  const dias = (repetir || []).map(Number).filter(d => d >= 1 && d <= 7);
  if (!dias.length) return "";
  if (dias.length === 7) return "todos los días";
  // En plural: "todos los lunes" pero "todos los sábados". De lunes a viernes el plural
  // es invariable porque ya acaban en -s; sábado y domingo no, y sin esto salía "todos
  // los sábado".
  const nombres = dias.map(d => {
    const dia = DIAS_SEMANA[d - 1];
    return dia.endsWith("s") ? dia : `${dia}s`;
  });
  if (nombres.length === 1) return `todos los ${nombres[0]}`;
  return `los ${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
}

/** Cuándo suena una alarma, se repita o no. Para una semanal la fecha exacta de la
 *  próxima vez sobra —lo que quieres saber es que suena todos los lunes—, y lo que hay
 *  que dejar claro es la hora. */
export function alarmaCuandoTexto(alarma, hoy = new Date()) {
  const repeticion = alarmaRepeticionTexto(alarma?.repetir);
  if (!repeticion) return alarmaEnPalabras(alarma?.cuando, hoy);
  const m = /(\d{2}):(\d{2})$/.exec(String(alarma?.cuando || ""));
  return m ? `${repeticion} a las ${m[1]}:${m[2]}` : repeticion;
}

/** Una alarma puesta: si hay días en que no suena, cuáles o hasta cuándo. */
function alarmaPuestaTexto(alarma, hoy) {
  const dias = alarma?.no_suena_dias || (alarma?.no_suena_el ? [alarma.no_suena_el] : []);
  if (alarma?.saltada) {
    return dias.length > 1 && alarma?.suena_de_nuevo
      ? `no suena hasta ${alarmaDormirDiaTexto(alarma.suena_de_nuevo.slice(0, 10), hoy)}`
      : "esta vez no suena";
  }
  if (!dias.length) return "puesta";
  return `puesta · no suena ${alarmaDormirDiaTexto(dias[0], hoy)}`
    + (dias.length > 1 ? ` y ${dias.length - 1} más` : "");
}

/** Qué está haciendo una alarma ahora mismo, en una palabra. */
export function alarmaEstadoTexto(alarma, hoy = new Date()) {
  const intentos = Number(alarma?.intentos) || 0;
  switch (alarma?.estado) {
    // «Déjame dormir»: sigue puesta, pero esta vez no va a sonar. Tiene que verse en la
    // fila: una semanal que dice «puesta» a secas parece que te va a despertar igual.
    case "armada":   return alarmaPuestaTexto(alarma, hoy);
    // Ya sonó y sigue esperando respuesta: es lo que más importa distinguir de "puesta",
    // porque significa que la casa está a punto de despertarse.
    case "avisada":  return "esperando que confirmes";
    case "escalada": return `insistiendo (${intentos})`;
    // «5 min más»: callada, y vuelve a sonar a esa hora.
    case "pospuesta": return alarma?.vuelve ? `vuelve a sonar a las ${alarma.vuelve}` : "pospuesta";
    default:         return alarma?.estado || "";
  }
}

/** El día que se salta «Déjame dormir», en palabras: "hoy", "mañana" o "el vie 12".
 *  Es "hoy" cuando se pulsa de madrugada (a la 01:30, la alarma de las 07:00 es de hoy
 *  aunque se piense en ella como "la de mañana"). */
export function alarmaDormirDiaTexto(dia, hoy = new Date(), mayuscula = false) {
  const texto = alarmaEnPalabras(`${dia || ""} 00:00`, hoy).replace(/ a las 00:00$/, "");
  return mayuscula ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;
}

/** ¿Hay alguna alarma sonando ahora mismo? Es lo que decide si el widget enseña el
 *  botón grande de «Estoy despierto» en vez de la lista de siempre. Una pospuesta («5 min
 *  más») cuenta: va a volver a sonar, y «Estoy despierto» es lo que la quita. */
export function alarmaSonando(alarmas) {
  return (alarmas || []).find(a => a?.estado === "avisada" || a?.estado === "escalada")
    || (alarmas || []).find(a => a?.estado === "pospuesta") || null;
}

/** La decisión de revisión que hay que consumir por haber abierto el dashboard desde la
 *  notificación: `{ id, accion }`, o `null` si esta carga no viene de ahí.
 *
 *  Es el segundo camino del botón «Arreglarlo»: cuando el evento del móvil a Home
 *  Assistant se perdió —2026-09-14, cinco avisos seguidos— pulsar «Arreglarlo» no lanzó
 *  ninguna sesión, y como el aviso tampoco fallaba en ninguna parte, la única señal de
 *  que algo iba mal era que no pasaba nada. Este camino no pasa por Home Assistant:
 *  confirma con el JWT que el dashboard ya lleva guardado.
 *
 *  Aquí abrir el dashboard vale y en la alarma no: «¿lo arreglo?» se contesta mirando lo
 *  que se ha roto, y «estoy despierto» se pulsa a oscuras para que algo deje de sonar.
 *
 *  La acción se valida contra la lista que acepta el backend, y el id contra la forma de
 *  un UUID: los dos viajan a una URL del backend y los escribe quien quiera. */
export function revisionDeUrl(busqueda) {
  try {
    const p  = new URLSearchParams(busqueda || "");
    const id = p.get("revision") || "";
    const ac = p.get("accion") || "";
    if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) return null;
    return ["arreglar", "nada"].includes(ac) ? { id, accion: ac } : null;
  } catch {
    return null;   // una query rota no decide nada
  }
}

// ── El parte del turno de noche ───────────────────────────────────────────────

/** Los nombres de cada área del parte, en el orden en que se enseñan. El orden no es
 *  alfabético: primero lo que encargaste y lo que Jarvis te ha dejado hecho por su cuenta
 *  (el turno de Claude), después lo que pide una decisión tuya (correos redactados, un PR
 *  esperando permiso) y después lo que solo hay que saber. */
export const AREAS_NOCHE = [
  { id: "recado", label: "Lo que me encargaste" },
  { id: "jarvis", label: "Te he dejado preparado" },
  { id: "correo", label: "Correo" },
  { id: "codigo", label: "Código" },
  { id: "agenda", label: "Agenda" },
];

/** Lo que el turno de Claude miró y dejó fuera, para la línea que se despliega al pie del
 *  parte. Es lo que permite corregirle: sin verlo no se sabe si descarta bien. */
export function descartadosNoche(parte) {
  const lista = parte?.claude?.descartados;
  return (Array.isArray(lista) ? lista : []).filter(d => d?.titulo);
}

/** Por qué un correo del parte se quedó sin borrador, en una etiqueta corta.
 *
 *  El backend guarda el motivo en clave (`en_copia`, `automatico`…) y no la frase: lo que
 *  se escribe en Supabase es el hecho, y cómo se cuenta es cosa de quien lo enseña. Estas
 *  son las de LEER, en una tarjeta estrecha; el backend tiene las suyas en prosa, que son
 *  las que DICE Jarvis. Un motivo que no esté en la tabla se enseña tal cual en vez de
 *  desaparecer: uno nuevo tiene que verse raro, no volverse invisible. */
const MOTIVOS_NO_RESPONDER = {
  automatico:         "Sin borrador · remitente automático",
  remitente_apartado: "Sin borrador · remitente apartado",
  en_copia:           "Sin borrador · vas en copia",
  cuerpo_no_leido:    "Sin borrador · no se pudo leer",
};
export function motivoNoResponder(clave) {
  if (!clave) return "";
  return MOTIVOS_NO_RESPONDER[clave] || `Sin borrador (${clave})`;
}

/** El parte agrupado por área y ya contado, listo para pintar.
 *
 *  Se separa de la pantalla porque es lo único de todo esto que se puede probar sin un
 *  navegador, y porque la misma cuenta la necesitan el widget y la frase de una línea.
 *  Un parte que no ha llegado (`null`) y uno vacío se distinguen: el primero es "aún no
 *  se sabe" y el segundo "no hubo nada", y decir "no hubo nada" mientras carga sería
 *  mentir durante medio segundo. */
export function agruparParteNoche(parte) {
  const items = Array.isArray(parte?.items) ? parte.items : [];
  const grupos = AREAS_NOCHE
    .map(a => ({ ...a, items: items.filter(i => i?.area === a.id) }))
    .filter(g => g.items.length > 0);
  return {
    fecha:      parte?.fecha || "",
    grupos,
    total:      items.length,
    pendientes: items.filter(i => (i?.estado || "pendiente") === "pendiente").length,
    borradores: items.filter(i => i?.datos?.borrador).length,
  };
}

/** El parte en una línea, para la cabecera del widget.
 *
 *  Deliberadamente NO reproduce la frase que escribe el backend (`_frase_parte`): ésa se
 *  DICE al descolgar y por eso va en prosa; ésta se LEE de un vistazo sobre un widget
 *  estrecho y va en cuentas. Si el backend manda la suya, se prefiere la del backend. */
export function fraseParteNoche(parte) {
  if (!parte) return "";
  if (parte.frase) return parte.frase;
  const { total, borradores } = agruparParteNoche(parte);
  if (!total) return "No hubo nada que hacer esta noche.";
  const trozos = [`${total} cosa${total === 1 ? "" : "s"}`];
  if (borradores) trozos.push(`${borradores} con la respuesta ya escrita`);
  return trozos.join(", ") + ".";
}


// ── Configuración de widgets ─────────────────────────────────────────────────

// Fusiona la config de widgets guardada en localStorage con los defaults, saneando
// cada entrada campo a campo. Vale para el modo completo y para el simple.
//
// Un widget nuevo que la config guardada aún no conoce entra DESPUÉS del id más
// cercano que le precede en `defaults` y ya está en la config (guardado o recién
// insertado, para que dos nuevos seguidos conserven su orden); si no hay ninguno, al
// principio. Antes iba siempre al final, así que un widget pensado para estar arriba
// —«Lo siguiente», debajo de Jarvis— aparecía al fondo de la columna para cualquiera
// que ya tuviera una config guardada, que en la práctica es todo el mundo.
export function fusionarConfigWidgets(guardada, defaults, columnas = {}) {
  const copiaDefaults = () => defaults.map(w => ({ ...w }));
  if (!Array.isArray(guardada)) return copiaDefaults();
  const porId = new Map(defaults.map(d => [d.id, d]));
  const fusion = guardada
    .filter(w => w && typeof w === "object" && w.id && w.id !== "__split__")
    .map(w => ({
      id: w.id,
      label: porId.get(w.id)?.label || w.label,
      visible: w.visible !== false,
      column: w.column || columnas[w.id] || "left",
      width:  typeof w.width  === "number" ? w.width  : undefined,
      height: typeof w.height === "number" ? w.height : undefined,
      // widthPct es lo que de verdad pinta el ancho (wrapResizable). Al reconstruir
      // la entrada campo a campo se quedaba fuera, así que los anchos ajustados se
      // perdían en cada recarga.
      widthPct: typeof w.widthPct === "number" ? w.widthPct : undefined,
    }));
  if (fusion.length === 0) return copiaDefaults();
  defaults.forEach((def, i) => {
    if (fusion.some(w => w.id === def.id)) return;
    let pos = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = fusion.findIndex(w => w.id === defaults[j].id);
      if (idx >= 0) { pos = idx + 1; break; }
    }
    fusion.splice(pos, 0, { ...def });
  });
  return fusion;
}

/** Qué hacer con una nota de voz que el backend no pudo guardar.
 *
 *  Cuando falla el guardado, Whisper y GPT ya se han cobrado y el audio no se queda en
 *  ningún sitio, así que el backend devuelve la transcripción dentro del error
 *  (`detail: {mensaje, transcript}`). Si la hay, se devuelve para rellenar el formulario
 *  de texto y reintentar por /ideas/text sin volver a dictar; si no (no se entendió el
 *  audio, límite de peticiones, sin conexión), al menos un error que se vea: antes se
 *  callaba y la nota desaparecía sin que nadie se enterara. */
export function rescateNotaDeVoz(data) {
  const detalle = data?.detail;
  const texto = typeof detalle?.transcript === "string" ? detalle.transcript.trim() : "";
  if (texto) {
    return { texto, error: "No se pudo guardar la nota de voz; aquí tienes lo que dijiste" };
  }
  const motivo = typeof detalle === "string" ? detalle : detalle?.mensaje;
  return {
    texto: "",
    error: motivo ? `No se pudo guardar la nota de voz (${motivo})` : "No se pudo guardar la nota de voz",
  };
}

/** Por qué no se ha podido empezar a grabar una nota de voz, en una frase que diga qué
 *  hacer. `error` es lo que lanzó `getUserMedia` (un `DOMException`, que se distingue por
 *  `name`), o `"sin_soporte"` si el navegador no tiene `mediaDevices` o `MediaRecorder`
 *  (Safari antiguo, una página sin https). Antes no había `try`: el botón no hacía nada
 *  y la promesa rechazada se perdía en la consola. */
export function textoErrorMicro(error) {
  if (error === "sin_soporte") return "Este navegador no deja grabar audio: escribe la idea";
  switch (error?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Sin permiso del micrófono: dalo en los ajustes del navegador y vuelve a probar";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No hay ningún micrófono conectado";
    case "NotReadableError":
    case "AbortError":
      return "El micrófono está ocupado por otra aplicación";
    default:
      return "No se ha podido abrir el micrófono";
  }
}

/** El permiso de notificaciones del navegador: `"granted"`, `"denied"`, `"default"` o
 *  `"no_hay"` si el navegador no tiene la API. Safari en el iPhone solo la tiene con la
 *  PWA instalada: fuera de ella `Notification` ni siquiera existe, y leer
 *  `Notification.permission` en el render tiraba el panel ⚙ (y con él la página). */
export function permisoNotificaciones(api = globalThis.Notification) {
  try {
    const permiso = api?.permission;
    return ["granted", "denied", "default"].includes(permiso) ? permiso : "no_hay";
  } catch {
    return "no_hay";
  }
}
