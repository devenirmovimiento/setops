// Las tareas en pantalla (src/lib/tareas.ts): la lista, con cada tarea y sus botones, y el
// bloque «Tareas» que se repite en el panel de inicio, en un cultivo y en una estación.

import Link from "@/app/componentes/enlace";
import {
  TIPOS_TAREA,
  textoVence,
  urgencia,
  type TareaConNombres,
  type TipoTarea,
} from "@/lib/tareas";
import { borrar, completar, posponer, reabrir } from "../tareas/acciones";
import { Vacio } from "./compartidos";
import { BotonHecha, FormularioTarea } from "./formulario-tarea";

const fechaHecha = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" });

/** Una lista de tareas. `conVinculo`: enseña de qué cultivo o estación es cada una. */
export function ListaTareas({
  tareas,
  ahora_s,
  zona,
  conVinculo = true,
  compacta = false,
}: {
  tareas: TareaConNombres[];
  ahora_s: number;
  zona: string;
  conVinculo?: boolean;
  /** Sin posponer ni borrar: solo marcar hecha (para el panel de inicio). */
  compacta?: boolean;
}) {
  return (
    <ul className="lista-tareas" data-tareas={tareas.length}>
      {tareas.map((t) => {
        const hecha = t.hecha_en !== null;
        const cuando = hecha ? "hecha" : urgencia(t, ahora_s, zona);
        return (
          <li key={t.id} className="tarea" data-tarea={t.id} data-urgencia={cuando} data-tipo={t.tipo}>
            <form action={hecha ? reabrir : completar}>
              <input type="hidden" name="id" value={t.id} />
              <BotonHecha titulo={t.titulo} hecha={hecha} />
            </form>
            <div className="tarea-cuerpo">
              <p className="tarea-titulo">{t.titulo}</p>
              {t.detalle ? <p className="meta tarea-detalle">{t.detalle}</p> : null}
              <p className="meta tarea-datos">
                <span className="tarea-tipo">{TIPOS_TAREA[t.tipo]}</span>
                {hecha ? (
                  <span> · hecha el {fechaHecha.format(new Date(t.hecha_en! * 1000))}</span>
                ) : (
                  <span className="tarea-vence"> · {textoVence(t, ahora_s, zona)}</span>
                )}
                {t.repetir_dias !== null ? <span> · cada {t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}</span> : null}
                {conVinculo && t.cultivo_id !== null ? (
                  <span>
                    {" "}
                    · <Link href={`/cultivos/${t.cultivo_id}`}>{t.cultivo_nombre}</Link>
                  </span>
                ) : null}
                {conVinculo && t.cultivo_id === null && t.estacion_id !== null ? (
                  <span>
                    {" "}
                    · <Link href={`/estaciones/${t.estacion_id}/mantenimiento`}>{t.estacion_nombre}</Link>
                  </span>
                ) : null}
              </p>
            </div>
            {compacta ? null : (
              <div className="tarea-acciones">
                {hecha ? null : (
                  <>
                    <form action={posponer}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="dias" value="1" />
                      <button type="submit" className="discreto pequeno" title="Pasarla a mañana (o un día más)">
                        +1 día
                      </button>
                    </form>
                    <form action={posponer}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="dias" value="7" />
                      <button type="submit" className="discreto pequeno" title="Pasarla una semana">
                        +1 semana
                      </button>
                    </form>
                  </>
                )}
                <form action={borrar}>
                  <input type="hidden" name="id" value={t.id} />
                  <button type="submit" className="discreto pequeno" aria-label={`Borrar la tarea: ${t.titulo}`}>
                    Borrar
                  </button>
                </form>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Bloque «Tareas» de un cultivo o de una estación: sus pendientes y, plegado, el formulario
 * para apuntar otra (abierto si no hay ninguna).
 */
export function BloqueTareas({
  tareas,
  ahora_s,
  zona,
  tipo,
  cultivoId,
  estacionId,
  vacio,
}: {
  tareas: TareaConNombres[];
  ahora_s: number;
  zona: string;
  tipo: TipoTarea;
  cultivoId?: number;
  estacionId?: number;
  vacio: string;
}) {
  return (
    <>
      {tareas.length === 0 ? <Vacio>{vacio}</Vacio> : <ListaTareas tareas={tareas} ahora_s={ahora_s} zona={zona} conVinculo={false} />}
      <details className="nueva-tarea">
        <summary>Apuntar una tarea</summary>
        <FormularioTarea tipo={tipo} cultivoId={cultivoId} estacionId={estacionId} />
      </details>
      <p className="meta">
        <Link href="/tareas">Todas las tareas</Link>
      </p>
    </>
  );
}
