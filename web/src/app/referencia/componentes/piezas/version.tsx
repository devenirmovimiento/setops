import { Aviso } from "@/app/componentes/aviso";
import { EsperaActualizacion } from "@/app/componentes/version-web";
import Link from "@/app/componentes/enlace";
import { Pieza } from "../pieza";
import { Boton, BotonEnlace } from "@/app/componentes/boton";

export function CatalogoVersion() {
  return (
    <Pieza
      id="version"
      origen={
        <>
          <code>AvisoVersion</code> (<code>aviso-version.tsx</code>): la línea de arriba cuando se ha publicado una versión
          nueva, con «Ver» y «Ahora no». <code>EsperaActualizacion</code> (<code>version-web.tsx</code>): mientras la web
          se reinicia con el botón de «Versión» de <Link href="/sistema/version">Sistema</Link>, pregunta a{" "}
          <code>/api/salud</code> hasta ver la versión nueva y recarga. <code>AvisoFirmware</code> (
          <code>actualizar-todas.tsx</code>): el mismo aviso para un firmware nuevo, con el botón que actualiza todas las cajas.
        </>
      }
    >
      <Aviso
        tono="info"
        enLinea
        role="note"
        data-ejemplo-aviso-version
        acciones={
          <>
            <BotonEnlace nativo href="#version" variante="secundario" tamano="pequeno">
              Ver
            </BotonEnlace>
            <Boton type="button" variante="secundario" tamano="pequeno">
              Ahora no
            </Boton>
          </>
        }
      >
        Hay una versión nueva de setops (0.3.0).
      </Aviso>
      <EsperaActualizacion hacia="0.3.0" sondear={false} />
    </Pieza>
  );
}
