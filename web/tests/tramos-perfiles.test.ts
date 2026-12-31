// Los tramos de más del día en un perfil propio (Delicadas 21): guardarlos, leerlos, copiarlos y
// validarlos (src/lib/perfiles.ts), llevarlos en un paquete (perfiles-archivo.ts), leerlos del
// formulario (consignas-formulario.ts), avisar de sus límites (limites-especie.ts) y pintarlos
// (componentes/tramos-dia.tsx).

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { TramosDia } from "@/app/componentes/tramos-dia";
import { valoresDePerfil } from "@/app/perfiles/valores";
import { campoTramo, camposDeTramosDeMas, erroresEnSuRanura, leerPerfilDeFormulario, mensajeDeDetalle } from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import type { FaseEspecie } from "@/lib/especies";
import { avisosDePerfil } from "@/lib/limites-especie";
import { faltasDeCaja } from "@/lib/necesidades-receta";
import {
  PERFILES_PREDEFINIDOS,
  PerfilInvalido,
  actualizarPerfil,
  buscarPerfil,
  crearPerfil,
  entradaDeTramos,
  etiquetaConNoche,
  guardarPerfil,
  idPropioDe,
  listarPerfilesPropios,
  textoTramosDeMas,
  validarVarianteNoche,
  type DatosPerfil,
} from "@/lib/perfiles";
import {
  VERSION_ARCHIVO_PERFILES,
  VERSION_ARCHIVO_SIN_TRAMOS,
  archivoDePerfiles,
  importarPerfiles,
  leerArchivoPerfiles,
  planDeImportacion,
} from "@/lib/perfiles-archivo";

const DIA = {
  humedad: { objetivo_pct: 80, banda_pct: 4 },
  co2: { maximo_ppm: 900 },
  temperatura: { objetivo_c: 22, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
};
const NOCHE = { ...DIA, temperatura: { objetivo_c: 14, banda_c: 1 } };
const MADRUGADA = { ...DIA, humedad: { objetivo_pct: 95, banda_pct: 3 }, temperatura: { objetivo_c: 13, banda_c: 1 } };
const MEDIODIA = { ...DIA, humedad: { objetivo_pct: 62, banda_pct: 4 }, temperatura: { objetivo_c: 26, banda_c: 1 } };

/** Bosque nuboso: día a las 7:00, noche a las 21:00, niebla a las 4:00 y bajón a las 14:00 (dichos al revés). */
const NUBOSO: DatosPerfil = {
  nombre: "Bosque nuboso",
  descripcion: "",
  consignas: DIA,
  noche: {
    activa: true,
    dia_desde: "7:00",
    noche_desde: "21:00",
    consignas: NOCHE,
    tramos: [
      { desde: "14:00", consignas: MEDIODIA },
      { desde: "4:00", consignas: MADRUGADA },
    ],
  },
};

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
});

const noche = (tramos: { desde: string | number; consignas: unknown }[], activa = true) =>
  validarVarianteNoche({ activa, dia_desde: "7:00", noche_desde: "21:00", consignas: NOCHE, tramos });
const detalles = (r: ReturnType<typeof validarVarianteNoche>) => (r.ok ? [] : r.detalles.map((d) => d.campo));

describe("modelo: los tramos de más de un perfil propio", () => {
  it("se guardan ordenados por su hora y se leen igual", () => {
    const p = crearPerfil(NUBOSO, db);
    expect(p.noche?.tramos?.map((t) => t.desde_min)).toEqual([240, 840]);
    const leido = buscarPerfil(p.id, db)!;
    expect(leido.noche?.tramos).toEqual([
      { desde_min: 240, consignas: MADRUGADA },
      { desde_min: 840, consignas: MEDIODIA },
    ]);
    expect(listarPerfilesPropios(db)[0].noche?.tramos).toHaveLength(2);
  });

  it("sin tramos, la noche no lleva la clave y la columna queda en NULL", () => {
    const p = crearPerfil({ ...NUBOSO, noche: { ...NUBOSO.noche!, tramos: [] } }, db);
    expect(p.noche).not.toHaveProperty("tramos");
    expect(db.prepare("SELECT noche_tramos FROM perfiles").get()).toEqual({ noche_tramos: null });
  });

  it("con la noche desactivada se descartan sin mirarlos, también los que no valen", () => {
    const r = noche([{ desde: "no", consignas: {} }], false);
    expect(r.ok && r.noche).toEqual({ activa: false, dia_desde_min: 420, noche_desde_min: 1260, consignas: NOCHE });
    const p = crearPerfil({ ...NUBOSO, noche: { ...NUBOSO.noche!, activa: false } }, db);
    expect(p.noche).not.toHaveProperty("tramos");
    expect(db.prepare("SELECT noche_tramos FROM perfiles").get()).toEqual({ noche_tramos: null });
  });

  it("se copian con `entradaDeTramos` y con la noche de un perfil tal cual", () => {
    const p = crearPerfil(NUBOSO, db);
    const copia = crearPerfil({ ...NUBOSO, nombre: "Copia", noche: { ...NUBOSO.noche!, tramos: entradaDeTramos(p.noche) } }, db);
    expect(copia.noche).toEqual(p.noche);
    const n = p.noche!;
    const otra = validarVarianteNoche({ ...n, dia_desde: n.dia_desde_min, noche_desde: n.noche_desde_min });
    expect(otra.ok && otra.noche).toEqual(n);
  });

  it("actualizar un perfil cambia o quita sus tramos", () => {
    const p = crearPerfil(NUBOSO, db);
    const id = idPropioDe(p.id)!;
    const uno = actualizarPerfil(id, { ...NUBOSO, noche: { ...NUBOSO.noche!, tramos: [{ desde: "12:30", consignas: MEDIODIA }] } }, db);
    expect(uno.noche?.tramos?.map((t) => t.desde_min)).toEqual([750]);
    const ninguno = actualizarPerfil(id, { ...NUBOSO, noche: { ...NUBOSO.noche!, tramos: [] } }, db);
    expect(ninguno.noche).not.toHaveProperty("tramos");
  });

  it("horas: no válida, repetida, a menos de 30 min de otro inicio y más de cuatro", () => {
    expect(detalles(noche([{ desde: "25:00", consignas: MEDIODIA }]))).toEqual(["noche.tramos.0.desde"]);
    expect(detalles(noche([{ desde: "7:00", consignas: MEDIODIA }]))).toEqual(["noche.tramos.0.desde"]);
    expect(detalles(noche([{ desde: "12:00", consignas: MEDIODIA }, { desde: "12:20", consignas: MEDIODIA }]))).toContain("noche.tramos.1.desde");
    expect(detalles(noche([{ desde: "20:45", consignas: MEDIODIA }]))).toEqual(["noche.tramos.0.desde"]);
    const cinco = [1, 2, 3, 4, 5].map((h) => ({ desde: `${h}:00`, consignas: MEDIODIA }));
    expect(detalles(noche(cinco))).toEqual(["noche.tramos"]);
    expect(noche(cinco.slice(0, 4)).ok).toBe(true);
  });

  it("consignas: las mismas reglas que la noche, con el error en su campo", () => {
    const r = noche([
      { desde: "4:00", consignas: MADRUGADA },
      { desde: "14:00", consignas: { ...MEDIODIA, humedad: { objetivo_pct: 150, banda_pct: 4 } } },
    ]);
    expect(detalles(r)).toEqual(["noche.tramos.1.humedad.objetivo_pct"]);
    expect(() => crearPerfil({ ...NUBOSO, noche: { ...NUBOSO.noche!, tramos: [{ desde: "14:00", consignas: { ...MEDIODIA, humedad: { objetivo_pct: 150, banda_pct: 4 } } }] } }, db)).toThrow(PerfilInvalido);
  });

  it("unos tramos guardados que ya no se entienden cuentan como si no los hubiera", () => {
    const p = crearPerfil(NUBOSO, db);
    db.prepare("UPDATE perfiles SET noche_tramos = ?").run("{no es json");
    expect(buscarPerfil(p.id, db)?.noche).not.toHaveProperty("tramos");
    db.prepare("UPDATE perfiles SET noche_tramos = ?").run(JSON.stringify([{ desde_min: 420, consignas: MEDIODIA }]));
    expect(buscarPerfil(p.id, db)?.noche).not.toHaveProperty("tramos");
  });

  it("guardar desde una caja, que no dice nada de los tramos, conserva los del perfil que sustituye", () => {
    crearPerfil(NUBOSO, db);
    const sinDecir = { activa: true, dia_desde: "7:30", noche_desde: "21:00", consignas: NOCHE };
    const { perfil, nuevo } = guardarPerfil("Bosque nuboso", DIA, db, sinDecir);
    expect(nuevo).toBe(false);
    expect(perfil.noche?.dia_desde_min).toBe(450);
    expect(perfil.noche?.tramos?.map((t) => t.desde_min)).toEqual([240, 840]);
    // Si con las horas nuevas ya no caben (el día empieza donde un tramo), se quedan fuera sin error.
    const choca = guardarPerfil("Bosque nuboso", DIA, db, { ...sinDecir, dia_desde: "4:00" }).perfil;
    expect(choca.noche).not.toHaveProperty("tramos");
    // Y diciendo «ninguno» se quitan.
    crearPerfil({ ...NUBOSO, nombre: "Otro" }, db);
    expect(guardarPerfil("Otro", DIA, db, { ...sinDecir, tramos: [] }).perfil.noche).not.toHaveProperty("tramos");
  });

  it("los predefinidos no llevan ninguno", () => {
    expect(PERFILES_PREDEFINIDOS.filter((p) => p.noche?.tramos?.length)).toEqual([]);
  });

  it("los resúmenes dicen cuántos hay, y sin ellos el texto de siempre", () => {
    const p = crearPerfil(NUBOSO, db);
    expect(etiquetaConNoche(p.noche)).toBe("Con noche y 2 tramos más");
    expect(textoTramosDeMas(p.noche)).toBe(", y 2 tramos más (desde las 4:00 y las 14:00)");
    const uno = { activa: true, tramos: [{ desde_min: 240 }] };
    expect(etiquetaConNoche(uno)).toBe("Con noche y 1 tramo más");
    expect(textoTramosDeMas(uno)).toBe(", y 1 tramo más (desde las 4:00)");
    expect(etiquetaConNoche({ activa: true })).toBe("Con noche");
    expect(textoTramosDeMas({ activa: true })).toBe("");
    expect(textoTramosDeMas(null)).toBe("");
  });
});

describe("formulario de un perfil", () => {
  /** El formulario de la página relleno con un perfil, con los cambios que se digan. */
  const formulario = (cambios: Record<string, string> = {}, perfil = crearPerfil(NUBOSO, db)) => {
    const f = new FormData();
    for (const [campo, valor] of Object.entries({ ...valoresDePerfil(perfil, perfil.nombre), ...cambios })) f.set(campo, valor);
    return f;
  };

  it("los valores de partida traen los cuatro huecos: los del perfil con su hora y los demás vacíos", () => {
    const v = valoresDePerfil(crearPerfil(NUBOSO, db), "x");
    expect([0, 1, 2, 3].map((n) => v[campoTramo(n, "desde")])).toEqual(["04:00", "14:00", "", ""]);
    expect(v[campoTramo(0, "humedad.objetivo_pct")]).toBe("95");
    // Un hueco libre parte de las consignas de la noche.
    expect(v[campoTramo(3, "temperatura.objetivo_c")]).toBe(v["noche.temperatura.objetivo_c"]);
    const sin = valoresDePerfil({ consignas: DIA, noche: null, luz: null, descripcion: "" }, "");
    expect([0, 1, 2, 3].map((n) => sin[campoTramo(n, "desde")])).toEqual(["", "", "", ""]);
  });

  it("ida y vuelta: lo leído del formulario guarda los mismos tramos", () => {
    const p = crearPerfil(NUBOSO, db);
    const leido = leerPerfilDeFormulario(formulario({}, p));
    expect(leido.errores).toEqual([]);
    expect(leido.ranuras_tramos).toEqual([0, 1]);
    const r = validarVarianteNoche(leido.noche!);
    expect(r.ok && r.noche).toEqual(p.noche);
  });

  it("un hueco sin hora no cuenta, aunque tenga cifras que no valen; borrar la hora quita el tramo", () => {
    const leido = leerPerfilDeFormulario(formulario({ [campoTramo(0, "desde")]: "", [campoTramo(0, "humedad.objetivo_pct")]: "abc", [campoTramo(3, "temperatura.objetivo_c")]: "xx" }));
    expect(leido.errores).toEqual([]);
    expect(leido.noche?.tramos?.map((t) => t.desde)).toEqual(["14:00"]);
    expect(leido.ranuras_tramos).toEqual([1]);
  });

  it("los errores vuelven al hueco del que salieron, con su tramo en el mensaje", () => {
    // El hueco 0 vacío y el 2 a 10 min del 1: en la lista son el 0 y el 1.
    const leido = leerPerfilDeFormulario(formulario({ [campoTramo(0, "desde")]: "", [campoTramo(2, "desde")]: "14:10" }));
    expect(leido.ranuras_tramos).toEqual([1, 2]);
    const r = validarVarianteNoche(leido.noche!);
    expect(r.ok).toBe(false);
    const errores = erroresEnSuRanura(r.ok ? [] : r.detalles, leido.ranuras_tramos);
    expect(errores.map((e) => e.campo)).toContain(campoTramo(2, "desde"));
    expect(mensajeDeDetalle(errores.find((e) => e.campo === campoTramo(2, "desde"))!)).toMatch(/^Tramo 3, empieza: /);
    expect(mensajeDeDetalle({ campo: "noche.tramos", motivo: "como mucho 4" })).toMatch(/^Más tramos al día: /);
  });

  it("una cifra que no es un número en un tramo con hora es un error de su campo", () => {
    const leido = leerPerfilDeFormulario(formulario({ [campoTramo(1, "humedad.objetivo_pct")]: "abc" }));
    expect(leido.errores.map((e) => e.campo)).toEqual([campoTramo(1, "humedad.objetivo_pct")]);
  });

  it("el formulario de una caja, sin esos campos, no dice nada de los tramos; con los ocultos, los lleva", () => {
    const p = crearPerfil(NUBOSO, db);
    const f = formulario({}, p);
    for (const campo of [...f.keys()]) if (campo.startsWith("noche.tramos.")) f.delete(campo);
    expect(leerPerfilDeFormulario(f).noche?.tramos).toBeUndefined();
    const ocultos = camposDeTramosDeMas(p.noche?.tramos);
    expect(Object.keys(ocultos).filter((c) => c.endsWith(".desde"))).toEqual([campoTramo(0, "desde"), campoTramo(1, "desde")]);
    for (const [campo, valor] of Object.entries(ocultos)) f.set(campo, valor);
    const r = validarVarianteNoche(leerPerfilDeFormulario(f).noche!);
    expect(r.ok && r.noche).toEqual(p.noche);
    expect(camposDeTramosDeMas(undefined)).toEqual({});
  });
});

describe("paquete de perfiles", () => {
  it("ida y vuelta: los tramos viajan en la versión nueva y se importan iguales", () => {
    const p = crearPerfil(NUBOSO, db);
    const archivo = archivoDePerfiles(listarPerfilesPropios(db));
    expect(archivo.version).toBe(VERSION_ARCHIVO_PERFILES);
    expect(archivo.perfiles[0].noche?.tramos).toEqual(p.noche?.tramos);
    const destino = abrirBaseDeDatos(":memory:");
    importarPerfiles(JSON.stringify(archivo), {}, destino);
    expect(listarPerfilesPropios(destino)[0].noche).toEqual(p.noche);
    // Ya está igual: importar otra vez no cambia nada.
    expect(planDeImportacion(leerArchivoPerfiles(JSON.stringify(archivo)), destino).map((x) => x.situacion)).toEqual(["igual"]);
  });

  it("sin tramos en ningún perfil, el paquete es de la versión anterior y no lleva la clave", () => {
    crearPerfil({ ...NUBOSO, noche: { ...NUBOSO.noche!, tramos: [] } }, db);
    const archivo = archivoDePerfiles(listarPerfilesPropios(db));
    expect(archivo.version).toBe(VERSION_ARCHIVO_SIN_TRAMOS);
    expect(archivo.perfiles[0].noche).not.toHaveProperty("tramos");
  });

  it("un archivo de la versión anterior se importa igual, sin tramos aunque trajera esa clave", () => {
    crearPerfil(NUBOSO, db);
    const archivo = archivoDePerfiles(listarPerfilesPropios(db));
    const viejo = JSON.stringify({ ...archivo, version: VERSION_ARCHIVO_SIN_TRAMOS });
    expect(leerArchivoPerfiles(viejo)[0].noche).not.toHaveProperty("tramos");
    const destino = abrirBaseDeDatos(":memory:");
    importarPerfiles(viejo, {}, destino);
    expect(listarPerfilesPropios(destino)[0].noche?.noche_desde_min).toBe(1260);
  });

  it("un perfil que solo se diferencia en un tramo no es «igual», y sustituirlo se los pone", () => {
    crearPerfil(NUBOSO, db);
    const archivo = JSON.stringify(archivoDePerfiles(listarPerfilesPropios(db)));
    const destino = abrirBaseDeDatos(":memory:");
    crearPerfil({ ...NUBOSO, noche: { ...NUBOSO.noche!, tramos: [{ desde: "4:00", consignas: MADRUGADA }] } }, destino);
    const plan = planDeImportacion(leerArchivoPerfiles(archivo), destino);
    expect(plan.map((x) => x.situacion)).not.toEqual(["igual"]);
    importarPerfiles(archivo, { "Bosque nuboso": "sustituir" }, destino);
    expect(listarPerfilesPropios(destino)[0].noche?.tramos?.map((t) => t.desde_min)).toEqual([240, 840]);
  });

  it("unos tramos que no valen no se importan: se dice cuál", () => {
    crearPerfil(NUBOSO, db);
    const archivo = archivoDePerfiles(listarPerfilesPropios(db));
    archivo.perfiles[0].noche!.tramos![1].desde_min = 250;
    expect(() => importarPerfiles(JSON.stringify(archivo), {}, abrirBaseDeDatos(":memory:"))).toThrow(PerfilInvalido);
    expect(() => leerArchivoPerfiles(JSON.stringify({ ...archivo, perfiles: [{ ...archivo.perfiles[0], noche: { ...archivo.perfiles[0].noche, tramos: "dos" } }] }))).toThrow(PerfilInvalido);
  });
});

describe("límites de la especie y lo que pide la receta", () => {
  const FASE = {
    nombre: "Crecimiento",
    perfil: "",
    criticos: { humedad: { min: 65, max: null, aguante_min: null }, temperatura: { min: 10, max: 25, aguante_min: null } },
  } as unknown as FaseEspecie;

  it("avisa también de las consignas de cada tramo de más, nombrándolo por su hora", () => {
    const p = crearPerfil(NUBOSO, db);
    const avisos = avisosDePerfil(p, [{ nombre: "Masdevallia", fases: [{ ...FASE, perfil: p.id }] }]);
    const delMediodia = avisos.filter((a) => a.texto.includes("del tramo de las 14:00"));
    expect(delMediodia.map((a) => a.magnitud).sort()).toEqual(["humedad", "temperatura"]);
    expect(avisos.some((a) => a.texto.includes("del tramo de las 4:00"))).toBe(false);
    // Sin los tramos, esos avisos no están.
    const sin = actualizarPerfil(idPropioDe(p.id)!, { ...NUBOSO, noche: { ...NUBOSO.noche!, tramos: [] } }, db);
    expect(avisosDePerfil(sin, [{ nombre: "Masdevallia", fases: [{ ...FASE, perfil: p.id }] }]).some((a) => a.texto.includes("tramo"))).toBe(false);
  });

  it("lo que le falta a la caja cuenta lo que pide un tramo de más", () => {
    const soloEnTramo = { ...NUBOSO, consignas: { ...DIA, humedad: { objetivo_pct: 80, banda_pct: 4, regular: false } }, noche: { ...NUBOSO.noche!, consignas: { ...NOCHE, humedad: { objetivo_pct: 80, banda_pct: 4, regular: false } }, tramos: [{ desde: "4:00", consignas: MADRUGADA }] } };
    const p = crearPerfil(soloEnTramo, db);
    const receta = { tipo: "planta" as const, fases: [{ nombre: "Crecimiento", clase: "arranque" as const, perfil: p.id, dias: 5, tareas: [] }] };
    const caja = { piezas: { atomizadores: false, ventilador: true, calentador: true, co2: true, ph: false, ec: false }, luz: null };
    const con = faltasDeCaja(receta, [p], caja).map((f) => f.pieza);
    const sin = faltasDeCaja(receta, [{ ...p, noche: { ...p.noche!, tramos: [] } }], caja).map((f) => f.pieza);
    expect(con).toEqual(["atomizadores"]);
    expect(sin).toEqual([]);
  });
});

describe("TramosDia", () => {
  const pintar = (props: Parameters<typeof TramosDia>[0]) => renderToStaticMarkup(createElement(TramosDia, props));
  const cuenta = (html: string, re: RegExp) => [...html.matchAll(re)].length;
  const SEIS = { dia_desde_min: 420, noche_desde_min: 1260, tramos: [{ desde_min: 240 }, { desde_min: 600 }, { desde_min: 840 }, { desde_min: 1050 }] };

  it("día y noche: tres trozos (la noche cruza la medianoche) y dos líneas en la lista", () => {
    const html = pintar({ horas: { dia_desde_min: 480, noche_desde_min: 1200 } });
    expect(html).toContain('data-tramos-dia="2"');
    expect(cuenta(html, /data-trozo="dia"/g)).toBe(1);
    expect(cuenta(html, /data-trozo="noche"/g)).toBe(2);
    expect(html).toMatch(/data-trozo="dia"[^>]*style="--i:33\.333;--l:50"/);
    expect(html).toMatch(/data-trozo="noche"[^>]*style="--i:83\.333;--l:16\.667"/);
    expect(html).toMatch(/data-trozo="noche"[^>]*style="--i:0;--l:33\.333"/);
    expect(cuenta(html, /<li /g)).toBe(2);
    expect(html).toContain("<strong>Día</strong>, de 8:00 a 20:00");
    expect(html).toContain("<strong>Noche</strong>, de 20:00 a 8:00");
    expect(html).not.toContain("data-vigente");
    expect(html).not.toContain("data-ahora");
  });

  it("seis tramos: uno por trozo salvo la noche, en dos, y todos en la lista por orden de reloj", () => {
    const html = pintar({ horas: SEIS });
    expect(html).toContain('data-tramos-dia="6"');
    expect(cuenta(html, /data-trozo=/g)).toBe(7);
    expect(cuenta(html, /data-trozo="noche"/g)).toBe(2);
    expect([...html.matchAll(/<li data-tramo="([^"]+)"/g)].map((m) => m[1])).toEqual(["t240", "dia", "t600", "t840", "t1050", "noche"]);
    expect(html).toContain("<strong>Tramo de las 14:00</strong>, de 14:00 a 17:30");
    // Cada tramo de más, su color; y el número de la lista es el del trozo.
    for (const n of [1, 2, 3, 4]) expect(html).toContain(`tramos-dia-extra-${n}`);
    expect(html).toMatch(/tramos-dia-trozo tramos-dia-extra-3" data-trozo="t840"[^>]*>4</);
  });

  it("marca el tramo en vigor en la barra y en la lista, con palabras, y la hora de ahora", () => {
    const html = pintar({ horas: SEIS, vigente: "t840", ahora_min: 920, detalle: (id) => (id === "t840" ? "HR 62 %" : null), titulo: "Bosque nuboso" });
    expect(html).toMatch(/data-trozo="t840" data-vigente=""/);
    expect(html).toMatch(/<li data-tramo="t840" data-vigente="">/);
    expect(cuenta(html, /data-vigente/g)).toBe(2);
    expect(html).toContain("de 14:00 a 17:30 · HR 62 %");
    expect(html).toContain("(en vigor; son las 15:20)");
    expect(html).toMatch(/data-ahora="920" style="--i:63\.889"/);
    expect(html).toContain("<figcaption>Bosque nuboso</figcaption>");
  });

  it("la barra y las horas son adorno para el lector: lo que se lee es la lista", () => {
    const html = pintar({ horas: SEIS, vigente: "noche" });
    expect(html).toMatch(/data-barra="" aria-hidden="true"/);
    expect(html).toMatch(/data-horas="" aria-hidden="true"/);
    // La noche en vigor marca sus dos trozos.
    expect(cuenta(html, /data-trozo="noche" data-vigente=""/g)).toBe(2);
    expect(html).toContain("(en vigor)");
  });
});
