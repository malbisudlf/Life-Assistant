// La constelación: el mapa de todo el stack con la salud en vivo encima. Lo que importa: que
// cada tarjeta se enganche a su contenedor vivo, que lo que corre sin ficha no se pierda, que
// las zonas no se pisen, que los enlaces salgan de los bordes y que la vigilancia, la ficha y
// Esc lleven donde tienen que llevar.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import {
  ENLACES, SERVICIOS, ZONAS, alertas, ampliar, bytes, colorDe, COLORES, duracion, duracionPulso, encaje,
  enlaceRoto, fichaDe, filtrar, lineaNucleo, lineaServicio, maquetar, porcentaje, resumenTexto, ritmoEnlace,
  trazoFlotante, vecinos,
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
    { id: "jacobo", nombre: "jacobo", estado: "degradado", incidencias: ["CPU a 88 °C"], actividad: 0.2,
      metricas: { cpu: 0.16, memoria: 0.7, temperatura: 88, red_bps: 2.5e6, carga: 0.5 } },
  ],
  servicios: [
    srv("caja", "backend", { nombre: "Backend" }),
    srv("caja", "whatsapp", { nombre: "WhatsApp", estado: "caido", incidencias: ["El contenedor no aparece: parado o borrado"], actividad: 0 }),
    srv("jacobo", "qwen", { nombre: "Qwen · P100", grupo: "ia", actividad: 0.9,
      metricas: { cpu: 0.9, gpu_uso: 0.8, gpu_watios: 120, gpu_limite_watios: 125, gpu_temperatura: 74, gpu_memoria: 0.98 } }),
    srv("jacobo", "gluetun", { nombre: "VPN", grupo: "pelis" }),
  ],
  enlaces: [{ de: "caja", a: "jacobo", tipo: "tunel", estado: "arriba", bps: 2485, latencia_ms: 71, actividad: 0.14 }],
  resumen: { arriba: 3, degradado: 0, caido: 1, dormido: 0, sin_datos: 0 },
};

afterEach(() => cleanup());

const dentro = (n, z) => n.x >= z.x && n.y >= z.y && n.x + n.w <= z.x + z.w && n.y + n.h <= z.y + z.h;
const solapan = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("constelación: el inventario", () => {
  it("cada enlace une dos servicios que existen, y cada servicio vive en una zona que existe", () => {
    const ids = new Set(SERVICIOS.map(s => s.id));
    const zonas = new Set(ZONAS.map(z => z.id));
    expect(ids.size).toBe(SERVICIOS.length);
    for (const s of SERVICIOS) expect(zonas.has(s.zona), s.id).toBe(true);
    for (const e of ENLACES) {
      expect(ids.has(e.de), e.de).toBe(true);
      expect(ids.has(e.a), e.a).toBe(true);
    }
  });

  it("solo lo de caja y jacobo se engancha a un contenedor (Prometheus no ve más)", () => {
    for (const s of SERVICIOS.filter(s => s.c)) expect(["caja", "jacobo"]).toContain(s.zona);
  });

  it("no lleva IPs ni puertos (el repositorio es público)", () => {
    const texto = Object.values(SERVICIOS).flatMap(s => Object.values(s)).join("\n");
    expect(texto).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
    expect(texto).not.toMatch(/:\d{2,5}\b|\bpuertos?\s+\d/i);
  });
});

describe("constelación: la maqueta", () => {
  it("sin datos vivos pinta el inventario entero, sin puntos", () => {
    const m = maquetar(null);
    expect(m.nodos).toHaveLength(SERVICIOS.length);
    expect(m.nodos.every(n => n.vivo === null)).toBe(true);
    expect(m.tunel).toBeNull();
  });

  it("cada tarjeta dentro de su zona, ninguna zona pisa a otra y ninguna tarjeta a otra", () => {
    const m = maquetar(DATOS);
    const z = Object.fromEntries(m.zonas.map(x => [x.id, x]));
    for (const n of m.nodos) expect(dentro(n, z[n.zona]), n.id).toBe(true);
    for (const a of m.zonas) for (const b of m.zonas) if (a.id < b.id) expect(solapan(a, b), `${a.id} con ${b.id}`).toBe(false);
    for (const a of m.nodos) for (const b of m.nodos) if (a.id < b.id) expect(solapan(a, b), `${a.id} con ${b.id}`).toBe(false);
    expect(m.ancho).toBeGreaterThan(0);
    expect(m.alto).toBeGreaterThan(0);
  });

  it("engancha cada tarjeta a su contenedor vivo y añade lo que corre sin ficha", () => {
    const m = maquetar(DATOS);
    expect(m.porId.backend.vivo.estado).toBe("arriba");
    expect(m.porId.wabridge.vivo.estado).toBe("caido");
    expect(m.nodoDeVivo["jacobo/qwen"]).toBe("qwen");
    const vpn = m.porId["jacobo/gluetun"];
    expect(vpn.descubierto).toBe(true);
    expect(vpn.zona).toBe("jacobo");
    expect(vpn.capas).toEqual(["homelab"]);
    expect(m.tunel.bps).toBe(2485);
  });

  it("una zona que crece empuja hacia abajo la que tiene debajo", () => {
    const muchos = { ...DATOS, servicios: Array.from({ length: 30 }, (_, i) => srv("caja", `extra${i}`)) };
    const a = maquetar(null), b = maquetar(muchos);
    const y = (m, id) => m.zonas.find(z => z.id === id).y;
    expect(y(b, "disp")).toBeGreaterThan(y(a, "disp"));
    expect(y(b, "green")).toBe(y(a, "green"));
  });
});

describe("constelación: trazos y vista", () => {
  it("un enlace sale del borde de una tarjeta y entra por el de la otra", () => {
    const a = { x: 0, y: 0, w: 100, h: 50 }, b = { x: 300, y: 0, w: 100, h: 50 };
    const { d, mx, my } = trazoFlotante(a, b);
    expect(d.startsWith("M100,25 ")).toBe(true);
    expect(d.endsWith(" 300,25")).toBe(true);
    expect(mx).toBe(200);
    expect(my).toBe(25);
    expect(trazoFlotante(null, b).d).toBe("");
  });

  it("los críticos siempre laten; los demás, según su actividad; lo caído no fluye", () => {
    const quieto = { vivo: { actividad: 0 } }, vivo = { vivo: { actividad: 1 } };
    expect(ritmoEnlace({ vivo: true }, quieto, quieto)).toBe(1.2);
    expect(ritmoEnlace({}, quieto, quieto)).toBeNull();
    expect(ritmoEnlace({}, quieto, vivo)).toBeLessThan(ritmoEnlace({}, quieto, { vivo: { actividad: 0.2 } }));
    expect(enlaceRoto({ vivo: { estado: "caido" } }, null)).toBe(true);
    expect(enlaceRoto(quieto, null)).toBe(false);
  });

  it("vecinos y filtro", () => {
    expect([...vecinos([{ de: "a", a: "b" }, { de: "c", a: "a" }, { de: "x", a: "y" }], "a")].sort()).toEqual(["a", "b", "c"]);
    const nodos = [{ id: "q", nombre: "Qwen", tech: "P100", desc: "", capas: ["ia"] }, { id: "j", nombre: "Jellyfin", tech: "", desc: "", capas: ["homelab"] }];
    expect([...filtrar(nodos, new Set(["ia", "homelab"]), "p100")]).toEqual(["q"]);
    expect([...filtrar(nodos, new Set(["homelab"]), "")]).toEqual(["j"]);
  });

  it("encaja el lienzo en la vista y amplía alrededor del punto", () => {
    const v = encaje(1000, 500, 1080, 580);
    expect(v.k).toBe(1);
    expect(v.x).toBe(40);
    expect(encaje(1000, 500, 0, 0)).toEqual({ x: 0, y: 0, k: 0.5 });
    const z = ampliar({ x: 0, y: 0, k: 1 }, 2, 100, 100);
    expect(z).toEqual({ k: 2, x: -100, y: -100 });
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
    expect(duracionPulso(1)).toBeLessThan(duracionPulso(0.1));
    expect(colorDe("raro")).toBe(COLORES.sin_datos);
  });

  it("la cabecera de una máquina y la línea de una tarjeta", () => {
    expect(lineaNucleo(DATOS.nucleos[0])).toBe("CPU 13 % · 52 °C · mem 30 %");
    expect(lineaServicio(DATOS.servicios[0])).toBe("2 % · 114 MB");
    expect(lineaServicio(DATOS.servicios[2])).toBe("GPU 80 %");
    expect(lineaServicio(DATOS.servicios[1])).toBe("Caído");
  });

  it("la ficha de una máquina y la de la P100 dicen cosas distintas", () => {
    const caja = Object.fromEntries(fichaDe(DATOS.nucleos[0]));
    expect(caja.CPU).toBe("13 %");
    expect(caja.Temperatura).toBe("52 °C");
    const qwen = Object.fromEntries(fichaDe(DATOS.servicios[2]));
    expect(qwen.GPU).toBe("80 %");
    expect(qwen.Potencia).toBe("120 W de 125");
    expect(qwen.CPU).toMatch(/de un núcleo/);
    expect(fichaDe(null)).toEqual([]);
  });

  it("resumen y vigilancia: lo caído primero, con la tarjeta o la máquina que se elige", () => {
    expect(resumenTexto(DATOS.resumen)).toBe("3 en pie · 1 caído");
    const m = maquetar(DATOS);
    expect(alertas(DATOS, m.nodoDeVivo).map(a => a.elegir)).toEqual(["wabridge", "nucleo:jacobo"]);
  });
});

describe("constelación: pintada", () => {
  it("pinta el mapa con la salud encima y al tocar una tarjeta abre su ficha", () => {
    render(<Constelacion datosFijos={DATOS} onCerrar={() => {}} />);
    expect(screen.getByRole("button", { name: "caja: En pie" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Vercel" })).toBeTruthy();
    expect(screen.getByText(/TÚNEL · 2,4 KB\/s · 71 ms/)).toBeTruthy();
    expect(screen.getByText("3 en pie · 1 caído")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Qwen · P100: En pie" }));
    const ficha = document.querySelector(".mc-ficha");
    expect(within(ficha).getByText("120 W de 125")).toBeTruthy();
    expect(within(ficha).getByText("Nada que contar, señor.")).toBeTruthy();
    expect(within(ficha).getByText(/Le llaman/)).toBeTruthy();
  });

  it("la vigilancia lleva a la ficha de lo caído, y Esc cierra primero la ficha y luego la capa", () => {
    const cerrar = vi.fn();
    render(<Constelacion datosFijos={DATOS} onCerrar={cerrar} />);
    const vigilancia = document.querySelector(".mc-avisos");
    fireEvent.click(within(vigilancia).getByText("WhatsApp"));
    expect(within(document.querySelector(".mc-ficha")).getByText(/El contenedor no aparece/)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector(".mc-ficha")).toBeNull();
    expect(cerrar).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(cerrar).toHaveBeenCalledTimes(1);
  });

  it("una capa apagada atenúa lo suyo", () => {
    render(<Constelacion datosFijos={DATOS} onCerrar={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Modelos de IA/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Jarvis$/ }));
    fireEvent.click(screen.getByRole("button", { name: /Life Assistant/ }));
    expect(screen.getByRole("button", { name: "Fish Audio" }).className).toMatch(/apagado/);
    expect(screen.getByRole("button", { name: "Jellyfin" }).className).not.toMatch(/apagado/);
  });

  it("sin datos vivos pinta el mapa igual y dice el motivo", async () => {
    localStorage.setItem("la_token", "t");
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: false, motivo: "Falta PROMETHEUS_URL en el backend" }) }));
    vi.stubGlobal("fetch", fetch);
    render(<Constelacion onCerrar={() => {}} />);
    expect(await screen.findByText("Falta PROMETHEUS_URL en el backend")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Backend" })).toBeTruthy();
    expect(fetch.mock.calls[0][0]).toMatch(/\/jarvis\/constelacion$/);
    vi.unstubAllGlobals();
    localStorage.removeItem("la_token");
  });
});
