import type { Metadata } from "next";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { SUBSECCIONES_REFERENCIA, tituloSubseccion, TITULO_REFERENCIA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";
import Guia from "./guia.mdx";
import { CopiarOrdenes } from "@/app/componentes/copiar-ordenes";
import { ConexionesCableado, EsquemaCableado, MaterialesElectronica, PasosCableado, PlanoCaja, TablaPines, VarianteCaja } from "./piezas";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "construir") };

/** Lo que la guía usa además del Markdown: las piezas generadas y el plano. */
const PIEZAS = { ConexionesCableado, CopiarOrdenes, EsquemaCableado, MaterialesElectronica, PasosCableado, PlanoCaja, TablaPines, VarianteCaja };

/**
 * Guía de construcción de una estación (`/referencia/construir`; `/construir` redirige aquí):
 * de la caja vacía a la caja en marcha, en nueve pasos, con las cuatro cajas que se pueden montar en el primero. El texto está en MDX (./guia.mdx), junto
 * al código, y lo que sale de datos (materiales de la electrónica, pines, esquema, cables y pasos
 * de cableado) lo pintan las piezas de ./piezas.tsx con el generador de src/lib/cableado/. La página
 * es de datos y el texto se limita solo al ancho de lectura: en una pantalla ancha, el plano, los
 * pines, el esquema y la tabla de cables van a su lado (estilos/paginas/construir.css).
 */
export default async function Construir() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_REFERENCIA}
        pestanas={SUBSECCIONES_REFERENCIA}
        actual="construir"
        etiqueta="Subsecciones de Referencia"
      />
      <article className="guia-construir cableado" data-guia-construir>
        <Guia components={PIEZAS} />
      </article>
    </>
  );
}
