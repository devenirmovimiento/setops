// Piezas compartidas de los dos modos de vista (src/lib/vista.ts): la franja que avisa de
// que la URL manda sobre la preferencia, y el pie que dice qué más hay en profundidad.

import Link from "next/link";
import { enlaceVista, type Vista, type VistaPeticion } from "@/lib/vista";

type Parametros = Parameters<typeof enlaceVista>[1];

const EN_MODO: Record<Vista, string> = {
  diario: "en la vista día a día",
  profundo: "en profundidad",
};

const VOLVER_A: Record<Vista, string> = {
  diario: "Volver a la vista día a día",
  profundo: "Volver a la vista en profundidad",
};

/**
 * «Viendo esta página en profundidad · Volver a la vista día a día»: solo cuando el
 * `?vista=` de la URL pide un modo distinto del guardado en el dispositivo. El enlace es la
 * misma página, con sus otros parámetros (`rango`…), sin `?vista=`.
 */
export function FranjaVista({
  vista,
  ruta,
  parametros,
}: {
  vista: VistaPeticion;
  ruta: string;
  parametros?: Parametros;
}) {
  if (!vista.forzada) return null;
  return (
    <p className="franja-vista" data-vista-forzada={vista.vista}>
      Viendo esta página {EN_MODO[vista.vista]} ·{" "}
      <Link href={enlaceVista(ruta, parametros, null)}>{VOLVER_A[vista.preferida]}</Link>
    </p>
  );
}

/** Algo que solo sale en profundidad: su texto y, si lo tiene, el `id` de su sección. */
export interface Omitido {
  texto: string;
  ancla?: string;
}

/** «a», «a y b», «a, b y c». */
function enumerar(partes: React.ReactNode[]): React.ReactNode[] {
  return partes.flatMap((p, i) => (i === 0 ? [p] : [i === partes.length - 1 ? " y " : ", ", p]));
}

/**
 * «En profundidad hay además: …», al pie de una página en modo día a día. Lo que tiene
 * ancla enlaza a su sección en la misma página con `?vista=profundo`; si algo no la tiene,
 * detrás va un único «Ver esta página en profundidad» en vez de repetir el mismo enlace.
 * Nada en profundidad ni si no se ha omitido nada.
 */
export function PieProfundidad({
  vista,
  omitido,
  ruta,
  parametros,
}: {
  vista: Vista;
  omitido: readonly Omitido[];
  ruta: string;
  parametros?: Parametros;
}) {
  if (vista === "profundo" || omitido.length === 0) return null;
  const sinAncla = omitido.some((o) => !o.ancla);
  return (
    <p className="pie-profundidad" data-omitido={omitido.length}>
      En profundidad hay además:{" "}
      {enumerar(
        omitido.map((o) =>
          o.ancla ? (
            <Link key={o.texto} href={enlaceVista(ruta, parametros, "profundo", o.ancla)}>
              {o.texto}
            </Link>
          ) : (
            o.texto
          ),
        ),
      )}
      .
      {sinAncla ? (
        <>
          {" "}
          <Link href={enlaceVista(ruta, parametros, "profundo")}>Ver esta página en profundidad</Link>
        </>
      ) : null}
    </p>
  );
}
