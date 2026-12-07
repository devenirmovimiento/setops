import type { RegistroArranques } from "@/lib/api-estacion/tipos";
import { textoMotivo } from "@/lib/arranques";
import { duracion } from "@/lib/duracion";
import { Ayuda, Seccion, Vacio } from "./compartidos";

/** Cuánto estuvo encendida en un arranque: la placa guarda su uptime una vez por hora. */
function textoDuracion(duracion_s: number | null, enCurso: boolean): string {
  if (enCurso) return "en marcha";
  if (duracion_s === null) return "sin dato";
  if (duracion_s === 0) return "menos de 1 h";
  return `${duracion(duracion_s)} o más`;
}

/**
 * Los últimos arranques de la placa (`GET /api/registro`), del más nuevo al más viejo, en
 * la subsección «Registro» de la estación. Sale del último registro que leyó el recolector: en el primer
 * sondeo y tras cada reinicio, que es cuando cambia.
 */
export function SeccionArranques({ registro }: { registro: RegistroArranques | undefined }) {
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
        <Vacio>Todavía no se ha leído su registro: llega con el siguiente sondeo.</Vacio>
      ) : registro.reinicios.length === 0 ? (
        <Vacio>El registro está vacío.</Vacio>
      ) : (
        <div className="tabla-desplazable tabla-clima tabla-arranques" tabIndex={0} role="region" aria-label="Últimos arranques de la placa">
          <table data-arranques>
            <caption>
              {registro.arranques === 1 ? "1 arranque" : `${registro.arranques} arranques`} desde que guarda el registro.
            </caption>
            <thead>
              <tr>
                <th scope="col">N.º</th>
                <th scope="col">Motivo</th>
                <th scope="col">Encendida</th>
              </tr>
            </thead>
            <tbody>
              {[...registro.reinicios].reverse().map((r) => (
                <tr key={r.n} data-arranque={r.n}>
                  <th scope="row">{r.n}</th>
                  <td>{textoMotivo(r.motivo)}</td>
                  <td>{textoDuracion(r.duracion_s, r.n === registro.arranques)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Seccion>
  );
}
