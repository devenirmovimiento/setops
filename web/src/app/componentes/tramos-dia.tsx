// `TramosDia`: el día de una caja o de un perfil partido en sus tramos (día, noche y hasta
// cuatro de más). Una barra de 0 a 24 h con un trozo por tramo (el que cruza la medianoche, en
// dos), las horas marcadas, el tramo en vigor destacado y, si se da, la hora de ahora; debajo, la
// misma información en una lista que se lee sin la barra: «Día, de 8:00 a 12:00 · HR 90 %».
// No depende solo del color: cada trozo lleva el número de su tramo, el mismo que en la lista, y
// la noche va rayada. Sin hooks ni JavaScript: sirve en el servidor y dentro de un formulario.
// Estilos en `estilos/componentes/tramos-dia.css`; se enseña en el catálogo
// (/referencia/componentes, «Tramos del día»).

import type { CSSProperties } from "react";
import { MINUTOS_DIA, horaDeMinuto, minutoDeExtra, nombreTramo, tramosDelDia, type HorasCiclo, type IdTramo } from "@/lib/tramos";

/** Las horas que se marcan bajo la barra. */
const MARCAS_H = [0, 6, 12, 18, 24];

/** Un minuto del día en tanto por ciento de la barra, sin unidad: va en una variable y la hoja le pone el `%`. */
const pct = (min: number) => Number(((min / MINUTOS_DIA) * 100).toFixed(3));

/** `dia`, `noche` o `extra-N` (N de 1 a 4, por orden de reloj): la clase que le da el color. */
function claseDe(id: IdTramo, extras: readonly IdTramo[]): string {
  if (id === "dia" || id === "noche") return `tramos-dia-${id}`;
  return `tramos-dia-extra-${(extras.indexOf(id) % 4) + 1}`;
}

export function TramosDia(props: {
  horas: HorasCiclo;
  /** El tramo en vigor, si se sabe. */
  vigente?: IdTramo | null;
  /** La hora de ahora, en minutos desde la medianoche. */
  ahora_min?: number | null;
  /** Lo que se dice de cada tramo en la lista (sus consignas, p. ej.). */
  detalle?: (id: IdTramo) => string | null;
  titulo?: string;
}): React.JSX.Element {
  const { horas, vigente = null, ahora_min = null, detalle, titulo } = props;
  const tramos = tramosDelDia(horas);
  const extras = tramos.map((t) => t.id).filter((id) => minutoDeExtra(id) !== null);
  const ahora = ahora_min !== null && Number.isFinite(ahora_min) && ahora_min >= 0 && ahora_min < MINUTOS_DIA ? ahora_min : null;
  // Los trozos de la barra: uno por tramo, y dos si pasa por la medianoche.
  const trozos = tramos.flatMap((t, i) => {
    const fin = t.desde_min + t.duracion_min;
    const partes = fin > MINUTOS_DIA ? [[t.desde_min, MINUTOS_DIA], [0, fin - MINUTOS_DIA]] : [[t.desde_min, fin]];
    return partes.filter(([a, b]) => b > a).map(([a, b]) => ({ id: t.id, numero: i + 1, desde: a, ancho: b - a }));
  });
  return (
    <figure className="tramos-dia" data-tramos-dia={tramos.length}>
      {titulo ? <figcaption>{titulo}</figcaption> : null}
      <div className="tramos-dia-barra" data-barra="" aria-hidden="true">
        {trozos.map((z) => (
          <span
            key={`${z.id}-${z.desde}`}
            className={`tramos-dia-trozo ${claseDe(z.id, extras)}`}
            data-trozo={z.id}
            data-vigente={z.id === vigente ? "" : undefined}
            style={{ "--i": pct(z.desde), "--l": pct(z.ancho) } as CSSProperties}
          >
            {z.numero}
          </span>
        ))}
        {ahora === null ? null : <span className="tramos-dia-ahora" data-ahora={ahora} style={{ "--i": pct(ahora) } as CSSProperties} />}
      </div>
      <div className="tramos-dia-horas" data-horas="" aria-hidden="true">
        {MARCAS_H.map((h) => (
          <span key={h} style={{ "--i": pct(h * 60) } as CSSProperties}>
            {h}
          </span>
        ))}
      </div>
      <ol className="tramos-dia-lista">
        {tramos.map((t, i) => {
          const texto = detalle?.(t.id) ?? null;
          const enVigor = t.id === vigente;
          return (
            <li key={t.id} data-tramo={t.id} data-vigente={enVigor ? "" : undefined}>
              <span className={`tramos-dia-marca ${claseDe(t.id, extras)}`} aria-hidden="true">
                {i + 1}
              </span>
              <span>
                <strong>{nombreTramo(t.id)}</strong>, de {horaDeMinuto(t.desde_min)} a {horaDeMinuto(t.hasta_min)}
                {texto ? ` · ${texto}` : ""}
                {enVigor ? <em> (en vigor{ahora === null ? "" : `; son las ${horaDeMinuto(ahora)}`})</em> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
