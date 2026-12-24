// Las ventanas que se abren encima del dashboard y no se ven al cargarlo. Van todas en un
// trozo aparte, que `Dashboard.jsx` baja en reposo (ver `perezoso` en `src/lib/perezoso.js` y
// «Lo que no se ve al abrir» en docs/FRONTEND.md). Uno solo y no uno por ventana: juntas pesan
// menos que una foto, y así, bajadas una vez, ninguna puede faltar.
export { default as Ajustes } from "./Ajustes";
export { default as VentanaEvento } from "./VentanaEvento";
export { default as VentanaEntrega } from "./VentanaEntrega";
export { default as VentanaStreaming } from "./VentanaStreaming";
export { default as AnalisisSalud } from "./AnalisisSalud";
