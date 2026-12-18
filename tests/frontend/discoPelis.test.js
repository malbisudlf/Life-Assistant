// El panel «Disco de pelis» (src/components/dev/Disco.jsx) y el botón del chat para
// `pelis_limpiar`: lo que se aprueba tiene que verse (los títulos) y solo cuenta lo borrable.
import { describe, test, expect } from "vitest";

import { botonLimpieza, PESTANAS } from "../../src/lib/dev";
import { jarvisEtiquetaAccion } from "../../src/lib/helpers";

const PROPUESTAS = [
  { clave: "peli:1", titulo: "Dune", gb: 58, borrable: true },
  { clave: "peli:2", titulo: "Memento", gb: 8.4, borrable: true },
  { clave: "peli:3:v1", titulo: "Dune (1080p)", gb: 12, borrable: false, a_mano: "/pelis/x" },
  { clave: "peli:4", titulo: "Up", gb: 3, borrable: true },
  { clave: "peli:5", titulo: "Her", gb: 2, borrable: true },
];

describe("botonLimpieza", () => {
  test("sin nada elegido no hay botón", () => {
    expect(botonLimpieza(PROPUESTAS, new Set()).texto).toBe("");
  });

  test("dice los títulos y los GB", () => {
    const b = botonLimpieza(PROPUESTAS, new Set(["peli:1", "peli:2"]));
    expect(b.texto).toBe("Borrar «Dune», «Memento»: 66 GB");
    expect(b.marcadas.map(p => p.clave)).toEqual(["peli:1", "peli:2"]);
  });

  test("lo que va a mano no entra aunque llegue marcado", () => {
    const b = botonLimpieza(PROPUESTAS, new Set(["peli:3:v1", "peli:5"]));
    expect(b.texto).toBe("Borrar «Her»: 2,0 GB");
  });

  test("más de tres títulos se resumen", () => {
    const b = botonLimpieza(PROPUESTAS, new Set(["peli:1", "peli:2", "peli:4", "peli:5"]));
    expect(b.texto).toBe("Borrar «Dune», «Memento», «Up» y 1 más: 71 GB");
  });

  test("tiene su pestaña en la zona dev", () => {
    expect(PESTANAS.find(p => p.id === "disco")?.fase).toBe(1);
  });
});

describe("jarvisEtiquetaAccion: pelis_limpiar", () => {
  test("enseña los títulos que se borran", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "pelis_limpiar",
      argumentos: { claves: ["peli:1", "peli:2"], titulos: ["Dune", " Memento "] },
    })).toBe('Borrar con sus ficheros (no hay papelera): "Dune", "Memento"');
  });

  test("sin títulos no hay botón", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "pelis_limpiar", argumentos: { claves: ["peli:1"] },
    })).toBeNull();
  });
});
