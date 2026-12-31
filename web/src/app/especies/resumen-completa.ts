// Lo que trae el archivo de una especie completa (src/lib/especie-completa.ts), en frases: es lo
// que enseñan «Compartir», antes de descargarlo, e «Importar especies», antes de guardar.

import { textoConsignas } from "@/app/componentes/ciclo-dia-noche";
import type { EspecieImportada, Pieza } from "@/lib/especie-completa";
import { textoRango, type FaseEspecie } from "@/lib/especies";
import { textoCondicion, textoFecha } from "@/lib/grafo-receta";
import { filasDeLimites } from "@/lib/limites-especie";
import { textoHora, textoTramosDeMas } from "@/lib/perfiles";
import type { PerfilArchivo } from "@/lib/perfiles-archivo";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { nombreTipo } from "@/lib/tipo-cultivo";
import { extrasDePerfil } from "@/lib/umbral-riego";

export interface PiezaResumida {
  nombre: string;
  situacion: Pieza["situacion"];
  /** Cómo se llama la que ya hay aquí. */
  existente: string | null;
  /** Con qué nombre queda si se guarda. */
  final: string;
  omitible: boolean;
  lineas: string[];
}

export interface ResumenCompleta {
  fuentes: string;
  especie: PiezaResumida;
  perfiles: PiezaResumida[];
  recetas: PiezaResumida[];
}

function pieza(p: Pieza, lineas: (string | null | undefined | false)[]): PiezaResumida {
  return {
    nombre: p.nombre,
    situacion: p.situacion,
    existente: p.existente?.nombre ?? null,
    final: p.final.nombre,
    omitible: p.omitible,
    lineas: lineas.filter((l): l is string => Boolean(l)),
  };
}

function textoFaseEspecie(f: FaseEspecie): string {
  const partes = [
    f.dias && `${textoRango(f.dias)} días`,
    f.temperatura && `${textoRango(f.temperatura)} °C`,
    f.humedad && `${textoRango(f.humedad)} % HR`,
    // La temperatura y la humedad ideales ya van delante; de sus filas, solo el crítico.
    ...filasDeLimites(f).map((l) =>
      [
        l.ideal && !((l.magnitud === "temperatura" && !f.temperatura_noche) || l.magnitud === "humedad") ? `${l.nombre} ${l.ideal}` : "",
        l.critico ? `la daña: ${l.nombre} ${l.critico}${l.aguante ? ` (aguanta ${l.aguante})` : ""}` : "",
      ]
        .filter(Boolean)
        .join(", "),
    ),
    f.fuente && `fuente: ${f.fuente}`,
  ].filter(Boolean);
  return `${f.nombre}: ${partes.length > 0 ? partes.join(" · ") : "sin valores"}`;
}

function lineasPerfil(p: PerfilArchivo): string[] {
  const n = p.noche;
  return [
    p.descripcion,
    textoConsignas(p.consignas),
    n
      ? `${n.activa ? "De noche" : "Noche guardada y desactivada"}, desde las ${textoHora(n.noche_desde_min)} hasta las ${textoHora(n.dia_desde_min)}: ${textoConsignas(n.consignas)}${textoTramosDeMas(n)}`
      : "Sin variante de noche",
    extrasDePerfil(p),
  ];
}

function lineasReceta({ datos }: EspecieImportada["recetas"][number], perfiles: ReadonlyMap<string, string>): string[] {
  return [
    datos.descripcion,
    ...datos.fases.map((f, i) => {
      const salidas = datos.transiciones.filter((t) => t.desde === i);
      return [
        `${i + 1}. ${f.nombre}${f.dias === null ? "" : ` (${f.dias} ${f.dias === 1 ? "día" : "días"})`}`,
        f.fuera ? "fuera de la caja" : `perfil «${perfiles.get(f.perfil) ?? f.perfil}»`,
        f.aclimatar_dias ? `se aclimata en ${f.aclimatar_dias} ${f.aclimatar_dias === 1 ? "día" : "días"}` : "",
        salidas.length > 0
          ? `pasa a ${salidas.map((t) => `«${datos.fases[t.a].nombre}» ${t.condicion === "fecha" && t.fecha ? `el ${textoFecha(t.fecha)}` : textoCondicion(t, datos.fases)}`).join(", o a ")}`
          : "",
        (f.tareas ?? []).length > 0
          ? `tareas: ${(f.tareas ?? [])
              .map((t) => `${t.titulo} (${TIPOS_TAREA[t.tipo].toLowerCase()}, día ${t.dia}${t.repetir_dias ? `, cada ${t.repetir_dias} d` : ""})`)
              .join("; ")}`
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
    }),
  ];
}

/** `predefinidos`: el nombre de cada perfil de serie por su id. */
export function resumenDeCompleta(r: EspecieImportada, predefinidos: readonly { id: string; nombre: string }[]): ResumenCompleta {
  const perfiles = new Map([...predefinidos, ...r.perfiles.map((p) => ({ id: p.final.id, nombre: p.nombre }))].map((p) => [p.id, p.nombre]));
  const { datos } = r.especie;
  const { notas } = datos;
  return {
    fuentes: r.fuentes,
    especie: pieza(r.especie, [
      [datos.cientifico, nombreTipo(datos.tipo), notas.dificultad && `dificultad ${notas.dificultad}`].filter(Boolean).join(" · "),
      ...datos.fases.map(textoFaseEspecie),
      notas.co2Alto && `Con CO₂ alto: ${notas.co2Alto}`,
      notas.luz && `Luz: ${notas.luz}`,
      notas.otras && `Notas: ${notas.otras}`,
      notas.aguaPocasSales && "Pide agua de pocas sales",
    ]),
    perfiles: r.perfiles.map((p) => pieza(p, lineasPerfil(p.datos))),
    recetas: r.recetas.map((x) => pieza(x, lineasReceta(x, perfiles))),
  };
}
