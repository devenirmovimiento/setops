import type { NextConfig } from "next";
import createMDX from "@next/mdx";
import { cabecerasSeguridad } from "./src/lib/cabeceras-seguridad";
import { REDIRECCIONES_REFERENCIA } from "./src/lib/secciones-web";

const nextConfig: NextConfig = {
  // Servidor autocontenido en .next/standalone para la imagen Docker (Dockerfile).
  output: "standalone",
  // bonjour-service abre sockets UDP: se carga desde node_modules, sin empaquetar.
  serverExternalPackages: ["bonjour-service"],
  // El firmware que se sube desde el panel (hasta 1 966 080 bytes) va en una acción de
  // servidor, cuyo límite de fábrica es 1 MB.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  // Cabeceras de seguridad en todas las rutas (src/lib/cabeceras-seguridad.ts). La política
  // de contenido es la estricta salvo en `next dev`, que necesita 'unsafe-eval'.
  async headers() {
    return [{ source: "/:ruta*", headers: cabecerasSeguridad(process.env.NODE_ENV === "development") }];
  },
  // Las páginas que pasaron de Sistema a Referencia: sus direcciones de antes siguen valiendo
  // (enlaces guardados, marcadores, el QR de una hoja impresa). La consulta se conserva.
  async redirects() {
    return REDIRECCIONES_REFERENCIA.map((r) => ({ ...r, permanent: true }));
  },
};

// Contenido en MDX dentro del repositorio (la guía de construcción, src/app/referencia/construir/):
// se compila al construir la web, sin nada en tiempo de ejecución. Las tablas de Markdown, con
// remark-gfm, que va por nombre para que lo entienda Turbopack.
const withMDX = createMDX({ options: { remarkPlugins: [["remark-gfm", {}]] } });

export default withMDX(nextConfig);
