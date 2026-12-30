// Ensaya el aviso anticipado (`limite_cerca`) contra las cajas simuladas de simulador/ensayo-aviso.ts
// y escribe la tabla de avisos y aciertos. Con nombres detrás, solo esos; `--mensajes`, también lo
// que dice cada aviso. Son varios días de caja por ensayo: van varios a la vez, cada uno en su proceso.
//
//   npx tsx scripts/ensayar-aviso-anticipado.ts
//   npx tsx scripts/ensayar-aviso-anticipado.ts verano-pasa --mensajes

import { execFile } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ENSAYOS, ensayar } from "../simulador/ensayo-aviso";

function fila(nombre: string, conMensajes: boolean): string {
  const ensayo = ENSAYOS[nombre];
  const r = ensayar(ensayo);
  const a = [...r.antelacion_min].sort((x, y) => x - y);
  const antelacion = a.length === 0 ? "—" : a[0] === a.at(-1) ? `${a[0]}` : `${a[0]} a ${a.at(-1)}`;
  return [
    `| \`${nombre}\`: ${ensayo.que} | ${ensayo.dias} | ${r.avisos} | ${r.aciertos} | ${r.llegadas} | ${r.avisadas} | ${antelacion} |`,
    ...(conMensajes ? r.mensajes.map((m) => `    ${m}`) : []),
  ].join("\n");
}

const args = process.argv.slice(2);
const conMensajes = args.includes("--mensajes");
const pedidos = args.filter((a) => !a.startsWith("--"));
const desconocido = pedidos.find((p) => !Object.hasOwn(ENSAYOS, p));
if (desconocido) {
  console.error(`No existe el ensayo «${desconocido}». Hay: ${Object.keys(ENSAYOS).join(", ")}`);
  process.exit(1);
}

if (args.includes("--solo-fila")) {
  console.log(fila(pedidos[0], conMensajes));
} else {
  const nombres = pedidos.length > 0 ? pedidos : Object.keys(ENSAYOS);
  const filas = new Map<string, string>();
  const cola = [...nombres];
  const obrero = async () => {
    for (let nombre = cola.shift(); nombre !== undefined; nombre = cola.shift()) {
      const { stdout } = await promisify(execFile)(process.execPath, [
        ...process.execArgv,
        fileURLToPath(import.meta.url),
        nombre,
        "--solo-fila",
        ...(conMensajes ? ["--mensajes"] : []),
      ]);
      filas.set(nombre, stdout.trimEnd());
    }
  };
  void Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, obrero)).then(() => {
    console.log("| Ensayo | Días | Avisos | Aciertos | Veces que pasó del límite | Avisadas antes | Antelación (min) |\n|---|---|---|---|---|---|---|");
    for (const nombre of nombres) console.log(filas.get(nombre));
  });
}
