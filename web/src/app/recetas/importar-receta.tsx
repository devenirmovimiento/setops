"use client";

// «Importar una receta»: sube el archivo JSON que da «Descargar» en otra instalación (o en
// esta) y lo guarda como receta propia (src/lib/recetas-archivo.ts). Es un formulario con una
// acción de servidor: funciona sin JavaScript; con él, avisa antes de enviar un archivo que
// pasa del tamaño máximo.

import { useState } from "react";
import { Boton } from "../componentes/boton";
import { Campo } from "../componentes/campo";
import { MensajeResultado } from "../componentes/compartidos";
import { importar, type EstadoImportacion } from "./acciones";
import { useAccionFormulario } from "@/app/componentes/usar-accion-formulario";
import { RUTA_IMPORTAR_PERFILES } from "@/app/perfiles/ancla";
import { conRutaBase } from "@/lib/ruta-base";

export function ImportarReceta({ maximoBytes }: { maximoBytes: number }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoImportacion>(importar);
  const [problema, setProblema] = useState<string | null>(null);

  return (
    <form {...accion} className="pila" data-importar-receta>
      <p className="meta">
        El archivo .json que da «Descargar» en cada receta, de esta web o de otra. Se guarda como receta tuya; si ya hay
        una con ese nombre, como copia. Sus perfiles propios tienen que existir aquí con el mismo nombre: tráelos antes con{" "}
        <a href={conRutaBase(RUTA_IMPORTAR_PERFILES)}>«Importar» en Perfiles</a>.
      </p>
      <Campo etiqueta="Archivo de la receta (.json)" error={problema ? <span role="alert">{problema}</span> : undefined}>
        <input
          id="importar-receta-archivo"
          name="archivo"
          type="file"
          accept=".json,application/json"
          required
          disabled={enviando}
          onChange={(e) => {
            const archivo = e.currentTarget.files?.[0];
            setProblema(
              archivo && archivo.size > maximoBytes
                ? `El archivo es demasiado grande: una receta ocupa como mucho ${maximoBytes / 1024} KB.`
                : null,
            );
          }}
        />
      </Campo>
      <div className="fila">
        <Boton type="submit" ocupado={enviando} disabled={problema !== null}>
          {enviando ? "Importando…" : "Importar"}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando}>
        {resultado?.ok && !enviando ? (
          <>
            {resultado.sinEnlazar && resultado.sinEnlazar.length > 0 ? (
              <p data-sin-enlazar>
                Estos insumos no están en tu inventario y quedan sin enlazar: {resultado.sinEnlazar.join(", ")}. Si los
                das de alta en Inventario, se recuerdan como su consumo habitual al apuntar el gasto de un cultivo con
                esta receta.
              </p>
            ) : null}
            {resultado.sinEspecie ? (
              <p data-sin-especie>
                Su especie, «{resultado.sinEspecie}», no está en tu catálogo: la receta queda sin especie. Si la das de alta o
                la importas, pónsela después editando la receta.
              </p>
            ) : null}
            {resultado.luzDistinta && resultado.luzDistinta.length > 0 ? (
              <p data-luz-distinta>
                Horarios de luz que no coinciden: {resultado.luzDistinta.join("; ")}. Cuentan los de tus perfiles; si quieres los del
                archivo, cámbialos en Perfiles.
              </p>
            ) : null}
            {resultado.ancla ? (
              <p>
                <a href={conRutaBase(`/recetas#${resultado.ancla}`)}>Ver la receta</a>
              </p>
            ) : null}
          </>
        ) : null}
        {resultado?.faltaPerfil && !enviando ? (
          <p data-falta-perfil>
            <a href={conRutaBase(RUTA_IMPORTAR_PERFILES)}>Importar perfiles</a>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}
