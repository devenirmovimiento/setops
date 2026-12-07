// Aviso de una versión nueva publicada (src/lib/version-disponible.ts): una línea arriba del
// contenido con «Ver» (un enlace a /sistema#version) y «Ahora no» (un formulario: no vuelve a
// salir hasta la siguiente versión). Funciona sin JavaScript. Con la
// comprobación apagada (`SETOPS_BUSCAR_VERSIONES=no`) o en modo demo no sale nunca.

import Link from "@/app/componentes/enlace";
import { VERSION_WEB } from "@/lib/novedades";
import { avisarDeVersion } from "@/lib/version-disponible";
import { descartarVersion } from "../sistema/acciones-version";

export function AvisoVersion() {
  const nueva = avisarDeVersion(VERSION_WEB);
  if (!nueva) return null;
  return (
    <div className="aviso-version" role="note" data-aviso-version={nueva.version}>
      <span>Hay una versión nueva de setops ({nueva.version}).</span>
      <form action={descartarVersion}>
        <input type="hidden" name="version" value={nueva.version} />
        <Link href="/sistema#version" className="boton secundario pequeno">
          Ver
        </Link>
        <button type="submit" className="secundario pequeno" aria-label="Ahora no: cerrar el aviso de la versión nueva">
          Ahora no
        </button>
      </form>
    </div>
  );
}
