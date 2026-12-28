# Los widgets de cada uno

Cada cuenta se hace su dashboard pidiéndoselo a Jarvis en el chat: «hazme un widget con los días que
faltan para el viaje», «cámbiale el título», «quítalo», «ponlo todo en azul». Lo que se hace uno es
**dato suyo, no código de la aplicación**: vive en `/datos-wa/widgets.json` de su backend
(`WIDGETS_FICHERO`), así que ni lo ve ni lo nota nadie más, y un despliegue no lo toca.

| Pieza | Qué hace |
|---|---|
| `backend/widgets.py` | La lógica: crear, cambiar, borrar (recuperable), deshacer, colores, y la guía que lee el modelo |
| Herramientas de Jarvis | `widgets_propios`, `widget_ver`, `widget_guardar`, `widget_borrar`, `widget_recuperar`, `dashboard_colores` |
| `GET /widgets`, `PUT /widgets/{clave}/datos` | Lo que pinta el dashboard y lo que un widget recuerda |
| `src/lib/widgetsPropios.js` | Cómo entran en la configuración y cómo se encierran |
| `WidgetPropio` en `Dashboard.jsx` | El iframe y su conversación con la página |

Se ordenan, se ocultan y se estiran como los demás, desde ⚙. Salen solos en menos de un minuto.

## El encierro

El código lo escribe un modelo que ha podido leer una web, así que se trata como de fuera:

- **Sin nuestro origen** (`sandbox="allow-scripts"`): no ve el token, ni `localStorage`, ni la página.
- **Lee solo lo que declaró** (`lee`), y se lo da la página por mensaje. Una fuente nueva va en
  `FUENTES`, en los dos ficheros: lo comprueba `test_widgets.py`.
- **Datos suyos o internet, nunca las dos cosas.** Lo exige el backend al guardar y otra vez la CSP
  del iframe. Con datos no hay ni una petición fuera; con internet, no hay fuentes.
- **`frame-src 'none'` en `index.html`** le impide irse él a otra página con los datos en la
  dirección. **No lo quites**, y si algún día hace falta un iframe de verdad, di solo ese dominio.
- Tras leer algo ajeno en el mismo turno, solo se escribe un widget si lo pide la persona
  (`_AJENO_SI_LO_PIDES`).

El E2E prueba un widget que intenta sacar la agenda por cada puerta.

## Lo que no hay

- **Mandar en la casa.** Un widget mira los aparatos, pero no los toca: la casa es de todos.
- **Cambiar los widgets de serie.** Se ocultan; para otra versión, uno propio.
