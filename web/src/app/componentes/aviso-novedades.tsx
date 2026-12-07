// Aviso discreto tras una actualización de la web (src/lib/novedades.ts): una línea arriba
// del contenido con «Ver las novedades» y «Cerrar». Los dos son botones de un formulario que
// apunta las novedades como vistas: funciona sin JavaScript. No sale en /sistema/novedades,
// que ya las da por vistas al abrirse.

import { VERSION_WEB, hayNovedadesSinVer, leerNovedades } from "@/lib/novedades";
import { cerrarAvisoNovedades } from "../acciones-ayuda";

export function AvisoNovedades() {
  if (!hayNovedadesSinVer(leerNovedades().huella)) return null;
  return (
    <div className="aviso-novedades" role="note" data-aviso-novedades>
      <span>La web se ha actualizado (versión {VERSION_WEB}).</span>
      <form action={cerrarAvisoNovedades}>
        <button type="submit" name="ir" value="1" className="secundario pequeno">
          Ver las novedades
        </button>
        <button type="submit" name="ir" value="0" className="secundario pequeno" aria-label="Cerrar el aviso de novedades">
          Cerrar
        </button>
      </form>
    </div>
  );
}
