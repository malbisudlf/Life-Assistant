import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { paginaDe, versionesDe, documento, nombreArchivo, SANDBOX } from "../../src/components/jacobo/programa";
import Lienzo from "../../src/components/jacobo/Lienzo";

const t = { fondo: "#000", texto: "#fff", suave: "#888", borde: "#222", codigo: "#111", boton: "#fff", botonTexto: "#000" };
const TETRIS = "<!DOCTYPE html>\n<html><head><title>Tetris</title></head><body><canvas></canvas><script>let a=1</script></body></html>";
const con = (codigo, cierre = "\n```") => "Aquí lo tiene, señor.\n\n```html\n" + codigo + cierre;
afterEach(cleanup);

describe("sacar el programa del texto", () => {
  it("cerrado: código, título y líneas", () => {
    expect(paginaDe(con(TETRIS) + "\n\nSuerte.")).toMatchObject({ codigo: TETRIS, titulo: "Tetris", lineas: 2 });
    expect(paginaDe(con(TETRIS)).cerrado).toBe(true);
  });
  it("a medio escribir también, para verlo crecer", () => {
    expect(paginaDe(con("<!DOCTYPE html>\n<html><bo", ""))).toMatchObject({ cerrado: false, codigo: "<!DOCTYPE html>\n<html><bo" });
  });
  it("un ejemplo suelto u otro lenguaje no abre el lienzo", () => {
    expect(paginaDe("Use ```html\n<b>así</b>\n```")).toBeNull();
    expect(paginaDe("```html\n<b>así</b>\n```")).toBeNull();
    expect(paginaDe("```python\nprint('<html>')\n```")).toBeNull();
    expect(paginaDe("")).toBeNull();
  });
  it("las versiones son los mensajes de Jacobo que traen programa", () => {
    const v = versionesDe([{ rol: "user", texto: con(TETRIS) }, { rol: "assistant", texto: con(TETRIS) },
                           { rol: "assistant", texto: "Nada." }, { rol: "assistant", texto: con(TETRIS) }]);
    expect(v.map(x => x.mensaje)).toEqual([1, 3]);
  });
});

describe("encerrarlo", () => {
  it("otro origen: con scripts pero sin acceso al dashboard", () => {
    expect(SANDBOX).toContain("allow-scripts");
    for (const no of ["same-origin", "top-navigation", "popups", "forms", "downloads"]) expect(SANDBOX).not.toContain(no);
  });
  it("la política va por delante de su código y no deja pedir nada a internet", () => {
    const d = documento(TETRIS);
    expect(d.indexOf("Content-Security-Policy")).toBeLessThan(d.indexOf("let a=1"));
    expect(d).toContain("default-src 'none'");
    expect(/https?:/.test(d)).toBe(false);
    expect(d.match(/<!doctype/gi)).toHaveLength(1);
  });
  it("nombre de archivo limpio", () => {
    expect(nombreArchivo("Tétris: ¡el señor!")).toBe("tetris-el-senor.html");
    expect(nombreArchivo("···")).toBe("lienzo.html");
  });
});

describe("el panel", () => {
  const v = versionesDe([{ rol: "assistant", texto: con(TETRIS) }, { rol: "assistant", texto: con(TETRIS.replace("Tetris", "Tetris 2")) }]);
  const props = { t, versiones: v, indice: 1, alElegir: vi.fn(), alArreglar: vi.fn(), alCerrar: vi.fn() };

  it("corre la versión elegida en un iframe encerrado, y deja volver a la anterior", () => {
    render(<Lienzo {...props} />);
    const marco = screen.getByTitle("Lienzo: Tetris 2");
    expect(marco.getAttribute("sandbox")).toBe(SANDBOX);
    fireEvent.click(screen.getByRole("button", { name: "Versión anterior" }));
    expect(props.alElegir).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole("tab", { name: "Código" }));
    expect(screen.getByTitle("Lienzo: Tetris 2")).toBe(marco);   // la partida sigue
  });
  it("mientras escribe enseña el código y la velocidad, sin ejecutar nada", () => {
    render(<Lienzo {...props} escribiendo={paginaDe(con("<html><body>\n<canvas>", ""))} tokensS={141.3} />);
    expect(screen.getByRole("status").textContent).toBe("Escribiendo · 2 líneas · 141 t/s");
    expect(document.querySelector("iframe")).toBeNull();
  });
  it("un error del programa se ofrece a arreglar; el mensaje de otra ventana se ignora", () => {
    render(<Lienzo {...props} />);
    const avisa = source => act(() => { window.dispatchEvent(new MessageEvent("message", { source, data: { lienzo: "error", texto: "x is not defined" } })); });
    avisa(window);
    expect(screen.queryByRole("alert")).toBeNull();
    avisa(document.querySelector("iframe").contentWindow);
    fireEvent.click(screen.getByRole("button", { name: "Que lo arregle" }));
    expect(props.alArreglar).toHaveBeenCalledWith("x is not defined");
  });
  it("si el programa se va a otra página, se quita", () => {
    render(<Lienzo {...props} />);
    const marco = document.querySelector("iframe");
    fireEvent.load(marco); expect(document.querySelector("iframe")).toBeTruthy();
    fireEvent.load(marco); expect(document.querySelector("iframe")).toBeNull();
  });
});
