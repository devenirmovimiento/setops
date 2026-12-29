// «Hacer una foto ahora» con la cámara de una caja: la guarda en el diario del cultivo como una
// nota «Foto de la cámara», donde van las hechas a mano (src/lib/fotos.ts). No entra en el
// timelapse, que lleva las automáticas, hechas a ritmo fijo (src/lib/capturas.ts).

import type { DatabaseSync } from "node:sqlite";
import { CamaraNoResponde, type FotoCamara } from "./camara";
import { buscarCultivo, CultivoInvalido, type Anotacion } from "./cultivos";
import { db as dbCompartida } from "./db";
import { fotoDeEstacionConLuz } from "./foto-con-luz";
import { anotarConFotos } from "./fotos";
import { MAX_BYTES_FOTO } from "./fotos-formato";
import { reductorSharp } from "./fotos-tamanos";

/** Si pesa más de lo que admite el diario, se reduce: primero solo la calidad y luego el tamaño. */
const REDUCCIONES = [
  [3840, 80],
  [2560, 80],
  [1600, 80],
] as const;

export async function ajustarAlDiario(datos: Uint8Array, reductor: typeof reductorSharp = reductorSharp): Promise<Uint8Array> {
  if (datos.length <= MAX_BYTES_FOTO) return datos;
  const reducir = await reductor();
  for (const [lado, calidad] of reducir ? REDUCCIONES : []) {
    const menor = await reducir!(datos, lado, calidad);
    if (menor.length <= MAX_BYTES_FOTO) return menor;
  }
  return datos;
}

/** Pide la foto a la cámara de la caja del cultivo y la guarda en su diario. */
export async function fotografiarCultivo(
  cultivoId: number,
  db: DatabaseSync = dbCompartida(),
  pedir: (estacionId: number) => Promise<FotoCamara | null> = (id) => fotoDeEstacionConLuz(id, { db }),
): Promise<Anotacion & { estacion_id: number }> {
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo) throw new CultivoInvalido("Ese cultivo ya no existe.");
  if (cultivo.fin !== null) throw new CultivoInvalido("Ese cultivo ya está cerrado: la cámara enseña lo que hay ahora en la caja.");
  const foto = await pedir(cultivo.estacion_id);
  if (!foto) throw new CamaraNoResponde("Su caja no tiene cámara.");
  const bytes = await ajustarAlDiario(foto.datos);
  const anotacion = anotarConFotos(cultivoId, { tipo: "nota", texto: "Foto de la cámara" }, [{ nombre: "camara", bytes }], db);
  return { ...anotacion, estacion_id: cultivo.estacion_id };
}
