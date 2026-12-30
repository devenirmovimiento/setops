// Del formulario del editor de reglas (/reglas/nueva, /reglas/<id>) a los datos de una regla
// (src/lib/reglas.ts), y de una regla a los valores iniciales del formulario. Sin base de
// datos: lo prueban los tests sin servidor.

import { nombreMedida } from "./medidas-cultivo";
import type { DatosRegla } from "./reglas";
import { ESPERA_POR_DEFECTO_MIN, MEDIDAS, type Accion, type Condicion, type TipoCondicion } from "./reglas-formato";

/** Unidades del campo de duración de las condiciones de medida y de salida. */
export const UNIDADES_DURACION = { min: 1, h: 60, d: 1440 } as const;
export type UnidadDuracion = keyof typeof UNIDADES_DURACION;

/** Valores del formulario, todos como texto (así los pinta y los lee el navegador). */
export interface ValoresFormularioRegla {
  nombre: string;
  ambito: string;
  activa: boolean;
  espera_min: string;
  cond_tipo: TipoCondicion;
  medida: string;
  comparacion: string;
  valor: string;
  duracion: string;
  duracion_unidad: UnidadDuracion;
  margen: string;
  actuador: string;
  modo: string;
  suceso: string;
  fase: string;
  dias: string;
  desde: string;
  /** Medida del cultivo: qué es, cómo se compara, con cuánto y en qué unidad. */
  mc_medida: string;
  mc_comparacion: string;
  mc_valor: string;
  mc_unidad: string;
  acc_tarea: boolean;
  tarea_titulo: string;
  tarea_tipo: string;
  tarea_plazo: string;
  acc_aviso: boolean;
  aviso_texto: string;
  acc_anotar: boolean;
  anotar_texto: string;
}

export const VALORES_VACIOS: ValoresFormularioRegla = {
  nombre: "",
  ambito: "todos",
  activa: true,
  espera_min: String(ESPERA_POR_DEFECTO_MIN),
  cond_tipo: "medida",
  medida: "co2",
  comparacion: "mayor",
  valor: "",
  duracion: "30",
  duracion_unidad: "min",
  margen: "",
  actuador: "atomizador_a",
  modo: "encendido",
  suceso: "cosecha",
  fase: "",
  dias: "3",
  desde: "fase",
  mc_medida: "Peso",
  mc_comparacion: "menor",
  mc_valor: "",
  mc_unidad: "g",
  acc_tarea: false,
  tarea_titulo: "",
  tarea_tipo: "cultivo",
  tarea_plazo: "0",
  acc_aviso: true,
  aviso_texto: "",
  acc_anotar: false,
  anotar_texto: "",
};

/** La duración en minutos en la unidad más grande que la deja entera. */
function duracion(minutos: number): { duracion: string; duracion_unidad: UnidadDuracion } {
  if (minutos % 1440 === 0) return { duracion: String(minutos / 1440), duracion_unidad: "d" };
  if (minutos % 60 === 0) return { duracion: String(minutos / 60), duracion_unidad: "h" };
  return { duracion: String(minutos), duracion_unidad: "min" };
}

const numeroATexto = (v: number) => String(v).replace(".", ",");

/** Valores iniciales del formulario para una regla (o una plantilla) ya hecha. */
export function valoresDeRegla(r: {
  nombre: string;
  ambito: string;
  activa?: boolean;
  espera_min: number;
  condicion: Condicion;
  acciones: Accion[];
}): ValoresFormularioRegla {
  const v: ValoresFormularioRegla = {
    ...VALORES_VACIOS,
    nombre: r.nombre,
    ambito: r.ambito,
    activa: r.activa ?? true,
    espera_min: String(r.espera_min),
    cond_tipo: r.condicion.tipo,
    acc_aviso: false,
  };
  const c = r.condicion;
  if (c.tipo === "medida") {
    Object.assign(v, { medida: c.medida, comparacion: c.comparacion, valor: c.valor === null ? "" : numeroATexto(c.valor), ...duracion(c.minutos) });
    v.margen = c.margen === MEDIDAS[c.medida].margen ? "" : numeroATexto(c.margen);
  } else if (c.tipo === "actuador") {
    Object.assign(v, { actuador: c.actuador, modo: c.modo, ...duracion(c.minutos) });
  } else if (c.tipo === "suceso") {
    Object.assign(v, { suceso: c.suceso, fase: c.fase });
  } else if (c.tipo === "dias_en_fase") {
    Object.assign(v, { fase: c.fase, dias: String(c.dias) });
  } else if (c.tipo === "medida_cultivo") {
    Object.assign(v, { mc_medida: nombreMedida(c.medida), mc_comparacion: c.comparacion, mc_valor: numeroATexto(c.valor), mc_unidad: c.unidad ?? "" });
  } else {
    Object.assign(v, { desde: c.desde, fase: c.fase, dias: String(c.dias) });
  }
  for (const a of r.acciones) {
    if (a.tipo === "tarea") {
      Object.assign(v, { acc_tarea: true, tarea_titulo: a.titulo, tarea_tipo: a.tipo_tarea, tarea_plazo: a.plazo_dias === null ? "" : String(a.plazo_dias) });
    } else if (a.tipo === "aviso") {
      Object.assign(v, { acc_aviso: true, aviso_texto: a.texto });
    } else {
      Object.assign(v, { acc_anotar: true, anotar_texto: a.texto });
    }
  }
  return v;
}

const texto = (datos: FormData, campo: string): string => {
  const v = datos.get(campo);
  return typeof v === "string" ? v : "";
};

/**
 * Los datos de una regla desde su formulario. Solo lee los campos del tipo de condición
 * elegido y de las acciones marcadas; la validación la hace `validarRegla`.
 */
export function datosDeFormulario(datos: FormData): DatosRegla {
  const tipo = texto(datos, "cond_tipo");
  const unidad = texto(datos, "duracion_unidad");
  const factor = Object.hasOwn(UNIDADES_DURACION, unidad) ? UNIDADES_DURACION[unidad as UnidadDuracion] : 1;
  const bruto = texto(datos, "duracion").trim().replace(",", ".");
  const minutos = bruto === "" ? NaN : Number(bruto) * factor;
  let condicion: Record<string, unknown>;
  switch (tipo) {
    case "medida":
      condicion = {
        tipo,
        medida: texto(datos, "medida"),
        comparacion: texto(datos, "comparacion"),
        valor: texto(datos, "valor"),
        minutos,
        margen: texto(datos, "margen"),
      };
      break;
    case "actuador":
      condicion = { tipo, actuador: texto(datos, "actuador"), modo: texto(datos, "modo"), minutos };
      break;
    case "suceso":
      condicion = { tipo, suceso: texto(datos, "suceso"), fase: texto(datos, "fase") };
      break;
    case "dias_en_fase":
      condicion = { tipo, fase: texto(datos, "fase"), dias: texto(datos, "dias") };
      break;
    case "fecha":
      condicion = { tipo, desde: texto(datos, "desde"), fase: texto(datos, "fase"), dias: texto(datos, "dias") };
      break;
    case "medida_cultivo":
      condicion = {
        tipo,
        medida: texto(datos, "mc_medida"),
        comparacion: texto(datos, "mc_comparacion"),
        valor: texto(datos, "mc_valor"),
        unidad: texto(datos, "mc_unidad"),
      };
      break;
    default:
      condicion = { tipo };
  }
  const acciones: Record<string, unknown>[] = [];
  if (texto(datos, "acc_tarea") === "1") {
    const plazo = texto(datos, "tarea_plazo").trim();
    acciones.push({ tipo: "tarea", titulo: texto(datos, "tarea_titulo"), tipo_tarea: texto(datos, "tarea_tipo"), plazo_dias: plazo === "" ? null : plazo });
  }
  if (texto(datos, "acc_aviso") === "1") acciones.push({ tipo: "aviso", texto: texto(datos, "aviso_texto") });
  if (texto(datos, "acc_anotar") === "1") acciones.push({ tipo: "anotar", texto: texto(datos, "anotar_texto") });
  const espera = texto(datos, "espera_min").trim();
  return {
    nombre: texto(datos, "nombre"),
    ambito: texto(datos, "ambito") || "todos",
    condicion,
    acciones,
    espera_min: espera === "" ? undefined : espera,
    activa: texto(datos, "activa") === "1",
  };
}
