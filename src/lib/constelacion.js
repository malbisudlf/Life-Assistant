// Lógica pura de la constelación (src/components/jarvis/Constelacion.jsx): dónde va cada
// estrella, de qué color brilla, cuántos pulsos lanza cada enlace y a qué velocidad, el
// halo del calor y cómo se dice cada métrica en la ficha. Sin DOM ni reloj: lo que llega es
// lo de `GET /jarvis/constelacion` (backend/constelacion.py) y lo que sale son números.

export const COLORES = {
  arriba:    "#5ee7ff",
  degradado: "#ffb547",
  caido:     "#ff5f57",
  dormido:   "#9d8cff",
  sin_datos: "#5d7380",
};

export const TEXTO_ESTADO = {
  arriba:    "En pie",
  degradado: "Con fallos",
  caido:     "Caído",
  dormido:   "Durmiendo",
  sin_datos: "Sin señal",
};

// Orden de los grupos alrededor de cada núcleo: así lo de la voz queda junto, lo de las
// pelis junto, etc., y la constelación tiene «brazos» en vez de un anillo uniforme.
const ORDEN_GRUPOS = ["jarvis", "voz", "ia", "casa", "red", "monitor", "pelis", "otros"];

export function colorDe(estado) {
  return COLORES[estado] || COLORES.sin_datos;
}

/** Las posiciones de todo, en un lienzo de `ancho` × `alto`. Los núcleos a un tercio de cada
 *  lado y sus servicios en abanico hacia fuera, dejando libre el hueco que mira al otro
 *  núcleo (por ahí pasa el túnel). Dos radios alternos para que no se pisen los nombres. */
export function colocar(datos, ancho, alto) {
  const pos = {};
  const nucleos = datos?.nucleos || [];
  const cx = { caja: ancho * 0.3, jacobo: ancho * 0.7 };
  const cy = alto * 0.5;
  nucleos.forEach(n => { pos[n.id] = { x: cx[n.id] ?? ancho / 2, y: cy }; });
  const R = Math.max(60, Math.min(ancho * 0.2, alto * 0.4));
  for (const maq of ["caja", "jacobo"]) {
    const suyos = (datos?.servicios || [])
      .filter(s => s.maquina === maq)
      .sort((a, b) => (ORDEN_GRUPOS.indexOf(a.grupo) - ORDEN_GRUPOS.indexOf(b.grupo))
        || a.nombre.localeCompare(b.nombre, "es"));
    const n = suyos.length;
    if (!n) continue;
    // caja mira a la derecha (hacia jacobo): su abanico va de 60° a 300° pasando por 180°;
    // jacobo, el mismo dado la vuelta. Ángulos en grados, 0 = derecha, sentido horario.
    const hueco = 60;
    const desde = maq === "caja" ? hueco : 180 + hueco;
    const barrido = 360 - 2 * hueco;
    suyos.forEach((s, i) => {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const ang = ((desde + t * barrido) * Math.PI) / 180;
      const r = R * (i % 2 ? 0.74 : 1);
      const c = pos[maq] || { x: cx[maq], y: cy };
      pos[s.id] = { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r, ang };
    });
  }
  return pos;
}

/** Cuántos pulsos viajan a la vez por un enlace: ninguno en reposo, tres si va lleno. */
export function pulsosDe(actividad) {
  const a = Number(actividad) || 0;
  if (a < 0.05) return 0;
  if (a < 0.35) return 1;
  if (a < 0.7) return 2;
  return 3;
}

/** Lo que tarda un pulso en recorrer el enlace (s): cuanto más tráfico, más deprisa. */
export function duracionPulso(actividad) {
  const a = Math.min(1, Math.max(0, Number(actividad) || 0));
  return Math.round((4.2 - 3.4 * a) * 100) / 100;
}

/** El halo del calor, de 0 (frío, sin halo) a 1 (90 °C o más) y su color. */
export function haloDe(temperatura) {
  const t = Number(temperatura);
  if (!Number.isFinite(t) || t <= 45) return { fuerza: 0, color: COLORES.arriba };
  const fuerza = Math.min(1, (t - 45) / 45);
  const color = t >= 80 ? COLORES.caido : t >= 65 ? COLORES.degradado : COLORES.arriba;
  return { fuerza: Math.round(fuerza * 100) / 100, color };
}

/** Radio de una estrella: los núcleos grandes, los servicios según lo que se mueven. */
export function radioDe(nodo, esNucleo) {
  if (esNucleo) return 26;
  return 5 + Math.round((Number(nodo?.actividad) || 0) * 5);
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

/** Las líneas de la ficha de un nodo: [etiqueta, valor], solo las que tienen dato. */
export function fichaDe(nodo) {
  if (!nodo) return [];
  const m = nodo.metricas || {};
  const lineas = [["Estado", TEXTO_ESTADO[nodo.estado] || nodo.estado]];
  const poner = (etiqueta, valor, fmt) => {
    if (valor !== null && valor !== undefined) lineas.push([etiqueta, fmt(valor)]);
  };
  // Núcleo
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

/** La línea de debajo: «39 en pie · 2 con fallos · 1 caído». */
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

/** Lo que más importa ahora: los nodos con algo que contar, peor estado primero. */
export function alertas(datos) {
  const peso = { caido: 0, degradado: 1, sin_datos: 2, dormido: 3, arriba: 4 };
  return [...(datos?.nucleos || []), ...(datos?.servicios || [])]
    .filter(n => n.estado === "caido" || n.estado === "degradado")
    .sort((a, b) => (peso[a.estado] - peso[b.estado]) || a.nombre.localeCompare(b.nombre, "es"));
}

/** Las estrellas del fondo: siempre las mismas para la misma semilla (no bailan al refrescar). */
export function estrellasFondo(n, ancho, alto, semilla = 7) {
  let s = semilla >>> 0 || 1;
  const azar = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  return Array.from({ length: n }, () => ({
    x: azar() * ancho, y: azar() * alto, r: 0.3 + azar() * 1.1, o: 0.15 + azar() * 0.5,
  }));
}

/** El trazo de un enlace: una curva suave (no una recta) del núcleo a la estrella. */
export function trazo(a, b, curva = 0.18) {
  if (!a || !b) return "";
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  const cx = mx - dy * curva, cy = my + dx * curva;
  const f = v => Math.round(v * 10) / 10;
  return `M${f(a.x)},${f(a.y)} Q${f(cx)},${f(cy)} ${f(b.x)},${f(b.y)}`;
}
