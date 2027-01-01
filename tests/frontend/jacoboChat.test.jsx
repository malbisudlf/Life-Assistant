import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import JacoboChat from "../../src/components/jacobo/JacoboChat";
import Markdown from "../../src/components/jacobo/Markdown";
import { ventanaHistorial } from "../../src/components/jacobo/ventanaHistorial";
import { cargarSesiones, guardarSesiones, agruparPorFecha, tituloDe, nombreModelo,
         admiteEsfuerzo, nuevaSesion } from "../../src/components/jacobo/sesiones";

const T = { texto: "#000", suave: "#666", borde: "#ddd", codigo: "#eee" };

// Una respuesta SSE como la de `/jacobo/chat`.
function sse(eventos, status = 200) {
  const cuerpo = eventos.map(([tipo, datos]) => `event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`).join("");
  return new Response(cuerpo, { status, headers: { "Content-Type": "text/event-stream" } });
}

const MODELOS = { jacobo: { encendido: true, modelos: ["qwen3.8-27b"] }, openai: ["gpt-4o-mini", "gpt-5-mini"],
                  esfuerzos: ["rapido", "pensar", "a_fondo"] };

function mockFetch(rutas) {
  const llamadas = [];
  globalThis.fetch = vi.fn((url, opciones = {}) => {
    llamadas.push({ url, opciones });
    for (const [patron, respuesta] of rutas) {
      if (url.includes(patron)) return Promise.resolve(typeof respuesta === "function" ? respuesta(opciones) : respuesta);
    }
    return Promise.resolve(new Response("{}", { status: 500 }));
  });
  return llamadas;
}

const json = (datos, status = 200) => () => new Response(JSON.stringify(datos), { status });

function escribirYEnviar(texto) {
  fireEvent.change(screen.getByLabelText("Mensaje"), { target: { value: texto } });
  fireEvent.click(screen.getByLabelText("Enviar"));
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("JacoboChat", () => {
  it("pide los modelos y enseña Qwen con jacobo en línea", async () => {
    mockFetch([["/jacobo/modelos", json(MODELOS)]]);
    render(<JacoboChat onSalir={() => {}} />);
    expect(await screen.findByText("jacobo en línea")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Qwen 3.8 27B/ })).toBeTruthy();
    expect(screen.getByText("¿En qué le ayudo, señor?")).toBeTruthy();
  });

  it("si /jacobo/modelos falla, dice que jacobo está apagado", async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error("red")));
    render(<JacoboChat onSalir={() => {}} />);
    expect(await screen.findByText("jacobo apagado")).toBeTruthy();
  });

  it("envía por /jacobo/chat, pinta la respuesta y guarda la sesión con lo enviado", async () => {
    const llamadas = mockFetch([
      ["/jacobo/modelos", json(MODELOS)],
      ["/jacobo/chat", () => sse([
        ["herramienta", { nombre: "agenda" }],
        ["fin", { respuesta: "Mañana tiene **dentista**.", herramientas: ["agenda"], motor: "jacobo",
                  modelo: "qwen3.8-27b", tokens_s: 140.6, mensaje_enviado: "[Ahora son las 10:00]\n¿Qué tengo mañana?" }],
      ])],
    ]);
    render(<JacoboChat onSalir={() => {}} />);
    await screen.findByText("jacobo en línea");
    escribirYEnviar("¿Qué tengo mañana?");
    expect(await screen.findByText("dentista")).toBeTruthy();
    const cuerpo = JSON.parse(llamadas.find(l => l.url.includes("/jacobo/chat")).opciones.body);
    expect(cuerpo).toMatchObject({ mensaje: "¿Qué tengo mañana?", motor: "jacobo", modelo: "qwen3.8-27b",
                                   esfuerzo: "rapido", historial: [], adjuntos: [] });
    expect(screen.getByText((_, el) => el?.tagName === "SPAN" && /^Qwen 3.8 27B( · [\d,]+ s)? · 141 t\/s · agenda$/.test(el.textContent))).toBeTruthy();
    await waitFor(() => {
      const [s] = cargarSesiones();
      expect(s.titulo).toBe("¿Qué tengo mañana?");
      expect(s.mensajes[0].enviado).toBe("[Ahora son las 10:00]\n¿Qué tengo mañana?");
    });
    // Y sale en la barra lateral.
    expect(screen.getAllByText("¿Qué tengo mañana?").length).toBeGreaterThan(1);
  });

  it("el turno siguiente manda el historial tal como se envió", async () => {
    const s = { ...nuevaSesion(), titulo: "Antes", mensajes: [
      { rol: "user", texto: "hola", enviado: "[Ahora…]\nhola" }, { rol: "assistant", texto: "Buenas." }] };
    guardarSesiones([s]);
    const llamadas = mockFetch([["/jacobo/modelos", json(MODELOS)],
                                ["/jacobo/chat", () => sse([["fin", { respuesta: "Claro." }]])]]);
    render(<JacoboChat onSalir={() => {}} />);
    expect(await screen.findByText("Buenas.")).toBeTruthy();
    escribirYEnviar("¿y mañana?");
    await screen.findByText("Claro.");
    const cuerpo = JSON.parse(llamadas.find(l => l.url.includes("/jacobo/chat")).opciones.body);
    expect(cuerpo.historial).toEqual([{ rol: "user", texto: "[Ahora…]\nhola" }, { rol: "assistant", texto: "Buenas." }]);
  });

  it("el esfuerzo elegido viaja con el mensaje", async () => {
    const llamadas = mockFetch([["/jacobo/modelos", json(MODELOS)],
                                ["/jacobo/chat", () => sse([["fin", { respuesta: "Pensado.", razonamiento: "paso 1" }]])]]);
    render(<JacoboChat onSalir={() => {}} />);
    await screen.findByText("jacobo en línea");
    fireEvent.click(screen.getByRole("radio", { name: "A fondo" }));
    escribirYEnviar("piensa");
    expect(await screen.findByText("Pensado.")).toBeTruthy();
    expect(screen.getByText("Razonamiento")).toBeTruthy();
    expect(JSON.parse(llamadas.find(l => l.url.includes("/jacobo/chat")).opciones.body).esfuerzo).toBe("a_fondo");
  });

  it("cambia a un modelo de OpenAI y añade uno a mano en «Gestionar modelos»", async () => {
    const llamadas = mockFetch([["/jacobo/modelos", json(MODELOS)],
                                ["/jacobo/chat", () => sse([["fin", { respuesta: "Hola.", motor: "openai", modelo: "gpt-4.1-mini" }]])]]);
    render(<JacoboChat onSalir={() => {}} />);
    await screen.findByText("jacobo en línea");
    fireEvent.click(screen.getByRole("button", { name: /Qwen 3.8 27B/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Gestionar modelos…" }));
    fireEvent.change(screen.getByLabelText("Id del modelo"), { target: { value: "llama-3" } });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
    expect(screen.getByText(/Un id de OpenAI/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Id del modelo"), { target: { value: "gpt-4.1-mini" } });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
    fireEvent.click(screen.getByLabelText("Cerrar"));
    fireEvent.click(screen.getByRole("button", { name: /Qwen 3.8 27B/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /gpt-4.1-mini/ }));
    escribirYEnviar("hola");
    await screen.findByText("Hola.");
    const cuerpo = JSON.parse(llamadas.find(l => l.url.includes("/jacobo/chat")).opciones.body);
    expect(cuerpo).toMatchObject({ motor: "openai", modelo: "gpt-4.1-mini", esfuerzo: "" });
  });

  it("con una acción pendiente, «Sí, hazlo» llama a /jarvis/ejecutar", async () => {
    const llamadas = mockFetch([
      ["/jacobo/modelos", json(MODELOS)],
      ["/jacobo/chat", () => sse([["fin", { respuesta: "¿La enciendo?", pendiente: { herramienta: "casa_ordenar", argumentos: { luz: "salón" } } }]])],
      ["/jarvis/ejecutar", json({ ok: true, resultado: { dile_al_usuario_literalmente: "Encendida." } })],
    ]);
    render(<JacoboChat onSalir={() => {}} />);
    await screen.findByText("jacobo en línea");
    escribirYEnviar("enciende la luz");
    fireEvent.click(await screen.findByRole("button", { name: "Sí, hazlo" }));
    expect(await screen.findByText("Encendida.")).toBeTruthy();
    expect(JSON.parse(llamadas.find(l => l.url.includes("/jarvis/ejecutar")).opciones.body))
      .toEqual({ herramienta: "casa_ordenar", argumentos: { luz: "salón" } });
  });

  it("un error del servidor se dice", async () => {
    mockFetch([["/jacobo/modelos", json(MODELOS)], ["/jacobo/chat", json({ detail: "fallo raro" }, 500)]]);
    render(<JacoboChat onSalir={() => {}} />);
    await screen.findByText("jacobo en línea");
    escribirYEnviar("hola");
    expect(await screen.findByText("No se pudo: fallo raro")).toBeTruthy();
  });

  it("«Nueva conversación» deja la anterior en la barra y vuelve a ella al pulsarla", async () => {
    guardarSesiones([{ ...nuevaSesion(), titulo: "La de ayer", mensajes: [{ rol: "user", texto: "hola" }, { rol: "assistant", texto: "Respuesta vieja" }] }]);
    mockFetch([["/jacobo/modelos", json(MODELOS)]]);
    render(<JacoboChat onSalir={() => {}} />);
    expect(await screen.findByText("Respuesta vieja")).toBeTruthy();
    fireEvent.click(screen.getAllByLabelText("Nueva conversación")[0]);
    expect(screen.queryByText("Respuesta vieja")).toBeNull();
    fireEvent.click(screen.getByText("La de ayer"));
    expect(screen.getByText("Respuesta vieja")).toBeTruthy();
  });

  it("adjunta un archivo de texto y lo manda con el mensaje", async () => {
    const llamadas = mockFetch([["/jacobo/modelos", json(MODELOS)],
                                ["/jacobo/chat", () => sse([["fin", { respuesta: "Leído." }]])]]);
    render(<JacoboChat onSalir={() => {}} />);
    await screen.findByText("jacobo en línea");
    const archivo = new File(["comprar pan"], "lista.txt", { type: "text/plain" });
    await act(async () => {
      fireEvent.change(screen.getByTestId("jacobo-archivo"), { target: { files: [archivo] } });
    });
    expect(await screen.findByText(/lista\.txt/)).toBeTruthy();
    escribirYEnviar("resume");
    await screen.findByText("Leído.");
    const cuerpo = JSON.parse(llamadas.find(l => l.url.includes("/jacobo/chat")).opciones.body);
    expect(cuerpo.adjuntos).toEqual([{ nombre: "lista.txt", texto: "comprar pan" }]);
  });

  it("el botón de cerrar llama a onSalir", async () => {
    mockFetch([["/jacobo/modelos", json(MODELOS)]]);
    const onSalir = vi.fn();
    render(<JacoboChat onSalir={onSalir} />);
    fireEvent.click(screen.getByLabelText("Salir de Jacobo"));
    expect(onSalir).toHaveBeenCalled();
  });
});

describe("Markdown", () => {
  it("pinta código con botón de copiar, negrita, listas y tablas", () => {
    render(<Markdown t={T} texto={"Hola **mundo**\n\n- uno\n- dos\n\n```py\nprint(1)\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |"} />);
    expect(screen.getByText("mundo").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("print(1)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("solo enlaza http(s): nada de javascript:", () => {
    render(<Markdown t={T} texto={"[bien](https://ejemplo.com) y [mal](javascript:alert(1))"} />);
    expect(screen.getByRole("link", { name: "bien" }).getAttribute("href")).toBe("https://ejemplo.com");
    expect(screen.queryByRole("link", { name: "mal" })).toBeNull();
  });
});

describe("sesiones", () => {
  it("la conversación de la sección antigua pasa a ser la primera sesión", () => {
    localStorage.setItem("la_jacobo_chat", JSON.stringify([{ rol: "user", texto: "de antes" }]));
    const [s] = cargarSesiones();
    expect(s.titulo).toBe("de antes");
    expect(s.mensajes).toHaveLength(1);
  });

  it("no guarda las vacías y agrupa por fecha", () => {
    const ahora = new Date(2026, 11, 2, 12).getTime();
    guardarSesiones([{ ...nuevaSesion(), mensajes: [] }, { ...nuevaSesion(), actualizada: ahora, mensajes: [{ rol: "user", texto: "x" }] }]);
    expect(cargarSesiones()).toHaveLength(1);
    const grupos = agruparPorFecha([{ actualizada: ahora }, { actualizada: ahora - 86400000 }, { actualizada: ahora - 30 * 86400000 }], ahora);
    expect(grupos.map(g => g[0])).toEqual(["Hoy", "Ayer", "Antes"]);
  });

  it("títulos, nombres de modelo y quién admite esfuerzo", () => {
    expect(tituloDe("  ")).toBe("Nueva conversación");
    expect(tituloDe("a".repeat(60))).toHaveLength(48);
    expect(nombreModelo("qwen3.8-27b")).toBe("Qwen 3.8 27B");
    expect(nombreModelo("gpt-4o-mini")).toBe("gpt-4o-mini");
    expect(admiteEsfuerzo({ motor: "jacobo", id: "qwen3.8-27b" })).toBe(true);
    expect(admiteEsfuerzo({ motor: "openai", id: "gpt-5-mini" })).toBe(true);
    expect(admiteEsfuerzo({ motor: "openai", id: "gpt-6-luna" })).toBe(false);
    expect(admiteEsfuerzo({ motor: "openai", id: "gpt-4o-mini" })).toBe(false);
  });
});

describe("ventanaHistorial", () => {
  const conversacion = n => Array.from({ length: n }, (_, i) => ({ rol: i % 2 ? "assistant" : "user", texto: `m${i}` }));

  it("manda lo enviado (con la hora y los adjuntos) y no los avisos", () => {
    expect(ventanaHistorial([{ rol: "user", texto: "hola", enviado: "[Ahora…]\nhola" }, { rol: "aviso", texto: "x" }]))
      .toEqual([{ rol: "user", texto: "[Ahora…]\nhola" }]);
  });

  it("nunca pasa de 40 y el principio solo se mueve cada 8 turnos", () => {
    const inicios = [];
    for (let n = 2; n <= 120; n += 2) {
      const h = ventanaHistorial(conversacion(n));
      expect(h.length).toBeLessThanOrEqual(40);
      inicios.push(h[0].texto);
    }
    const cambios = inicios.filter((x, i) => i > 0 && x !== inicios[i - 1]).length;
    expect(cambios).toBeLessThanOrEqual(6);
  });

  it("entre saltos, el turno siguiente contiene al anterior", () => {
    const a = ventanaHistorial(conversacion(44));
    const b = ventanaHistorial(conversacion(46));
    expect(b.slice(0, a.length)).toEqual(a);
  });
});
