// `CajasCompactas`: la vista compacta de las cajas, una fila por caja (el inicio con muchas
// cajas, src/app/panel-inicio.tsx). Cada fila: el estado general (el mismo chip que la tesela,
// que abre sus motivos), el nombre, la zona si la lista no va agrupada, las tres medidas con su
// indicador de franja y su tendencia (`MedidaFila`), los cultivos como chips con su fase y lo
// que le pasa, en palabras. Es una `Tabla` quieta (tabla.tsx): mismas columnas alineadas entre
// cajas y, para el lector de pantalla, una tabla con el nombre de la caja como cabecera de fila.
//
// En un hueco estrecho la `Tabla` pinta cada fila como una ficha; aquí la ficha es de tres
// líneas (nombre y estado; las tres medidas; cultivos y alertas) en vez de una línea por
// columna: 30 cajas siguen siendo pocas pantallas a 390 px. Estilos en
// estilos/componentes/cajas-compactas.css; se enseña en /referencia/componentes/tarjetas. Sus
// celdas las usa también la tabla de «Estaciones» (tabla-estaciones.tsx).

import type { ReactNode } from "react";
import { fueraDeServicio, type Consignas, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import type { EstadoGeneralCaja } from "@/lib/estado-general";
import type { EstadoResumen } from "@/lib/inicio";
import type { Tendencia } from "@/lib/medida";
import { llevaCo2 } from "@/lib/piezas-caja";
import type { Magnitud } from "@/lib/portada";
import { Chip } from "./chip";
import Link from "./enlace";
import { EstadoGeneral } from "./estado-general";
import { MedidaFila } from "./medida";
import { Tabla, type ColumnaTabla } from "./tabla";

/** Un cultivo de la caja, para su chip: el nombre y, si sigue una receta, su fase y su día. */
export interface CultivoFila {
  id: number;
  nombre: string;
  fase: string | null;
  dia: number | null;
}

/** Lo que necesita la fila de una caja. */
export interface FilaCaja {
  id: number;
  nombre: string;
  /** El nombre de su zona; solo se pinta con `conZona`. */
  zona?: string | null;
  conexion: "conectada" | "desconectada" | "comprobando";
  general: EstadoGeneralCaja;
  resumen: EstadoResumen;
  estado: EstadoEstacion | null;
  consignas: Consignas | null;
  /** Hacia dónde va cada medida (`tendencia`, src/lib/medida.ts); sin ella, sin flecha. */
  tendencias?: Partial<Record<Magnitud, Tendencia | null>>;
  cultivos: CultivoFila[];
}

export const MEDIDAS: { magnitud: Magnitud; titulo: string; campo: "humedad_pct" | "co2_ppm" | "temperatura_c"; unidad: string; decimales: number }[] = [
  { magnitud: "humedad", titulo: "Humedad", campo: "humedad_pct", unidad: "%", decimales: 1 },
  { magnitud: "co2", titulo: "CO₂", campo: "co2_ppm", unidad: "ppm", decimales: 0 },
  { magnitud: "temperatura", titulo: "Temperatura", campo: "temperatura_c", unidad: "°C", decimales: 1 },
];

/** Cuántos motivos se dicen en la fila; los demás, contados (están todos en el chip del estado). */
const MOTIVOS_EN_FILA = 2;

export function Celda({ que, children }: { que: string; children: ReactNode }) {
  return (
    <span className="celda-caja" data-celda-caja={que}>
      {children}
    </span>
  );
}

export function celdaEstado(f: FilaCaja) {
  return (
    <Celda que="estado">
      <EstadoGeneral general={f.general} />
    </Celda>
  );
}

export function celdaMedida(f: FilaCaja, m: (typeof MEDIDAS)[number]) {
  // Una caja sin sensor de CO₂ deja esa celda vacía: ni cifra ni «sin dato».
  if (m.magnitud === "co2" && !llevaCo2(f.estado)) return null;
  // Una caja que no responde enseña una raya, no su última cifra como si fuera de ahora.
  const viva = f.conexion === "conectada" && f.estado !== null;
  return (
    <Celda que={m.magnitud}>
      <MedidaFila
        magnitud={m.magnitud}
        titulo={m.titulo}
        valor={viva ? f.estado!.control[m.campo] : null}
        unidad={m.unidad}
        decimales={m.decimales}
        consignas={viva && !fueraDeServicio(f.estado!) ? f.consignas : null}
        tendencia={viva ? f.tendencias?.[m.magnitud] : null}
        vivo
      />
    </Celda>
  );
}

export function celdaCultivos(f: FilaCaja) {
  if (f.cultivos.length === 0) {
    return (
      <Celda que="cultivos">
        <span className="meta" data-caja-vacia>
          Vacía
        </span>
      </Celda>
    );
  }
  return (
    <Celda que="cultivos">
      <span className="chips-cultivos">
        {f.cultivos.map((c) => (
          <Link
            key={c.id}
            href={`/cultivos/${c.id}`}
            className="chip-cultivo"
            data-chip-cultivo={c.id}
            title={`${c.nombre}${c.fase ? ` · ${c.fase}${c.dia !== null ? `, día ${c.dia}` : ""}` : ""}`}
          >
            <Chip tono="neutro">
              <strong>{c.nombre}</strong>
              {c.fase ? (
                <span data-fase={c.fase}>
                  {" · "}
                  {c.fase}
                  {c.dia !== null ? `, día ${c.dia}` : ""}
                </span>
              ) : null}
            </Chip>
          </Link>
        ))}
      </span>
    </Celda>
  );
}

function celdaAlertas(f: FilaCaja) {
  const motivos = f.general.detalles;
  if (motivos.length === 0) return null;
  const resto = motivos.length - MOTIVOS_EN_FILA;
  return (
    <Celda que="alertas">
      <span className="alertas-caja" data-alertas-fila={motivos.length}>
        {motivos
          .slice(0, MOTIVOS_EN_FILA)
          .map((d) => d.titulo)
          .join(" · ")}
        {resto > 0 ? ` y ${resto} más` : ""}
      </span>
    </Celda>
  );
}

/**
 * Las cajas, una por fila. `titulo` nombra la lista («Cajas de Sala de incubación»); con
 * `conZona`, una columna con la zona de cada una (cuando la lista no va agrupada por zona).
 */
export function CajasCompactas({ titulo, cajas, conZona = false }: { titulo: string; cajas: readonly FilaCaja[]; conZona?: boolean }) {
  // La columna del CO₂ es de todas: sale si alguna caja lleva el sensor.
  const medidas = cajas.length === 0 || cajas.some((f) => llevaCo2(f.estado)) ? MEDIDAS : MEDIDAS.filter((m) => m.magnitud !== "co2");
  const columnas: ColumnaTabla<FilaCaja>[] = [
    {
      id: "estado",
      titulo: "Estado",
      sinEtiqueta: true,
      celda: celdaEstado,
    },
    {
      id: "caja",
      titulo: "Caja",
      cabeceraDeFila: true,
      celda: (f) => <Link href={`/estaciones/${f.id}`}>{f.nombre}</Link>,
    },
    ...(conZona
      ? [
          {
            id: "zona",
            titulo: "Zona",
            sinEtiqueta: true,
            celda: (f: FilaCaja) =>
              f.zona ? (
                <Celda que="zona">
                  <span className="meta">{f.zona}</span>
                </Celda>
              ) : null,
          },
        ]
      : []),
    ...medidas.map((m) => ({ id: m.magnitud, titulo: m.titulo, sinEtiqueta: true, celda: (f: FilaCaja) => celdaMedida(f, m) })),
    { id: "cultivos", titulo: "Cultivos", sinEtiqueta: true, celda: celdaCultivos },
    { id: "alertas", titulo: "Qué le pasa", sinEtiqueta: true, celda: celdaAlertas },
  ];
  return (
    <Tabla
      className="cajas-compactas"
      titulo={titulo}
      columnas={columnas}
      clave={(f) => f.id}
      fila={(f) => ({ "data-fila-caja": f.id, "data-caja": f.nombre, "data-nivel": f.general.nivel, "data-estado-resumen": f.resumen })}
      pagina={{ filas: [...cajas], total: cajas.length, sinFiltrar: cajas.length, pagina: 1, paginas: 1, porPagina: 0 }}
      data-cajas-compactas={cajas.length}
    />
  );
}
