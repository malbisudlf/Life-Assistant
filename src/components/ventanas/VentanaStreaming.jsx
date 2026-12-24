import { JOB_STATUS_LABEL, STAGE_LABELS } from "./etapas";
import { AGENTE_ARRANQUE_MAX_MS } from "../../lib/helpers";

// «Streaming PC»: el progreso de abrir Apollo en el PC.
export default function VentanaStreaming({
  agenteNoArranca, ipArtemis, jobEvents, jobStatus, jobTerminal, lineaCaja, pcAvisos, pcError,
  pcStatus, setPcModal, setPcStatus,
}) {
  return (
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
  );
}
