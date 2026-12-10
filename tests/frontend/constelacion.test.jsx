// La constelación: dónde va cada estrella, cuántos pulsos lanza cada enlace y a qué ritmo,
// el halo del calor y la ficha. Y pintada: tocar una estrella abre su ficha con sus
// incidencias, la vigilancia enseña primero lo caído y Esc cierra la ficha antes que la capa.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import {
  alertas, bytes, cajaYCirculo, cajasSeSolapan, colocar, colocarEtiquetas, obstaculosFijos, radioDe,
  colorDe, COLORES, duracion, duracionPulso, estrellasFondo, fichaDe, haloDe,
  porcentaje, pulsosDe, resumenTexto, trazo,
} from "../../src/lib/constelacion";
import Constelacion from "../../src/components/jarvis/Constelacion";

const srv = (maquina, id, extra = {}) => ({
  id: `${maquina}/${id}`, maquina, nombre: id, grupo: "jarvis", estado: "arriba", incidencias: [],
  metricas: { cpu: 0.02, memoria_bytes: 120e6, activo_s: 7200 }, actividad: 0.4, ...extra,
});
const DATOS = {
  ok: true, ts: 1,
  nucleos: [
    { id: "caja", nombre: "caja", estado: "arriba", incidencias: [], actividad: 0.1,
      metricas: { cpu: 0.13, memoria: 0.3, temperatura: 52, red_bps: 650, carga: 1 } },
    { id: "jacobo", nombre: "jacobo", estado: "arriba", incidencias: [], actividad: 0.2,
      metricas: { cpu: 0.16, memoria: 0.7, temperatura: 38, red_bps: 2.5e6, carga: 0.5 } },
  ],
  servicios: [
    srv("caja", "backend"),
    srv("caja", "whatsapp", { estado: "caido", incidencias: ["El contenedor no aparece: parado o borrado"], actividad: 0 }),
    srv("jacobo", "qwen", { nombre: "Qwen · P100", grupo: "ia", temperatura: 74, actividad: 0.9,
      metricas: { cpu: 0.9, gpu_uso: 0.8, gpu_watios: 120, gpu_limite_watios: 125, gpu_temperatura: 74, gpu_memoria: 0.98 } }),
    srv("jacobo", "vision", { estado: "degradado", incidencias: ["Su healthcheck falla"] }),
  ],
  enlaces: [
    { de: "caja", a: "jacobo", tipo: "tunel", estado: "arriba", bps: 2485, latencia_ms: 71, actividad: 0.14 },
    { de: "caja", a: "caja/backend", tipo: "servicio", estado: "arriba", actividad: 0.4 },
    { de: "caja", a: "caja/whatsapp", tipo: "servicio", estado: "caido", actividad: 0 },
    { de: "jacobo", a: "jacobo/qwen", tipo: "servicio", estado: "arriba", actividad: 0.9 },
    { de: "jacobo", a: "jacobo/vision", tipo: "servicio", estado: "degradado", actividad: 0.4 },
  ],
  resumen: { arriba: 2, degradado: 1, caido: 1, dormido: 0, sin_datos: 0 },
};

afterEach(() => cleanup());

describe("constelación: dónde va cada estrella", () => {
  it("caja a la izquierda, jacobo a la derecha, cada servicio junto a su núcleo y dentro del lienzo", () => {
    const pos = colocar(DATOS, 1200, 720);
    expect(pos.caja.x).toBeLessThan(pos.jacobo.x);
    for (const s of DATOS.servicios) {
      const p = pos[s.id];
      expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(1200);
      expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(720);
      const propio = Math.hypot(p.x - pos[s.maquina].x, p.y - pos[s.maquina].y);
      const otro = Math.hypot(p.x - pos[s.maquina === "caja" ? "jacobo" : "caja"].x, p.y - pos.caja.y);
      expect(propio).toBeLessThan(otro);
    }
  });

  it("deja libre el hueco que mira al otro núcleo (por ahí va el túnel)", () => {
    const muchos = { ...DATOS, servicios: Array.from({ length: 15 }, (_, i) => srv("caja", `s${i}`)) };
    const pos = colocar(muchos, 1200, 720);
    for (const s of muchos.servicios) {
      const p = pos[s.id];
      const ang = Math.atan2(p.y - pos.caja.y, p.x - pos.caja.x) * 180 / Math.PI;
      expect(Math.abs(ang)).toBeGreaterThanOrEqual(59.9);
    }
  });

  it("sin datos no revienta", () => {
    expect(colocar(null, 100, 100)).toEqual({});
  });
});

describe("constelación: que nada se pise", () => {
  // Una casa llena: los nombres reales de caja y jacobo, largos y cortos, apretados.
  const CAJA = ["Backend", "Llamada", "Centralita", "SIP", "Música", "WhatsApp", "n8n", "Moodle", "Túnel", "DNS",
    "Proxy", "Cámaras", "Grafana", "Prometheus", "Puente pelis", "airvault", "MariaDB", "disco"];
  const JACOBO = ["Qwen · P100", "Oído", "Oído veloz", "Voz", "Huella", "Vida", "Cerebro", "Taller", "Visión",
    "Frigate", "Jellyfin", "Cartelera", "Radarr", "Sonarr", "Prowlarr", "qBittorrent", "Bazarr", "VPN", "Seerr",
    "FlareSolverr", "Vigía de caja", "Voz · entreno", "Voz · ampliar"];
  const LLENA = {
    ...DATOS,
    servicios: [
      ...CAJA.map((n, i) => srv("caja", `c${i}`, { nombre: n, actividad: (i % 5) / 4 })),
      ...JACOBO.map((n, i) => srv("jacobo", `j${i}`, { nombre: n, grupo: ["ia", "voz", "pelis"][i % 3], actividad: (i % 4) / 3 })),
    ],
  };

  it("ninguna etiqueta se solapa con otra, ni con una estrella, ni con los núcleos o el túnel", () => {
    const pos = colocar(LLENA, 1200, 720);
    const et = colocarEtiquetas(LLENA, pos);
    const ids = Object.keys(et);
    expect(ids).toHaveLength(LLENA.servicios.length);
    for (const a of ids) {
      for (const b of ids) if (a < b) expect(cajasSeSolapan(et[a].caja, et[b].caja), `${a} con ${b}`).toBe(false);
      for (const s of LLENA.servicios) {
        if (s.id !== a) expect(cajaYCirculo(et[a].caja, pos[s.id].x, pos[s.id].y, radioDe(s, false)), `${a} pisa ${s.id}`).toBe(false);
      }
      const fijos = obstaculosFijos(LLENA, pos);
      for (const c of fijos.cajas) expect(cajasSeSolapan(et[a].caja, c), `${a} pisa un texto fijo`).toBe(false);
      for (const c of fijos.circulos) expect(cajaYCirculo(et[a].caja, c.x, c.y, c.r), `${a} pisa un núcleo`).toBe(false);
    }
  });
});

describe("constelación: ritmo, color y calor", () => {
  it("más actividad, más pulsos y más rápidos; en reposo, ninguno", () => {
    expect(pulsosDe(0)).toBe(0);
    expect(pulsosDe(0.2)).toBe(1);
    expect(pulsosDe(0.5)).toBe(2);
    expect(pulsosDe(0.95)).toBe(3);
    expect(duracionPulso(1)).toBeLessThan(duracionPulso(0.1));
    expect(duracionPulso(7)).toBe(duracionPulso(1));
  });

  it("cada estado su color, y lo desconocido sale como sin señal", () => {
    expect(colorDe("caido")).toBe(COLORES.caido);
    expect(colorDe("raro")).toBe(COLORES.sin_datos);
  });

  it("el halo empieza a 45 °C y se pone rojo a 80", () => {
    expect(haloDe(40).fuerza).toBe(0);
    expect(haloDe(null).fuerza).toBe(0);
    expect(haloDe(70).color).toBe(COLORES.degradado);
    expect(haloDe(85).color).toBe(COLORES.caido);
    expect(haloDe(200).fuerza).toBe(1);
  });

  it("el trazo es una curva entre los dos puntos", () => {
    expect(trazo({ x: 0, y: 0 }, { x: 100, y: 0 })).toMatch(/^M0,0 Q50,18 100,0$/);
    expect(trazo(null, { x: 1, y: 1 })).toBe("");
  });

  it("las estrellas del fondo no bailan entre pintadas", () => {
    expect(estrellasFondo(5, 100, 100)).toEqual(estrellasFondo(5, 100, 100));
  });
});

describe("constelación: cómo se dice", () => {
  it("bytes, porcentajes y duraciones en español", () => {
    expect(bytes(512)).toBe("512 B");
    expect(bytes(2.5 * 1024 * 1024)).toBe("2,5 MB");
    expect(bytes(-1)).toBe("—");
    expect(porcentaje(0.734)).toBe("73 %");
    expect(porcentaje(null)).toBe("—");
    expect(duracion(30)).toBe("30 s");
    expect(duracion(7200)).toBe("2 h");
    expect(duracion(3 * 86400)).toBe("3 días");
  });

  it("la ficha de un núcleo y la de la P100 dicen cosas distintas", () => {
    const caja = Object.fromEntries(fichaDe(DATOS.nucleos[0]));
    expect(caja.CPU).toBe("13 %");
    expect(caja.Temperatura).toBe("52 °C");
    const qwen = Object.fromEntries(fichaDe(DATOS.servicios[2]));
    expect(qwen.GPU).toBe("80 %");
    expect(qwen.Potencia).toBe("120 W de 125");
    expect(qwen.CPU).toMatch(/de un núcleo/);
    expect(Object.fromEntries(fichaDe({ ...DATOS.servicios[0], metricas: { cpu: 0.0004 } })).CPU).toBe("<1 % de un núcleo");

    expect(fichaDe(null)).toEqual([]);
  });

  it("resumen y vigilancia: lo caído primero", () => {
    expect(resumenTexto(DATOS.resumen)).toBe("2 en pie · 1 con fallos · 1 caído");
    expect(alertas(DATOS).map(a => a.id)).toEqual(["caja/whatsapp", "jacobo/vision"]);
  });
});

describe("constelación: pintada", () => {
  it("pinta núcleos, estrellas y túnel, y al tocar una estrella abre su ficha", () => {
    render(<Constelacion datosFijos={DATOS} onCerrar={() => {}} />);
    expect(screen.getByRole("button", { name: "caja: En pie" })).toBeTruthy();
    expect(screen.getByText(/TÚNEL · 2,4 KB\/s · 71 ms/)).toBeTruthy();
    expect(screen.getByText("2 en pie · 1 con fallos · 1 caído")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Qwen · P100: En pie" }));
    // La ficha tiene su columna: el lienzo se encoge en vez de quedar debajo.
    expect(document.querySelector(".jc-cuerpo").className).toMatch(/con-ficha/);
    const ficha = document.querySelector(".jc-ficha");
    expect(within(ficha).getByText("120 W de 125")).toBeTruthy();
    expect(within(ficha).getByText("Nada que contar, señor.")).toBeTruthy();
  });

  it("la vigilancia lleva a la ficha de lo caído, y Esc cierra primero la ficha y luego la capa", () => {
    const cerrar = vi.fn();
    render(<Constelacion datosFijos={DATOS} onCerrar={cerrar} />);
    const vigilancia = document.querySelector(".jc-avisos");
    fireEvent.click(within(vigilancia).getByText("whatsapp"));
    expect(within(document.querySelector(".jc-ficha")).getByText(/El contenedor no aparece/)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector(".jc-ficha")).toBeNull();
    expect(cerrar).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(cerrar).toHaveBeenCalledTimes(1);
  });

  it("pide los datos al backend y dice el motivo si no hay", async () => {
    localStorage.setItem("la_token", "t");
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: false, motivo: "Falta PROMETHEUS_URL en el backend" }) }));
    vi.stubGlobal("fetch", fetch);
    render(<Constelacion onCerrar={() => {}} />);
    expect(await screen.findByText("Falta PROMETHEUS_URL en el backend")).toBeTruthy();
    expect(fetch.mock.calls[0][0]).toMatch(/\/jarvis\/constelacion$/);
    vi.unstubAllGlobals();
    localStorage.removeItem("la_token");
  });
});
