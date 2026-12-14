// Cambiar la vista de este navegador (web/README.md, «Vistas»): `GET /vistas/usar?id=<id>&volver=<ruta>`
// deja el id en la cookie `setops_vista_activa` y vuelve a `volver` (una ruta de esta web; si
// no, a la portada). `id` vale también `todo` o `defecto`. Es un GET a propósito: el
// desplegable de la barra es un formulario normal (funciona sin JavaScript) y en la demo, que
// rechaza todo lo que no sea GET, las vistas se pueden mirar y cambiar; solo es una
// preferencia del navegador, como el tema. Con contraseña, el proxy pide sesión como en
// cualquier página.

import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_VISTA, DURACION_COOKIE_VISTA_S, rutaDeVuelta } from "@/lib/vistas-claves";
import { buscarVista, vistaFija } from "@/lib/vistas";
import { conRutaBase } from "@/lib/ruta-base";

export const dynamic = "force-dynamic";

export function GET(peticion: NextRequest) {
  const p = peticion.nextUrl.searchParams;
  const pedido = (p.get("id") ?? "").trim();
  const vista =
    pedido === "todo" || pedido === "defecto"
      ? vistaFija(pedido)
      : /^\d{1,12}$/.test(pedido)
        ? buscarVista(Number(pedido))
        : null;
  // Una ruta relativa: detrás de un proxy, `peticion.url` puede no ser la dirección del navegador.
  // Escrita a mano, así que con la ruta base (src/lib/ruta-base.ts): `volver` no la lleva.
  const respuesta = new NextResponse(null, { status: 303, headers: { Location: conRutaBase(rutaDeVuelta(p.get("volver"))), "Cache-Control": "no-store" } });
  if (!vista || vista.tipo === "defecto") {
    // «Por defecto» es lo que se usa sin cookie: no hace falta guardarla.
    respuesta.cookies.delete(COOKIE_VISTA);
  } else {
    respuesta.cookies.set(COOKIE_VISTA, String(vista.id), { path: "/", sameSite: "lax", maxAge: DURACION_COOKIE_VISTA_S, httpOnly: true });
  }
  return respuesta;
}
