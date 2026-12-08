// `npm run test:visual [-- --actualizar] [más opciones de vitest]`: la batería de capturas
// (vitest.visual.config.ts). Con `--actualizar` reescribe las referencias que cambian, añade
// las que faltan y borra las que ya no se capturan, en vez de fallar (web/README.md,
// «Regresión visual»). El resto de argumentos van tal cual a vitest (p. ej. `-t fundamentos`).

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const actualizar = args.includes("--actualizar");
const resto = args.filter((a) => a !== "--actualizar");
const vitest = fileURLToPath(new URL("../../node_modules/vitest/vitest.mjs", import.meta.url));
const web = fileURLToPath(new URL("../..", import.meta.url));

const hijo = spawn(process.execPath, [vitest, "run", "--config", "vitest.visual.config.ts", ...resto], {
  cwd: web,
  stdio: "inherit",
  env: { ...process.env, ...(actualizar ? { SETOPS_VISUAL_ACTUALIZAR: "si" } : {}) },
});
hijo.on("exit", (codigo, senal) => process.exit(senal ? 1 : (codigo ?? 1)));
