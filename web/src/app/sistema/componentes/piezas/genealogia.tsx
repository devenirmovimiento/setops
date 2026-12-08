import { ArbolGenealogia, AvisoContaminacionHermanos } from "@/app/componentes/genealogia";
import { AHORA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

export function CatalogoGenealogia() {
  return (
    <Pieza
      id="genealogia"
      origen={
        <>
          <code>ArbolGenealogia</code> y <code>AvisoContaminacionHermanos</code> (<code>genealogia.tsx</code>, con los
          datos de <code>src/lib/genealogia.ts</code>): en el resumen de un cultivo, de quién viene hasta el primero de
          la cadena (y su lote externo), qué ha salido de él y cuántos hermanos tiene.
        </>
      }
    >
      <ArbolGenealogia
        cultivo={{ id: 3, nombre: "Gírgola lote 3", relacion: "inoculo" }}
        ascendencia={{
          antepasados: [
            { id: 2, nombre: "Grano madre G2", especie: "Pleurotus ostreatus", inicio: AHORA_S - 40 * 86_400, fin: AHORA_S - 20 * 86_400, estacion_nombre: "caja1", relacion: "division" },
            { id: 1, nombre: "Placa HK35", especie: "Pleurotus ostreatus", inicio: AHORA_S - 60 * 86_400, fin: AHORA_S - 45 * 86_400, estacion_nombre: "caja1", relacion: null },
          ],
          lote: { proveedor: "Micelios del Norte", referencia: "HK35", fecha: AHORA_S - 62 * 86_400 },
        }}
        descendencia={[
          {
            id: 4,
            nombre: "Gírgola lote 3 · división A",
            especie: "Pleurotus ostreatus",
            inicio: AHORA_S - 3 * 86_400,
            fin: null,
            estacion_nombre: "caja2",
            relacion: "division",
            hijos: [],
          },
        ]}
        hermanos={[
          { id: 5, nombre: "Gírgola lote 4", especie: "Pleurotus ostreatus", inicio: AHORA_S - 9 * 86_400, fin: null, estacion_nombre: "caja2", relacion: "inoculo", en_curso: true },
        ]}
        fecha={new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, dateStyle: "medium" })}
      />
      <h3>Aviso de un cultivo contaminado</h3>
      <AvisoContaminacionHermanos
        cultivoId={3}
        aviso={{
          incidencia: { id: 1, ts: AHORA_S - 3_600, texto: "Moho verde (Trichoderma) en una esquina del bloque" },
          hermanos: [
            { id: 5, nombre: "Gírgola lote 4", especie: "Pleurotus ostreatus", inicio: AHORA_S - 9 * 86_400, fin: null, estacion_nombre: "caja2", relacion: "inoculo", en_curso: true, con_tarea: false },
            { id: 7, nombre: "Gírgola lote 5", especie: "Pleurotus ostreatus", inicio: AHORA_S - 8 * 86_400, fin: null, estacion_nombre: "caja1", relacion: "inoculo", en_curso: true, con_tarea: true },
          ],
        }}
        fecha={new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, dateStyle: "medium", timeStyle: "short" })}
      />
      <h3>Sin origen ni descendencia</h3>
      <ArbolGenealogia
        cultivo={{ id: 6, nombre: "Melena de león", relacion: null }}
        ascendencia={{ antepasados: [], lote: null }}
        descendencia={[]}
        hermanos={[]}
        fecha={new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, dateStyle: "medium" })}
      />
    </Pieza>
  );
}
