import Link from "next/link";
import { alertasActivas } from "@/lib/alertas";
import { textoContadorAlertas } from "@/lib/navegacion";
import { claveConfigurada } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";

/**
 * Contador de alertas activas en la cabecera, enlazado a la portada (donde cada alerta sale
 * en la tarjeta de su estación). Nada si no hay ninguna, ni sin sesión en una web con
 * contraseña: en /entrar no se dice cómo están las cajas.
 */
export async function ContadorAlertas() {
  if (claveConfigurada() && !(await haySesion())) return null;
  const texto = textoContadorAlertas(alertasActivas().length);
  if (!texto) return null;
  return (
    <Link href="/" className="contador-alertas" data-alertas>
      {texto}
    </Link>
  );
}
