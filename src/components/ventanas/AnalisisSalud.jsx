import { useMemo } from "react";
import { rejillaCalendario } from "../../lib/helpers";
import { HEALTH_MIN_MUESTRA_PATRONES } from "../../lib/estilos";
import AnioEnCuadritos from "./AnioEnCuadritos";

// El modal «Análisis de salud»: conclusiones, patrones a largo plazo, «Tu año» y el detalle.
// Pinta lo que el dashboard ya tiene calculado; el histórico largo lo pide él al abrirlo.
export default function AnalisisSalud({
  conclusionesSalud, corteDispositivo, diasPatrones, healthLargo, healthLargoFallo,
  healthLargoReloj, historicoAnual, hoy, pasosAnuales, patronesLargos, rachasAnuales, renderWidget,
  setHealthModalOpen, veredictoSalud,
}) {
  const rejillaAnual = useMemo(() => rejillaCalendario({ hoy }), [hoy]);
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
}
