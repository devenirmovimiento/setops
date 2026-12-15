import { cookies } from "next/headers";
import { COOKIE_AVISO, leerAviso } from "@/lib/aviso-temporal";
import { cerrarAviso, deshacer } from "../sistema/papelera/acciones";
import { deshacerHecha } from "../tareas/acciones";
import { AvisoTemporal, RegionAvisos } from "./aviso-temporal";
import { Boton } from "./boton";

/**
 * El aviso que dejó la última acción (src/lib/aviso-temporal.ts), en la región de avisos del
 * layout. Si la acción mandó algo a la papelera, lleva «Deshacer»: un formulario que lo
 * recupera, con o sin JavaScript. Si marcó una tarea hecha, el «Deshacer» la reabre (y quita la
 * siguiente que se creó, si se repite y nadie la ha tocado).
 */
export async function AvisoDeLaAccion() {
  const aviso = leerAviso((await cookies()).get(COOKIE_AVISO)?.value);
  return (
    <RegionAvisos>
      {aviso ? (
        <AvisoTemporal clave={aviso.marca} texto={aviso.texto} error={aviso.error} accionCerrar={cerrarAviso}>
          {aviso.deshacer ? (
            <form action={aviso.deshacer.tipo === "tarea_hecha" ? deshacerHecha : deshacer}>
              {aviso.deshacer.tipo === "tarea_hecha" ? (
                aviso.deshacer.siguiente !== null ? <input type="hidden" name="siguiente" value={aviso.deshacer.siguiente} /> : null
              ) : (
                <input type="hidden" name="tipo" value={aviso.deshacer.tipo} />
              )}
              <input type="hidden" name="id" value={aviso.deshacer.id} />
              <Boton type="submit" variante="secundario" tamano="pequeno" data-deshacer>
                Deshacer
              </Boton>
            </form>
          ) : null}
        </AvisoTemporal>
      ) : null}
    </RegionAvisos>
  );
}
