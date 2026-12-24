// Pantallas y ventanas que no se ven al abrir el dashboard y por eso no van en el trozo que
// se descarga en cada carga. Es el `lazy` de siempre con tres cosas más:
//
// - `precargar()`, para bajarlas en reposo en vez de al pulsar.
// - Con el trozo ya bajado se pintan EN EL ACTO, dentro del propio toque. Un `lazy` se
//   suspende la primera vez aunque la descarga haya terminado, y eso sería un parpadeo en
//   cada apertura y perder el gesto del usuario, que iOS exige para enfocar un campo.
// - Un fallo no se queda para siempre: `lazy` guarda el suyo hasta recargar, y aquí volver a
//   abrir la ventana vuelve a intentarlo. Lo normal es un despliegue con la pestaña abierta
//   (el trozo viejo ya no está en Vercel) o un momento sin red; `SinCargar` lo dice.
import { createElement, lazy, Suspense, useState } from "react";

// `Espera` y `SinCargar` reciben las mismas props que la ventana (de ahí sale `onCerrar`).
export function perezoso(importar, { Espera, SinCargar }) {
  let listo    = null;
  let enCurso  = null;
  const cargar = () => (enCurso ??= importar().then(
    (componente) => (listo = componente),
    (fallo) => { enCurso = null; throw fallo; },
  ));

  function Perezoso(props) {
    // Se elige una vez por apertura: cambiar de tipo a media vida remontaría la ventana y
    // se perdería lo que se hubiera escrito dentro.
    const [Vista] = useState(() => listo || lazy(() => cargar().then(
      (componente) => ({ default: componente }),
      () => ({ default: SinCargar }),
    )));
    return createElement(Suspense, { fallback: createElement(Espera, props) }, createElement(Vista, props));
  }
  Perezoso.precargar = () => cargar().catch(() => { /* mejor esfuerzo: se reintenta al abrirla */ });
  return Perezoso;
}

// Un `import()` que se puede repetir. Chromium recuerda para siempre que un módulo no llegó: pedir
// otra vez la misma dirección devuelve el mismo fallo sin salir a la red, así que el reintento va
// con otra. La dirección solo la sabe el mensaje del error; si no la trae, se repite tal cual.
export function conReintento(importar, traer = url => import(/* @vite-ignore */ url)) {
  let enCurso = null;
  let url     = "";
  let veces   = 0;
  return () => (enCurso ??= (url ? traer(`${url}?otra=${++veces}`) : importar()).catch(fallo => {
    enCurso = null;
    const dicha = String(fallo?.message || "").match(/https?:\/\/\S+?\.js/)?.[0] || "";
    if (!url && dicha.startsWith(`${window.location.origin}/`)) url = dicha;
    throw fallo;
  }));
}

// Llama a `tarea` cuando el navegador no tenga nada que hacer. Safari no tiene
// `requestIdleCallback`: allí, un rato después. Devuelve cómo cancelarlo.
export function enReposo(tarea, { esperaSafariMs = 1500, limiteMs = 4000 } = {}) {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(tarea, { timeout: limiteMs });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(tarea, esperaSafariMs);
  return () => clearTimeout(id);
}
