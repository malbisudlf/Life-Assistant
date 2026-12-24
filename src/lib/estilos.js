// Constantes de presentación que usan a la vez `Dashboard.jsx` y las ventanas que se cargan
// aparte (`src/components/ventanas/`). Las que solo usa uno viven con él.

// Muestra mínima por grupo en la ventana larga. Muy por encima del 3 que usan las
// conclusiones del día a día, justamente porque aquí sí hay datos de sobra.
export const HEALTH_MIN_MUESTRA_PATRONES = 10;

// Explicación de cada fase del sueño (tooltip del widget).
export const STAGE_TIPS = {
  deep: { label: "Sueño profundo (N3)", color: "#4a72b0", tip: "Restaura el cuerpo, consolida la memoria muscular y libera hormona del crecimiento. Es el más reparador. Óptimo: 13–23% del total (≈1–2h en 8h de sueño). Disminuye con la edad." },
  rem:  { label: "Sueño REM", color: "#8b68c4", tip: "Procesa emociones, consolida recuerdos y favorece la creatividad. Los sueños ocurren aquí. Óptimo: 20–25% del total (≈1.5–2h en 8h). Se acumula en la segunda mitad de la noche." },
  core: { label: "Sueño ligero (N1/N2)", color: "#4f8fa3", tip: "Fase de transición y procesamiento de información. Ocupa la mayor parte del sueño. Normal: 50–60% del total. Necesario para consolidar el ciclo de sueño." },
  awake:{ label: "Tiempo despierto", color: "var(--muted)", tip: "Microdespertares durante la noche. Normal: 10–30 min. Más de 45 min puede indicar apnea, estrés o mala higiene del sueño." },
};

// Color de cada tramo de `tramo()` (0 = mejor … 3 = peor). Los cortes viven en helpers
// (TRAMOS_*); aquí solo el color, para que ningún widget vuelva a llevar su copia de
// 85/70/55. Los dos primeros coinciden hoy (--green es #6aaa82): en los widgets
// siempre ha sido así, y el mapa del año los separa con la opacidad (OPACIDAD_TRAMO_MAPA,
// en `ventanas/AnioEnCuadritos.jsx`).
export const COLOR_TRAMO = ["var(--green)", "#6aaa82", "var(--accent)", "#d4645a"];

// Los campos de texto de formularios y ventanas.
export const INPUT_STYLE = { padding: "9px 12px", background: "var(--surface2)", border: "0.5px solid var(--border2)", borderRadius: 8, color: "var(--text)", fontSize: 13, fontFamily: "'DM Sans', sans-serif", width: "100%" };
