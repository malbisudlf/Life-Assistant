import { describe, test, expect, vi, afterEach } from "vitest";
import {
  isoHoy,
  isToday, isFuture, isPast, isActive, daysUntil, formatTime, formatUpcomingTime,
  urgencyColor, formatShortDate, isoToDdMmYyyy, formatLogTime,
  hoursToHM, sleepScore, sleepBreakdown, sleepHours, calcRecoveryMod, findMetric,
  weatherFromCode, weekdayShort,
  seriesTrend, trendDirection, bedtimeHrvInsight, pairByDate, splitCompare,
  healthConclusions, healthOverall, healthCorrelations, healthCoverageDays,
  wellnessBreakdown, scoreFromBreakdown, wellnessHistory,
  baselinePersonal, wellnessBaselines,
  mantenimientoEstimado, KCAL_POR_KG,
  metricasMuertas, METRICAS_DEL_DESGLOSE, METRICA_MUERTA_DIAS,
  METRICA_MUERTA_DIAS_TRAS_CAMBIO, fechaCambioSugerida,
  mediaReciente, refHrv, HRV_SUAVIZADO_DIAS,
  relojPuesto, relojCobertura, relojRachaSinReloj,
  formatMoney, clothingTotals, hostStreaming,
  jarvisHistorial, jarvisEtiquetaAccion, jarvisMotivoError, JARVIS_MAX_HISTORIAL, JARVIS_MAX_TURNO,
  colorTipoEvento, COLORES_TIPO_EVENTO,
  elegirVozEspanola, textoHablable, esFinDeLlamada,
  esConfirmacionHablada, esNegacionHablada,
  formatoEuros, formatoPorcentaje, formatoRentabilidad, mezclaCartera, variacionCartera,
  alarmaEnPalabras, alarmaEstadoTexto, alarmaSonando, alarmaRepeticionTexto, alarmaDormirDiaTexto,
  alarmaCuandoTexto, revisionDeUrl,
  repartoPatrimonio, rescateNotaDeVoz,
  RANGOS_CARTERA, rangosDisponibles, recortarSerie, repartoRango, mayorCaida, distanciaMaximo,
  tramosRelleno, escalaGrafica,
  textoErrorMicro, permisoNotificaciones,
} from "../../src/lib/helpers";
import {
  tramo, TRAMOS_SUENO, TRAMOS_BIENESTAR, TRAMOS_PASOS,
  refRecuperacion, SUENO_REF_DIAS, sleepHistory, desgloseNoche,
  rejillaCalendario, estadoCelda, fechaLargaCorta, fechaDiaMes,
  racha, rachaSueno, rachaPasos, RACHA_HUECO_MAX,
  valorDelDia, filasDeLaSemana, mediaDeLaSemana, cambioSemanal, desgloseMedible,
  BIENESTAR_SEMANA_DIAS, CAMBIO_SEMANAL_HOLGURA,
} from "../../src/lib/helpers";

afterEach(() => {
  vi.useRealTimers();
});

describe("helpers de fecha", () => {
  test("isToday / isFuture / isPast", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-05T12:00:00"));
    expect(isToday("2026-07-05T09:00:00")).toBe(true);
    expect(isToday("2026-07-06T09:00:00")).toBe(false);
    expect(isFuture("2026-07-05T13:00:00")).toBe(true);
    expect(isFuture("2026-07-05T11:00:00")).toBe(false);
    expect(isPast("2026-07-05T11:00:00")).toBe(true);
    expect(isPast("2026-07-05T13:00:00")).toBe(false);
  });

  test("isActive detecta un evento en curso", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-05T12:00:00"));
    expect(isActive("2026-07-05T11:00:00", "2026-07-05T13:00:00")).toBe(true);
    expect(isActive("2026-07-05T13:00:00", "2026-07-05T14:00:00")).toBe(false);
    expect(isActive("2026-07-05T09:00:00", "2026-07-05T10:00:00")).toBe(false);
  });

  test("daysUntil redondea hacia arriba", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-05T12:00:00"));
    expect(daysUntil("2026-07-06T12:00:00")).toBe(1);
    expect(daysUntil("2026-07-06T13:00:00")).toBe(2); // 1 día y 1 hora → 2
    expect(daysUntil("2026-07-05T13:00:00")).toBe(1);
  });

  test("formatTime da HH:MM en hora local", () => {
    expect(formatTime("2026-07-05T09:05:00")).toBe("09:05");
    expect(formatTime("2026-07-05T23:59:00")).toBe("23:59");
  });

  test("formatUpcomingTime: hoy, mañana y día de la semana", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-05T08:00:00")); // domingo
    expect(formatUpcomingTime("2026-07-05T10:30:00")).toBe("10:30");
    expect(formatUpcomingTime("2026-07-06T10:30:00")).toBe("Mañana 10:30");
    expect(formatUpcomingTime("2026-07-08T10:30:00")).toBe("Mié 10:30");
  });

  test("urgencyColor por proximidad", () => {
    expect(urgencyColor(1)).toBe("#d4645a");
    expect(urgencyColor(3)).toBe("#d4645a");
    expect(urgencyColor(5)).toBe("#c8a45a");
    expect(urgencyColor(10)).toBe("#6aaa82");
  });

  test("formatShortDate e isoToDdMmYyyy", () => {
    expect(formatShortDate("2026-07-05")).toBe("5 jul");
    expect(formatShortDate("")).toBe("");
    expect(isoToDdMmYyyy("2026-07-05")).toBe("05/07/2026");
    expect(isoToDdMmYyyy("")).toBe("");
  });

  test("formatShortDate: una fecha sin forma YYYY-MM-DD no revienta", () => {
    // Una fuente externa (p.ej. Indexa Capital) puede mandar una fecha que no encaje en
    // el formato esperado: antes esto tiraba toda la página abajo (MONTHS_ES[m-1] salía
    // undefined y .slice petaba sin ErrorBoundary que lo parara).
    expect(formatShortDate("2026")).toBe("—");
    expect(formatShortDate("1755730800")).toBe("—");
    expect(formatShortDate("2026-13-05")).toBe("—");
  });

  test("formatLogTime: lo de hoy solo lleva la hora", () => {
    const ahora = new Date(2026, 7, 2, 18, 0, 0);
    expect(formatLogTime(new Date(2026, 7, 2, 9, 5, 30).toISOString(), ahora)).toBe("09:05:30");
    // De otro día hace falta saber cuál, si no todas las entradas parecen de hoy.
    expect(formatLogTime(new Date(2026, 6, 30, 9, 5, 30).toISOString(), ahora)).toBe("30 jul 09:05:30");
  });

  test("formatLogTime aguanta lo que no es una fecha", () => {
    expect(formatLogTime("")).toBe("");
    expect(formatLogTime(null)).toBe("");
    expect(formatLogTime("no soy una fecha")).toBe("");
  });
});

describe("helpers de salud", () => {
  test("hoursToHM formatea horas decimales", () => {
    expect(hoursToHM(8)).toBe("8h");
    expect(hoursToHM(7.5)).toBe("7h 30m");
    expect(hoursToHM(0.25)).toBe("0h 15m");
    expect(hoursToHM(null)).toBe("—");
    expect(hoursToHM(NaN)).toBe("—");
  });

  test("hoursToHM lleva el acarreo: nunca «60m»", () => {
    // Truncar las horas antes de redondear los minutos dejaba «7h 60m» en los últimos
    // 30 s de cada hora, y las medias de sueño caen ahí de vez en cuando.
    expect(hoursToHM(7.995)).toBe("8h");
    expect(hoursToHM(6.999)).toBe("7h");
    expect(hoursToHM(7.99)).toBe("7h 59m");
  });

  test("sleepScore: null si no hay sueño suficiente", () => {
    expect(sleepScore(null)).toBeNull();
    expect(sleepScore(0)).toBeNull();
    expect(sleepScore(0.4)).toBeNull();
  });

  test("sleepScore: noche perfecta llega al máximo", () => {
    // 8h, 18% profundo, 22% REM, 0 despierto, acostado a las 23h
    const score = sleepScore(8, 1.44, 1.76, 0, "23:00");
    expect(score).toBe(100);
  });

  test("sleepScore: cap por duración", () => {
    // 7h no puede superar 68 aunque las fases sean perfectas
    const score = sleepScore(7, 1.26, 1.54, 0, "23:00");
    expect(score).toBeLessThanOrEqual(68);
    // 6h queda capado a 52
    const short = sleepScore(6, 1.08, 1.32, 0, "23:00");
    expect(short).toBeLessThanOrEqual(52);
  });

  test("sleepScore: penaliza acostarse tarde", () => {
    const early = sleepScore(8, 1.44, 1.76, 0, "23:00");
    const late  = sleepScore(8, 1.44, 1.76, 0, "03:00");
    expect(late).toBeLessThan(early);
    expect(early - late).toBe(15);
  });

  test("sleepScore: nunca es negativo y aplica recoveryMod", () => {
    const bad = sleepScore(1, 0, 0, 0.5, "04:00", -20);
    expect(bad).toBeGreaterThanOrEqual(0);
    const base = sleepScore(8, 1.44, 1.76, 0, "22:00", 0);
    const modded = sleepScore(8, 1.44, 1.76, 0, "22:00", -10);
    expect(base - modded).toBe(10);
  });

  // El tooltip del widget de sueño llegó a tener su propia copia de los umbrales y se
  // le coló otra vez el bug histórico del `h >= 1`: enseñaba -10 pts por acostarse a
  // las 22:00 que la puntuación real nunca aplicaba. Ahora ambos salen del desglose.
  test("sleepBreakdown: acostarse antes de medianoche no genera fila de penalización", () => {
    for (const hora of ["21:30", "22:00", "23:45"]) {
      const filas = sleepBreakdown(8, 1.44, 1.76, 0, hora).filas;
      expect(filas.find(f => f.label === "Hora de acostarse")).toBeUndefined();
    }
    // A partir de medianoche sí penaliza, y con el peso que documenta sleepScore
    expect(sleepBreakdown(8, 1.44, 1.76, 0, "00:30").filas.at(-1)).toMatchObject({ label: "Hora de acostarse", pts: -5 });
    expect(sleepBreakdown(8, 1.44, 1.76, 0, "01:15").filas.at(-1)).toMatchObject({ label: "Hora de acostarse", pts: -10 });
    expect(sleepBreakdown(8, 1.44, 1.76, 0, "03:00").filas.at(-1)).toMatchObject({ label: "Hora de acostarse", pts: -15 });
  });

  test("sleepBreakdown: las filas suman exactamente el score (sin cap ni recoveryMod)", () => {
    const casos = [
      [8,   1.44, 1.76, 0,    "23:00"],
      [8.5, 0.9,  2.2,  0.4,  "01:00"],
      [9,   1.2,  1.5,  1.1,  "22:15"],
    ];
    for (const c of casos) {
      const { filas } = sleepBreakdown(...c);
      const suma = filas.reduce((s, f) => s + f.pts, 0);
      expect(sleepScore(...c)).toBe(suma);
    }
  });

  test("sleepBreakdown: null cuando no hay noche que puntuar", () => {
    expect(sleepBreakdown(null)).toBeNull();
    expect(sleepBreakdown(0.4)).toBeNull();
  });

  test("sleepHours: valor guardado, si no asleep, si no suma de fases", () => {
    expect(sleepHours({ value: 7.5 })).toBe(7.5);
    expect(sleepHours({ value: 0, extra: { asleep: 6.2 } })).toBe(6.2);
    expect(sleepHours({ value: 0, extra: { deep: 1, rem: 1.5, core: 4, light: 0.5 } })).toBe(7);
    expect(sleepHours(null)).toBe(0);
  });

  test("calcRecoveryMod: sin datos no penaliza", () => {
    expect(calcRecoveryMod(null, null, null, 0, 0, 0)).toBe(0);
    expect(calcRecoveryMod(50, 60, 15, 50, 60, 15)).toBe(0);
  });

  test("calcRecoveryMod: penalización máxima -20", () => {
    // HRV -30%, FC reposo +20%, respiración +20%
    expect(calcRecoveryMod(35, 72, 18, 50, 60, 15)).toBe(-20);
  });

  test("calcRecoveryMod: tramos intermedios", () => {
    expect(calcRecoveryMod(45, null, null, 50, 0, 0)).toBe(-3);  // HRV -10%
    expect(calcRecoveryMod(null, 64, null, 0, 60, 0)).toBe(-3);  // RHR +6.7%
    expect(calcRecoveryMod(null, null, 16.7, 0, 0, 15)).toBe(-3); // resp +11.3%
  });

  test("findMetric devuelve la primera métrica con datos", () => {
    const metrics = { step_count: [], steps: [{ date: "2026-07-05", value: 100 }] };
    expect(findMetric(metrics, "step_count", "steps")).toEqual([{ date: "2026-07-05", value: 100 }]);
    expect(findMetric(metrics, "no_existe")).toEqual([]);
    expect(findMetric(null, "steps")).toEqual([]);
  });

  test("findMetric fusiona los alias por fecha: un día suelto de uno no tapa meses del otro", () => {
    // Health Auto Export escribe `apple_exercise_time` y el Atajo `exercise_time`. Antes
    // ganaba el primero que tuviera filas y el histórico del otro se descartaba entero.
    const metrics = {
      apple_exercise_time: [{ date: "2026-07-05", value: 40 }],
      exercise_time: [
        { date: "2026-07-03", value: 20 },
        { date: "2026-07-04", value: 25 },
        { date: "2026-07-05", value: 10 },
      ],
    };
    expect(findMetric(metrics, "apple_exercise_time", "exercise_time")).toEqual([
      { date: "2026-07-03", value: 20 },
      { date: "2026-07-04", value: 25 },
      // El mismo día en los dos: gana el primero de la lista, como `_filas_por_alias`.
      { date: "2026-07-05", value: 40 },
    ]);
  });

  test("findMetric con un solo alias con filas devuelve esa serie tal cual", () => {
    // La misma referencia: los memos que dependen de ella no se rehacen por nada.
    const serie = [{ date: "2026-07-05", value: 100 }];
    expect(findMetric({ steps: serie }, "step_count", "steps")).toBe(serie);
  });

  test("weatherFromCode traduce códigos WMO y cae en un default", () => {
    expect(weatherFromCode(0)).toEqual({ emoji: "☀️", label: "Despejado" });
    expect(weatherFromCode(3)).toEqual({ emoji: "☁️", label: "Nublado" });
    expect(weatherFromCode(95)).toEqual({ emoji: "⛈️", label: "Tormenta" });
    expect(weatherFromCode(1234)).toEqual({ emoji: "🌡️", label: "—" });
  });

  test("weekdayShort da el día corto en español y '' si es inválido", () => {
    expect(weekdayShort("2026-07-23")).toBe("Jue");
    expect(weekdayShort("no-es-fecha")).toBe("");
  });
});

describe("helpers de tendencias de salud", () => {
  test("seriesTrend calcula medias corta/larga y delta%", () => {
    // 30 valores: primeros 23 a 40, últimos 7 a 50 → media 7d=50, media 30d≈42.33
    const data = [];
    for (let i = 0; i < 23; i++) data.push({ date: `d${i}`, value: 40 });
    for (let i = 0; i < 7; i++)  data.push({ date: `e${i}`, value: 50 });
    const t = seriesTrend(data, 7, 30);
    expect(t.avgShort).toBe(50);
    expect(t.avgLong).toBeCloseTo(42.33, 1);
    expect(t.deltaPct).toBeGreaterThan(0);
    expect(t.latest).toBe(50);
    expect(t.n).toBe(30);
  });

  test("seriesTrend mide por fecha real, no por número de registros", () => {
    // Un mes sin llevar el reloj deja la serie agujereada: `slice(-30)` alcanzaba
    // hasta junio y la "media de 30 días" acababa comparando julio contra junio.
    const data = [
      ...Array.from({ length: 23 }, (_, i) => ({ date: `2026-06-${String(i + 1).padStart(2, "0")}`, value: 40 })),
      ...Array.from({ length: 7 },  (_, i) => ({ date: `2026-07-${String(i + 25).padStart(2, "0")}`, value: 50 })),
    ];
    const t = seriesTrend(data, 7, 30, { hoy: "2026-07-31" });
    expect(t.nCorto).toBe(7);
    expect(t.nLargo).toBe(7);      // junio queda fuera de los 30 días reales
    expect(t.avgLong).toBe(50);
    expect(t.deltaPct).toBe(0);    // antes salía un +18% que no existía
  });

  test("seriesTrend no inventa tendencia si no hay nada reciente", () => {
    const vieja = [{ date: "2026-06-01", value: 40 }, { date: "2026-06-02", value: 60 }];
    expect(seriesTrend(vieja, 7, 30, { hoy: "2026-08-16" })).toBe(null);
  });

  test("seriesTrend ignora valores nulos y devuelve null sin datos", () => {
    expect(seriesTrend([])).toBe(null);
    expect(seriesTrend([{ value: null }, { value: undefined }])).toBe(null);
    expect(seriesTrend(null)).toBe(null);
    const t = seriesTrend([{ value: 10 }, { value: null }, { value: 20 }], 2, 2);
    expect(t.avgShort).toBe(15); // solo cuenta 10 y 20
  });

  test("trendDirection valora según si más es mejor y el umbral", () => {
    expect(trendDirection(1, true)).toEqual({ arrow: "→", tone: "estable" });   // < umbral
    expect(trendDirection(10, true)).toEqual({ arrow: "↑", tone: "bien" });      // sube y sube=bien
    expect(trendDirection(10, false)).toEqual({ arrow: "↑", tone: "mal" });      // sube pero menos=mejor
    expect(trendDirection(-10, false)).toEqual({ arrow: "↓", tone: "bien" });    // baja y menos=mejor
    expect(trendDirection(-10, true)).toEqual({ arrow: "↓", tone: "mal" });
    expect(trendDirection(null, true)).toEqual({ arrow: "→", tone: "estable" });
  });

  test("bedtimeHrvInsight compara HRV según hora de acostarse", () => {
    const sleep = [
      { date: "2026-07-01", extra: { sleep_start: "23:30" } }, // temprano
      { date: "2026-07-02", extra: { sleep_start: "22:45" } }, // temprano
      { date: "2026-07-03", extra: { sleep_start: "00:20" } }, // temprano (antes de la 01)
      { date: "2026-07-04", extra: { sleep_start: "01:40" } }, // tarde
      { date: "2026-07-05", extra: { sleep_start: "02:10" } }, // tarde
      { date: "2026-07-06", extra: { sleep_start: "03:00" } }, // tarde
    ];
    const hrv = [
      { date: "2026-07-01", value: 60 },
      { date: "2026-07-02", value: 62 },
      { date: "2026-07-03", value: 58 },
      { date: "2026-07-04", value: 50 },
      { date: "2026-07-05", value: 48 },
      { date: "2026-07-06", value: 52 },
    ];
    const r = bedtimeHrvInsight(sleep, hrv);
    expect(r.earlyN).toBe(3);
    expect(r.lateN).toBe(3);
    expect(r.avgEarly).toBeCloseTo(60, 5);
    expect(r.avgLate).toBeCloseTo(50, 5);
    expect(r.deltaPct).toBeCloseTo(20, 5); // HRV 20% mayor acostándose temprano
  });

  test("bedtimeHrvInsight devuelve null sin muestras suficientes o excluidas", () => {
    expect(bedtimeHrvInsight([], [])).toBe(null);
    const sleep = [
      { date: "d1", extra: { sleep_start: "23:00", excluded: true } },
      { date: "d2", extra: { sleep_start: "23:00" } },
    ];
    const hrv = [{ date: "d1", value: 60 }, { date: "d2", value: 60 }];
    expect(bedtimeHrvInsight(sleep, hrv)).toBe(null); // solo 1 noche válida
  });
});

describe("motor de conclusiones de salud", () => {
  // Genera una serie de N días con un valor constante (o función por índice).
  const serie = (n, v) => Array.from({ length: n }, (_, i) => ({
    date: `2026-06-${String(i + 1).padStart(2, "0")}`,
    value: typeof v === "function" ? v(i) : v,
  }));

  // Las ventanas van por fecha real, así que `now` tiene que caer donde caen los datos:
  // una serie de hace dos meses NO es "los últimos 7 días" y ya no se cuenta como tal.
  const AHORA = new Date("2026-07-07T12:00:00");
  const julio = (n, v) => Array.from({ length: n }, (_, i) => ({
    date: `2026-07-${String(i + 1).padStart(2, "0")}`,
    value: typeof v === "function" ? v(i) : v,
  }));

  test("HRV cayendo genera una conclusión roja de fatiga", () => {
    // 23 días a 60ms y 7 a 45ms → media 7d muy por debajo de la de 30d
    const hrv = [...serie(23, 60), ...julio(7, 45)];
    const c = healthConclusions({ heart_rate_variability: hrv }, AHORA);
    const rec = c.find(x => x.domain === "Recuperación" && x.tone === "bad");
    expect(rec).toBeTruthy();
    expect(rec.text).toMatch(/HRV/);
  });

  test("sueño corto es conclusión roja; sueño bueno es verde", () => {
    const ahora = new Date("2026-06-07T12:00:00");
    const corto = healthConclusions({ sleep_analysis: serie(7, 5.5) }, ahora);
    expect(corto.find(x => x.domain === "Sueño").tone).toBe("bad");
    const bueno = healthConclusions({ sleep_analysis: serie(7, 8) }, ahora);
    expect(bueno.find(x => x.domain === "Sueño").tone).toBe("good");
  });

  test("una serie vieja no se cuenta como 'las últimas 7 noches'", () => {
    // El bug del correo, un piso más arriba: `slice(-7)` daba las últimas 7 MEDIDAS,
    // aunque fueran de hace dos meses, y la frase las presentaba como de esta semana.
    const c = healthConclusions({ sleep_analysis: serie(7, 5.5) }, new Date("2026-08-16T12:00:00"));
    expect(c.find(x => x.domain === "Sueño")).toBeUndefined();
  });

  test("con pocas noches medidas se dice sobre qué se apoya, sin afirmar tendencia", () => {
    const c = healthConclusions({
      heart_rate_variability: [
        ...serie(20, 60),                                   // junio, fuera de ventana
        { date: "2026-07-06", value: 40 }, { date: "2026-07-07", value: 42 },
      ],
    }, AHORA);
    const rec = c.find(x => x.domain === "Recuperación");
    expect(rec.text).toMatch(/2 noches medidas/);
    expect(rec.text).toMatch(/sin base para hablar de tendencia/);
    expect(rec.tone).toBe("info");
  });

  test("cuenta entrenamientos de los últimos 7 días según 'now'", () => {
    const now = new Date("2026-06-10T12:00:00");
    const work = [
      { date: "2026-06-09", extra: { workouts: [{}, {}] } }, // dentro
      { date: "2026-06-01", extra: { workouts: [{}] } },     // fuera (>7d)
    ];
    const c = healthConclusions({ workouts: work }, now);
    const w = c.find(x => x.domain === "Entrenamiento");
    expect(w.text).toMatch(/^2 entrenamientos/);
  });

  test("«últimos 7 días» son 7 contando hoy, no 8", () => {
    // El corte en hoy−7 inclusive metía un octavo día, y con él el objetivo semanal de
    // cuatro entrenos se daba por cumplido con dos que eran de la semana anterior.
    const now = new Date("2026-09-27T12:00:00");
    const work = [
      { date: "2026-09-20", extra: { workouts: [{}, {}] } }, // hoy−7: fuera
      { date: "2026-09-21", extra: { workouts: [{}] } },     // hoy−6: dentro
      { date: "2026-09-25", extra: { workouts: [{}] } },
    ];
    const w = healthConclusions({ workouts: work }, now).find(x => x.domain === "Entrenamiento");
    expect(w.text).toMatch(/^2 entrenamientos/);
    expect(w.tone).toBe("info");
  });

  test("el peso se compara con una pesada de una semana ANTES de la última, no de hoy", () => {
    // Sin pesarse esta semana, la última pesada ya quedaba antes del corte contado desde
    // hoy y se comparaba consigo misma: «estable» con 2,4 kg de diferencia.
    const now = new Date("2026-09-27T12:00:00");
    const weight_body_mass = [
      { date: "2026-09-05", value: 70 },
      { date: "2026-09-15", value: 72.4 },
    ];
    const p = healthConclusions({ weight_body_mass }, now).find(x => x.domain === "Composición");
    expect(p.text).toBe("Peso 72.4 kg (+2.4 kg vs hace 10 días).");
  });

  test("las conclusiones se ordenan por prioridad (bad antes que good)", () => {
    const c = healthConclusions({
      heart_rate_variability: [...serie(23, 60), ...julio(7, 45)],
      step_count: julio(7, 12000), // good
    }, AHORA);
    const idxBad  = c.findIndex(x => x.tone === "bad");
    const idxGood = c.findIndex(x => x.tone === "good");
    expect(idxBad).toBeLessThan(idxGood);
  });

  test("healthOverall resume el peor tono presente", () => {
    expect(healthOverall([{ tone: "good" }, { tone: "warn" }, { tone: "bad" }]).tone).toBe("bad");
    expect(healthOverall([{ tone: "good" }, { tone: "warn" }]).tone).toBe("warn");
    expect(healthOverall([{ tone: "good" }]).tone).toBe("good");
    expect(healthOverall([]).label).toMatch(/Sin datos/);
  });

  test("sin datos no revienta y devuelve lista vacía", () => {
    expect(healthConclusions({})).toEqual([]);
    expect(healthConclusions(null)).toEqual([]);
  });
});

describe("uso del reloj", () => {
  // `reloj` es lo que manda /health/metrics: fecha → estado.
  const HOY = "2026-08-16";
  const dias = pares => ({ dias: Object.fromEntries(pares) });
  const menos = n => new Date(`${HOY}T12:00:00Z`).getTime() - n * 86400000;
  const d = n => new Date(menos(n)).toISOString().slice(0, 10);

  test("relojPuesto distingue los tres estados y el día de la noche", () => {
    expect(relojPuesto("ambos")).toBe(true);
    expect(relojPuesto("dia", "noche")).toBe(false);
    expect(relojPuesto("noche", "noche")).toBe(true);
    expect(relojPuesto("sin_reloj")).toBe(false);
    expect(relojPuesto("sin_datos")).toBe(false);
    expect(relojPuesto(undefined)).toBe(false);
  });

  test("relojCobertura cuenta días, noches y los días de los que no se sabe nada", () => {
    const reloj = dias([
      [d(0), "ambos"], [d(1), "dia"], [d(2), "sin_reloj"], [d(3), "sin_datos"],
      [d(4), "noche"], [d(5), "sin_reloj"],
      // d(6) no aparece: no llegó nada, que es lo mismo que "sin_datos"
    ]);
    const c = relojCobertura(reloj, { dias: 7, hoy: HOY });
    expect(c.dia).toBe(2);          // ambos + dia
    expect(c.noche).toBe(2);        // ambos + noche
    expect(c.sinReloj).toBe(2);
    expect(c.sinDatos).toBe(2);     // el declarado y el que falta
    expect(c.ultimaNoche).toBe(d(0));
  });

  test("un día sin datos de nada no cuenta como día sin reloj", () => {
    const c = relojCobertura(dias([[d(0), "sin_datos"]]), { dias: 3, hoy: HOY });
    expect(c.sinReloj).toBe(0);
    expect(c.sinDatos).toBe(3);
    expect(c.hay).toBe(false);
  });

  test("la racha sin reloj no cuenta hoy y los huecos no la rompen", () => {
    // Hoy sin señal (la jornada está a medias), ayer y anteayer sin reloj, con un día
    // sin datos por medio, y hace cuatro días sí lo llevaba.
    const reloj = dias([
      [d(0), "sin_reloj"], [d(1), "sin_reloj"], [d(2), "sin_datos"],
      [d(3), "sin_reloj"], [d(4), "ambos"],
    ]);
    expect(relojRachaSinReloj(reloj, { hoy: HOY })).toBe(2);
  });

  test("con el reloj puesto ayer no hay racha", () => {
    expect(relojRachaSinReloj(dias([[d(1), "noche"]]), { hoy: HOY })).toBe(0);
  });
});

describe("conclusiones conscientes del reloj", () => {
  const HOY = "2026-07-07";
  const AHORA = new Date(`${HOY}T12:00:00`);
  const d = n => new Date(new Date(`${HOY}T12:00:00Z`).getTime() - n * 86400000)
    .toISOString().slice(0, 10);
  const reloj = pares => ({ dias: Object.fromEntries(pares) });

  test("dice cuántas noches de la semana se pudo medir", () => {
    const c = healthConclusions({}, AHORA, {
      reloj: reloj([...Array(7)].map((_, i) => [d(i), i < 2 ? "ambos" : "sin_reloj"])),
    });
    const r = c.find(x => x.domain === "Reloj");
    expect(r.text).toMatch(/Llevaste el reloj 2 de las 7 noches/);
  });

  test("avisa de la racha sin ponérselo", () => {
    const c = healthConclusions({}, AHORA, {
      reloj: reloj([...Array(7)].map((_, i) => [d(i), "sin_reloj"])),
    });
    expect(c.some(x => x.domain === "Reloj" && /días seguidos sin ponerte/.test(x.text))).toBe(true);
    expect(c.some(x => x.domain === "Reloj" && /Sin rastro del reloj/.test(x.text))).toBe(true);
  });

  test("los días sin datos de nada se avisan aparte, no como días sin reloj", () => {
    const c = healthConclusions({}, AHORA, {
      reloj: reloj([[d(0), "ambos"], [d(1), "ambos"], [d(2), "ambos"],
                    [d(3), "ambos"], [d(4), "ambos"]]),   // d(5) y d(6) no llegaron
    });
    const avisos = c.filter(x => x.domain === "Reloj");
    expect(avisos.some(x => /no llegó ningún dato/.test(x.text))).toBe(true);
    expect(avisos.some(x => /sin ponerte el reloj/.test(x.text))).toBe(false);
  });

  test("con el reloj puesto toda la semana no dice nada del reloj", () => {
    const c = healthConclusions({}, AHORA, {
      reloj: reloj([...Array(7)].map((_, i) => [d(i), "ambos"])),
    });
    expect(c.some(x => x.domain === "Reloj")).toBe(false);
  });

  test("sin sección de reloj (backend viejo) las conclusiones siguen saliendo", () => {
    const c = healthConclusions({ step_count: [{ date: HOY, value: 12000 }] }, AHORA);
    expect(c.some(x => x.domain === "Actividad")).toBe(true);
    expect(c.some(x => x.domain === "Reloj")).toBe(false);
  });
});

describe("firma de algo va mal", () => {
  const HOY = "2026-07-30";
  const AHORA = new Date(`${HOY}T12:00:00`);
  const d = n => new Date(new Date(`${HOY}T12:00:00Z`).getTime() - n * 86400000)
    .toISOString().slice(0, 10);
  // 30 días terminando hoy: los 23 primeros marcan la media larga y los 7 últimos la
  // corta, que es lo que compara `seriesTrend`.
  const serie = (viejo, reciente) => Array.from({ length: 30 }, (_, i) => ({
    date: d(29 - i), value: i < 23 ? viejo : reciente,
  }));
  const firma = c => c.find(x => x.domain === "Recuperación" && /señales de recuperación/.test(x.text));
  // Las tres moviéndose a la vez, con margen de sobra en cada una.
  const CLARO = { resting_heart_rate: serie(50, 60), heart_rate_variability: serie(60, 45), respiratory_rate: serie(14, 16) };
  // Las tres en la dirección mala, pero cada una rozando su umbral.
  const LEVE  = { resting_heart_rate: serie(50, 52), heart_rate_variability: serie(60, 55), respiratory_rate: serie(14, 14.6) };

  test("las tres a la vez se cuentan como una sola señal, con las noches detrás", () => {
    const f = firma(healthConclusions(CLARO, AHORA));
    expect(f).toBeTruthy();
    expect(f.text).toMatch(/7 noches medidas/);
    expect(f.text).toMatch(/FC en reposo \+\d+%/);
    expect(f.text).toMatch(/HRV -\d+%/);
    expect(f.text).toMatch(/respiración \+\d+%/);
  });

  test("el tono sube a rojo solo cuando la señal es clara", () => {
    expect(firma(healthConclusions(CLARO, AHORA)).tone).toBe("bad");
    expect(firma(healthConclusions(LEVE, AHORA)).tone).toBe("warn");
  });

  test("dos de las tres no son una firma: por separado cada una es ruido", () => {
    const dos = { ...CLARO, respiratory_rate: serie(14, 14) };
    expect(firma(healthConclusions(dos, AHORA))).toBeUndefined();
    // Y si la respiración va a mejor tampoco, aunque las otras dos empeoren mucho.
    const contraria = { ...CLARO, respiratory_rate: serie(16, 14) };
    expect(firma(healthConclusions(contraria, AHORA))).toBeUndefined();
  });

  test("con la firma dentro, el aviso suelto de respiración no se repite", () => {
    const solaResp = healthConclusions({ respiratory_rate: serie(14, 16) }, AHORA);
    expect(solaResp.some(x => /frecuencia respiratoria nocturna ha subido/.test(x.text))).toBe(true);
    const conFirma = healthConclusions(CLARO, AHORA);
    expect(conFirma.some(x => /frecuencia respiratoria nocturna ha subido/.test(x.text))).toBe(false);
  });

  test("sin noches suficientes se dice que no hay base, no un porcentaje", () => {
    // Seis medidas viejas dentro del mes y dos recientes: la dirección se ve, pero una
    // ventana corta de dos noches no sostiene una afirmación.
    const corta = (viejo, reciente) => [
      ...Array.from({ length: 6 }, (_, i) => ({ date: d(20 - i), value: viejo })),
      { date: d(1), value: reciente }, { date: d(0), value: reciente },
    ];
    const c = healthConclusions({
      resting_heart_rate:      corta(50, 60),
      heart_rate_variability:  corta(60, 45),
      respiratory_rate:        corta(14, 16),
    }, AHORA);
    const f = firma(c);
    expect(f.tone).toBe("info");
    expect(f.text).toMatch(/2 noches medidas/);
    expect(f.text).toMatch(/no hay base para afirmarlo/);
    expect(f.text).not.toMatch(/%/);
  });

  test("el reloj en el cajón tampoco da base, aunque haya números", () => {
    // Los datos están (los escribe el teléfono con lo que sea), pero las noches con
    // reloj son una: afirmar una firma nocturna sobre eso sería inventarla.
    const reloj = { dias: Object.fromEntries(
      [...Array(7)].map((_, i) => [d(i), i === 0 ? "ambos" : "sin_reloj"])) };
    const f = firma(healthConclusions(CLARO, AHORA, { reloj }));
    expect(f.tone).toBe("info");
    expect(f.text).toMatch(/1 noche medida/);
  });

  test("con el reloj puesto toda la semana la firma sí se afirma", () => {
    const reloj = { dias: Object.fromEntries([...Array(30)].map((_, i) => [d(i), "ambos"])) };
    expect(firma(healthConclusions(CLARO, AHORA, { reloj })).tone).toBe("bad");
  });

  test("sin las tres series no hay firma que dar", () => {
    expect(firma(healthConclusions({ resting_heart_rate: serie(50, 60) }, AHORA))).toBeUndefined();
    expect(firma(healthConclusions({}, AHORA))).toBeUndefined();
  });

  test("la firma no cruza el cambio de aparato", () => {
    // Los 23 días «viejos» son del reloj anterior y los 7 recientes del nuevo: sin el
    // corte, la diferencia entre dos sensores se leía como estar incubando algo.
    const corte = d(6);
    expect(firma(healthConclusions(CLARO, AHORA, { corte }))).toBeUndefined();
    // Sin corte, los mismos datos sí la dan: lo que la quita es el corte, no los datos.
    expect(firma(healthConclusions(CLARO, AHORA))).toBeTruthy();
  });

  test("las tendencias tampoco comparan contra el aparato anterior", () => {
    const corte = d(6);
    const c = healthConclusions(CLARO, AHORA, { corte });
    expect(c.some(x => /HRV está un \d+% por debajo/.test(x.text))).toBe(false);
    expect(c.some(x => /FC en reposo ha subido/.test(x.text))).toBe(false);
    expect(c.some(x => /frecuencia respiratoria nocturna ha subido/.test(x.text))).toBe(false);
    // El valor de la semana se sigue diciendo: el corte quita la referencia, no el dato.
    expect(c.some(x => /HRV estable en torno a 45ms/.test(x.text))).toBe(true);
  });

  test("recién cambiado, sin historia propia, no hay base para hablar de tendencia", () => {
    // Tres días con el aparato nuevo: la ventana larga no llega a siete medidas.
    const c = healthConclusions(CLARO, AHORA, { corte: d(2) });
    expect(c.find(x => /^HRV en 45ms/.test(x.text))?.text).toMatch(/sin base para hablar de tendencia/);
  });

  test("el sueño no dice «empeorando frente al mes» comparando dos aparatos", () => {
    const sueno = Array.from({ length: 30 }, (_, i) => ({ date: d(29 - i), value: i < 23 ? 8 : 6.8 }));
    const sin = healthConclusions({ sleep_analysis: sueno }, AHORA).find(x => x.domain === "Sueño");
    expect(sin.text).toMatch(/empeorando frente al mes/);
    const con = healthConclusions({ sleep_analysis: sueno }, AHORA, { corte: d(6) }).find(x => x.domain === "Sueño");
    expect(con.text).not.toMatch(/frente al mes/);
  });
});

describe("helpers de conteo de ropa", () => {
  test("formatMoney: entero sin decimales, decimal con coma", () => {
    expect(formatMoney(20, "EUR")).toBe("20 €");
    expect(formatMoney(12.5, "EUR")).toBe("12,50 €");
    expect(formatMoney(450, "THB")).toBe("450 ฿");
    expect(formatMoney(0, "EUR")).toBe("0 €");
  });

  test("formatMoney: valores inválidos cuentan como 0 y moneda desconocida sin símbolo", () => {
    expect(formatMoney(null, "EUR")).toBe("0 €");
    expect(formatMoney("abc", "THB")).toBe("0 ฿");
    expect(formatMoney(10, "XXX")).toBe("10");
  });

  test("clothingTotals agrupa por moneda", () => {
    const items = [
      { price: 20, currency: "EUR" },
      { price: 12.5, currency: "EUR" },
      { price: 450, currency: "THB" },
    ];
    expect(clothingTotals(items)).toEqual({ EUR: 32.5, THB: 450 });
  });

  test("clothingTotals: default EUR, precios inválidos como 0, lista vacía", () => {
    expect(clothingTotals([{ price: 5 }, { price: "x", currency: "EUR" }])).toEqual({ EUR: 5 });
    expect(clothingTotals([])).toEqual({});
    expect(clothingTotals(null)).toEqual({});
  });
});

// ── Streaming PC ────────────────────────────────────────────────

describe("hostStreaming", () => {
  test("saca la IP del mensaje del stage vpn_ready", () => {
    const eventos = [
      { stage: "job_claimed", message: "Worker pc-mikel-ab12 reclamó el job" },
      { stage: "vpn_ready", message: "VPN conectada — Artemis: 100.87.12.4" },
      { stage: "streaming_ready", message: "Apollo abierto" },
    ];
    expect(hostStreaming(eventos)).toBe("100.87.12.4");
  });

  test("se queda con el vpn_ready más reciente", () => {
    const eventos = [
      { stage: "vpn_ready", message: "VPN conectada — Artemis: 100.87.12.4" },
      { stage: "vpn_ready", message: "VPN conectada — Artemis: 100.64.0.9" },
    ];
    expect(hostStreaming(eventos)).toBe("100.64.0.9");
  });

  test("sin vpn_ready no hay IP que enseñar", () => {
    expect(hostStreaming([{ stage: "vpn_error", message: "La VPN no llegó a conectar" }])).toBe(null);
    expect(hostStreaming([{ stage: "vpn_ready", message: "VPN conectada" }])).toBe(null);
    expect(hostStreaming([])).toBe(null);
    expect(hostStreaming(null)).toBe(null);
  });

  test("ignora números con forma de IP pero octetos fuera de rango", () => {
    expect(hostStreaming([{ stage: "vpn_ready", message: "versión 1.999.12.4" }])).toBe(null);
  });
});

// ── Puntuación de bienestar ─────────────────────────────────────
describe("scoreFromBreakdown", () => {
  test("el total sale de sumar el desglose, normalizado a 100", () => {
    const b = [
      { label: "Sueño", pts: 25, max: 25 },
      { label: "Pasos", pts: 4,  max: 8 },
      { label: "HRV",   pts: 6,  max: 12 },
    ];
    expect(scoreFromBreakdown(b)).toMatchObject({ pts: 35, max: 45, score: 78 });
    // Todo medido: la cobertura es completa.
    expect(scoreFromBreakdown(b).cobertura).toBe(1);
  });

  test("las métricas sin dato no cuentan ni arriba ni abajo", () => {
    // No tener sensor de pisos no debe penalizar la puntuación.
    const conPisos = [
      { label: "Sueño", pts: 25, max: 25 },
      { label: "Pisos", pts: 0,  max: 2, sinDatos: true },
    ];
    expect(scoreFromBreakdown(conPisos)).toMatchObject({ pts: 25, max: 25, score: 100 });
  });

  test("semanal y diaria se comparan sobre la misma escala", () => {
    // Antes: la semanal sumaba como mucho 82 y la diaria 106, pero ambas usaban el
    // umbral fijo de 80 → "Semana excelente" exigía el 97% y "Día excelente" el 75%.
    const semanal = [{ pts: 41, max: 82 }];
    const diaria  = [{ pts: 53, max: 106 }];
    expect(scoreFromBreakdown(semanal).score).toBe(50);
    expect(scoreFromBreakdown(diaria).score).toBe(50);
  });

  test("desglose vacío o sin máximos devuelve score nulo", () => {
    expect(scoreFromBreakdown([]).score).toBeNull();
    expect(scoreFromBreakdown(null).score).toBeNull();
    expect(scoreFromBreakdown([{ pts: 0, max: 0 }]).score).toBeNull();
  });

  test("ignora filas corruptas sin romper", () => {
    const b = [{ pts: 5, max: 10 }, null, { pts: "x", max: 10 }];
    expect(scoreFromBreakdown(b)).toMatchObject({ pts: 5, max: 20, score: 25 });
  });
});

describe("wellnessBreakdown", () => {
  const etiquetas = b => b.map(x => x.label);
  const fila      = (b, txt) => b.find(x => x.label.includes(txt));

  // Todas las métricas de la vista semanal con dato: 25+15+8+5+2+2+12+8 = 77
  const semanaCompleta = { isDaily: false, sleep: 8, work: 4, expectedByNow: 4, steps: 12000,
    activeEnergy: 700, stand: 13, flights: 12, hrv: 60, hrvPrev: 50, rhr: 48 };

  test("la vista semanal no incluye los componentes que solo tienen sentido a diario", () => {
    // VO₂max, FC caminando, % grasa, luz y respiración se actualizan de forma
    // esporádica: promediarlos por semana no dice nada.
    const b = wellnessBreakdown({ ...semanaCompleta, vo2: 50, walkHr: 65, bodyFat: 11, daylight: 90, resp: 14 });
    expect(etiquetas(b).join()).not.toMatch(/VO₂max|caminando|Grasa|Luz|Resp/);
    expect(scoreFromBreakdown(b).max).toBe(77);
    // Con recuperación cardio son 5 más
    expect(scoreFromBreakdown(wellnessBreakdown({ ...semanaCompleta, cardioRec: 35 })).max).toBe(82);
  });

  test("la vista diaria sí los incluye cuando hay dato", () => {
    const b = wellnessBreakdown({ isDaily: true, sleep: 8, vo2: 50, walkHr: 65, bodyFat: 11, daylight: 90, resp: 14 });
    expect(fila(b, "VO₂max").pts).toBe(6);
    expect(fila(b, "caminando").pts).toBe(4);
    expect(fila(b, "Grasa").pts).toBe(4);
    expect(fila(b, "Luz").pts).toBe(5);
    expect(fila(b, "Resp").pts).toBe(5);
  });

  test("todo lo que suma aparece en el desglose", () => {
    // La regresión original: VO₂max y luz natural sumaban sin registrar su fila.
    const b = wellnessBreakdown({
      isDaily: true, sleep: 8, work: 1, steps: 12000, activeEnergy: 700, stand: 13,
      flights: 12, hrv: 60, hrvPrev: 50, rhr: 48, cardioRec: 35, vo2: 52,
      walkHr: 65, bodyFat: 10, daylight: 90, resp: 14,
    });
    const { pts, max, score } = scoreFromBreakdown(b);
    expect(pts).toBe(max);        // todo al máximo
    expect(score).toBe(100);
    expect(b.every(f => f.pts <= f.max)).toBe(true);
  });

  test("una métrica sin dato se marca y no entra en la fracción", () => {
    const b = wellnessBreakdown({ ...semanaCompleta, steps: null });
    expect(fila(b, "Pasos").sinDatos).toBe(true);
    expect(fila(b, "Sueño").sinDatos).toBe(false);
    // Sin sensor de pasos, sus 8 puntos salen del denominador en vez de contar como 0
    expect(scoreFromBreakdown(b).max).toBe(77 - 8);
    // ...y por eso no baja la puntuación: el resto sigue al máximo
    expect(scoreFromBreakdown(b).score).toBe(100);
  });

  test("el entreno semanal se escala por los días que ya han pasado", () => {
    // 2 de 2 días esperados = objetivo al día, aunque la semana pida 4 en total.
    const alDia = wellnessBreakdown({ isDaily: false, work: 2, expectedByNow: 2 });
    expect(fila(alDia, "Entreno").pts).toBe(15);
    // 2 de 4 esperados = va a medias
    const aMedias = wellnessBreakdown({ isDaily: false, work: 2, expectedByNow: 4 });
    expect(fila(aMedias, "Entreno").pts).toBe(7);
  });

  test("un día sin entreno puntúa algo si la recuperación es buena", () => {
    const conHrvAlta = wellnessBreakdown({ isDaily: true, work: 0, hrv: 75 });
    const conHrvBaja = wellnessBreakdown({ isDaily: true, work: 0, hrv: 40 });
    expect(fila(conHrvAlta, "Entreno").pts).toBe(3);
    expect(fila(conHrvBaja, "Entreno").pts).toBe(1);
    // Pero 30 min de ejercicio pesan más que descansar bien
    const conEjercicio = wellnessBreakdown({ isDaily: true, work: 0, exercise: 35, hrv: 75 });
    expect(fila(conEjercicio, "Entreno").pts).toBe(9);
  });

  test("la HRV se puntúa contra su referencia, no en absoluto", () => {
    expect(fila(wellnessBreakdown({ hrv: 60, hrvPrev: 50 }), "HRV").pts).toBe(12); // subiendo
    expect(fila(wellnessBreakdown({ hrv: 50, hrvPrev: 50 }), "HRV").pts).toBe(8);  // estable
    expect(fila(wellnessBreakdown({ hrv: 40, hrvPrev: 50 }), "HRV").pts).toBe(4);  // bajando
    expect(fila(wellnessBreakdown({ hrv: 50 }), "HRV").pts).toBe(6);               // sin referencia
  });

  test("sin ningún dato devuelve el desglose base todo a cero", () => {
    const b = wellnessBreakdown();
    expect(b.length).toBeGreaterThan(0);
    expect(b.every(f => f.pts === 0 || f.label.includes("Entreno"))).toBe(true);
    expect(scoreFromBreakdown(b).score).toBe(0);
  });
});

describe("línea base personal", () => {
  const HOY = "2026-07-30";
  const dia = n => new Date(new Date(`${HOY}T12:00:00Z`).getTime() - n * 86400000)
    .toISOString().slice(0, 10);
  // `n` días consecutivos terminando el día ANTERIOR a HOY (la ventana de la baseline).
  const atras = (n, v) => Array.from({ length: n }, (_, i) => ({
    date: dia(n - i), value: typeof v === "function" ? v(i) : v,
  }));
  const fila = (b, txt) => b.find(x => x.label.includes(txt));
  const BASE = { rhr: { p25: 60, p50: 63, p75: 66, n: 45 } };

  test("con menos de tres semanas de histórico no hay línea base", () => {
    // Un p25 sacado de cinco medidas no es una línea base: es la más baja de cinco.
    expect(baselinePersonal(atras(20, 55), HOY)).toBeNull();
    expect(baselinePersonal(atras(21, 55), HOY)).toMatchObject({ n: 21 });
    expect(baselinePersonal(atras(30, 55), null)).toBeNull();
    expect(baselinePersonal(null, HOY)).toBeNull();
  });

  test("los percentiles salen del propio histórico", () => {
    // 30 valores de 50 a 79: p25 y p75 caen donde toca, con interpolación.
    const b = baselinePersonal(atras(30, i => 50 + i), HOY);
    expect(b.p25).toBeCloseTo(57.25);
    expect(b.p50).toBeCloseTo(64.5);
    expect(b.p75).toBeCloseTo(71.75);
  });

  test("un 0 no entra en la línea base: es un día sin medida, no una FC de cero", () => {
    const b = baselinePersonal([...atras(25, 55), ...atras(5, 0)], HOY);
    expect(b.n).toBe(25);
    expect(b.p50).toBe(55);
  });

  test("la ventana se ancla al día que se puntúa, no a hoy", () => {
    // FC en reposo bajando durante cuatro meses: la línea base de hace un mes tiene que
    // ser más alta que la de hoy. Si se calculara "a día de hoy" serían la misma.
    const serie = Array.from({ length: 120 }, (_, i) => ({ date: dia(120 - i), value: 70 - i * 0.2 }));
    expect(baselinePersonal(serie, HOY).p50)
      .toBeLessThan(baselinePersonal(serie, dia(30)).p50);
  });

  test("un día ya puntuado no cambia porque lleguen datos nuevos después", () => {
    // El coste real de las baselines: si la ventana fuera "los últimos 90 días desde
    // hoy", el mismo día del histórico puntuaría distinto según cuándo se mire y la
    // sparkline dejaría de ser comparable consigo misma.
    const rhr   = Array.from({ length: 120 }, (_, i) => ({ date: dia(120 - i), value: 60 - i * 0.1 }));
    const pasos = rhr.map(d => ({ date: d.date, value: 9000 }));
    const antes = wellnessHistory({ resting_heart_rate: rhr, step_count: pasos }, { dias: 200 });
    const despues = wellnessHistory({
      resting_heart_rate: [...rhr, { date: HOY, value: 44 }],
      step_count:         [...pasos, { date: HOY, value: 25000 }],
    }, { dias: 200 });
    const sinHoy = h => h.filter(x => x.date !== HOY).map(x => `${x.date}:${x.value}`);
    expect(sinHoy(despues)).toEqual(sinHoy(antes));
    expect(despues.length).toBe(antes.length + 1);
  });

  test("la FC en reposo se puntúa contra tu propio rango, no contra 50 lpm", () => {
    // El caso de manual: con una basal de 60 los 8 puntos del umbral fijo no se sacan
    // nunca por mucho que se mejore. Contra el propio rango, un día en tu mejor cuarto
    // vale lo que tiene que valer.
    expect(fila(wellnessBreakdown({ rhr: 60 }), "FC reposo").pts).toBe(6);
    expect(fila(wellnessBreakdown({ rhr: 60, baselines: BASE }), "FC reposo").pts).toBe(8);
    // Y al revés: 68 lpm es un número decente en abstracto, pero por encima de TU p75.
    expect(fila(wellnessBreakdown({ rhr: 68 }), "FC reposo").pts).toBe(3);
    expect(fila(wellnessBreakdown({ rhr: 68, baselines: BASE }), "FC reposo").pts).toBe(2);
  });

  test("la FC caminando también, y con el mismo criterio", () => {
    const base = { walkHr: { p25: 88, p50: 92, p75: 96, n: 30 } };
    const diaria = extra => wellnessBreakdown({ isDaily: true, walkHr: 86, ...extra });
    expect(fila(diaria({}), "caminando").pts).toBe(2);              // umbral general
    expect(fila(diaria({ baselines: base }), "caminando").pts).toBe(4); // tu mejor cuarto
  });

  test("el desglose dice contra qué se está puntuando", () => {
    // Quien abre el tooltip tiene que poder saber si el listón es suyo o el general.
    expect(fila(wellnessBreakdown({ rhr: 60 }), "FC reposo").detail).toMatch(/umbral general/);
    expect(fila(wellnessBreakdown({ rhr: 60, baselines: BASE }), "FC reposo").detail)
      .toMatch(/tu rango 60–66 \(n=45\)/);
  });

  test("puntuar contra la línea base no cambia la escala", () => {
    // El desglose sigue siendo la única fuente de verdad y los máximos no se mueven: un
    // día con baseline y otro sin ella se comparan sobre los mismos 100.
    const semana = { isDaily: false, sleep: 8, work: 4, expectedByNow: 4, steps: 12000,
      activeEnergy: 700, stand: 13, flights: 12, hrv: 60, hrvPrev: 50, rhr: 60 };
    expect(scoreFromBreakdown(wellnessBreakdown({ ...semana, baselines: BASE })).max)
      .toBe(scoreFromBreakdown(wellnessBreakdown(semana)).max);
  });

  test("solo las métricas fisiológicas tienen línea base propia", () => {
    // Pasos, energía o sueño son conducta, no constitución: puntuarlos contra la propia
    // media es calificar en curva y premiaría el mes en el sofá. 7,5 h son 7,5 h.
    expect(Object.keys(wellnessBaselines({}, HOY)).sort()).toEqual(["rhr", "walkHr"]);
    const datos = { resting_heart_rate: atras(30, 62), step_count: atras(30, 9000) };
    expect(wellnessBaselines(datos, HOY).rhr).toMatchObject({ n: 30, p50: 62 });
    expect(wellnessBaselines(datos, HOY).walkHr).toBeNull();
  });
});

describe("correlaciones entre series", () => {
  const serie = (desde, valores) => valores.map((v, i) => ({
    date: new Date(Date.UTC(2026, 5, desde + i)).toISOString().slice(0, 10),
    value: v,
  }));

  test("pairByDate cruza por fecha e ignora lo que no casa", () => {
    const a = serie(1, [10, 20, 30]);
    const b = [{ date: "2026-06-02", value: 7 }, { date: "2026-06-09", value: 9 }];
    expect(pairByDate(a, b)).toEqual([{ date: "2026-06-02", x: 20, y: 7 }]);
  });

  test("pairByDate con desfase cruza el día D con el D+1", () => {
    // "lo que hago hoy, ¿cómo me afecta mañana?"
    const pasos = serie(1, [8000, 12000]);
    const sueno = serie(2, [7, 8]);
    expect(pairByDate(pasos, sueno, 1)).toEqual([
      { date: "2026-06-01", x: 8000,  y: 7 },
      { date: "2026-06-02", x: 12000, y: 8 },
    ]);
  });

  test("pairByDate cruza bien el cambio de mes", () => {
    const a = [{ date: "2026-06-30", value: 1 }];
    const b = [{ date: "2026-07-01", value: 2 }];
    expect(pairByDate(a, b, 1)).toEqual([{ date: "2026-06-30", x: 1, y: 2 }]);
  });

  test("splitCompare parte por la mediana y compara medias", () => {
    const pares = [
      { x: 1, y: 6 }, { x: 2, y: 6 }, { x: 3, y: 6 },
      { x: 8, y: 8 }, { x: 9, y: 8 }, { x: 10, y: 8 },
    ];
    const r = splitCompare(pares);
    expect(r.altoAvg).toBe(8);
    expect(r.bajoAvg).toBe(6);
    expect(r.deltaPct).toBeCloseTo(33.3, 1);
    expect(r.altoN).toBe(3);
    expect(r.bajoN).toBe(3);
  });

  test("splitCompare acepta un umbral fijo (entrené / no entrené)", () => {
    const pares = [
      { x: 0, y: 50 }, { x: 0, y: 52 }, { x: 0, y: 51 },
      { x: 1, y: 55 }, { x: 2, y: 57 }, { x: 1, y: 56 },
    ];
    const r = splitCompare(pares, { umbral: 0 });
    expect(r.bajoAvg).toBeCloseTo(51, 1);   // días de descanso
    expect(r.altoAvg).toBeCloseTo(56, 1);   // día después de entrenar
    expect(r.deltaPct).toBeGreaterThan(0);
  });

  test("splitCompare devuelve null sin muestras suficientes en ambos grupos", () => {
    // Con pocos datos la comparación es ruido, no señal.
    expect(splitCompare([{ x: 1, y: 1 }, { x: 9, y: 2 }])).toBe(null);
    const casiTodoAlto = [
      { x: 9, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 1 },
      { x: 9, y: 1 }, { x: 9, y: 1 }, { x: 1, y: 2 },
    ];
    expect(splitCompare(casiTodoAlto)).toBe(null);
    expect(splitCompare([])).toBe(null);
    expect(splitCompare(null)).toBe(null);
  });

  test("healthConclusions saca el patrón de pasos ↔ sueño", () => {
    const dia = n => new Date(Date.UTC(2026, 5, n)).toISOString().slice(0, 10);
    const step_count = [], sleep_analysis = [];
    for (let i = 0; i < 8; i++) {
      const muchos = i % 2 === 0;
      step_count.push({ date: dia(1 + i), value: muchos ? 14000 : 3000 });
      // La noche siguiente duerme más cuando ha andado mucho
      sleep_analysis.push({ date: dia(2 + i), value: muchos ? 8.2 : 6.4, extra: {} });
    }
    const c = healthConclusions({ step_count, sleep_analysis }, new Date("2026-06-09T12:00:00Z"));
    const patron = c.find(x => x.domain === "Patrón" && x.text.includes("pasos"));
    expect(patron).toBeTruthy();
    expect(patron.text).toMatch(/duermes/);
  });

  // Fecha ISO del día n de junio de 2026, para construir series legibles.
  const dia = n => new Date(Date.UTC(2026, 5, n)).toISOString().slice(0, 10);
  const AHORA = new Date("2026-06-11T12:00:00Z");

  test("healthConclusions cruza minutos de ejercicio ↔ sueño profundo de esa noche", () => {
    const apple_exercise_time = [], sleep_analysis = [];
    for (let i = 0; i < 8; i++) {
      const duro = i % 2 === 0;
      apple_exercise_time.push({ date: dia(1 + i), value: duro ? 65 : 5 });
      // La noche siguiente hay más sueño profundo cuando ese día se ha entrenado fuerte
      sleep_analysis.push({ date: dia(2 + i), value: 7.5, extra: { deep: duro ? 1.8 : 0.7 } });
    }
    const c = healthConclusions({ apple_exercise_time, sleep_analysis }, AHORA);
    const patron = c.find(x => x.domain === "Patrón" && x.text.includes("sueño profundo"));
    expect(patron).toBeTruthy();
    expect(patron.tone).toBe("good");
    expect(patron.text).toMatch(/min de ejercicio/);
  });

  test("healthConclusions cruza pasos ↔ FC en reposo del día siguiente", () => {
    const step_count = [], resting_heart_rate = [];
    for (let i = 0; i < 8; i++) {
      const muchos = i % 2 === 0;
      step_count.push({ date: dia(1 + i), value: muchos ? 18000 : 2500 });
      // Andar mucho deja la FC en reposo más alta al día siguiente
      resting_heart_rate.push({ date: dia(2 + i), value: muchos ? 62 : 54 });
    }
    const c = healthConclusions({ step_count, resting_heart_rate }, AHORA);
    const patron = c.find(x => x.domain === "Patrón" && x.text.includes("FC en reposo"));
    expect(patron).toBeTruthy();
    expect(patron.text).toMatch(/sube/);
    expect(patron.tone).toBe("info");
  });

  test("healthConclusions cruza luz natural ↔ HRV de esa noche", () => {
    const time_in_daylight = [], heart_rate_variability = [];
    for (let i = 0; i < 8; i++) {
      const sol = i % 2 === 0;
      time_in_daylight.push({ date: dia(1 + i), value: sol ? 120 : 8 });
      heart_rate_variability.push({ date: dia(2 + i), value: sol ? 78 : 52 });
    }
    const c = healthConclusions({ time_in_daylight, heart_rate_variability }, AHORA);
    const patron = c.find(x => x.domain === "Patrón" && x.text.includes("luz natural"));
    expect(patron).toBeTruthy();
    expect(patron.tone).toBe("good");
    expect(patron.text).toMatch(/HRV nocturna/);
  });

  test("wellnessHistory: un día por fecha con datos, siempre normalizado a 100", () => {
    const sleep_analysis = [], step_count = [];
    for (let i = 1; i <= 5; i++) {
      sleep_analysis.push({ date: dia(i), value: 7.5, extra: {} });
      step_count.push({ date: dia(i), value: 11000 });
    }
    const h = wellnessHistory({ sleep_analysis, step_count });
    expect(h.map(d => d.date)).toEqual([dia(1), dia(2), dia(3), dia(4), dia(5)]);
    expect(h.every(d => d.value >= 0 && d.value <= 100)).toBe(true);
  });

  test("wellnessHistory: refleja la mejora del mes en la tendencia", () => {
    const sleep_analysis = [], step_count = [];
    for (let i = 1; i <= 20; i++) {
      sleep_analysis.push({ date: dia(i), value: 5.5 + i * 0.12, extra: {} });
      step_count.push({ date: dia(i), value: 4000 + i * 400 });
    }
    const h = wellnessHistory({ sleep_analysis, step_count });
    expect(h[h.length - 1].value).toBeGreaterThan(h[0].value);
    // `hoy` anclado al final de la serie: las ventanas de seriesTrend van por fecha real.
    expect(seriesTrend(h, 7, 30, { hoy: dia(20) }).deltaPct).toBeGreaterThan(0);
  });

  test("wellnessHistory: se salta los días sin nada que puntuar y respeta noches anuladas", () => {
    const h = wellnessHistory({
      sleep_analysis: [
        { date: dia(1), value: 8, extra: {} },
        { date: dia(2), value: 8, extra: { excluded: true } },   // anulada a mano
      ],
      // dia(3) solo tiene una métrica que no cuenta como "hay algo que puntuar"
      flights_climbed: [{ date: dia(3), value: 12 }],
    });
    expect(h.map(d => d.date)).toEqual([dia(1)]);
  });

  test("wellnessHistory: las métricas esporádicas arrastran su último valor conocido", () => {
    const base = {
      sleep_analysis: [1, 2, 3].map(i => ({ date: dia(i), value: 7.5, extra: {} })),
      step_count:     [1, 2, 3].map(i => ({ date: dia(i), value: 11000 })),
    };
    const sinVo2 = wellnessHistory(base);
    // Un VO2max excelente medido el día 1 debe seguir puntuando los días 2 y 3
    const conVo2 = wellnessHistory({ ...base, vo2_max: [{ date: dia(1), value: 55 }] });
    expect(conVo2).toHaveLength(3);
    expect(conVo2[2].value).not.toBe(sinVo2[2].value);
  });

  test("wellnessHistory: cada día dice con qué se midió", () => {
    // Dos días idénticos en pasos y sueño, pero el segundo sin reloj: el score se
    // parece y lo que cambia es sobre cuánto se ha calculado.
    const h = wellnessHistory({
      sleep_analysis: [{ date: dia(1), value: 7.5, extra: {} }, { date: dia(2), value: 7.5, extra: {} }],
      step_count:     [{ date: dia(1), value: 11000 }, { date: dia(2), value: 11000 }],
      // FC en reposo y no HRV: la HRV se puntúa con la media de tres días, así que un
      // hueco de un día no le quita el componente al siguiente — que es justo lo que
      // hace el suavizado y no lo que este test quiere medir.
      resting_heart_rate: [{ date: dia(1), value: 52 }],
    }, { reloj: { dias: { [dia(1)]: "ambos", [dia(2)]: "sin_reloj" } } });
    expect(h[0].sinReloj).toBe(false);
    expect(h[1].sinReloj).toBe(true);
    expect(h[1].cobertura).toBeLessThan(h[0].cobertura);
    expect(h[1].sinDatos).toBeGreaterThan(h[0].sinDatos);
  });

  test("wellnessHistory: sin datos de reloj no se inventa el estado", () => {
    const h = wellnessHistory({
      sleep_analysis: [{ date: dia(1), value: 7.5, extra: {} }],
      step_count:     [{ date: dia(1), value: 11000 }],
    });
    expect(h[0].estadoReloj).toBe(null);
    expect(h[0].sinReloj).toBe(false);
  });

  test("wellnessHistory: sin datos devuelve lista vacía y recorta a `dias`", () => {
    expect(wellnessHistory({})).toEqual([]);
    expect(wellnessHistory(null)).toEqual([]);
    const sleep_analysis = [], step_count = [];
    for (let i = 1; i <= 12; i++) {
      sleep_analysis.push({ date: dia(i), value: 7, extra: {} });
      step_count.push({ date: dia(i), value: 9000 });
    }
    expect(wellnessHistory({ sleep_analysis, step_count }, { dias: 5 })).toHaveLength(5);
  });

  test("los cruces nuevos callan si no hay muestras suficientes en ambos grupos", () => {
    // Dos días no dan para partir en dos grupos de 3 (mínimo de splitCompare)
    const c = healthConclusions({
      apple_exercise_time:      [{ date: dia(1), value: 60 }, { date: dia(2), value: 5 }],
      time_in_daylight:         [{ date: dia(1), value: 90 }, { date: dia(2), value: 4 }],
      step_count:               [{ date: dia(1), value: 15000 }, { date: dia(2), value: 2000 }],
      resting_heart_rate:       [{ date: dia(2), value: 60 }, { date: dia(3), value: 55 }],
      heart_rate_variability:   [{ date: dia(2), value: 70 }, { date: dia(3), value: 50 }],
      sleep_analysis:           [{ date: dia(2), value: 7.5, extra: { deep: 1.2 } }],
    }, AHORA);
    expect(c.filter(x => x.domain === "Patrón")).toEqual([]);
  });
});

// ── Correlaciones sobre ventana larga (idea 14) ────────────────────────────────
// Mismo motor que alimenta los patrones de healthConclusions, pero pensado para
// correr sobre meses de datos y no sobre 30 días. Lo que se prueba aquí es que la
// exigencia de muestra escala: con minPorGrupo alto, un patrón sostenido por pocos
// días deja de contarse.
describe("healthCorrelations", () => {
  const d = n => new Date(Date.UTC(2026, 0, n)).toISOString().slice(0, 10);

  // Construye n días alternando "mucho / poco" en la causa, con el efecto al día
  // siguiente correlacionado.
  function series(n, { causaAlta, causaBaja, efectoAlto, efectoBajo }) {
    const causa = [], efecto = [];
    for (let i = 0; i < n; i++) {
      const alto = i % 2 === 0;
      causa.push({ date: d(1 + i), value: alto ? causaAlta : causaBaja });
      efecto.push({ date: d(2 + i), value: alto ? efectoAlto : efectoBajo });
    }
    return { causa, efecto };
  }

  test("saca el patrón de pasos ↔ sueño con muestra suficiente", () => {
    const { causa, efecto } = series(40, {
      causaAlta: 14000, causaBaja: 3000, efectoAlto: 8.2, efectoBajo: 6.4,
    });
    const r = healthCorrelations(
      { step_count: causa, sleep_analysis: efecto.map(x => ({ ...x, extra: {} })) },
      { minPorGrupo: 10 },
    );
    const p = r.find(x => x.id === "pasos_sueno");
    expect(p).toBeTruthy();
    expect(p.n).toBeGreaterThanOrEqual(20);
    expect(p.text).toMatch(/duermes/);
  });

  test("con minPorGrupo alto, un patrón de pocos días deja de contarse", () => {
    // 8 días dan 4 y 4: suficiente para el mínimo de 3, insuficiente para 10.
    const { causa, efecto } = series(8, {
      causaAlta: 14000, causaBaja: 3000, efectoAlto: 8.2, efectoBajo: 6.4,
    });
    const datos = { step_count: causa, sleep_analysis: efecto.map(x => ({ ...x, extra: {} })) };
    expect(healthCorrelations(datos, { minPorGrupo: 3 }).some(x => x.id === "pasos_sueno")).toBe(true);
    expect(healthCorrelations(datos, { minPorGrupo: 10 }).some(x => x.id === "pasos_sueno")).toBe(false);
  });

  test("ordena por fuerza del efecto, no por orden del catálogo", () => {
    // Dos cruces a la vez: luz↔HRV con un efecto enorme y pasos↔FC con uno pequeño.
    const luz = [], hrv = [], pasos = [], rhr = [];
    for (let i = 0; i < 40; i++) {
      const alto = i % 2 === 0;
      luz.push({ date: d(1 + i), value: alto ? 150 : 5 });
      hrv.push({ date: d(2 + i), value: alto ? 90 : 45 });        // +100%
      pasos.push({ date: d(1 + i), value: alto ? 12000 : 4000 });
      rhr.push({ date: d(2 + i), value: alto ? 58 : 55 });        // ~+5%
    }
    const r = healthCorrelations(
      { time_in_daylight: luz, heart_rate_variability: hrv, step_count: pasos, resting_heart_rate: rhr },
      { minPorGrupo: 10 },
    );
    const ids = r.map(x => x.id);
    expect(ids.indexOf("luz_hrv")).toBeLessThan(ids.indexOf("pasos_rhr"));
    expect(Math.abs(r[0].deltaPct)).toBeGreaterThanOrEqual(Math.abs(r[r.length - 1].deltaPct));
  });

  test("cruza las horas fuera de casa (Home Assistant) con el sueño", () => {
    // Única serie que no viene del Watch: la manda HA. `value` son las horas EN CASA
    // y extra.fuera las de fuera; el cruce mira las de fuera.
    const presencia = [], sueno = [];
    for (let i = 0; i < 40; i++) {
      const fuera = i % 2 === 0 ? 12 : 2;
      presencia.push({ date: d(1 + i), value: 24 - fuera, extra: { fuera } });
      sueno.push({ date: d(2 + i), value: fuera === 12 ? 6.2 : 8.0, extra: {} });
    }
    const r = healthCorrelations(
      { time_at_home: presencia, sleep_analysis: sueno },
      { minPorGrupo: 10 },
    );
    const p = r.find(x => x.id === "fuera_sueno");
    expect(p).toBeTruthy();
    expect(p.text).toMatch(/fuera de casa/);
    expect(p.deltaPct).toBeLessThan(0);   // más horas fuera → menos sueño
  });

  test("los días sin cobertura de presencia no entran en el cruce", () => {
    // HA caído media jornada deja el día con pocas horas en las DOS columnas. Sin el
    // filtro de cobertura se colaría como "día tranquilo en casa", que es lo contrario
    // de lo que dice el dato: el dato no dice nada.
    const presencia = [], sueno = [];
    for (let i = 0; i < 40; i++) {
      const fuera = i % 2 === 0 ? 12 : 2;
      presencia.push({ date: d(1 + i), value: 1, extra: { fuera } });   // cobertura ≪ 16 h
      sueno.push({ date: d(2 + i), value: fuera === 12 ? 6.2 : 8.0, extra: {} });
    }
    const r = healthCorrelations(
      { time_at_home: presencia, sleep_analysis: sueno },
      { minPorGrupo: 10 },
    );
    expect(r.some(x => x.id === "fuera_sueno")).toBe(false);
  });

  test("descarta los efectos por debajo del umbral de cada cruce", () => {
    // Diferencia de sueño mínima (7.0 vs 7.05): no llega al 5% que exige el cruce.
    const { causa, efecto } = series(40, {
      causaAlta: 14000, causaBaja: 3000, efectoAlto: 7.05, efectoBajo: 7.0,
    });
    const r = healthCorrelations(
      { step_count: causa, sleep_analysis: efecto.map(x => ({ ...x, extra: {} })) },
      { minPorGrupo: 10 },
    );
    expect(r.some(x => x.id === "pasos_sueno")).toBe(false);
  });

  test("cruza sueño ↔ HRV del día siguiente", () => {
    const { causa, efecto } = series(40, {
      causaAlta: 8.5, causaBaja: 5.5, efectoAlto: 72, efectoBajo: 48,
    });
    const r = healthCorrelations(
      { sleep_analysis: causa.map(x => ({ ...x, extra: {} })), heart_rate_variability: efecto },
      { minPorGrupo: 10 },
    );
    const p = r.find(x => x.id === "sueno_hrv");
    expect(p).toBeTruthy();
    expect(p.text).toMatch(/HRV del día siguiente/);
  });

  test("sin datos devuelve lista vacía en vez de reventar", () => {
    expect(healthCorrelations({})).toEqual([]);
    expect(healthCorrelations(null)).toEqual([]);
  });
});

describe("healthCoverageDays", () => {
  test("cuenta días distintos, no filas", () => {
    const datos = {
      // La misma fecha en dos series cuenta una sola vez
      step_count:     [{ date: "2026-01-01", value: 1 }, { date: "2026-01-02", value: 2 }],
      sleep_analysis: [{ date: "2026-01-02", value: 7 }, { date: "2026-01-03", value: 8 }],
    };
    expect(healthCoverageDays(datos)).toBe(3);
  });

  test("sin datos devuelve 0", () => {
    expect(healthCoverageDays(null)).toBe(0);
    expect(healthCoverageDays({})).toBe(0);
  });
});

// ── Jarvis ───────────────────────────────────────────────────────

describe("jarvisHistorial", () => {
  test("solo manda turnos de la conversación", () => {
    const out = jarvisHistorial([
      { rol: "user", texto: "hola" },
      { rol: "aviso", texto: "Error de conexión" },
      { rol: "assistant", texto: "buenas" },
    ]);
    expect(out).toEqual([
      { rol: "user", texto: "hola" },
      { rol: "assistant", texto: "buenas" },
    ]);
  });

  test("descarta los mensajes vacíos", () => {
    expect(jarvisHistorial([{ rol: "user", texto: "   " }])).toEqual([]);
  });

  test("se queda con los últimos y respeta el tope", () => {
    const muchos = Array.from({ length: 30 }, (_, i) => ({ rol: "user", texto: `m${i}` }));
    const out = jarvisHistorial(muchos);
    expect(out).toHaveLength(JARVIS_MAX_HISTORIAL);
    expect(out[out.length - 1].texto).toBe("m29");
  });

  test("no revienta sin datos", () => {
    expect(jarvisHistorial(undefined)).toEqual([]);
    expect(jarvisHistorial([null])).toEqual([]);
  });

  test("no arrastra campos de más al backend", () => {
    const out = jarvisHistorial([{ rol: "assistant", texto: "ok", herramientas: ["clima"] }]);
    expect(out[0]).toEqual({ rol: "assistant", texto: "ok" });
  });

  test("recorta un turno largo para no bloquear el mensaje nuevo con un 422", () => {
    const largo = "a".repeat(JARVIS_MAX_TURNO + 500);
    const out = jarvisHistorial([{ rol: "assistant", texto: largo }]);
    expect(out[0].texto).toHaveLength(JARVIS_MAX_TURNO);
  });
});

describe("jarvisEtiquetaAccion", () => {
  test("describe el evento con fecha en formato local", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "crear_evento",
      argumentos: { titulo: "Dentista", fecha: "2026-09-01", hora_inicio: "10:00" },
    })).toBe('Crear "Dentista" el 01/09/2026 a las 10:00');
  });

  test("sin hora se marca como todo el día", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "crear_evento",
      argumentos: { titulo: "Vacaciones", fecha: "2026-09-01" },
    })).toBe('Crear "Vacaciones" el 01/09/2026 (todo el día)');
  });

  test("incluye el lugar si lo hay", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "crear_evento",
      argumentos: { titulo: "Café", fecha: "2026-09-01", hora_inicio: "17:30", lugar: "Bilbao" },
    })).toContain("en Bilbao");
  });

  test("ignora fechas y horas con formato inválido", () => {
    const out = jarvisEtiquetaAccion({
      herramienta: "crear_evento",
      argumentos: { titulo: "X", fecha: "mañana", hora_inicio: "por la tarde" },
    });
    expect(out).toBe('Crear "X" (todo el día)');
  });

  test("sin título no hay nada que confirmar", () => {
    expect(jarvisEtiquetaAccion({ herramienta: "crear_evento", argumentos: { fecha: "2026-09-01" } })).toBeNull();
  });

  test("ordenar el calendario dice qué se aprueba", () => {
    expect(jarvisEtiquetaAccion({ herramienta: "ordenar_calendario", argumentos: { simular: false } }))
      .toContain("Deporte");
  });

  test("cada tipo de evento tiene su color, y lo desconocido es «otro»", () => {
    expect(new Set(Object.values(COLORES_TIPO_EVENTO)).size).toBe(4);
    expect(colorTipoEvento("deporte")).toBe(COLORES_TIPO_EVENTO.deporte);
    expect(colorTipoEvento(undefined)).toBe(COLORES_TIPO_EVENTO.otro);
    expect(colorTipoEvento("inventado")).toBe(COLORES_TIPO_EVENTO.otro);
  });

  test("una serie semanal dice qué día se repite y hasta cuándo", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "crear_evento",
      argumentos: { titulo: "Pádel", fecha: "2026-10-23", hora_inicio: "10:00",
                    hora_fin: "12:00", repetir_hasta: "2026-12-31" },
    })).toBe('Crear "Pádel" cada viernes del 23/10/2026 al 31/12/2026 a las 10:00');
  });

  test("una tarea de To Do, con y sin fecha", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "crear_tarea",
      argumentos: { titulo: "Pasar el contrato", fecha: "2026-10-01" },
    })).toBe('Apuntar en To Do "Pasar el contrato", para el 01/10/2026');
    expect(jarvisEtiquetaAccion({
      herramienta: "crear_tarea", argumentos: { titulo: "Llamar al taller", fecha: "mañana" },
    })).toBe('Apuntar en To Do "Llamar al taller"');
    expect(jarvisEtiquetaAccion({ herramienta: "crear_tarea", argumentos: {} })).toBeNull();
  });

  const bloque = (titulo, hora_inicio, hora_fin, fecha = "2026-09-28") =>
    ({ titulo, fecha, hora_inicio, hora_fin });

  test("reservar bloques: una línea por bloque, con fecha y horas de los argumentos", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "reservar_bloques",
      argumentos: { bloques: [bloque("TFG", "09:00", "11:00"), bloque("Gimnasio", "18:00", "19:00")] },
    })).toBe(
      "Reservar 2 bloques en el calendario:\n"
      + '• "TFG" el 28/09/2026 de 09:00 a 11:00\n'
      + '• "Gimnasio" el 28/09/2026 de 18:00 a 19:00',
    );
  });

  test("reservar bloques: uno solo va en singular", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "reservar_bloques", argumentos: { bloques: [bloque("TFG", "09:00", "11:00")] },
    })).toMatch(/^Reservar 1 bloque en el calendario:\n/);
  });

  test("reservar bloques: el que no tiene forma válida dice que no se reservará", () => {
    const out = jarvisEtiquetaAccion({
      herramienta: "reservar_bloques",
      argumentos: { bloques: [
        bloque("TFG", "09:00", "11:00"),
        bloque("Compra", "por la tarde", "19:00"),
        bloque("", "10:00", "11:00"),
      ] },
    });
    const lineas = out.split("\n");
    expect(lineas).toHaveLength(4);
    expect(lineas[2]).toBe('• "Compra" (fecha u hora no válidas: no se reservará)');
    expect(lineas[3]).toBe('• "(sin título)" (fecha u hora no válidas: no se reservará)');
  });

  test("reservar bloques: sin bloques no hay botón", () => {
    expect(jarvisEtiquetaAccion({ herramienta: "reservar_bloques", argumentos: { bloques: [] } })).toBeNull();
    expect(jarvisEtiquetaAccion({ herramienta: "reservar_bloques", argumentos: {} })).toBeNull();
    expect(jarvisEtiquetaAccion({ herramienta: "reservar_bloques", argumentos: { bloques: "TFG" } })).toBeNull();
  });

  test("reservar bloques: con más de 6 avisa de que no se reservará ninguno", () => {
    const bloques = Array.from({ length: 7 }, (_, i) =>
      bloque(`B${i}`, `${String(8 + i).padStart(2, "0")}:00`, `${String(8 + i).padStart(2, "0")}:30`));
    const lineas = jarvisEtiquetaAccion({ herramienta: "reservar_bloques", argumentos: { bloques } }).split("\n");
    expect(lineas[0]).toBe("Reservar 7 bloques en el calendario:");
    expect(lineas.at(-1)).toBe("(son más de 6: no se reservará ninguno)");
  });

  test("devuelve null si no hay acción pendiente", () => {
    expect(jarvisEtiquetaAccion(null)).toBeNull();
    expect(jarvisEtiquetaAccion({ herramienta: "apagar_pc", argumentos: {} })).toBeNull();
  });

  test("una llamada MCP enseña servidor, herramienta y argumentos reales", () => {
    // El usuario aprueba lo que va a viajar de verdad, no lo que el modelo redactó.
    expect(jarvisEtiquetaAccion({
      herramienta: "mcp_usar",
      argumentos: { servidor: "correo", herramienta: "enviar", argumentos: { para: "x@y.z" } },
    })).toBe('Ejecutar "enviar" en el servidor correo con {"para":"x@y.z"}');
  });

  test("una llamada MCP sin argumentos no arrastra un {} vacío", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "mcp_usar",
      argumentos: { servidor: "correo", herramienta: "listar" },
    })).toBe('Ejecutar "listar" en el servidor correo');
  });

  test("una llamada MCP incompleta no pinta botón", () => {
    expect(jarvisEtiquetaAccion({ herramienta: "mcp_usar", argumentos: { servidor: "correo" } })).toBeNull();
    expect(jarvisEtiquetaAccion({ herramienta: "mcp_usar", argumentos: {} })).toBeNull();
  });

  test("arreglar la revisión dice que va a tocar el repositorio", () => {
    // No tiene argumentos que enseñar: lo que se aprueba es lanzar un agente que abre
    // un PR y lo mergea, y eso es lo que tiene que poner el botón.
    const out = jarvisEtiquetaAccion({ herramienta: "arreglar_revision", argumentos: {} });
    expect(out).toContain("revisión nocturna");
    expect(out).toContain("PR");
  });
});

describe("voz de Jarvis", () => {
  test("elegirVozEspanola prefiere es-ES y las voces Natural", () => {
    const voces = [
      { name: "Google US English", lang: "en-US" },
      { name: "Paulina", lang: "es-MX", localService: true },
      { name: "Microsoft Elvira Online (Natural)", lang: "es-ES", localService: false },
      { name: "Monica", lang: "es-ES", localService: true },
    ];
    expect(elegirVozEspanola(voces).name).toBe("Microsoft Elvira Online (Natural)");
  });

  test("elegirVozEspanola cae a cualquier variante de español", () => {
    const voces = [
      { name: "Google US English", lang: "en-US" },
      { name: "Paulina", lang: "es-MX" },
    ];
    expect(elegirVozEspanola(voces).name).toBe("Paulina");
  });

  test("elegirVozEspanola devuelve null si no hay español", () => {
    expect(elegirVozEspanola([{ name: "X", lang: "en-GB" }])).toBeNull();
    expect(elegirVozEspanola([])).toBeNull();
    expect(elegirVozEspanola(null)).toBeNull();
  });

  test("textoHablable quita URLs y adornos: deletrearlos es insufrible", () => {
    expect(textoHablable("Míralo en https://example.com/a?b=1 — es **importante**"))
      .toBe("Míralo en (enlace) — es importante");
  });

  test("textoHablable acota la longitud", () => {
    expect(textoHablable("palabra ".repeat(200)).length).toBeLessThanOrEqual(600);
  });
});

describe("jarvisMotivoError", () => {
  test("un 404 apunta al despliegue, no a la red", () => {
    expect(jarvisMotivoError(404)).toContain("fly deploy");
  });

  test("sin conexión se distingue de un error del backend", () => {
    expect(jarvisMotivoError(0)).toContain("conectar");
  });

  test("un 503 enseña el detalle del backend", () => {
    expect(jarvisMotivoError(503, "falta OPENAI_API_KEY")).toBe("falta OPENAI_API_KEY");
  });

  test("un 503 sin detalle sigue diciendo algo útil", () => {
    expect(jarvisMotivoError(503)).toContain("OPENAI_API_KEY");
  });

  test("el 429 invita a esperar, que es lo único que arregla un rate limit", () => {
    expect(jarvisMotivoError(429)).toContain("Espera");
  });

  test("los 5xx mandan al registro", () => {
    expect(jarvisMotivoError(500)).toContain("registro");
    expect(jarvisMotivoError(502)).toContain("502");
  });

  test("un código desconocido no se queda mudo", () => {
    expect(jarvisMotivoError(418)).toContain("418");
  });
});

describe("jarvisEtiquetaAccion — lo que se aprueba con un botón", () => {
  const contexto = {
    eventos: [{ id: "ev1", title: "Entrega de Sistemas" }],
    ideas:   [{ id: "id1", key: "Llamar al dentista" }],
  };

  test("un evento se nombra por su título real, no por su id", () => {
    // El id de Graph es ilegible: sin traducirlo, confirmar sería aprobar a ciegas. Y el
    // nombre no puede venir del modelo, que es justo de quien hay que desconfiar aquí.
    const out = jarvisEtiquetaAccion(
      { herramienta: "borrar_evento", argumentos: { evento_id: "ev1" } }, contexto);
    expect(out).toContain("Entrega de Sistemas");
  });

  test("si el id no está en la lista cargada, se dice", () => {
    const out = jarvisEtiquetaAccion(
      { herramienta: "borrar_evento", argumentos: { evento_id: "otro" } }, contexto);
    expect(out).toContain("no está en la lista");
  });

  test("editar enseña qué cambia", () => {
    const out = jarvisEtiquetaAccion({
      herramienta: "editar_evento",
      argumentos: { evento_id: "ev1", fecha: "2026-09-01", hora_inicio: "18:00" },
    }, contexto);
    expect(out).toContain("Entrega de Sistemas");
    expect(out).toContain("01/09/2026 a las 18:00");
  });

  test("editar sin ningún cambio no ofrece botón", () => {
    expect(jarvisEtiquetaAccion(
      { herramienta: "editar_evento", argumentos: { evento_id: "ev1" } }, contexto)).toBeNull();
  });

  test("una nota se nombra por su título", () => {
    expect(jarvisEtiquetaAccion(
      { herramienta: "borrar_idea", argumentos: { idea_id: "id1" } }, contexto))
      .toContain("Llamar al dentista");
  });

  test("conectar un MCP enseña nombre y URL, NUNCA el token", () => {
    const out = jarvisEtiquetaAccion({
      herramienta: "mcp_conectar",
      argumentos: { nombre: "github", url: "https://api.example/mcp", token: "ghp_secreto" },
    });
    expect(out).toContain("github");
    expect(out).toContain("https://api.example/mcp");
    expect(out).not.toContain("ghp_secreto");
  });

  test("una orden de casa enseña el servicio y la entidad tal cual viajan", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "casa_ordenar",
      argumentos: { servicio: "lock.unlock", entidad: "lock.puerta" },
    })).toBe("En casa: ejecutar lock.unlock sobre lock.puerta");
  });

  test("el encargo al programador dice qué, dónde y que no toca main", () => {
    const etiqueta = jarvisEtiquetaAccion({
      herramienta: "encargar_proyecto",
      argumentos: { titulo: "docs: README", encargo: "Añade una sección de instalación.", repo: "yo/repo" },
    });
    expect(etiqueta).toContain('"docs: README"');
    expect(etiqueta).toContain("sobre yo/repo");
    expect(etiqueta).toContain("sin tocar main");
    expect(jarvisEtiquetaAccion({ herramienta: "encargar_proyecto", argumentos: { titulo: "x" } }))
      .toBeNull();
  });

  test("jellyfin dice qué pone y dónde", () => {
    expect(jarvisEtiquetaAccion({
      herramienta: "jellyfin_reproducir",
      argumentos: { item_id: "a".repeat(32), titulo: "Dune", dispositivo: "tele" },
    })).toBe('Poner en Jellyfin "Dune" en "tele"');
    expect(jarvisEtiquetaAccion({
      herramienta: "jellyfin_reproducir", argumentos: { item_id: "a".repeat(32), titulo: "Dune" },
    })).toBe('Poner en Jellyfin "Dune" en el cliente que esté abierto');
    expect(jarvisEtiquetaAccion({ herramienta: "jellyfin_reproducir", argumentos: { titulo: "Dune" } }))
      .toBeNull();
  });

  test("cobrar dice lo que hace sin necesitar contexto", () => {
    expect(jarvisEtiquetaAccion({ herramienta: "cobrar_entrenamiento", argumentos: {} }))
      .toContain("cobradas");
  });

  test("sin los argumentos mínimos no hay botón", () => {
    expect(jarvisEtiquetaAccion({ herramienta: "mcp_conectar", argumentos: { nombre: "x" } })).toBeNull();
    expect(jarvisEtiquetaAccion({ herramienta: "borrar_idea", argumentos: {} })).toBeNull();
    expect(jarvisEtiquetaAccion({ herramienta: "casa_ordenar", argumentos: { servicio: "light.turn_on" } })).toBeNull();
  });
});

describe("esFinDeLlamada", () => {
  test("una despedida cuelga", () => {
    expect(esFinDeLlamada("adiós")).toBe(true);
    expect(esFinDeLlamada("Adios!")).toBe(true);
    expect(esFinDeLlamada("cuelga")).toBe(true);
    expect(esFinDeLlamada("hasta luego, gracias")).toBe(true);
  });

  test("una despedida dentro de una frase NO cuelga", () => {
    // Colgar por error a media conversación molesta más que tener que pulsar el botón.
    expect(esFinDeLlamada("dile adiós a las vacaciones")).toBe(false);
    expect(esFinDeLlamada("apunta que tengo que despedirme de Ana")).toBe(false);
  });

  test("el silencio no cuelga", () => {
    expect(esFinDeLlamada("")).toBe(false);
    expect(esFinDeLlamada(null)).toBe(false);
  });
});

describe("finanzas — formateo", () => {
  test("formatoEuros: miles a la española y signo opcional", () => {
    expect(formatoEuros(12500)).toBe("12.500 €");
    // Sin punto en los de cuatro cifras: es la regla del español, y la aplica el
    // propio Intl. No es un fallo del formateador.
    expect(formatoEuros(1234.56, { decimales: 2 })).toBe("1234,56 €");
    expect(formatoEuros(1500, { signo: true })).toBe("+1500 €");
    expect(formatoEuros(-50, { signo: true })).toBe("-50 €");
  });

  test("lo que no se sabe no es cero", () => {
    // El backend manda null cuando Indexa no dio el dato: pintarlo como 0 € sería
    // afirmar algo sobre el dinero de alguien que nadie ha comprobado.
    expect(formatoEuros(null)).toBe("—");
    expect(formatoEuros(undefined)).toBe("—");
    expect(formatoPorcentaje(null)).toBe("—");
    expect(formatoRentabilidad(null)).toBe("—");
    expect(formatoEuros(0)).toBe("0 €");
  });

  test("formatoPorcentaje y formatoRentabilidad no son lo mismo", () => {
    // El primero recibe porcentajes; el segundo, las fracciones que da Indexa.
    expect(formatoPorcentaje(13.64)).toBe("13,6 %");
    expect(formatoPorcentaje(13.64, { signo: true })).toBe("+13,6 %");
    expect(formatoRentabilidad(0.0523)).toBe("5,2 %");
    expect(formatoRentabilidad(0.0523, { decimales: 2 })).toBe("5,23 %");
  });
});

describe("mezclaCartera", () => {
  test("reparte en porcentaje y mantiene el orden fijo", () => {
    const tramos = mezclaCartera({ efectivo: 250, bonos: 3250, acciones: 9000 });
    expect(tramos.map(t => t.clase)).toEqual(["acciones", "bonos", "efectivo"]);
    expect(tramos[0].pct).toBeCloseTo(72, 0);
    expect(tramos.reduce((a, t) => a + t.pct, 0)).toBeCloseTo(100, 5);
  });

  test("las clases vacías no salen y las desconocidas van al final", () => {
    const tramos = mezclaCartera({ acciones: 100, bonos: 0, cripto: 50 });
    expect(tramos.map(t => t.clase)).toEqual(["acciones", "cripto"]);
  });

  test("sin distribución no hay tramos", () => {
    expect(mezclaCartera(null)).toEqual([]);
    expect(mezclaCartera({})).toEqual([]);
  });
});

describe("variacionCartera", () => {
  test("compara contra el último día CON DATO, no contra ayer", () => {
    // Indexa no valora fines de semana: el lunes se compara con el viernes.
    const v = variacionCartera([
      { fecha: "2026-08-21", valor: 12400 },
      { fecha: "2026-08-24", valor: 12500 },
    ]);
    expect(v.desde).toBe("2026-08-21");
    expect(v.valor).toBe(100);
    expect(v.pct).toBeCloseTo(0.806, 2);
  });

  test("con un solo punto no hay variación que enseñar", () => {
    expect(variacionCartera([{ fecha: "2026-08-21", valor: 12400 }])).toBeNull();
    expect(variacionCartera([])).toBeNull();
    expect(variacionCartera(null)).toBeNull();
  });
});

describe("finanzas — lo que pusiste frente a lo que puso el mercado", () => {
  // Una serie diaria de `n` días desde `inicio`, con `f(i)` dando {valor, aportado}.
  const diaria = (inicio, n, f = () => ({ valor: 100, aportado: 90 })) => {
    const t0 = Date.parse(inicio);
    return Array.from({ length: n }, (_, i) => ({
      fecha: new Date(t0 + i * 86400000).toISOString().slice(0, 10), ...f(i),
    }));
  };
  const p = (fecha, valor, aportado) => ({ fecha, valor, aportado });

  describe("recortarSerie", () => {
    test("3M y 1A cuentan desde la fecha del último punto, no desde hoy", () => {
      // La serie acaba en enero: contando desde hoy, 3M saldría vacío.
      const serie = diaria("2024-12-01", 406);          // hasta el 10 de enero de 2026
      expect(serie[serie.length - 1].fecha).toBe("2026-01-10");
      const tres = recortarSerie({ serie }, "3m");
      expect(tres[0].fecha).toBe("2025-10-10");         // 92 días antes del último
      expect(tres[tres.length - 1].fecha).toBe("2026-01-10");
      const anio = recortarSerie({ serie }, "1a");
      expect(anio[0].fecha).toBe("2025-01-09");         // 366 días antes
      expect(anio).toHaveLength(367);
      // Sale con la forma del backend, sin campos internos.
      expect(Object.keys(tres[0]).sort()).toEqual(["aportado", "fecha", "valor"]);
    });

    test("«Todo» empalma la semanal con la diaria sin fechas repetidas y en orden", () => {
      const serie = diaria("2026-07-01", 20);
      const serieLarga = [
        p("2026-06-14", 80, 80), p("2026-06-21", 85, 80), p("2026-06-28", 90, 85),
        // Las semanas que ya cubre la diaria, incluida la última, que es su último punto.
        p("2026-07-05", 100, 90), p("2026-07-12", 100, 90), p("2026-07-20", 100, 90),
      ];
      const todo = recortarSerie({ serie, serieLarga }, "todo");
      const fechas = todo.map(x => x.fecha);
      expect(fechas.slice(0, 4)).toEqual(["2026-06-14", "2026-06-21", "2026-06-28", "2026-07-01"]);
      expect(fechas[fechas.length - 1]).toBe("2026-07-20");
      expect(new Set(fechas).size).toBe(fechas.length);
      expect([...fechas].sort()).toEqual(fechas);
      expect(todo).toHaveLength(3 + 20);
    });

    test("un rango que no existe devuelve la diaria, y sin datos no revienta", () => {
      const serie = diaria("2026-07-01", 5);
      expect(recortarSerie({ serie }, "5a")).toHaveLength(5);
      expect(recortarSerie({}, "3m")).toEqual([]);
      expect(recortarSerie(undefined, "todo")).toEqual([]);
      expect(RANGOS_CARTERA.map(r => r.id)).toEqual(["3m", "1a", "todo"]);
    });
  });

  describe("rangosDisponibles", () => {
    test("40 días son solo 3M: 1A enseñaría lo mismo", () => {
      expect(rangosDisponibles(diaria("2026-07-01", 40), [])).toEqual(["3m"]);
    });

    test("«Todo» solo si la semanal empieza antes que la diaria", () => {
      const serie = diaria("2026-07-01", 40);
      expect(rangosDisponibles(serie, [p("2026-05-03", 1, 1), p("2026-08-09", 1, 1)])).toEqual(["3m", "todo"]);
      expect(rangosDisponibles(serie, [p("2026-07-05", 1, 1), p("2026-08-09", 1, 1)])).toEqual(["3m"]);
      expect(rangosDisponibles(serie, null)).toEqual(["3m"]);
    });

    test("1A con más de 92 días de diaria; nada con menos de dos puntos", () => {
      expect(rangosDisponibles(diaria("2026-01-01", 120), null)).toEqual(["3m", "1a"]);
      expect(rangosDisponibles(diaria("2026-01-01", 1), null)).toEqual([]);
      expect(rangosDisponibles(null, null)).toEqual([]);
    });
  });

  describe("repartoRango", () => {
    test("una subida con aportación: el mercado es el cambio menos lo puesto", () => {
      const r = repartoRango([p("2026-01-02", 10000, 9000), p("2026-06-30", 10812, 9500)]);
      expect(r).toEqual({ desde: "2026-01-02", hasta: "2026-06-30", cambio: 812, aportado: 500, mercado: 312 });
    });

    test("una bajada sin aportar es toda del mercado", () => {
      const r = repartoRango([p("2026-01-02", 10000, 9000), p("2026-06-30", 9500, 9000)]);
      expect(r.cambio).toBe(-500);
      expect(r.aportado).toBe(0);
      expect(r.mercado).toBe(-500);
    });

    test("sin dos puntos con aportado no hay reparto", () => {
      expect(repartoRango([p("2026-01-02", 10000, 9000)])).toBeNull();
      expect(repartoRango([p("2026-01-02", 10000, null), p("2026-01-03", 10100, null)])).toBeNull();
      expect(repartoRango(null)).toBeNull();
    });

    test("los extremos sin aportado se saltan hasta el primero y el último con dato", () => {
      const r = repartoRango([
        p("2026-01-01", 1, null), p("2026-01-02", 10000, 9000),
        p("2026-01-03", 10300, 9100), p("2026-01-04", 99999, null),
      ]);
      expect(r).toEqual({ desde: "2026-01-02", hasta: "2026-01-03", cambio: 300, aportado: 100, mercado: 200 });
    });
  });

  describe("mayorCaida", () => {
    test("una caída recuperada: días NATURALES, con el fin de semana dentro", () => {
      const c = mayorCaida([
        p("2026-07-06", 10500, 10000),   // lunes, plusvalía 500
        p("2026-07-08", 11000, 10000),   // miércoles, pico: 1000
        p("2026-07-10", 10800, 10000),   // viernes, valle: 800
        p("2026-07-13", 11000, 10000),   // lunes: vuelve al pico
      ]);
      expect(c.desde).toBe("2026-07-08");
      expect(c.hasta).toBe("2026-07-10");
      expect(c.euros).toBe(-200);
      expect(c.pct).toBeCloseTo(-200 / 11000 * 100, 6);
      expect(c.recuperadaEn).toBe(3);                  // del viernes al lunes
    });

    test("una caída sin recuperar", () => {
      const c = mayorCaida([p("2026-07-06", 11000, 10000), p("2026-07-07", 10600, 10000), p("2026-07-08", 10900, 10000)]);
      expect(c.euros).toBe(-400);
      expect(c.recuperadaEn).toBeNull();
    });

    test("una aportación grande en plena caída no la tapa", () => {
      // El valor SUBE 4.500 € porque se metieron 5.000: la plusvalía baja 500.
      const c = mayorCaida([p("2026-07-06", 10000, 9000), p("2026-07-07", 14500, 14000)]);
      expect(c.euros).toBe(-500);
    });

    test("una retirada no crea una caída", () => {
      expect(mayorCaida([p("2026-07-06", 10000, 9000), p("2026-07-07", 8000, 7000)])).toBeNull();
    });

    test("un punto, o una serie que solo sube, no tienen caída", () => {
      expect(mayorCaida([p("2026-07-06", 10000, 9000)])).toBeNull();
      expect(mayorCaida(diaria("2026-07-01", 10, i => ({ valor: 100 + i, aportado: 90 })))).toBeNull();
      expect(mayorCaida(null)).toBeNull();
    });
  });

  describe("distanciaMaximo", () => {
    const puntos = [p("2026-03-12", 11340, 10000), p("2026-04-01", 11000, 10000)];

    test("en máximo cuando el último punto es el máximo", () => {
      const d = distanciaMaximo({ fecha: "2026-04-01", plusvalia: 1000 }, puntos);
      expect(d).toEqual({ fecha: "2026-04-01", euros: 0, esHoy: true });
    });

    test("a cuánto se está del máximo, en negativo", () => {
      const d = distanciaMaximo({ fecha: "2026-03-12", plusvalia: 1340 }, puntos);
      expect(d).toEqual({ fecha: "2026-03-12", euros: -340, esHoy: false });
    });

    test("sin máximo, o sin aportado, no hay distancia", () => {
      expect(distanciaMaximo(null, puntos)).toBeNull();
      expect(distanciaMaximo({ fecha: "2026-03-12", plusvalia: 1340 }, [p("2026-04-01", 1, null)])).toBeNull();
    });
  });

  describe("tramosRelleno", () => {
    test("todo por encima: un solo tramo verde", () => {
      const tr = tramosRelleno([p("2026-07-01", 110, 100), p("2026-07-02", 120, 100), p("2026-07-03", 115, 100)]);
      expect(tr).toHaveLength(1);
      expect(tr[0].positivo).toBe(true);
      expect(tr[0].puntos).toHaveLength(3);
      expect(tr[0].puntos[0]).toEqual({ t: Date.parse("2026-07-01"), valor: 110, aportado: 100 });
    });

    test("un cruce: dos tramos que comparten el punto interpolado", () => {
      const tr = tramosRelleno([p("2026-07-01", 110, 100), p("2026-07-03", 90, 100)]);
      expect(tr.map(x => x.positivo)).toEqual([true, false]);
      const cruce = tr[0].puntos[tr[0].puntos.length - 1];
      expect(tr[1].puntos[0]).toEqual(cruce);
      expect(cruce.t).toBe(Date.parse("2026-07-02"));  // a mitad: 110→90 corta 100 en medio
      expect(cruce.valor).toBe(cruce.aportado);
      expect(cruce.valor).toBeCloseTo(100, 9);
    });

    test("un día sin aportado parte los tramos", () => {
      const tr = tramosRelleno([
        p("2026-07-01", 110, 100), p("2026-07-02", 111, 100), p("2026-07-03", 112, null),
        p("2026-07-04", 113, 100), p("2026-07-05", 114, 100),
      ]);
      expect(tr).toHaveLength(2);
      expect(tr[0].puntos.map(x => x.valor)).toEqual([110, 111]);
      expect(tr[1].puntos.map(x => x.valor)).toEqual([113, 114]);
    });

    test("sin ningún aportado no hay relleno", () => {
      expect(tramosRelleno([p("2026-07-01", 110, null), p("2026-07-02", 111, null)])).toEqual([]);
      expect(tramosRelleno(null)).toEqual([]);
    });
  });

  describe("escalaGrafica", () => {
    test("X va por tiempo: 7 días y 1 día no quedan equiespaciados", () => {
      const puntos = [p("2026-07-01", 100, 90), p("2026-07-08", 110, 95), p("2026-07-09", 105, 95)];
      const { x } = escalaGrafica(puntos, 300, 110, 0);
      const [x0, x1, x2] = puntos.map(q => x(Date.parse(q.fecha)));
      expect(x0).toBe(0);
      expect(x2).toBe(300);
      expect(x1 - x0).toBeCloseTo(7 * (x2 - x1), 6);
    });

    test("Y entre el mínimo y el máximo de las dos líneas con aire, sin arrancar en 0", () => {
      const puntos = [p("2026-07-01", 10000, 9000), p("2026-07-02", 10500, null)];
      const { y, min, max } = escalaGrafica(puntos, 300, 110, 0);
      expect(min).toBe(9000);
      expect(max).toBe(10500);
      // Ni el mínimo toca el suelo ni el máximo el techo: hay un 6 % de margen.
      expect(y(9000)).toBeLessThan(110);
      expect(y(10500)).toBeGreaterThan(0);
      expect(y(9000) - y(10500)).toBeCloseTo(110 / 1.12, 6);
    });
  });
});

describe("repartoPatrimonio", () => {
  // Las tres fuentes con datos: Indexa (una porción aunque tenga dos cuentas), las dos
  // cuentas de Revolut por separado y los ETFs de la cartera manual.
  const _completo = () => ({
    finanzas: {
      configurado: true,
      total: { valor: 12000 },
      cuentas: [{ numero: "A", valor: 9000 }, { numero: "B", valor: 3000 }],
      revolut: {
        configurado: true, saldo: 270,
        cuentas: [{ nombre: "Cuenta de gasto", saldo: 120 }, { nombre: "Cuenta de ahorro", saldo: 150 }],
      },
    },
    carteraEtf: {
      etfs: [
        { ticker: "VWCE", nombre: "Vanguard FTSE All-World", participaciones: 20, valor_actual: 2500 },
        { ticker: "PPFB", nombre: "Oro",                    participaciones: 3.35886067, valor_actual: 250 },
      ],
    },
  });

  test("reparte las tres fuentes de mayor a menor y los pesos suman 100 %", () => {
    const { tramos, total, completo } = repartoPatrimonio(_completo());
    expect(tramos.map(t => t.etiqueta)).toEqual([
      "Indexa Capital", "Vanguard FTSE All-World", "Oro", "Cuenta de ahorro", "Cuenta de gasto",
    ]);
    expect(total).toBe(15020);
    expect(completo).toBe(true);
    expect(tramos[0].pct).toBeCloseTo(79.89, 1);
    expect(tramos.reduce((a, t) => a + t.pct, 0)).toBeCloseTo(100, 5);
  });

  test("Indexa va como UNA porción aunque tenga varias cuentas", () => {
    const { tramos } = repartoPatrimonio(_completo());
    expect(tramos.filter(t => t.id === "indexa")).toHaveLength(1);
    expect(tramos.find(t => t.id === "indexa").valor).toBe(12000);
  });

  test("con una sola cuenta de Revolut la porción se llama Revolut, no el nombre del banco", () => {
    const datos = _completo();
    datos.finanzas.revolut = { configurado: true, saldo: 80, cuentas: [{ nombre: "Current", saldo: 80 }] };
    const { tramos } = repartoPatrimonio(datos);
    expect(tramos.map(t => t.etiqueta)).toContain("Revolut");
    expect(tramos.map(t => t.etiqueta)).not.toContain("Current");
  });

  test("un ETF sin precio no vale 0 €: marca el reparto como incompleto y no entra", () => {
    const datos = _completo();
    datos.carteraEtf.etfs[1].valor_actual = null;
    const { tramos, completo } = repartoPatrimonio(datos);
    expect(completo).toBe(false);
    expect(tramos.map(t => t.etiqueta)).not.toContain("Oro");
    // Y los porcentajes son sobre lo que se sabe, no sobre un total inventado.
    expect(tramos.reduce((a, t) => a + t.pct, 0)).toBeCloseTo(100, 5);
  });

  test("un ETF dado de alta y sin comprar todavía no es un hueco", () => {
    const datos = _completo();
    datos.carteraEtf.etfs.push({ ticker: "NUEVO", nombre: "Recién dado de alta", participaciones: 0, valor_actual: null });
    expect(repartoPatrimonio(datos).completo).toBe(true);
  });

  test("una fuente caída marca el reparto como incompleto", () => {
    expect(repartoPatrimonio({ finanzas: { error: true }, carteraEtf: _completo().carteraEtf }).completo).toBe(false);
    expect(repartoPatrimonio({ finanzas: _completo().finanzas, carteraEtf: { error: true } }).completo).toBe(false);
  });

  test("sin token de Indexa no hay hueco: es una fuente que no existe", () => {
    const { tramos, completo } = repartoPatrimonio({
      finanzas: { configurado: false, motivo: "Falta el token" },
      carteraEtf: _completo().carteraEtf,
    });
    expect(completo).toBe(true);
    expect(tramos.map(t => t.etiqueta)).toEqual(["Vanguard FTSE All-World", "Oro"]);
  });

  test("sin nada que repartir no hay tramos", () => {
    expect(repartoPatrimonio({}).tramos).toEqual([]);
    expect(repartoPatrimonio().tramos).toEqual([]);
    expect(repartoPatrimonio({ finanzas: { configurado: true, total: { valor: 0 } } }).tramos).toEqual([]);
  });
});


describe("mantenimientoEstimado", () => {
  // Genera `dias` días consecutivos que acaban en `hasta`, con la ingesta fija y el
  // peso siguiendo una pendiente exacta. Sirve para comprobar que el número que sale
  // es el que dicta la aritmética, no "uno parecido".
  const _serie = ({ hasta = "2026-08-24", dias = 28, kcal = 2000, pesoInicial = 71,
                    kgPorSemana = 0, pesoCada = 1 } = {}) => {
    const dietary_energy = [], weight_body_mass = [];
    const base = new Date(`${hasta}T12:00:00Z`);
    for (let i = dias - 1; i >= 0; i--) {
      const d = new Date(base);
      d.setUTCDate(d.getUTCDate() - i);
      const fecha = d.toISOString().slice(0, 10);
      const transcurridos = dias - 1 - i;
      if (kcal != null) dietary_energy.push({ date: fecha, value: kcal });
      if (transcurridos % pesoCada === 0) {
        weight_body_mass.push({
          date: fecha,
          value: pesoInicial + (kgPorSemana / 7) * transcurridos,
        });
      }
    }
    return { dietary_energy, weight_body_mass };
  };

  test("peso estable: el mantenimiento es lo que se come", () => {
    const r = mantenimientoEstimado(_serie({ kcal: 2400, kgPorSemana: 0 }), { hoy: "2026-08-24" });
    expect(r.kcal).toBe(2400);
    expect(r.pendienteKgSemana).toBeCloseTo(0, 6);
    expect(r.falta).toBe(null);
  });

  test("adelgazando: el gasto está POR ENCIMA de la ingesta", () => {
    // −0,5 kg/semana son 0,5 × 7700 / 7 = 550 kcal/día de déficit.
    const r = mantenimientoEstimado(_serie({ kcal: 2000, kgPorSemana: -0.5 }), { hoy: "2026-08-24" });
    expect(r.kcal).toBe(2000 + Math.round(0.5 * KCAL_POR_KG / 7));
    expect(r.pendienteKgSemana).toBeCloseTo(-0.5, 6);
  });

  test("engordando: el gasto está POR DEBAJO de la ingesta", () => {
    const r = mantenimientoEstimado(_serie({ kcal: 3000, kgPorSemana: 0.25 }), { hoy: "2026-08-24" });
    expect(r.kcal).toBe(3000 - Math.round(0.25 * KCAL_POR_KG / 7));
  });

  test("una pesada rara no se lleva el número por delante", () => {
    // La misma ventana estable, pero con el último día 1,5 kg arriba por retención.
    // Restar la primera pesada a la última daría una pendiente disparatada; la
    // regresión reparte ese punto entre los otros veintisiete.
    const datos = _serie({ kcal: 2400, kgPorSemana: 0 });
    datos.weight_body_mass[datos.weight_body_mass.length - 1].value += 1.5;
    const r = mantenimientoEstimado(datos, { hoy: "2026-08-24" });
    expect(Math.abs(r.kcal - 2400)).toBeLessThan(200);
  });

  test("sin ingesta registrada no se inventa un número", () => {
    const r = mantenimientoEstimado(_serie({ kcal: null }), { hoy: "2026-08-24" });
    expect(r.kcal).toBe(null);
    expect(r.falta).toBe("ingesta");
    expect(r.diasIngesta).toBe(0);
  });

  test("con pocas pesadas tampoco", () => {
    const r = mantenimientoEstimado(_serie({ pesoCada: 20 }), { hoy: "2026-08-24" });
    expect(r.kcal).toBe(null);
    expect(r.falta).toBe("peso");
  });

  test("pesadas suficientes pero todas apelotonadas: falta recorrido", () => {
    // Seis pesadas en seis días seguidos dan una pendiente que es ruido, no tendencia.
    const datos = _serie({ kcal: 2400, pesoCada: 1 });
    datos.weight_body_mass = datos.weight_body_mass.filter(d => d.date >= "2026-08-19");
    const r = mantenimientoEstimado(datos, { hoy: "2026-08-24" });
    expect(r.kcal).toBe(null);
    expect(r.falta).toBe("recorrido");
  });

  test("un resultado imposible se descarta en vez de enseñarse", () => {
    // Báscula que manda libras: el peso "sube" 30 unidades y el TDEE se dispara.
    const r = mantenimientoEstimado(_serie({ kcal: 2000, kgPorSemana: -12 }), { hoy: "2026-08-24" });
    expect(r.kcal).toBe(null);
    expect(r.falta).toBe("datos");
  });

  test("la confianza baja cuando hay menos datos", () => {
    const completo = mantenimientoEstimado(_serie({ dias: 28, pesoCada: 1 }), { hoy: "2026-08-24" });
    expect(completo.confianza).toBe("alta");
    // 16 días de ingesta y 6 pesadas repartidas: llega a los mínimos, no a "media".
    const justo = mantenimientoEstimado(_serie({ dias: 16, pesoCada: 3 }), { hoy: "2026-08-24" });
    expect(justo.kcal).not.toBe(null);
    expect(justo.confianza).toBe("baja");
  });

  test("solo mira dentro de la ventana", () => {
    const datos = _serie({ dias: 28, kcal: 2400, kgPorSemana: 0 });
    datos.dietary_energy.unshift({ date: "2026-01-01", value: 9000 });
    const r = mantenimientoEstimado(datos, { hoy: "2026-08-24" });
    expect(r.diasIngesta).toBe(28);
    expect(r.kcal).toBe(2400);
  });
});


describe("corte por cambio de dispositivo", () => {
  // Serie diaria con un valor antes del corte y otro después, para que la referencia
  // salga distinta según se respete el corte o no.
  const _hrv = (desde, hasta, valor) => {
    const out = [];
    for (let d = new Date(`${desde}T12:00:00Z`); d <= new Date(`${hasta}T12:00:00Z`);
         d.setUTCDate(d.getUTCDate() + 1)) {
      out.push({ date: d.toISOString().slice(0, 10), value: valor });
    }
    return out;
  };

  test("baselinePersonal ignora los días anteriores al corte", () => {
    // 90 días a 60 bpm y luego 30 a 50: sin corte la mediana es la del reloj viejo.
    const serie = [..._hrv("2026-05-01", "2026-07-31", 60), ..._hrv("2026-08-01", "2026-08-23", 50)];
    const sinCorte = baselinePersonal(serie, "2026-08-24");
    expect(sinCorte.p50).toBe(60);

    const conCorte = baselinePersonal(serie, "2026-08-24", { corte: "2026-08-01", minDias: 10 });
    expect(conCorte.p50).toBe(50);
    expect(conCorte.n).toBe(23);
  });

  test("si el corte deja muy poca muestra, no se inventa una línea base", () => {
    // Cinco medidas no son un percentil: son la más baja de cinco. Devolver null hace
    // que quien llama caiga al umbral fijo, que es lo correcto mientras el aparato
    // nuevo no tenga historia propia.
    const serie = [..._hrv("2026-05-01", "2026-08-23", 60)];
    expect(baselinePersonal(serie, "2026-08-24", { corte: "2026-08-19" })).toBe(null);
  });

  test("un corte anterior a la ventana no cambia nada", () => {
    const serie = _hrv("2026-05-01", "2026-08-23", 60);
    const sin = baselinePersonal(serie, "2026-08-24");
    const con = baselinePersonal(serie, "2026-08-24", { corte: "2026-01-01" });
    expect(con.n).toBe(sin.n);
    expect(con.p50).toBe(sin.p50);
  });

  test("la referencia de HRV no cruza el corte", () => {
    // La ventana de referencia es D-14..D-8. Con el corte en medio, solo cuentan los
    // días posteriores; si no quedara ninguno, la referencia es null y el componente
    // se queda sin puntuar en vez de compararse con otro aparato.
    // Hace falta algo más que HRV para que el día llegue a puntuar: wellnessHistory
    // solo emite los días con score, y con una sola métrica no lo hay.
    const datos = {
      heart_rate_variability: [
        ..._hrv("2026-08-01", "2026-08-13", 40),   // reloj viejo
        ..._hrv("2026-08-14", "2026-08-24", 80),   // reloj nuevo
      ],
      sleep_analysis: _hrv("2026-08-01", "2026-08-24", 7.5),
      step_count:     _hrv("2026-08-01", "2026-08-24", 9000),
    };
    const ultimo = arr => arr[arr.length - 1];
    // Ventana de referencia del 24: D-14..D-8 = del 10 al 16, que cruza el corte.
    // Sin corte se promedian los cuatro días del aparato viejo (40) con los tres del
    // nuevo (80); con corte solo cuentan los tres del nuevo.
    //
    // La consecuencia es la que importa, y es la que se comprueba: sin corte, la HRV
    // del día (80) se compara contra 57 —una referencia medio hecha con el aparato
    // viejo, que medía más bajo— y se lleva los 12 puntos enteros como si el usuario
    // hubiera mejorado. Con el corte se compara contra 80, que es lo suyo de verdad,
    // y saca 8. El score REGALADO es justo el fallo que el corte evita.
    const sinCorte = ultimo(wellnessHistory(datos, { dias: 3, corte: null }));
    const conCorte = ultimo(wellnessHistory(datos, { dias: 3, corte: "2026-08-14" }));
    expect(sinCorte.value).toBeGreaterThan(conCorte.value);
  });
});


describe("metricasMuertas", () => {
  const _dias = (desde, hasta, valor) => {
    const out = [];
    for (let d = new Date(`${desde}T12:00:00Z`); d <= new Date(`${hasta}T12:00:00Z`);
         d.setUTCDate(d.getUTCDate() + 1)) {
      out.push({ date: d.toISOString().slice(0, 10), value: valor });
    }
    return out;
  };

  test("el catálogo cubre exactamente las etiquetas que emite el desglose", () => {
    // Espejo defensivo, como el de cero_es_dato en el backend: si alguien añade un
    // componente al score y se olvida de METRICAS_DEL_DESGLOSE, salta aquí y no en
    // producción con una fila que no se puede clasificar.
    const emitidas = wellnessBreakdown({
      isDaily: true, expectedByNow: 4,
      sleep: 7.5, work: 4, exercise: 40, steps: 9000, activeEnergy: 400,
      stand: 12, flights: 10, hrv: 80, hrvPrev: 75, rhr: 52,
      cardioRec: 30, vo2: 48, walkHr: 100, bodyFat: 16, daylight: 60, resp: 14,
    }).map(b => b.label);
    for (const etiqueta of emitidas) {
      expect(METRICAS_DEL_DESGLOSE, `falta "${etiqueta}" en METRICAS_DEL_DESGLOSE`)
        .toHaveProperty(etiqueta);
    }
    for (const clave of Object.keys(METRICAS_DEL_DESGLOSE)) {
      expect(emitidas, `"${clave}" sobra: el desglose ya no lo emite`).toContain(clave);
    }
  });

  test("una métrica que sigue llegando no está muerta", () => {
    const datos = { step_count: _dias("2026-08-01", "2026-08-24", 9000) };
    expect(metricasMuertas(datos, { hoy: "2026-08-24" }).has("🚶 Pasos")).toBe(false);
  });

  test("las que llevan la ventana entera sin nada sí", () => {
    const datos = { step_count: _dias("2026-08-01", "2026-08-24", 9000) };
    const muertas = metricasMuertas(datos, { hoy: "2026-08-24" });
    // Las que el Apple Watch DERIVA y ningún otro fabricante escribe.
    expect(muertas.has("🧍 De pie")).toBe(true);
    expect(muertas.has("💓 Recuperación cardio")).toBe(true);
    expect(muertas.has("☀️ Luz natural")).toBe(true);
  });

  test("un cero no cuenta como medida", () => {
    // El Atajo de iOS guardaba ceros los días sin reloj: si contaran, una métrica
    // muerta parecería viva para siempre.
    const datos = { apple_stand_hour: _dias("2026-08-01", "2026-08-24", 0) };
    expect(metricasMuertas(datos, { hoy: "2026-08-24" }).has("🧍 De pie")).toBe(true);
  });

  test("recién cambiado de aparato no se declara nada muerto", () => {
    // Sin `dias` de recorrido desde el corte no hay forma de saberlo, y dar por muerta
    // una métrica el primer día es tan falso como darla por viva.
    const datos = { step_count: _dias("2026-08-01", "2026-08-24", 9000) };
    const reciente = metricasMuertas(datos, { hoy: "2026-08-24", corte: "2026-08-20" });
    expect(reciente.size).toBe(0);
    // Con el corte ya fuera de la ventana, vuelve a poder afirmarse.
    const asentado = metricasMuertas(datos, { hoy: "2026-08-24", corte: "2026-08-01" });
    expect(asentado.has("🧍 De pie")).toBe(true);
  });

  test("los entrenos cuentan aunque su value sea el recuento en extra", () => {
    const datos = {
      workouts: [{ date: "2026-08-23", value: 0, extra: { workouts: [{ name: "Gimnasio" }] } }],
    };
    expect(metricasMuertas(datos, { hoy: "2026-08-24" }).has("💪 Entreno")).toBe(false);
  });

  test("la ventana por defecto son dos semanas", () => {
    expect(METRICA_MUERTA_DIAS).toBe(14);
  });

  test("tras un cambio de aparato bastan cinco días, si la métrica llegaba a diario", () => {
    // El cambio es una explicación: una métrica que llegaba todos los días y deja de
    // llegar justo el día que cambias de pulsera no es un hueco. Sin el corte estos
    // mismos datos no bastarían — la ventana larga no ha pasado.
    const datos = {
      step_count:       _dias("2026-08-01", "2026-08-24", 9000),
      apple_stand_hour: _dias("2026-08-01", "2026-08-19", 11),
    };
    const muertas = metricasMuertas(datos, { hoy: "2026-08-24", corte: "2026-08-20" });
    expect(muertas.has("🧍 De pie")).toBe(true);
    expect(muertas.has("🚶 Pasos")).toBe(false);
    // Sin corte no se puede afirmar: la ventana larga todavía ve días con dato.
    expect(metricasMuertas(datos, { hoy: "2026-08-24" }).has("🧍 De pie")).toBe(false);
  });

  test("la ventana corta no vale para las métricas esporádicas", () => {
    // El VO₂max o la recuperación cardíaca pueden pasarse cinco días sin dar señal con
    // el aparato VIEJO puesto: ahí cinco días no prueban nada.
    const datos = {
      step_count:     _dias("2026-08-01", "2026-08-24", 9000),
      cardio_recovery: [{ date: "2026-08-12", value: 30 }, { date: "2026-08-18", value: 28 }],
    };
    const muertas = metricasMuertas(datos, { hoy: "2026-08-24", corte: "2026-08-20" });
    expect(muertas.has("💓 Recuperación cardio")).toBe(false);
  });

  test("la ventana corta nunca mira días del aparato anterior", () => {
    // Con el corte de anteayer la ventana de cinco días no cabe entera después de él,
    // así que no se declara nada aunque la métrica lleve tiempo sin llegar.
    const datos = {
      step_count:       _dias("2026-08-01", "2026-08-24", 9000),
      apple_stand_hour: _dias("2026-08-01", "2026-08-19", 11),
    };
    expect(metricasMuertas(datos, { hoy: "2026-08-24", corte: "2026-08-23" }).size).toBe(0);
  });

  test("la ventana tras un cambio son cinco días", () => {
    expect(METRICA_MUERTA_DIAS_TRAS_CAMBIO).toBe(5);
  });
});

describe("fechaCambioSugerida", () => {
  const _dias = (desde, hasta, valor) => {
    const out = [];
    for (let d = new Date(`${desde}T12:00:00Z`); d <= new Date(`${hasta}T12:00:00Z`);
         d.setUTCDate(d.getUTCDate() + 1)) {
      out.push({ date: d.toISOString().slice(0, 10), value: valor });
    }
    return out;
  };

  test("varias métricas muertas a la vez, y el resto viva, es un cambio de aparato", () => {
    const datos = {
      step_count:               _dias("2026-08-01", "2026-08-24", 9000),
      sleep_analysis:           _dias("2026-08-01", "2026-08-24", 7.5),
      apple_stand_hour:         _dias("2026-08-01", "2026-08-19", 11),
      flights_climbed:          _dias("2026-08-01", "2026-08-19", 8),
      time_in_daylight:         _dias("2026-08-01", "2026-08-18", 40),
    };
    const s = fechaCambioSugerida(datos, { hoy: "2026-08-24" });
    // El primer día del aparato nuevo es el siguiente al último dato del viejo.
    expect(s.fecha).toBe("2026-08-20");
    expect(s.etiquetas).toContain("🧍 De pie");
    expect(s.etiquetas).toHaveLength(3);
  });

  test("si no llega NADA es que no llevas aparato, no que hayas cambiado", () => {
    const datos = {
      step_count:       _dias("2026-08-01", "2026-08-19", 9000),
      sleep_analysis:   _dias("2026-08-01", "2026-08-19", 7.5),
      apple_stand_hour: _dias("2026-08-01", "2026-08-19", 11),
    };
    expect(fechaCambioSugerida(datos, { hoy: "2026-08-24" })).toBe(null);
  });

  test("una sola métrica caída es una avería suya, no un cambio", () => {
    const datos = {
      step_count:       _dias("2026-08-01", "2026-08-24", 9000),
      sleep_analysis:   _dias("2026-08-01", "2026-08-24", 7.5),
      apple_stand_hour: _dias("2026-08-01", "2026-08-19", 11),
    };
    expect(fechaCambioSugerida(datos, { hoy: "2026-08-24" })).toBe(null);
  });

  test("un retraso de sync de un día no cuenta como cambio", () => {
    const datos = {
      step_count:       _dias("2026-08-01", "2026-08-24", 9000),
      apple_stand_hour: _dias("2026-08-01", "2026-08-23", 11),
      flights_climbed:  _dias("2026-08-01", "2026-08-23", 8),
      time_in_daylight: _dias("2026-08-01", "2026-08-23", 40),
    };
    expect(fechaCambioSugerida(datos, { hoy: "2026-08-24" })).toBe(null);
  });
});

describe("HRV promediada", () => {
  test("mediaReciente promedia los días con dato de la ventana", () => {
    const serie = [
      { date: "2026-08-22", value: 40 },
      { date: "2026-08-23", value: 50 },
      { date: "2026-08-24", value: 60 },
    ];
    expect(mediaReciente(serie, "2026-08-24")).toEqual({ valor: 50, n: 3 });
    // Un 0 es "no se midió", no un cero real.
    expect(mediaReciente([...serie.slice(0, 2), { date: "2026-08-24", value: 0 }], "2026-08-24"))
      .toEqual({ valor: 45, n: 2 });
    expect(mediaReciente(serie, "2026-08-24", { corte: "2026-08-24" })).toEqual({ valor: 60, n: 1 });
    expect(mediaReciente([], "2026-08-24")).toBe(null);
  });

  test("la ventana de suavizado son tres días", () => {
    expect(HRV_SUAVIZADO_DIAS).toBe(3);
  });

  test("refHrv va por fecha y respeta el corte de dispositivo", () => {
    // D-14..D-8 de 2026-08-24 es 2026-08-10..2026-08-16.
    const serie = [
      { date: "2026-08-10", value: 40 }, { date: "2026-08-16", value: 60 },
      { date: "2026-08-24", value: 99 },
    ];
    expect(refHrv(serie, "2026-08-24")).toBe(50);
    // Con el corte dentro de la ventana solo cuenta lo del aparato nuevo.
    expect(refHrv(serie, "2026-08-24", "2026-08-15")).toBe(60);
    // Y si el corte se la come entera, no hay referencia: el componente cae a "sin
    // referencia" en vez de compararse contra el aparato anterior.
    expect(refHrv(serie, "2026-08-24", "2026-08-20")).toBe(null);
  });

  test("el desglose dice cuando la HRV va promediada", () => {
    const fila = n => wellnessBreakdown({ isDaily: true, hrv: 55, hrvPrev: 50, hrvN: n })
      .find(b => b.label === "❤️ HRV");
    expect(fila(3).detail).toBe("55ms (media 3d) · ref 50ms");
    expect(fila(1).detail).toBe("55ms · ref 50ms");
  });
});

describe("confirmar hablando", () => {
  /* Por teléfono no hay botón. Antes de esto, decir «sí» a una acción propuesta mandaba
     el turno al modelo, que no puede ejecutar lo que está pendiente de confirmar y volvía
     a proponer lo mismo: un bucle del que no se salía hablando, y cada vuelta costaba una
     llamada al modelo. */
  test("un sí a secas confirma, con sus formas habituales", () => {
    for (const dicho of ["sí", "Sí.", "si", "vale", "Vale!", "venga", "dale", "adelante",
                         "hazlo", "confirmo", "ok", "de acuerdo", "sí, por favor",
                         "sí claro", "procede"]) {
      expect(esConfirmacionHablada(dicho)).toBe(true);
    }
  });

  test("es listo: un sí hazlo, un sí dale o un imperativo también valen (2026-11-18)", () => {
    for (const dicho of ["Sí, hazlo", "sí, dale", "Dale caña", "Por supuesto", "claro que sí",
                         "sí, sí, adelante", "perfecto, hazlo", "Llámala", "sí, bórralas",
                         "quítalas todas", "mándaselo", "Hazlo ya, por favor", "Sí señor"]) {
      expect(esConfirmacionHablada(dicho)).toBe(true);
    }
    for (const dicho of ["ni de coña", "cancélalo", "ahora no", "que va", "nunca"]) {
      expect(esNegacionHablada(dicho)).toBe(true);
    }
    // Las palabras de lo propuesto cuentan; las de otra cosa, no.
    expect(esConfirmacionHablada("sí, llama a Saioa", '{"nombre":"Saioa"}')).toBe(true);
    expect(esConfirmacionHablada("sí, llama a Saioa", '{"nombre":"Erik"}')).toBe(false);
    // Lo que acaba como un imperativo y no lo es no confirma nada.
    expect(esConfirmacionHablada("la pastilla")).toBe(false);
  });

  test("un no a secas descarta", () => {
    for (const dicho of ["no", "No.", "déjalo", "cancela", "olvídalo", "mejor no",
                         "no lo hagas", "no, gracias"]) {
      expect(esNegacionHablada(dicho)).toBe(true);
    }
  });

  test("un sí CON CONDICIONES no confirma: eso lo tiene que leer el modelo", () => {
    // Es el caso peligroso: ejecutar la propuesta original cuando lo que se ha pedido es
    // otra cosa. La lista es cerrada y se compara con la frase entera justo por esto.
    for (const dicho of ["sí, pero cambia el título",
                         "sí pero en la rama de pruebas",
                         "vale, y añade también el logo",
                         "sí, ¿cuánto tarda?",
                         "no sé, ¿tú qué harías?",
                         "no, mejor añade dos líneas"]) {
      expect(esConfirmacionHablada(dicho)).toBe(false);
      expect(esNegacionHablada(dicho)).toBe(false);
    }
  });

  test("las opiniones no son órdenes", () => {
    // "perfecto" o "correcto" se dicen al oír una propuesta sin haber decidido nada, y al
    // otro lado hay acciones de verdad. Que conteste el modelo.
    for (const dicho of ["perfecto", "correcto", "eso es", "exacto", "qué bien"]) {
      expect(esConfirmacionHablada(dicho)).toBe(false);
    }
  });

  test("no confunde una frase que EMPIEZA por sí con un sí", () => {
    expect(esConfirmacionHablada("si puedes, mira el calendario")).toBe(false);
    expect(esNegacionHablada("no tengo nada mañana, ¿verdad?")).toBe(false);
  });

  test("aguanta cómo llega una transcripción: sin tildes, con signos y con cortesías", () => {
    expect(esConfirmacionHablada("  SÍ,  por favor.  ")).toBe(true);
    expect(esConfirmacionHablada("¿sí?")).toBe(true);
    expect(esNegacionHablada("No, gracias.")).toBe(true);
  });

  test("lo vacío no decide nada", () => {
    for (const dicho of ["", "   ", null, undefined]) {
      expect(esConfirmacionHablada(dicho)).toBe(false);
      expect(esNegacionHablada(dicho)).toBe(false);
    }
  });
});

describe("alarmas de respaldo", () => {
  // El backend manda `cuando` ya en hora local ("YYYY-MM-DD HH:MM"): estos tests fijan
  // el "hoy" a mano para no depender del reloj de quien corra la suite.
  const HOY = new Date(2026, 8, 9, 22, 0);   // miércoles 9 de septiembre de 2026

  test("hoy y mañana se dicen con palabras", () => {
    expect(alarmaEnPalabras("2026-09-09 23:30", HOY)).toBe("hoy a las 23:30");
    expect(alarmaEnPalabras("2026-09-10 08:30", HOY)).toBe("mañana a las 08:30");
  });

  test("una alarma de madrugada sigue siendo 'mañana' aunque falte hora y media", () => {
    // Se compara por día del calendario, no por horas de diferencia: a las 23:00, las
    // 00:30 son mañana aunque queden noventa minutos.
    expect(alarmaEnPalabras("2026-09-10 00:30", HOY)).toBe("mañana a las 00:30");
  });

  test("más allá de mañana lleva el día de la semana", () => {
    expect(alarmaEnPalabras("2026-09-12 07:00", HOY)).toBe("el sáb 12 a las 07:00");
  });

  test("una fecha con otra forma no revienta, devuelve vacío", () => {
    expect(alarmaEnPalabras("mañana", HOY)).toBe("");
    expect(alarmaEnPalabras(null, HOY)).toBe("");
  });

  test("la hora siempre va en 24h y con dos dígitos", () => {
    // "8:30" a secas se lee como "las ocho y media" sin saber de cuál de las dos, y esa
    // duda en un despertador se paga durmiendo doce horas de más.
    expect(alarmaEnPalabras("2026-09-09 08:05", HOY)).toBe("hoy a las 08:05");
    expect(alarmaEnPalabras("2026-09-09 20:05", HOY)).toBe("hoy a las 20:05");
  });

  test("los días de una alarma semanal se dicen en palabras", () => {
    expect(alarmaRepeticionTexto([1])).toBe("todos los lunes");
    expect(alarmaRepeticionTexto([1, 3, 5])).toBe("los lunes, miércoles y viernes");
    expect(alarmaRepeticionTexto([1, 2, 3, 4, 5, 6, 7])).toBe("todos los días");
    expect(alarmaRepeticionTexto([])).toBe("");
    expect(alarmaRepeticionTexto(null)).toBe("");
    // Sábado y domingo son los únicos que cambian en plural: el resto ya acaba en -s y
    // por eso el fallo no se veía con los días de diario, que son los que se probaban.
    expect(alarmaRepeticionTexto([6])).toBe("todos los sábados");
    expect(alarmaRepeticionTexto([7])).toBe("todos los domingos");
    expect(alarmaRepeticionTexto([6, 7])).toBe("los sábados y domingos");
    expect(alarmaRepeticionTexto([5, 6])).toBe("los viernes y sábados");
  });

  test("una alarma que se repite se lee por sus días, no por su fecha", () => {
    // De una semanal lo que quieres saber es que suena todos los lunes; qué lunes en
    // concreto es la próxima vez no dice nada.
    expect(alarmaCuandoTexto({ cuando: "2026-09-14 07:00", repetir: [1] }, HOY))
      .toBe("todos los lunes a las 07:00");
    expect(alarmaCuandoTexto({ cuando: "2026-09-10 08:30", repetir: [] }, HOY))
      .toBe("mañana a las 08:30");
  });

  test("el estado se lee en una frase", () => {
    expect(alarmaEstadoTexto({ estado: "armada" })).toBe("puesta");
    // Varios días sin sonar: hasta cuándo, no «esta vez».
    const hoy = new Date(2026, 11, 25, 20);
    const dias = ["2026-12-28", "2026-12-29"];
    expect(alarmaEstadoTexto({ estado: "armada", saltada: true, no_suena_el: dias[0], no_suena_dias: dias,
      suena_de_nuevo: "2026-12-30 08:30" }, hoy)).toBe("no suena hasta el mié 30");
    expect(alarmaEstadoTexto({ estado: "armada", saltada: false, no_suena_el: dias[1] }, hoy))
      .toBe("puesta · no suena el mar 29");
    expect(alarmaEstadoTexto({ estado: "armada", saltada: true }, hoy)).toBe("esta vez no suena");
    expect(alarmaEstadoTexto({ estado: "avisada" })).toBe("esperando que confirmes");
    expect(alarmaEstadoTexto({ estado: "escalada", intentos: 3 })).toBe("insistiendo (3)");
    // «Déjame dormir»: sigue puesta, pero tiene que verse que esta vez no suena.
    expect(alarmaEstadoTexto({ estado: "armada", saltada: true })).toBe("esta vez no suena");
    // «5 min más»: callada, y dice cuándo vuelve.
    expect(alarmaEstadoTexto({ estado: "pospuesta", vuelve: "07:05" })).toBe("vuelve a sonar a las 07:05");
  });

  test("el día de «déjame dormir» se dice como se piensa", () => {
    expect(alarmaDormirDiaTexto("2026-09-10", HOY)).toBe("mañana");
    expect(alarmaDormirDiaTexto("2026-09-10", HOY, true)).toBe("Mañana");
    // Pulsado de madrugada, la alarma de las 07:00 es de hoy.
    expect(alarmaDormirDiaTexto("2026-09-10", new Date(2026, 8, 10, 1, 30))).toBe("hoy");
  });

  test("sonando distingue lo que ya avisó de lo que solo está puesto", () => {
    expect(alarmaSonando([{ estado: "armada" }])).toBeNull();
    expect(alarmaSonando([])).toBeNull();
    expect(alarmaSonando(null)).toBeNull();
    // Una que está insistiendo pesa más que una que solo está puesta, esté donde esté.
    expect(alarmaSonando([{ estado: "armada" }, { id: "x", estado: "escalada" }]).id).toBe("x");
    // Una pospuesta cuenta (va a volver y «Estoy despierto» la quita), pero lo que suena
    // de verdad va antes.
    expect(alarmaSonando([{ id: "p", estado: "pospuesta" }]).id).toBe("p");
    expect(alarmaSonando([{ id: "p", estado: "pospuesta" }, { id: "s", estado: "avisada" }]).id).toBe("s");
  });
});

describe("la decision de revision que llega por la url", () => {
  const id = "fa27dab6-f054-5982-bd86-994e5e8b151b";

  test("lee el id y la accion del boton «Arreglarlo»", () => {
    expect(revisionDeUrl(`?revision=${id}&accion=arreglar`)).toEqual({ id, accion: "arreglar" });
    expect(revisionDeUrl(`?accion=nada&revision=${id}`)).toEqual({ id, accion: "nada" });
  });

  test("sin los dos parametros no decide nada", () => {
    expect(revisionDeUrl("")).toBeNull();
    expect(revisionDeUrl(`?revision=${id}`)).toBeNull();
    expect(revisionDeUrl("?accion=arreglar")).toBeNull();
    expect(revisionDeUrl("?llamada=1")).toBeNull();
  });

  test("los dos valores viajan a una url del backend, asi que se validan", () => {
    expect(revisionDeUrl("?revision=../../algo&accion=arreglar")).toBeNull();
    // Una accion que el backend no acepta solo serviria para gastar un 422.
    expect(revisionDeUrl(`?revision=${id}&accion=desplegar`)).toBeNull();
  });
});

describe("isoHoy", () => {
  test("de madrugada sigue siendo hoy, no el día UTC de ayer", () => {
    // 00:30 del 24/09 en hora local: `toISOString()` daba el 23 en Europe/Madrid.
    expect(isoHoy(new Date(2026, 8, 24, 0, 30))).toBe("2026-09-24");
    expect(isoHoy(new Date(2026, 8, 24, 23, 59))).toBe("2026-09-24");
  });

  test("rellena con ceros", () => {
    expect(isoHoy(new Date(2026, 0, 5, 12, 0))).toBe("2026-01-05");
  });
});

// ── Tu año: mapa de calor, nota de sueño anclada y rachas ────────
const masDias = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

describe("tramo", () => {
  test("bordes exactos de cada tramo", () => {
    expect(tramo(85, TRAMOS_SUENO)).toBe(0);
    expect(tramo(84, TRAMOS_SUENO)).toBe(1);
    expect(tramo(55, TRAMOS_SUENO)).toBe(2);
    expect(tramo(54, TRAMOS_SUENO)).toBe(3);
    expect(tramo(80, TRAMOS_BIENESTAR)).toBe(0);
    expect(tramo(49, TRAMOS_BIENESTAR)).toBe(3);
  });

  test("sin valor no hay tramo", () => {
    expect(tramo(null, TRAMOS_SUENO)).toBe(null);
    expect(tramo(undefined, TRAMOS_SUENO)).toBe(null);
  });

  test("pasos", () => {
    expect(tramo(10000, TRAMOS_PASOS)).toBe(0);
    expect(tramo(9999, TRAMOS_PASOS)).toBe(1);
    expect(tramo(6000, TRAMOS_PASOS)).toBe(2);
    expect(tramo(5999, TRAMOS_PASOS)).toBe(3);
  });
});

describe("rejillaCalendario", () => {
  test("la última columna es la semana de hoy y lo posterior va marcado como futuro", () => {
    const r = rejillaCalendario({ hoy: "2026-01-01" });   // jueves
    expect(r.semanas).toHaveLength(53);
    const ultima = r.semanas[52];
    expect(ultima[0].fecha).toBe("2025-12-29");
    expect(ultima.filter(c => c.futuro).map(c => c.fecha)).toEqual(["2026-01-02", "2026-01-03", "2026-01-04"]);
    // Todas las columnas empiezan en lunes y la fila 0 es el lunes.
    for (const col of r.semanas) {
      expect(new Date(`${col[0].fecha}T12:00:00Z`).getUTCDay()).toBe(1);
      expect(col.map(c => c.fila)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
  });

  test("los cambios de hora no pierden ni duplican días", () => {
    // Cubre el 26/10/2025 y el 29/03/2026.
    const r = rejillaCalendario({ hoy: "2026-04-05" });
    const fechas = r.semanas.flat().map(c => c.fecha);
    expect(new Set(fechas).size).toBe(371);
    expect(fechas).toContain("2025-10-26");
    expect(fechas).toContain("2026-03-29");
    for (let i = 1; i < fechas.length; i++) expect(fechas[i]).toBe(masDias(fechas[i - 1], 1));
  });

  test("rotula «ene» en la columna del 1 de enero", () => {
    const r = rejillaCalendario({ hoy: "2026-01-01" });
    const cols = r.meses.filter(m => m.etiqueta === "ene").map(m => m.col);
    // El 1/1/2025 cae en la primera columna y el 1/1/2026 en la última.
    expect(cols).toEqual([0, 52]);
    expect(r.semanas[52].some(c => c.fecha === "2026-01-01")).toBe(true);
  });

  test("un mes cuyo día 1 aún no ha llegado no se rotula", () => {
    const r = rejillaCalendario({ hoy: "2026-09-29" });   // martes; el 1/10 es futuro
    expect(r.meses.some(m => m.col === 52 && m.etiqueta === "oct")).toBe(false);
  });

  test("fechas legibles", () => {
    expect(fechaLargaCorta("2026-03-14")).toBe("sáb 14 mar 2026");
    expect(fechaDiaMes("2026-03-04")).toBe("4 mar");
    expect(fechaLargaCorta("no")).toBe("");
  });
});

describe("refRecuperacion", () => {
  const D = "2026-03-31";
  const serie = (desde, hasta, valor) => {
    const out = [];
    for (let i = desde; i <= hasta; i++) out.push({ date: masDias(D, -i), value: typeof valor === "function" ? valor(i) : valor });
    return out;
  };

  test("ventana D-30..D-1: no incluye el propio día ni lo anterior a D-30", () => {
    const hrv = [...serie(1, SUENO_REF_DIAS, 50), { date: D, value: 999 }, { date: masDias(D, -31), value: 999 }];
    expect(refRecuperacion({ heart_rate_variability: hrv }, D).hrv).toBe(50);
  });

  test("respeta el corte de dispositivo", () => {
    const corte = masDias(D, -10);
    const hrv = serie(1, 30, i => (i > 10 ? 100 : 50));
    expect(refRecuperacion({ heart_rate_variability: hrv }, D, { corte }).hrv).toBe(50);
    expect(refRecuperacion({ heart_rate_variability: hrv }, D).hrv).toBeGreaterThan(50);
  });

  test("los ceros no cuentan y sin datos devuelve null", () => {
    const rhr = serie(1, 20, i => (i % 2 ? 0 : 60));
    const r = refRecuperacion({ resting_heart_rate: rhr }, D);
    expect(r.rhr).toBe(60);
    expect(r.hrv).toBe(null);
    expect(r.resp).toBe(null);
  });
});

describe("sleepHistory", () => {
  const INICIO = "2026-02-01";
  const noche = (fecha, value = 7.5, extra = {}) => ({ date: fecha, value, extra: { deep: 1.2, rem: 1.7, core: 4, awake: 0.3, ...extra } });

  // 40 días con HRV de 60 y la noche 35 con HRV de 40: una penalización clara.
  const base = () => {
    const d = { sleep_analysis: [], heart_rate_variability: [], resting_heart_rate: [] };
    for (let i = 0; i < 40; i++) {
      const f = masDias(INICIO, i);
      d.sleep_analysis.push(noche(f));
      d.heart_rate_variability.push({ date: f, value: i === 35 ? 40 : 60 });
      d.resting_heart_rate.push({ date: f, value: 55 });
    }
    return d;
  };
  const F = masDias(INICIO, 35);

  test("ANCLAJE: la nota de una noche no cambia al llegar datos posteriores", () => {
    const antes = sleepHistory(base(), { dias: 400 }).find(n => n.date === F);
    const d = base();
    // 60 días más con la HRV hundida: con la media de "todo lo cargado" bajaban la
    // referencia y la noche F dejaba de estar penalizada.
    for (let i = 40; i < 100; i++) {
      const f = masDias(INICIO, i);
      d.sleep_analysis.push(noche(f, 6));
      d.heart_rate_variability.push({ date: f, value: 20 });
      d.resting_heart_rate.push({ date: f, value: 70 });
    }
    const despues = sleepHistory(d, { dias: 400 }).find(n => n.date === F);
    expect(antes.recoveryMod).toBeLessThan(0);
    expect(despues.score).toBe(antes.score);
    expect(despues.recoveryMod).toBe(antes.recoveryMod);
  });

  test("una noche anulada sale marcada y sin nota", () => {
    const d = base();
    d.sleep_analysis[20] = noche(masDias(INICIO, 20), 8, { excluded: true });
    const n = sleepHistory(d, { dias: 400 }).find(x => x.date === masDias(INICIO, 20));
    expect(n.anulada).toBe(true);
    expect(n.score).toBe(null);
  });

  test("con el corte, la HRV anterior no entra en la referencia", () => {
    const d = base();
    // Antes del corte el aparato viejo medía 100: sin corte, la HRV de 60 de F saldría
    // como un desplome.
    for (let i = 0; i < 25; i++) d.heart_rate_variability[i].value = 100;
    d.heart_rate_variability[35].value = 60;
    const corte = masDias(INICIO, 25);
    const sin = sleepHistory(d, { dias: 400 }).find(n => n.date === F);
    const con = sleepHistory(d, { dias: 400, corte }).find(n => n.date === F);
    expect(con.recuperacion.ref.hrv).toBe(60);
    expect(con.recoveryMod).toBe(0);
    expect(sin.recoveryMod).toBeLessThan(0);
  });

  test("recoveryMod coincide con calcRecoveryMod a mano", () => {
    const d = base();
    d.respiratory_rate = [];
    for (let i = 0; i < 40; i++) d.respiratory_rate.push({ date: masDias(INICIO, i), value: i === 35 ? 17 : 14 });
    const n = sleepHistory(d, { dias: 400 }).find(x => x.date === F);
    expect(n.recoveryMod).toBe(calcRecoveryMod(40, 55, 17, 60, 55, 14));
    const e = d.sleep_analysis[35].extra;
    expect(n.score).toBe(sleepScore(7.5, e.deep, e.rem, e.awake, null, n.recoveryMod));
    expect(n.horas).toBe(7.5);
    expect(n.filas.length).toBeGreaterThan(0);
  });

  test("la noche de hoy usa el último valor conocido si aún no ha llegado el suyo", () => {
    const d = base();
    const hoy = masDias(INICIO, 40);
    d.sleep_analysis.push(noche(hoy));
    const sin = sleepHistory(d, { dias: 400 }).find(n => n.date === hoy);
    const con = sleepHistory(d, { dias: 400, hoy }).find(n => n.date === hoy);
    expect(sin.recuperacion.hrv).toBe(null);
    expect(con.recuperacion.hrv).toBe(60);
    // Y solo para hoy: una noche vieja sin su HRV no la toma prestada.
    d.heart_rate_variability.splice(30, 1);
    const vieja = sleepHistory(d, { dias: 400, hoy }).find(n => n.date === masDias(INICIO, 30));
    expect(vieja.recuperacion.hrv).toBe(null);
  });

  test("desgloseNoche: las filas principales suman exactamente la nota", () => {
    const d = base();
    d.sleep_analysis[35] = noche(F, 6.8);   // corta: entra el techo por duración
    const n = sleepHistory(d, { dias: 400 }).find(x => x.date === F);
    const filas = desgloseNoche(n);
    const suma = filas.filter(f => !f.indent).reduce((s, f) => s + f.pts, 0);
    expect(suma).toBe(n.score);
    expect(filas.some(f => f.label === "Recuperación")).toBe(true);
    expect(filas.find(f => f.label === "HRV").detail).toBe("40 vs 60 ms");
    expect(desgloseNoche({ ...n, anulada: true })).toEqual([]);
  });

  test("recorta a `dias` y ordena por fecha", () => {
    const d = base();
    d.sleep_analysis.reverse();
    const h = sleepHistory(d, { dias: 5 });
    expect(h.map(n => n.date)).toEqual([35, 36, 37, 38, 39].map(i => masDias(INICIO, i)));
    expect(sleepHistory({})).toEqual([]);
  });
});

describe("wellnessHistory con conDesglose", () => {
  const datos = () => {
    const sleep_analysis = [], step_count = [], resting_heart_rate = [];
    for (let i = 0; i < 5; i++) {
      const f = masDias("2026-05-01", i);
      sleep_analysis.push({ date: f, value: 7 + i * 0.2, extra: {} });
      step_count.push({ date: f, value: 6000 + i * 1000 });
      resting_heart_rate.push({ date: f, value: 55 });
    }
    return { sleep_analysis, step_count, resting_heart_rate };
  };

  test("trae el desglose y su total es el valor del punto", () => {
    const h = wellnessHistory(datos(), { conDesglose: true });
    expect(h.length).toBe(5);
    for (const p of h) {
      expect(Array.isArray(p.desglose)).toBe(true);
      expect(scoreFromBreakdown(p.desglose).score).toBe(p.value);
    }
  });

  test("sin la opción la forma no cambia", () => {
    for (const p of wellnessHistory(datos())) expect(p).not.toHaveProperty("desglose");
  });
});

describe("estadoCelda", () => {
  const F = "2026-06-10";

  test("bienestar: vacío, medido y sin reloj (con su valor, pero no como medido)", () => {
    expect(estadoCelda("bienestar", F, { bienestar: new Map() }).estado).toBe("vacio");
    const medido = estadoCelda("bienestar", F, { bienestar: new Map([[F, { date: F, value: 82, sinReloj: false }]]) });
    expect(medido).toMatchObject({ estado: "medido", valor: 82, tramo: 0 });
    const sin = estadoCelda("bienestar", F, { bienestar: new Map([[F, { date: F, value: 40, sinReloj: true }]]) });
    expect(sin.estado).toBe("sin_reloj");
    expect(sin.valor).toBe(40);
  });

  test("sueño: anulada, medida, sin fila con y sin reloj", () => {
    const anulada = new Map([[F, { date: F, anulada: true, score: null }]]);
    expect(estadoCelda("sueno", F, { sueno: anulada }).estado).toBe("anulada");
    const buena = new Map([[F, { date: F, anulada: false, score: 72 }]]);
    expect(estadoCelda("sueno", F, { sueno: buena })).toMatchObject({ estado: "medido", valor: 72, tramo: 1 });
    // Sin fila y con el reloj puesto esa noche: no hay nada que decir.
    expect(estadoCelda("sueno", F, { sueno: new Map(), reloj: { dias: { [F]: "ambos" } } }).estado).toBe("vacio");
    // Sin fila y sin reloj de noche: la noche no se pudo medir.
    expect(estadoCelda("sueno", F, { sueno: new Map(), reloj: { dias: { [F]: "sin_reloj" } } }).estado).toBe("sin_reloj");
    expect(estadoCelda("sueno", F, { sueno: new Map(), reloj: { dias: { [F]: "dia" } } }).estado).toBe("sin_reloj");
    // "sin_datos" es no saber: se queda en vacío.
    expect(estadoCelda("sueno", F, { sueno: new Map(), reloj: { dias: { [F]: "sin_datos" } } }).estado).toBe("vacio");
    expect(estadoCelda("sueno", F, { sueno: new Map() }).estado).toBe("vacio");
  });

  test("pasos: medidos, solo con el móvil y sin dato", () => {
    const pasos = new Map([[F, 9000]]);
    expect(estadoCelda("pasos", F, { pasos, reloj: { dias: { [F]: "dia" } } })).toMatchObject({ estado: "medido", valor: 9000, tramo: 1 });
    expect(estadoCelda("pasos", F, { pasos }).estado).toBe("medido");
    const sin = estadoCelda("pasos", F, { pasos, reloj: { dias: { [F]: "sin_reloj" } } });
    expect(sin.estado).toBe("sin_reloj");
    expect(sin.valor).toBe(9000);
    expect(estadoCelda("pasos", F, { pasos: new Map([[F, 0]]) }).estado).toBe("vacio");
    expect(estadoCelda("pasos", "2026-06-11", { pasos }).estado).toBe("vacio");
  });
});

describe("rachaSueno", () => {
  const INICIO = "2026-07-01";
  // Noches consecutivas desde INICIO: cada elemento son las horas, "anulada" o null (sin fila).
  const noches = lista => lista.map((h, i) => (h == null ? null : {
    date: masDias(INICIO, i), horas: h === "anulada" ? 8 : h, anulada: h === "anulada", score: null,
  })).filter(Boolean);
  const hoyDe = lista => masDias(INICIO, lista.length - 1);

  test("5 noches buenas + 1 sin reloj + 3 buenas: racha de 8 con 1 neutra", () => {
    const lista = [8, 8, 7.5, 7, 8, 7.5, 8, 8, 7.2];
    const reloj = { dias: {} };
    lista.forEach((_, i) => { reloj.dias[masDias(INICIO, i)] = i === 5 ? "sin_reloj" : "ambos"; });
    const r = rachaSueno(noches(lista), reloj, { hoy: hoyDe(lista) });
    expect(r.actual).toBe(8);
    expect(r.neutrasActual).toBe(1);
  });

  test("una noche anulada en medio no rompe", () => {
    const lista = [8, 8, "anulada", 8];
    expect(rachaSueno(noches(lista), null, { hoy: hoyDe(lista) })).toMatchObject({ actual: 3, neutrasActual: 1 });
  });

  test("una noche de 6 h rompe", () => {
    const lista = [8, 8, 6, 8];
    expect(rachaSueno(noches(lista), null, { hoy: hoyDe(lista) }).actual).toBe(1);
  });

  test(`más de ${RACHA_HUECO_MAX} noches seguidas sin dato cortan`, () => {
    const lista = [8, 8, 8, null, null, null, null, null, null, null, null, 8, 8];
    const r = rachaSueno(noches(lista), null, { hoy: hoyDe(lista) });
    expect(r.actual).toBe(2);
    expect(r.maxima).toBe(3);
    // Con siete de hueco, en cambio, sigue.
    const siete = [8, 8, 8, null, null, null, null, null, null, null, 8, 8];
    expect(rachaSueno(noches(siete), null, { hoy: hoyDe(siete) }).actual).toBe(5);
  });

  test("la máxima y sus fechas cuando la actual es menor", () => {
    const lista = [8, 8, 8, 8, 6, 8, 8];
    const r = rachaSueno(noches(lista), null, { hoy: hoyDe(lista) });
    expect(r.actual).toBe(2);
    expect(r.maxima).toBe(4);
    expect(r.maximaDesde).toBe(masDias(INICIO, 0));
    expect(r.maximaHasta).toBe(masDias(INICIO, 3));
  });

  test("hoy sin noche todavía no cuenta; una noche corta hoy sí rompe", () => {
    const lista = [8, 8, 8];
    const hoy = masDias(INICIO, 3);
    expect(rachaSueno(noches(lista), null, { hoy })).toMatchObject({ actual: 3, neutrasActual: 0 });
    expect(rachaSueno(noches([...lista, 5]), null, { hoy }).actual).toBe(0);
  });

  test("sin noches no hay racha", () => {
    expect(rachaSueno([], null, { hoy: INICIO })).toMatchObject({ actual: 0, maxima: 0, maximaDesde: null });
  });
});

describe("rachaPasos", () => {
  const INICIO = "2026-08-01";
  const serie = valores => valores.map((v, i) => ({ date: masDias(INICIO, i), value: v }));
  const relojCon = (n, sinReloj = []) => {
    const dias = {};
    for (let i = 0; i < n; i++) dias[masDias(INICIO, i)] = sinReloj.includes(i) ? "sin_reloj" : "dia";
    return { dias };
  };

  test("un día sin reloj con 5.000 pasos es neutro; con 9.000, suma", () => {
    const hoy = masDias(INICIO, 3);
    expect(rachaPasos(serie([9000, 5000, 9000]), relojCon(3, [1]), { hoy })).toMatchObject({ actual: 2, neutrasActual: 1 });
    expect(rachaPasos(serie([9000, 9000, 9000]), relojCon(3, [1]), { hoy }).actual).toBe(3);
  });

  test("un día con el reloj puesto por debajo de 8.000 rompe", () => {
    expect(rachaPasos(serie([9000, 5000, 9000]), relojCon(3), { hoy: masDias(INICIO, 2) }).actual).toBe(1);
  });

  test("hoy con 3.000 no rompe la racha de ayer; con 8.500, suma", () => {
    const hoy = masDias(INICIO, 2);
    expect(rachaPasos(serie([9000, 9000, 3000]), relojCon(3), { hoy }).actual).toBe(2);
    expect(rachaPasos(serie([9000, 9000, 8500]), relojCon(3), { hoy }).actual).toBe(3);
  });

  test("la regla general de racha: los neutros ni suman ni rompen", () => {
    const dias = [
      { fecha: "2026-01-01", valor: 1 }, { fecha: "2026-01-02", valor: 0, estado: "x" }, { fecha: "2026-01-03", valor: 1 },
    ];
    const r = racha(dias, { hoy: "2026-01-03", cumple: d => d.valor === 1, neutro: d => d.estado === "x" });
    expect(r).toMatchObject({ actual: 2, neutrasActual: 1, maxima: 2 });
  });
});

// Import aparte y no en la lista de arriba: es un bloque que se añadió solo, y así no
// hay que reordenar nada para leerlo.
import { fusionarConfigWidgets } from "../../src/lib/helpers";

describe("fusionarConfigWidgets", () => {
  const DEFAULTS = [
    { id: "jarvis",    label: "Jarvis",       visible: true, column: "left"  },
    { id: "siguiente", label: "Lo siguiente", visible: true, column: "left"  },
    { id: "timeline",  label: "Hoy",          visible: true, column: "left"  },
    { id: "weather",   label: "Clima",        visible: true, column: "left"  },
    { id: "training",  label: "Entrenamiento", visible: true, column: "right" },
  ];
  const COLUMNAS = { jarvis: "left", siguiente: "left", timeline: "left", weather: "left", training: "right" };
  const ids = cfg => cfg.map(w => w.id);

  test("sin config guardada, o vacía, salen los defaults (copiados)", () => {
    expect(fusionarConfigWidgets(null, DEFAULTS, COLUMNAS)).toEqual(DEFAULTS);
    const r = fusionarConfigWidgets([], DEFAULTS, COLUMNAS);
    expect(r).toEqual(DEFAULTS);
    expect(r[0]).not.toBe(DEFAULTS[0]);
  });

  test("el widget nuevo entra después de su predecesor, no al final", () => {
    const guardada = [
      { id: "jarvis", visible: true, column: "left" },
      { id: "timeline", visible: true, column: "left" },
      { id: "weather", visible: true, column: "left" },
      { id: "training", visible: true, column: "right" },
    ];
    const r = fusionarConfigWidgets(guardada, DEFAULTS, COLUMNAS);
    expect(ids(r)).toEqual(["jarvis", "siguiente", "timeline", "weather", "training"]);
    expect(r[1]).toEqual({ id: "siguiente", label: "Lo siguiente", visible: true, column: "left" });
  });

  test("se respeta el orden guardado", () => {
    const guardada = [
      { id: "training", column: "right" },
      { id: "weather" },
      { id: "jarvis" },
      { id: "timeline" },
    ];
    const r = fusionarConfigWidgets(guardada, DEFAULTS, COLUMNAS);
    expect(ids(r)).toEqual(["training", "weather", "jarvis", "siguiente", "timeline"]);
  });

  test("sin predecesor en la config, al principio; dos nuevos seguidos conservan su orden", () => {
    const r = fusionarConfigWidgets([{ id: "weather" }, { id: "training" }], DEFAULTS, COLUMNAS);
    expect(ids(r)).toEqual(["jarvis", "siguiente", "timeline", "weather", "training"]);
  });

  test("conserva widthPct, width y height, y sanea lo demás", () => {
    const guardada = [
      { id: "jarvis", label: "Viejo", visible: false, widthPct: 0.5, width: 300, height: 240 },
      { id: "timeline", widthPct: "ancho", height: null },
      { id: "obsoleto", label: "Ya no existe" },
    ];
    const r = fusionarConfigWidgets(guardada, DEFAULTS, COLUMNAS);
    expect(r[0]).toEqual({
      id: "jarvis", label: "Jarvis", visible: false, column: "left",
      width: 300, height: 240, widthPct: 0.5,
    });
    const hoy = r.find(w => w.id === "timeline");
    expect(hoy.widthPct).toBeUndefined();
    expect(hoy.height).toBeUndefined();
    // Lo que ya no está en los defaults se conserva tal cual estaba guardado.
    expect(r.find(w => w.id === "obsoleto").label).toBe("Ya no existe");
  });

  test("sin columna guardada cae en la de DEFAULT_COLUMNS, y si no, a la izquierda", () => {
    const r = fusionarConfigWidgets([{ id: "training" }, { id: "raro" }], DEFAULTS, COLUMNAS);
    expect(r.find(w => w.id === "training").column).toBe("right");
    expect(r.find(w => w.id === "raro").column).toBe("left");
  });

  test("se filtra el separador __split__", () => {
    const r = fusionarConfigWidgets([{ id: "jarvis" }, { id: "__split__" }, { id: "timeline" }], DEFAULTS, COLUMNAS);
    expect(ids(r)).not.toContain("__split__");
    expect(ids(r)).toEqual(["jarvis", "siguiente", "timeline", "weather", "training"]);
  });
});

describe("rescateNotaDeVoz", () => {
  test("con la transcripción en el error la devuelve para reintentar", () => {
    const r = rescateNotaDeVoz({ detail: { mensaje: "No se pudo guardar la idea", transcript: " comprar leche " } });
    expect(r.texto).toBe("comprar leche");
    expect(r.error).toContain("aquí tienes lo que dijiste");
  });

  test("sin transcripción no calla: da el motivo del backend", () => {
    const r = rescateNotaDeVoz({ detail: "No se pudo transcribir el audio" });
    expect(r.texto).toBe("");
    expect(r.error).toContain("No se pudo transcribir el audio");
  });

  test("sin respuesta legible también hay error", () => {
    const r = rescateNotaDeVoz(null);
    expect(r.texto).toBe("");
    expect(r.error).toBe("No se pudo guardar la nota de voz");
  });
});

// El widget de bienestar sacaba las medias «de la semana» con `slice(-7)` y el «vs semana
// pasada» del peso con el octavo registro hacia atrás: con una serie agujereada eso son
// las últimas siete MEDIDAS, no los últimos siete días. Las series de aquí tienen huecos a
// propósito, porque con una serie completa los dos cálculos coinciden y el fallo no se ve.
describe("bienestar: días, no registros", () => {
  const HOY = "2026-10-23";

  test("la vista «Hoy» solo puntúa con la fila de hoy", () => {
    const pasos = [
      { date: "2026-10-21", value: 12000 },
      { date: "2026-10-22", value: 9000 },   // ayer: no es hoy aunque sea la última
    ];
    expect(valorDelDia(pasos, HOY)).toBe(null);
    expect(valorDelDia([...pasos, { date: HOY, value: 3000 }], HOY)).toBe(3000);
    // Un 0 es «no se midió», como en el resto del módulo.
    expect(valorDelDia([...pasos, { date: HOY, value: 0 }], HOY)).toBe(null);
    expect(valorDelDia(null, HOY)).toBe(null);
  });

  test("la media de la semana cuenta los siete días que terminan hoy, no siete registros", () => {
    // Tres días esta semana y cuatro de hace un mes, cuando sí se llevaba el reloj.
    // `slice(-7)` los mezclaba y daba 70 como «media de la semana».
    const hrv = [
      { date: "2026-09-20", value: 90 }, { date: "2026-09-21", value: 90 },
      { date: "2026-09-22", value: 90 }, { date: "2026-09-23", value: 90 },
      { date: "2026-10-19", value: 40 }, { date: "2026-10-21", value: 50 },
      { date: "2026-10-23", value: 60 },
    ];
    expect(mediaDeLaSemana(hrv, HOY)).toBe(50);
    // El primer día de la ventana es hoy - 6.
    expect(mediaDeLaSemana([{ date: "2026-10-17", value: 70 }], HOY)).toBe(70);
    expect(mediaDeLaSemana([{ date: "2026-10-16", value: 70 }], HOY)).toBe(null);
    // Sin nada en la ventana no hay media: nunca la de hace un mes con otro nombre.
    expect(mediaDeLaSemana(hrv.slice(0, 4), HOY)).toBe(null);
    expect(BIENESTAR_SEMANA_DIAS).toBe(7);
  });

  test("las filas de la semana son las de esos siete días", () => {
    const sueno = [
      { date: "2026-09-30", value: 8 }, { date: "2026-10-20", value: 7.5 },
      { date: "2026-10-23", value: 6 },
    ];
    expect(filasDeLaSemana(sueno, HOY).map(d => d.date)).toEqual(["2026-10-20", "2026-10-23"]);
  });

  test("el peso se compara con la pesada más cercana a una semana antes, no con el octavo registro", () => {
    // Una pesada por semana: el octavo registro hacia atrás no existe y el código de
    // antes caía en el primero de todos, a tres semanas, llamándolo «semana pasada».
    const peso = [
      { date: "2026-10-02", value: 82 }, { date: "2026-10-09", value: 81 },
      { date: "2026-10-16", value: 80.5 }, { date: "2026-10-23", value: 80 },
    ];
    const c = cambioSemanal(peso);
    expect(c.valor).toBe(80);
    expect(c.delta).toBeCloseTo(-0.5);
    expect(c.diasAtras).toBe(7);
  });

  test("con pesadas diarias sale lo mismo que antes: hace siete días", () => {
    const peso = [];
    for (let i = 0; i < 12; i++) peso.push({ date: `2026-10-${String(12 + i).padStart(2, "0")}`, value: 80 - i * 0.1 });
    const c = cambioSemanal(peso);
    expect(c.diasAtras).toBe(7);
    expect(c.delta).toBeCloseTo(-0.7);
  });

  test("sin una pesada en torno a hace una semana no hay flecha", () => {
    // La anterior es de hace un mes: compararla y llamarlo «vs semana pasada» es mentir.
    const c = cambioSemanal([{ date: "2026-09-22", value: 83 }, { date: "2026-10-23", value: 80 }]);
    expect(c.valor).toBe(80);
    expect(c.delta).toBe(null);
    expect(c.diasAtras).toBe(null);
    // Dentro de la holgura sí, y dice cuántos días son de verdad.
    const holgada = cambioSemanal([{ date: "2026-10-14", value: 81 }, { date: "2026-10-23", value: 80 }]);
    expect(holgada.diasAtras).toBe(9);
    expect(holgada.delta).toBeCloseTo(-1);
    expect(CAMBIO_SEMANAL_HOLGURA).toBe(3);
  });

  test("un día sin pesada no mueve la flecha", () => {
    const peso = [
      { date: "2026-10-09", value: 81 }, { date: "2026-10-16", value: 80.5 },
      { date: "2026-10-22", value: 80 },
    ];
    const antes = cambioSemanal(peso);
    // Un día que llega sin medida (una fila a 0, o ninguna fila) no es una pesada:
    // la última sigue siendo la de ayer y su referencia, la misma.
    expect(cambioSemanal([...peso, { date: HOY, value: 0 }])).toEqual(antes);
    expect(antes.fecha).toBe("2026-10-22");
    expect(antes.delta).toBeCloseTo(-0.5);
    expect(cambioSemanal([])).toBe(null);
  });

  test("lo que el aparato no mide deja de puntuar, no solo de pintarse", () => {
    // El % de grasa lleva semanas sin llegar, pero el widget arrastra su último valor:
    // escondido en el tooltip y sumando en el total, el desglose no cuadraba.
    const desglose = wellnessBreakdown({ isDaily: true, sleep: 7.5, steps: 10000, bodyFat: 35 });
    const conGrasa = scoreFromBreakdown(desglose);
    const medible  = desgloseMedible(desglose, new Set(["⚖️ % Grasa"]));
    expect(medible.map(b => b.label)).not.toContain("⚖️ % Grasa");
    expect(scoreFromBreakdown(medible).score).toBeGreaterThan(conGrasa.score);
    expect(scoreFromBreakdown(medible).max).toBe(conGrasa.max - 4);
    // Sin nada que quitar, el desglose sale intacto.
    expect(desgloseMedible(desglose, new Set())).toEqual(desglose);
    expect(desgloseMedible(desglose, null)).toEqual(desglose);
  });

  test("el entreno nunca se da por no medido: no entrenar no es no tener sensor", () => {
    // Dos semanas sin entrenos ni minutos de ejercicio son también dos semanas sin ir
    // al gimnasio. Sacar el componente del total premiaría justo eso.
    const pasos = [];
    for (let i = 1; i <= 23; i++) pasos.push({ date: `2026-10-${String(i).padStart(2, "0")}`, value: 9000 });
    const muertas = metricasMuertas({ step_count: pasos }, { hoy: HOY });
    expect(muertas.has("💪 Entreno")).toBe(false);
    expect(muertas.has("🧍 De pie")).toBe(true);
  });
});

describe("textoErrorMicro", () => {
  const error = name => Object.assign(new Error("x"), { name });

  test("cada fallo de getUserMedia dice qué hacer", () => {
    expect(textoErrorMicro(error("NotAllowedError"))).toMatch(/Sin permiso del micrófono/);
    expect(textoErrorMicro(error("SecurityError"))).toMatch(/Sin permiso del micrófono/);
    expect(textoErrorMicro(error("NotFoundError"))).toBe("No hay ningún micrófono conectado");
    expect(textoErrorMicro(error("NotReadableError"))).toMatch(/ocupado/);
  });

  test("sin soporte manda a escribir, y lo desconocido no se calla", () => {
    expect(textoErrorMicro("sin_soporte")).toMatch(/escribe la idea/);
    expect(textoErrorMicro(error("RaroError"))).toBe("No se ha podido abrir el micrófono");
    expect(textoErrorMicro(undefined)).toBe("No se ha podido abrir el micrófono");
  });
});

describe("permisoNotificaciones", () => {
  test("lee el permiso de la API que le den", () => {
    expect(permisoNotificaciones({ permission: "granted" })).toBe("granted");
    expect(permisoNotificaciones({ permission: "denied" })).toBe("denied");
    expect(permisoNotificaciones({ permission: "default" })).toBe("default");
  });

  test("sin la API (Safari fuera de la PWA) no lanza: dice que no hay", () => {
    expect(permisoNotificaciones(null)).toBe("no_hay");
    expect(permisoNotificaciones({})).toBe("no_hay");
    const quePeta = { get permission() { throw new Error("no"); } };
    expect(permisoNotificaciones(quePeta)).toBe("no_hay");
  });
});
