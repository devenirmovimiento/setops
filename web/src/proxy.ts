// Comprobación central de la contraseña de acceso (src/lib/sesion.ts). Sin `SETOPS_CLAVE`
// no hace nada. Con ella, sin una sesión válida: las páginas redirigen a /entrar, y la API,
// la exportación CSV y las acciones de servidor (POST) responden 401. `GET /api/salud`,
// /entrar, el manifiesto y los iconos quedan libres. Las acciones de servidor comprueban además la sesión por su
// cuenta (`exigirSesion`), por si una cambia de ruta y deja de pasar por aquí.
//
// La API de lectura (`/api/v1/`, src/lib/api-v1.ts) admite además el token de
// `SETOPS_API_TOKEN`: una petición a esas rutas con `Authorization: Bearer` pasa sin cookie
// y es la ruta quien comprueba el token. En cualquier otra ruta el `Bearer` no cuenta. El
// calendario en iCal (`/api/v1/calendario.ics`) admite además el token en `?token=`.

import { NextResponse, type NextRequest } from "next/server";
import { rutaApiV1, traeBearerDeApi, traeTokenEnUrl } from "@/lib/api-v1-acceso";
import { CABECERA_RUTA } from "@/lib/pared";
import { COOKIE_SESION, RUTA_ENTRAR, claveConfigurada, respondeCon401, rutaLibre, sesionValida } from "@/lib/sesion";

/**
 * Deja pasar la petición con la ruta en una cabecera interna (`CABECERA_RUTA`): el layout no
 * ve la URL y la necesita para pintar sin barra la vista de pared (src/lib/pared.ts). La que
 * traiga el navegador se sobrescribe.
 */
function seguir(peticion: NextRequest): NextResponse {
  const cabeceras = new Headers(peticion.headers);
  cabeceras.set(CABECERA_RUTA, peticion.nextUrl.pathname);
  return NextResponse.next({ request: { headers: cabeceras } });
}

export function proxy(peticion: NextRequest) {
  const clave = claveConfigurada();
  if (!clave) return seguir(peticion);

  const ruta = peticion.nextUrl.pathname;
  if (rutaLibre(ruta)) return seguir(peticion);
  if (rutaApiV1(ruta) && traeBearerDeApi(peticion.headers)) return seguir(peticion);
  if (traeTokenEnUrl(ruta, peticion.nextUrl.searchParams)) return seguir(peticion);
  if (sesionValida(peticion.cookies.get(COOKIE_SESION)?.value, clave)) return seguir(peticion);

  if (respondeCon401(ruta, peticion.method)) {
    return NextResponse.json(
      { error: "no_autorizado", mensaje: "Hace falta iniciar sesión en la web." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  const destino = new URL(RUTA_ENTRAR, peticion.url);
  if (ruta !== "/" || peticion.nextUrl.search) destino.searchParams.set("desde", ruta + peticion.nextUrl.search);
  return NextResponse.redirect(destino);
}

export const config = {
  // Todo menos los recursos estáticos que genera Next (JS, CSS, imágenes optimizadas).
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
