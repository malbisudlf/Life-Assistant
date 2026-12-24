import { JOB_STATUS_LABEL, STAGE_LABELS } from "./etapas";
import { urgencyColor } from "../../lib/helpers";

// Encender el PC y encolar una entrega, con el progreso del job en vivo.
export default function VentanaEntrega({
  isAgentOnline, jobEvents, jobStatus, jobTerminal, pcAvisos, progressPct, setWolModal,
  setWolStatus, wakePC, wolError, wolModal, wolStatus,
}) {
  return (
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
  );
}
