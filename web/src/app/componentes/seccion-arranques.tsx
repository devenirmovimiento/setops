import type { ArranquePlaca as Arranque, RegistroArranques } from "@/lib/api-estacion/tipos";
import { textoMotivo } from "@/lib/arranques";
import { duracion } from "@/lib/duracion";
import type { OpcionesTabla } from "@/lib/tabla";
import { Ayuda, Seccion, EstadoVacio } from "./compartidos";
import { TablaDatos, type ColumnaTabla, type UrlTabla } from "./tabla";

/** Cuánto estuvo encendida en un arranque: la placa guarda su uptime una vez por hora. */
function textoDuracion(duracion_s: number | null, enCurso: boolean): string {
  if (enCurso) return "en marcha";
  if (duracion_s === null) return "sin dato";
  if (duracion_s === 0) return "menos de 1 h";
  return `${duracion(duracion_s)} o más`;
}

/** Parámetros de la tabla de arranques (`arranques-orden`…): en Registro conviven con los de las alertas. */
export const OPCIONES_TABLA_ARRANQUES: OpcionesTabla = {
  prefijo: "arranques",
  ordenInicial: { columna: "n", sentido: "desc" },
  porPagina: 0,
};

/** Columnas de la tabla de arranques: el número, el motivo (con su filtro) y cuánto estuvo encendida. */
export function columnasArranques(registro: RegistroArranques): ColumnaTabla<Arranque>[] {
  const enCurso = (r: Arranque) => r.n === registro.arranques;
  const motivos = [...new Set(registro.reinicios.map((r) => r.motivo))]
    .map((m) => ({ valor: m, texto: textoMotivo(m) }))
    .sort((a, b) => a.texto.localeCompare(b.texto, "es"));
  return [
    { id: "n", titulo: "N.º", cabeceraDeFila: true, primero: "desc", orden: (r) => r.n, celda: (r) => r.n },
    {
      id: "motivo",
      titulo: "Motivo",
      orden: (r) => textoMotivo(r.motivo),
      // Solo si hay más de un motivo: con uno, el filtro no deja nada fuera.
      filtro: motivos.length > 1 ? { valor: (r) => r.motivo, opciones: motivos } : undefined,
      celda: (r) => textoMotivo(r.motivo),
    },
    {
      id: "encendida",
      titulo: "Encendida",
      primero: "desc",
      // El que sigue en marcha, el más largo: lleva encendido hasta ahora.
      orden: (r) => (enCurso(r) ? Number.MAX_SAFE_INTEGER : r.duracion_s),
      celda: (r) => textoDuracion(r.duracion_s, enCurso(r)),
    },
  ];
}

/**
 * Los últimos arranques de la placa (`GET /api/registro`), en la subsección «Registro» de la
 * estación: una tabla (`TablaDatos`) del más nuevo al más viejo que se ordena por cualquiera
 * de sus columnas y se filtra por motivo, con los parámetros `arranques-…` de `url`. Sale del
 * último registro que leyó el recolector: en el primer sondeo y tras cada reinicio, que es
 * cuando cambia.
 */
export function SeccionArranques({ registro, url }: { registro: RegistroArranques | undefined; url?: UrlTabla }) {
  return (
    <Seccion
      id="arranques"
      titulo="Arranques de la placa"
      ayuda={
        <Ayuda>
          La placa guarda en su memoria sus últimos 16 arranques, con el motivo y cuánto estuvo encendida en cada uno; la
        web anota cada uno nuevo en los eventos. La duración es un mínimo: la placa la apunta una vez por hora, así que
          un corte de luz la deja corta hasta en una hora.
        </Ayuda>
      }
    >
      {!registro ? (
        <EstadoVacio>Todavía no se ha leído su registro: llega con el siguiente sondeo.</EstadoVacio>
      ) : registro.reinicios.length === 0 ? (
        <EstadoVacio>El registro está vacío.</EstadoVacio>
      ) : (
        <>
          <p className="meta" data-arranques-total>
            {registro.arranques === 1 ? "1 arranque" : `${registro.arranques} arranques`} desde que guarda el registro.
          </p>
          <TablaDatos
            titulo="Últimos arranques de la placa"
            className="tabla-arranques"
            data-arranques
            columnas={columnasArranques(registro)}
            // La placa los da del más viejo al más nuevo.
            filas={[...registro.reinicios].reverse()}
            clave={(r) => r.n}
            fila={(r) => ({ "data-arranque": r.n })}
            url={url ? { ...url, ancla: url.ancla ?? "arranques" } : undefined}
            opciones={OPCIONES_TABLA_ARRANQUES}
          />
        </>
      )}
    </Seccion>
  );
}
