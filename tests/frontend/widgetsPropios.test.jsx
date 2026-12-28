import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import Dashboard from "../../src/components/Dashboard";
import { conPropios, coloresSanos, documentoDe, leerMensaje } from "../../src/lib/widgetsPropios";

const GOL = { clave: "gol", titulo: "Goles", codigo: "<b>3</b>", lee: ["agenda"], internet: false, columna: "right", datos: null };
const SERIE = [{ id: "jarvis", label: "Jarvis", visible: true, column: "left" }];

describe("la configuración", () => {
  test("el nuevo entra al final de su columna, visible", () => {
    expect(conPropios(SERIE, [GOL])).toEqual([...SERIE, { id: "propio:gol", label: "Goles", visible: true, column: "right" }]);
  });
  test("el que ya estaba se queda oculto y donde lo dejó, con el título de ahora", () => {
    const guardada = [{ id: "propio:gol", label: "Viejo", visible: false, column: "left", height: 200 }, ...SERIE];
    expect(conPropios(guardada, [GOL])).toEqual([{ ...guardada[0], label: "Goles" }, ...SERIE]);
  });
  test("el borrado se va, y sin cambios devuelve la misma", () => {
    expect(conPropios([...SERIE, { id: "propio:gol", label: "Goles" }], [])).toEqual(SERIE);
    expect(conPropios(SERIE, [])).toBe(SERIE);
  });
});

describe("el encierro", () => {
  const csp = w => /content="(default-src[^"]*)"/.exec(documentoDe(w, {}))[1];
  test("con datos suyos no hay ni una salida a la red", () => {
    expect(csp(GOL)).not.toMatch(/https:/);
    expect(csp(GOL)).toContain("default-src 'none'");
  });
  test("con internet sale por https, pero nunca si además lee algo", () => {
    expect(csp({ ...GOL, lee: [], internet: true })).toContain("connect-src https:");
    expect(csp({ ...GOL, internet: true })).not.toMatch(/https:/);
  });
  test("solo se le da lo que declaró", () => {
    const pide = (que, arg) => leerMensaje({ jarvis: 1, id: 1, que, arg }, GOL);
    expect(pide("leer", "agenda")).toEqual({ tipo: "leer", id: 1, ruta: "/calendar/events" });
    for (const otra of ["salud", "/ideas", "constructor", null]) expect(pide("leer", otra).tipo).toBe("no");
    expect(pide("guardar", { n: 1 })).toEqual({ tipo: "guardar", id: 1, datos: { n: 1 } });
    expect(pide("guardar", "texto").tipo).toBe("no");
    expect(pide("borrar", 1)).toBeNull();
    expect(leerMensaje({ que: "leer", arg: "agenda" }, GOL)).toBeNull();
    expect(leerMensaje({ jarvis: 1, que: "alto", arg: 99999 }, GOL)).toEqual({ tipo: "alto", alto: 900 });
  });
  test("los colores no cuelan otra cosa en la página", () => {
    expect(coloresSanos({ "--accent": "#112233", "--bg": "red;}*{display:none", "--otra": "#000000" }))
      .toEqual({ "--accent": "#112233" });
  });
});

describe("en el dashboard", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("la_token", "jwt-de-prueba");
    globalThis.fetch = vi.fn(async url => (String(url).endsWith("/widgets")
      ? { status: 200, ok: true, json: async () => ({ version: "a", widgets: [GOL], aspecto: { "--accent": "#112233" } }) }
      : { status: 404, ok: false, json: async () => ({}) }));
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  test("sale con su título, encerrado y con sus colores, y al salir no los deja puestos", async () => {
    const { unmount } = render(<Dashboard />);
    const marco = await screen.findByTitle("Goles");
    expect(marco.getAttribute("sandbox")).toBe("allow-scripts");
    expect(marco.getAttribute("srcdoc")).toContain("<b>3</b>");
    expect(marco.getAttribute("srcdoc")).toContain("--accent:#112233");
    await waitFor(() => expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#112233"));
    unmount();
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("");
  });
});
