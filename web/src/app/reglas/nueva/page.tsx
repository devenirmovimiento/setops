import type { Metadata } from "next";
import { listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { plantillaRegla } from "@/lib/reglas";
import { VALORES_VACIOS, valoresDeRegla } from "@/lib/reglas-formulario";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { Migas } from "../../componentes/migas";
import { EditorRegla } from "../editor";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nueva regla · Reglas" };

/** Una regla nueva, desde cero o desde una plantilla (`?plantilla=`). */
export default async function NuevaRegla({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const plantilla = plantillaRegla((await searchParams).plantilla);
  const inicial = plantilla ? valoresDeRegla({ ...plantilla, ambito: "todos" }) : VALORES_VACIOS;
  return (
    <>
      <Migas niveles={[{ texto: "Reglas", href: "/reglas" }, { texto: "Nueva regla" }]} />
      <CabeceraSeccion titulo={plantilla ? `Nueva regla: ${plantilla.titulo}` : "Nueva regla"} />
      <EditorRegla
        inicial={inicial}
        cajas={listarEstaciones().map((e) => ({ id: e.id, nombre: e.nombre }))}
        cultivos={listarCultivos()
          .filter((c) => c.fin === null)
          .map((c) => ({ id: c.id, nombre: c.nombre }))}
        zona={zonaHoraria()}
      />
    </>
  );
}
