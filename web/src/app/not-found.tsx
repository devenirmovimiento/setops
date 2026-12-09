import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { BotonEnlace } from "@/app/componentes/boton";

export const metadata: Metadata = { title: "Página no encontrada" };

/**
 * Página de «no encontrado»: una ruta que no existe, o una estación o un cultivo que ya no
 * están (`notFound()`). Responde 404 dentro de la cabecera de siempre.
 */
export default function NoEncontrado() {
  return (
    <>
      <p className="volver-portada">
        <Link href="/">← Portada</Link>
      </p>
      <section className="panel pagina-error" data-ancho-pagina="lectura" data-pagina-error="404">
        <h1>Página no encontrada</h1>
        <p>
          Esta dirección no lleva a ninguna página de la web. Puede que la estación o el cultivo que buscabas se haya
          quitado, o que el enlace esté mal escrito.
        </p>
        <p className="botones-confirmar">
          <BotonEnlace href="/">Ir a la portada</BotonEnlace>
        </p>
      </section>
    </>
  );
}
