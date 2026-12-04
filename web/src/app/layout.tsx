import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { BotonSalir } from "./componentes/boton-salir";
import { ConmutadorTema } from "./componentes/conmutador-tema";
import { ContadorAlertas } from "./componentes/contador-alertas";
import { Navegacion } from "./componentes/navegacion";
import { COOKIE_TEMA, atributoTema, leerTema } from "@/lib/tema";
import "./globals.css";

export const metadata: Metadata = {
  // Cada página pone el suyo («Cultivos», el nombre de un cultivo…) y sale «Cultivos · setops».
  title: { default: "setops", template: "%s · setops" },
  description: "Estaciones automatizadas de cultivo de setas",
  // Web de una red privada: que ningún buscador la indexe si alguna vez queda a la vista.
  robots: { index: false, follow: false },
};

// Mismos colores que --fondo en globals.css (claro y oscuro): barra del navegador del móvil.
export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f1ea" },
    { media: "(prefers-color-scheme: dark)", color: "#171613" },
  ],
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  const tema = leerTema((await cookies()).get(COOKIE_TEMA)?.value);
  return (
    <html lang="es" data-tema={atributoTema(tema)}>
      <body>
        <a className="saltar" href="#contenido">
          Saltar al contenido
        </a>
        <header className="cabecera">
          <Link href="/" className="marca">
            setops
          </Link>
          <Navegacion />
          <div className="acciones-cabecera">
            <ContadorAlertas />
            <BotonSalir />
          </div>
        </header>
        <main id="contenido" tabIndex={-1}>
          {children}
        </main>
        <footer className="pie">
          <span className="lema">estaciones de fructificación</span>
          <ConmutadorTema tema={tema} />
        </footer>
      </body>
    </html>
  );
}
