// Cuenta qué tablas escribe el proceso de la web y en cuántas transacciones, para
// tests/e2e/medir-escrituras.ts. Como contar-sql.mjs: se carga con `--import`, no forma parte de
// la web, y sirve la cuenta en 127.0.0.1:SETOPS_CONTAR_TABLAS_PUERTO. `GET /reiniciar` la pone a cero.
//
// Solo cuentan las sentencias que cambian filas. `sueltas` son las que van fuera de una
// transacción: cada una es su propia confirmación.

import http from "node:http";
import { StatementSync, DatabaseSync } from "node:sqlite";

const puerto = Number(process.env.SETOPS_CONTAR_TABLAS_PUERTO);
if (Number.isInteger(puerto) && puerto > 0) {
  let tablas = new Map();
  let abierta = 0;
  let transacciones = 0;
  const run = StatementSync.prototype.run;
  StatementSync.prototype.run = function (...args) {
    const r = run.apply(this, args);
    if (Number(r.changes) > 0) {
      const m = /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE|DELETE\s+FROM)\s+(\w+)/i.exec(this.sourceSQL);
      const t = tablas.get(m?.[1] ?? "?") ?? { sentencias: 0, filas: 0, sueltas: 0 };
      t.sentencias++;
      t.filas += Number(r.changes);
      if (abierta === 0) t.sueltas++;
      tablas.set(m?.[1] ?? "?", t);
    }
    return r;
  };
  // El nivel de anidamiento, por los BEGIN, SAVEPOINT, COMMIT y RELEASE (una sola conexión).
  const exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (sql) {
    const r = exec.call(this, sql);
    if (/^\s*(BEGIN|SAVEPOINT)/i.test(sql)) abierta++;
    else if (/^\s*(COMMIT|RELEASE|ROLLBACK(?!\s+TO))/i.test(sql)) {
      abierta = Math.max(0, abierta - 1);
      if (abierta === 0) transacciones++;
    }
    return r;
  };
  const servidor = http.createServer((peticion, respuesta) => {
    if (peticion.url === "/reiniciar") {
      tablas = new Map();
      transacciones = 0;
    }
    respuesta.setHeader("content-type", "application/json");
    respuesta.end(JSON.stringify({ transacciones, tablas: Object.fromEntries(tablas) }));
  });
  servidor.on("error", () => {});
  servidor.listen(puerto, "127.0.0.1");
  servidor.unref();
}
