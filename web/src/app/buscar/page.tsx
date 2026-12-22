import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LIMITE_PAGINA, LONGITUD_CONSULTA, buscar, terminosDe, textoTotal } from "@/lib/busqueda";
import { RUTA_ENTRAR } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { EstadoVacio } from "../componentes/compartidos";
import { EnlaceResultado, Resaltado } from "../componentes/resaltado";
import { cargarVista } from "@/lib/vista-activa";
import { Boton } from "@/app/componentes/boton";
import { Bloque, claveBloque } from "@/app/componentes/bloque";
import { conRutaBase } from "@/lib/ruta-base";
import { Tecla } from "@/app/componentes/tecla";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Buscar" };

/**
 * La búsqueda global como página: lo mismo que la paleta (Ctrl+K), con un formulario normal
 * (funciona sin JavaScript) y más resultados por grupo. Sin consulta, enseña los atajos.
 */
export default async function Buscar({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // El proxy ya lo filtra; como la ruta de la paleta, la página no busca nada sin sesión.
  if (!(await haySesion())) redirect(RUTA_ENTRAR);
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const pedido = (await searchParams).q;
  const { consulta, grupos } = buscar(typeof pedido === "string" ? pedido : pedido?.[0], { limite: LIMITE_PAGINA });
  const terminos = terminosDe(consulta);
  return (
    <>
      <CabeceraSeccion
        titulo="Buscar"
        debajo={
          <p className="resumen-portada">
            Cultivos, estaciones, tareas, recetas, especies, anotaciones del diario, los ajustes y las páginas de la web. No distingue
            mayúsculas ni acentos. Desde cualquier página, con <Tecla>Ctrl</Tecla>{" "}
            <Tecla>K</Tecla>.
          </p>
        }
      />
      <form className="fila buscar-formulario" action={conRutaBase("/buscar")} method="get" role="search">
        <label htmlFor="buscar-q" className="solo-lector">
          Qué buscar
        </label>
        <input id="buscar-q" type="search" name="q" defaultValue={consulta} maxLength={LONGITUD_CONSULTA} autoComplete="off" />
        <Boton type="submit">Buscar</Boton>
      </form>
      {consulta ? (
        <p className="meta" role="status" data-buscar-total>
          {grupos.length === 0 ? `Sin resultados para «${consulta}».` : `${textoTotal(grupos)} para «${consulta}».`}
        </p>
      ) : null}
      {grupos.length === 0 && consulta ? (
        <EstadoVacio motivo="filtro">
          Prueba con otra palabra o con menos letras: se busca cada palabra por separado, en cualquier parte del texto.
        </EstadoVacio>
      ) : null}
      {/* Un grupo por columna, tantas como quepan: en una pantalla ancha se ven todos de un vistazo. */}
      {grupos.length > 0 ? (
        <div className="buscar-grupos" data-buscar-grupos>
          {grupos.map((g) => (
            <Bloque key={g.tipo} clave={claveBloque("grupo", g.tipo)} titulo={g.titulo} data-grupo={g.tipo}>
              <ul className="buscar-resultados lista-limpia pila">
                {g.resultados.map((r) => (
                  <li key={r.id} data-resultado={r.id}>
                    <EnlaceResultado href={r.href}>
                      {/* Un solo hijo: en el móvil el enlace es flexible (44 px de alto) y el texto resaltado no se parte. */}
                      <span>
                        <Resaltado texto={r.titulo} terminos={terminos} />
                      </span>
                    </EnlaceResultado>
                    {r.detalle ? (
                      <span className="meta">
                        <Resaltado texto={r.detalle} terminos={terminos} />
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {g.total > g.resultados.length ? (
                <p className="meta">{`Se ven ${g.resultados.length} de ${g.total}: afina la búsqueda para ver el resto.`}</p>
              ) : null}
            </Bloque>
          ))}
        </div>
      ) : null}
    </>
  );
}
