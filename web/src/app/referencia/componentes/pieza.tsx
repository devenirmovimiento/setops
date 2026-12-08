import type { ReactNode } from "react";
import { Ayuda, Seccion } from "@/app/componentes/compartidos";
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

/** Una sección del catálogo: el componente, de dónde sale y sus variantes. */
export function Pieza({ id, origen, children }: { id: IdSeccion; origen: ReactNode; children: ReactNode }) {
  return (
    <Seccion id={id} titulo={tituloDe(id)} ayuda={<Ayuda>{origen}</Ayuda>} data-catalogo={id}>
      {children}
    </Seccion>
  );
}
