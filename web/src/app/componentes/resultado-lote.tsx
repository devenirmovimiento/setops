// `ResultadoLote`: cómo va una acción sobre varias cajas (src/lib/lotes.ts): cuántas van, el
// resultado de cada una y, según el momento, «No seguir con las que faltan» o «Reintentar las que
// fallaron», que vuelve a la confirmación solo con ellas. Lo pintan `/estaciones/lote/<id>` y
// «Firmware de las cajas». Estilos en estilos/componentes/lotes.css.

import { hrefLote } from "@/lib/acciones-lote";
import { enlaceRegistroErrores } from "@/lib/registro-errores";
import type { EstadoPaso, Lote, PasoLote } from "@/lib/lotes";
import { BarraProgreso, porcentajeDe } from "./barra-progreso";
import { Boton, BotonEnlace } from "./boton";
import Link from "./enlace";
import { EtiquetaEstado } from "./etiqueta-estado";
import { Tabla, type ColumnaTabla } from "./tabla";
import type { TonoChip } from "./tono";

const ESTADOS: Record<EstadoPaso, { texto: string; forma: string; tono: TonoChip }> = {
  pendiente: { texto: "En espera", forma: "○", tono: "neutro" },
  en_curso: { texto: "En marcha", forma: "◐", tono: "info" },
  hecho: { texto: "Hecho", forma: "✓", tono: "exito" },
  fallo: { texto: "Falló", forma: "✕", tono: "peligro" },
  omitida: { texto: "Omitida", forma: "–", tono: "neutro" },
};

const columnas = (lote: Lote): ColumnaTabla<PasoLote>[] => [
  { id: "caja", titulo: "Caja", cabeceraDeFila: true, celda: (p) => <Link href={`/estaciones/${p.id}`}>{p.nombre}</Link> },
  {
    id: "estado",
    titulo: "Resultado",
    celda: (p) => (
      <EtiquetaEstado tono={ESTADOS[p.estado].tono} forma={ESTADOS[p.estado].forma}>
        {ESTADOS[p.estado].texto}
      </EtiquetaEstado>
    ),
  },
  {
    id: "mensaje",
    titulo: "Qué ha pasado",
    celda: (p) =>
      p.estado === "fallo" && lote.accion === "firmware" ? (
        <>
          {p.mensaje} <Link href={enlaceRegistroErrores(p.id, lote.creado_s)}>Preparar el registro de errores</Link>
        </>
      ) : (
        (p.mensaje ?? "—")
      ),
  },
];

/** «3 hechas, 1 falló, 2 omitidas». */
function cuenta(pasos: readonly PasoLote[]): string {
  const n = (e: EstadoPaso) => pasos.filter((p) => p.estado === e).length;
  const partes = [
    n("hecho") === 1 ? "1 hecha" : `${n("hecho")} hechas`,
    n("fallo") > 0 ? (n("fallo") === 1 ? "1 falló" : `${n("fallo")} fallaron`) : null,
    n("omitida") > 0 ? (n("omitida") === 1 ? "1 omitida" : `${n("omitida")} omitidas`) : null,
  ];
  return partes.filter(Boolean).join(", ");
}

export function ResultadoLote({ lote, parar }: { lote: Lote; /** La acción de no seguir con las que faltan. */ parar?: (datos: FormData) => Promise<void> }) {
  const { pasos } = lote;
  const acabadas = pasos.filter((p) => p.estado !== "pendiente" && p.estado !== "en_curso").length;
  const otraVez = pasos.filter((p) => p.reintentar).map((p) => p.id);
  const faltan = pasos.some((p) => p.estado === "pendiente");
  return (
    <div className="resultado-lote pila hueco-4" data-lote={lote.id} data-lote-terminado={lote.terminado ? "si" : "no"}>
      <p role="status">
        <strong>{lote.detalle}</strong>: {lote.terminado ? `terminado. ${cuenta(pasos)}.` : lote.parado ? "parándose; las que están a medias terminan." : `en marcha. ${cuenta(pasos)}.`}
      </p>
      <BarraProgreso porcentaje={porcentajeDe(acabadas, pasos.length)} etiqueta="Cajas terminadas" texto={`${acabadas} de ${pasos.length}`} />
      {lote.accion === "firmware" && !lote.terminado ? (
        <p className="meta">Primero una caja; si arranca con el nuevo y pasa su minuto de prueba, las demás. Puedes salir de esta página: sigue solo. No cortes la corriente de las cajas.</p>
      ) : null}
      <Tabla
        titulo={`Resultado por caja: ${lote.detalle}`}
        columnas={columnas(lote)}
        clave={(p) => p.id}
        fila={(p) => ({ "data-paso-lote": p.nombre, "data-estado-paso": p.estado })}
        pagina={{ filas: pasos, total: pasos.length, sinFiltrar: pasos.length, pagina: 1, paginas: 1, porPagina: 0 }}
      />
      {lote.terminado && otraVez.length > 0 ? (
        <div className="fila">
          <BotonEnlace href={hrefLote(lote.accion, otraVez)} data-reintentar-lote={otraVez.length}>
            {otraVez.length === 1 ? "Reintentar la que falló" : `Reintentar las ${otraVez.length} que fallaron`}
          </BotonEnlace>
        </div>
      ) : null}
      {!lote.terminado && !lote.parado && faltan && parar ? (
        <form action={parar} className="fila">
          <input type="hidden" name="lote" value={lote.id} />
          <Boton type="submit" variante="secundario" data-parar-lote>
            No seguir con las que faltan
          </Boton>
        </form>
      ) : null}
    </div>
  );
}
