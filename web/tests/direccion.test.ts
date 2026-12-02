import { describe, expect, it } from "vitest";
import { DireccionInvalida, esNombreValido, normalizarDireccion, normalizarMac } from "@/lib/api-estacion/direccion";

describe("normalizarDireccion", () => {
  it.each([
    ["192.168.1.40", "192.168.1.40"],
    [" Setops-Caja1.local ", "setops-caja1.local"],
    ["http://192.168.1.40/api/info", "192.168.1.40"],
    ["192.168.1.40:80", "192.168.1.40"],
    ["127.0.0.1:8081", "127.0.0.1:8081"],
    ["setops-caja2.local:8082", "setops-caja2.local:8082"],
  ])("%s -> %s", (entrada, esperada) => {
    expect(normalizarDireccion(entrada)).toBe(esperada);
  });

  it.each(["", "999.1.1.1", "caja 1", "host:0", "host:70000", "-malo.local"])("rechaza «%s»", (entrada) => {
    expect(() => normalizarDireccion(entrada)).toThrow(DireccionInvalida);
  });
});

describe("nombres y MAC", () => {
  it("valida nombres de estación", () => {
    expect(esNombreValido("caja1")).toBe(true);
    expect(esNombreValido("a")).toBe(true);
    expect(esNombreValido("-caja")).toBe(false);
    expect(esNombreValido("caja-")).toBe(false);
    expect(esNombreValido("x".repeat(25))).toBe(false);
  });

  it("normaliza la MAC a mayúsculas con dos puntos", () => {
    expect(normalizarMac("24:6f:28:a1:b2:c3")).toBe("24:6F:28:A1:B2:C3");
    expect(normalizarMac("24-6F-28-A1-B2-C3")).toBe("24:6F:28:A1:B2:C3");
    expect(normalizarMac("24:6F:28")).toBeNull();
  });
});
