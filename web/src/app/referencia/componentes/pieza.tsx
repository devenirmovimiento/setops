import type { ReactNode } from "react";
import { Ayuda, Seccion } from "@/app/componentes/compartidos";
import Link from "@/app/componentes/enlace";
import { bardiocDe, nativoDe } from "./bardioc";
import { SECCIONES_CATALOGO, type IdSeccion } from "./secciones";

/** Lo que recibe cada sección: la ruta en la que se pinta y sus parámetros, para sus enlaces. */
export interface PropsPieza {
  ruta: string;
  parametros: Record<string, string | string[] | undefined>;
}

const tituloDe = (id: IdSeccion) => SECCIONES_CATALOGO.find((s) => s.id === id)!.titulo;

/** Una variante de un componente, con el nombre con el que se escribe. */
export function Ejemplo({ nombre, children }: { nombre: ReactNode; children: ReactNode }) {
  return (
    <div className="ejemplo">
      <p className="meta ejemplo-nombre">{nombre}</p>
      {children}
    </div>
  );
}

/**
 * Qué lleva debajo una sección: los componentes de @bardioc/ui de sus piezas, o que no lleva
 * ninguno (y si es a propósito). Sale de la tabla de equivalencias (bardioc.ts), la de la
 * sección «Bardioc en setops».
 */
function DeBardioc({ id }: { id: IdSeccion }) {
  if (id === "bardioc") return null;
  const de = bardiocDe(id);
  const nativo = nativoDe(id);
  return (
    <p className="meta" data-bardioc={de.length > 0 ? de.map((e) => e.bardioc).join(", ") : "ninguno"}>
      {de.length > 0 ? (
        <>
          De @bardioc/ui:{" "}
          {de.map((e, i) => (
            <span key={e.setops}>
              {i > 0 ? "; " : null}
              <code>{e.bardioc}</code> ({e.setops})
            </span>
          ))}
          .
        </>
      ) : (
        "Sin componente de @bardioc/ui: HTML y CSS de la web."
      )}
      {nativo.length > 0 ? (
        <>
          {" "}
          Nativo a propósito: {nativo.map((n) => n.pieza.charAt(0).toLowerCase() + n.pieza.slice(1)).join("; ")} (
          <Link href="/referencia/componentes/bardioc">por qué</Link>).
        </>
      ) : null}
    </p>
  );
}

/** Una sección del catálogo: el componente, de dónde sale, qué lleva de Bardioc y sus variantes. */
export function Pieza({ id, origen, children }: { id: IdSeccion; origen: ReactNode; children: ReactNode }) {
  return (
    <Seccion id={id} titulo={tituloDe(id)} ayuda={<Ayuda>{origen}</Ayuda>} data-catalogo={id}>
      <DeBardioc id={id} />
      {children}
    </Seccion>
  );
}
