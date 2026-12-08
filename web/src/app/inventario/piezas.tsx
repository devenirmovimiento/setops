// Piezas de las páginas del inventario (/inventario y /inventario/<id>): la tabla de los
// movimientos y el texto de las existencias. Sin "use client".

import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { TablaDatos, type ColumnaTabla, type UrlTabla } from "@/app/componentes/tabla";
import {
  TIPOS_MOVIMIENTO,
  textoCantidad,
  textoCoste,
  type InsumoConExistencias,
  type MovimientoConNombres,
  type TipoMovimiento,
} from "@/lib/inventario";
import { formatoFecha } from "@/lib/fechas";

/** Prefijo de los parámetros de la tabla de movimientos (`?mov-orden=…`). */
export const PREFIJO_MOVIMIENTOS = "mov";

/** «+2 kg», «−1 unidad». */
function conSigno(m: Pick<MovimientoConNombres, "cantidad" | "unidad">): string {
  const t = textoCantidad(Math.abs(m.cantidad), m.unidad);
  return m.cantidad > 0 ? `+${t}` : m.cantidad < 0 ? `−${t}` : t;
}

/** Los movimientos: fecha, insumo (si son de varios), cuánto, lo que quedó y por qué. */
export function TablaMovimientos({
  movimientos,
  zona,
  conInsumo = true,
  url,
  vacioAccion,
}: {
  movimientos: MovimientoConNombres[];
  zona: string;
  conInsumo?: boolean;
  url?: UrlTabla;
  /** La acción del estado vacío: apuntar el primer movimiento o dar de alta un insumo. */
  vacioAccion?: ReactNode;
}) {
  const fecha = formatoFecha("fechaHora", zona);
  const columnas: ColumnaTabla<MovimientoConNombres>[] = [
    {
      id: "fecha",
      titulo: "Fecha",
      primero: "desc",
      orden: (m) => m.ts * 1e9 + m.id,
      celda: (m) => <time dateTime={new Date(m.ts * 1000).toISOString()}>{fecha.format(new Date(m.ts * 1000))}</time>,
    },
    ...(conInsumo
      ? [
          {
            id: "insumo",
            titulo: "Insumo",
            cabeceraDeFila: true,
            orden: (m: MovimientoConNombres) => m.insumo_nombre.toLocaleLowerCase("es"),
            texto: (m: MovimientoConNombres) => m.insumo_nombre,
            celda: (m: MovimientoConNombres) => <Link href={`/inventario/${m.insumo_id}`}>{m.insumo_nombre}</Link>,
          },
        ]
      : []),
    {
      id: "tipo",
      titulo: "Movimiento",
      texto: (m) => TIPOS_MOVIMIENTO[m.tipo],
      filtro: {
        valor: (m) => m.tipo,
        opciones: (Object.keys(TIPOS_MOVIMIENTO) as TipoMovimiento[]).map((t) => ({ valor: t, texto: TIPOS_MOVIMIENTO[t] })),
      },
      celda: (m) => TIPOS_MOVIMIENTO[m.tipo],
    },
    {
      id: "cantidad",
      titulo: "Cantidad",
      numerica: true,
      celda: (m) => <span data-cantidad={m.cantidad}>{conSigno(m)}</span>,
    },
    {
      id: "quedan",
      titulo: "Quedan",
      numerica: true,
      celda: (m) => (
        <span className={m.existencias_despues < 0 ? "existencias-negativas" : undefined}>
          {textoCantidad(m.existencias_despues, m.unidad)}
        </span>
      ),
    },
    {
      id: "motivo",
      titulo: "Motivo",
      texto: (m) => `${m.motivo} ${m.cultivo_nombre ?? ""} ${m.estacion_nombre ?? ""}`,
      celda: (m) => (
        <>
          {m.motivo}
          {m.cultivo_id !== null ? (
            <>
              {m.motivo ? " · " : ""}
              <Link href={`/cultivos/${m.cultivo_id}`}>{m.cultivo_nombre}</Link>
            </>
          ) : m.estacion_id !== null ? (
            <>
              {m.motivo ? " · " : ""}
              <Link href={`/estaciones/${m.estacion_id}/mantenimiento`}>{m.estacion_nombre}</Link>
            </>
          ) : null}
          {m.coste !== null ? <span className="meta"> · coste {textoCoste(m.coste)}</span> : null}
        </>
      ),
    },
  ];
  return (
    <TablaDatos
      titulo="Movimientos del inventario"
      className="tabla-movimientos"
      columnas={columnas}
      filas={movimientos}
      clave={(m) => m.id}
      fila={(m) => ({ "data-movimiento": m.id, "data-tipo": m.tipo })}
      url={url}
      opciones={{ prefijo: PREFIJO_MOVIMIENTOS, ordenInicial: { columna: "fecha", sentido: "desc" }, porPagina: 20, tamanos: [20, 50, 100] }}
      buscar="Buscar un movimiento"
      vacio="Aún no hay movimientos."
      vacioAccion={vacioAccion}
    />
  );
}

/** Existencias de un insumo, en rojo si está en negativo y con «por debajo del mínimo» si falta. */
export function Existencias({ insumo }: { insumo: InsumoConExistencias }) {
  return (
    <span className={insumo.existencias < 0 ? "existencias-negativas" : undefined} data-existencias={insumo.existencias}>
      {textoCantidad(insumo.existencias, insumo.unidad)}
      {insumo.falta ? <span className="insumo-falta"> · por debajo del mínimo</span> : null}
    </span>
  );
}
