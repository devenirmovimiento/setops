// Panel lateral derecho: algo que se hace sin salir de la pantalla en la que se está (p. ej.
// cambiar las consignas de una caja mientras se mira su cultivo). Lo abre un parámetro de la
// URL (`?panel=<id>`), así que el contenido lo pinta el servidor como el de cualquier página
// y funciona sin JavaScript: el botón que lo abre y el que lo cierra son enlaces. Con
// JavaScript, además, su ancho se cambia arrastrando el borde izquierdo y se recuerda.
//
// Para usarlo en una página: leer `panelPedido(parametros)`, poner `EnlacePanel` donde se
// abre y, si hay uno pedido, `<PanelDerecho>` con su contenido al final de la página.

import type { ReactNode } from "react";
import Link from "./enlace";
import { enlaceVista } from "@/lib/vista";
import { AsaAncho, CerrarConEscape, FocoPanel } from "./panel-derecho-cliente";

export const PARAMETRO_PANEL = "panel";

type Parametros = Record<string, string | string[] | undefined>;

/** El `?panel=` de la URL, o `null`. Un valor repetido no cuenta. */
export function panelPedido(parametros: Parametros): string | null {
  const v = parametros[PARAMETRO_PANEL];
  return typeof v === "string" && /^[a-z0-9-]{1,40}$/.test(v) ? v : null;
}

/** Los parámetros de la página que se conservan al abrir o cerrar el panel (todos menos el suyo). */
function sinPanel(parametros: Parametros): Record<string, string | string[] | undefined> {
  return Object.fromEntries(Object.entries(parametros).filter(([clave]) => clave !== PARAMETRO_PANEL));
}

/** Enlace de `ruta` con el panel `panel` abierto (o cerrado, con `null`), conservando lo demás. */
export function enlacePanel(ruta: string, parametros: Parametros, panel: string | null): string {
  return enlaceVista(ruta, { ...sinPanel(parametros), [PARAMETRO_PANEL]: panel ?? undefined });
}

/** Botón que abre un panel derecho sin moverse de sitio. */
export function EnlacePanel({
  ruta,
  parametros,
  panel,
  className = "boton secundario pequeno",
  children,
}: {
  ruta: string;
  parametros: Parametros;
  panel: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={enlacePanel(ruta, parametros, panel)} className={className} scroll={false} data-abre-panel={panel}>
      {children}
    </Link>
  );
}

/** El panel abierto. `ruta` y `parametros` son los de la página, para el enlace de cerrar. */
export function PanelDerecho({
  id,
  titulo,
  subtitulo,
  ruta,
  parametros,
  children,
}: {
  id: string;
  titulo: string;
  subtitulo?: string;
  ruta: string;
  parametros: Parametros;
  children: ReactNode;
}) {
  const cerrar = enlacePanel(ruta, parametros, null);
  return (
    <>
      <Link href={cerrar} className="panel-derecho-fondo" scroll={false} aria-label="Cerrar el panel" tabIndex={-1} />
      {/* tabIndex -1: recibe el foco al abrirse (FocoPanel), sin entrar en el orden del tabulador. */}
      <aside className="panel-derecho" aria-labelledby="panel-derecho-titulo" data-panel={id} tabIndex={-1}>
        <CerrarConEscape href={cerrar} />
        <FocoPanel id={id} />
        {/* Su ancho se cambia arrastrando el borde y se recuerda en el navegador. */}
        <AsaAncho />
        <header className="panel-derecho-cabecera">
          <div>
            <h2 id="panel-derecho-titulo">{titulo}</h2>
            {subtitulo ? <p className="meta">{subtitulo}</p> : null}
          </div>
          <Link href={cerrar} className="boton secundario pequeno" scroll={false} data-cierra-panel>
            Cerrar
          </Link>
        </header>
        <div className="panel-derecho-cuerpo">{children}</div>
      </aside>
    </>
  );
}
