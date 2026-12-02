import { useState, useEffect, useRef } from "react";
import { API, apiFetch, jsonHeaders, authHeaders } from "../../lib/api";
import { ventanaHistorial } from "./ventanaHistorial";

const CLAVE = "la_jacobo_chat";

function mensajesGuardados() {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (!crudo) return [];
    const datos = JSON.parse(crudo);
    return Array.isArray(datos) ? datos : [];
  } catch {
    return [];
  }
}

export default function JacoboChat({ onSalir }) {
  const [mensajes, setMensajes] = useState(mensajesGuardados);
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState("comprobando");
  const [segundos, setSegundos] = useState(0);
  const [pendiente, setPendiente] = useState(null);
  const finRef = useRef(null);

  const pensando = segundos > 0;

  // Guardar en localStorage (solo los últimos 40); si está vacío, borra la clave
  useEffect(() => {
    try {
      if (mensajes.length === 0) {
        localStorage.removeItem(CLAVE);
      } else {
        localStorage.setItem(CLAVE, JSON.stringify(mensajes.slice(-40)));
      }
    } catch {
      // sin espacio o bloqueado: no pasa nada
    }
  }, [mensajes]);

  // Comprobar estado al montar
  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const r = await apiFetch(`${API}/jacobo/estado`, { headers: authHeaders() });
        if (cancelado) return;
        if (r.ok) {
          const json = await r.json();
          if (json.ok === true) {
            setEstado("en_linea");
            return;
          }
        }
        setEstado("apagado");
      } catch {
        if (!cancelado) setEstado("apagado");
      }
    })();
    return () => { cancelado = true; };
  }, []);

  // Contador de segundos mientras piensa
  useEffect(() => {
    if (!pensando) return;
    const id = setInterval(() => setSegundos(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [pensando]);

  // Desplazar al último mensaje
  useEffect(() => {
    finRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [mensajes]);

  async function enviar() {
    const limpio = texto.trim();
    if (!limpio || pensando) return;

    const nuevo = { rol: "user", texto: limpio };
    const historial = ventanaHistorial(mensajes);

    setMensajes(prev => [...prev, nuevo]);
    setTexto("");
    setSegundos(1);

    try {
      const r = await apiFetch(`${API}/jarvis`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ mensaje: limpio, historial, motor: "jacobo" }),
      });
      const json = await r.json();
      if (r.ok) {
        setMensajes(prev => {
          const nuevos = [{ rol: "assistant", texto: json.respuesta || "(sin respuesta)", herramientas: json.herramientas || [] }];
          if (json.motor_aviso) nuevos.push({ rol: "aviso", texto: json.motor_aviso });
          // El texto tal como llegó al modelo (con la hora delante): es el que tiene que
          // volver en el historial para que jacobo reaproveche lo ya leído.
          const antes = json.mensaje_enviado
            ? prev.map(m => (m === nuevo ? { ...m, enviado: json.mensaje_enviado } : m))
            : prev;
          return [...antes, ...nuevos];
        });
        setPendiente(json.pendiente || null);
      } else {
        setMensajes(prev => [...prev, { rol: "aviso", texto: "No se pudo: " + (json.detail || "error " + r.status) }]);
      }
    } catch {
      setMensajes(prev => [...prev, { rol: "aviso", texto: "No se pudo: sin conexión con el servidor" }]);
    } finally {
      setSegundos(0);
    }
  }

  async function ejecutarPendiente() {
    if (!pendiente) return;
    try {
      const r = await apiFetch(`${API}/jarvis/ejecutar`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify(pendiente),
      });
      const json = await r.json();
      if (r.ok && json.ok) {
        setMensajes(prev => [...prev, { rol: "assistant", texto: json.resultado?.dile_al_usuario_literalmente || "Hecho." }]);
        setPendiente(null);
      } else {
        setMensajes(prev => [...prev, { rol: "aviso", texto: "No se pudo: " + (json.resultado?.motivo || json.resultado?.error || "error del servidor") }]);
      }
    } catch {
      setMensajes(prev => [...prev, { rol: "aviso", texto: "No se pudo: sin conexión con el servidor" }]);
    }
  }

  function cancelarPendiente() {
    setPendiente(null);
    setMensajes(prev => [...prev, { rol: "aviso", texto: "Cancelado." }]);
  }

  function nuevaConversacion() {
    if (pensando) return;
    setMensajes([]);
    setPendiente(null);
    try {
      localStorage.removeItem(CLAVE);
    } catch {
      // no pasa nada
    }
  }

  function alPulsarTecla(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      enviar();
    }
  }

  const estilos = {
    overlay: {
      position: "fixed",
      inset: 0,
      zIndex: 96,
      display: "flex",
      flexDirection: "column",
      background: "#06100c",
      color: "#d6f5e6",
      fontFamily: "system-ui, sans-serif",
    },
    cabecera: {
      display: "flex",
      alignItems: "center",
      gap: "12px",
      padding: "12px 16px",
      borderBottom: "1px solid #1a3a2a",
      flexWrap: "wrap",
    },
    titulo: { fontSize: "1.2rem", fontWeight: 700, color: "#3ddc97" },
    subtitulo: { fontSize: "0.85rem", color: "#8ab8a0" },
    punto: (color) => ({
      display: "inline-block",
      width: "10px",
      height: "10px",
      borderRadius: "50%",
      background: color,
      marginRight: "6px",
    }),
    estadoTexto: { fontSize: "0.85rem", color: "#8ab8a0" },
    boton: {
      background: "#1a3a2a",
      color: "#d6f5e6",
      border: "1px solid #3ddc97",
      borderRadius: "6px",
      padding: "6px 12px",
      cursor: "pointer",
      fontSize: "0.85rem",
    },
    botonDeshabilitado: {
      background: "#1a3a2a",
      color: "#5a7a6a",
      border: "1px solid #2a4a3a",
      borderRadius: "6px",
      padding: "6px 12px",
      cursor: "not-allowed",
      fontSize: "0.85rem",
    },
    lista: {
      flex: 1,
      overflowY: "auto",
      padding: "16px",
      display: "flex",
      flexDirection: "column",
      gap: "10px",
    },
    mensaje: (rol) => ({
      alignSelf: rol === "user" ? "flex-end" : rol === "aviso" ? "center" : "flex-start",
      maxWidth: "80%",
      padding: "8px 12px",
      borderRadius: "8px",
      whiteSpace: "pre-wrap",
      background: rol === "user" ? "#1a3a2a" : rol === "aviso" ? "transparent" : "#0e2a1e",
      color: rol === "aviso" ? "#f5c26b" : "#d6f5e6",
      fontSize: "0.95rem",
    }),
    chips: { display: "flex", gap: "4px", marginTop: "6px", flexWrap: "wrap" },
    chip: {
      background: "#1a3a2a",
      color: "#3ddc97",
      borderRadius: "4px",
      padding: "2px 6px",
      fontSize: "0.75rem",
    },
    pensando: {
      textAlign: "center",
      color: "#3ddc97",
      fontSize: "0.9rem",
      padding: "8px",
    },
    pendienteCaja: {
      margin: "8px 16px",
      padding: "12px",
      background: "#0e2a1e",
      border: "1px solid #3ddc97",
      borderRadius: "8px",
      display: "flex",
      alignItems: "center",
      gap: "12px",
      flexWrap: "wrap",
    },
    pie: {
      display: "flex",
      gap: "8px",
      padding: "12px 16px",
      borderTop: "1px solid #1a3a2a",
    },
    textarea: {
      flex: 1,
      background: "#0e2a1e",
      color: "#d6f5e6",
      border: "1px solid #1a3a2a",
      borderRadius: "8px",
      padding: "10px",
      fontSize: "0.95rem",
      resize: "none",
      minHeight: "40px",
    },
    bienvenida: {
      textAlign: "center",
      color: "#8ab8a0",
      padding: "20px",
      fontSize: "0.95rem",
    },
  };

  const colorEstado = estado === "en_linea" ? "#3ddc97" : estado === "apagado" ? "#e05050" : "#888";
  const textoEstado = estado === "en_linea" ? "En línea" : estado === "apagado" ? "Apagado" : "Comprobando…";

  return (
    <div style={estilos.overlay}>
      <div style={estilos.cabecera}>
        <span style={estilos.titulo}>Jacobo</span>
        <span style={estilos.subtitulo}>Qwen en casa · sus herramientas</span>
        <span style={estilos.estadoTexto}>
          <span style={estilos.punto(colorEstado)} />
          {textoEstado}
        </span>
        <button style={pensando ? estilos.botonDeshabilitado : estilos.boton} onClick={nuevaConversacion} disabled={pensando}>
          Nueva conversación
        </button>
        <button style={estilos.boton} onClick={onSalir} aria-label="Cerrar Jacobo">
          Cerrar
        </button>
      </div>

      <div style={estilos.lista}>
        {mensajes.length === 0 && (
          <div style={estilos.bienvenida}>
            Pregúnteme lo que quiera: su agenda, la casa, WhatsApp, pelis, internet… Lo pienso aquí, en jacobo.
          </div>
        )}
        {mensajes.map((m, i) => (
          <div key={i} style={estilos.mensaje(m.rol)}>
            {m.texto}
            {m.herramientas && m.herramientas.length > 0 && (
              <div style={estilos.chips}>
                {m.herramientas.map((h, j) => (
                  <span key={j} style={estilos.chip}>{h.replaceAll("_", " ")}</span>
                ))}
              </div>
            )}
          </div>
        ))}
        {pensando && (
          <div style={estilos.pensando}>Jacobo está pensando… {segundos} s</div>
        )}
        <div ref={finRef} />
      </div>

      {pendiente && (
        <div style={estilos.pendienteCaja}>
          <span>Jacobo propone: {pendiente.herramienta.replaceAll("_", " ")}</span>
          <button style={estilos.boton} onClick={ejecutarPendiente}>Sí, hazlo</button>
          <button style={estilos.boton} onClick={cancelarPendiente}>No</button>
        </div>
      )}

      <div style={estilos.pie}>
        <textarea
          style={estilos.textarea}
          value={texto}
          onChange={e => setTexto(e.target.value)}
          onKeyDown={alPulsarTecla}
          aria-label="Mensaje para Jacobo"
          placeholder="Escriba aquí…"
        />
        <button style={pensando ? estilos.botonDeshabilitado : estilos.boton} onClick={enviar} disabled={pensando}>
          Enviar
        </button>
      </div>
    </div>
  );
}
