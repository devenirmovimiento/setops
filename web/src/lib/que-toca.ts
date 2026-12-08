// «Qué toca ahora» del panel de inicio (src/app/panel-inicio.tsx): una sola cola con las tareas
// vencidas y las de hoy y lo que pasa ahora en las cajas (alertas activas, caja que no responde,
// depósito sin agua, avisos del recolector, pausa y fuera de servicio), priorizada y sin
// repetir nada: cada alerta sale una vez. Sin React ni base de datos: recibe lo leído y
// devuelve la lista, para poder probarla (tests/que-toca.test.ts).
//
// Lo que se junta para no decirlo dos veces:
// - La caja que no responde es un solo elemento, aunque además esté su alerta «desconectada»
//   y el aviso de desconexión del recolector (como en la vista de pared, src/lib/pared.ts).
// - Con el depósito sin agua no sale también el fallo del sensor del depósito.
// - Los avisos de sensores del recolector no salen si ya está activa la alerta de fallo de
//   sensor de esa caja.
// - Un mantenimiento vencido con su tarea entre las que tocan sale como esa tarea (con «Hecha
//   y apuntar»), no dos veces.
//
// El orden: lo grave primero; luego las tareas vencidas; luego los avisos y los
// mantenimientos; luego las tareas de hoy, y al final lo que solo informa (pausa, fuera de
// servicio). Dentro de cada grupo, lo más antiguo primero.

import type { TareaConNombres } from "./tareas";

export type TipoQueToca = "sin_respuesta" | "sin_agua" | "alerta" | "mantenimiento" | "aviso" | "pausa" | "fuera_de_servicio" | "tarea";

/** Cómo se pinta: `grave` en rojo, `aviso` en ámbar, `info` neutro. Siempre con su palabra. */
export type GravedadQueToca = "grave" | "aviso" | "info";

export interface EnlaceQueToca {
  href: string;
  texto: string;
}

export interface ElementoQueToca {
  /** Única y estable entre refrescos. */
  clave: string;
  tipo: TipoQueToca;
  gravedad: GravedadQueToca;
  /** Menor, antes. */
  prioridad: number;
  titulo: string;
  /** La frase que lo explica, si la hay. */
  detalle: string | null;
  caja: { id: number; nombre: string } | null;
  /** Segundos Unix desde los que pasa (o en que vence la tarea); `null` si no se sabe. */
  desde: number | null;
  /** La tarea, en las de tipo `tarea`: sus acciones son hacerla, posponerla y, si sale de un mantenimiento, apuntarlo. */
  tarea: TareaConNombres | null;
  /** La tarea venció antes de hoy. */
  vencida: boolean;
  /** «Ir»: dónde se ve o se arregla. */
  ir: EnlaceQueToca | null;
  /** «Apuntar»: dónde se apunta lo hecho (un mantenimiento). */
  apuntar: EnlaceQueToca | null;
}

/** Lo que hace falta de una alerta activa (src/lib/alertas.ts). */
export interface AlertaQueToca {
  id: number;
  regla: string;
  clave: string;
  gravedad: "aviso" | "grave";
  titulo: string;
  mensaje: string;
  desde: number;
}

/** Lo que hace falta de un aviso del recolector (src/lib/recolector.ts). */
export interface AvisoQueToca {
  tipo: string;
  mensaje: string;
  clave?: string;
  grave?: boolean;
}

export interface CajaQueToca {
  id: number;
  nombre: string;
  conexion: "conectada" | "desconectada" | "comprobando";
  alertas: AlertaQueToca[];
  avisos: AvisoQueToca[];
  sinAgua: boolean;
  fueraDeServicio: boolean;
  /** Segundos que le quedan a la pausa de mantenimiento; `null` si no está en pausa. */
  pausa_s: number | null;
  /** Rutas de la caja: su página, su placa y su sección de mantenimiento. */
  rutas: { caja: string; placa: string; mantenimiento: string };
}

/** Prioridades: menor, antes. */
export const PRIORIDAD = { grave: 0, vencida: 1, aviso: 2, hoy: 3, info: 4 } as const;

/** Los avisos del recolector que ya dice una alerta de fallo de sensor. */
const AVISOS_DE_SENSOR = new Set(["fallo_sensor", "sin_lectura"]);

/** «3 min», «1 h 20 min»: lo que queda de una pausa. */
function minutos(s: number): string {
  const m = Math.max(1, Math.round(s / 60));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

function base(caja: CajaQueToca | null): Pick<ElementoQueToca, "caja" | "tarea" | "vencida" | "apuntar"> {
  return { caja: caja ? { id: caja.id, nombre: caja.nombre } : null, tarea: null, vencida: false, apuntar: null };
}

/**
 * La cola de «Qué toca ahora». `tareas` son las que tocan (vencidas y de hoy, de
 * `tareasQueTocan`); `inicioHoy_s`, la medianoche de hoy en la zona de la web, para saber cuáles
 * están vencidas.
 */
export function colaQueToca({
  cajas,
  tareas,
  inicioHoy_s,
}: {
  cajas: CajaQueToca[];
  tareas: TareaConNombres[];
  inicioHoy_s: number;
}): ElementoQueToca[] {
  const cola: ElementoQueToca[] = [];
  // Los mantenimientos que ya tienen su tarea en la cola: salen como la tarea.
  const conTarea = new Set(
    tareas.filter((t) => t.mantenimiento !== null && t.estacion_id !== null).map((t) => `${t.estacion_id}:${t.mantenimiento}`),
  );
  const porId = new Map(cajas.map((c) => [c.id, c]));

  for (const c of cajas) {
    const caida = c.conexion === "desconectada";
    const conDatos = c.conexion === "conectada";
    const irCaja: EnlaceQueToca = { href: c.rutas.caja, texto: "Ir a la caja" };
    const alertaDesconexion = c.alertas.find((a) => a.regla === "desconectada");
    if (caida) {
      const aviso = c.avisos.find((a) => a.tipo === "desconectada");
      cola.push({
        ...base(c),
        clave: `${c.id}:sin_respuesta`,
        tipo: "sin_respuesta",
        gravedad: "grave",
        prioridad: PRIORIDAD.grave,
        titulo: "No responde",
        // El mensaje del recolector, sin el detalle técnico del error.
        detalle: aviso ? aviso.mensaje.replace(/ \(.*\)$/, "") : (alertaDesconexion?.mensaje ?? null),
        desde: alertaDesconexion?.desde ?? null,
        ir: { href: c.rutas.placa, texto: "Ver su placa" },
      });
    }
    if (conDatos && c.sinAgua) {
      cola.push({
        ...base(c),
        clave: `${c.id}:sin_agua`,
        tipo: "sin_agua",
        gravedad: "grave",
        prioridad: PRIORIDAD.grave,
        titulo: "Depósito sin agua",
        detalle: "Los atomizadores no pueden humedecer.",
        desde: null,
        ir: irCaja,
      });
    }
    const falloDeSensor = c.alertas.some((a) => a.regla === "fallo_sensor");
    for (const a of c.alertas) {
      if (a.regla === "desconectada" && caida) continue;
      if (a.regla === "fallo_sensor" && a.clave === "deposito" && conDatos && c.sinAgua) continue;
      if (a.regla === "mantenimiento") {
        if (conTarea.has(`${c.id}:${a.clave}`)) continue;
        cola.push({
          ...base(c),
          clave: `${c.id}:alerta:${a.id}`,
          tipo: "mantenimiento",
          gravedad: "aviso",
          prioridad: PRIORIDAD.aviso,
          titulo: a.titulo ? a.titulo[0].toUpperCase() + a.titulo.slice(1) : "Mantenimiento",
          detalle: a.mensaje || null,
          desde: a.desde,
          ir: null,
          apuntar: { href: c.rutas.mantenimiento, texto: "Apuntarlo" },
        });
        continue;
      }
      const grave = a.gravedad === "grave";
      cola.push({
        ...base(c),
        clave: `${c.id}:alerta:${a.id}`,
        tipo: "alerta",
        gravedad: grave ? "grave" : "aviso",
        prioridad: grave ? PRIORIDAD.grave : PRIORIDAD.aviso,
        titulo: a.titulo,
        detalle: a.mensaje || null,
        desde: a.desde,
        ir: irCaja,
      });
    }
    for (const a of c.avisos) {
      if (a.tipo === "desconectada") continue;
      if (AVISOS_DE_SENSOR.has(a.tipo) && falloDeSensor) continue;
      cola.push({
        ...base(c),
        clave: `${c.id}:aviso:${a.clave ?? `${a.tipo}:${a.mensaje}`}`,
        tipo: "aviso",
        gravedad: a.grave ? "grave" : "aviso",
        prioridad: a.grave ? PRIORIDAD.grave : PRIORIDAD.aviso,
        titulo: a.mensaje,
        detalle: null,
        desde: null,
        ir: irCaja,
      });
    }
    if (conDatos && c.pausa_s !== null) {
      cola.push({
        ...base(c),
        clave: `${c.id}:pausa`,
        tipo: "pausa",
        gravedad: "info",
        prioridad: PRIORIDAD.info,
        titulo: "En pausa de mantenimiento",
        detalle: `Vuelve a regular en unos ${minutos(c.pausa_s)}.`,
        desde: null,
        ir: irCaja,
      });
    }
    if (conDatos && c.fueraDeServicio) {
      cola.push({
        ...base(c),
        clave: `${c.id}:fuera`,
        tipo: "fuera_de_servicio",
        gravedad: "info",
        prioridad: PRIORIDAD.info,
        titulo: "Fuera de servicio",
        detalle: "No regula nada.",
        desde: null,
        ir: irCaja,
      });
    }
  }

  for (const t of tareas) {
    if (t.vence === null) continue;
    const vencida = t.vence < inicioHoy_s;
    const caja = t.estacion_id !== null ? (porId.get(t.estacion_id) ?? null) : null;
    cola.push({
      clave: `tarea:${t.id}`,
      tipo: "tarea",
      gravedad: vencida ? "aviso" : "info",
      prioridad: vencida ? PRIORIDAD.vencida : PRIORIDAD.hoy,
      titulo: t.titulo,
      detalle: t.detalle || null,
      caja: caja ? { id: caja.id, nombre: caja.nombre } : t.estacion_id !== null && t.estacion_nombre ? { id: t.estacion_id, nombre: t.estacion_nombre } : null,
      desde: t.vence,
      tarea: t,
      vencida,
      ir:
        t.cultivo_id !== null
          ? { href: `/cultivos/${t.cultivo_id}`, texto: t.cultivo_nombre ? `Ir a ${t.cultivo_nombre}` : "Ir al cultivo" }
          : t.insumo_id !== null
            ? { href: `/inventario/${t.insumo_id}`, texto: "Ir al inventario" }
            : null,
      apuntar: null,
    });
  }

  // Orden estable: por prioridad y, dentro, lo más antiguo primero (lo que no tiene fecha, al
  // final de su grupo, como venía).
  return cola
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      if (a.e.prioridad !== b.e.prioridad) return a.e.prioridad - b.e.prioridad;
      const da = a.e.desde ?? Number.POSITIVE_INFINITY;
      const db = b.e.desde ?? Number.POSITIVE_INFINITY;
      if (da !== db) return da < db ? -1 : 1;
      return a.i - b.i;
    })
    .map(({ e }) => e);
}

/**
 * «Lo último» sin las alertas que siguen activas: esas ya están en «Qué toca ahora». Las
 * entradas de alerta llevan la clave `aa<id de la alerta>` (src/lib/centro-actividad.ts).
 */
export function sinAlertasActivas<T extends { clave: string; tipo: string }>(entradas: T[], idsActivas: Iterable<number>): T[] {
  const activas = new Set([...idsActivas].map((id) => `aa${String(id).padStart(12, "0")}`));
  return entradas.filter((e) => !(e.tipo === "alerta" && activas.has(e.clave)));
}

// ------------------------------------------------------------------ lo próximo

/** Lo que viene, después de «Qué toca ahora»: cambios de fase, cosechas esperadas y las tareas de los próximos días. */
export type ElementoProximo =
  | {
      tipo: "fase";
      clave: string;
      cuando: number;
      cultivo: { id: number; nombre: string };
      caja: string;
      fase: string;
      /** El cultivo manda en su caja: el cambio aplicará su perfil. Si no, solo se anota. */
      aplica: boolean;
    }
  | {
      tipo: "cosecha";
      clave: string;
      /** Cuándo acaba la fase en que se espera la cosecha, si tiene duración; `null` si no se sabe. */
      cuando: number | null;
      cultivo: { id: number; nombre: string };
      /** La fase actual, en la que se espera la cosecha. */
      fase: string;
    }
  | { tipo: "tarea"; clave: string; cuando: number; tarea: TareaConNombres };

/** Cuándo acaba (aproximadamente) la fase en curso: el día `dia` de `de`. `null` sin duración. */
export function finDeFase(ahora_s: number, fase: { dia: number; de: number | null }): number | null {
  if (fase.de === null || fase.de <= 0) return null;
  return ahora_s + Math.max(0, fase.de - fase.dia) * 86_400;
}

/**
 * «Lo próximo», por fecha; lo que no tiene fecha (una cosecha en una fase sin duración), al
 * final. Como mucho `limite` elementos.
 */
export function loProximo(
  { fases, cosechas, tareas }: { fases: Extract<ElementoProximo, { tipo: "fase" }>[]; cosechas: Extract<ElementoProximo, { tipo: "cosecha" }>[]; tareas: TareaConNombres[] },
  limite = 8,
): ElementoProximo[] {
  const todos: ElementoProximo[] = [
    ...fases,
    ...cosechas,
    ...tareas.filter((t) => t.vence !== null).map((t) => ({ tipo: "tarea" as const, clave: `tarea:${t.id}`, cuando: t.vence!, tarea: t })),
  ];
  return todos
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const ca = a.e.cuando ?? Number.POSITIVE_INFINITY;
      const cb = b.e.cuando ?? Number.POSITIVE_INFINITY;
      return ca !== cb ? (ca < cb ? -1 : 1) : a.i - b.i;
    })
    .slice(0, limite)
    .map(({ e }) => e);
}
