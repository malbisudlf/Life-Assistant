/**
 * El widget «Anoche» con lo que deja el turno de Claude, montado de verdad: el trabajo se
 * puede leer, lo propuesto se anuncia y lo que descartó se ve. La cuenta y el orden, en
 * `turnoNoche.test.js`.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, waitFor, within } from "@testing-library/react";
import Dashboard from "../../src/components/Dashboard";

const PARTE = {
  fecha: "2026-12-27",
  frase: "Esta noche: 1 cosa que le he dejado preparada.",
  items: [
    { id: "1", area: "jarvis", titulo: "La cita del dentista pisa la clase", estado: "pendiente",
      detalle: "Hay hueco el jueves a las 17:00.",
      datos: { clave: "n1", por_que: "Es mañana.", propuesta: "Mandar por WhatsApp a Aimar" } },
    { id: "2", area: "correo", titulo: "Newsletter", estado: "pendiente", detalle: "ruido", datos: {} },
  ],
  claude: { descartados: [{ titulo: "Oferta de la óptica", motivo: "publicidad" }] },
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("la_token", "jwt-de-prueba");
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.fetch = vi.fn(async (url) => {
    const cuerpo = String(url).includes("/noche/parte") ? PARTE : {};
    const ok = String(url).includes("/noche/parte");
    return { status: ok ? 200 : 404, ok, headers: { get: () => null }, json: async () => cuerpo };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("«Anoche» con el turno de Claude", () => {
  test("enseña el trabajo, lo propuesto y lo descartado", async () => {
    const { container } = render(<Dashboard />);
    const card = await waitFor(() => {
      const c = container.querySelector('[data-card="noche"]');
      expect(c?.textContent).toContain("dentista");
      return c;
    }, { timeout: 15000 });
    const ver = within(card);
    expect(ver.getByText("Hay hueco el jueves a las 17:00.")).toBeInTheDocument();
    expect(ver.getByText(/Te lo pregunto en el móvil: Mandar por WhatsApp a Aimar/)).toBeInTheDocument();
    expect(ver.getByText(/Oferta de la óptica — publicidad/)).toBeInTheDocument();
    // El detalle de un correo sigue sin pintarse: ahí no es el trabajo.
    expect(ver.queryByText("ruido")).toBeNull();
  }, 20000);
});
