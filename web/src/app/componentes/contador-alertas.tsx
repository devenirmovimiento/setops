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
  const pendientes = alertasPendientes();
  const texto = textoContadorAlertas(pendientes.length);
  if (!texto) return null;
  // Rojo solo si alguna es grave; si no (un recordatorio de mantenimiento, una anomalía), ámbar:
  // la misma regla que la insignia de cada caja (`insigniaEstacion`).
  const gravedad = pendientes.some((a) => a.gravedad === "grave") ? "grave" : "aviso";
  return (
    <Link href="/actividad/alertas" className="contador-alertas" data-alertas data-gravedad={gravedad}>
      {texto}
    </Link>
  );
}
