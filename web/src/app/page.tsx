import type { Metadata } from "next";
import { modoDemo } from "@/lib/demo";
import { Promocion } from "./componentes/promocion";
import { PanelInicio } from "./panel-inicio";

// Lee la base de datos y el estado de las estaciones en cada visita: nada se genera al
// compilar. El estado viene del recolector (src/lib/recolector.ts), no de las estaciones.
export const dynamic = "force-dynamic";

/**
 * En modo demo la promoción es lo único que se deja indexar (el layout pone `noindex` a todo).
 * Sin demo, lo de siempre: el título y los robots del layout.
 */
export function generateMetadata(): Metadata {
  if (!modoDemo()) return {};
  return {
    title: { absolute: "setops: cajas de cultivo de setas y plantas, en tu red y sin cuenta" },
    description:
      "Web y firmware libres (MIT) para cajas de cultivo con el clima controlado, de setas, brotes y plantas: clima en vivo, histórico, cultivos y recetas, alertas, inventario y firmware por WiFi. Todo local.",
    robots: { index: true, follow: true },
  };
}

/**
 * La portada: el panel de inicio (src/app/panel-inicio.tsx). En modo demo (src/lib/demo.ts),
 * la página de promoción, y el panel se sirve en `/inicio`.
 */
export default async function Portada({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (modoDemo()) return Promocion();
  return PanelInicio({ searchParams });
}
