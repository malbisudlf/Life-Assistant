import { useId, useMemo, useState } from "react";
import {
  tramo, TRAMOS_SUENO, TRAMOS_BIENESTAR, TRAMOS_PASOS, estadoCelda, fechaLargaCorta, fechaDiaMes,
  relojPuesto, scoreFromBreakdown, desgloseNoche, hoursToHM,
} from "../../lib/helpers";
import { COLOR_TRAMO, STAGE_TIPS } from "../../lib/estilos";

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
// Los dos primeros tramos son el mismo verde (ver COLOR_TRAMO): aquí los separa la opacidad.
const OPACIDAD_TRAMO_MAPA = [1, 0.5, 0.9, 0.9];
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

export default function AnioEnCuadritos({ rejilla, historico, pasos, reloj, corte, rachas }) {
  const [modo, setModo] = useState(leerModoAnio);
  const [sel, setSel]   = useState(null);
  // Un id por instancia: el patrón de rayas se referencia por url(#id) y dos mapas en la
  // página (o un remontaje) no pueden pisarse el suyo.
  const idRayas = "anio-rayas-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");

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
