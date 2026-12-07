import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { modoDemo } from "@/lib/demo";
import { PanelInicio } from "../panel-inicio";

// Como la portada: la base y el recolector en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Panel" };

/**
 * `/inicio`: el panel en modo demo (src/lib/demo.ts), donde la portada es la promoción. Sin
 * demo el panel es la portada y esto lleva a ella, con lo que traiga la consulta.
 */
export default async function Inicio({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!modoDemo()) {
    const consulta = new URLSearchParams();
    for (const [k, v] of Object.entries(await searchParams)) {
      for (const valor of Array.isArray(v) ? v : v === undefined ? [] : [v]) consulta.append(k, valor);
    }
    const resto = consulta.toString();
    redirect(resto ? `/?${resto}` : "/");
  }
  return PanelInicio({ searchParams });
}
