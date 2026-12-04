import type { NextConfig } from "next";
import { cabecerasSeguridad } from "./src/lib/cabeceras-seguridad";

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
};

export default nextConfig;
