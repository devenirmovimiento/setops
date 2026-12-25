// Genealogía de un cultivo (src/lib/genealogia.ts) en su resumen: de quién viene, hasta el
// primero de la cadena, y qué ha salido de él, como un árbol pequeño de enlaces; y el aviso
// de los hermanos que conviene revisar cuando se contamina.

import Link from "./enlace";
import { textoLote, type Ascendencia, type AvisoHermanos, type Hermano, type NodoDescendencia, type NodoLinaje } from "@/lib/genealogia";
import { BotonRevisarHermanos } from "./formularios-etiquetas";
import { Aviso } from "./aviso";
import { TIPO_POR_DEFECTO, vocabulario, type TipoCultivo } from "@/lib/tipo-cultivo";

function Enlace({ n, fecha }: { n: NodoLinaje; fecha: Intl.DateTimeFormat }) {
  return (
    <>
      <Link href={`/cultivos/${n.id}`}>{n.nombre}</Link>
      <span className="meta">
        {" "}
        · {fecha.format(new Date(n.inicio * 1000))}
        {n.fin === null ? "" : " · cerrado"}
      </span>
    </>
  );
}

/** «Inoculado:», «División:» o «Del lote:» delante de un cultivo del árbol. */
function Prefijo({ relacion, tipo, delLote = false }: { relacion: NodoLinaje["relacion"]; tipo?: TipoCultivo; delLote?: boolean }) {
  // Con las palabras del tipo del cultivo que procede del otro (src/lib/tipo-cultivo.ts).
  const texto = relacion ? vocabulario(tipo ?? TIPO_POR_DEFECTO).relacionesCortas[relacion] : delLote ? "Del lote" : null;
  return texto ? <span className="relacion-linaje">{texto}: </span> : null;
}

function Rama({ nodos, fecha }: { nodos: readonly NodoDescendencia[]; fecha: Intl.DateTimeFormat }) {
  return (
    <ul className="lista-limpia">
      {nodos.map((n) => (
        <li key={n.id} data-descendiente={n.id}>
          <Prefijo relacion={n.relacion} tipo={n.tipo} />
          <Enlace n={n} fecha={fecha} />
          {n.hijos.length > 0 ? <Rama nodos={n.hijos} fecha={fecha} /> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * Árbol de linaje de un cultivo: arriba su ascendencia (del primero de la cadena, con su
 * lote externo si lo dice, hasta su padre), en medio él y debajo su descendencia. Sin
 * origen ni descendencia, lo dice en una línea.
 */
export function ArbolGenealogia({
  cultivo,
  ascendencia,
  descendencia,
  hermanos,
  fecha,
}: {
  cultivo: { id: number; nombre: string; relacion: NodoLinaje["relacion"]; tipo?: TipoCultivo };
  ascendencia: Ascendencia;
  descendencia: readonly NodoDescendencia[];
  hermanos: readonly Hermano[];
  fecha: Intl.DateTimeFormat;
}) {
  const arriba = [...ascendencia.antepasados].reverse();
  const lote = ascendencia.lote;
  if (arriba.length === 0 && lote === null && descendencia.length === 0) {
    return (
      <p className="meta" data-genealogia="vacia">
        No dice de dónde viene ni ha salido nada de él. El origen se apunta al editarlo.
      </p>
    );
  }
  return (
    <div className="genealogia" data-genealogia>
      <ol className="ascendencia lista-limpia" aria-label="Ascendencia, del origen a este cultivo">
        {lote ? (
          <li data-lote>
            <span className="relacion-linaje">Lote externo:</span> {textoLote(lote)}
            {lote.fecha !== null ? <span className="meta"> · {fecha.format(new Date(lote.fecha * 1000))}</span> : null}
          </li>
        ) : null}
        {arriba.map((n, i) => (
          <li key={n.id} data-antepasado={n.id}>
            <Prefijo relacion={n.relacion} tipo={n.tipo} delLote={i === 0 && lote !== null} />
            <Enlace n={n} fecha={fecha} />
          </li>
        ))}
        <li className="este-cultivo" aria-current="true">
          {arriba.length > 0 || lote ? <Prefijo relacion={cultivo.relacion} tipo={cultivo.tipo} delLote={arriba.length === 0} /> : null}
          <strong>{cultivo.nombre}</strong> <span className="meta">(este)</span>
          {descendencia.length > 0 ? <Rama nodos={descendencia} fecha={fecha} /> : null}
        </li>
      </ol>
      {hermanos.length > 0 ? (
        <p className="meta" data-hermanos={hermanos.length}>
          Del mismo origen: {hermanos.length} {hermanos.length === 1 ? "cultivo" : "cultivos"} más (
          {hermanos.slice(0, 5).map((h, i) => (
            <span key={h.id}>
              {i > 0 ? ", " : ""}
              <Link href={`/cultivos/${h.id}`}>{h.nombre}</Link>
            </span>
          ))}
          {hermanos.length > 5 ? "…" : ""}).
        </p>
      ) : null}
    </div>
  );
}

/**
 * Aviso de un cultivo contaminado: sus hermanos en curso (mismo cultivo o mismo lote de
 * origen) conviene revisarlos, y se les puede crear la tarea de un golpe.
 */
export function AvisoContaminacionHermanos({
  cultivoId,
  aviso,
  fecha,
}: {
  cultivoId: number;
  aviso: AvisoHermanos;
  fecha: Intl.DateTimeFormat;
}) {
  const pendientes = aviso.hermanos.filter((h) => !h.con_tarea).length;
  return (
    <Aviso tono="aviso" role="note" className="aviso-hermanos" data-aviso-hermanos={aviso.hermanos.length}>
      <p>
        <strong>Contaminación anotada</strong> el {fecha.format(new Date(aviso.incidencia.ts * 1000))}: «
        {aviso.incidencia.texto.length > 140 ? `${aviso.incidencia.texto.slice(0, 139)}…` : aviso.incidencia.texto}». Conviene
        revisar {aviso.hermanos.length === 1 ? "el cultivo en curso" : `los ${aviso.hermanos.length} cultivos en curso`} con su
        mismo origen:{" "}
        {aviso.hermanos.map((h, i) => (
          <span key={h.id}>
            {i > 0 ? (i === aviso.hermanos.length - 1 ? " y " : ", ") : ""}
            <Link href={`/cultivos/${h.id}`}>{h.nombre}</Link>
            {h.con_tarea ? <span className="meta"> (ya tiene la tarea)</span> : null}
          </span>
        ))}
        .
      </p>
      <BotonRevisarHermanos cultivoId={cultivoId} pendientes={pendientes} />
    </Aviso>
  );
}
