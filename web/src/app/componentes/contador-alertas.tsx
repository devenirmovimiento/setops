import Link from "./enlace";
import { alertasPendientes } from "@/lib/alertas";
import { textoContadorAlertas } from "@/lib/navegacion";
import { claveConfigurada } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";

/**
 * Contador de alertas en la barra lateral, enlazado al centro de alertas (/actividad/alertas).
 * Cuenta las activas que no están pospuestas (`alertasPendientes`): una pospuesta vuelve a
 * contar sola al vencer su plazo. Nada si no hay ninguna, ni sin sesión en una web con
 * contraseña: en /entrar no se dice cómo están las cajas.
 */
export async function ContadorAlertas() {
  if (claveConfigurada() && !(await haySesion())) return null;
  const texto = textoContadorAlertas(alertasPendientes().length);
  if (!texto) return null;
  return (
    <Link href="/actividad/alertas" className="contador-alertas" data-alertas>
      {texto}
    </Link>
  );
}
