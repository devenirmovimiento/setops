"use client";

// «Hacer una foto ahora» con la cámara de la caja (src/lib/foto-camara.ts): la guarda en el
// diario del cultivo. Bajo la imagen de la cámara, en «Ahora» de la estación, y en la pestaña
// «Fotos» del cultivo. Un formulario: funciona sin JavaScript.

import { rutaSeccionCultivo } from "@/lib/secciones-cultivo";
import { hacerFotoCamara, type EstadoAccionCamara } from "../acciones-camara";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { MensajeResultado } from "./compartidos";
import Link from "./enlace";
import { useAccionFormulario } from "./usar-accion-formulario";

export function FotoCamara({
  cultivos,
  etiqueta = "Hacer una foto ahora",
  conEnlace = false,
}: {
  /** Los que están en la caja; con más de uno se elige en el diario de cuál se guarda. */
  cultivos: { id: number; nombre: string }[];
  etiqueta?: string;
  /** Al guardarla, un enlace a las fotos del cultivo. */
  conEnlace?: boolean;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCamara>(hacerFotoCamara);
  if (cultivos.length === 0) return null;
  return (
    <form {...accion} className="formulario-camara" data-formulario="foto-camara">
      {cultivos.length === 1 ? (
        <input type="hidden" name="cultivo" value={cultivos[0].id} />
      ) : (
        <Campo etiqueta="Guardarla en el diario de">
          <select name="cultivo" defaultValue={cultivos[0].id}>
            {cultivos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </Campo>
      )}
      <p className="fila hueco-2">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Haciendo la foto…" : etiqueta}
        </Boton>
      </p>
      <MensajeResultado resultado={resultado} enviando={enviando}>
        {conEnlace && resultado?.ok && resultado.cultivo ? (
          <p className="meta">
            <Link href={`${rutaSeccionCultivo(resultado.cultivo, "galeria")}#galeria`} className="enlace-panel">Ver las fotos del cultivo</Link>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}
