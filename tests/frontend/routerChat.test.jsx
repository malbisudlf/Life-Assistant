import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import RouterChat from "../../src/components/router/RouterChat";
import { nuevoTrabajo, aplicarEvento, queHace, cuentaPasos, historialDe, sesionParaReanudar,
         formatoCoste, formatoDuracion, cargarPrefs } from "../../src/components/router/estado";

function sse(eventos, status = 200) {
  const cuerpo = eventos.map(([tipo, datos]) => `event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`).join("");
  return new Response(cuerpo, { status, headers: { "Content-Type": "text/event-stream" } });
}
const json = (datos, status = 200) => () => new Response(JSON.stringify(datos), { status });

function mockFetch(rutas) {
  const llamadas = [];
  globalThis.fetch = vi.fn((url, opciones = {}) => {
    llamadas.push({ url, opciones });
    for (const [patron, respuesta] of rutas) {
      if (url.includes(patron)) return Promise.resolve(typeof respuesta === "function" ? respuesta(opciones, url) : respuesta);
    }
    return Promise.resolve(new Response("{}", { status: 500 }));
  });
  return llamadas;
}

const BASE = [["/router/proyectos", json({ proyectos: ["HomeLab", "Life-Assistant"] })],
              ["/router/estado", json({ router: true, qwen: { encendido: true }, en_marcha: 0 })]];

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("estado del router", () => {
  const ev = (n, tipo, extra = {}) => ({ n, tipo, ...extra });

  it("aplica una sesión de Opus de jefe entera", () => {
    let m = nuevoTrabajo("abcdef012345");
    expect(queHace(m)).toBe("Decidiendo quién lo hace");
    const eventos = [
      ev(0, "ruta", { ruta: "opus", motivo: "toca ficheros" }),
      ev(1, "mensaje"), ev(2, "texto", { texto: "Voy a mirar." }),
      ev(3, "herramienta", { id: "t1", nombre: "Read", detalle: "Lee calc.py" }),
      ev(4, "herramienta_fin", { id: "t1", error: false }),
      ev(5, "mensaje"), ev(6, "pensando", { texto: "" }),
      ev(7, "herramienta", { id: "t2", nombre: "mcp__cuadrilla__encargar", detalle: "Encarga a Qwen: tests" }),
    ];
    for (const e of eventos) m = aplicarEvento(m, e);
    expect(queHace(m)).toBe("Encarga a Qwen: tests");
    expect(m.pasos[0]).toEqual({ tipo: "herramienta", id: "t1", nombre: "Read", detalle: "Lee calc.py", estado: "ok", resumen: "" });
    expect(m.pasos[1]).toEqual({ tipo: "nota", texto: "Voy a mirar." });
    expect(cuentaPasos(m)).toEqual({ total: 2, cuadrilla: 1, errores: 0 });
    m = aplicarEvento(m, ev(8, "herramienta_fin", { id: "t2", error: true, resumen: "falló" }));
    m = aplicarEvento(m, ev(9, "fin", { respuesta: "Hecho, señor.", modelo: "claude-opus-5-5", segundos: 46,
                                        coste_usd: 0.42, sesion_claude: "s-1" }));
    expect(m.estado).toBe("hecho");
    expect(m.texto).toBe("Hecho, señor.");
    expect(m.sesionClaude).toBe("s-1");
    expect(cuentaPasos(m).errores).toBe(1);
  });

  it("no aplica dos veces lo ya visto al reengancharse", () => {
    let m = aplicarEvento(nuevoTrabajo("x"), { n: 0, tipo: "ruta", ruta: "qwen" });
    m = aplicarEvento(m, { n: 1, tipo: "texto", texto: "Ho" });
    m = aplicarEvento(m, { n: 1, tipo: "texto", texto: "Ho" });
    m = aplicarEvento(m, { n: 2, tipo: "texto", texto: "la" });
    expect(m.texto).toBe("Hola");
    expect(m.n).toBe(2);
  });

  it("historial y sesión que se reanuda", () => {
    const mensajes = [
      { rol: "user", texto: "a" },
      { rol: "assistant", estado: "hecho", ruta: "opus", texto: "b", sesionClaude: "s-1", proyecto: "HomeLab" },
      { rol: "aviso", texto: "x" },
      { rol: "assistant", estado: "error", texto: "parcial" },
    ];
    expect(historialDe(mensajes)).toEqual([{ rol: "user", texto: "a" }, { rol: "assistant", texto: "b" }]);
    expect(sesionParaReanudar(mensajes, "HomeLab")).toBe("s-1");
    expect(sesionParaReanudar(mensajes, "Otro")).toBe("");
  });

  it("formatos y preferencias", () => {
    expect(formatoCoste(0.421)).toBe("0,42 $");
    expect(formatoCoste(0.001)).toBe("<0,01 $");
    expect(formatoDuracion(45.8)).toBe("45,8 s");
    expect(formatoDuracion(125)).toBe("2 min 5 s");
    localStorage.setItem("la_router_prefs", JSON.stringify({ modo: "gpt" }));
    expect(cargarPrefs().modo).toBe("auto");
  });
});

describe("RouterChat", () => {
  it("enseña los proyectos y el piloto", async () => {
    mockFetch(BASE);
    render(<RouterChat onSalir={() => {}} />);
    expect(await screen.findByText("Qwen en línea")).toBeTruthy();
    expect(await screen.findByRole("option", { name: "HomeLab" })).toBeTruthy();
    expect(screen.getByText("¿Qué hay que hacer, señor?")).toBeTruthy();
  });

  it("crea el trabajo, lo sigue y pinta quién lo hizo y la respuesta", async () => {
    const llamadas = mockFetch([...BASE,
      ["/router/trabajos/abcdef012345/eventos", () => sse([
        ["ruta", { n: 0, tipo: "ruta", ruta: "qwen", motivo: "pregunta corta" }],
        ["texto", { n: 1, tipo: "texto", texto: "Una tupla " }],
        ["fin", { n: 2, tipo: "fin", respuesta: "Una tupla es **inmutable**.", modelo: "qwen3.8-27b", segundos: 3.2, tokens: 9, tps: 34.5 }],
      ])],
      ["/router/trabajos", json({ id: "abcdef012345" })],
    ]);
    render(<RouterChat onSalir={() => {}} />);
    await screen.findByText("Qwen en línea");
    fireEvent.click(screen.getByRole("radio", { name: "Qwen" }));
    fireEvent.change(screen.getByLabelText("Mensaje"), { target: { value: "¿lista o tupla?" } });
    fireEvent.click(screen.getByLabelText("Enviar"));
    expect(await screen.findByText("inmutable")).toBeTruthy();
    expect(screen.getByText("QWEN · jacobo")).toBeTruthy();
    expect(screen.getByText(/9 tokens a 34,5 t\/s/)).toBeTruthy();
    const crear = llamadas.find(l => l.url.endsWith("/router/trabajos") && l.opciones.method === "POST");
    expect(JSON.parse(crear.opciones.body)).toMatchObject({ texto: "¿lista o tupla?", modo: "qwen", proyecto: "" });
    // El guardado en localStorage es un efecto que corre después de pintar: sin esperar,
    // el CI lo leía a veces antes de que escribiera (sesiones vacías).
    await waitFor(() => {
      const guardado = JSON.parse(localStorage.getItem("la_router_sesiones")).sesiones[0];
      expect(guardado.mensajes[1]).toMatchObject({ trabajo: "abcdef012345", estado: "hecho", ruta: "qwen" });
    });
  });

  it("al abrir se reengancha a lo que quedó en marcha, desde el último evento", async () => {
    localStorage.setItem("la_router_sesiones", JSON.stringify({ sesiones: [{
      id: "r1", titulo: "tests", creada: 1, actualizada: 2, mensajes: [
        { rol: "user", texto: "haz tests" },
        { rol: "assistant", trabajo: "0123456789ab", estado: "en_marcha", n: 4, ruta: "opus", motivo: "ficheros",
          forzada: false, pasos: [], texto: "", razonamiento: "", pensando: false, avisos: [], inicio: 1 },
      ] }] }));
    const llamadas = mockFetch([...BASE,
      ["/router/trabajos/0123456789ab/eventos", () => sse([
        ["herramienta", { n: 5, tipo: "herramienta", id: "t9", nombre: "mcp__cuadrilla__aplicar", detalle: "Aplica el trabajo de Qwen" }],
        ["fin", { n: 6, tipo: "fin", respuesta: "Hecho, señor.", modelo: "claude-opus-5-5", segundos: 300, coste_usd: 0.5 }],
      ])],
    ]);
    render(<RouterChat onSalir={() => {}} />);
    expect(await screen.findByText("Hecho, señor.")).toBeTruthy();
    expect(screen.getByText("OPUS · jefe")).toBeTruthy();
    expect(screen.getByText("Aplica el trabajo de Qwen")).toBeTruthy();
    expect(screen.getByText(/0,50 \$ de cupo/)).toBeTruthy();
    expect(llamadas.some(l => l.url.includes("/eventos?desde=5"))).toBe(true);
  });

  it("si el router rechaza la petición, lo dice", async () => {
    mockFetch([...BASE, ["/router/trabajos", json({ detail: "El router no está configurado (ROUTER_URL y ROUTER_TOKEN)" }, 503)]]);
    render(<RouterChat onSalir={() => {}} />);
    await screen.findByText("Qwen en línea");
    fireEvent.change(screen.getByLabelText("Mensaje"), { target: { value: "hola" } });
    fireEvent.click(screen.getByLabelText("Enviar"));
    expect(await screen.findByText(/No se pudo: El router no está configurado/)).toBeTruthy();
  });

  it("detener manda la cancelación del trabajo en marcha", async () => {
    localStorage.setItem("la_router_sesiones", JSON.stringify({ sesiones: [{
      id: "r1", titulo: "x", creada: 1, actualizada: 2, mensajes: [
        { rol: "assistant", trabajo: "0123456789ab", estado: "en_marcha", n: 0, ruta: "opus", motivo: "",
          forzada: false, pasos: [], texto: "", razonamiento: "", pensando: true, avisos: [], inicio: 1 },
      ] }] }));
    let soltar;
    const colgada = new Promise(r => { soltar = r; });
    const llamadas = mockFetch([...BASE,
      ["/router/trabajos/0123456789ab/cancelar", json({ ok: true })],
      ["/router/trabajos/0123456789ab/eventos", () => colgada],
    ]);
    render(<RouterChat onSalir={() => {}} />);
    fireEvent.click(await screen.findByLabelText("Detener"));
    await waitFor(() => expect(llamadas.some(l => l.url.includes("/cancelar"))).toBe(true));
    soltar(sse([["cancelado", { n: 1, tipo: "cancelado" }]]));
    expect(await screen.findByText("Detenido.")).toBeTruthy();
  });
});
