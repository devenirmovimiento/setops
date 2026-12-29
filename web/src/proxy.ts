// Comprobación central de la contraseña de acceso (src/lib/sesion.ts). Sin `SETOPS_CLAVE`
// no hace nada. Con ella, sin una sesión válida: las páginas redirigen a /entrar, y la API,
// la exportación CSV, el archivo de una receta y las acciones de servidor (POST) responden 401. `GET /api/salud`,
// /entrar, el manifiesto y los iconos quedan libres. Las acciones de servidor comprueban además la sesión por su
// cuenta (`exigirSesion`), por si una cambia de ruta y deja de pasar por aquí.
//
// La API de lectura (`/api/v1/`, src/lib/api-v1.ts) admite además el token de
// `SETOPS_API_TOKEN`: una petición a esas rutas con `Authorization: Bearer` pasa sin cookie
// y es la ruta quien comprueba el token. En cualquier otra ruta el `Bearer` no cuenta. El
// calendario en iCal (`/api/v1/calendario.ics`) admite además el token en `?token=`. Su 401
// es el mismo que el de las rutas, con `WWW-Authenticate`.
//
// En modo demo (`SETOPS_DEMO`, src/lib/demo.ts) lo primero es otra cosa: toda petición que no
// sea GET ni HEAD responde 403 sin llegar a Next, sin excepciones (todas las escrituras de la
// web son acciones de servidor, que van por POST), y `GET /api/copia` también. No hay
// contraseña: `claveConfigurada()` es `null` en demo.
//
// A quien entra por Home Assistant y solo puede ver (src/lib/acceso.ts) le pasa lo mismo: nada
// que escriba, y además sin Sistema ni la copia de la base. Va también antes que la contraseña.

import { NextResponse, type NextRequest } from "next/server";
import { TEXTO_PEDIR_PERMISO, TEXTO_SOLO_VER, rutaDeAdministrador, soloVer } from "@/lib/acceso";
import { respuestaNoAutorizadoApiV1, rutaApiV1, traeBearerDeApi, traeTokenEnUrl } from "@/lib/api-v1-acceso";
import { TEXTO_SOLO_LECTURA, metodoQueEscribe, modoDemo, rutaVetadaEnDemo } from "@/lib/demo";
import { CABECERA_RUTA } from "@/lib/pared";
import { conRutaBase } from "@/lib/ruta-base";
import { CABECERA_URL } from "@/lib/vistas-claves";
import { COOKIE_SESION, RUTA_ENTRAR, claveConfigurada, respondeCon401, rutaLibre, sesionValida } from "@/lib/sesion";

/**
 * Deja pasar la petición con la ruta en una cabecera interna (`CABECERA_RUTA`): el layout no
 * ve la URL y la necesita para pintar sin barra la vista de pared (src/lib/pared.ts). Y en
 * otra (`CABECERA_URL`), la ruta con su búsqueda: las vistas (src/lib/vista-activa.ts) sacan
 * de ella el ámbito de la página y si está en «Editar vista». Las que traiga el navegador se
 * sobrescriben.
 */
function seguir(peticion: NextRequest): NextResponse {
  const cabeceras = new Headers(peticion.headers);
  cabeceras.set(CABECERA_RUTA, peticion.nextUrl.pathname);
  cabeceras.set(CABECERA_URL, peticion.nextUrl.pathname + peticion.nextUrl.search);
  return NextResponse.next({ request: { headers: cabeceras } });
}

/** Por qué no se puede: en la demo, o porque el usuario de Home Assistant solo puede ver. */
interface Motivo {
  error: string;
  titulo: string;
  mensaje: string;
  explicacion: string;
}
const EN_DEMO: Motivo = {
  error: "demo",
  titulo: "Instancia de demostración",
  mensaje: TEXTO_SOLO_LECTURA,
  explicacion: "Aquí no se puede modificar nada: es una demo con datos de ejemplo y estaciones simuladas.",
};
const SOLO_VER: Motivo = {
  error: "solo_ver",
  titulo: "Solo para administradores",
  mensaje: `${TEXTO_SOLO_VER} ${TEXTO_PEDIR_PERMISO}`,
  explicacion: `${TEXTO_SOLO_VER} ${TEXTO_PEDIR_PERMISO}`,
};

/** Página mínima del 403, para un formulario enviado sin JavaScript o una página cerrada. */
function paginaSoloLectura(volver: string, motivo: Motivo): string {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${motivo.titulo} · setops</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 36rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5">
<main><h1>${motivo.titulo}</h1>
<p>${motivo.explicacion}</p>
<p><a href="${volver}">Volver</a></p></main>
</body></html>
`;
}

/**
 * A dónde vuelve «Volver»: la página de la que venía, si es de esta web; si no, la portada. La
 * del `Referer` ya lleva la ruta base (src/lib/ruta-base.ts): es la que vio el navegador.
 */
function rutaDeVuelta(peticion: NextRequest): string {
  try {
    const desde = new URL(peticion.headers.get("referer") ?? "");
    if (desde.host === peticion.nextUrl.host) return encodeURI(decodeURI(desde.pathname + desde.search)).replace(/"/g, "%22");
  } catch {
    // sin cabecera o mal formada
  }
  return conRutaBase("/");
}

/**
 * 403 de la demo y de quien solo puede ver: JSON para las acciones de servidor (cabecera `Next-Action`) y lo que pida
 * JSON; una página HTML para lo demás (un formulario enviado sin JavaScript).
 */
function respuestaSoloLectura(peticion: NextRequest, motivo: Motivo): NextResponse {
  const cabeceras = { "Cache-Control": "no-store" };
  const aceptado = peticion.headers.get("accept") ?? "";
  if (peticion.headers.has("next-action") || aceptado.includes("json") || peticion.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: motivo.error, mensaje: motivo.mensaje }, { status: 403, headers: cabeceras });
  }
  return new NextResponse(paginaSoloLectura(rutaDeVuelta(peticion), motivo), {
    status: 403,
    headers: { ...cabeceras, "Content-Type": "text/html; charset=utf-8" },
  });
}

export function proxy(peticion: NextRequest) {
  if (modoDemo()) {
    if (metodoQueEscribe(peticion.method) || rutaVetadaEnDemo(peticion.nextUrl.pathname)) return respuestaSoloLectura(peticion, EN_DEMO);
    return seguir(peticion);
  }
  if (soloVer(peticion.headers) && (metodoQueEscribe(peticion.method) || rutaDeAdministrador(peticion.nextUrl.pathname))) {
    return respuestaSoloLectura(peticion, SOLO_VER);
  }

  const clave = claveConfigurada();
  if (!clave) return seguir(peticion);

  const ruta = peticion.nextUrl.pathname;
  if (rutaLibre(ruta)) return seguir(peticion);
  if (rutaApiV1(ruta) && traeBearerDeApi(peticion.headers)) return seguir(peticion);
  if (traeTokenEnUrl(ruta, peticion.nextUrl.searchParams)) return seguir(peticion);
  if (sesionValida(peticion.cookies.get(COOKIE_SESION)?.value, clave)) return seguir(peticion);

  // La API de lectura responde el mismo 401 que darían sus rutas (src/lib/api-v1-acceso.ts).
  if (rutaApiV1(ruta)) return respuestaNoAutorizadoApiV1(ruta, peticion.headers, peticion.nextUrl.searchParams);
  if (respondeCon401(ruta, peticion.method)) {
    return NextResponse.json(
      { error: "no_autorizado", mensaje: "Hace falta iniciar sesión en la web." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  // `nextUrl` lleva la ruta base (src/lib/ruta-base.ts) y la pone al escribirse; `ruta`, no.
  const destino = peticion.nextUrl.clone();
  destino.pathname = RUTA_ENTRAR;
  destino.search = "";
  if (ruta !== "/" || peticion.nextUrl.search) destino.searchParams.set("desde", ruta + peticion.nextUrl.search);
  return NextResponse.redirect(destino);
}

export const config = {
  // Todo menos los recursos estáticos que genera Next (JS, CSS, imágenes optimizadas). La raíz va
  // aparte: con ruta base (src/lib/ruta-base.ts) Next la escribe «/base», sin la barra que pide
  // el segundo patrón, y la portada quedaría sin contraseña.
  matcher: ["/", "/((?!_next/static|_next/image|favicon.ico).*)"],
};
