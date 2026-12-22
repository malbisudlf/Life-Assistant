import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// Desde Node 25, `localStorage` existe en Node y vale undefined si no se le da un fichero, y
// vitest no lo pisa con el de jsdom: 113 tests caían en local mientras el CI (Node 22) iba.
if (!globalThis.localStorage && globalThis.jsdom) {
  for (const nombre of ["localStorage", "sessionStorage"]) {
    Object.defineProperty(globalThis, nombre, {
      value: globalThis.jsdom.window[nombre], configurable: true, writable: true,
    });
  }
}

// jsdom no implementa matchMedia — el Dashboard lo usa para detectar orientación
if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

// jsdom tampoco implementa Notification
if (!("Notification" in window)) {
  window.Notification = {
    permission: "denied",
    requestPermission: vi.fn().mockResolvedValue("denied"),
  };
}
