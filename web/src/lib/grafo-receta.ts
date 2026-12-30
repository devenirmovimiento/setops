// El grafo de una receta (src/lib/recetas.ts) sin base de datos: lo que hace falta para
// dibujarlo, validarlo mientras se edita y enseñar su calendario, tanto en el servidor como
// en el navegador (el editor visual de /recetas). Por eso aquí no se importa nada que hable
// con SQLite: de recetas.ts solo los tipos.
//
// - Colocación (`colocarGrafo`): cada fase en un nivel (columna, o fila en pantallas
//   estrechas) y una fila dentro de él. Las transiciones que vuelven atrás (un bucle) se
//   detectan con un recorrido en profundidad desde la primera fase; sin ellas el grafo no
//   tiene ciclos, y el nivel de cada fase es el camino más largo hasta ella. Dentro de cada
//   nivel, las fases se ordenan por la fila media de las que llegan a ellas. En vertical
//   (pantallas estrechas) va una fase por fila, en ese orden. Basta para las recetas de esta
//   web (como mucho seis fases).
// - Trazado (`trazarArista`): una flecha entre dos cajas ya medidas. Las de avance van de
//   una fase a la del nivel siguiente (a la fila siguiente, en vertical); las que se saltan
//   niveles rodean el dibujo por debajo y las que vuelven atrás, por arriba (en vertical, las
//   dos por la derecha), con trazo discontinuo o punteado para que se reconozcan sin depender
//   del color.
// - Validación del editor (`problemasReceta`): lo que el servidor rechazaría (graves) y lo
//   que se puede guardar pero seguramente no es lo que se quiere (avisos).
// - Vista previa (`previsualizar`): el calendario que saldría si todo fuera por días.
// - Fechas del año (`proximaFecha`, `salidaAutomatica`): una salida «por fecha» se sigue al
//   llegar un día y mes, a las 09:00 de la zona, cada año. El 29 de febrero, en un año que no
//   es bisiesto, es el 28. Con ellas y un bucle, la receta da la vuelta cada año.

import type { FaseReceta, FechaAnual, Hito, Receta, TipoHito, TransicionReceta } from "./recetas";
import { instanteLocal, partesLocales } from "./zona-horaria";

/** Hora de reloj (en la zona de la web) a la que se programan los cambios de fase de una receta. */
export const HORA_CAMBIO_DE_FASE = 9;

/**
 * Las transiciones de una receta sin ramas: cada fase con duración pasa por días a la
 * siguiente. Es lo que eran todas las recetas antes de las ramas.
 */
export function transicionesLineales(fases: Pick<FaseReceta, "dias">[]): TransicionReceta[] {
  return fases.flatMap((f, i) =>
    f.dias !== null && i + 1 < fases.length
      ? [{ desde: i, a: i + 1, condicion: "dias" as const, hito: null, max_vueltas: null, nombre: "" }]
      : [],
  );
}

/** Si la receta es una lista sin ramas (sus transiciones son las lineales). */
export function esLineal(receta: Pick<Receta, "fases" | "transiciones">): boolean {
  return JSON.stringify(receta.transiciones) === JSON.stringify(transicionesLineales(receta.fases));
}

/** «Fructificación» o, a partir de la segunda vez, «Fructificación, 2.ª vuelta». */
export function etiquetaFase(nombre: string, vuelta: number | null | undefined): string {
  return vuelta && vuelta > 1 ? `${nombre}, ${vuelta}.ª vuelta` : nombre;
}

export const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

/** Días que tiene un mes; sin año, los más que puede tener (febrero, 29). */
export function diasDelMes(mes: number, anio?: number): number {
  if (mes === 2) return anio === undefined || (anio % 4 === 0 && (anio % 100 !== 0 || anio % 400 === 0)) ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

/** Si es un día y un mes que existen (el 29 de febrero, también). */
export function esFechaAnual(f: unknown): f is FechaAnual {
  const x = f as FechaAnual | null;
  return (
    typeof x === "object" &&
    x !== null &&
    Number.isInteger(x.mes) &&
    x.mes >= 1 &&
    x.mes <= 12 &&
    Number.isInteger(x.dia) &&
    x.dia >= 1 &&
    x.dia <= diasDelMes(x.mes)
  );
}

/** «1 de marzo». */
export function textoFecha(f: FechaAnual): string {
  return `${f.dia} de ${MESES[f.mes - 1] ?? "?"}`;
}

/** «1 mar», para escribirla junto a una flecha. */
export function fechaCorta(f: FechaAnual): string {
  return `${f.dia} ${(MESES[f.mes - 1] ?? "?").slice(0, 3)}`;
}

/** La misma fecha `meses` meses después (o antes, en negativo); el día se recorta al último del mes. */
export function desfasarFecha(f: FechaAnual, meses: number): FechaAnual {
  const mes = ((((f.mes - 1 + meses) % 12) + 12) % 12) + 1;
  return { dia: Math.min(f.dia, diasDelMes(mes)), mes };
}

/** La receta con todas sus salidas por fecha movidas `meses` meses (hemisferio sur: 6). */
export function moverCalendario<T extends TransicionReceta>(transiciones: T[], meses: number): T[] {
  return transiciones.map((t) => (t.condicion === "fecha" && t.fecha ? { ...t, fecha: desfasarFecha(t.fecha, meses) } : t));
}

/**
 * El primer instante posterior a `despues_s` en que el reloj de `zona` marca las 09:00 de ese
 * día y mes: este año o el que viene. El 29 de febrero, en un año que no es bisiesto, es el 28.
 * Un cambio de hora no mueve las 09:00.
 */
export function proximaFecha(f: FechaAnual, despues_s: number, zona: string): number {
  const p = partesLocales(despues_s, zona);
  for (let anio = p.anio; ; anio++) {
    const t = instanteLocal(anio, f.mes, Math.min(f.dia, diasDelMes(f.mes, anio)), HORA_CAMBIO_DE_FASE, zona);
    if (t > despues_s) return t;
  }
}

/** La última vez, hasta `hasta_s` incluido, que llegó ese día y mes (a las 09:00 de `zona`). */
export function anteriorFecha(f: FechaAnual, hasta_s: number, zona: string): number {
  const p = partesLocales(hasta_s, zona);
  for (let anio = p.anio; ; anio--) {
    const t = instanteLocal(anio, f.mes, Math.min(f.dia, diasDelMes(f.mes, anio)), HORA_CAMBIO_DE_FASE, zona);
    if (t <= hasta_s) return t;
  }
}

/** «fuera de la caja hasta el 1 de marzo», o «fuera de la caja» si no se sabe hasta cuándo. */
export function textoFuera(fase: { hasta?: string | null }): string {
  return fase.hasta && fase.hasta !== "hasta el cierre" ? `fuera de la caja ${fase.hasta}` : "fuera de la caja";
}

/** Si la salida se sigue sola al llegar su momento (por días o por fecha), sin esperar a nadie. */
export function esAutomatica(t: Pick<TransicionReceta, "condicion">): boolean {
  return t.condicion === "dias" || t.condicion === "fecha";
}

/** Si la receta tiene alguna salida por fecha: sigue el año. */
export function sigueElAnio(receta: Pick<Receta, "transiciones">): boolean {
  return receta.transiciones.some((t) => t.condicion === "fecha");
}

/**
 * La salida que un cultivo que entró en la fase `nodo` en `entrada_s` seguirá solo, y cuándo:
 * de entre su primera salida por días que se pueda seguir (si la fase tiene duración; a las
 * 09:00 del día que resulta de sumar sus días al de la entrada) y sus salidas por fecha (la
 * próxima vez que llegue ese día y mes), la que llegue antes; a igualdad, la que va primero.
 * `null` si no tiene ninguna: espera a un hito, a una persona o al cierre.
 */
export function salidaAutomatica(
  receta: Pick<Receta, "fases" | "transiciones">,
  nodo: number,
  entrada_s: number,
  zona: string,
  disponible: (t: TransicionReceta) => boolean = () => true,
): { transicion: TransicionReceta; cuando: number } | null {
  const duracion = receta.fases[nodo]?.dias ?? null;
  let mejor: { transicion: TransicionReceta; cuando: number } | null = null;
  let porDias = false;
  for (const t of salidasDe(receta, nodo)) {
    if (!disponible(t)) continue;
    let cuando: number;
    if (t.condicion === "dias") {
      if (duracion === null || porDias) continue;
      porDias = true;
      const p = partesLocales(entrada_s, zona);
      cuando = instanteLocal(p.anio, p.mes, p.dia + duracion, HORA_CAMBIO_DE_FASE, zona);
    } else if (t.condicion === "fecha" && t.fecha) {
      cuando = proximaFecha(t.fecha, entrada_s, zona);
    } else continue;
    if (!mejor || cuando < mejor.cuando) mejor = { transicion: t, cuando };
  }
  return mejor;
}

/**
 * La fase en la que le toca estar hoy a un cultivo que empieza con la receta a mitad de
 * temporada: si la primera fase es de las que siguen el año (sale por fecha o se llega a ella
 * por fecha), aquella a la que lleva la salida por fecha que se cumplió por última vez; si no,
 * la primera (la receta arranca con fases que van por días: una siembra, una germinación).
 */
export function faseQueToca(receta: Pick<Receta, "fases" | "transiciones">, ahora_s: number, zona: string): number {
  const porFecha = receta.transiciones.filter((t) => t.condicion === "fecha" && t.fecha && t.a < receta.fases.length);
  if (!porFecha.some((t) => t.desde === 0 || t.a === 0)) return 0;
  let mejor = 0;
  let ultima = -Infinity;
  for (const t of porFecha) {
    const cuando = anteriorFecha(t.fecha!, ahora_s, zona);
    if (cuando > ultima) {
      ultima = cuando;
      mejor = t.a;
    }
  }
  return mejor;
}

/** Salidas de una fase, por orden de prioridad. */
export function salidasDe(receta: Pick<Receta, "transiciones">, nodo: number): TransicionReceta[] {
  return receta.transiciones.filter((t) => t.desde === nodo);
}

const ARTICULO_HITO: Record<TipoHito, string> = { cosecha: "una cosecha", nota: "una nota", incidencia: "una incidencia" };

/** «al anotar una cosecha», «al anotar «primordios»», «al anotar una nota con «primordios»». */
export function textoHito(h: Hito): string {
  if (h.tipo && h.marca) return `al anotar ${ARTICULO_HITO[h.tipo]} con «${h.marca}»`;
  if (h.marca) return `al anotar «${h.marca}»`;
  return `al anotar ${ARTICULO_HITO[h.tipo ?? "nota"]}`;
}

/** Cuándo se sigue una transición: «a los 7 días», «a mano», «al anotar una cosecha», «el 1 de marzo». */
export function textoCondicion(t: TransicionReceta, fases: Pick<FaseReceta, "dias">[]): string {
  if (t.condicion === "manual") return "a mano";
  if (t.condicion === "hito") return t.hito ? textoHito(t.hito) : "al anotar un hito";
  if (t.condicion === "fecha") return t.fecha ? `el ${textoFecha(t.fecha)}` : "por fecha";
  const dias = fases[t.desde]?.dias ?? null;
  return dias === null ? "por días" : `a los ${dias} ${dias === 1 ? "día" : "días"}`;
}

/** La condición en corto, para escribirla junto a la flecha: «14 días», «al cosechar», «a mano». */
export function condicionCorta(t: TransicionReceta, fases: Pick<FaseReceta, "dias">[]): string {
  if (t.condicion === "manual") return "a mano";
  if (t.condicion === "hito") {
    if (t.hito?.tipo === "cosecha" && !t.hito.marca) return "al cosechar";
    return t.hito ? textoHito(t.hito) : "al anotar un hito";
  }
  if (t.condicion === "fecha") return t.fecha ? fechaCorta(t.fecha) : "por fecha";
  const dias = fases[t.desde]?.dias ?? null;
  return dias === null ? "por días" : `${dias} ${dias === 1 ? "día" : "días"}`;
}

/** Con qué condición nace una salida nueva (src/lib/editor-receta.ts), dicho para la persona. */
export function condicionPorDefectoTexto(dias: number | null, yaSalePorDias: boolean): string {
  return dias !== null && !yaSalePorDias ? "saldrá al cumplir sus días" : "saldrá a mano";
}

/**
 * Hasta cuándo dura una fase sin duración: «hasta la cosecha» si sale al anotar una,
 * «hasta anotar «primordios»», «hasta pasarla a mano», «hasta el 1 de marzo» si sale por
 * fecha o, sin salidas, «hasta el cierre».
 */
export function hastaCuando(receta: Pick<Receta, "transiciones">, nodo: number): string {
  return hastaCuandoSalidas(salidasDe(receta, nodo));
}

function hastaCuandoSalidas(salidas: TransicionReceta[]): string {
  const otras = salidas.filter((t) => t.condicion !== "dias");
  if (otras.length === 0) return "hasta el cierre";
  const textos = otras.map((t) =>
    t.condicion === "manual"
      ? "hasta pasarla a mano"
      : t.condicion === "fecha"
        ? `hasta ${t.fecha ? `el ${textoFecha(t.fecha)}` : "su fecha"}`
        : t.hito?.tipo === "cosecha" && !t.hito.marca
        ? "hasta la cosecha"
        : `hasta ${textoHito(t.hito ?? { tipo: null, marca: null }).replace(/^al /, "")}`,
  );
  return textos.filter((x, i) => textos.indexOf(x) === i).join(" o ");
}

/** Si alguna transición vuelve a una fase anterior (o a la misma): oleadas. */
export function tieneBucles(receta: Pick<Receta, "transiciones">): boolean {
  return receta.transiciones.some((t) => t.a <= t.desde);
}

export interface PasoCadena {
  /** Fase de la receta (posición, desde 0). */
  nodo: number;
  /** Segundos Unix en que se entra: la primera, en la entrada; las demás, a las 09:00 de su día. */
  empieza: number;
  /** Vuelta en esa fase (1 = la primera vez). */
  vuelta: number;
}

/**
 * El camino que sigue solo (por días o por fecha) un cultivo que entra en la fase `nodo` en
 * `entrada_s`: esa fase y, mientras la última tenga una salida automática que se pueda seguir
 * (`salidaAutomatica`, con los límites de vueltas), la fase a la que lleva, a las 09:00 (reloj
 * de `zona`) de su día: el que resulta de sumar las duraciones al día de la entrada, o el día
 * y mes de la salida por fecha (un cambio de hora no mueve las 09:00). Se para en una fase
 * sin salida automática (espera un hito, a alguien o el cierre) y al volver a una fase que ya
 * está en el camino: lo que sigue se programa al llegar a ella. Así una receta que sigue el
 * año se programa de vuelta en vuelta, sin fin.
 *
 * `vueltas(n)` dice cuántas veces ha entrado ya el cultivo en la fase `n` sin contar este
 * camino; con `entradaContada`, la entrada en `nodo` ya está contada ahí.
 */
export function cadenaPorDias(
  receta: Pick<Receta, "fases" | "transiciones">,
  nodo: number,
  entrada_s: number,
  zona: string,
  vueltas: (n: number) => number = () => 0,
  entradaContada = false,
): PasoCadena[] {
  const enCamino = new Map<number, number>([[nodo, entradaContada ? 0 : 1]]);
  const llevadas = (n: number) => vueltas(n) + (enCamino.get(n) ?? 0);
  const pasos: PasoCadena[] = [{ nodo, empieza: entrada_s, vuelta: llevadas(nodo) }];
  const vistos = new Set([nodo]);
  let entrada = entrada_s;
  for (let actual = nodo; ; ) {
    const sale = salidaAutomatica(receta, actual, entrada, zona, (x) => x.max_vueltas === null || llevadas(x.a) < x.max_vueltas);
    if (!sale) break;
    const t = sale.transicion;
    enCamino.set(t.a, (enCamino.get(t.a) ?? 0) + 1);
    pasos.push({ nodo: t.a, empieza: sale.cuando, vuelta: llevadas(t.a) });
    if (vistos.has(t.a)) break;
    vistos.add(t.a);
    actual = t.a;
    entrada = sale.cuando;
  }
  return pasos;
}

// ---------------------------------------------------------------------------------------
// Colocación
// ---------------------------------------------------------------------------------------

export interface NodoColocado {
  indice: number;
  /** Columna (de izquierda a derecha), o fila en vertical; desde 0. */
  nivel: number;
  /** Posición dentro de su nivel, desde 0. */
  fila: number;
  /**
   * Posición en la lista de todas, por niveles y dentro de cada nivel por filas: en vertical
   * (pantallas estrechas) cada fase va en su fila, en este orden.
   */
  orden: number;
}

/** `avance`: al nivel siguiente; `salto`: a uno más allá; `vuelta`: a una fase anterior (bucle). */
export type TipoArista = "avance" | "salto" | "vuelta";

/** Una flecha del dibujo: todas las transiciones entre dos mismas fases van juntas. */
export interface AristaColocada {
  desde: number;
  a: number;
  tipo: TipoArista;
  /** Índices de esas transiciones en la lista de la receta, por orden. */
  transiciones: number[];
  /**
   * En vertical (una fase por fila): `avance` si va a la fila siguiente, `vuelta` si va a
   * una anterior y `salto` si se salta alguna.
   */
  tipoVertical: TipoArista;
}

export interface Colocacion {
  nodos: NodoColocado[];
  aristas: AristaColocada[];
  /** Cuántos niveles y cuántas filas tiene el más poblado. */
  niveles: number;
  filas: number;
}

/** Coloca las `n` fases de una receta y clasifica sus transiciones (ver arriba). */
export function colocarGrafo(n: number, transiciones: Pick<TransicionReceta, "desde" | "a">[]): Colocacion {
  const validas = transiciones
    .map((t, k) => ({ desde: t.desde, a: t.a, k }))
    .filter((t) => Number.isInteger(t.desde) && Number.isInteger(t.a) && t.desde >= 0 && t.a >= 0 && t.desde < n && t.a < n && t.desde !== t.a);
  // Recorrido en profundidad desde la primera fase (y luego desde las que no se alcanzan, en
  // orden): una transición hacia una fase que está en la pila del recorrido vuelve atrás.
  const estado = new Array<0 | 1 | 2>(n).fill(0);
  const atras = new Set<number>();
  const visitar = (v: number) => {
    estado[v] = 1;
    for (const t of validas) {
      if (t.desde !== v) continue;
      if (estado[t.a] === 1) atras.add(t.k);
      else if (estado[t.a] === 0) visitar(t.a);
    }
    estado[v] = 2;
  };
  for (let v = 0; v < n; v++) if (estado[v] === 0) visitar(v);
  const adelante = validas.filter((t) => !atras.has(t.k));
  // Sin las vueltas no hay ciclos: el nivel es el camino más largo hasta cada fase.
  const nivel = new Array<number>(n).fill(0);
  for (let paso = 0; paso < n; paso++) {
    for (const t of adelante) if (nivel[t.a] < nivel[t.desde] + 1) nivel[t.a] = nivel[t.desde] + 1;
  }
  const niveles = n === 0 ? 0 : Math.max(...nivel) + 1;
  const fila = new Array<number>(n).fill(0);
  let filas = 0;
  for (let l = 0; l < niveles; l++) {
    const clave = (i: number) => {
      const previas = adelante.filter((t) => t.a === i).map((t) => fila[t.desde]);
      return previas.length === 0 ? 0 : previas.reduce((s, x) => s + x, 0) / previas.length;
    };
    const enNivel = [...Array(n).keys()].filter((i) => nivel[i] === l).map((i) => ({ i, c: clave(i) }));
    enNivel.sort((x, y) => x.c - y.c || x.i - y.i).forEach((x, f) => (fila[x.i] = f));
    filas = Math.max(filas, enNivel.length);
  }
  const orden = new Array<number>(n).fill(0);
  [...Array(n).keys()].sort((x, y) => nivel[x] - nivel[y] || fila[x] - fila[y]).forEach((i, o) => (orden[i] = o));
  const aristas: AristaColocada[] = [];
  for (const t of validas) {
    const ya = aristas.find((x) => x.desde === t.desde && x.a === t.a);
    if (ya) {
      ya.transiciones.push(t.k);
      continue;
    }
    const tipo: TipoArista = atras.has(t.k) ? "vuelta" : nivel[t.a] - nivel[t.desde] > 1 ? "salto" : "avance";
    const salto = orden[t.a] - orden[t.desde];
    const tipoVertical: TipoArista = salto < 0 ? "vuelta" : salto > 1 ? "salto" : "avance";
    aristas.push({ desde: t.desde, a: t.a, tipo, tipoVertical, transiciones: [t.k] });
  }
  return {
    nodos: [...Array(n).keys()].map((i) => ({ indice: i, nivel: nivel[i], fila: fila[i], orden: orden[i] })),
    aristas,
    niveles,
    filas,
  };
}

/** Lo que se escribe junto a una flecha: una línea por transición («Otra oleada: al cosechar (máx. 2)»). */
export function lineasArista(ts: TransicionReceta[], fases: Pick<FaseReceta, "dias">[]): string[] {
  return ts.map(
    (t) => `${t.nombre ? `${t.nombre}: ` : ""}${condicionCorta(t, fases)}${t.max_vueltas !== null ? ` (máx. ${t.max_vueltas})` : ""}`,
  );
}

/** Parte un texto en líneas de como mucho `ancho` caracteres, por las palabras. */
export function partirTexto(texto: string, ancho = 20): string[] {
  const lineas: string[] = [];
  let actual = "";
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    if (actual && actual.length + 1 + palabra.length > ancho) {
      lineas.push(actual);
      actual = palabra;
    } else actual = actual ? `${actual} ${palabra}` : palabra;
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/** Lo que necesita el dibujo de cada flecha (FlechasFlujo, flechas-flujo.tsx). */
export interface AristaDibujo {
  desde: number;
  a: number;
  tipo: TipoArista;
  tipoVertical: TipoArista;
  lineas: string[];
}

export function aristasDeReceta(fases: Pick<FaseReceta, "dias">[], transiciones: TransicionReceta[], colocacion?: Colocacion): AristaDibujo[] {
  const c = colocacion ?? colocarGrafo(fases.length, transiciones);
  return c.aristas.map((x) => ({
    desde: x.desde,
    a: x.a,
    tipo: x.tipo,
    tipoVertical: x.tipoVertical,
    // La rama en su línea y la condición en la siguiente, partidas si no caben.
    lineas: lineasArista(
      x.transiciones.map((k) => transiciones[k]),
      fases,
    ).flatMap((l) => {
      const i = l.indexOf(": ");
      return (i > 0 ? [l.slice(0, i + 1), l.slice(i + 2)] : [l]).flatMap((parte) => partirTexto(parte));
    }),
  }));
}

// ---------------------------------------------------------------------------------------
// Trazado
// ---------------------------------------------------------------------------------------

export interface Caja {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

export type Orientacion = "horizontal" | "vertical";

export interface Trazo {
  /** Camino SVG. */
  d: string;
  /**
   * Dónde va la etiqueta: (x, y) es la línea más cercana a la flecha; las demás se apilan
   * hacia `sentido` (-1, hacia arriba; 1, hacia abajo).
   */
  etiqueta: { x: number; y: number; ancla: "start" | "middle" | "end"; sentido: 1 | -1 };
}

/** Lo que ocupan todas las fases: los arcos rodean el dibujo por fuera. */
export interface Limites {
  arriba: number;
  abajo: number;
  izquierda: number;
  derecha: number;
}

/** Separación de los arcos del borde del dibujo, y entre arcos del mismo lado. */
export const ALTURA_ARCO = 22;
export const PASO_ARCO = 16;

const r = (v: number) => Math.round(v * 10) / 10;

/**
 * La flecha de `o` a `d` (ver arriba). `carril` separa los arcos de un mismo lado para que
 * no se monten (0, 1, 2…); `carriles` es cuántos hay en ese lado: en vertical, las
 * etiquetas de los arcos van por fuera del último, para que ningún arco las cruce.
 */
export function trazarArista(
  o: Caja,
  d: Caja,
  tipo: TipoArista,
  orientacion: Orientacion,
  limites: Limites,
  carril = 0,
  carriles = carril + 1,
): Trazo {
  const altura = ALTURA_ARCO + carril * PASO_ARCO;
  // Una curva cúbica sube 3/4 de lo que se separan sus puntos de control.
  const control = altura / 0.75;
  if (orientacion === "horizontal") {
    if (tipo === "avance") {
      const s = { x: o.x + o.ancho, y: o.y + o.alto / 2 };
      const e = { x: d.x, y: d.y + d.alto / 2 };
      const c = (e.x - s.x) / 2;
      return {
        d: `M${r(s.x)} ${r(s.y)} C${r(s.x + c)} ${r(s.y)} ${r(e.x - c)} ${r(e.y)} ${r(e.x)} ${r(e.y)}`,
        etiqueta: { x: r((s.x + e.x) / 2), y: r((s.y + e.y) / 2 - 6), ancla: "middle", sentido: -1 },
      };
    }
    const arriba = tipo === "vuelta";
    const sy = arriba ? o.y : o.y + o.alto;
    const ey = arriba ? d.y : d.y + d.alto;
    const borde = arriba ? limites.arriba : limites.abajo;
    const cy = arriba ? borde - control : borde + control;
    const sx = o.x + o.ancho / 2;
    const ex = d.x + d.ancho / 2;
    return {
      d: `M${r(sx)} ${r(sy)} C${r(sx)} ${r(cy)} ${r(ex)} ${r(cy)} ${r(ex)} ${r(ey)}`,
      etiqueta: arriba
        ? { x: r((sx + ex) / 2), y: r(borde - altura - 6), ancla: "middle", sentido: -1 }
        : { x: r((sx + ex) / 2), y: r(borde + altura + 14), ancla: "middle", sentido: 1 },
    };
  }
  if (tipo === "avance") {
    const s = { x: o.x + o.ancho / 2, y: o.y + o.alto };
    const e = { x: d.x + d.ancho / 2, y: d.y };
    const c = (e.y - s.y) / 2;
    return {
      d: `M${r(s.x)} ${r(s.y)} C${r(s.x)} ${r(s.y + c)} ${r(e.x)} ${r(e.y - c)} ${r(e.x)} ${r(e.y)}`,
      etiqueta: { x: r((s.x + e.x) / 2 + 8), y: r((s.y + e.y) / 2 + 4), ancla: "start", sentido: 1 },
    };
  }
  // En vertical, las vueltas y los saltos rodean por la derecha (cada uno en su carril): a la
  // izquierda no queda sitio para la etiqueta en una pantalla estrecha.
  const sx = o.x + o.ancho;
  const ex = d.x + d.ancho;
  const cx = limites.derecha + control;
  const sy = o.y + o.alto / 2;
  const ey = d.y + d.alto / 2;
  return {
    d: `M${r(sx)} ${r(sy)} C${r(cx)} ${r(sy)} ${r(cx)} ${r(ey)} ${r(ex)} ${r(ey)}`,
    etiqueta: {
      x: r(limites.derecha + ALTURA_ARCO + (Math.max(carriles, carril + 1) - 1) * PASO_ARCO + 6),
      y: r((sy + ey) / 2),
      ancla: "start",
      sentido: 1,
    },
  };
}

// ---------------------------------------------------------------------------------------
// Validación del editor
// ---------------------------------------------------------------------------------------

export type TipoProblema =
  | "inalcanzable"
  | "sin-salida"
  | "bucle-cerrado"
  | "dias-sin-duracion"
  | "hito-vacio"
  | "fecha-vacia"
  | "misma-fase"
  | "repetida"
  | "demasiadas-salidas";

export interface Problema {
  tipo: TipoProblema;
  /** Grave: el servidor no la guardaría. Si no, es un aviso: se puede guardar. */
  grave: boolean;
  /** Fases a las que afecta (para marcarlas en el dibujo). */
  fases: number[];
  texto: string;
}

/** Fases a las que se llega desde `inicio` siguiendo las transiciones (incluida ella). */
function alcanzables(n: number, ts: Pick<TransicionReceta, "desde" | "a">[], inicio: number): Set<number> {
  const vistas = new Set([inicio]);
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const t of ts) {
      if (vistas.has(t.desde) && t.a >= 0 && t.a < n && !vistas.has(t.a)) {
        vistas.add(t.a);
        cambio = true;
      }
    }
  }
  return vistas;
}

/**
 * Lo que tiene mal (o raro) una receta mientras se edita:
 * - graves (no se guardaría): una fase a la que no se llega desde la primera, una salida por
 *   días desde una fase sin duración, un hito sin nada que anotar, una transición que sale y
 *   llega a la misma fase, una salida repetida y más de `maximoSalidas` salidas;
 * - avisos: una fase con duración que no tiene salida (al acabar sus días el cultivo se queda
 *   ahí: la final no suele llevar duración), y un bucle sin forma de salir (un grupo de fases
 *   que se llevan unas a otras sin ninguna salida fuera).
 */
export function problemasReceta(
  fases: Pick<FaseReceta, "nombre" | "dias">[],
  transiciones: TransicionReceta[],
  maximoSalidas = 4,
): Problema[] {
  const n = fases.length;
  const nombre = (i: number) => `«${fases[i]?.nombre || `Fase ${i + 1}`}»`;
  const problemas: Problema[] = [];
  const validas = transiciones.filter((t) => t.desde >= 0 && t.desde < n && t.a >= 0 && t.a < n);
  const vistas = new Set<string>();
  transiciones.forEach((t) => {
    if (!validas.includes(t)) return;
    if (t.desde === t.a) {
      problemas.push({ tipo: "misma-fase", grave: true, fases: [t.desde], texto: `Una salida de ${nombre(t.desde)} vuelve a la misma fase: tiene que ir a otra.` });
      return;
    }
    if (t.condicion === "dias" && fases[t.desde].dias === null) {
      problemas.push({
        tipo: "dias-sin-duracion",
        grave: true,
        fases: [t.desde],
        texto: `${nombre(t.desde)} sale por días hacia ${nombre(t.a)} pero no tiene duración: pónsela o cambia la condición.`,
      });
    }
    if (t.condicion === "hito" && !t.hito?.tipo && !t.hito?.marca?.trim()) {
      problemas.push({
        tipo: "hito-vacio",
        grave: true,
        fases: [t.desde],
        texto: `La salida de ${nombre(t.desde)} hacia ${nombre(t.a)} espera un hito: di qué hay que anotar (un tipo, una palabra o las dos).`,
      });
    }
    if (t.condicion === "fecha" && !esFechaAnual(t.fecha)) {
      problemas.push({
        tipo: "fecha-vacia",
        grave: true,
        fases: [t.desde],
        texto: `La salida de ${nombre(t.desde)} hacia ${nombre(t.a)} va por fecha: di un día y un mes que existan.`,
      });
    }
    const clave = JSON.stringify([
      t.desde,
      t.a,
      t.condicion,
      t.condicion === "hito" ? [t.hito?.tipo ?? null, t.hito?.marca?.trim() || null] : t.condicion === "fecha" ? [t.fecha?.dia ?? null, t.fecha?.mes ?? null] : null,
    ]);
    if (vistas.has(clave)) {
      problemas.push({ tipo: "repetida", grave: true, fases: [t.desde], texto: `${nombre(t.desde)} tiene dos salidas iguales hacia ${nombre(t.a)}.` });
    }
    vistas.add(clave);
  });
  for (let i = 0; i < n; i++) {
    const salen = validas.filter((t) => t.desde === i && t.a !== i).length;
    if (salen > maximoSalidas) {
      problemas.push({ tipo: "demasiadas-salidas", grave: true, fases: [i], texto: `${nombre(i)} tiene ${salen} salidas: como mucho ${maximoSalidas}.` });
    }
  }
  const utiles = validas.filter((t) => t.desde !== t.a);
  if (n > 0) {
    const desdeLaPrimera = alcanzables(n, utiles, 0);
    for (let i = 0; i < n; i++) {
      if (!desdeLaPrimera.has(i)) {
        problemas.push({
          tipo: "inalcanzable",
          grave: true,
          fases: [i],
          texto: `No se llega a ${nombre(i)} desde la primera fase: únela con una transición que llegue a ella, o quítala.`,
        });
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (fases[i].dias !== null && !utiles.some((t) => t.desde === i)) {
      problemas.push({
        tipo: "sin-salida",
        grave: false,
        fases: [i],
        texto: `${nombre(i)} dura ${fases[i].dias} ${fases[i].dias === 1 ? "día" : "días"} pero no tiene salida: al acabar, el cultivo se queda ahí hasta el cierre. Si es la final, quítale la duración; si no, únela con la que sigue.`,
      });
    }
  }
  // Bucles cerrados: grupos de fases que se alcanzan unas a otras sin salida fuera.
  const alcance = [...Array(n).keys()].map((i) => alcanzables(n, utiles, i));
  const hechas = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (hechas.has(i)) continue;
    const grupo = [...Array(n).keys()].filter((j) => alcance[i].has(j) && alcance[j].has(i));
    grupo.forEach((j) => hechas.add(j));
    if (grupo.length < 2) continue;
    const saleFuera = utiles.some((t) => grupo.includes(t.desde) && !grupo.includes(t.a));
    // Un bucle por fecha es el año de una planta que no se acaba: reposo, crecimiento y vuelta.
    const anual = utiles.some((t) => t.condicion === "fecha" && grupo.includes(t.desde) && grupo.includes(t.a));
    if (!saleFuera && !anual) {
      problemas.push({
        tipo: "bucle-cerrado",
        grave: false,
        fases: grupo,
        texto: `${grupo.map(nombre).join(", ").replace(/, ([^,]*)$/, " y $1")} forman un bucle sin salida: el cultivo no llega nunca a una fase final. Añade una salida (por ejemplo, «Terminar» a mano).`,
      });
    }
  }
  return problemas;
}

// ---------------------------------------------------------------------------------------
// Vista previa
// ---------------------------------------------------------------------------------------

export interface PasoPrevia {
  nodo: number;
  fase: string;
  vuelta: number;
  /** Segundos Unix en que empezaría; la primera, en el inicio; las demás, a las 09:00 de su día. */
  empieza: number;
  /** Fecha calculada después de una fase que espera: sería así si el hito o la decisión llegan al acabar sus días. */
  estimada: boolean;
  dias: number | null;
  /**
   * Si la fase no sale sola por días: qué espera (`hito`, `decision` o las dos cosas) y hasta
   * cuándo, o `cierre` si ya no sale de ella.
   */
  espera: { tipo: "hito" | "decision" | "hito-o-decision" | "cierre"; texto: string } | null;
  /** La fase se pasa fuera de la caja. */
  fuera: boolean;
}

export interface VistaPrevia {
  pasos: PasoPrevia[];
  /** Se ha cortado en `maximo` pasos (un bucle sin límite de vueltas). */
  cortada: boolean;
}

/**
 * El calendario de una receta empezada en `inicio_s` (en la fase `primera`) si todo fuera
 * solo: cada fase sigue su salida por días o por fecha (`salidaAutomatica`, con los límites
 * de vueltas). Una
 * fase que espera a un hito o a una decisión se marca; si tiene duración orientativa, se
 * sigue por su primera salida como si llegara al acabar esos días (fechas estimadas); si no
 * la tiene, ahí se acaba el calendario. Se corta en `maximo` pasos.
 */
export function previsualizar(
  receta: Pick<Receta, "fases" | "transiciones">,
  inicio_s: number,
  zona: string,
  maximo = 12,
  primera = 0,
): VistaPrevia {
  const pasos: PasoPrevia[] = [];
  if (receta.fases.length === 0) return { pasos, cortada: false };
  const vueltas = new Map<number, number>();
  let nodo = primera >= 0 && primera < receta.fases.length ? primera : 0;
  let entrada = inicio_s;
  let estimada = false;
  for (;;) {
    vueltas.set(nodo, (vueltas.get(nodo) ?? 0) + 1);
    const f = receta.fases[nodo];
    const libre = (t: TransicionReceta) => t.max_vueltas === null || (vueltas.get(t.a) ?? 0) < t.max_vueltas;
    const sola = salidaAutomatica(receta, nodo, entrada, zona, libre);
    const otras = salidasDe(receta, nodo).filter((t) => libre(t) && !esAutomatica(t));
    let espera: PasoPrevia["espera"] = null;
    if (!sola) {
      if (otras.length === 0) espera = { tipo: "cierre", texto: "hasta el cierre" };
      else {
        const manual = otras.some((t) => t.condicion === "manual");
        const hito = otras.some((t) => t.condicion === "hito");
        espera = { tipo: manual && hito ? "hito-o-decision" : manual ? "decision" : "hito", texto: hastaCuandoSalidas(otras) };
      }
    }
    pasos.push({ nodo, fase: f.nombre, vuelta: vueltas.get(nodo)!, empieza: entrada, estimada, dias: f.dias, espera, fuera: f.fuera === true });
    // Una fase que espera, con duración orientativa: como si el hito o la decisión llegaran al acabar sus días.
    let sigue: { a: number; cuando: number } | null = sola ? { a: sola.transicion.a, cuando: sola.cuando } : null;
    if (!sigue && f.dias !== null && otras[0]) {
      const p = partesLocales(entrada, zona);
      sigue = { a: otras[0].a, cuando: instanteLocal(p.anio, p.mes, p.dia + f.dias, HORA_CAMBIO_DE_FASE, zona) };
    }
    if (!sigue) return { pasos, cortada: false };
    if (!sola) estimada = true;
    if (pasos.length >= maximo) return { pasos, cortada: true };
    nodo = sigue.a;
    entrada = sigue.cuando;
  }
}
