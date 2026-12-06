// Piezas de las páginas de reglas que no necesitan el navegador: el resultado de un ensayo
// contra el histórico y el registro de disparos. Sin hooks: sirven en el servidor y dentro
// del editor (editor.tsx).

import { fechaHora } from "@/lib/grafica";
import type { Disparo, ResultadoEnsayo } from "@/lib/reglas";
import { TIPOS_ACCION } from "@/lib/reglas-formato";
import { Insignia, Vacio } from "../componentes/compartidos";

/** Disparos del ensayo que se enseñan uno a uno; del resto, solo cuántos. */
const DISPAROS_A_LA_VISTA = 30;

export function ResultadoEnsayoVista({ ensayo, zona }: { ensayo: ResultadoEnsayo; zona: string }) {
  const n = ensayo.disparos.length;
  return (
    <div className="ensayo-regla" data-ensayo-regla={n}>
      <p>
        {`Del ${fechaHora(ensayo.desde, zona)} al ${fechaHora(ensayo.hasta, zona)}, `}
        {ensayo.sujetos === 0
          ? "no hay ninguna caja ni cultivo en curso al que se aplique."
          : ensayo.sinDatos
            ? "no hay lecturas guardadas con las que probarla."
            : n === 0
              ? "no se habría disparado ninguna vez."
              : n === 1
                ? "se habría disparado 1 vez:"
                : `se habría disparado ${n} veces:`}
      </p>
      {n > 0 ? (
        <ul className="lista-ensayo">
          {ensayo.disparos.slice(0, DISPAROS_A_LA_VISTA).map((d, i) => (
            <li key={`${d.ts}-${i}`}>
              <time dateTime={new Date(d.ts * 1000).toISOString()}>{fechaHora(d.ts, zona)}</time>
              {` · ${d.sujeto}${d.valor ? ` · ${d.valor}` : ""}`}
            </li>
          ))}
          {n > DISPAROS_A_LA_VISTA ? <li>{`y ${n - DISPAROS_A_LA_VISTA} más`}</li> : null}
        </ul>
      ) : null}
      <p className="ayuda">
        Es solo un ensayo: no se ha creado ninguna tarea, ni mandado ningún aviso, ni anotado nada. Usa las cajas y los
        cultivos de ahora.
      </p>
    </div>
  );
}

export function TablaDisparos({ disparos, zona }: { disparos: Disparo[]; zona: string }) {
  if (disparos.length === 0) return <Vacio data-disparos="0">Todavía no se ha disparado.</Vacio>;
  return (
    <div className="tabla-desplazable">
      <table className="tabla-disparos" data-disparos={disparos.length}>
        <thead>
          <tr>
            <th scope="col">Cuándo</th>
            <th scope="col">Dónde</th>
            <th scope="col">Valor</th>
            <th scope="col">Qué hizo</th>
          </tr>
        </thead>
        <tbody>
          {disparos.map((d) => (
            <tr key={d.id}>
              <td>
                <time dateTime={new Date(d.ts * 1000).toISOString()}>{fechaHora(d.ts, zona)}</time>
              </td>
              <td>{d.sujeto}</td>
              <td>{d.valor || "—"}</td>
              <td>
                <ul className="resultados-disparo">
                  {d.resultados.map((r, i) => (
                    <li key={i} data-resultado-accion={r.ok ? "bien" : "mal"}>
                      <Insignia tono={r.ok ? "bien" : "grave"}>{r.ok ? "Hecho" : "Falló"}</Insignia>
                      {` ${TIPOS_ACCION[r.accion]}: ${r.detalle}`}
                    </li>
                  ))}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
