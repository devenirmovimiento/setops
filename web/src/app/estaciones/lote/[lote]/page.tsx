import type { Metadata } from "next";
import { AutoRefresco } from "@/app/componentes/auto-refresco";
import { BotonEnlace } from "@/app/componentes/boton";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { EstadoVacio, Seccion } from "@/app/componentes/compartidos";
import { ResultadoLote } from "@/app/componentes/resultado-lote";
import { textoAccionLote } from "@/lib/acciones-lote";
import { buscarLote } from "@/lib/lotes";
import { cargarVista } from "@/lib/vista-activa";
import { zonaHoraria } from "@/lib/zona-horaria";
import { noSeguirLote } from "../acciones";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Varias cajas a la vez · Estaciones" };

/** Cómo va una acción sobre varias cajas (src/lib/lotes.ts); se refresca sola hasta que termina. */
export default async function PaginaLote({ params }: { params: Promise<{ lote: string }> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const { lote: id } = await params;
  const lote = /^\d{1,15}$/.test(id) ? buscarLote(Number(id)) : null;
  const ahora = new Date().getTime();
  return (
    <>
      <CabeceraSeccion
        titulo={lote ? textoAccionLote(lote.accion) : "Varias cajas a la vez"}
        junto={lote && !lote.terminado ? <AutoRefresco segundos={3} datos={ahora} zona={zonaHoraria()} /> : undefined}
      />
      {lote ? (
        <Seccion id="resultado-lote" titulo="Caja a caja">
          <ResultadoLote lote={lote} parar={noSeguirLote} />
        </Seccion>
      ) : (
        <EstadoVacio data-lote-perdido accion={<BotonEnlace href="/actividad">Ver la actividad</BotonEnlace>}>
          Ese resultado ya no está: se guarda solo mientras la web sigue en marcha. Si se reinició a medias, las cajas que faltaban no se
          tocaron; lo que se hizo está en el registro de cada caja.
        </EstadoVacio>
      )}
    </>
  );
}
