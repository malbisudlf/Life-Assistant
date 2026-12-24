// El backend si nadie dice otra cosa con `VITE_API_URL`. En un fichero propio porque lo leen
// dos sitios: `api.js`, en el navegador, y `vite.config.js`, que lo escribe en el
// `index.html` para abrir la conexión por adelantado. Vite corre en Node, donde
// `import.meta.env` no existe, así que no puede importar `api.js`.
export const API_POR_DEFECTO = "https://api.lifeassistantbackend.bid";
