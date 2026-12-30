import { describe, expect, it } from "vitest";
import {
  BaseConDatos,
  DIAS_MAXIMOS,
  DIAS_POR_DEFECTO,
  INSUMOS_DEMOSTRACION,
  RECETA_DEMOSTRACION,
  REGLAS_DEMOSTRACION,
  SALIDAS_AMPLIADAS,
  TAREAS_DEMOSTRACION,
  leerDias,
  sembrar,
} from "../scripts/sembrar";
import { macDeNombre } from "../simulador/estacion-simulada";
import { idSalidaValido } from "../src/lib/api-estacion/composicion";
import { abrirBaseDeDatos } from "../src/lib/db";
import { buscarCultivo, crearCultivo, listarAnotaciones, listarCultivos } from "../src/lib/cultivos";
import { ultimosDiasDli } from "../src/lib/dli-datos";
import { guardarEstacion, listarEstaciones } from "../src/lib/estaciones";
import { contarActividad, listarActividad } from "../src/lib/centro-actividad";
import { centroAlertas, historialAlertas } from "../src/lib/centro-alertas";
import { eventosCalendario } from "../src/lib/calendario";
import { LADO_MAXIMO_PX, MAX_BYTES_FOTO, TAMANOS_FOTO, reconocerImagen } from "../src/lib/fotos-formato";
import { leerFotoEnTamano } from "../src/lib/fotos-tamanos";
import { descendencia, hermanos } from "../src/lib/genealogia";
import { costeDeCultivo, crearInsumo, listaDeCompra, tareaDeCompra } from "../src/lib/inventario";
import { lineaDeVida } from "../src/lib/linea-de-vida";
import { estadoMantenimiento, textosVencido } from "../src/lib/mantenimiento";
import { listarPapelera } from "../src/lib/papelera";
import { listarProgramaciones } from "../src/lib/programaciones";
import { buscarReceta, guardarReceta, lineaDeTiempo, recetaPorNombre, tieneBucles } from "../src/lib/recetas";
import { crearRegla, disparosDe, listarReglas } from "../src/lib/reglas";
import { leerPeticionRendimiento, tableroRendimiento } from "../src/lib/tablero-rendimiento";
import { buscarTarea, resumenTareas, tareasHechas, tareasPendientes, urgencia } from "../src/lib/tareas";
import { posicionActual } from "../src/lib/transiciones";
import { instanteLocal } from "../src/lib/zona-horaria";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const AHORA = Date.UTC(2026, 11, 1, 12, 0, 30) / 1000;
const ZONA = "Europe/Madrid";
type Base = ReturnType<typeof abrirBaseDeDatos>;

function contar(db: Base, sql: string, ...p: number[]): number {
  return (db.prepare(sql).get(...p) as { n: number }).n;
}

/** Lo que tiene que salir igual a cualquier hora y en cualquier zona: las tareas por urgencia y la fase del cultivo de receta. */
function loQueNoDependeDeLaHora(db: Base, cultivoId: number, ahora_s: number, zona: string) {
  const receta = recetaPorNombre(buscarCultivo(cultivoId, db)!.receta, db);
  return {
    tareas: Object.fromEntries(
      tareasPendientes({}, db).map((t) => [`${t.titulo} · ${t.cultivo_nombre ?? t.estacion_nombre ?? "-"}`, urgencia(t, ahora_s, zona)]),
    ),
    resumen: resumenTareas(ahora_s, zona, db),
    fase: lineaDeTiempo(listarProgramaciones(cultivoId, db), ahora_s, zona, receta)?.actual,
  };
}

describe("npm run sembrar", () => {
  it("las salidas añadidas de la caja ampliada usan ids que la composición acepta", () => {
    // La demo no puede enseñar una salida que una placa real rechazaría (`id_salida_valido`).
    for (const s of SALIDAS_AMPLIADAS) expect(idSalidaValido(s.id), s.id).toBe(true);
  });

  it("sobre una base vacía deja estaciones, lecturas, horas resumidas, cultivos, anotaciones y eventos", () => {
    const db = abrirBaseDeDatos(":memory:");
    const r = sembrar(db, { dias: 2, ahora_s: AHORA, zona: ZONA });

    const estaciones = listarEstaciones(db);
    expect(estaciones.map((e) => [e.nombre, e.mac, e.direccion])).toEqual([
      ["caja1", macDeNombre("caja1"), "127.0.0.1:8081"],
      ["caja2", macDeNombre("caja2"), "127.0.0.1:8082"],
      ["caja3", macDeNombre("caja3"), "127.0.0.1:8083"],
      ["caja4", macDeNombre("caja4"), "127.0.0.1:8084"],
    ]);

    const [caja1, caja2] = r.estaciones;
    // Una lectura por minuto hasta el último minuto cerrado; caja2 pierde las 3 h del corte.
    expect(caja1.lecturas).toBe(2 * 1440);
    expect(caja2.lecturas).toBe(2 * 1440 - 180);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas WHERE estacion_id = ?", caja1.id)).toBe(caja1.lecturas);
    const ultima = contar(db, "SELECT MAX(ts) AS n FROM lecturas WHERE estacion_id = ?", caja1.id);
    expect(ultima).toBe(Math.floor(AHORA / 60) * 60);
    expect(caja1.horas).toBe(48);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas_hora WHERE estacion_id = ?", caja1.id)).toBe(48);

    // Datos con sentido: la caja regula la humedad y los actuadores se mueven.
    const medias = db
      .prepare(
        `SELECT AVG(humedad_pct) AS hr, AVG(atomizador_a_on) AS atom,
                AVG(calentador_on) AS calor, MAX(fallos) AS fallos
           FROM lecturas WHERE estacion_id = ?`,
      )
      .get(caja1.id) as { hr: number; atom: number; calor: number | null; fallos: number };
    expect(medias.hr).toBeGreaterThan(80);
    expect(medias.atom).toBeGreaterThan(0);
    expect(medias.calor).not.toBeNull();
    const calorCaja2 = db.prepare("SELECT MAX(calentador_on) AS n FROM lecturas WHERE estacion_id = ?").get(caja2.id) as {
      n: number | null;
    };
    expect(calorCaja2.n).toBeNull();
    expect(contar(db, "SELECT MAX(fallos) AS n FROM lecturas WHERE estacion_id = ?", caja2.id)).toBe(1);
    // El CO₂ sube despacio: entre ventilaciones quedan tramos útiles para la actividad del micelio.
    for (const caja of [caja1, caja2]) {
      expect(contar(db, "SELECT COUNT(*) AS n FROM micelio_hora WHERE estacion_id = ? AND tramos > 0", caja.id)).toBeGreaterThan(24);
    }

    const cultivos = listarCultivos({}, db);
    expect(cultivos).toHaveLength(8);
    const cerrado = cultivos.find((c) => c.id === r.cultivos.cerrado)!;
    const enCurso = cultivos.find((c) => c.id === r.cultivos.enCurso)!;
    expect(cerrado.fin).not.toBeNull();
    expect(cerrado.estacion_id).toBe(caja1.id);
    expect(cerrado.cosechas).toBe(3);
    expect(cerrado.cosechado_g).toBe(1570);
    expect(cerrado.cierre_motivo).toBe("agotado");
    expect(enCurso.fin).toBeNull();
    expect(enCurso.estacion_id).toBe(caja2.id);
    // El shiitake es el que manda en caja2; caja1 se queda sin cultivo en curso.
    expect(enCurso.manda).toBe(1);
    expect(cultivos.filter((c) => c.fin === null).map((c) => c.estacion_id).sort()).toEqual([caja2.id, caja2.id, r.estaciones[2].id, r.estaciones[2].id, r.estaciones[3].id]);
    expect(new Set(listarAnotaciones(cerrado.id, db).map((a) => a.tipo))).toEqual(new Set(["nota", "fase", "cosecha", "incidencia", "medida"]));
    expect(listarAnotaciones(cerrado.id, db)).toHaveLength(11);
    expect(r.anotaciones).toBe(contar(db, "SELECT COUNT(*) AS n FROM anotaciones WHERE borrada_en IS NULL"));
    expect(r.anotaciones).toBe(61);

    const tipos = (db.prepare("SELECT tipo FROM eventos ORDER BY ts, id").all() as { tipo: string }[]).map((e) => e.tipo);
    expect(tipos).toEqual(
      expect.arrayContaining(["alta", "consignas", "desconexion", "reconexion", "fallo_sensor_inicio", "fallo_sensor_fin", "mantenimiento"]),
    );
    expect(r.eventos).toBe(tipos.length);
    // Ningún evento en el futuro ni antes del histórico.
    const inicio = Math.floor(AHORA / 60) * 60 - 2 * 86_400;
    expect(contar(db, "SELECT COUNT(*) AS n FROM eventos WHERE ts < ? OR ts > ?", inicio, AHORA)).toBe(0);
    db.close();
  }, 90_000);

  it("trae una caja de plantas y una de brotes, cada una con su cultivo, su fase, su luz y su diario con fotos", () => {
    const db = abrirBaseDeDatos(":memory:");
    const r = sembrar(db, { dias: 1, ahora_s: AHORA, zona: ZONA });
    const [, , caja3, caja4] = r.estaciones;
    const casos = [
      { id: r.cultivos.albahaca, caja: caja3.id, tipo: "planta", fase: "Cortes", cosechas: 1 },
      { id: r.cultivos.brotes, caja: caja4.id, tipo: "brotes", fase: "Luz", cosechas: 0 },
    ];
    for (const c of casos) {
      const cultivo = buscarCultivo(c.id, db)!;
      expect(cultivo).toMatchObject({ estacion_id: c.caja, tipo: c.tipo, manda: 1, fin: null });
      const receta = recetaPorNombre(cultivo.receta, db);
      expect(lineaDeTiempo(listarProgramaciones(c.id, db), AHORA, ZONA, receta)!.actual).toMatchObject({ nombre: c.fase });
      const diario = listarAnotaciones(c.id, db);
      expect(diario.filter((a) => a.tipo === "cosecha")).toHaveLength(c.cosechas);
      expect(contar(db, "SELECT COUNT(*) AS n FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id WHERE a.cultivo_id = ?", c.id)).toBeGreaterThan(0);
      // Se habla de plantas: nada de setas en su diario ni en sus tareas.
      const tareas = db.prepare("SELECT titulo, detalle FROM tareas WHERE cultivo_id = ?").all(c.id);
      expect(JSON.stringify([diario.map((a) => a.texto), tareas])).not.toMatch(/oleada|micelio|primordio|fructific|inócul|sustrato|bloque/i);
      // Lo que vencía antes de hoy está hecho: la demo no abre con tareas atrasadas de plantas.
      expect(tareasPendientes({}, db).filter((t) => t.cultivo_id === c.id && urgencia(t, AHORA, ZONA) === "vencida")).toEqual([]);
      // Clima de plantas, no la niebla de una fructificación.
      const { hr } = db.prepare("SELECT AVG(humedad_pct) AS hr FROM lecturas WHERE estacion_id = ?").get(c.caja) as { hr: number };
      expect(hr).toBeGreaterThan(40);
      expect(hr).toBeLessThan(80);
    }
    db.close();
  }, 90_000);

  it("trae una planta de colección: una orquídea con la receta de serie, que va por fecha, junto a la albahaca y sin mandar", () => {
    const db = abrirBaseDeDatos(":memory:");
    const r = sembrar(db, { dias: 1, ahora_s: AHORA, zona: ZONA });
    const cultivo = buscarCultivo(r.cultivos.orquidea, db)!;
    expect(cultivo).toMatchObject({ estacion_id: r.estaciones[2].id, tipo: "coleccion", especie: "Phalaenopsis", manda: 0, fin: null });
    expect(buscarCultivo(r.cultivos.albahaca, db)!.manda).toBe(1);
    const receta = recetaPorNombre(cultivo.receta, db)!;
    expect(receta.id).toBe("predefinida:phalaenopsis");
    // Lleva 200 días: ha pasado al menos por una fase y está en una de las de la receta.
    const actual = lineaDeTiempo(listarProgramaciones(cultivo.id, db), AHORA, ZONA, receta)!.actual!;
    expect(receta.fases.map((f) => f.nombre)).toContain(actual.nombre);
    const diario = listarAnotaciones(cultivo.id, db);
    expect(diario.filter((a) => a.tipo === "fase").length).toBeGreaterThan(0);
    // No se cosecha, y no habla de setas ni de cosechas.
    expect(diario.filter((a) => a.tipo === "cosecha")).toEqual([]);
    const tareas = db.prepare("SELECT titulo, detalle FROM tareas WHERE cultivo_id = ?").all(cultivo.id);
    expect(JSON.stringify([diario.map((a) => a.texto), tareas])).not.toMatch(/oleada|micelio|primordio|fructific|inócul|bloque|cosech/i);
    expect(tareasPendientes({}, db).filter((t) => t.cultivo_id === cultivo.id && urgencia(t, AHORA, ZONA) === "vencida")).toEqual([]);
    db.close();
  }, 90_000);

  it("la foto grande de la demo sale de sharp en JPEG reducido en sus dos tamaños", async () => {
    const db = abrirBaseDeDatos(":memory:");
    sembrar(db, { dias: 1, ahora_s: AHORA, zona: ZONA });
    const grande = db.prepare("SELECT id, length(datos) AS bytes FROM fotos WHERE ancho = 1600 AND miniatura IS NULL").get() as {
      id: number;
      bytes: number;
    };
    for (const tam of ["media", "miniatura"] as const) {
      const r = await leerFotoEnTamano(grande.id, tam, db);
      expect(r).toMatchObject({ origen: "servidor", mime: "image/jpeg" });
      expect(Math.max(reconocerImagen(r!.datos)!.ancho, reconocerImagen(r!.datos)!.alto)).toBe(TAMANOS_FOTO[tam]);
      expect(r!.datos.length).toBeLessThan(grande.bytes);
    }
    db.close();
  }, 90_000);

  it("siembra tareas, inventario, una receta con oleadas, linaje, fotos, reglas con disparos y papelera", () => {
    const db = abrirBaseDeDatos(":memory:");
    const r = sembrar(db, { dias: 2, ahora_s: AHORA, zona: ZONA });
    const [, caja2] = r.estaciones;

    // Receta propia con bucle y un cultivo en su 2.ª vuelta de fructificación.
    const receta = buscarReceta(r.receta.id, db)!;
    expect(receta.nombre).toBe(RECETA_DEMOSTRACION);
    expect(tieneBucles(receta)).toBe(true);
    const segunda = buscarCultivo(r.cultivos.segundaVuelta, db)!;
    expect(segunda).toMatchObject({ receta: RECETA_DEMOSTRACION, estacion_id: caja2.id, manda: 0, fin: null });
    const programaciones = listarProgramaciones(segunda.id, db).sort((a, b) => a.cuando - b.cuando);
    expect(programaciones.map((p) => [p.fase, p.nodo, p.vuelta, p.estado])).toEqual([
      ["Incubación", 0, 1, "aplicada"],
      ["Fructificación", 1, 1, "aplicada"],
      ["Reposo", 2, 1, "aplicada"],
      ["Fructificación", 1, 2, "aplicada"],
    ]);
    expect(lineaDeTiempo(programaciones, AHORA, ZONA, receta)!.actual).toMatchObject({
      nombre: "Fructificación, 2.ª vuelta",
      nodo: 1,
      vuelta: 2,
      dia: 3,
    });
    expect(posicionActual(segunda.id, AHORA, db)).toMatchObject({ nodo: 1, vuelta: 2 });
    // Su diario: los cambios de fase que anota el planificador, la cosecha (con fotos) y las notas.
    const diario = listarAnotaciones(segunda.id, db);
    expect(diario.filter((a) => a.tipo === "fase")).toHaveLength(4);
    expect(diario.filter((a) => a.tipo === "cosecha").map((a) => [a.peso_g, a.oleada])).toEqual([[640, 1]]);

    // Linaje: el de receta y la división salen del cerrado; el del segundo lote comparte lote con él.
    expect(segunda).toMatchObject({ origen_cultivo_id: r.cultivos.cerrado, origen_relacion: "inoculo" });
    expect(buscarCultivo(r.cultivos.hijo, db)).toMatchObject({ origen_cultivo_id: r.cultivos.cerrado, origen_relacion: "division", fin: expect.any(Number) });
    const cerrado = buscarCultivo(r.cultivos.cerrado, db)!;
    expect(cerrado.lote_proveedor).not.toBe("");
    expect(buscarCultivo(r.cultivos.deLote, db)).toMatchObject({ lote_proveedor: cerrado.lote_proveedor, lote_referencia: cerrado.lote_referencia });
    expect(descendencia(cerrado.id, db).map((n) => n.id).sort()).toEqual([r.cultivos.hijo, r.cultivos.segundaVuelta].sort());
    expect(hermanos(r.cultivos.deLote, db).map((h) => h.id)).toContain(cerrado.id);

    // Tareas: de todas las urgencias y de todos los orígenes.
    expect(resumenTareas(AHORA, ZONA, db)).toEqual({ vencidas: 4, hoy: 5, pendientes: 15 });
    const urgencias = Object.fromEntries(tareasPendientes({}, db).map((t) => [t.id, urgencia(t, AHORA, ZONA)]));
    expect(urgencias[r.tareas.vencida]).toBe("vencida");
    expect(urgencias[r.tareas.mantenimiento]).toBe("vencida");
    expect(urgencias[r.tareas.compra]).toBe("vencida");
    expect(urgencias[r.tareas.hoy]).toBe("hoy");
    expect(urgencias[r.tareas.futura]).toBe("proxima");
    expect(urgencias[r.tareas.repetida]).toBe("proxima");
    expect(r.tareas.deFase.map((id) => urgencias[id])).toEqual(["vencida", "proxima"]);
    expect(buscarTarea(r.tareas.vencida, db)!.titulo).toBe(TAREAS_DEMOSTRACION.vencida);
    expect(buscarTarea(r.tareas.mantenimiento, db)).toMatchObject({ mantenimiento: "limpieza", titulo: TAREAS_DEMOSTRACION.mantenimiento });
    expect(buscarTarea(r.tareas.repetida, db)).toMatchObject({ repetir_dias: 7, hecha_en: null });
    expect(buscarTarea(r.tareas.deFase[0], db)).toMatchObject({ fase: "Fructificación", cultivo_id: segunda.id });
    const hechas = tareasHechas({}, 50, db).map((t) => t.id);
    expect(hechas).toEqual(expect.arrayContaining([r.tareas.hecha, ...r.tareas.deRegla]));
    expect(new Set(db.prepare("SELECT tipo FROM tareas").all().map((t) => (t as { tipo: string }).tipo))).toEqual(
      new Set(["cultivo", "mantenimiento", "compra", "preparacion", "general"]),
    );

    // Inventario: el grano, bajo mínimos y en la lista de la compra; los gastos, ligados a los cultivos.
    expect(r.insumos.ids).toHaveLength(Object.keys(INSUMOS_DEMOSTRACION).length);
    expect(listaDeCompra(db).map((l) => [l.insumo.id, l.insumo.existencias, l.cantidad])).toEqual([[r.insumos.bajoMinimo, 200, 300]]);
    expect(tareaDeCompra(r.insumos.bajoMinimo, db)).toBe(r.tareas.compra);
    expect(costeDeCultivo(segunda.id, db).lineas).toHaveLength(3);
    expect(costeDeCultivo(cerrado.id, db).coste).toBeGreaterThan(0);

    // Fotos: PNG de verdad, fechadas con su anotación. Todas con su miniatura salvo una grande,
    // por encima del tamaño «media», cuyos tamaños tiene que generar el servidor con sharp.
    const fotos = db
      .prepare("SELECT f.datos, f.miniatura, f.ancho, f.alto, f.creada_en, a.ts FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id")
      .all() as { datos: Uint8Array; miniatura: Uint8Array | null; ancho: number; alto: number; creada_en: number; ts: number }[];
    expect(fotos).toHaveLength(r.fotos);
    expect(r.fotos).toBe(8);
    for (const f of fotos) {
      expect(reconocerImagen(f.datos)).toEqual({ mime: "image/png", ancho: f.ancho, alto: f.alto });
      expect(f.datos.length).toBeLessThanOrEqual(MAX_BYTES_FOTO);
      expect(Math.max(f.ancho, f.alto)).toBeLessThanOrEqual(LADO_MAXIMO_PX);
      expect(f.creada_en).toBe(f.ts);
    }
    const [grande, ...otras] = [...fotos].sort((x, y) => y.ancho - x.ancho);
    expect(grande).toMatchObject({ ancho: 1600, alto: 1200, miniatura: null });
    expect(grande.ancho).toBeGreaterThan(TAMANOS_FOTO.media * 1.1);
    for (const f of otras) expect(reconocerImagen(f.miniatura!)).toMatchObject({ mime: "image/png", ancho: 200 });

    // Reglas: dos con un disparo cada una (con su tarea) y una en pausa.
    const reglas = listarReglas(db);
    expect(reglas.map((x) => [x.nombre, x.activa, x.disparos]).sort()).toEqual(
      [
        [REGLAS_DEMOSTRACION.desconexion, true, 1],
        [REGLAS_DEMOSTRACION.cosecha, true, 1],
        [REGLAS_DEMOSTRACION.pausada, false, 0],
      ].sort(),
    );
    expect(r.reglas.disparos).toBe(2);
    const [disparo] = disparosDe(r.reglas.cosecha, 5, db);
    expect(disparo).toMatchObject({ cultivo_id: segunda.id, valor: "640 g, Primera oleada: racimos grandes." });
    expect(disparo.resultados).toEqual([{ accion: "tarea", ok: true, detalle: expect.stringMatching(/^Tarea «Rehidratar Gírgola por oleadas de demostración» \(#\d+\)$/) }]);
    // El motor no las vuelve a disparar por lo ya sembrado: su cursor está al final.
    const cursor = JSON.parse((db.prepare("SELECT marca FROM regla_estados WHERE regla_id = ? AND sujeto = '*'").get(r.reglas.cosecha) as { marca: string }).marca);
    expect(cursor).toEqual({
      eventos: contar(db, "SELECT MAX(id) AS n FROM eventos"),
      anotaciones: contar(db, "SELECT MAX(id) AS n FROM anotaciones"),
    });

    // Alertas de caja2 para el centro de alertas: el corte y el fallo del SCD40, resueltos tras
    // su espera, y el depósito pospuesto hasta mañana, sin contar como pendiente.
    const historial = historialAlertas(10, db);
    expect(historial.map((a) => a.id).sort()).toEqual([...r.alertas.resueltas].sort());
    expect(historial.map((a) => [a.estacion_id, a.regla, a.clave, a.gravedad]).sort()).toEqual(
      [
        [caja2.id, "desconectada", "", "grave"],
        [caja2.id, "fallo_sensor", "scd40", "grave"],
      ].sort(),
    );
    const corte = db.prepare("SELECT ts FROM eventos WHERE estacion_id = ? AND tipo = 'reconexion'").get(caja2.id) as { ts: number };
    expect(historial.find((a) => a.regla === "desconectada")).toMatchObject({ resuelta_en: corte.ts, aviso_pendiente: null });
    for (const a of historial) expect(a.activada_en - a.desde).toBe(300);
    const centro = centroAlertas(AHORA, db);
    expect(r.alertas.pospuesta).not.toBeNull();
    expect(centro.pospuestas.map((a) => [a.id, a.estacion_id, a.regla, a.clave])).toEqual([[r.alertas.pospuesta, caja2.id, "mantenimiento", "deposito"]]);
    expect(centro.pospuestas[0].pospuesta_hasta).toBe(instanteLocal(2026, 12, 2, 8, ZONA));
    expect(centro.pendientes.filter((a) => a.estacion_id === caja2.id)).toEqual([]);
    // Con dos días, caja1 aún no ha gastado las 4 h de su depósito: ninguna activa.
    expect(r.alertas.activas).toEqual([]);
    expect(centro.pendientes).toEqual([]);

    // Papelera: una tarea, una anotación y un cambio de fase cancelado.
    const papelera = listarPapelera(AHORA, db);
    expect([papelera.tareas.map((t) => t.id), papelera.anotaciones.map((a) => a.id), papelera.fases.map((f) => f.id)]).toEqual([
      [r.papelera.tarea],
      [r.papelera.anotacion],
      [r.papelera.fase],
    ]);

    // Y las pantallas que lo juntan tienen de qué tirar.
    const tablero = tableroRendimiento(leerPeticionRendimiento({}, ZONA), ZONA, AHORA, db);
    expect(tablero.total).toBe(7);
    // Tres gírgolas cerradas: ya hay media de eficiencia de su especie.
    const pleurotus = tablero.grupos.find((g) => g.nombre === "Gírgola");
    expect(pleurotus).toMatchObject({ cultivos: 4, cerrados: 3 });
    const tiposActividad = new Set(listarActividad({}, { limite: 500 }, db).entradas.map((e) => e.tipo));
    expect(contarActividad({}, db).n).toBeGreaterThan(40);
    expect(tiposActividad).toEqual(new Set(["cultivo_inicio", "cultivo_cierre", "anotacion", "fase", "cosecha", "incidencia", "medida", "tarea_creada", "tarea_hecha", "regla", "consignas", "desconexion", "reconexion", "evento", "alerta", "alerta_resuelta"]));
    const calendario = eventosCalendario(AHORA - 30 * 86_400, AHORA + 30 * 86_400, { zona: ZONA, ahora_s: AHORA, db });
    expect(new Set(calendario.map((e) => e.tipo))).toEqual(new Set(["fase", "tarea", "cosecha", "mantenimiento", "cultivo"]));
    const vida = lineaDeVida({ ...segunda, estacion_nombre: "caja2" }, AHORA, ZONA, db);
    expect(vida.fases.length).toBeGreaterThanOrEqual(4);
    expect(vida.hitos.length).toBeGreaterThan(0);
    db.close();
  }, 90_000);

  it("con una semana, el depósito vencido de caja1 sale ya activo y sin ver, como lo daría el motor", () => {
    const db = abrirBaseDeDatos(":memory:");
    const r = sembrar(db, { dias: 7, ahora_s: AHORA, zona: ZONA });
    // La albahaca enseña su luz diaria estimada (src/lib/dli.ts): el día de ayer, entero.
    const ayer = ultimosDiasDli(r.estaciones[2].id, 2, AHORA, ZONA, db)[0].dli!;
    expect(ayer).toMatchObject({ origen: "sensor", incompleto: false });
    expect(ayer.mol).toBeGreaterThan(1);
    expect(ayer.mol).toBeLessThan(20);
    const [caja1] = r.estaciones;
    const fin = Math.floor(AHORA / 60) * 60;
    const vencidos = estadoMantenimiento(caja1.id, { db, ahora: fin * 1000 }).filter((e) => e.vencido);
    expect(vencidos.map((e) => e.tipo)).toEqual(["deposito"]);
    const centro = centroAlertas(AHORA, db);
    expect(centro.pendientes.map((a) => [a.id, a.estacion_id, a.regla, a.clave, a.estado, a.desde, a.vista_en])).toEqual([
      [r.alertas.activas[0], caja1.id, "mantenimiento", "deposito", "activa", fin, null],
    ]);
    expect(centro.pendientes[0]).toMatchObject(textosVencido(vencidos[0]));
    expect(centro.nuevas).toBe(1);
  }, 90_000);

  it("las urgencias y las fases salen igual a cualquier hora y en cualquier zona", () => {
    const casos: [string, number][] = [
      [ZONA, instanteLocal(2026, 12, 1, 0, ZONA, 5)],
      [ZONA, instanteLocal(2026, 12, 1, 23, ZONA, 55)],
      ["America/Los_Angeles", instanteLocal(2026, 12, 1, 7, "America/Los_Angeles")],
      ["Pacific/Auckland", instanteLocal(2026, 12, 1, 0, "Pacific/Auckland", 30)],
    ];
    const resultados = casos.map(([zona, ahora]) => {
      const db = abrirBaseDeDatos(":memory:");
      const r = sembrar(db, { dias: 1, ahora_s: ahora, zona });
      const visto = loQueNoDependeDeLaHora(db, r.cultivos.segundaVuelta, ahora, zona);
      db.close();
      return visto;
    });
    expect(resultados[0].resumen).toEqual({ vencidas: 4, hoy: 5, pendientes: 15 });
    expect(resultados[0].fase).toMatchObject({ nombre: "Fructificación, 2.ª vuelta", dia: 3 });
    for (const r of resultados.slice(1)) expect(r).toEqual(resultados[0]);
  }, 90_000);

  it("se niega si la base ya tiene estaciones y, con forzar, solo rehace lo de demostración", () => {
    const db = abrirBaseDeDatos(":memory:");
    const real = new EstacionSimulada({ nombre: "mi-caja" });
    const { estacion } = guardarEstacion(real.info(), "192.168.1.50", "manual", db);
    // Datos de verdad que no cuelgan de las cajas de demostración.
    crearCultivo(estacion.id, { nombre: "Mi gírgola", inicio: AHORA - 86_400 }, db);
    crearInsumo({ nombre: "Paja de trigo", categoria: "sustrato", unidad: "kg", minimo: 5 }, { existenciasIniciales: 1, zona: ZONA, ahora_s: AHORA }, db);
    guardarReceta({ nombre: "Mi receta", fases: [{ nombre: "Todo", perfil: "predefinido:incubacion", dias: null }] }, null, db);
    crearRegla({ nombre: "Mi regla", ambito: "todos", condicion: { tipo: "suceso", suceso: "cosecha" }, acciones: [{ tipo: "aviso", texto: "" }] }, AHORA, db);
    const tareasReales = contar(db, "SELECT COUNT(*) AS n FROM tareas");
    expect(tareasReales).toBe(1); // la compra de la paja

    expect(() => sembrar(db, { dias: 1, ahora_s: AHORA })).toThrow(BaseConDatos);
    expect(() => sembrar(db, { dias: 1, ahora_s: AHORA })).toThrow(/ya tiene 1 estación.*--forzar/);
    expect(listarEstaciones(db)).toHaveLength(1);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas")).toBe(0);

    const primera = sembrar(db, { dias: 1, ahora_s: AHORA, forzar: true });
    expect(primera.quitadas).toBe(0);
    const tareasDemostracion = contar(db, "SELECT COUNT(*) AS n FROM tareas") - tareasReales;
    const segunda = sembrar(db, { dias: 1, ahora_s: AHORA, forzar: true });
    expect(segunda.quitadas).toBe(4);
    expect(listarEstaciones(db).map((e) => e.nombre).sort()).toEqual(["caja1", "caja2", "caja3", "caja4", "mi-caja"]);
    // Lo de la primera siembra se ha ido: no hay nada duplicado, y lo de verdad sigue ahí.
    expect(contar(db, "SELECT COUNT(*) AS n FROM cultivos")).toBe(9);
    expect(contar(db, "SELECT COUNT(*) AS n FROM lecturas")).toBe(segunda.estaciones.reduce((s, e) => s + e.lecturas, 0));
    expect((db.prepare("SELECT nombre FROM recetas ORDER BY nombre").all() as { nombre: string }[]).map((f) => f.nombre)).toEqual([
      RECETA_DEMOSTRACION,
      "Mi receta",
    ]);
    expect(contar(db, "SELECT COUNT(*) AS n FROM insumos WHERE categoria != 'equipo'")).toBe(1 + Object.keys(INSUMOS_DEMOSTRACION).length);
    // El equipo de las cajas (src/lib/equipo.ts) no se duplica al volver a sembrar: una fila por pieza.
    expect(contar(db, "SELECT COUNT(*) AS n FROM insumos WHERE categoria = 'equipo'")).toBe(
      contar(db, "SELECT COUNT(DISTINCT equipo) AS n FROM equipo_montado"),
    );
    expect(listarReglas(db).map((x) => x.nombre).sort()).toEqual([...Object.values(REGLAS_DEMOSTRACION), "Mi regla"].sort());
    expect(contar(db, "SELECT COUNT(*) AS n FROM tareas")).toBe(tareasReales + tareasDemostracion);
    expect(contar(db, "SELECT COUNT(*) AS n FROM receta_insumos")).toBe(3);
    expect(listarCultivos({}, db).find((c) => c.nombre === "Mi gírgola")?.fin).toBeNull();
    db.close();
  }, 90_000);

  it("valida --dias", () => {
    expect(leerDias(undefined)).toBe(DIAS_POR_DEFECTO);
    expect(leerDias("90")).toBe(90);
    expect(leerDias(String(DIAS_MAXIMOS))).toBe(DIAS_MAXIMOS);
    for (const malo of ["0", "-3", "1.5", "muchos", "", String(DIAS_MAXIMOS + 1)]) {
      expect(() => leerDias(malo), malo).toThrow(/--dias no vale/);
    }
  });
});
