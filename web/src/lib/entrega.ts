// Preparar una caja para entregarla a otra persona (`/estaciones/<id>/entregar`): el repaso
// de docs/traspaso.md, «Quien entrega», comprobado en vivo contra la placa.
//
// Cada comprobación sale de lo que ya dice la API (`/api/info` y `/api/estado`) y de los
// eventos de la web; nada de endpoints nuevos. La contraseña de actualización no se lee ni se
// cambia desde la web (solo el portal de la placa): la persona marca a mano que la ha
// cambiado o quitado, y esa marca queda como un evento de la estación.
//
// El firmware tiene que ser el último publicado en las **dos** particiones de aplicación del
// ESP32: un binario compilado con `secrets.h` lleva la contraseña dentro, y la partición que
// no está en marcha guarda el firmware de antes. Por eso, con la versión publicada ya en
// marcha y confirmada, hace falta una segunda pasada con el mismo binario. La web la reconoce
// por su evento (`firmware_web` con `resultado: "reinstalada"`, src/lib/ota.ts): la placa
// vuelve con la misma versión en la otra partición.
//
// Sin dependencias de React ni de Next: lo usan la página, sus acciones y los tests.

import { IDS_SONDAS_SUELO } from "./api-estacion/suelo";
import type { DatabaseSync } from "node:sqlite";
import { ETIQUETAS_AJUSTES, textoAjuste } from "./ajustes-formulario";
import { NOMBRES_CONMUTADOR, funcionDe } from "./api-estacion/composicion";
import {
  IDS_ACTUADOR,
  NOMBRES_FUNCION,
  enMinuscula,
  nombreOrigenFallo,
  nombreSondaSuelo,
  nombreSalida,
  type Ajustes,
  type ComposicionEstacion,
  type Consignas,
  type EstadoEstacion,
  type FalloSensor,
  type IdActuador,
  type InfoEstacion,
} from "./api-estacion/tipos";
import { esLazo, regula } from "./api-estacion/consignas";
import { CAMPOS, CONMUTADORES, camposDe, etiquetaDe, formatearValor, textoSinValor } from "./consignas-formulario";
import { db as dbCompartida } from "./db";
import { anotarEvento } from "./eventos";
import { compararVersiones } from "./firmware-disponible";
import { motivoSinOta } from "./ota";

/** Evento con el que la persona marca (o desmarca) la contraseña de actualización como revisada. */
export const TIPO_EVENTO_CLAVE = "entrega_clave";

/** Ruta de la guía en el repositorio, para la ficha de entrega. */
export const RUTA_GUIA_TRASPASO = "docs/traspaso.md";

/** Enlace a la guía de traspaso en el repositorio de `repo` (`dueño/repo`). */
export function enlaceGuiaTraspaso(repo: string): string {
  return `https://github.com/${repo}/blob/main/${RUTA_GUIA_TRASPASO}`;
}

export type EstadoPaso = "hecho" | "falta" | "esperando" | "no_se_sabe";

/** En qué punto está el firmware de la caja respecto al último publicado. */
export type FaseFirmware =
  /** La placa no contesta: no se sabe. */
  | { fase: "sin_respuesta" }
  /** La web no sabe cuál es el último publicado (ni carpeta de firmwares ni comprobación de versiones). */
  | { fase: "sin_publicada"; instalada: string }
  /** Lleva uno más nuevo que el publicado (compilado a mano): hay que grabar el publicado. */
  | { fase: "mas_nueva"; instalada: string; publicada: string }
  /** Lleva uno anterior: primera pasada. `enLaWeb`, la web tiene el binario para mandarlo. */
  | { fase: "actualizar"; instalada: string; publicada: string; enLaWeb: boolean; sinOta: string | null }
  /** Primera pasada hecha, aún a prueba (`ota.confirmado: false`): hay que esperar a que se confirme. */
  | { fase: "probando"; publicada: string }
  /** Primera pasada confirmada: falta la segunda, para la otra partición. */
  | { fase: "segunda"; publicada: string; enLaWeb: boolean; sinOta: string | null }
  /** Las dos particiones con el publicado. */
  | { fase: "hecho"; publicada: string };

export type IdPasoEntrega = "firmware" | "servicio" | "automatico" | "sensores" | "clave";

export interface PasoEntrega {
  id: IdPasoEntrega;
  titulo: string;
  estado: EstadoPaso;
  /** Lo que se ha visto, en una frase. */
  detalle: string;
}

/** La última reinstalación (o actualización) del firmware hecha desde la web, según sus eventos. */
export interface UltimaPasada {
  resultado: "actualizada" | "reinstalada";
  /** La versión con la que quedó. */
  version: string;
  /** La partición en la que arrancó, si se apuntó. */
  particion: string | null;
  ts: number;
}

export interface DatosEntrega {
  /** `/api/info` de la placa ahora, o `null` si no contesta. */
  info: InfoEstacion | null;
  /** `/api/estado` de la placa ahora, o `null` si no contesta. */
  estado: EstadoEstacion | null;
  /** El modelo de los dos sensores del bus, si se sabe (`nombresSensoresDelBus`). */
  sensoresDelBus?: { sht45: string; scd40: string };
  /** El último firmware publicado que conoce la web (src/lib/entrega.ts, `ultimaPublicada`). */
  publicada: string | null;
  /** La versión del firmware que la web tiene para mandar (`SETOPS_FIRMWARE_DIR`), si tiene. */
  enLaWeb: string | null;
  /** La última pasada de firmware desde la web. */
  ultimaPasada: UltimaPasada | null;
  /** La persona ha marcado la contraseña de actualización como cambiada o quitada. */
  claveRevisada: boolean;
}

export interface ComprobacionEntrega {
  pasos: PasoEntrega[];
  firmware: FaseFirmware;
  /** Las salidas en modo manual (`encendido` o `apagado`), para devolverlas a `auto`. */
  enManual: IdActuador[];
  /** Los fallos que dice la placa ahora. */
  fallos: FalloSensor[];
  /** La placa dice que está fuera de servicio. */
  fuera: boolean;
  /** La placa tiene contraseña de actualización (`ota.habilitado`); `null` si no se sabe. */
  conClave: boolean | null;
  /** Todo hecho: se puede entregar. */
  lista: boolean;
}

/** La versión más nueva de las que conoce la web: la de la última release y la de la carpeta. */
export function ultimaPublicada(enGitHub: string | null | undefined, enLaWeb: string | null | undefined): string | null {
  const a = enGitHub || null;
  const b = enLaWeb || null;
  if (!a || !b) return a ?? b;
  return (compararVersiones(a, b) ?? 0) >= 0 ? a : b;
}

/** En qué punto está el firmware. */
export function faseFirmware(d: Pick<DatosEntrega, "info" | "publicada" | "enLaWeb" | "ultimaPasada">): FaseFirmware {
  const { info, publicada, enLaWeb, ultimaPasada } = d;
  if (!info) return { fase: "sin_respuesta" };
  const instalada = info.version;
  if (!publicada) return { fase: "sin_publicada", instalada };
  const orden = compararVersiones(instalada, publicada);
  // Una versión que no se entiende (p. ej. de pruebas) se trata como distinta de la publicada.
  if (orden === null || orden > 0) return { fase: "mas_nueva", instalada, publicada };
  const tieneBinario = enLaWeb !== null && compararVersiones(enLaWeb, publicada) === 0;
  const sinOta = motivoSinOta(info);
  if (orden < 0) return { fase: "actualizar", instalada, publicada, enLaWeb: tieneBinario, sinOta };
  // Ya lleva la publicada. Si aún la está probando, hay que esperar: no admite otra subida.
  if (info.ota && !info.ota.confirmado) return { fase: "probando", publicada };
  const particion = info.ota?.particion ?? null;
  const dosPasadas =
    ultimaPasada !== null &&
    ultimaPasada.resultado === "reinstalada" &&
    compararVersiones(ultimaPasada.version, instalada) === 0 &&
    // Si la placa ya no arranca de la partición de la reinstalación, algo ha cambiado después
    // (otra subida por ota.sh, un grabado por USB): no se puede dar por hecha.
    (ultimaPasada.particion === null || particion === null || ultimaPasada.particion === particion);
  if (dosPasadas) return { fase: "hecho", publicada };
  return { fase: "segunda", publicada, enLaWeb: tieneBinario, sinOta };
}

function estadoDeFirmware(f: FaseFirmware): EstadoPaso {
  switch (f.fase) {
    case "hecho":
      return "hecho";
    case "probando":
      return "esperando";
    case "sin_respuesta":
    case "sin_publicada":
      return "no_se_sabe";
    default:
      return "falta";
  }
}

function detalleDeFirmware(f: FaseFirmware): string {
  switch (f.fase) {
    case "sin_respuesta":
      return "La placa no contesta: no se puede comprobar.";
    case "sin_publicada":
      return `Lleva el ${f.instalada}, pero la web no sabe cuál es el último publicado: comprueba las versiones en Sistema o deja el firmware en la carpeta de SETOPS_FIRMWARE_DIR.`;
    case "mas_nueva":
      return `Lleva el ${f.instalada}, que no es el publicado (${f.publicada}): grábale el publicado por USB o con firmware/tools/ota.sh, dos veces.`;
    case "actualizar":
      return `Lleva el ${f.instalada}; el último publicado es el ${f.publicada}. Primera pasada.`;
    case "probando":
      return `Ya lleva el ${f.publicada}, pero aún lo está probando (el primer minuto tras actualizar). Vuelve a comprobar en un momento.`;
    case "segunda":
      return `Ya lleva el ${f.publicada} en marcha; falta la segunda pasada para la otra partición.`;
    case "hecho":
      return `Las dos particiones llevan el ${f.publicada}.`;
  }
}

/** Las cuatro de siempre que no están en `auto`. Sin el grupo `manual` (firmware sin la capacidad), ninguna. */
export function salidasEnManual(estado: Pick<EstadoEstacion, "manual"> | null): IdActuador[] {
  const manual = estado?.manual;
  if (!manual) return [];
  return IDS_ACTUADOR.filter((id) => manual[id] !== undefined && manual[id] !== "auto");
}

/** Qué sensores mira la comprobación: el de temperatura y humedad siempre; el de CO₂ si la caja lo lleva; flotador y sonda si la placa los tiene activados. */
export function sensoresVigilados(estado: Pick<EstadoEstacion, "sensores"> | null, delBus = { sht45: "SHT45", scd40: "SCD40" }): string[] {
  const lista = [delBus.sht45];
  if (estado?.sensores.scd40?.instalado !== false) lista.push(delBus.scd40);
  if (estado?.sensores.deposito?.instalado) lista.push("flotador del depósito");
  if (estado?.sensores.sustrato) lista.push("sonda del sustrato");
  if (estado?.sensores.bandeja) lista.push("flotador de la bandeja del riego");
  if (estado?.sensores.bh1750) lista.push("sensor de luz");
  if (estado?.sensores.clima_2) lista.push("segundo sensor de temperatura y humedad");
  for (const id of IDS_SONDAS_SUELO) if (estado?.sensores[id]) lista.push(nombreSondaSuelo(id).toLowerCase());
  if (estado?.sensores.ph) lista.push("sonda de pH");
  if (estado?.sensores.ec) lista.push("sonda de conductividad");
  return lista;
}

/** «A», «A y B», «A, B y C». */
function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

/** Las comprobaciones de la entrega, a partir de lo que dice la placa ahora y de lo que sabe la web. */
export function comprobarEntrega(d: DatosEntrega): ComprobacionEntrega {
  const { info, estado } = d;
  const firmware = faseFirmware(d);
  const enManual = salidasEnManual(estado);
  const fallos = estado?.fallos ?? [];
  const fuera = estado?.fuera_de_servicio === true;
  const conClave = info?.ota ? info.ota.habilitado : null;
  const sinEstado = "La placa no contesta: no se puede comprobar.";

  const pasos: PasoEntrega[] = [
    {
      id: "firmware",
      titulo: "Firmware publicado en las dos particiones",
      estado: estadoDeFirmware(firmware),
      detalle: detalleDeFirmware(firmware),
    },
    {
      id: "servicio",
      titulo: "En servicio",
      estado: !estado ? "no_se_sabe" : fuera ? "falta" : "hecho",
      detalle: !estado ? sinEstado : fuera ? "Está fuera de servicio: no regula nada." : "Regula con sus consignas.",
    },
    {
      id: "automatico",
      titulo: "Todas las salidas en automático",
      estado: !estado ? "no_se_sabe" : enManual.length > 0 ? "falta" : "hecho",
      detalle: !estado
        ? sinEstado
        : enManual.length > 0
          ? `En manual: ${enumerar(enManual.map((id) => `${enMinuscula(nombreSalida(id))} (${estado.manual?.[id]})`))}.`
          : "Ninguna salida está en manual.",
    },
    {
      id: "sensores",
      titulo: "Sensores sin fallos",
      estado: !estado ? "no_se_sabe" : fallos.length > 0 ? "falta" : "hecho",
      detalle: !estado
        ? sinEstado
        : fallos.length > 0
          ? `${enumerar(fallos.map((f) => `${nombreOrigenFallo(f.sensor)}: ${f.mensaje || f.codigo}`))}.`
          : `${enumerar(sensoresVigilados(estado, d.sensoresDelBus))}, sin fallos.`,
    },
    {
      id: "clave",
      titulo: "Contraseña de actualización cambiada o quitada",
      estado: d.claveRevisada ? "hecho" : "falta",
      detalle:
        (conClave === null
          ? "No se sabe si la caja tiene contraseña de actualización."
          : conClave
            ? "La caja tiene contraseña de actualización."
            : "La caja no tiene contraseña de actualización.") +
        (d.claveRevisada ? " Marcado a mano como hecho." : " Se cambia en «Contraseña de la caja» (Configuración) o en el portal de la placa; márcalo cuando lo hayas hecho."),
    },
  ];
  return { pasos, firmware, enManual, fallos, fuera, conClave, lista: pasos.every((p) => p.estado === "hecho") };
}

/** Un renglón de la ficha de entrega: lo que es y cómo está. */
export interface LineaFicha {
  termino: string;
  valor: string;
}

/**
 * La composición para la ficha: cada salida con su función, su conmutador, su pin y su
 * polaridad; los pines del flotador y de la sonda solo si los ajustes dicen que están (sin
 * ajustes, se ponen); y el bus I²C.
 */
export function lineasComposicion(c: ComposicionEstacion, ajustes?: Pick<Ajustes, "deposito_sensor" | "sonda_sustrato"> | null): LineaFicha[] {
  const lineas: LineaFicha[] = Object.entries(c.salidas).map(([id, s]) => {
    const funcion = funcionDe(id, s.funcion);
    const partes = [
      funcion && funcion in NOMBRES_FUNCION ? NOMBRES_FUNCION[funcion as keyof typeof NOMBRES_FUNCION] : null,
      NOMBRES_CONMUTADOR[s.conmutador] ?? s.conmutador,
      `GPIO ${s.pin}`,
      s.pin_pulso !== undefined && s.pin_pulso !== null ? `pulso en GPIO ${s.pin_pulso}` : null,
      s.activo_bajo ? "activa a nivel bajo" : null,
      s.instalada ? null : "no instalada",
    ].filter((p): p is string => p !== null);
    return { termino: nombreSalida(id), valor: partes.join(" · ") };
  });
  if (c.sensores) {
    if (ajustes?.deposito_sensor !== false) lineas.push({ termino: "Flotador del depósito", valor: `GPIO ${c.sensores.deposito.pin}` });
    if (ajustes?.sonda_sustrato !== false) lineas.push({ termino: "Sonda del sustrato", valor: `GPIO ${c.sensores.sustrato.pin}` });
    if (typeof c.sensores.bandeja?.pin === "number") lineas.push({ termino: "Flotador de la bandeja del riego", valor: `GPIO ${c.sensores.bandeja.pin}` });
  }
  if (c.i2c) lineas.push({ termino: "Bus I²C", valor: `SDA en GPIO ${c.i2c.sda} · SCL en GPIO ${c.i2c.scl}` });
  return lineas;
}

/** Los ajustes de la instalación para la ficha, en el orden del formulario; los que el firmware no trae, fuera. */
export function lineasAjustes(a: Ajustes): LineaFicha[] {
  return (Object.keys(ETIQUETAS_AJUSTES) as (keyof Ajustes)[])
    .filter((k) => a[k] !== undefined)
    .map((k) => ({ termino: ETIQUETAS_AJUSTES[k], valor: textoAjuste(k, a[k]!) }));
}

/** Las consignas para la ficha, con su unidad. */
export function lineasConsignas(c: Partial<Consignas>): LineaFicha[] {
  return camposDe(c).flatMap((campo) => {
    // Un lazo apagado: una línea que lo dice, en lugar de unos valores que no actúan.
    if (esLazo(campo.grupo) && !regula(c, campo.grupo)) {
      const primero = CAMPOS.find((x) => x.grupo === campo.grupo) === campo;
      return primero ? [{ termino: etiquetaDe(campo.grupo), valor: CONMUTADORES[campo.grupo].apagado }] : [];
    }
    const v = (c[campo.grupo] as Record<string, unknown> | undefined)?.[campo.campo];
    if (v === null && campo.opcional) return [{ termino: campo.etiqueta, valor: textoSinValor(campo.ruta) }];
    return typeof v === "number" ? [{ termino: campo.etiqueta, valor: `${formatearValor(v)} ${campo.unidad}`.trim() }] : [];
  });
}

/** La última pasada de firmware desde la web que dejó la caja con un firmware en marcha (actualizada o reinstalada). */
export function ultimaPasadaFirmware(estacionId: number, db: DatabaseSync = dbCompartida()): UltimaPasada | null {
  const fila = db
    .prepare(
      `SELECT ts, json_extract(datos, '$.resultado') AS resultado, json_extract(datos, '$.nuevo') AS version,
              json_extract(datos, '$.particion') AS particion
         FROM eventos
        WHERE estacion_id = ? AND tipo = 'firmware_web'
          AND json_extract(datos, '$.resultado') IN ('actualizada', 'reinstalada')
        ORDER BY ts DESC, id DESC LIMIT 1`,
    )
    .get(estacionId) as { ts: number; resultado: UltimaPasada["resultado"]; version: unknown; particion: unknown } | undefined;
  if (!fila || typeof fila.version !== "string") return null;
  return {
    resultado: fila.resultado,
    version: fila.version,
    particion: typeof fila.particion === "string" ? fila.particion : null,
    ts: fila.ts,
  };
}

/** Si la última marca de la contraseña de actualización dice que está revisada. */
export function claveRevisada(estacionId: number, db: DatabaseSync = dbCompartida()): boolean {
  const fila = db
    .prepare(
      `SELECT json_extract(datos, '$.revisada') AS revisada FROM eventos
        WHERE estacion_id = ? AND tipo = ? ORDER BY ts DESC, id DESC LIMIT 1`,
    )
    .get(estacionId, TIPO_EVENTO_CLAVE) as { revisada: unknown } | undefined;
  return fila?.revisada === 1 || fila?.revisada === true;
}

/** Marca (o desmarca) la contraseña de actualización como cambiada o quitada en el portal. */
export function marcarClaveRevisada(estacionId: number, revisada: boolean, db: DatabaseSync = dbCompartida()): void {
  anotarEvento(
    estacionId,
    {
      tipo: TIPO_EVENTO_CLAVE,
      gravedad: "info",
      mensaje: revisada
        ? "Contraseña de actualización cambiada o quitada en el portal, para entregar la caja (marcado a mano)"
        : "Contraseña de actualización por revisar antes de entregar la caja (desmarcado a mano)",
      datos: { revisada },
    },
    undefined,
    db,
  );
}
