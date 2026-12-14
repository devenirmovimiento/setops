// Comprobación de salud de la imagen de Home Assistant (HEALTHCHECK del Dockerfile): pide
// `/api/salud` a Next en el puerto y con la ruta base que dejó el arranque (arrancar.mjs).
// Sale con 0 si responde bien y con 1 si no.

import { readFileSync } from "node:fs";

try {
  const { puerto, rutaBase } = JSON.parse(readFileSync("/tmp/setops-ha.json", "utf8"));
  const r = await fetch(`http://127.0.0.1:${puerto}${rutaBase}/api/salud`, { signal: AbortSignal.timeout(4_000) });
  process.exit(r.ok ? 0 : 1);
} catch {
  process.exit(1);
}
