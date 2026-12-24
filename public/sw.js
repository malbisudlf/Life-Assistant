// Service worker mínimo para Life Assistant (PWA instalable + shell offline).
// Estrategia: network-first para navegaciones y GET del mismo origen, con caída al
// caché si no hay red. Nunca cachea otras orígenes (la API vive en otro dominio) ni
// peticiones no-GET, para no interferir con el login ni con las llamadas autenticadas.
//
// La excepción es /assets/, que va al revés: primero el caché. Vite pone en el nombre de
// cada trozo la huella de su contenido, así que un nombre que ya se tiene no puede haber
// cambiado, y preguntar por él en cada apertura costaba una vuelta a la red antes de
// empezar a ejecutar nada. El despliegue nuevo entra por `index.html`, que sigue yendo a
// la red y nombra los trozos nuevos.
const CACHE = "la-shell-v2";
// Cada despliegue deja trozos que ya no pide nadie. Se guardan los últimos: unos cuantos
// despliegues, contando todas las pantallas perezosas.
const TROZOS_MAX = 60;

async function trozo(request) {
  // El almacén del navegador puede fallar (Safari lo hace: «Internal error opening backing
  // store»). Aquí el caché va delante, así que ese fallo dejaría la app en blanco: a la red.
  const cache = await caches.open(CACHE).catch(() => null);
  const guardado = await cache?.match(request).catch(() => null);
  if (guardado) return guardado;
  const res = await fetch(request);
  // Solo un 200 que no sea HTML: lo que entre aquí no se vuelve a preguntar, y una página
  // de error guardada con el nombre de un trozo dejaría la app rota hasta borrar el caché.
  if (cache && res.status === 200 && res.type === "basic" && !/text\/html/.test(res.headers.get("content-type") || "")) {
    const copia = res.clone();
    cache.put(request, copia).then(() => podar(cache)).catch(() => { /* sin sitio: se pedirá otra vez */ });
  }
  return res;
}

async function podar(cache) {
  // Los que nombra la portada guardada no se tocan: el de React no cambia entre despliegues,
  // así que siempre es el más viejo, y sin él la app no abre sin red.
  const portada = await (await cache.match("/"))?.clone().text() ?? "";
  const trozos = (await cache.keys()).filter((r) => {
    const ruta = new URL(r.url).pathname;
    return ruta.startsWith("/assets/") && !portada.includes(ruta);
  });
  // `keys()` va en orden de llegada: los primeros son los más viejos.
  await Promise.all(trozos.slice(0, Math.max(0, trozos.length - TROZOS_MAX)).map((r) => cache.delete(r)));
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((c) => c.add("/")));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // no tocar la API ni terceros

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(trozo(request));
    return;
  }

  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(request).then((hit) => hit || caches.match("/"))
      )
  );
});
