// Las etapas y los estados de un job del agente PC, en palabras.
export const STAGE_LABELS = {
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
export const JOB_STATUS_LABEL = {
  "pending":  "En cola — esperando agente",
  "claimed":  "Agente ha recogido el job",
  "running":  "En ejecución",
  "done":     "Completado",
  "failed":   "Error",
};
