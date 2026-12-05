import Link from "./enlace";
import { alertasActivas } from "@/lib/alertas";
import { textoContadorAlertas } from "@/lib/navegacion";
import { claveConfigurada } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";

/**
 * Contador de alertas activas en la barra lateral, enlazado a `/estaciones` (donde cada alerta sale
 * en la tarjeta de su estación). Nada si no hay ninguna, ni sin sesión en una web con
 * contraseña: en /entrar no se dice cómo están las cajas.
 */
export async function ContadorAlertas() {
  if (claveConfigurada() && !(await haySesion())) return null;
  const texto = textoContadorAlertas(alertasActivas().length);
  if (!texto) return null;
  return (
    <Link href="/estaciones" className="contador-alertas" data-alertas>
      {texto}
    </Link>
  );
}
