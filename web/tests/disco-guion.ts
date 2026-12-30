// Lo arranca tests/disco.test.ts en otro proceso, para matarlo a media escritura: escribe sin
// parar lecturas de fondo (`enSegundoPlano`) y, entre ellas, tareas como las de la persona, y
// dice por la salida cada tarea que ya está confirmada.

import { writeSync } from "node:fs";
import { abrirBaseDeDatos } from "../src/lib/db";
import { enSegundoPlano } from "../src/lib/db/segundo-plano";

const db = abrirBaseDeDatos(process.argv[2]);
db.exec("INSERT INTO estaciones (id, mac, nombre, direccion, origen) VALUES (1, 'AA:BB:CC:DD:EE:01', 'caja', '127.0.0.1', 'manual')");
const lectura = db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c) VALUES (1, ?, 20)");
const ajuste = db.prepare("INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, 'x', 0)");
for (let n = 1; ; n++) {
  // De 30 en 30, como una vuelta con 30 cajas: nunca se ve una a medias.
  enSegundoPlano(db, () => {
    for (let i = 0; i < 30; i++) lectura.run(n * 60);
  });
  ajuste.run(`persona-${n}`);
  writeSync(1, `${n}\n`);
}
