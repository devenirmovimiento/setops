// Aviso de una versión nueva publicada (src/lib/version-disponible.ts): una línea arriba del
// contenido con «Ver» (un enlace a /sistema#version) y «Ahora no» (un formulario: no vuelve a
// salir hasta la siguiente versión). Funciona sin JavaScript. Con la
// comprobación apagada (`SETOPS_BUSCAR_VERSIONES=no`) o en modo demo no sale nunca.

import { VERSION_WEB } from "@/lib/novedades";
import { avisarDeVersion } from "@/lib/version-disponible";
import { descartarVersion } from "../sistema/acciones-version";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Aviso } from "@/app/componentes/aviso";

export function AvisoVersion() {
  const nueva = avisarDeVersion(VERSION_WEB);
  if (!nueva) return null;
  return (
    <Aviso
      tono="info"
      enLinea
      role="note"
      className="aviso-de-pagina"
      data-aviso-version={nueva.version}
      acciones={
        <form action={descartarVersion}>
          <input type="hidden" name="version" value={nueva.version} />
          <BotonEnlace href="/sistema#version" variante="secundario" tamano="pequeno">
            Ver
          </BotonEnlace>
          <Boton type="submit" variante="secundario" tamano="pequeno" aria-label="Ahora no: cerrar el aviso de la versión nueva">
            Ahora no
          </Boton>
        </form>
      }
    >
      <span>Hay una versión nueva de setops ({nueva.version}).</span>
    </Aviso>
  );
}
