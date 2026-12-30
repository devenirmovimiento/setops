// La página «Perfiles» (src/app/perfiles/): crear un perfil propio desde cero, cambiarlo por su
// id (también el nombre) sin crear otro, la descripción de los propios (migración 50), el nombre
// de una copia, dónde se usa cada perfil (src/lib/perfiles-usos.ts) y que no se borre uno que
// usa una receta o un cultivo en curso. «Guardar como perfil propio» de una estación
// (`guardarPerfil`, por nombre) sigue igual.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { leerPerfilDeFormulario, mensajeDeDetalle } from "@/lib/consignas-formulario";
import { cerrarCultivo, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  PERFILES_PREDEFINIDOS,
  PerfilInvalido,
  actualizarPerfil,
  buscarPerfil,
  crearPerfil,
  guardarPerfil,
  idPropioDe,
  listarPerfilesPropios,
  nombreDeCopiaPerfil,
  type DatosPerfil,
} from "@/lib/perfiles";
import { PerfilEnUso, borrarPerfilSinUso, enUso, textoUsos, usosDePerfil } from "@/lib/perfiles-usos";
import { cancelarProgramacion, programar } from "@/lib/programaciones";
import { guardarReceta } from "@/lib/recetas";

const GIRGOLA = PERFILES_PREDEFINIDOS[1];
const AHORA = 1_766_000_000;

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
});
afterEach(() => db.close());

function datos(extra: Partial<DatosPerfil> = {}): DatosPerfil {
  return { nombre: "Gírgola de invierno", descripcion: "Más fresca", consignas: GIRGOLA.consignas, noche: null, ...extra };
}

function estacion(nombre = "caja1"): number {
  return Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES (?, ?, ?, 'manual', 8)").run(`mac-${nombre}`, nombre, "127.0.0.1:1")
      .lastInsertRowid,
  );
}

describe("crear y cambiar un perfil propio por su id", () => {
  it("crea uno desde cero con descripción y variante de noche", () => {
    const noche = { activa: true, dia_desde: "8:00", noche_desde: "21:30", consignas: { ...GIRGOLA.consignas, temperatura: { objetivo_c: 15, banda_c: 1 } } };
    const p = crearPerfil(datos({ nombre: "  Gírgola   de invierno ", noche }), db);
    expect(p).toMatchObject({ nombre: "Gírgola de invierno", descripcion: "Más fresca", propio: true });
    expect(p.noche).toMatchObject({ activa: true, dia_desde_min: 480, noche_desde_min: 21 * 60 + 30 });
    expect(p.noche?.consignas.temperatura.objetivo_c).toBe(15);
    expect(buscarPerfil(p.id, db)).toEqual(p);
  });

  it("no sustituye por nombre: un nombre repetido (sin distinguir mayúsculas ni en las tildes) o de un predefinido es un error", () => {
    crearPerfil(datos({ nombre: "Gírgola de invierno" }), db);
    expect(() => crearPerfil(datos({ nombre: "GÍRGOLA DE INVIERNO" }), db)).toThrow(/Ya tienes un perfil/);
    expect(() => crearPerfil(datos({ nombre: GIRGOLA.nombre.toUpperCase() }), db)).toThrow(/predefinido/);
    expect(() => crearPerfil(datos({ nombre: " " }), db)).toThrow(PerfilInvalido);
    expect(() => crearPerfil(datos({ descripcion: "x".repeat(301) }), db)).toThrow(/descripción/);
    expect(listarPerfilesPropios(db)).toHaveLength(1);
  });

  it("los valores fuera de rango no se guardan y dicen qué campo", () => {
    let error: PerfilInvalido | null = null;
    try {
      crearPerfil(datos({ consignas: { ...GIRGOLA.consignas, humedad: { objetivo_pct: 99, banda_pct: 5 } } }), db);
    } catch (e) {
      error = e as PerfilInvalido;
    }
    expect(error?.detalles.map(mensajeDeDetalle)).toContain("HR objetivo: debe estar entre 30 y 98 %");
    expect(listarPerfilesPropios(db)).toEqual([]);
  });

  it("cambia el nombre, la descripción, los valores y la noche del mismo perfil, sin crear otro", () => {
    const p = crearPerfil(datos(), db);
    const id = idPropioDe(p.id)!;
    const cambiado = actualizarPerfil(
      id,
      datos({
        nombre: "Gírgola fría",
        descripcion: "",
        consignas: { ...GIRGOLA.consignas, co2: { maximo_ppm: 1100 } },
        noche: { activa: false, dia_desde: "7:00", noche_desde: "19:00", consignas: GIRGOLA.consignas },
      }),
      db,
    );
    expect(cambiado.id).toBe(p.id);
    expect(cambiado).toMatchObject({ nombre: "Gírgola fría", descripcion: "" });
    expect(cambiado.consignas.co2.maximo_ppm).toBe(1100);
    expect(cambiado.noche).toMatchObject({ activa: false, dia_desde_min: 420 });
    expect(listarPerfilesPropios(db).map((x) => x.nombre)).toEqual(["Gírgola fría"]);
    // Cambiar solo las mayúsculas del propio nombre vale; quitarle la noche, también.
    expect(actualizarPerfil(id, datos({ nombre: "GÍRGOLA FRÍA" }), db)).toMatchObject({ nombre: "GÍRGOLA FRÍA", noche: null });
  });

  it("no deja ponerle el nombre de otro propio ni cambiar uno que no existe", () => {
    const a = crearPerfil(datos({ nombre: "A" }), db);
    crearPerfil(datos({ nombre: "B" }), db);
    expect(() => actualizarPerfil(idPropioDe(a.id)!, datos({ nombre: "b" }), db)).toThrow(/otro perfil que se llama «B»/);
    expect(() => actualizarPerfil(999, datos(), db)).toThrow(/ya no existe/);
    expect(idPropioDe(GIRGOLA.id)).toBeNull();
  });

  it("«Guardar como perfil propio» de una estación sigue sustituyendo por nombre y no toca la descripción", () => {
    const p = crearPerfil(datos({ nombre: "Rosa" }), db);
    const { perfil, nuevo } = guardarPerfil("rosa", { ...GIRGOLA.consignas, co2: { maximo_ppm: 950 } }, db);
    expect(nuevo).toBe(false);
    expect(perfil).toMatchObject({ id: p.id, descripcion: "Más fresca" });
    expect(perfil.consignas.co2.maximo_ppm).toBe(950);
    expect(guardarPerfil("Otro", GIRGOLA.consignas, db).perfil.descripcion).toBe("");
  });

  it("el nombre de una copia lleva «(copia)», numerada si ya está cogida y sin pasar de 60 caracteres", () => {
    expect(nombreDeCopiaPerfil("Gírgola", [])).toBe("Gírgola (copia)");
    expect(nombreDeCopiaPerfil("Gírgola", ["gírgola (COPIA)"])).toBe("Gírgola (copia 2)");
    const largo = nombreDeCopiaPerfil("x".repeat(60), []);
    expect(largo).toHaveLength(60);
    expect(largo.endsWith(" (copia)")).toBe(true);
  });
});

describe("el formulario de un perfil", () => {
  function formulario(campos: Record<string, string>): FormData {
    const f = new FormData();
    for (const [k, v] of Object.entries(campos)) f.set(k, v);
    return f;
  }
  const DIA = {
    "humedad.objetivo_pct": "90",
    "humedad.banda_pct": "4,5",
    "co2.maximo_ppm": "900",
    "temperatura.objetivo_c": "21",
    "temperatura.banda_c": "1,5",
    "renovacion.periodo_s": "900",
    "renovacion.duracion_s": "60",
  };
  const NOCHE = Object.fromEntries(Object.entries(DIA).map(([k, v]) => [`noche.${k}`, v]));

  it("lee el día con coma decimal y la noche activada", () => {
    const r = leerPerfilDeFormulario(formulario({ ...DIA, ...NOCHE, noche_activa: "si", "noche.dia_desde": "08:00", "noche.noche_desde": "20:00" }));
    expect(r.errores).toEqual([]);
    expect(r.consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 4.5, maxima_pct: null, vpd_objetivo_kpa: null });
    expect(r.noche).toMatchObject({ activa: true, dia_desde: "08:00", noche_desde: "20:00" });
  });

  it("la noche desactivada y a medio rellenar no es un error: no se guarda", () => {
    const r = leerPerfilDeFormulario(formulario({ ...DIA, "noche.humedad.objetivo_pct": "" }));
    expect(r.errores).toEqual([]);
    expect(r.noche).toBeNull();
    const activa = leerPerfilDeFormulario(formulario({ ...DIA, noche_activa: "si", "noche.humedad.objetivo_pct": "abc" }));
    expect(activa.errores.map((e) => e.campo)).toContain("noche.humedad.objetivo_pct");
  });
});

describe("dónde se usa un perfil y borrarlo", () => {
  it("cuenta las recetas (con sus fases) y los cultivos en curso que lo tienen ahora o programado", () => {
    const p = crearPerfil(datos(), db);
    guardarReceta(
      {
        nombre: "Mi receta",
        descripcion: "",
        fases: [
          { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 10, tareas: [] },
          { nombre: "Fructificación", perfil: p.id, dias: null, tareas: [] },
        ],
      },
      null,
      db,
    );
    const caja = estacion();
    const ahora = crearCultivo(caja, { nombre: "Gírgola A", inicio: AHORA }, db);
    const luego = crearCultivo(caja, { nombre: "Gírgola B", inicio: AHORA }, db);
    const cerrado = crearCultivo(caja, { nombre: "Gírgola C", inicio: AHORA }, db);
    const aplicada = programar(ahora.id, { perfil: p.id, cuando: AHORA + 60 }, AHORA, db);
    db.prepare("UPDATE programaciones SET estado = 'aplicada' WHERE id = ?").run(aplicada.id);
    programar(luego.id, { perfil: p.id, cuando: AHORA + 86_400 }, AHORA, db);
    const cancelada = programar(luego.id, { perfil: GIRGOLA.id, cuando: AHORA + 3600 }, AHORA, db);
    cancelarProgramacion(cancelada.id, AHORA, db);
    programar(cerrado.id, { perfil: p.id, cuando: AHORA + 86_400 }, AHORA, db);
    cerrarCultivo(cerrado.id, AHORA + 10, db);

    const usos = usosDePerfil(p.id, db);
    expect(usos.recetas).toEqual([{ id: expect.stringMatching(/^propia:/), nombre: "Mi receta", propia: true, fases: ["Fructificación"] }]);
    expect(usos.cultivos).toEqual([
      { id: ahora.id, nombre: "Gírgola A", estacion: "caja1", ahora: true, programado: false },
      { id: luego.id, nombre: "Gírgola B", estacion: "caja1", ahora: false, programado: true },
    ]);
    expect(textoUsos(usos)).toBe("la receta «Mi receta», el cultivo «Gírgola A» y el cultivo «Gírgola B»");
    // El predefinido de la incubación lo usan sus recetas predefinidas y esta; la cancelada no cuenta.
    expect(usosDePerfil("predefinido:incubacion", db).recetas.map((r) => r.nombre)).toContain("Mi receta");
    expect(usosDePerfil(GIRGOLA.id, db).cultivos).toEqual([]);
  });

  it("no borra un perfil en uso (lo dice) y borra uno que no se usa", () => {
    const usado = crearPerfil(datos({ nombre: "Usado" }), db);
    const libre = crearPerfil(datos({ nombre: "Libre" }), db);
    const cultivo = crearCultivo(estacion(), { nombre: "Gírgola A", inicio: AHORA }, db);
    programar(cultivo.id, { perfil: usado.id, cuando: AHORA + 60 }, AHORA, db);

    let error: unknown = null;
    try {
      borrarPerfilSinUso(idPropioDe(usado.id)!, db);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(PerfilEnUso);
    expect((error as Error).message).toBe(
      "No se ha borrado «Usado»: lo usa el cultivo «Gírgola A». Cámbiales antes el perfil; si no, sus cambios de fase fallarían.",
    );
    expect((error as Error).message.length).toBeLessThanOrEqual(200);
    expect(buscarPerfil(usado.id, db)).not.toBeNull();

    expect(enUso(usosDePerfil(libre.id, db))).toBe(false);
    expect(borrarPerfilSinUso(idPropioDe(libre.id)!, db)).toBe("Libre");
    expect(buscarPerfil(libre.id, db)).toBeNull();
    expect(() => borrarPerfilSinUso(idPropioDe(libre.id)!, db)).toThrow(/ya no existe/);

    // Cerrado el cultivo, ya se puede borrar.
    cerrarCultivo(cultivo.id, AHORA + 10, db);
    expect(borrarPerfilSinUso(idPropioDe(usado.id)!, db)).toBe("Usado");
  });

  it("con muchos usos, el mensaje los cuenta para caber en un aviso", () => {
    const p = crearPerfil(datos({ nombre: "Muy usado" }), db);
    const caja = estacion();
    for (let i = 0; i < 6; i++) {
      const c = crearCultivo(caja, { nombre: `Un cultivo con un nombre bastante largo ${i}`, inicio: AHORA }, db);
      programar(c.id, { perfil: p.id, cuando: AHORA + 60 }, AHORA, db);
    }
    expect(() => borrarPerfilSinUso(idPropioDe(p.id)!, db)).toThrow("No se ha borrado «Muy usado»: lo usan 6 cultivos en curso.");
  });
});
