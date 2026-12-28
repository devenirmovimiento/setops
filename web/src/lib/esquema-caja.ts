// La caja dibujada (interfaz 3.3): dónde va cada pieza de una estación en su esquema y qué
// dice de ella. Se genera de su composición: las salidas que tiene y la función de cada una
// (`actuadores.<id>.funcion`, la de `/api/composicion`), y los sensores que lleva. En
// «Ahora» con el estado en vivo (cada salida encendida, apagada, en pausa o en prueba, con su
// motivo); en «Placa y composición», en estático, solo lo que hay montado. Sin React: lo pinta
// `EsquemaCaja` (src/app/componentes/esquema-caja.tsx).
//
// El dibujo no enciende nada ni lleva a nada que encienda: es una imagen del estado.

import { nombreSalida, type EstadoActuador, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { nombreCortoLuz, tipoDeLuz, type TipoLuz } from "@/lib/tipos-luz";
import {
  clase,
  estadoSalida,
  explicarActuador,
  motivoBreve,
  type Clase,
  type ContextoExplicacion,
  type EstadoSalida,
  type TonoExplicacion,
} from "@/lib/explicacion";

/** El lienzo del esquema, en unidades del `viewBox`. */
export const ANCHO_ESQUEMA = 400;
export const ALTO_ESQUEMA = 272;

/** La caja (la cámara de fructificación) dentro del lienzo. */
export const CAJA = { x: 64, y: 28, ancho: 272, alto: 192 } as const;

/** El depósito, en el suelo de la caja: los atomizadores flotan en él. */
export const DEPOSITO = { x: 78, y: 176, ancho: 124, alto: 36 } as const;

/** El bloque de sustrato del cultivo, en medio: decorativo, salvo la sonda si la hay. */
export const SUSTRATO = { x: 214, y: 112, ancho: 46, alto: 64 } as const;

/** La franja de abajo donde se lee el motivo de la pieza enfocada. */
export const FRANJA_MOTIVO_Y = 258;

/**
 * Dónde va cada clase de salida: un tramo (de `desde` a `hasta`) a lo largo de un eje. Si hay
 * varias de la misma clase, se reparten por igual en su tramo.
 */
const ZONAS: Record<Clase, { eje: "x" | "y"; desde: number; hasta: number; fijo: number }> = {
  // Sobre el agua del depósito.
  atomizador: { eje: "x", desde: DEPOSITO.x + 8, hasta: DEPOSITO.x + DEPOSITO.ancho - 8, fijo: DEPOSITO.y - 10 },
  // En el techo, a la izquierda.
  luz: { eje: "x", desde: CAJA.x + 20, hasta: CAJA.x + 140, fijo: CAJA.y + 18 },
  // Ventilador interior, arriba a la derecha.
  recirculacion: { eje: "x", desde: CAJA.x + 150, hasta: CAJA.x + 230, fijo: CAJA.y + 26 },
  // Ventilador de renovación: en la pared derecha, metiendo aire.
  ventilador: { eje: "y", desde: CAJA.y + 30, hasta: CAJA.y + 130, fijo: CAJA.x + CAJA.ancho },
  // En el suelo, a la derecha.
  calentador: { eje: "x", desde: CAJA.x + 200, hasta: CAJA.x + CAJA.ancho - 12, fijo: CAJA.y + CAJA.alto - 32 },
  // Fuera, a la izquierda del depósito: lo rellena por un tubo.
  bomba: { eje: "y", desde: CAJA.y + 150, hasta: CAJA.y + 200, fijo: 30 },
  // Fuera, a la izquierda, por encima de la de rellenado: riega el sustrato por un tubo.
  riego: { eje: "y", desde: CAJA.y + 89, hasta: CAJA.y + 119, fijo: 30 },
  // Fuera, a la izquierda y arriba: toma y devuelve el aire de la caja por un conducto.
  secado: { eje: "y", desde: CAJA.y + 30, hasta: CAJA.y + 50, fijo: 30 },
  // Fuera, a la derecha y arriba: echa su calor fuera y mete el frío por un conducto.
  frio: { eje: "y", desde: CAJA.y + 2, hasta: CAJA.y + 14, fijo: 370 },
  // Fuera, a la derecha, bajo el aparato de frío: la válvula de la botella, con su tubo a la caja.
  co2: { eje: "y", desde: CAJA.y + 128, hasta: CAJA.y + 142, fijo: 370 },
  // Lo que la web no sabe qué es: fuera, a la derecha, abajo.
  otro: { eje: "y", desde: CAJA.y + 150, hasta: CAJA.y + 220, fijo: 370 },
};

/**
 * Las luces cuando son varias y tienen tipo, o son tres o más: ocupan todo el techo, con el rótulo por
 * encima de la tapa, y el ventilador interior baja un poco para dejarles sitio.
 */
const LUCES_ANCHAS = { eje: "x", desde: CAJA.x + 20, hasta: CAJA.x + CAJA.ancho - 12, fijo: CAJA.y + 18 } as const;
const BAJADA_RECIRCULACION = 28;

/** Orden de las clases en el texto: como se leen en la caja, del agua al aire. */
const ORDEN_CLASES: readonly Clase[] = ["atomizador", "ventilador", "calentador", "luz", "recirculacion", "bomba", "riego", "secado", "frio", "co2", "otro"];

/** Una salida tal como la sabe quien pinta el esquema. */
export interface SalidaEsquema {
  id: string;
  /** Su función (`humedad`, `extraccion`…); sin ella, se deduce del id. */
  funcion?: string | null;
  /** Montada: las no montadas no se dibujan. */
  instalada: boolean;
  /** Su estado en vivo, si lo hay (en «Ahora»); sin él, el esquema es estático. */
  actuador?: EstadoActuador;
}

/** Los sensores de la caja: `true` responde, `false` no, `null` no se sabe; ausente, no lo lleva. */
export interface SensoresEsquema {
  sht45?: boolean | null;
  scd40?: boolean | null;
  /** La sonda del sustrato. */
  sustrato?: boolean | null;
  /** El modelo de los dos del aire, si se sabe («SHT31», «SCD41»). */
  nombres?: { sht45?: string; scd40?: string };
  /** El flotador del depósito: `agua` `true` con agua, `false` sin, `null` sin lectura. */
  deposito?: { agua: boolean | null };
}

export interface PiezaEsquema {
  id: string;
  nombre: string;
  /** Lo que se lee bajo el icono: el nombre o, si hay varias de su clase, lo que las distingue. */
  rotulo: string;
  /** El rótulo va por encima de la pieza, no debajo: las luces cuando ocupan todo el techo. */
  rotuloArriba: boolean;
  /** Una luz de un color conocido (src/lib/tipos-luz.ts), que se pinta con él. */
  tipoLuz: TipoLuz | null;
  clase: Clase;
  x: number;
  y: number;
  /** En vivo: su estado y su tono (`explicarActuador`); en estático, `null`. */
  estado: EstadoSalida | null;
  tono: TonoExplicacion | null;
  /** El motivo breve (`motivoBreve`), o `null` en estático. */
  motivo: string | null;
  /** Lo que dice la pieza entera, para el lector y la franja del motivo. */
  texto: string;
}

export interface SensorEsquema {
  id: "sht45" | "scd40" | "sustrato";
  nombre: string;
  /** Qué mide, en pocas palabras. */
  mide: string;
  x: number;
  y: number;
  responde: boolean | null;
  texto: string;
}

export interface EsquemaCaja {
  piezas: PiezaEsquema[];
  sensores: SensorEsquema[];
  /** El depósito: se dibuja si hay atomizadores, bomba (de rellenado o de riego) o flotador. */
  deposito: { conFlotador: boolean; agua: boolean | null; texto: string } | null;
  /** Va en vivo (con estados) o es el dibujo de lo montado. */
  enVivo: boolean;
  /** Lo que dibuja, en una frase: qué salidas tiene, por clase. */
  resumen: string;
  /** Lo que dicen los sensores y el depósito, en una frase (las salidas van en su lista). */
  textoSensores: string;
}

const NOMBRE_CLASE: Record<Clase, [string, string]> = {
  atomizador: ["atomizador", "atomizadores"],
  ventilador: ["ventilador de renovación", "ventiladores de renovación"],
  calentador: ["calentador", "calentadores"],
  luz: ["luz", "luces"],
  recirculacion: ["ventilador interior", "ventiladores interiores"],
  bomba: ["bomba de rellenado", "bombas de rellenado"],
  riego: ["bomba de riego", "bombas de riego"],
  secado: ["deshumidificador", "deshumidificadores"],
  frio: ["aparato de frío", "aparatos de frío"],
  co2: ["válvula de CO₂", "válvulas de CO₂"],
  otro: ["otra salida", "otras salidas"],
};

const SENSORES: { id: SensorEsquema["id"]; nombre: string; mide: string; x: number; y: number }[] = [
  { id: "sht45", nombre: "SHT45", mide: "temperatura y humedad", x: CAJA.x + 22, y: CAJA.y + 56 },
  { id: "scd40", nombre: "SCD40", mide: "CO₂", x: CAJA.x + 22, y: CAJA.y + 88 },
  { id: "sustrato", nombre: "Sonda del sustrato", mide: "temperatura del sustrato", x: SUSTRATO.x + SUSTRATO.ancho / 2, y: SUSTRATO.y + 40 },
];

/** Reparte `n` piezas en un tramo: cada una en el centro de su parte. */
function repartir(desde: number, hasta: number, n: number): number[] {
  const paso = (hasta - desde) / n;
  return Array.from({ length: n }, (_, i) => Math.round(desde + paso * (i + 0.5)));
}

/** «Atomizador A» → «A», «Ventilador 2» → «2»: lo que distingue a una de las de su clase. */
function rotuloCorto(nombre: string): string {
  const palabras = nombre.split(" ");
  return palabras.length > 1 ? palabras[palabras.length - 1] : nombre;
}

/** «encendido al 60 %» si lleva PWM y está encendida. */
function textoEstado(a: EstadoActuador): string {
  const estado = estadoSalida(a);
  return a.encendido && a.potencia_pct !== undefined ? `${estado} al ${a.potencia_pct} %` : estado;
}

function lista(partes: string[]): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

/**
 * El esquema de una caja: cada salida montada en el sitio de su clase, los sensores que lleva
 * y el depósito. Con `contexto` y el estado de cada salida, va en vivo.
 */
export function esquemaCaja(salidas: readonly SalidaEsquema[], sensores: SensoresEsquema, contexto?: ContextoExplicacion): EsquemaCaja {
  const montadas = salidas.filter((s) => s.instalada);
  const porClase = new Map<Clase, SalidaEsquema[]>();
  for (const s of montadas) {
    const c = clase(s.id, s.funcion ?? s.actuador?.funcion);
    porClase.set(c, [...(porClase.get(c) ?? []), s]);
  }
  const enVivo = contexto !== undefined && montadas.some((s) => s.actuador !== undefined);
  const luces = porClase.get("luz") ?? [];
  const anchas = luces.length >= 3 || (luces.length === 2 && luces.some((s) => tipoDeLuz(s.id)));
  const piezas: PiezaEsquema[] = [];
  for (const c of ORDEN_CLASES) {
    const deClase = porClase.get(c) ?? [];
    if (deClase.length === 0) continue;
    const z = c === "luz" && anchas ? LUCES_ANCHAS : c === "recirculacion" && anchas ? { ...ZONAS[c], fijo: ZONAS[c].fijo + BAJADA_RECIRCULACION } : ZONAS[c];
    const posiciones = repartir(z.desde, z.hasta, deClase.length);
    deClase.forEach((s, i) => {
      const nombre = nombreSalida(s.id);
      const [x, y] = z.eje === "x" ? [posiciones[i], z.fijo] : [z.fijo, posiciones[i]];
      // «Deshumidificador» entero no cabe junto al borde del dibujo en un móvil de 320 px.
      const rotulo = c === "secado" ? "Secador" : c === "frio" ? "Frío" : c === "co2" ? "CO₂" : deClase.length > 1 ? ((c === "luz" ? nombreCortoLuz(s.id) : null) ?? rotuloCorto(nombre)) : nombre;
      const comun = { id: s.id, nombre, rotulo, rotuloArriba: c === "luz" && anchas, tipoLuz: c === "luz" ? tipoDeLuz(s.id) : null, clase: c, x, y };
      const a = enVivo ? s.actuador : undefined;
      if (a && contexto) {
        const { tono } = explicarActuador(s.id, a, contexto);
        const motivo = motivoBreve(s.id, a, contexto);
        piezas.push({
          ...comun,
          estado: estadoSalida(a),
          tono,
          motivo,
          texto: `${nombre}: ${textoEstado(a)} (${motivo})`,
        });
      } else {
        piezas.push({ ...comun, estado: null, tono: null, motivo: null, texto: nombre });
      }
    });
  }

  const dibujados: SensorEsquema[] = SENSORES.flatMap((d) => {
    const responde = sensores[d.id];
    if (responde === undefined) return [];
    const como = !enVivo ? null : responde === true ? "responde" : responde === false ? "no responde" : "sin lectura";
    const nombre = (d.id === "sustrato" ? undefined : sensores.nombres?.[d.id]) ?? d.nombre;
    return [{ ...d, nombre, responde, texto: `${nombre} (${d.mide})${como ? `: ${como}` : ""}` }];
  });

  const conFlotador = sensores.deposito !== undefined;
  const agua = sensores.deposito?.agua ?? null;
  const conDeposito = conFlotador || porClase.has("atomizador") || porClase.has("bomba") || porClase.has("riego");
  const deposito = conDeposito
    ? {
        conFlotador,
        agua,
        texto: !conFlotador
          ? "depósito sin sensor de nivel"
          : !enVivo
            ? "depósito con sensor de nivel"
            : agua === true
            ? "depósito con agua"
            : agua === false
              ? "depósito sin agua"
              : "depósito sin lectura del nivel",
      }
    : null;

  const resumen =
    piezas.length === 0
      ? "Caja sin salidas montadas"
      : `Caja con ${lista(
          ORDEN_CLASES.flatMap((c) => {
            const n = porClase.get(c)?.length ?? 0;
            if (n === 0) return [];
            // «4 luces (azul, roja, cálida y fría)»: de qué color es cada una, si se sabe.
            const cortos = c === "luz" ? luces.map((s) => nombreCortoLuz(s.id)?.toLowerCase()) : [];
            const colores = cortos.length > 0 && cortos.every((x) => x !== undefined) ? ` (${lista(cortos)})` : "";
            return [n === 1 ? `${c === "luz" || c === "bomba" || c === "riego" || c === "co2" || c === "otro" ? "una" : "un"} ${NOMBRE_CLASE[c][0]}${colores}` : `${n} ${NOMBRE_CLASE[c][1]}${colores}`];
          }),
        )}`;
  const partesSensores = [...dibujados.map((s) => s.texto), ...(deposito ? [deposito.texto] : [])];
  const textoSensores = partesSensores.length ? `${lista(partesSensores)}.` : "Sin sensores.";
  return { piezas, sensores: dibujados, deposito, enVivo, resumen, textoSensores };
}

/** El esquema en vivo de «Ahora», del estado de la estación: sus salidas son su composición. */
export function esquemaDeEstado(estado: EstadoEstacion, contexto: ContextoExplicacion, nombres?: SensoresEsquema["nombres"]): EsquemaCaja {
  const s = estado.sensores;
  return esquemaCaja(
    Object.entries(estado.actuadores).map(([id, a]) => ({ id, funcion: a.funcion, instalada: a.instalado, actuador: a })),
    {
      ...(nombres ? { nombres } : {}),
      sht45: s.sht45.ok,
      ...(s.scd40.instalado === false ? {} : { scd40: s.scd40.ok }),
      ...(s.sustrato ? { sustrato: s.sustrato.ok } : {}),
      ...(s.deposito?.instalado ? { deposito: { agua: s.deposito.ok } } : {}),
    },
    contexto,
  );
}

/**
 * El esquema estático de «Placa y composición», de las filas de la placa (ficha y último
 * estado): lo que hay montado, sin estados.
 */
export function esquemaDePlaca(datos: {
  salidas: readonly { id: string; funcion: string | null; instalada: boolean | null }[];
  sensores: readonly { id: string; nombre?: string; instalado: boolean | null; responde: boolean | null }[];
}): EsquemaCaja {
  const instalado = (id: string) => datos.sensores.find((x) => x.id === id)?.instalado;
  const sensores: SensoresEsquema = {};
  // Los dos del aire van siempre salvo que la ficha diga que no; la sonda y el flotador son
  // opcionales: solo si se sabe que están.
  const nombre = (id: string) => datos.sensores.find((x) => x.id === id)?.nombre;
  sensores.nombres = { sht45: nombre("sht45"), scd40: nombre("scd40") };
  if (instalado("sht45") !== false) sensores.sht45 = null;
  if (instalado("scd40") !== false) sensores.scd40 = null;
  if (instalado("sustrato") === true) sensores.sustrato = null;
  if (instalado("deposito") === true) sensores.deposito = { agua: null };
  return esquemaCaja(
    // Una salida de la que no se sabe si está montada se dibuja como montada, salvo el
    // calentador: de fábrica no lo lleva (como en src/lib/esquema-placa.ts).
    datos.salidas.map((s) => ({ id: s.id, funcion: s.funcion, instalada: s.instalada ?? s.id !== "calentador" })),
    sensores,
  );
}
