import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import JacoboChat from "../../src/components/jacobo/JacoboChat";
import { ventanaHistorial } from "../../src/components/jacobo/ventanaHistorial";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mockFetchPorUrl(rutas) {
  globalThis.fetch = vi.fn((url) => {
    for (const [patron, respuesta] of rutas) {
      if (url.includes(patron)) {
        return Promise.resolve(respuesta);
      }
    }
    return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
  });
}

describe("JacoboChat", () => {
  it("muestra 'En línea' cuando /jacobo/estado da ok:true", async () => {
    mockFetchPorUrl([
      ["/jacobo/estado", { ok: true, status: 200, json: async () => ({ ok: true }) }],
    ]);
    render(<JacoboChat onSalir={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("En línea")).toBeInTheDocument());
  });

  it("muestra 'Apagado' si fetch lanza", async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error("sin red")));
    render(<JacoboChat onSalir={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Apagado")).toBeInTheDocument());
  });

  it("al enviar hace POST a /jarvis con motor jacobo e historial correcto, y pinta respuesta y chips", async () => {
    const fetchMock = vi.fn((url) => {
      if (url.includes("/jacobo/estado")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      }
      if (url.includes("/jarvis")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ respuesta: "Hola, señor.", herramientas: ["buscar_pelis", "ver_agenda"], pendiente: null }),
        });
      }
      return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
    });
    globalThis.fetch = fetchMock;

    render(<JacoboChat onSalir={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("En línea")).toBeInTheDocument());

    const textarea = screen.getByLabelText("Mensaje para Jacobo");
    fireEvent.change(textarea, { target: { value: "Busca pelis" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => expect(screen.getByText("Hola, señor.")).toBeInTheDocument());
    expect(screen.getByText("buscar pelis")).toBeInTheDocument();
    expect(screen.getByText("ver agenda")).toBeInTheDocument();

    const llamadaJarvis = fetchMock.mock.calls.find(c => c[0].includes("/jarvis"));
    expect(llamadaJarvis).toBeTruthy();
    const body = JSON.parse(llamadaJarvis[1].body);
    expect(body.motor).toBe("jacobo");
    expect(body.mensaje).toBe("Busca pelis");
    expect(body.historial).toEqual([]);
  });

  it("con pendiente, 'Sí, hazlo' llama a /jarvis/ejecutar y pinta 'Hecho.'", async () => {
    const fetchMock = vi.fn((url) => {
      if (url.includes("/jacobo/estado")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      }
      if (url.includes("/jarvis/ejecutar")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, resultado: { dile_al_usuario_literalmente: "Hecho." } }) });
      }
      if (url.includes("/jarvis")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ respuesta: "¿Quieres que lo haga?", herramientas: [], pendiente: { herramienta: "encender_luz", argumentos: { sala: "cocina" } } }),
        });
      }
      return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
    });
    globalThis.fetch = fetchMock;

    render(<JacoboChat onSalir={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("En línea")).toBeInTheDocument());

    const textarea = screen.getByLabelText("Mensaje para Jacobo");
    fireEvent.change(textarea, { target: { value: "Enciende la luz" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => expect(screen.getByText("Jacobo propone: encender luz")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Sí, hazlo" }));

    await waitFor(() => expect(screen.getByText("Hecho.")).toBeInTheDocument());

    const llamadaEjecutar = fetchMock.mock.calls.find(c => c[0].includes("/jarvis/ejecutar"));
    expect(llamadaEjecutar).toBeTruthy();
    const body = JSON.parse(llamadaEjecutar[1].body);
    expect(body.herramienta).toBe("encender_luz");
    expect(body.argumentos).toEqual({ sala: "cocina" });
  });

  it("un 500 con detail 'fallo raro' pinta 'No se pudo: fallo raro'", async () => {
    const fetchMock = vi.fn((url) => {
      if (url.includes("/jacobo/estado")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      }
      if (url.includes("/jarvis")) {
        return Promise.resolve({ ok: false, status: 500, json: async () => ({ detail: "fallo raro" }) });
      }
      return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
    });
    globalThis.fetch = fetchMock;

    render(<JacoboChat onSalir={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("En línea")).toBeInTheDocument());

    const textarea = screen.getByLabelText("Mensaje para Jacobo");
    fireEvent.change(textarea, { target: { value: "hola" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    await waitFor(() => expect(screen.getByText("No se pudo: fallo raro")).toBeInTheDocument());
  });

  it("'Nueva conversación' vacía la conversación y borra la clave de localStorage", async () => {
    const fetchMock = vi.fn((url) => {
      if (url.includes("/jacobo/estado")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      }
      if (url.includes("/jarvis")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ respuesta: "ok", herramientas: [], pendiente: null }) });
      }
      return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
    });
    globalThis.fetch = fetchMock;

    render(<JacoboChat onSalir={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("En línea")).toBeInTheDocument());

    const textarea = screen.getByLabelText("Mensaje para Jacobo");
    fireEvent.change(textarea, { target: { value: "hola" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(screen.getByText("ok")).toBeInTheDocument());

    expect(localStorage.getItem("la_jacobo_chat")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Nueva conversación" }));
    await waitFor(() => expect(screen.getByText(/Pregúnteme lo que quiera/)).toBeInTheDocument());
    expect(localStorage.getItem("la_jacobo_chat")).toBeNull();
  });

  it("carga los mensajes guardados en localStorage al montar", async () => {
    const guardados = [
      { rol: "user", texto: "Buenos días" },
      { rol: "assistant", texto: "Buenos días, señor.", herramientas: [] },
    ];
    localStorage.setItem("la_jacobo_chat", JSON.stringify(guardados));

    mockFetchPorUrl([
      ["/jacobo/estado", { ok: true, status: 200, json: async () => ({ ok: true }) }],
    ]);
    render(<JacoboChat onSalir={vi.fn()} />);

    expect(screen.getByText("Buenos días")).toBeInTheDocument();
    expect(screen.getByText("Buenos días, señor.")).toBeInTheDocument();
  });

  it("'Cerrar' llama a onSalir", async () => {
    const onSalir = vi.fn();
    mockFetchPorUrl([
      ["/jacobo/estado", { ok: true, status: 200, json: async () => ({ ok: true }) }],
    ]);
    render(<JacoboChat onSalir={onSalir} />);

    fireEvent.click(screen.getByRole("button", { name: "Cerrar Jacobo" }));
    expect(onSalir).toHaveBeenCalled();
  });
});

describe("ventanaHistorial", () => {
  const conversacion = (n) =>
    Array.from({ length: n }, (_, i) => ({ rol: i % 2 ? "assistant" : "user", texto: `m${i}` }));

  it("manda el texto tal como se envió (con la hora) si lo hay", () => {
    const h = ventanaHistorial([{ rol: "user", texto: "hola", enviado: "[Ahora…]\nhola" },
                                { rol: "aviso", texto: "x" }]);
    expect(h).toEqual([{ rol: "user", texto: "[Ahora…]\nhola" }]);
  });

  it("nunca pasa de 10 y el principio no se mueve en cada turno", () => {
    const inicios = [];
    for (let n = 2; n <= 40; n += 2) {
      const h = ventanaHistorial(conversacion(n));
      expect(h.length).toBeLessThanOrEqual(10);
      inicios.push(h[0].texto);
    }
    // 20 turnos: el inicio cambia como mucho una vez cada 3 turnos.
    const cambios = inicios.filter((t, i) => i > 0 && t !== inicios[i - 1]).length;
    expect(cambios).toBeLessThanOrEqual(7);
  });

  it("el turno siguiente contiene al anterior mientras no salta el corte", () => {
    const a = ventanaHistorial(conversacion(12));
    const b = ventanaHistorial(conversacion(14));
    expect(b.slice(0, a.length)).toEqual(a);
  });
});
