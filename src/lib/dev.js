// Lo que la zona de desarrollo sabe sin ser una pantalla: los estilos que la distinguen
// del dashboard, cómo se lee el estado del sistema y cómo se resume en una línea.
//
// Vive aquí y no junto a los componentes por la regla de siempre (CLAUDE.md): un fichero
// .jsx no puede exportar más que componentes o se rompe el refresco en caliente, y
// además el resumen lo necesita también el panel ⚙ del dashboard.
import { API, authHeaders, jsonHeaders, apiFetch } from "./api";
import { isoToDdMmYyyy } from "./helpers";
import { leerEstadoSistema } from "./estadoSistema";

// Se reexportan porque la zona dev y sus tests los buscan aquí; viven en `registro.js`
// y `estadoSistema.js` para que el panel ⚙ del dashboard pueda usarlos sin arrastrar
// este módulo entero al chunk principal.
export { juntarRegistro, LIMITE_REGISTRO, RUTA_REGISTRO, RUTA_ERRORES_SEMANA } from "./registro";
export { leerEstadoSistema };

export const MONO = "'DM Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

// Los cuatro tonos del semáforo. El texto dice siempre qué pasa: el color no puede ser
// la única señal.
export const COLOR_TONO = {
  green:  "var(--green)",
  accent: "var(--accent)",
  red:    "#d4645a",
  muted:  "var(--muted2)",
};

export const panelStyle = {
  background:   "var(--surface)",
  border:       "0.5px solid var(--border)",
  borderRadius: 10,
  padding:      16,
};

export const tituloStyle = {
  fontSize:      10,
  letterSpacing: "0.14em",
  textTransform: "uppercase",
  color:         "var(--muted2)",
  marginBottom:  10,
};

export const inputStyle = {
  padding:      "7px 10px",
  background:   "var(--surface2)",
  border:       "0.5px solid var(--border2)",
  borderRadius: 6,
  color:        "var(--text)",
  fontSize:     12,
  fontFamily:   MONO,
};

export const botonStyle = {
  padding:      "6px 11px",
  background:   "transparent",
  border:       "0.5px solid var(--border2)",
  borderRadius: 6,
  color:        "var(--muted)",
  fontSize:     11,
  cursor:       "pointer",
  fontFamily:   "'DM Sans', sans-serif",
};

// Hora corta para las tablas: el día se da por sabido salvo que la fila sea de otro.
export function horaCorta(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // A mano y no con toLocaleDateString: el relleno con ceros de `2-digit` depende de los
  // datos de idioma del entorno, y en una tabla monoespaciada una fila más corta que las
  // demás descoloca la columna entera.
  const dd = (n) => String(n).padStart(2, "0");
  const hora = `${dd(d.getHours())}:${dd(d.getMinutes())}:${dd(d.getSeconds())}`;
  if (d.toDateString() === new Date().toDateString()) return hora;
  return `${dd(d.getDate())}/${dd(d.getMonth() + 1)} ${hora}`;
}

// "hace 3 min". Sirve para todo lo que aquí se pregunta como "¿cuándo fue la última vez?".
export function desdeHace(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  const seg = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (seg < 60)    return `hace ${seg}s`;
  if (seg < 3600)  return `hace ${Math.round(seg / 60)} min`;
  if (seg < 86400) return `hace ${Math.round(seg / 3600)} h`;
  return `hace ${Math.round(seg / 86400)} d`;
}

// El refresco automático de las pestañas, pero solo mientras la pestaña del navegador se
// ve. La zona dev se deja abierta toda la tarde (docs/ZONA_DEV.md), y oculta seguía
// pidiendo cada pocos segundos —el registro, cada cinco— datos que nadie iba a mirar, y
// gastando cuota de GitHub en Despliegue y Crons. Al volver a verse refresca en el acto
// si ya tocaba, para no enseñar datos viejos hasta el siguiente tic (y ese tic se salta
// si llega justo detrás, que serían dos peticiones seguidas para lo mismo). Devuelve la
// función que lo para, para usarla tal cual como limpieza de un `useEffect`.
export function refrescarMientrasSeVea(alTocar, ms, doc = globalThis.document) {
  let ultimo = Date.now();
  const tocar = () => { ultimo = Date.now(); alTocar(); };
  const oculta = () => doc?.visibilityState === "hidden";
  const id = setInterval(() => { if (!oculta() && Date.now() - ultimo >= ms / 2) tocar(); }, ms);
  const alVolver = () => { if (!oculta() && Date.now() - ultimo >= ms) tocar(); };
  doc?.addEventListener?.("visibilitychange", alVolver);
  return () => {
    clearInterval(id);
    doc?.removeEventListener?.("visibilitychange", alVolver);
  };
}

// Las filas del semáforo que salen de lo que devuelve `leerEstadoSistema`. Las que
// dependen de lo que el dashboard ya tiene cargado (Outlook, el Watch, el entrenamiento)
// se le pasan aparte: volver a pedirlas sería repetir media carga del dashboard.
export function filasDeEstado(sys) {
  const filas = [];

  const b = sys?.backend;
  filas.push({
    nombre: "Backend",
    tono: !sys ? "muted" : b?.ok ? (b.ms > 3000 ? "accent" : "green") : "red",
    detalle: !sys ? "sin comprobar"
      : !b?.ok ? "no responde"
      : b.ms > 3000 ? `despierto tras ${(b.ms / 1000).toFixed(1)}s (arranque en frío)`
      : `despierto · ${b.ms} ms`,
  });

  const ag = sys?.agente;
  filas.push({
    nombre: "Agente PC",
    tono: !sys ? "muted" : !ag ? "muted" : ag.offline === false ? "green" : "muted",
    detalle: !sys ? "sin comprobar"
      : !ag ? "sin respuesta"
      : ag.exists === false ? "nunca se ha registrado"
      : ag.offline === false ? `online${ag.hostname ? ` · ${ag.hostname}` : ""}`
      : `apagado (visto hace ${Math.floor((ag.silence_seconds ?? 0) / 60)} min)`,
  });

  // Un dato de presencia caducado se muestra igual pero diciendo de cuándo es: no saber
  // dónde estás y creer que sigues donde estabas hace seis horas son cosas distintas.
  const pre = sys?.presencia;
  filas.push({
    nombre: "Presencia",
    tono: !sys ? "muted" : !pre?.conocida ? "muted" : pre.vigente ? "green" : "accent",
    detalle: !sys ? "sin comprobar"
      : !pre ? "sin respuesta del backend"
      : !pre.conocida ? "HA no ha reportado nunca"
      : `${pre.en_casa ? "en casa" : pre.zona || "fuera"} · ${
          pre.hace_minutos == null ? "sin fecha"
          : pre.hace_minutos < 2 ? "ahora mismo"
          : pre.hace_minutos < 60 ? `hace ${pre.hace_minutos} min`
          : `hace ${Math.floor(pre.hace_minutos / 60)} h`
        }${pre.vigente ? "" : " (caducado)"}`,
  });

  // Apagado a propósito y roto se parecen mucho desde fuera —en los dos casos el correo
  // no llega—, así que esta fila tiene que decir cuál de los dos es.
  const brief = sys?.brief;
  filas.push({
    nombre: "Resumen diario",
    tono: !brief ? "muted" : !brief.activo ? "muted" : brief.pausado ? "accent" : "green",
    detalle: !brief ? "sin comprobar"
      : !brief.activo ? "desactivado"
      : brief.pausado ? `pausado hasta el ${isoToDdMmYyyy(brief.pausado_hasta)}`
      : brief.enviado_hoy === true ? "activo · el de hoy ya ha salido"
      : brief.enviado_hoy === false ? "activo · hoy aún no ha salido"
      : "activo",
  });

  // El canal del móvil se cae en silencio (basta con que HA deje de sondear), así que
  // tiene que verse desde aquí: que el aviso salga y que llegue A TIEMPO no son la misma
  // pregunta.
  const av = sys?.avisos;
  filas.push({
    nombre: "Avisos",
    tono: !av ? "muted" : !av.activo ? "muted" : av.canal === "movil" ? "green" : "accent",
    detalle: !av ? "sin comprobar"
      : !av.activo ? "al correo (móvil desactivado)"
      : av.canal === "movil"
        ? `al móvil · HA sondeó hace ${av.sondeo_hace_segundos ?? 0} s`
        : av.sondeo_hace_segundos == null
          ? "al correo · HA no los recoge todavía"
          : `al correo · HA lleva ${Math.floor(av.sondeo_hace_segundos / 60)} min sin recogerlos`,
  });

  // Las demás filas dicen si algo RESPONDE; ésta dice si algo ha FALLADO, que es distinto
  // y es lo que faltaba: el 409 de la ingesta se registró durante días sin que nadie lo
  // viera, en el stdout de una máquina que se apagaba sola.
  const reg = sys?.registro;
  filas.push({
    nombre: "Registro",
    tono: !reg ? "muted" : reg.errores ? "red" : reg.entradas.length ? "accent" : "green",
    detalle: !reg ? "sin comprobar"
      : reg.errores ? `${reg.errores} ${reg.errores === 1 ? "error" : "errores"} en 7 días`
      : reg.entradas.length ? `${reg.entradas.length}${reg.recortado ? "+" : ""} avisos en 7 días`
      : "sin incidencias en 7 días",
  });

  // El % cacheado va al lado del euro porque es LA palanca de coste: si se hunde, algo
  // que cambia a menudo se ha colado delante del prompt.
  const gas = sys?.gasto;
  filas.push({
    nombre: "Coste del modelo",
    tono: !gas ? "muted" : gas.total.euros_incompleto ? "accent" : "green",
    detalle: !gas ? "sin comprobar"
      : gas.total.llamadas === 0 ? "sin gasto en 30 días"
      : `${gas.total.euros.toFixed(2)} € en 30 días · ${gas.total.llamadas} llamadas`
        + (gas.cacheado_pct != null ? ` · ${gas.cacheado_pct}% cacheado` : "")
        + (gas.total.euros_incompleto ? " · falta tarifa de algún modelo" : ""),
  });

  return filas;
}

// Una frase para el resumen del panel ⚙: lo peor que haya, o que todo responde. Lo peor
// primero y no un recuento, porque lo que se quiere saber de un vistazo no es cuántas
// cosas van bien sino si hay algo roto.
export function resumenEstado(sys, extra = []) {
  const filas = [...filasDeEstado(sys), ...extra];
  const roto  = filas.find(f => f.tono === "red");
  if (roto) return { tono: "red", texto: `${roto.nombre}: ${roto.detalle}` };
  const ojo = filas.find(f => f.tono === "accent");
  if (ojo) return { tono: "accent", texto: `${ojo.nombre}: ${ojo.detalle}` };
  if (!sys) return { tono: "muted", texto: "sin comprobar" };
  return { tono: "green", texto: "todo responde" };
}

// ── FASE 2: DESPLIEGUE ────────────────────────────────────────────────────────

// De qué commit se construyó este bundle. Lo hornea vite.config.js con lo que Vercel pone
// en el entorno del build; en local es "dev" y no se puede comparar con nada.
export const COMMIT_FRONTEND = import.meta.env.VITE_COMMIT_SHA || "dev";

// Un sha para leerlo de un vistazo. Siete caracteres es lo que enseña git y lo que se
// puede comparar a ojo con la pestaña de GitHub abierta al lado.
export function shaCorto(sha) {
  if (!sha || sha === "desconocida" || sha === "dev") return sha || "—";
  return String(sha).slice(0, 7);
}

// El semáforo de un lado del despliegue (backend o frontend) a partir de lo que devuelve
// `GET /dev/despliegue`. Lo que no se sabe se dice; nunca se da por al día.
export function estadoDespliegue(lado) {
  if (!lado)             return { tono: "muted", texto: "sin comprobar" };
  if (lado.sha === "dev") return { tono: "muted", texto: "en local, sin sha que comparar" };
  if (!lado.conocido) {
    return { tono: "accent", texto: lado.motivo || "no se ha podido comparar con main" };
  }
  if (lado.al_dia) return { tono: "green", texto: `al día con main (${shaCorto(lado.sha)})` };
  const n = lado.detras;
  return {
    tono: "red",
    texto: `${n} commit${n === 1 ? "" : "s"} por desplegar (sirve ${shaCorto(lado.sha)})`,
  };
}

// ── FASE 2: PROGRAMADOS ───────────────────────────────────────────────────────

// Cuánto margen se le da a un cron antes de darlo por parado. Vive solo aquí: el backend
// sirve `cada_horas` y no aplica margen ninguno. GitHub retrasa los crons cuando tiene
// cola, y la revisión nocturna no corre las noches sin commits: con menos margen esto
// estaría en rojo media semana y dejaría de mirarse.
export const MARGEN_PROGRAMADO = 2;

export function textoCada(horas) {
  if (!horas) return "";
  if (horas % 168 === 0) return horas === 168 ? "semana" : `${horas / 168} semanas`;
  if (horas % 24 === 0)  return horas === 24 ? "día" : `${horas / 24} días`;
  return `${horas} h`;
}

// Qué significa el último run de un workflow. Son dos preguntas y no una: si la última
// vez FALLÓ y si ha corrido CUANDO tocaba. La copia de seguridad de Supabase estuvo meses
// contestando "sí" a la segunda y "no" a la primera, y por mirar solo una no lo vio nadie.
export function estadoWorkflow(wf, ahora = Date.now()) {
  if (!wf) return { tono: "muted", texto: "sin comprobar" };
  if (!wf.run) {
    return { tono: "muted", texto: wf.motivo || "no ha corrido nunca" };
  }
  const { estado, resultado, cuando } = wf.run;
  const hace  = cuando ? (ahora - new Date(cuando).getTime()) / 3600000 : null;
  const desde = desdeHace(cuando) || "sin fecha";

  if (estado && estado !== "completed") return { tono: "accent", texto: `corriendo (${desde})` };
  if (resultado === "failure" || resultado === "timed_out") {
    return { tono: "red", texto: `falló ${desde}` };
  }
  if (resultado && resultado !== "success") {
    // "cancelled", "skipped", "startup_failure": ni bien ni mal, pero no es un éxito y
    // no puede pintarse en verde.
    return { tono: "accent", texto: `${resultado} ${desde}` };
  }
  // Corrió bien, pero ¿hace cuánto? Un cron que dejó de dispararse no falla: calla.
  if (wf.cada_horas && hace != null && hace > wf.cada_horas * MARGEN_PROGRAMADO) {
    return { tono: "red", texto: `bien, pero la última fue ${desde} (toca cada ${textoCada(wf.cada_horas)})` };
  }
  return { tono: "green", texto: `bien ${desde}` };
}

// El semáforo de un sondeo. `margen` es cuánto se le tolera sin dar señales: los sondeos
// de HA pasan cada 15-60 s, así que cinco minutos son varios perdidos seguidos; el del
// agente PC no, porque el PC está apagado la mayor parte del día y eso es lo normal.
export function estadoSondeo(sondeo, procesoDesdeHace = null) {
  if (!sondeo) return { tono: "muted", texto: "sin comprobar" };
  const seg = sondeo.hace_segundos;
  if (seg == null) {
    // Un backend recién arrancado no ha visto sondear a nadie todavía, y eso no es que
    // nadie sondee. Decirlo evita diez filas en rojo tras cada reconstrucción.
    if (procesoDesdeHace != null && procesoDesdeHace < 600) {
      return { tono: "muted",
               texto: `sin datos aún (el backend lleva ${enPieDesde(procesoDesdeHace)} en pie)` };
    }
    return { tono: "accent", texto: "no ha sondeado desde que arrancó el backend" };
  }
  const texto = seg < 60 ? `hace ${seg}s`
    : seg < 3600 ? `hace ${Math.round(seg / 60)} min`
    : `hace ${Math.round(seg / 3600)} h`;
  if (sondeo.opcional) return { tono: seg > 86400 ? "muted" : "green", texto };
  return { tono: seg > 600 ? "red" : seg > 300 ? "accent" : "green", texto };
}

// Los sondeos que solo pasan cuando algo está encendido: el PC no está siempre puesto, y
// pintar en rojo que su agente lleva horas sin pedir jobs sería llamar avería a la noche.
export const SONDEOS_OPCIONALES = ["/jobs/pending", "/llamada/pendiente"];

// Cuánto lleva el backend en pie, en las mismas palabras en los dos sitios donde se dice.
// Con dos redondeos distintos, la misma pantalla llegó a decir "1 min" arriba y "0 min"
// abajo — y una pantalla que se contradice a sí misma no se cree en lo demás.
export function enPieDesde(segundos) {
  if (segundos == null) return "un rato";
  const min = Math.round(segundos / 60);
  return min < 1 ? "menos de un minuto" : `${min} min`;
}

// Junta lo que hace falta para la pestaña de programados: una llamada por bloque, en
// paralelo, y todo contra el propio backend (es decir, gratis: se puede refrescar solo).
export async function leerCrons() {
  const r = await apiFetch(`${API}/dev/crons`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  const datos = await r.json();
  return {
    ...datos,
    sondeos: (datos.sondeos || []).map(s => ({ ...s, opcional: SONDEOS_OPCIONALES.includes(s.ruta) })),
  };
}

export async function leerDespliegue() {
  const sha = COMMIT_FRONTEND === "dev" ? "" : COMMIT_FRONTEND;
  const r = await apiFetch(`${API}/dev/despliegue${sha ? `?frontend=${encodeURIComponent(sha)}` : ""}`,
                           { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  const datos = await r.json();
  // El backend no puede saber que estamos en local: lo sabe el bundle, y de aquí sale el
  // "en local, sin sha que comparar" en vez de un hueco sin explicación.
  if (!sha) datos.frontend = { sha: "dev", conocido: false, motivo: "en local" };
  return datos;
}

// ── FASE 2: BASE DE DATOS ─────────────────────────────────────────────────────

// El semáforo de una tabla. Cero filas y "no lo sé" no se pintan igual: una tabla vacía
// puede ser correcta (nadie ha guardado nada todavía), pero una que no responde no dice
// nada de sus datos.
export function estadoTabla(t) {
  if (!t)              return { tono: "muted", texto: "sin comprobar" };
  if (t.existe === false) return { tono: "red", texto: `no existe · falta ${t.migracion}` };
  if (t.existe == null)   return { tono: "accent", texto: t.motivo || "no se ha podido consultar" };
  if (t.filas == null)    return { tono: "accent", texto: "existe, sin cuenta de filas" };
  return { tono: t.filas ? "green" : "muted", texto: `${t.filas.toLocaleString("es-ES")} filas` };
}

// Lo que resume la pestaña en una línea: cuántas migraciones faltan por aplicar. Es LA
// pregunta, y la respuesta tiene que caber antes de mirar la tabla entera.
export function resumenMigraciones(bd) {
  if (!bd) return { tono: "muted", texto: "sin comprobar" };
  if (!bd.migraciones) {
    return { tono: "accent", texto: bd.motivo || "no se ha podido comprobar" };
  }
  const faltan = bd.migraciones.filter(m => !m.puesta);
  if (!faltan.length) return { tono: "green", texto: "todas aplicadas" };
  return {
    tono: "red",
    texto: `${faltan.length} sin aplicar: ${faltan.map(m => m.nombre).join(", ")}`,
  };
}

// Cuánto ocupa la base contra el tope del plan gratuito. Ámbar desde el umbral del aviso
// del backend (el móvil ya habrá sonado) y rojo desde el 95 %: llena, fallan todas las
// escrituras a la vez. Sin dato no es «vacía»: es que falta la migración o no respondió.
export function resumenEspacio(espacio) {
  if (!espacio || espacio.pct == null) {
    return { tono: "muted", texto: "espacio sin medir (falta aplicar 20260924_espacio_bd)" };
  }
  const { mb, limite_mb: limite, pct, aviso_pct: aviso = 80 } = espacio;
  const tono = pct >= 95 ? "red" : pct >= aviso ? "accent" : "green";
  const gordas = (espacio.tablas || []).slice(0, 3).map(t => `${t.tabla} ${t.mb} MB`).join(" · ");
  return {
    tono,
    texto: `${mb} MB de ${limite} (${pct} %)` + (gordas ? ` — lo que más ocupa: ${gordas}` : ""),
  };
}

export async function leerBd() {
  const r = await apiFetch(`${API}/dev/bd`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

// ── FASE 2: CONFIGURACIÓN ─────────────────────────────────────────────────────

// Un grupo de variables. "Sin configurar" NO es un error: la mitad de este proyecto es
// opcional y hay instalaciones (el kit de docs/DESPLIEGUE.md) que no quieren la mitad de
// las cosas. Rojo sería mentir; lo que hace falta es que se vea qué falta.
export function estadoGrupo(g) {
  if (!g)         return { tono: "muted", texto: "sin comprobar" };
  if (g.completo) return { tono: "green", texto: "configurado" };
  return { tono: "muted", texto: `falta ${g.faltan.join(", ")}` };
}

// La sesión de Microsoft es la única credencial que caduca sola, y cuando su refresh
// muere el calendario deja de cargar sin que nada más se entere.
export function estadoGraph(graph) {
  if (!graph)                return { tono: "muted", texto: "sin comprobar" };
  if (graph.conectado == null) return { tono: "accent", texto: graph.motivo || "no se ha podido consultar" };
  if (!graph.conectado)      return { tono: "accent", texto: graph.motivo || "sin conectar" };
  if (!graph.con_refresco) {
    // Sin refresh token, la sesión muere cuando expire el access y hay que volver a pasar
    // por el login de Microsoft a mano.
    return { tono: "red", texto: "conectado, pero SIN refresh token: morirá y habrá que reconectar" };
  }
  const seg = graph.expira_en;
  if (seg == null) return { tono: "green", texto: "conectado" };
  if (seg <= 0)    return { tono: "accent", texto: "conectado · el acceso ha expirado (se renueva al usarlo)" };
  return { tono: "green", texto: `conectado · el acceso vale ${Math.round(seg / 60)} min más` };
}

/** Pide la URL del consentimiento de Microsoft y la abre. Devuelve la URL, o "".
 *
 *  Existe porque hasta ahora **solo se podía reconectar Outlook cuando ya estaba roto**:
 *  el único botón vive en el widget del día y se pinta detrás de `authNeeded`, o sea
 *  cuando el calendario ya devuelve error de sesión. Eso deja sin salida el caso real de
 *  añadir un permiso nuevo —pasó al darle a Jarvis acceso al buzón: el consentimiento
 *  viejo no cubría `Mail.ReadWrite` y todo lo demás seguía funcionando—, que hubo que
 *  resolver generando la URL a mano desde una sesión de Claude Code.
 *
 *  Se devuelve la URL además de abrirla para que la pantalla pueda ofrecer el enlace si
 *  el navegador bloquea la ventana emergente: `window.open` tras un `await` es
 *  exactamente lo que los bloqueadores cazan, y quedarse sin decir nada sería el mismo
 *  silencio que esta pantalla existe para romper.
 */
export async function reconectarOutlook() {
  const r = await apiFetch(`${API}/auth/login`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  const url = (await r.json())?.auth_url || "";
  if (!url) throw new Error("el backend no ha devuelto la dirección de Microsoft");
  window.open(url, "_blank", "noopener,noreferrer");
  return url;
}

export async function leerConfig() {
  const r = await apiFetch(`${API}/dev/config`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

// ── FASE 2: RECONSTRUIR ───────────────────────────────────────────────────────

// Lanza la reconstrucción del add-on. Es un despliegue de producción: quien llame a esto
// tiene que haber preguntado antes.
export async function reconstruirAddon() {
  const r = await apiFetch(`${API}/dev/reconstruir`, { method: "POST", headers: authHeaders() });
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(cuerpo.detail || `el backend respondió ${r.status}`);
  return cuerpo;
}

// Espera a que el backend vuelva y dice con qué sha lo ha hecho.
//
// Lo que se busca NO es que el sha cambie, aunque fuera lo primero que se escribió: si ya
// estabas al día —el caso normal cuando se reconstruye para recuperar un despliegue
// dudoso— vuelve con el mismo sha, y esperar un cambio dejaba «no ha vuelto a tiempo»
// después de tres minutos de una reconstrucción perfecta.
//
// Lo que se busca es la CAÍDA y la vuelta: reconstruir para el add-on, así que si el
// backend no llega a dejar de responder es que la reconstrucción nunca arrancó — y eso
// tiene un culpable concreto (el Supervisor la ha rechazado, casi siempre por permisos)
// que conviene decir en vez de disfrazarlo de tiempo agotado.
//
// Sondear `GET /` sin credenciales es a propósito: durante el arranque no hay nada más
// que responda.
export async function esperarAlBackend({ antes, intentos = 40, cada = 5000, dormir } = {}) {
  const pausa = dormir || (ms => new Promise(r => setTimeout(r, ms)));
  let cayo = false;
  for (let i = 0; i < intentos; i++) {
    await pausa(cada);
    let version = null;
    try {
      const r = await fetch(`${API}/`);
      if (r.ok) version = (await r.json())?.version || null;
    } catch { /* parado: es lo que se espera a mitad de reconstrucción */ }

    if (!version) { cayo = true; continue; }
    // Con sha nuevo no hace falta haber visto la caída: el código ya es otro.
    if (version !== antes) return { ok: true, version, cambio: true, cayo };
    if (cayo) return { ok: true, version, cambio: false, cayo };
  }
  return { ok: false, version: null, cambio: false, cayo };
}

// ── FASE 3: LA LÍNEA DEL DÍA ──────────────────────────────────────────────────

// Los carriles de la línea. El orden es el de la leyenda, no el de los datos: cuando algo
// va mal, lo primero que se mira es el registro.
export const CARRILES = [
  { id: "registro", etiqueta: "Registro" },
  { id: "avisos",   etiqueta: "Avisos" },
  { id: "jobs",     etiqueta: "Cola del PC" },
  { id: "salud",    etiqueta: "Salud" },
  { id: "correo",   etiqueta: "Correos" },
];

// Hoy, en AAAA-MM-DD y en local. A mano y no con `toISOString()`, que devuelve UTC: a las
// 00:30 de la noche eso daría el día de ayer, que es exactamente el desfase que la ventana
// del backend existe para no cometer.
export function diaLocal(fecha = new Date()) {
  const dd = (n) => String(n).padStart(2, "0");
  return `${fecha.getFullYear()}-${dd(fecha.getMonth() + 1)}-${dd(fecha.getDate())}`;
}

// Mover el día que se está mirando. Se construye a mediodía para que un cambio de hora no
// se coma ni repita un día.
export function diaDesplazado(dia, dias) {
  const [a, m, d] = String(dia).split("-").map(Number);
  const f = new Date(a, (m || 1) - 1, d || 1, 12);
  f.setDate(f.getDate() + dias);
  return diaLocal(f);
}

export async function leerLinea(dia) {
  const r = await apiFetch(`${API}/dev/linea?dia=${encodeURIComponent(dia)}`,
                           { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

// Lo que resume la línea en una frase. Lo que no se ha podido leer va ANTES que el
// recuento: un día tranquilo y un día con tres tablas caídas traen los dos cero eventos, y
// esa es la confusión que esta pantalla no puede permitirse.
export function resumenLinea(datos) {
  if (!datos) return { tono: "muted", texto: "sin comprobar" };
  if (datos.sin_leer?.length) {
    return { tono: "accent", texto: `no se ha podido leer: ${datos.sin_leer.join(", ")}` };
  }
  const rojos = (datos.eventos || []).filter(e => e.tono === "red").length;
  if (rojos) return { tono: "red", texto: `${rojos} en rojo de ${datos.total} eventos` };
  if (!datos.total) return { tono: "muted", texto: "no pasó nada ese día" };
  return { tono: "green", texto: `${datos.total} eventos, ninguno en rojo` };
}

// ── FASE 3: AGENTE Y JOBS ─────────────────────────────────────────────────────

export async function leerJobs(limite = 30) {
  const r = await apiFetch(`${API}/dev/jobs?limite=${limite}`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

// El semáforo de un agente. Callar NO es rojo: el PC está apagado la mayor parte del día,
// y una pantalla que grita cuando todo está bien deja de mirarse (docs/ZONA_DEV.md).
export function estadoAgente(agente, timeout = 60) {
  if (!agente) return { tono: "muted", texto: "sin comprobar" };
  const seg = agente.silencio_segundos;
  if (seg == null) return { tono: "muted", texto: "su última señal tiene fecha ilegible" };
  if (seg <= timeout) return { tono: "green", texto: `${agente.status} · visto hace ${seg}s` };
  return { tono: "muted", texto: `apagado · visto ${desdeHace(agente.last_seen_at)}` };
}

// El semáforo de un job y si se puede reintentar. Reintentar solo vale para los fallidos
// que ya tienen dueño: el endpoint exige `claimed_by`, así que ofrecer el botón en un
// `pending` sería ofrecer un 409.
export function estadoJob(job, maxIntentos = 3) {
  if (!job) return { tono: "muted", texto: "sin comprobar", reintentable: false, motivo: null };
  const tono = { done: "green", failed: "red", running: "accent",
                 claimed: "accent", pending: "muted" }[job.status] || "muted";
  const agotado = (job.attempt ?? 0) >= maxIntentos;
  return {
    tono,
    texto: job.status + (job.attempt ? ` · intento ${job.attempt}/${maxIntentos}` : ""),
    reintentable: job.status === "failed" && !!job.claimed_by && !agotado,
    // Se dice POR QUÉ no se puede en vez de esconder el botón sin explicación: quedarse
    // sin intentos y no haber sido cogido nunca son dos problemas distintos.
    motivo: job.status !== "failed" ? null
      : !job.claimed_by ? "nadie llegó a cogerlo: no hay a quién devolvérselo"
      : agotado ? `agotó los ${maxIntentos} intentos`
      : null,
  };
}

export async function reintentarJob(id, worker) {
  const r = await apiFetch(`${API}/jobs/${id}/retry`, {
    method:  "POST",
    headers: jsonHeaders(),
    body:    JSON.stringify({ worker_id: worker }),
  });
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(cuerpo.detail || `el backend respondió ${r.status}`);
  return cuerpo;
}

// Pide encender el PC. `apiFetch` no lanza con un 4xx/5xx, así que sin mirar `r.ok` la
// pestaña decía «encolado» con cualquier respuesta, aunque el backend no hubiera marcado
// nada y Home Assistant no fuera a mandar ningún paquete. Devuelve quién lo hará
// (`motor`: "caja" o "ha"), que es lo que cambia el texto del aviso.
export async function despertarPc() {
  return pedirAlPc("/wake-pc");
}

// Pide relanzar el agente del PC. Hace falta después de devolver un job a la cola: con el
// PC encendido el agente efímero ya terminó, y un job en pending sin nadie que lo pida se
// queda ahí hasta caducar (el mismo fallo que se arregló en la herramienta de Jarvis).
export async function relanzarAgente() {
  return pedirAlPc("/relaunch-agent");
}

async function pedirAlPc(ruta) {
  const r = await apiFetch(`${API}${ruta}`, { method: "POST", headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  const cuerpo = await r.json().catch(() => ({}));
  return cuerpo.motor || "ha";
}

// Quién ejecuta una orden al PC, dicho para la zona dev. Con caja la orden sale en el
// acto; con Home Assistant (el respaldo) espera a su próximo sondeo, de hasta 30 s.
export function quienLoHace(motor) {
  return motor === "caja"
    ? "lo ejecuta caja ahora"
    : "lo hará Home Assistant en su próximo sondeo";
}

// ── FASE 3: SALUD DE LOS DATOS ────────────────────────────────────────────────

export async function leerDiagnostico(dias = 30) {
  const r = await apiFetch(`${API}/health/diagnostico?dias=${dias}`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

// Días callada a partir de los cuales una métrica se da por «ya no la mide tu aparato»,
// SOLO si hay un cambio de aparato apuntado (`salud_ajustes`, panel ⚙). Siete y no tres:
// entre tres y siete días lo normal es que sea una avería de verdad —una métrica que el
// aparato nuevo sí mide y ha dejado de llegar hace poco— y tiene que seguir en rojo. Una
// semana entera sin un solo dato ya no la explica un envío que se retrasa ni un fin de
// semana sin la pulsera: la explica que ese sensor no existe. Misma cifra que
// `METRICA_RETIRADA_DIAS` del backend (el diagnóstico de Jarvis); si cambia una, la otra.
export const DIAS_METRICA_RETIRADA = 7;

// El semáforo de una métrica. Lo que importa no es cuántos datos hay sino desde cuándo no
// llega ninguno: el Watch estuvo días sin sincronizar con la tabla llena de filas viejas, y
// desde fuera aquello se veía igual de bien que ahora.
//
// `ajustes` es el `ajustes` de `/health/diagnostico` ({cambio_dispositivo, dispositivo}).
// Sin él —o sin fecha de cambio— todo sigue como antes: rojo pasados tres días, porque
// sin un cambio de aparato apuntado una métrica callada es una avería. Con él, lo que
// lleva más de una semana sin llegar pasa a gris: al cambiar del Watch a la pulsera siete
// métricas dejaron de existir y el parte las gritaba en rojo para siempre.
export function estadoMetrica(m, ajustes = null) {
  if (!m)                   return { tono: "muted", texto: "sin comprobar" };
  if (m.dias_atras == null) return { tono: "muted", texto: "nunca ha llegado un dato" };
  const cuando = m.dias_atras === 0 ? "hoy"
    : m.dias_atras === 1 ? "ayer"
    : `hace ${m.dias_atras} días`;
  if (ajustes?.cambio_dispositivo && m.dias_atras > DIAS_METRICA_RETIRADA) {
    return { tono: "muted", retirada: true,
             texto: `${cuando} · ya no la mide tu aparato (${desdeElCambio(ajustes)})` };
  }
  const huecos = m.huecos ? ` · ${m.huecos} ${m.huecos === 1 ? "hueco" : "huecos"}` : "";
  // Un día de retraso es lo normal: el sueño de esta noche llega por la mañana.
  if (m.dias_atras <= 1) return { tono: "green",  texto: cuando + huecos };
  if (m.dias_atras <= 3) return { tono: "accent", texto: cuando + huecos };
  return { tono: "red", texto: cuando + huecos };
}

// «desde el cambio a Amazfit Helio Strap», o la fecha si no se apuntó el nombre: el nombre
// es opcional en el panel ⚙ y la fecha no.
export function desdeElCambio(ajustes) {
  if (ajustes?.dispositivo) return `desde el cambio a ${ajustes.dispositivo}`;
  const [a, m, d] = String(ajustes?.cambio_dispositivo || "").split("-");
  return d ? `desde el cambio de aparato del ${d}/${m}/${a}` : "desde el cambio de aparato";
}

// Quién ha dejado de escribir. Es la pregunta de verdad cuando algo falla —no "¿falta el
// sueño?" sino "¿quién ha dejado de mandar?"— y las dos fuentes escriben en la misma
// tabla, así que sin la columna `fuente` no había forma de distinguirlas.
export function estadoFuente(ultima) {
  if (!ultima) return { tono: "muted", texto: "sin escrituras" };
  const horas = (Date.now() - new Date(ultima).getTime()) / 3600000;
  if (Number.isNaN(horas)) return { tono: "muted", texto: "fecha ilegible" };
  const texto = desdeHace(ultima);
  // 26 horas y no 24: el envío diario no cae siempre a la misma hora, y un margen justo
  // pondría en ámbar media semana.
  if (horas <= 26) return { tono: "green",  texto };
  if (horas <= 72) return { tono: "accent", texto };
  return { tono: "red", texto };
}

// ── FASE 3: AVISOS Y REGLAS ───────────────────────────────────────────────────

export async function leerAvisosDev(dias = 7) {
  const r = await apiFetch(`${API}/dev/avisos?dias=${dias}`, { headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

// El semáforo de una regla. Silenciada es ROJO aunque no haya fallado nada: significa que
// el sistema dejó de avisarte de algo y no te lo dijo, que es el fallo más caro que puede
// cometer una regla.
export function estadoRegla(r) {
  if (!r) return { tono: "muted", texto: "sin comprobar" };
  if (r.silenciada) {
    return { tono: "red",
             texto: `silenciada${r.silenciada_desde ? ` ${desdeHace(r.silenciada_desde)}` : ""}` };
  }
  if (!r.enviados) return { tono: "muted", texto: "no ha mandado nada en la ventana" };
  // Solo lo que pregunta se puede ignorar; lo que informa no pide respuesta.
  if (r.pregunta && !r.no_utiles) {
    return { tono: r.contestados ? "green" : "muted",
             texto: r.contestados ? `${r.contestados} de ${r.enviados} contestados`
                                  : `${r.enviados} sin contestar ninguno` };
  }
  if (!r.utiles && !r.no_utiles) {
    return { tono: "muted", texto: `${r.enviados} ${r.enviados === 1 ? "aviso" : "avisos"}, ninguno votado` };
  }
  return {
    tono:  r.no_utiles > r.utiles ? "accent" : "green",
    texto: `${r.utiles} útiles / ${r.no_utiles} no · ${r.sin_votar} sin votar`,
  };
}

// Cómo acabaron las llamadas de un motivo. Colgar tras oír el mensaje entero no es
// ignorarla: ya tenías la información.
export function textoLlamadas(cuenta) {
  const nombres = [["hablada", "con conversación"], ["oida", "oída entera"],
                   ["a_medias", "colgada a medias"], ["sin_coger", "sin coger"], ["fallo", "fallida"]];
  return nombres.filter(([k]) => cuenta?.[k]).map(([k, n]) => `${cuenta[k]} ${n}`).join(" · ");
}

// Que una regla, además de avisar al móvil, te llame por teléfono (`docs/LLAMADAS.md`).
export async function cambiarLlamadaRegla(regla, llamar) {
  const r = await apiFetch(`${API}/avisos/reglas/${encodeURIComponent(regla)}/llamar`, {
    method: "POST", headers: jsonHeaders(), body: JSON.stringify({ llamar }),
  });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

export async function reactivarRegla(regla) {
  const r = await apiFetch(`${API}/avisos/reglas/${encodeURIComponent(regla)}/reactivar`,
                           { method: "POST", headers: authHeaders() });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

// ── EL PARTE ──────────────────────────────────────────────────────────────────

// Las pestañas que existen y las que existirán. Las de fases posteriores se enseñan
// apagadas en vez de esconderse: el plan a la vista es lo que evita que la zona dev se
// quede a medias y nadie se acuerde de qué faltaba.
//
// Vive aquí y no en ZonaDev.jsx porque el parte necesita el nombre legible de cada una
// («No se ha podido comprobar: Base de datos»), y un .jsx solo puede exportar componentes.
// El orden de esta lista es también el orden en que el parte enseña sus puntos.
export const PESTANAS = [
  { id: "ideas",  etiqueta: "Ideas",      fase: 1 },
  { id: "estado", etiqueta: "Estado",     fase: 1 },
  { id: "logs",   etiqueta: "Logs",       fase: 1 },
  { id: "deploy", etiqueta: "Despliegue", fase: 1 },
  { id: "crons",  etiqueta: "Crons",      fase: 1 },
  { id: "bd",     etiqueta: "Base de datos", fase: 1 },
  { id: "config", etiqueta: "Config",     fase: 1 },
  { id: "linea",  etiqueta: "Línea de tiempo", fase: 1 },
  { id: "jobs",   etiqueta: "Agente y jobs", fase: 1 },
  { id: "datos",  etiqueta: "Salud de datos", fase: 1 },
  { id: "avisos", etiqueta: "Avisos",     fase: 1 },
  { id: "disco",  etiqueta: "Disco de pelis", fase: 1 },
  { id: "gasto",  etiqueta: "Gasto",      fase: 4 },
];

// Qué lee el parte, para qué pestaña y cada cuánto. La cadencia NO es la misma para todo,
// y cada una tiene su porqué (docs/ZONA_DEV.md, «El parte»):
//   - "auto":   backend propio y Supabase, baratas; se releen solas cada minuto.
//   - "abrir":  solo al abrir la zona dev y con el botón. `/dev/bd` son ~35 consultas de
//               cuenta contra la cuota del plan gratuito de Supabase, y `/dev/config` solo
//               cambia al reconstruir: releerlas cada minuto sería gastar para nada.
//   - "github": gastan cuota de la API de GitHub (60/hora sin credencial, para toda la
//               casa). Solo a botón, salvo que el backend diga que tiene credencial.
export const LECTURAS_PARTE = {
  sistema:    { pestana: "estado", cadencia: "auto",   leer: ({ agentId }) => leerEstadoSistema(agentId) },
  jobs:       { pestana: "jobs",   cadencia: "auto",   leer: () => leerJobs(30) },
  avisos:     { pestana: "avisos", cadencia: "auto",   leer: () => leerAvisosDev(7) },
  datos:      { pestana: "datos",  cadencia: "auto",   leer: () => leerDiagnostico(30) },
  bd:         { pestana: "bd",     cadencia: "abrir",  leer: () => leerBd() },
  config:     { pestana: "config", cadencia: "abrir",  leer: () => leerConfig() },
  crons:      { pestana: "crons",  cadencia: "github", leer: () => leerCrons() },
  despliegue: { pestana: "deploy", cadencia: "github", leer: () => leerDespliegue() },
};

const clavesDe = (...cadencias) =>
  Object.keys(LECTURAS_PARTE).filter(k => cadencias.includes(LECTURAS_PARTE[k].cadencia));

// Lo que pide cada momento: el intervalo, el abrir (y «comprobar todo») y «+ GitHub».
export const LECTURAS_AUTO   = clavesDe("auto");
export const LECTURAS_ABRIR  = clavesDe("auto", "abrir");
export const LECTURAS_GITHUB = clavesDe("github");

// Lanza las lecturas pedidas, cada una por su cuenta: que `/dev/jobs` responda 500 no
// puede dejar sin parte a las demás. Lo que no está en `incluir` no se toca — de eso
// depende que el refresco de cada minuto no gaste cuota de GitHub ni de Supabase.
export async function leerParte({ agentId, incluir = [] } = {}) {
  const claves = incluir.filter(k => LECTURAS_PARTE[k]);
  const resultados = await Promise.allSettled(
    // El `then` y no la llamada directa: una lectura que lanzara antes de su primer await
    // se escaparía del allSettled y tumbaría el parte entero.
    claves.map(k => Promise.resolve().then(() => LECTURAS_PARTE[k].leer({ agentId }))),
  );
  const cuando = Date.now();
  const lecturas = {};
  resultados.forEach((r, i) => {
    lecturas[claves[i]] = r.status === "fulfilled"
      ? { ok: true, datos: r.value, cuando }
      : { ok: false, error: r.reason?.message || "no se pudo consultar", cuando };
  });
  return lecturas;
}

const ORDEN_PESTANA = Object.fromEntries(PESTANAS.map((p, i) => [p.id, i]));
const etiquetaDe    = (id) => PESTANAS.find(p => p.id === id)?.etiqueta || id;
const esProblema    = (tono) => tono === "red" || tono === "accent";

// "a, b, c…": los nombres de un grupo, sin que un grupo de veinte ocupe la franja entera.
function algunos(nombres, max = 3) {
  return nombres.slice(0, max).join(", ") + (nombres.length > max ? "…" : "");
}

function plural(n, uno, varios) {
  return `${n} ${n === 1 ? uno : varios}`;
}

// El parte: lo peor de todas las pestañas en una lista. **No decide ningún tono**: llama a
// las mismas funciones que pintan cada pestaña, de modo que si una cambia su criterio el
// parte cambia con ella y las dos pantallas no pueden contradecirse. Lo único que añade es
// agrupar lo que se repite (métricas, tablas, jobs) para que el parte no grite.
export function parteDelSistema(lecturas, { filasExtra = [], ahora = Date.now() } = {}) {
  const lec          = lecturas || {};
  const items        = [];
  const noLeidas     = [];
  const sinComprobar = [];
  const meter = (pestana, tono, titulo, detalle = titulo) => {
    if (esProblema(tono)) items.push({ pestana, tono, titulo, detalle });
  };

  // Las filas que el dashboard ya conoce (Outlook, el Watch…) valen se haya leído lo demás
  // o no: son datos suyos, no de esta lectura.
  for (const f of filasExtra) meter("estado", f.tono, `${f.nombre}: ${f.detalle}`);

  for (const [clave, def] of Object.entries(LECTURAS_PARTE)) {
    const l = lec[clave];
    if (!l)    { sinComprobar.push(def.pestana); continue; }
    if (!l.ok) { noLeidas.push(def.pestana); continue; }
    const d = l.datos || {};

    if (clave === "sistema") {
      // El Agente PC no se toca: filasDeEstado ya lo deja en verde o gris, nunca en rojo,
      // porque que el PC esté apagado es lo normal.
      for (const f of filasDeEstado(d)) {
        meter(f.nombre === "Registro" ? "logs" : "estado", f.tono, `${f.nombre}: ${f.detalle}`);
      }
    }

    if (clave === "bd") {
      const mig = resumenMigraciones(d);
      if (mig.tono !== "green") meter("bd", mig.tono, `Migraciones: ${mig.texto}`);
      const faltan = (d.tablas || []).filter(t => estadoTabla(t).tono === "red");
      if (faltan.length) {
        meter("bd", "red",
              faltan.length === 1 ? "1 tabla no existe" : `${faltan.length} tablas no existen`,
              faltan.map(t => `${t.tabla} (falta ${t.migracion})`).join(", "));
      }
      const esp = resumenEspacio(d.espacio);
      meter("bd", esp.tono, `Supabase al ${d.espacio?.pct} % de su espacio`, esp.texto);
    }

    if (clave === "config") {
      const g = estadoGraph(d.graph);
      meter("config", g.tono, `Sesión de Microsoft: ${g.texto}`);
      // Mismo criterio que la fila de Config.jsx. Los grupos «sin configurar» no entran:
      // media aplicación es opcional a propósito y eso no es una avería.
      if (d.zona?.valida === false) {
        meter("config", "red", `Zona horaria no válida: ${d.zona.nombre}`);
      }
    }

    if (clave === "jobs") {
      // Solo la última semana: un job que falló hace un mes ya se miró (o ya no importa),
      // y contarlo dejaría la insignia en rojo para siempre.
      const semana   = 7 * 86400000;
      const fallidos = (d.jobs || []).filter(j => {
        const t = new Date(j.created_at).getTime();
        return estadoJob(j, d.max_intentos).tono === "red"
          && !Number.isNaN(t) && ahora - t <= semana;
      });
      if (fallidos.length) {
        meter("jobs", "red",
              fallidos.length === 1 ? "1 job fallido en 7 días" : `${fallidos.length} jobs fallidos en 7 días`,
              fallidos.map(j => `${j.payload?.accion || "entrega"} · ${j.dedupe_key || j.id}`).join(", "));
      }
    }

    if (clave === "datos") {
      // Con los ajustes, igual que la pestaña: las que ya no mide el aparato salen en gris
      // y el parte no las cuenta (gris no es problema), en vez de un rojo perpetuo.
      const metricas = Object.entries(d.metricas || {});
      const conTono  = (tono) => metricas
        .filter(([, m]) => estadoMetrica(m, d.ajustes).tono === tono).map(([n]) => n);
      const rojas    = conTono("red");
      const ambar    = conTono("accent");
      if (rojas.length) {
        meter("datos", "red",
              `${plural(rojas.length, "métrica", "métricas")} sin datos desde hace más de 3 días (${algunos(rojas)})`,
              rojas.join(", "));
      }
      if (ambar.length) {
        meter("datos", "accent",
              `${plural(ambar.length, "métrica", "métricas")} con 2-3 días de retraso (${algunos(ambar)})`,
              ambar.join(", "));
      }
      for (const [nombre, f] of Object.entries(d.fuentes || {})) {
        const e = estadoFuente(f?.ultima_escritura);
        meter("datos", e.tono, `${nombre}: última escritura ${e.texto}`);
      }
    }

    if (clave === "avisos") {
      const reglas = d.reglas || [];
      for (const r of reglas) {
        const e = estadoRegla(r);
        if (e.tono === "red") meter("avisos", "red", `Regla ${r.regla} ${e.texto}`);
      }
      const dudosas = reglas.filter(r => estadoRegla(r).tono === "accent").map(r => r.regla);
      if (dudosas.length) {
        meter("avisos", "accent",
              `${plural(dudosas.length, "regla", "reglas")} con más «no útil» que útiles`,
              dudosas.join(", "));
      }
    }

    if (clave === "crons") {
      for (const wf of d.workflows || []) {
        const e = estadoWorkflow(wf, ahora);
        meter("crons", e.tono, `${wf.nombre}: ${e.texto}`);
      }
      // Los opcionales (el PC, la llamada) ya salen en gris o verde: no se filtran aquí,
      // porque filtrarlos sería decidir un tono por fuera de estadoSondeo.
      for (const s of d.sondeos || []) {
        const e = estadoSondeo(s, d.proceso_desde_hace);
        meter("crons", e.tono, `Sondeo ${s.nombre}: ${e.texto}`);
      }
    }

    if (clave === "despliegue") {
      const b = estadoDespliegue(d.backend);
      meter("deploy", b.tono, `Backend desplegado: ${b.texto}`);
      const f = estadoDespliegue(d.frontend);
      meter("deploy", f.tono, `Frontend desplegado: ${f.texto}`);
    }
  }

  // Rojo antes que ámbar y, dentro de cada tono, en el orden del menú. `sort` es estable,
  // así que lo que sale de la misma pestaña conserva el orden en que se ha escrito arriba.
  items.sort((a, b) => (a.tono === b.tono ? 0 : a.tono === "red" ? -1 : 1)
                       || ORDEN_PESTANA[a.pestana] - ORDEN_PESTANA[b.pestana]);

  // Verde exige haber leído el sistema y que el backend responda. Sin eso, «no hay nada
  // que mirar» sería decir que todo va bien sin saberlo — y «no lo sé» se pinta en gris.
  const sistemaBien = lec.sistema?.ok && lec.sistema.datos?.backend?.ok;
  const hayLectura  = Object.keys(LECTURAS_PARTE).some(k => lec[k]);
  const tono = items.some(i => i.tono === "red") ? "red"
    : items.length ? "accent"
    : noLeidas.length || !hayLectura || !sistemaBien ? "muted"
    : "green";

  return { tono, items, sinComprobar, noLeidas };
}

// La insignia de cada botón del menú. Una pestaña sin nada que mirar no aparece: sin
// insignia es la señal de que está bien, y un «0» en cada botón sería ruido.
export function insigniasPorPestana(parte) {
  const insignias = {};
  for (const it of parte?.items || []) {
    const ya = insignias[it.pestana];
    insignias[it.pestana] = {
      tono: ya?.tono === "red" || it.tono === "red" ? "red" : "accent",
      n:    (ya?.n || 0) + 1,
    };
  }
  // «No lo sé» es un «?» en gris, nunca un hueco: sin insignia querría decir «bien».
  for (const p of parte?.noLeidas || []) {
    if (!insignias[p]) insignias[p] = { tono: "muted", n: null };
  }
  return insignias;
}

// Lo que dice un lector de pantalla del botón: la insignia sola es un número suelto.
export function etiquetaConInsignia(etiqueta, insignia) {
  if (!insignia) return etiqueta;
  if (insignia.n == null) return `${etiqueta}: no se ha podido comprobar`;
  return `${etiqueta}: ${insignia.n} en ${insignia.tono === "red" ? "rojo" : "ámbar"}`;
}

// "Crons y Despliegue", "Base de datos, Config y Crons".
function listaDeNombres(ids) {
  const n = [...new Set(ids)].map(etiquetaDe);
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}

// La frase del parte en trozos, para que la pantalla pueda hacer de cada punto un botón
// sin repetir allí la lógica de qué se dice. `textoDelParte` es la misma frase, entera.
export function trozosDelParte(parte, max = 4) {
  const items = parte?.items || [];
  const notas = [];
  let cabecera;
  if (items.length) {
    cabecera = `${plural(items.length, "cosa", "cosas")} que mirar`;
    // Lo que no se ha podido leer se dice también cuando hay otras cosas: sin esto, un
    // parte con un ámbar y dos pestañas caídas parecería un parte con un ámbar.
    if (parte.noLeidas?.length) notas.push(`sin leer: ${listaDeNombres(parte.noLeidas)}`);
  } else if (parte?.tono === "green") {
    cabecera = "Todo en orden en lo comprobado";
  } else if (parte?.noLeidas?.length) {
    cabecera = `No se ha podido comprobar: ${[...new Set(parte.noLeidas)].map(etiquetaDe).join(", ")}`;
  } else {
    cabecera = "Sin comprobar todavía";
  }
  if (parte?.sinComprobar?.length) {
    notas.push(`${listaDeNombres(parte.sinComprobar)} sin comprobar (a botón)`);
  }
  return { cabecera, items: items.slice(0, max), resto: Math.max(0, items.length - max), notas };
}

export function textoDelParte(parte, max = 4) {
  const t      = trozosDelParte(parte, max);
  const puntos = t.items.map(i => i.titulo);
  if (t.resto) puntos.push(`+${t.resto} más`);
  return [t.cabecera + (puntos.length ? ` — ${puntos.join(" · ")}` : ""), ...t.notas].join(" · ");
}

// ── DISCO DE PELIS: qué se puede borrar para hacer sitio (docs/PELIS.md) ────────────

export async function leerLimpieza(meses) {
  const q = meses ? `?meses=${encodeURIComponent(meses)}` : "";
  const r = await apiFetch(`${API}/pelis/limpieza${q}`, { headers: authHeaders() });
  if (!r.ok) throw new Error(r.status === 503 ? "el backend no tiene Radarr o Jellyfin"
                                              : `el backend respondió ${r.status}`);
  return r.json();
}

// Borra lo elegido. Viajan las claves Y los títulos que enseña el botón: el backend
// vuelve a calcular y solo borra lo que casa con las dos listas.
export async function limpiarDisco(elegidas) {
  const r = await apiFetch(`${API}/pelis/limpiar`, {
    method: "POST", headers: jsonHeaders(),
    body: JSON.stringify({ claves: elegidas.map(p => p.clave),
                           titulos: elegidas.map(p => p.titulo) }),
  });
  if (!r.ok) throw new Error(`el backend respondió ${r.status}`);
  return r.json();
}

const _gbTexto = (gb) => (gb >= 10 ? String(Math.round(gb)) : gb.toFixed(1).replace(".", ","));

// El texto del botón: qué y cuánto, con los títulos (los primeros tres). Solo cuenta lo
// borrable: las versiones repetidas y las carpetas sueltas se dicen, pero van a mano.
export function botonLimpieza(propuestas, elegidas) {
  const marcadas = (propuestas || []).filter(p => p.borrable && elegidas?.has(p.clave));
  if (!marcadas.length) return { marcadas, texto: "" };
  const gb = marcadas.reduce((t, p) => t + (Number(p.gb) || 0), 0);
  const nombres = marcadas.slice(0, 3).map(p => `«${p.titulo}»`).join(", ")
    + (marcadas.length > 3 ? ` y ${marcadas.length - 3} más` : "");
  return { marcadas, texto: `Borrar ${nombres}: ${_gbTexto(gb)} GB` };
}
