// Las ventanas que se bajan aparte (src/lib/perezoso.js): que precargadas se abran en el
// acto, que lo escrito dentro no se pierda y que un fallo de descarga se diga y se pueda
// reintentar.
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { conReintento, enReposo, perezoso } from "../../src/lib/perezoso";
import Dashboard from "../../src/components/Dashboard";

const red = vi.hoisted(() => ({ hay: false }));
vi.mock("../../src/components/jacobo/JacoboChat", async () => {
  if (!red.hay) throw new TypeError("Importing a module script failed.");
  return { default: () => <p>chat de Jacobo</p> };
});

afterEach(() => { cleanup(); vi.useRealTimers(); });

const avisos = {
  Espera:    ({ onCerrar }) => <button onClick={onCerrar}>esperando</button>,
  SinCargar: ({ onCerrar }) => <button onClick={onCerrar}>no se ha podido</button>,
};
function Ventana({ titulo }) {
  const [texto, setTexto] = useState("");
  return <label>{titulo}<input value={texto} onChange={e => setTexto(e.target.value)} /></label>;
}

describe("perezoso", () => {
  test("precargada, se pinta en el mismo toque y sin pasar por la espera", async () => {
    const V = perezoso(async () => Ventana, avisos);
    await V.precargar();
    render(<V titulo="Ajustes" />);
    expect(screen.getByText("Ajustes")).toBeInTheDocument();
    expect(screen.queryByText("esperando")).toBeNull();
  });

  test("sin precargar enseña la espera, que se puede cerrar, y luego la ventana", async () => {
    let llega;
    const V = perezoso(() => new Promise(r => { llega = () => r(Ventana); }), avisos);
    const onCerrar = vi.fn();
    render(<V titulo="Ajustes" onCerrar={onCerrar} />);
    fireEvent.click(screen.getByText("esperando"));
    expect(onCerrar).toHaveBeenCalledTimes(1);
    await act(async () => llega());
    expect(await screen.findByText("Ajustes")).toBeInTheDocument();
  });

  test("lo escrito sobrevive a los repintados del dashboard", async () => {
    const V = perezoso(async () => Ventana, avisos);
    const { rerender } = render(<V titulo="Evento" />);
    fireEvent.change(await screen.findByLabelText("Evento"), { target: { value: "dentista" } });
    // Ya cargada, un repintado no puede cambiarla por «la versión en el acto»: la remontaría.
    rerender(<V titulo="Evento" onCerrar={() => {}} />);
    expect(screen.getByLabelText("Evento").value).toBe("dentista");
  });

  test("un fallo se dice, y al volver a abrirla se reintenta", async () => {
    let hayRed = false;
    const importar = vi.fn(async () => { if (!hayRed) throw new TypeError("sin red"); return Ventana; });
    const V = perezoso(importar, avisos);
    await V.precargar();   // falla en silencio: es mejor esfuerzo
    const { unmount } = render(<V titulo="Ajustes" />);
    expect(await screen.findByText("no se ha podido")).toBeInTheDocument();
    unmount();
    hayRed = true;
    render(<V titulo="Ajustes" />);
    expect(await screen.findByText("Ajustes")).toBeInTheDocument();
  });
});

describe("conReintento", () => {
  const url = `${window.location.origin}/assets/ventanas-abc.js`;

  test("tras un fallo pide otra dirección, y lo que ya llegó no se vuelve a pedir", async () => {
    const importar = vi.fn(async () => { throw new TypeError(`Failed to fetch dynamically imported module: ${url}`); });
    const traer = vi.fn().mockRejectedValueOnce(new TypeError("sin red")).mockResolvedValue({ Ajustes: 1 });
    const cargar = conReintento(importar, traer);
    await expect(cargar()).rejects.toThrow();
    await expect(cargar()).rejects.toThrow();
    await expect(cargar()).resolves.toEqual({ Ajustes: 1 });
    await cargar();
    expect(importar).toHaveBeenCalledTimes(1);
    expect(traer.mock.calls).toEqual([[`${url}?otra=1`], [`${url}?otra=2`]]);
  });

  test.each(["Importing a module script failed.", "fallo en https://otro.sitio/x.js"])(
    "sin una dirección de la casa en el error, repite la de siempre: %s", async mensaje => {
      const importar = vi.fn(async () => { throw new TypeError(mensaje); });
      const traer = vi.fn();
      const cargar = conReintento(importar, traer);
      await expect(cargar()).rejects.toThrow();
      await expect(cargar()).rejects.toThrow();
      expect(importar).toHaveBeenCalledTimes(2);
      expect(traer).not.toHaveBeenCalled();
    });
});

describe("enReposo", () => {
  test("sin requestIdleCallback (Safari) espera un rato, y se puede cancelar", () => {
    vi.useFakeTimers();
    expect(window.requestIdleCallback).toBeUndefined();
    const tarea = vi.fn();
    enReposo(tarea)();
    vi.advanceTimersByTime(5000);
    expect(tarea).not.toHaveBeenCalled();
    enReposo(tarea);
    vi.advanceTimersByTime(1500);
    expect(tarea).toHaveBeenCalledTimes(1);
  });
});

describe("las pantallas completas del dashboard", () => {
  // Iban con `lazy()`, que recuerda el fallo: sin red una vez, la pantalla no volvía a
  // abrirse hasta recargar, y la app instalada en el iPhone no tiene con qué.
  test("Jacobo se abre a la segunda si la primera descarga falló", async () => {
    localStorage.setItem("la_token", "jwt-de-prueba");
    globalThis.fetch = vi.fn(async () => ({ status: 404, ok: false, json: async () => ({}) }));
    render(<Dashboard />);
    fireEvent.click(await screen.findByLabelText("Hablar con Jacobo"));
    fireEvent.click(await screen.findByText("Volver al dashboard"));
    red.hay = true;
    fireEvent.click(screen.getByLabelText("Hablar con Jacobo"));
    expect(await screen.findByText("chat de Jacobo")).toBeInTheDocument();
    localStorage.clear();
  });
});
