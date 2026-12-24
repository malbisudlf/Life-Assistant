// El service worker (public/sw.js) ejecutado con un `self` y un caché de mentira: lo que se
// guarda en /assets/ no se vuelve a preguntar nunca, así que lo que no puede fallar es QUÉ
// se guarda y que lo demás siga yendo a la red.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";

const ORIGEN = "https://app.test";
const FUENTE = readFileSync("public/sw.js", "utf8");

function respuesta(cuerpo, { status = 200, tipo = "application/javascript" } = {}) {
  return {
    cuerpo, status, type: "basic",
    headers: { get: () => tipo },
    clone() { return this; },
    text: async () => cuerpo,
  };
}

function montar(red, { sinCache = false } = {}) {
  const guardado = new Map();
  const cache = {
    match: async (r) => guardado.get(r.url ?? ORIGEN + r),
    put: async (r, res) => { guardado.set(r.url, res); },
    add: async () => {},
    keys: async () => [...guardado.keys()].map((url) => ({ url })),
    delete: async (r) => guardado.delete(r.url),
  };
  const oyentes = {};
  const self = { location: { origin: ORIGEN }, addEventListener: (n, f) => { oyentes[n] = f; } };
  const caches = { open: async () => { if (sinCache) throw new Error("Internal error"); return cache; }, match: async (r) => guardado.get(r.url ?? ORIGEN + r) };
  const fetch = vi.fn(red);
  new Function("self", "caches", "fetch", FUENTE)(self, caches, fetch);
  const pedir = async (ruta, method = "GET") => {
    let promesa = null;
    oyentes.fetch({ request: { url: new URL(ruta, ORIGEN).href, method }, respondWith: (p) => { promesa = p; } });
    const res = promesa && await promesa;
    await new Promise((r) => setTimeout(r, 0));   // el guardado va detrás de la respuesta
    return res;
  };
  return { pedir, fetch, guardado };
}

describe("los trozos de /assets/", () => {
  let red;
  beforeEach(() => { red = async (r) => respuesta(r.url); });

  test("se bajan una vez y luego salen del caché sin tocar la red", async () => {
    const sw = montar(red);
    await sw.pedir("/assets/index-abc.js");
    const res = await sw.pedir("/assets/index-abc.js");
    expect(res.cuerpo).toBe(ORIGEN + "/assets/index-abc.js");
    expect(sw.fetch).toHaveBeenCalledTimes(1);
  });

  test("un trozo que ya no existe o una página HTML no se guardan", async () => {
    const sw = montar(async (r) => (r.url.includes("viejo")
      ? respuesta("no está", { status: 404 })
      : respuesta("<html>", { tipo: "text/html; charset=utf-8" })));
    expect((await sw.pedir("/assets/viejo.js")).status).toBe(404);
    await sw.pedir("/assets/raro.js");
    expect(sw.guardado.size).toBe(0);
  });

  test("con el caché del navegador roto, la app se baja de la red", async () => {
    const sw = montar(red, { sinCache: true });
    expect((await sw.pedir("/assets/index-abc.js")).status).toBe(200);
  });

  test("los de despliegues viejos se van quitando", async () => {
    const sw = montar(red);
    for (let i = 0; i < 65; i++) await sw.pedir(`/assets/t${i}.js`);
    expect(sw.guardado.size).toBe(60);
    expect(sw.guardado.has(ORIGEN + "/assets/t0.js")).toBe(false);
    expect(sw.guardado.has(ORIGEN + "/assets/t64.js")).toBe(true);
  });
});

test("el trozo de React, que no cambia, no se tira por viejo mientras lo pida la portada", async () => {
  const sw = montar(async (r) => (r.url === ORIGEN + "/"
    ? respuesta('<script src="/assets/react-fijo.js">', { tipo: "text/html" }) : respuesta(r.url)));
  await sw.pedir("/assets/react-fijo.js");
  await sw.pedir("/");
  for (let i = 0; i < 65; i++) await sw.pedir(`/assets/t${i}.js`);
  expect(sw.guardado.has(ORIGEN + "/assets/react-fijo.js")).toBe(true);
  expect(sw.guardado.has(ORIGEN + "/assets/t0.js")).toBe(false);
});

describe("lo demás sigue como estaba", () => {
  test("el index.html se pide siempre a la red, y sin red sale el guardado", async () => {
    let hayRed = true;
    const sw = montar(async (r) => { if (!hayRed) throw new TypeError("sin red"); return respuesta(r.url, { tipo: "text/html" }); });
    await sw.pedir("/");
    await sw.pedir("/");
    expect(sw.fetch).toHaveBeenCalledTimes(2);
    hayRed = false;
    expect((await sw.pedir("/")).cuerpo).toBe(ORIGEN + "/");
  });

  test("ni la API ni lo que no es GET pasan por aquí", async () => {
    const sw = montar(async () => respuesta(""));
    expect(await sw.pedir("https://api.test/assets/x")).toBeNull();
    expect(await sw.pedir("/assets/x.js", "POST")).toBeNull();
    expect(sw.fetch).not.toHaveBeenCalled();
  });
});
