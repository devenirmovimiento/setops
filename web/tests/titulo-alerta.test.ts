// El título de una alerta tal como se enseña (src/lib/titulo-alerta.ts): con mayúscula
// inicial, igual en todas partes, y sin más arreglos a mano sobre un título de alerta.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tituloAlerta } from "@/lib/titulo-alerta";

describe("tituloAlerta", () => {
  it("pone la mayúscula inicial y deja el resto como está", () => {
    expect(tituloAlerta("toca rellenar el depósito")).toBe("Toca rellenar el depósito");
    expect(tituloAlerta("humedad fuera de consigna")).toBe("Humedad fuera de consigna");
    expect(tituloAlerta("fallo del sensor SHT45")).toBe("Fallo del sensor SHT45");
    expect(tituloAlerta("Sin conexión")).toBe("Sin conexión");
    expect(tituloAlerta("ácaros en la caja")).toBe("Ácaros en la caja");
    expect(tituloAlerta("CO₂ alto")).toBe("CO₂ alto");
  });

  it("«pH» no pasa a «PH»", () => {
    expect(tituloAlerta("pH del agua fuera de su franja")).toBe("pH del agua fuera de su franja");
    expect(tituloAlerta("pH")).toBe("pH");
    expect(tituloAlerta("conductividad del agua fuera de su franja")).toBe("Conductividad del agua fuera de su franja");
  });

  it("vacío, vacío; y lo que no es letra, igual", () => {
    expect(tituloAlerta("")).toBe("");
    expect(tituloAlerta("3 arranques en 24 h")).toBe("3 arranques en 24 h");
    expect(tituloAlerta("«x» repetido")).toBe("«x» repetido");
  });
});

describe("sin mayúsculas puestas a mano sobre un título de alerta", () => {
  // Los sitios que pintan un título de alerta pasan por `tituloAlerta`, y ninguno lo arregla por su cuenta.
  const SITIOS = [
    "src/app/actividad/alertas/page.tsx",
    "src/app/componentes/alertas.tsx",
    "src/app/componentes/seccion-mantenimiento.tsx",
    "src/lib/avisos-agrupados.ts",
    "src/lib/centro-actividad.ts",
    "src/lib/pared.ts",
    "src/lib/que-toca.ts",
  ];
  it.each(SITIOS)("%s", (ruta) => {
    const fuente = readFileSync(join(__dirname, "..", ruta), "utf8");
    expect(fuente).toContain("tituloAlerta(");
    expect(fuente).not.toMatch(/(titulo|frase)(\[0\]|\.charAt\(0\))\.to(Locale)?UpperCase\(/);
  });
});
