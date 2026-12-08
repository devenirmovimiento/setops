"use client";

// Enlaces <a> a propósito: una recarga completa, no la navegación del enrutador, cuya
// plantilla es la que ha fallado.
/* eslint-disable @next/next/no-html-link-for-pages */

import "./globals.css";
import { Boton } from "./componentes/boton";

/**
 * Error en la propia plantilla de la web (layout.tsx): sustituye a toda la página, así que
 * lleva su propio <html> y una cabecera mínima. Sin el mensaje ni la traza del error.
 */
export default function ErrorGlobal({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es">
      <head>
        <title>Algo ha fallado · setops</title>
      </head>
      <body>
        <header className="cabecera">
          <a href="/" className="marca">
            {/* El icono de la web, un SVG de 1 kB: sin optimizar a propósito. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={28} height={28} className="marca-icono" />
            setops
          </a>
          <span className="lema">estaciones de fructificación</span>
        </header>
        <main id="contenido">
          <section className="panel pagina-error" data-ancho-pagina="lectura" data-pagina-error="500">
            <h1>Algo ha fallado</h1>
            <p>
              No se ha podido mostrar la web. Las estaciones siguen funcionando solas: el control vive en cada caja,
              no en la web. Prueba otra vez dentro de un momento; si se repite, mira el registro del servidor.
            </p>
            <p className="botones-confirmar">
              <Boton type="button" onClick={() => reset()}>
                Reintentar
              </Boton>
              <a href="/" className="enlace-panel">
                Ir a la portada
              </a>
            </p>
          </section>
        </main>
      </body>
    </html>
  );
}
