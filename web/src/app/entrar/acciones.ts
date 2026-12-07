"use server";

// Entrar con la contraseña de acceso y salir (src/lib/sesion.ts). La contraseña se compara
// en tiempo constante y no se guarda ni se escribe en el registro; los fallos cuentan para
// el límite de intentos por IP.

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  COOKIE_SESION,
  RUTA_ENTRAR,
  claveConfigurada,
  claveCorrecta,
  crearValorSesion,
  destinoSeguro,
  ipDe,
  limiteIntentos,
  opcionesCookie,
} from "@/lib/sesion";
import { rechazarEnDemo } from "@/lib/sesion-servidor";

export interface EstadoEntrar {
  mensaje: string;
}

function minutos(segundos: number): string {
  const m = Math.max(1, Math.ceil(segundos / 60));
  return m === 1 ? "1 minuto" : `${m} minutos`;
}

export async function entrar(_previo: EstadoEntrar | null, datos: FormData): Promise<EstadoEntrar> {
  rechazarEnDemo();
  const clave = claveConfigurada();
  // Sin contraseña configurada no hay nada que comprobar.
  if (!clave) redirect("/");

  const cabeceras = await headers();
  const ip = ipDe(cabeceras);
  const limite = limiteIntentos();
  const espera = limite.espera(ip);
  if (espera > 0) {
    return { mensaje: `Demasiados intentos fallidos. Vuelve a probar dentro de ${minutos(espera)}.` };
  }

  const intento = datos.get("clave");
  if (typeof intento !== "string" || !claveCorrecta(intento, clave)) {
    limite.fallo(ip);
    console.warn(`[setops] Contraseña de acceso incorrecta desde ${ip}.`);
    return { mensaje: "La contraseña no es correcta." };
  }

  limite.acierto(ip);
  const https = cabeceras.get("x-forwarded-proto") === "https";
  (await cookies()).set(COOKIE_SESION, crearValorSesion(clave), opcionesCookie(https));
  const desde = datos.get("desde");
  redirect(destinoSeguro(typeof desde === "string" ? desde : null));
}

export async function salir(): Promise<void> {
  rechazarEnDemo();
  (await cookies()).delete(COOKIE_SESION);
  redirect(claveConfigurada() ? RUTA_ENTRAR : "/");
}
