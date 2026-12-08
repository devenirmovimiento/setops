// Primeros pasos de la portada (src/lib/primeros-pasos.ts): cada paso con su estado en
// palabra («Hecho» / «Pendiente») y en forma, y el enlace a donde se hace. «Descartar» es un
// formulario: funciona sin JavaScript.

import type { PasoPrimerUso } from "@/lib/primeros-pasos";
import { textoAvance } from "@/lib/primeros-pasos";
import { cambiarPrimerosPasos } from "../acciones-ayuda";
import { Seccion } from "./compartidos";

import Link from "./enlace";
import { Boton, BotonEnlace } from "./boton";
import { Chip } from "@/app/componentes/chip";

export function PrimerosPasos({ pasos }: { pasos: readonly PasoPrimerUso[] }) {
  return (
    <Seccion
      id="primeros-pasos"
      className="primeros-pasos"
      enTarjeta
      aria-labelledby="titulo-primeros-pasos"
      data-primeros-pasos={textoAvance(pasos)}
      titulo="Primeros pasos"
      idTitulo="titulo-primeros-pasos"
      acciones={<span className="meta">{textoAvance(pasos)}</span>}
      ayuda={
        <p className="ayuda-seccion" data-ayuda-seccion>
          Lo que conviene hacer al instalar la web. Cada paso se marca solo al hacerlo; la lista desaparece cuando están
          todos. Los términos, en la <Link href="/referencia/ayuda">ayuda</Link>.
        </p>
      }
    >
      <ol>
        {pasos.map((p) => (
          <li key={p.id} className="fila alinear-base" data-paso={p.id} data-hecho={p.hecho ? "si" : "no"}>
            <Chip tono={p.hecho ? "exito" : "neutro"}>{p.hecho ? "✓ Hecho" : "Pendiente"}</Chip>
            <span className="paso-texto">
              <strong className="paso-titulo">{p.titulo}</strong>
              <span className="meta paso-detalle">{p.detalle}</span>
            </span>
            {p.hecho ? null : (
              <BotonEnlace href={p.enlace.href} variante="secundario">
                {p.enlace.texto}
              </BotonEnlace>
            )}
          </li>
        ))}
      </ol>
      <form action={cambiarPrimerosPasos}>
        <Boton type="submit" name="pasos" value="descartar" variante="secundario" tamano="pequeno">
          Descartar los primeros pasos
        </Boton>
        <span className="meta"> Se pueden volver a enseñar desde la ayuda.</span>
      </form>
    </Seccion>
  );
}
