import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Servidor autocontenido en .next/standalone para la imagen Docker (Dockerfile).
  output: "standalone",
  // bonjour-service abre sockets UDP: se carga desde node_modules, sin empaquetar.
  serverExternalPackages: ["bonjour-service"],
};

export default nextConfig;
