// Cuenta las consultas SQL del proceso de la web, para la medición de
// docs/interfaz/muchas-cajas.md (tests/e2e/medir-muchas-cajas.ts). No forma parte de la web: se
// carga solo si alguien arranca Node con `--import` de este archivo y `SETOPS_CONTAR_SQL_PUERTO`.
//
// Envuelve las ejecuciones de `node:sqlite` (`get`, `all`, `run` e `iterate` de una sentencia
// preparada, y `exec` de la conexión) y sirve la cuenta en 127.0.0.1:
//   GET /            → { total, consultas: [[sql, veces], …] } desde el último reinicio
//   GET /reiniciar   → pone la cuenta a cero
// Los procesos hijos heredan NODE_OPTIONS: el que no consigue el puerto cuenta sin servir nada.

import http from "node:http";
import { DatabaseSync, StatementSync } from "node:sqlite";

const puerto = Number(process.env.SETOPS_CONTAR_SQL_PUERTO);
if (Number.isInteger(puerto) && puerto > 0) {
  let total = 0;
  let porTexto = new Map();
  const contar = (sql) => {
    total++;
    const texto = String(sql).replace(/\s+/g, " ").trim();
    porTexto.set(texto, (porTexto.get(texto) ?? 0) + 1);
  };
  for (const metodo of ["get", "all", "run", "iterate"]) {
    const original = StatementSync.prototype[metodo];
    StatementSync.prototype[metodo] = function (...args) {
      contar(this.sourceSQL);
      return original.apply(this, args);
    };
  }
  const exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (sql) {
    contar(sql);
    return exec.call(this, sql);
  };
  const servidor = http.createServer((peticion, respuesta) => {
    if (peticion.url === "/reiniciar") {
      total = 0;
      porTexto = new Map();
    }
    respuesta.setHeader("content-type", "application/json");
    respuesta.end(JSON.stringify({ total, consultas: [...porTexto].sort((a, b) => b[1] - a[1]) }));
  });
  servidor.on("error", () => {});
  servidor.listen(puerto, "127.0.0.1");
  servidor.unref();
}
