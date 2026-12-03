import type { Metadata } from "next";
import Link from "next/link";
import { BotonSalir } from "./componentes/boton-salir";
import "./globals.css";

export const metadata: Metadata = {
  title: "setops",
  description: "Estaciones automatizadas de cultivo de setas",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <a className="saltar" href="#contenido">
          Saltar al contenido
        </a>
        <header className="cabecera">
          <Link href="/" className="marca">
            setops
          </Link>
          <span className="lema">estaciones de fructificación</span>
          <nav className="navegacion" aria-label="Secciones">
            <Link href="/">Estaciones</Link>
            <Link href="/cultivos">Cultivos</Link>
          </nav>
          <BotonSalir />
        </header>
        <main id="contenido" tabIndex={-1}>
          {children}
        </main>
      </body>
    </html>
  );
}
