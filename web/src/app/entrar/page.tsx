import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { claveConfigurada, destinoSeguro } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";
import { FormularioEntrar } from "./formulario";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Entrar" };

/** Página de entrada cuando la web tiene contraseña (`SETOPS_CLAVE`). */
export default async function Entrar({ searchParams }: { searchParams: Promise<{ desde?: string | string[] }> }) {
  const { desde } = await searchParams;
  const destino = destinoSeguro(typeof desde === "string" ? desde : null);
  // Sin contraseña, o con la sesión ya abierta, no hay nada que hacer aquí.
  if (!claveConfigurada() || (await haySesion())) redirect(destino);

  return (
    <section className="entrar">
      <h1>Entrar</h1>
      <p className="ayuda-seccion" data-ayuda-seccion>Esta web tiene contraseña de acceso. La sesión dura 30 días en este navegador.</p>
      <FormularioEntrar desde={destino} />
    </section>
  );
}
