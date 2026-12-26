// El tablero de cultivos por fase (vista por defecto de `/flujo`): una columna por clase de
// fase (src/lib/tablero-fases.ts) con una tarjeta ilustrada por cultivo en curso, con su caja,
// su fase y su avance. Cambiar de fase es llevar la tarjeta a otra columna arrastrándola
// (arrastrar-fases.tsx, que lee `data-destinos-columna` de la tarjeta y `data-soltar-columna`
// de la columna) o, sin ratón y sin JavaScript, con su «Pasar a…» (pasar-a-fase.tsx). Las
// salidas a mano de su fase («Terminar ya») siguen como botones, como en el flujo por receta.

import Link from "./enlace";
import { TOPE_COLUMNA, type IdColumna, type IdLista, type Tablero, type TarjetaTablero } from "@/lib/tablero-fases";
import { Chip } from "./chip";
import { Seccion } from "./compartidos";
import { ProgresoFase, textoDiaFase } from "./foco-cultivo";
import { FormularioSalidas } from "./formularios-cultivo";
import { IlustracionEspecie } from "./ilustracion";
import { PasarAFase } from "./pasar-a-fase";

/** La tarjeta de un cultivo en el tablero. */
export function TarjetaCultivoTablero({
  tarjeta,
  columna,
  arrastrable = true,
}: {
  tarjeta: TarjetaTablero;
  /** La columna en la que está, o `null` si no está en ninguna fase. */
  columna: IdColumna | null;
  arrastrable?: boolean;
}) {
  const { cultivo, receta, fase } = tarjeta;
  const porColumna = Object.fromEntries(
    Object.entries(tarjeta.destinos).map(([col, d]) => [col, { recetaId: d.recetaId, recetaNombre: d.recetaNombre, indice: d.indice, fase: d.fase }]),
  );
  const salidas = arrastrable ? (cultivo.salidas ?? []) : [];
  return (
    <li
      className="tarjeta-tablero"
      data-cultivo={cultivo.nombre}
      draggable={arrastrable}
      data-cultivo-fase-id={cultivo.id}
      data-receta-actual={receta?.id ?? ""}
      data-fase-actual={fase?.indice ?? ""}
      data-destinos={tarjeta.siguientes.join(" ")}
      data-fase-nombre={fase?.nombre || undefined}
      data-columna-actual={columna ?? ""}
      data-destinos-columna={JSON.stringify(porColumna)}
    >
      <div className="fila fila-continua">
        <IlustracionEspecie especie={cultivo.especie} tamano="media" className="tarjeta-tablero-dibujo" />
        <div className="tarjeta-tablero-titulo">
          <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>
          <span className="meta">
            {cultivo.estacion_nombre} · día {cultivo.dia}
          </span>
        </div>
      </div>
      <span className="meta" data-fase-tablero>
        {fase ? (
          <>
            <strong>{fase.nombre}</strong>
            {cultivo.fase ? ` · ${textoDiaFase(cultivo.fase.dia, cultivo.fase.de)}` : ""}
            {cultivo.fase && cultivo.fase.vuelta > 1 ? ` · ${cultivo.fase.vuelta}.ª vuelta` : ""}
          </>
        ) : receta ? (
          "Todavía en ninguna fase de su receta"
        ) : (
          "Sin receta: sus fases se anotan a mano"
        )}
        {receta ? <> · receta «{receta.nombre}»</> : null}
      </span>
      {fase && cultivo.fase ? <ProgresoFase dia={cultivo.fase.dia} de={cultivo.fase.de} fase={fase.nombre} /> : null}
      {cultivo.fase?.hasta ? <span className="meta">{cultivo.fase.hasta}</span> : null}
      {cultivo.fase?.estado === "pendiente" ? (
        <Chip tono="aviso">sus consignas aún no se han aplicado</Chip>
      ) : cultivo.fase?.estado === "fallida" ? (
        <Chip tono="peligro">sus consignas no se pudieron aplicar</Chip>
      ) : null}
      {fase && !cultivo.manda ? <span className="meta">No manda en su caja: la fase solo se anota.</span> : null}
      {salidas.length > 0 ? (
        <FormularioSalidas
          cultivoId={cultivo.id}
          compacto
          salidas={salidas.map((s) => ({ ...s, condicion: "manual" as const, texto: "a mano" }))}
        />
      ) : null}
      {arrastrable ? (
        <PasarAFase
          cultivoId={cultivo.id}
          nombre={cultivo.nombre}
          recetaId={receta?.id ?? null}
          fase={fase}
          siguientes={tarjeta.siguientes}
          opciones={tarjeta.opciones}
        />
      ) : null}
    </li>
  );
}

/** Qué listas del tablero van enteras y el enlace que cambia una. Sin él, van todas enteras. */
export interface TopeTablero {
  completas: ReadonlySet<IdLista>;
  /** La dirección con esa lista entera (`true`) o recortada. */
  enlace: (lista: IdLista, completa: boolean) => string;
}

/** Las tarjetas de una lista del tablero: las primeras `TOPE_COLUMNA` y «Ver N más», o todas. */
function TarjetasTablero({
  tarjetas,
  lista,
  nombre,
  arrastrable,
  tope,
}: {
  tarjetas: readonly TarjetaTablero[];
  lista: IdLista;
  /** La lista, para el nombre de su enlace: «Incubación». */
  nombre: string;
  arrastrable: boolean;
  tope?: TopeTablero;
}) {
  const completa = !tope || tope.completas.has(lista);
  const visibles = completa ? tarjetas : tarjetas.slice(0, TOPE_COLUMNA);
  const ocultas = tarjetas.length - visibles.length;
  return (
    <>
      <ul className="tarjetas-tablero lista-limpia">
        {visibles.map((t) => (
          <TarjetaCultivoTablero key={t.cultivo.id} tarjeta={t} columna={lista === "sin-fase" ? null : lista} arrastrable={arrastrable} />
        ))}
      </ul>
      {tope && tarjetas.length > TOPE_COLUMNA ? (
        <Link href={tope.enlace(lista, !completa)} scroll={false} className="columna-tablero-mas" data-ver-mas={lista} data-ocultas={ocultas}>
          <span>
            {completa ? "Ver menos" : `Ver ${ocultas} más`}
            <span className="solo-lector"> en {nombre}</span>
          </span>
        </Link>
      ) : null}
    </>
  );
}

export function TableroFases({
  tablero,
  arrastrable = true,
  idBase = "tablero",
  tope,
}: {
  tablero: Tablero;
  arrastrable?: boolean;
  idBase?: string;
  tope?: TopeTablero;
}) {
  return (
    <div className="pila hueco-6" data-tablero-fases>
      {tablero.sinFase.length > 0 ? (
        <Seccion
          clave={false}
          titulo={`Sin fase (${tablero.sinFase.length})`}
          idTitulo={`${idBase}-sin-fase`}
          etiquetadaPorTitulo
          className="sin-fase-tablero"
          data-sin-fase-tablero
        >
          <p className="meta">
            No están en ninguna fase de una receta. Llévalos a la columna que toque o elige su fase con «Pasar a…»; uno
            sin receta empieza a seguir la de la fase que elijas.
          </p>
          <TarjetasTablero tarjetas={tablero.sinFase} lista="sin-fase" nombre="Sin fase" arrastrable={arrastrable} tope={tope} />
        </Seccion>
      ) : null}
      <div className="tablero-fases">
        {tablero.columnas.map((col) => (
          <Seccion
            key={col.id}
            clave={false}
            titulo={col.titulo}
            idTitulo={`${idBase}-${col.id}`}
            etiquetadaPorTitulo
            className="columna-tablero"
            acciones={
              <>
                <span className="columna-tablero-cuenta" aria-label={`${col.tarjetas.length} ${col.tarjetas.length === 1 ? "cultivo" : "cultivos"}`}>
                  {col.tarjetas.length}
                </span>
                {/* Al arrastrar, si la columna sigue la receta o no la admite, en su propia línea (arrastres.css). */}
                <span className="destino-columna" aria-hidden="true" />
              </>
            }
            data-columna={col.id}
            data-soltar-columna={col.id}
          >
            <p className="meta">{col.explicacion}</p>
            {col.tarjetas.length > 0 ? (
              <TarjetasTablero tarjetas={col.tarjetas} lista={col.id} nombre={col.titulo} arrastrable={arrastrable} tope={tope} />
            ) : (
              <p className="meta columna-tablero-vacia">Ningún cultivo en esta fase.</p>
            )}
          </Seccion>
        ))}
      </div>
    </div>
  );
}
