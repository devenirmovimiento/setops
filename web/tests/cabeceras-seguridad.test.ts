import { describe, expect, it } from "vitest";
import configuracion from "../next.config";
import { cabecerasSeguridad, politicaContenido } from "@/lib/cabeceras-seguridad";

function comoMapa(cabeceras: { key: string; value: string }[]): Map<string, string> {
  return new Map(cabeceras.map((c) => [c.key.toLowerCase(), c.value]));
}

describe("cabeceras de seguridad", () => {
  it("next.config.ts las pone en todas las rutas", async () => {
    const reglas = await configuracion.headers!();
    expect(reglas).toHaveLength(1);
    expect(reglas[0].source).toBe("/:ruta*");
    const cabeceras = comoMapa(reglas[0].headers);
    expect(cabeceras.get("x-content-type-options")).toBe("nosniff");
    expect(cabeceras.get("referrer-policy")).toBe("same-origin");
    expect(cabeceras.get("x-frame-options")).toBe("DENY");
    expect(cabeceras.get("permissions-policy")).toBe("camera=(), microphone=(), geolocation=()");
    expect(cabeceras.get("content-security-policy")).toBeDefined();
    // Se sirve por HTTP: nada de HSTS.
    expect(cabeceras.has("strict-transport-security")).toBe(false);
  });

  it("la política de producción es la estricta, sin 'unsafe-eval'", () => {
    expect(politicaContenido(false)).toBe(
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
        "script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; " +
        "form-action 'self'; base-uri 'self'",
    );
  });

  it("en desarrollo añade 'unsafe-eval' y WebSocket para la recarga en caliente", () => {
    const politica = comoMapa(cabecerasSeguridad(true)).get("content-security-policy")!;
    expect(politica).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(politica).toContain("connect-src 'self' ws: wss:");
    expect(politica).toContain("frame-ancestors 'none'");
  });

  it("la imagen de Home Assistant admite solo marcos de su misma dirección", () => {
    const cabeceras = comoMapa(cabecerasSeguridad(false, { enMarco: true }));
    expect(cabeceras.get("x-frame-options")).toBe("SAMEORIGIN");
    const politica = cabeceras.get("content-security-policy")!;
    expect(politica).toContain("frame-ancestors 'self'");
    expect(politica).not.toContain("frame-ancestors 'none'");
    // Lo demás, igual de estricto que sin marco.
    expect(politica.replace("frame-ancestors 'self'", "frame-ancestors 'none'")).toBe(politicaContenido(false));
  });

  it("sin SETOPS_HOME_ASSISTANT, next.config.ts prohíbe cualquier marco", async () => {
    // El test corre sin esa variable: es la configuración de cualquier imagen que no sea la de Home Assistant.
    expect(process.env.SETOPS_HOME_ASSISTANT ?? "").toBe("");
    const [regla] = await configuracion.headers!();
    const cabeceras = comoMapa(regla.headers);
    expect(cabeceras.get("x-frame-options")).toBe("DENY");
    expect(cabeceras.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
});
