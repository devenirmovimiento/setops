// `exigirSesion()` con quien solo puede ver: la segunda capa, por si una acción no pasa por el proxy.
import { beforeEach, describe, expect, it, vi } from "vitest";

let cabeceras = new Headers();
vi.unmock("@/lib/acceso-servidor");
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => cabeceras }));

import { CABECERA_ACCESO, TEXTO_SOLO_VER } from "@/lib/acceso";
import { SoloLectura, exigirSesion } from "@/lib/sesion-servidor";

describe("exigirSesion con la cabecera de solo ver", () => {
  beforeEach(() => {
    delete process.env.SETOPS_CLAVE;
  });

  it("no deja escribir a quien solo puede ver; a los demás, sí", async () => {
    cabeceras = new Headers({ [CABECERA_ACCESO]: "ver" });
    const fallo = await exigirSesion().catch((e: unknown) => e);
    expect(fallo).toBeInstanceOf(SoloLectura);
    expect((fallo as Error).message).toBe(TEXTO_SOLO_VER);
    cabeceras = new Headers();
    await expect(exigirSesion()).resolves.toBeUndefined();
  });
});
