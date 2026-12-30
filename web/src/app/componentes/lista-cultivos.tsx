import Link from "./enlace";
import { textoTotales } from "@/lib/cosecha";
import { diasTranscurridos, type CultivoConTotales } from "@/lib/cultivos";
import { textoFuera } from "@/lib/grafo-receta";
import type { FaseCultivo } from "@/lib/recetas";
import { TablaDatos, type ColumnaTabla, type UrlTabla } from "./tabla";
import { Chip } from "@/app/componentes/chip";
import { formatoFecha } from "@/lib/fechas";
import { IlustracionEspecie } from "./ilustracion";
import { ProgresoFase } from "./foco-cultivo";
import { ChipTipo, seEnsenaElTipo } from "./chip-tipo";
import { aplicaModuloAAlguno, seCosecha } from "@/lib/tipo-cultivo";

/** Insignia «en curso» o «cerrado» de un cultivo. */
export function InsigniaCultivo({ enCurso }: { enCurso: boolean }) {
  return (
    <Chip tono={enCurso ? "exito" : "neutro"} data-estado-cultivo={enCurso ? "en-curso" : "cerrado"}>
      {enCurso ? "en curso" : "cerrado"}
    </Chip>
  );
}

/** «12 días» / «1 día». */
export function dias(n: number): string {
  return `${n} ${n === 1 ? "día" : "días"}`;
}

/** «38 %» de eficiencia biológica, o `null`. */
export function porcentaje(v: number | null): string | null {
  return v === null ? null : `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;
}

/**
 * El resumen de la cosecha detrás de otros datos del cultivo (« · 3 cosechas, 1,2 kg»); nada en
 * los que no se cosechan (una planta de colección).
 */
export function trasResumenCosecha(c: CultivoConTotales): string {
  return seCosecha(c.tipo) ? ` · ${resumenCosecha(c)}` : "";
}

/** Resumen de la cosecha: «3 cosechas, 1,2 kg · eficiencia 40 %». */
export function resumenCosecha(c: CultivoConTotales): string {
  if (c.cosechas === 0) return "sin cosechas todavía";
  const partes = [`${c.cosechas} ${c.cosechas === 1 ? "cosecha" : "cosechas"}, ${textoTotales(c.cosechado_g, c.cosechado_por_unidad)}`];
  const ef = porcentaje(c.eficiencia_pct);
  if (ef) partes.push(`eficiencia ${ef}`);
  return partes.join(" · ");
}

/** «Fase: Fructificación, día 3 de 10.» (texto de `faseDelCultivo`). */
export function TextoFase({ fase }: { fase: FaseCultivo }) {
  return (
    <>
      Fase: <strong>{fase.nombre}</strong>
      {fase.dia !== null ? `, día ${fase.dia}${fase.de !== null ? ` de ${fase.de}` : ""}` : ""}
      {fase.fuera ? <span data-fuera-de-la-caja>{`, ${textoFuera(fase)}`}</span> : null}.
    </>
  );
}

/** Id del formulario `GET` de /cultivos/todos que lleva las casillas a la comparación de la misma página. */
export const FORMULARIO_COMPARAR = "comparar-cultivos";

/** Dónde y cómo se ordena, filtra y pagina una lista de cultivos (src/lib/tabla.ts). */
export interface TablaCultivos extends UrlTabla {
  /** Prefijo de sus parámetros: en /cultivos hay dos listas. */
  prefijo?: string;
  /** Filtro de texto y por estación, y paginación. Sin ello, solo se ordena. */
  filtros?: boolean;
  /** Solo paginación (25 por página): los filtros los pone la página, fuera de la tabla. */
  paginada?: boolean;
}

/**
 * Lista de cultivos con su estación, sus fechas y lo cosechado, en una tabla (`TablaDatos`).
 * Con `tabla`, se ordena por sus columnas y, si se pide, se filtra y se pagina desde la URL.
 * Con `comparar`, cada uno lleva una casilla `ids` del formulario `FORMULARIO_COMPARAR`
 * (atributo `form`: el formulario puede estar en otra parte de la página y funciona sin
 * JavaScript). Con `fases` (por id, de `faseDelCultivo`), los cultivos en curso dicen en
 * qué fase van.
 */
export function ListaCultivos({
  cultivos,
  ahora_s,
  zona,
  comparar = false,
  elegidos = [],
  fases,
  titulo = "Cultivos",
  tabla,
}: {
  cultivos: CultivoConTotales[];
  ahora_s: number;
  zona: string;
  comparar?: boolean;
  /** Ids que salen ya marcados. */
  elegidos?: number[];
  fases?: ReadonlyMap<number, FaseCultivo>;
  /** Qué lista es («Cultivos en curso»), para lectores de pantalla. */
  titulo?: string;
  tabla?: TablaCultivos;
}) {
  const fecha = formatoFecha("fecha", zona);
  const duracion = (c: CultivoConTotales) => diasTranscurridos(c.inicio, c.fin ?? ahora_s, zona);
  const hayCerrados = cultivos.some((c) => c.fin !== null);
  const estaciones = [...new Map(cultivos.map((c) => [c.estacion_id, c.estacion_nombre]))].sort((a, b) => a[1].localeCompare(b[1], "es"));

  const columnas: ColumnaTabla<CultivoConTotales>[] = [
    {
      id: "nombre",
      titulo: "Cultivo",
      cabeceraDeFila: true,
      orden: (c) => c.nombre,
      texto: (c) => `${c.nombre} ${c.especie} ${c.sustrato}`,
      celda: (c) => (
        <>
          <IlustracionEspecie especie={c.especie} tamano="pequena" />{" "}
          <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link> <InsigniaCultivo enCurso={c.fin === null} />
          {/* Solo si algún cultivo de la web no es de setas (chip-tipo.tsx). */}
          {seEnsenaElTipo() ? (
            <>
              {" "}
              <ChipTipo tipo={c.tipo} />
            </>
          ) : null}
          <span className="meta especie-cultivo">{[c.especie, c.sustrato].filter(Boolean).join(" · ") || "Sin especie apuntada"}</span>
        </>
      ),
    },
    {
      id: "estacion",
      titulo: "Estación",
      orden: (c) => c.estacion_nombre,
      texto: (c) => c.estacion_nombre,
      filtro:
        tabla?.filtros && estaciones.length > 1
          ? { valor: (c) => String(c.estacion_id), opciones: estaciones.map(([id, nombre]) => ({ valor: String(id), texto: nombre })), todos: "Todas" }
          : undefined,
      celda: (c) => <Link href={`/estaciones/${c.estacion_id}`}>{c.estacion_nombre}</Link>,
    },
    ...(fases
      ? [
          {
            id: "fase",
            titulo: "Fase",
            sinEtiqueta: true,
            celda: (c: CultivoConTotales) =>
              c.fin === null && fases.has(c.id) ? (
                <>
                  <span data-fase>
                    <TextoFase fase={fases.get(c.id)!} />
                  </span>
                  {fases.get(c.id)!.dia !== null ? (
                    <ProgresoFase dia={fases.get(c.id)!.dia!} de={fases.get(c.id)!.de} fase={`${fases.get(c.id)!.nombre} de ${c.nombre}`} />
                  ) : null}
                </>
              ) : null,
          },
        ]
      : []),
    {
      id: "inicio",
      titulo: "Inicio",
      primero: "desc",
      orden: (c) => c.inicio,
      celda: (c) => fecha.format(new Date(c.inicio * 1000)),
    },
    ...(hayCerrados
      ? [
          {
            id: "fin",
            titulo: "Cierre",
            primero: "desc" as const,
            orden: (c: CultivoConTotales) => c.fin,
            celda: (c: CultivoConTotales) => (c.fin === null ? null : fecha.format(new Date(c.fin * 1000))),
          },
        ]
      : []),
    {
      id: "dias",
      titulo: "Duración",
      numerica: true,
      primero: "desc",
      orden: duracion,
      celda: (c) => (c.fin === null ? `día ${duracion(c)}` : dias(duracion(c))),
    },
    // Lo cosechado es de lo que se cosecha: con solo plantas de colección en la lista, la columna no está.
    ...(cultivos.length === 0 || aplicaModuloAAlguno(cultivos.map((c) => c.tipo), "cosecha")
      ? [
          {
            id: "cosechado",
            titulo: "Cosechado",
            numerica: true,
            primero: "desc" as const,
            orden: (c: CultivoConTotales) => (c.cosechas === 0 ? null : c.cosechado_g),
            celda: (c: CultivoConTotales) =>
              !seCosecha(c.tipo)
                ? null
                : c.cosechas === 0
                  ? "sin cosechas todavía"
                  : `${c.cosechas} ${c.cosechas === 1 ? "cosecha" : "cosechas"}, ${textoTotales(c.cosechado_g, c.cosechado_por_unidad)}`,
          },
        ]
      : []),
    // La eficiencia biológica es de setas: sin ninguna en la lista, la columna no está.
    ...(cultivos.length === 0 || aplicaModuloAAlguno(cultivos.map((c) => c.tipo), "eficiencia")
      ? [
          {
            id: "eficiencia",
            titulo: "Eficiencia",
            numerica: true,
            primero: "desc" as const,
            orden: (c: CultivoConTotales) => c.eficiencia_pct,
            celda: (c: CultivoConTotales) => porcentaje(c.eficiencia_pct),
          },
        ]
      : []),
    ...(comparar
      ? [
          {
            id: "comparar",
            titulo: "Comparar",
            sinEtiqueta: true,
            celda: (c: CultivoConTotales) => (
              <span className="casilla-comparar">
                <input
                  type="checkbox"
                  id={`comparar-${c.id}`}
                  name="ids"
                  value={c.id} form={FORMULARIO_COMPARAR}
                  defaultChecked={elegidos.includes(c.id)}
                />
                <label htmlFor={`comparar-${c.id}`}>
                  Comparar<span className="solo-lector"> «{c.nombre}»</span>
                </label>
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <TablaDatos
      titulo={titulo}
      className="tabla-cultivos"
      columnas={columnas}
      filas={cultivos}
      clave={(c) => c.id}
      fila={(c) => ({ className: c.fin === null ? "en-curso" : undefined, "data-cultivo": c.nombre })}
      url={tabla ? { ruta: tabla.ruta, parametros: tabla.parametros, ancla: tabla.ancla } : undefined}
      opciones={{ prefijo: tabla?.prefijo, porPagina: tabla?.filtros || tabla?.paginada ? 25 : 0 }}
      buscar={tabla?.filtros ? "Buscar un cultivo" : false}
      vacio="No hay cultivos."
    />
  );
}
