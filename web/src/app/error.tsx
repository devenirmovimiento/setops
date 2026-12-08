"use client";

import Link from "@/app/componentes/enlace";
import { Boton } from "@/app/componentes/boton";

/**
 * Error inesperado al dibujar una página. Se muestra dentro de la cabecera de siempre, sin
 * el mensaje ni la traza (pueden llevar rutas o datos internos: quedan en el registro del
 * servidor). «Reintentar» vuelve a pedir la página sin recargar el navegador.
 */
export default function ErrorPagina({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="panel pagina-error" data-ancho-pagina="lectura" data-pagina-error="500">
      <h1>Algo ha fallado</h1>
      <p>
        No se ha podido mostrar esta página. Las estaciones siguen funcionando solas: el control vive en cada caja, no
        en la web. Prueba otra vez dentro de un momento; si se repite, mira el registro del servidor.
      </p>
      <p className="botones-confirmar">
        <Boton type="button" onClick={() => reset()}>
          Reintentar
        </Boton>
        <Link href="/" className="enlace-panel">
          Ir a la portada
        </Link>
      </p>
    </section>
  );
}
