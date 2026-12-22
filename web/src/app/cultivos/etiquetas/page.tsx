import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { BotonEnlace } from "@/app/componentes/boton";
import { CampoCasilla } from "@/app/componentes/campo";
import { listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import {
  FORMATOS_ETIQUETA,
  MAXIMO_ETIQUETAS,
  etiquetaCultivo,
  etiquetaEstacion,
  leerFormatoEtiqueta,
  leerIdsEtiquetas,
  porHoja,
} from "@/lib/etiquetas";
import { baseQrDeLaPeticion } from "@/lib/etiquetas-servidor";
import { ascendencia } from "@/lib/genealogia";
import { SUBSECCIONES_CULTIVOS, tituloSubseccion, TITULO_CULTIVOS } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { Ayuda, EstadoVacio } from "../../componentes/compartidos";
import { HojasEtiquetas, OpcionesImpresion } from "../../componentes/etiquetas";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { cargarVista } from "@/lib/vista-activa";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "etiquetas") };

/**
 * Hoja de etiquetas de varios cultivos y estaciones a la vez (`?ids=1,2` y `?estaciones=1`,
 * o repetidos como los manda el formulario de casillas). Sin nada elegido, propone los
 * cultivos en curso.
 */
export default async function HojaDeEtiquetas({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const formato = leerFormatoEtiqueta(parametros.formato);
  const cultivos = listarCultivos();
  const estaciones = listarEstaciones();
  const pedidos = leerIdsEtiquetas(parametros.ids);
  const pedidasEstaciones = leerIdsEtiquetas(parametros.estaciones);
  // Sin nada elegido (primera visita), los cultivos en curso.
  const nada = parametros.ids === undefined && parametros.estaciones === undefined;
  const elegidos = nada ? cultivos.filter((c) => c.fin === null).map((c) => c.id) : pedidos;
  const elegidas = nada ? [] : pedidasEstaciones;
  const base = await baseQrDeLaPeticion();
  const zona = zonaHoraria();
  const etiquetas = [
    ...cultivos.filter((c) => elegidos.includes(c.id)).map((c) => etiquetaCultivo(c, ascendencia(c.id), base, zona)),
    ...estaciones.filter((e) => elegidas.includes(e.id)).map((e) => etiquetaEstacion(e, base)),
  ].slice(0, MAXIMO_ETIQUETAS);
  const hojas = Math.ceil(etiquetas.length / porHoja(formato));

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_CULTIVOS}
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="etiquetas"
        etiqueta="Subsecciones de Cultivos"
      />
      {/* Lo que se elige, a un lado; la hoja, al otro en cuanto cabe a su tamaño (componentes/etiquetas.css). */}
      <div className="reparto-etiquetas">
        <section>
          <Ayuda>
            Marca los cultivos y las cajas, elige el formato de la hoja y dale a «Ver la hoja»; luego, a imprimir (en el
            diálogo de impresión, a tamaño real, sin ajustar a la página y sin márgenes). Cada QR abre la página de lo
            suyo; el de un cultivo, con lo que se hace con el bloque delante. La dirección de los QR se cambia en{" "}
            <Link href="/sistema#etiquetas">Sistema</Link>.
          </Ayuda>
          {cultivos.length === 0 && estaciones.length === 0 ? (
            <EstadoVacio
              accion={
                <BotonEnlace href="/cultivos/nuevo">Empezar un cultivo</BotonEnlace>
              }
            >
              No hay cultivos ni estaciones de los que imprimir etiquetas.
            </EstadoVacio>
          ) : (
            <OpcionesImpresion accion="/cultivos/etiquetas" formato={formato} formatos={FORMATOS_ETIQUETA}>
              {/* Un campo vacío para que «nada marcado» no vuelva a proponer los en curso. */}
              <input type="hidden" name="ids" value="" />
              {cultivos.length > 0 ? (
                <fieldset className="eleccion-etiquetas" data-eleccion="cultivos">
                  <legend>Cultivos</legend>
                  {cultivos.map((c) => (
                    <CampoCasilla
                      key={c.id}
                      etiqueta={
                        <>
                          {c.nombre}
                          <span className="meta">
                            {" "}
                            · {c.estacion_nombre}
                            {c.fin === null ? "" : " · cerrado"}
                          </span>
                        </>
                      }
                    >
                      <input type="checkbox" name="ids" value={c.id} defaultChecked={elegidos.includes(c.id)} />
                    </CampoCasilla>
                  ))}
                </fieldset>
              ) : null}
              {estaciones.length > 0 ? (
                <fieldset className="eleccion-etiquetas" data-eleccion="estaciones">
                  <legend>Estaciones</legend>
                  {estaciones.map((e) => (
                    <CampoCasilla key={e.id} etiqueta={e.nombre}>
                      <input type="checkbox" name="estaciones" value={e.id} defaultChecked={elegidas.includes(e.id)} />
                    </CampoCasilla>
                  ))}
                </fieldset>
              ) : null}
            </OpcionesImpresion>
          )}
          {etiquetas.length > 0 ? (
            <p className="meta" data-resumen-etiquetas>
              {etiquetas.length} {etiquetas.length === 1 ? "etiqueta" : "etiquetas"} en {hojas} {hojas === 1 ? "hoja" : "hojas"}{" "}
              de {porHoja(formato)}.
            </p>
          ) : cultivos.length > 0 || estaciones.length > 0 ? (
            <EstadoVacio>Marca algún cultivo o alguna estación.</EstadoVacio>
          ) : null}
        </section>
        {etiquetas.length > 0 ? <HojasEtiquetas etiquetas={etiquetas} formato={formato} /> : null}
      </div>
    </>
  );
}
