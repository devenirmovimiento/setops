import { EsperaActualizacion } from "@/app/componentes/version-web";
import Link from "@/app/componentes/enlace";
import { Pieza } from "../pieza";

export function CatalogoVersion() {
  return (
    <Pieza
      id="version"
      origen={
        <>
          <code>AvisoVersion</code> (<code>aviso-version.tsx</code>): la línea de arriba cuando se ha publicado una versión
          nueva, con «Ver» y «Ahora no». <code>EsperaActualizacion</code> (<code>version-web.tsx</code>): mientras la web
          se reinicia con el botón de «Versión» de <Link href="/sistema#version">Sistema</Link>, pregunta a{" "}
          <code>/api/salud</code> hasta ver la versión nueva y recarga.
        </>
      }
    >
      <div className="aviso-version" role="note" data-ejemplo-aviso-version>
        <span>Hay una versión nueva de setops (0.3.0).</span>
        <a href="#version" className="boton secundario pequeno">
          Ver
        </a>
        <button type="button" className="secundario pequeno">
          Ahora no
        </button>
      </div>
      <EsperaActualizacion hacia="0.3.0" sondear={false} />
    </Pieza>
  );
}
