// La tabla «Solo desde el despliegue» de Sistema › Ajustes (src/lib/variables-despliegue.ts):
// cada variable con su estado, sin enseñar nunca el valor de un secreto.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GRUPOS_VARIABLES, VARIABLES_DESPLIEGUE, estadoVariable } from "@/lib/variables-despliegue";

const variable = (nombre: string) => VARIABLES_DESPLIEGUE.find((v) => v.nombre === nombre)!;

describe("variables del despliegue", () => {
  it("de un secreto solo dice si está definido", () => {
    const entorno = { SETOPS_CLAVE: "muy-secreta", SETOPS_API_TOKEN: "abc", SETOPS_NTFY_URL: "https://ntfy.sh/tema-secreto" };
    expect(estadoVariable(variable("SETOPS_CLAVE"), entorno)).toBe("Definida");
    expect(estadoVariable(variable("SETOPS_API_TOKEN"), entorno)).toBe("Definida");
    expect(estadoVariable(variable("SETOPS_NTFY_URL"), entorno)).toBe("Definida");
    expect(estadoVariable(variable("SETOPS_CLAVE"), {})).toBe("Sin definir");
    // Un valor de espacios es como no tenerla.
    expect(estadoVariable(variable("SETOPS_API_TOKEN"), { SETOPS_API_TOKEN: "  " })).toBe("Sin definir");
  });

  it("de lo que no es secreto dice el valor", () => {
    expect(estadoVariable(variable("SETOPS_RETENCION_DIAS"), { SETOPS_RETENCION_DIAS: "365" })).toBe("365");
    expect(estadoVariable(variable("SETOPS_BUSCAR_VERSIONES"), { SETOPS_BUSCAR_VERSIONES: "no" })).toBe("no");
    expect(estadoVariable(variable("SETOPS_TZ"), {})).toBe("Sin definir");
  });

  it("de una familia, cuántas de las suyas están cambiadas", () => {
    const alertas = variable("SETOPS_ALERTA_…");
    expect(estadoVariable(alertas, {})).toBe("Sin definir: las de fábrica");
    expect(estadoVariable(alertas, { SETOPS_ALERTA_WIFI_MIN: "10" })).toBe("1 cambiada");
    expect(estadoVariable(alertas, { SETOPS_ALERTA_WIFI_MIN: "10", SETOPS_ALERTA_BOMBA_MIN: "3", SETOPS_ALERTA_REPETIR_H: "" })).toBe("2 cambiadas");
  });

  it("todas son de un grupo, no se repiten y están en web/README.md", () => {
    const grupos = new Set(GRUPOS_VARIABLES.map((g) => g.id));
    const leeme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    expect(new Set(VARIABLES_DESPLIEGUE.map((v) => v.nombre)).size).toBe(VARIABLES_DESPLIEGUE.length);
    for (const v of VARIABLES_DESPLIEGUE) {
      expect(grupos.has(v.grupo), v.nombre).toBe(true);
      expect(leeme, v.nombre).toContain(v.nombre.replace("…", ""));
    }
  });
});
