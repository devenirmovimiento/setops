import type { Metadata } from "next";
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
          <span className="marca">setops</span>
          <span className="lema">estaciones de fructificación</span>
        </header>
        <main id="contenido" tabIndex={-1}>
          {children}
        </main>
      </body>
    </html>
  );
}
