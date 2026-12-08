import type { Metadata } from "next";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { estadoActualizador } from "@/lib/actualizacion-web";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";
import { SeccionVersion } from "../seccion-version";

// Lee la última comprobación de versiones y pregunta al actualizador en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "version") };

/**
 * Versión (`/sistema/version`): la versión instalada de la web, si hay una nueva y, con
 * actualizador, actualizar o volver a la anterior. Hasta diciembre de 2026 era la sección
 * `#version` de Ajustes (`/sistema#version` lleva aquí, src/app/sistema/page.tsx).
 */
export default async function Version() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  // Sin SETOPS_ACTUALIZADOR_URL no pregunta a nadie.
  const actualizador = await estadoActualizador();
  return (
    <>
      <CabeceraSeccion
        ancho="lectura"
        titulo={TITULO_SISTEMA}
        pestanas={SUBSECCIONES_SISTEMA}
        actual="version"
        etiqueta="Subsecciones de Sistema"
      />
      <SeccionVersion actualizador={actualizador} />
    </>
  );
}
