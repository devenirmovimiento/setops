// El aviso anticipado contra cajas simuladas (simulador/ensayo-aviso.ts). Aquí, lo que no puede
// cambiar; la tabla entera, con `npx tsx scripts/ensayar-aviso-anticipado.ts`.

import { describe, expect, it } from "vitest";
import { ENSAYOS, ensayar } from "../simulador/ensayo-aviso";

describe("el aviso anticipado en cajas simuladas", { timeout: 120_000 }, () => {
  it("siete días de caja sana no dan ningún aviso", () => {
    expect(ENSAYOS["sana-setas"].dias).toBe(7);
    expect(ensayar(ENSAYOS["sana-setas"])).toMatchObject({ avisos: 0, llegadas: 0 });
  });

  it("en un verano caluroso da un aviso al día, antes de llegar", () => {
    const r = ensayar({ ...ENSAYOS["verano-pasa"], dias: 2 });
    expect(r).toMatchObject({ avisos: 2, aciertos: 2, llegadas: 2, avisadas: 2 });
    expect(Math.min(...r.antelacion_min)).toBeGreaterThan(60);
  });

  it("con aparato de frío que basta, ninguno", () => {
    expect(ensayar({ ...ENSAYOS["verano-con-frio"], dias: 2 })).toMatchObject({ avisos: 0, llegadas: 0 });
  });
});
