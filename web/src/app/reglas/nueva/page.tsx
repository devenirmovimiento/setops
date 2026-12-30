import type { Metadata } from "next";
import { listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { medidasPropias } from "@/lib/medidas-cultivo-datos";
import { plantillaRegla } from "@/lib/reglas";
import { VALORES_VACIOS, valoresDeRegla } from "@/lib/reglas-formulario";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { EditorRegla } from "../editor";
import { cargarVista } from "@/lib/vista-activa";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nueva regla · Reglas" };

/** Una regla nueva, desde cero o desde una plantilla (`?plantilla=`). */
export default async function NuevaRegla({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const plantilla = plantillaRegla((await searchParams).plantilla);
  const inicial = plantilla ? valoresDeRegla({ ...plantilla, ambito: "todos" }) : VALORES_VACIOS;
  return (
    <>
      <CabeceraSeccion titulo={plantilla ? `Nueva regla: ${plantilla.titulo}` : "Nueva regla"} />
      <EditorRegla
        inicial={inicial}
        cajas={listarEstaciones().map((e) => ({ id: e.id, nombre: e.nombre }))}
        cultivos={listarCultivos()
          .filter((c) => c.fin === null)
          .map((c) => ({ id: c.id, nombre: c.nombre }))}
        medidasPropias={medidasPropias()}
        zona={zonaHoraria()}
      />
    </>
  );
}
