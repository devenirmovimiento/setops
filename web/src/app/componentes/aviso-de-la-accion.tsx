import { cookies } from "next/headers";
import { COOKIE_AVISO, leerAviso } from "@/lib/aviso-temporal";
import { cerrarAviso, deshacer } from "../sistema/papelera/acciones";
import { AvisoTemporal, RegionAvisos } from "./aviso-temporal";
import { Boton } from "./boton";

/**
 * El aviso que dejó la última acción (src/lib/aviso-temporal.ts), en la región de avisos del
 * layout. Si la acción mandó algo a la papelera, lleva «Deshacer»: un formulario que lo
 * recupera, con o sin JavaScript.
 */
export async function AvisoDeLaAccion() {
  const aviso = leerAviso((await cookies()).get(COOKIE_AVISO)?.value);
  return (
    <RegionAvisos>
      {aviso ? (
        <AvisoTemporal clave={aviso.marca} texto={aviso.texto} error={aviso.error} accionCerrar={cerrarAviso}>
          {aviso.deshacer ? (
            <form action={deshacer}>
              <input type="hidden" name="tipo" value={aviso.deshacer.tipo} />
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
