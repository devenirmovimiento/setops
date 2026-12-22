// GET /perfiles/perfiles.json: los perfiles propios como paquete JSON, para importarlos en
// otra instalación (src/lib/perfiles-archivo.ts). Sin parámetros, todos; con `?perfil=<número>`
// (se puede repetir), solo esos. El formulario «Exportar» de /perfiles manda además
// `marcados=1`: si no se marcó ninguno, en vez de un archivo con todos vuelve al formulario,
// que lo dice.

import { conRutaBase } from "@/lib/ruta-base";
import { respuestaArchivoPerfiles } from "@/lib/perfiles-archivo";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";
import { PANEL_EXPORTAR_PERFILES } from "../ancla";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  const parametros = new URL(peticion.url).searchParams;
  const pedidos = parametros.getAll("perfil");
  if (pedidos.length === 0 && parametros.has("marcados")) {
    return new Response(null, {
      status: 303,
      // Relativa y con la ruta base, como en /abrir: tras un proxy, la URL del servidor no es la del navegador.
      headers: { Location: conRutaBase(`/perfiles?panel=${PANEL_EXPORTAR_PERFILES}&ninguno=1`), "Cache-Control": "no-store" },
    });
  }
  return respuestaArchivoPerfiles(pedidos);
}
