import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // bonjour-service abre sockets UDP: se carga desde node_modules, sin empaquetar.
  serverExternalPackages: ["bonjour-service"],
};

export default nextConfig;
