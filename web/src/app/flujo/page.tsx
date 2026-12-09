import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { ahoraSegundos } from "@/lib/cultivos";
import { flujoDeCultivos } from "@/lib/flujo";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { SUBSECCIONES_CULTIVOS, tituloSubseccion, TITULO_CULTIVOS } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { ArrastrarFases } from "../componentes/arrastrar-fases";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { EstadoVacio } from "../componentes/compartidos";
import { FlujoReceta, TarjetaCultivoFlujo } from "../componentes/flujo-receta";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { cargarVista } from "@/lib/vista-activa";
import { BotonEnlace } from "@/app/componentes/boton";
import { Plegable } from "@/app/componentes/plegable";
import { Bloque, claveBloque } from "@/app/componentes/bloque";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";
import { TableroFases } from "@/app/componentes/tablero-fases";
import { tableroDeFlujo } from "@/lib/tablero-fases";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "flujo") };

/** Las dos formas de ver los cultivos en curso por fase. */
const VISTAS = [
  { id: "tablero", texto: "Tablero", href: "/flujo" },
  { id: "receta", texto: "Por receta", href: "/flujo?vista=receta" },
] as const;

/**
 * Los cultivos en curso por fase, de dos formas (`?vista=`):
 * - **Tablero** (por defecto, src/lib/tablero-fases.ts): una columna por clase de fase
 *   (incubación, fructificación, reposo, cosechado) con una tarjeta por cultivo. Se cambia de
 *   fase llevando la tarjeta a otra columna o con su «Pasar a…».
 * - **Por receta** (`receta`): cada receta dibujada como su grafo de fases (con ramas y
 *   vueltas), con los cultivos en curso colocados en la fase en la que están
 *   (src/lib/flujo.ts). Un cultivo cambia de fase arrastrándolo a otra, de su receta o de
 *   otra, o con los botones de las salidas a mano de su fase.
 * Las dos llaman a la misma acción (`cambiarDeFase`) con la misma confirmación.
 */
export default async function Flujo({ searchParams }: { searchParams?: Promise<{ vista?: string | string[] }> } = {}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const vista = (await searchParams)?.vista === "receta" ? "receta" : "tablero";
  const flujo = flujoDeCultivos(ahoraSegundos(), zonaHoraria());
  const { carriles, sinReceta } = flujo;
  const conCultivos = carriles.filter((c) => c.cultivos > 0);
  const sinCultivos = carriles.filter((c) => c.cultivos === 0);
  const hayCultivos = conCultivos.length > 0 || sinReceta.length > 0;
  const selector = <SelectorSegmentado etiqueta="Cómo ver las fases" opciones={VISTAS} actual={vista} data-vista-flujo={vista} />;

  if (vista === "tablero") {
    return (
      <>
        <CabeceraSeccion
          titulo={TITULO_CULTIVOS}
          junto={<AyudaTermino clave="fase" />}
          pestanas={SUBSECCIONES_CULTIVOS}
          actual="flujo"
          etiqueta="Subsecciones de Cultivos"
          debajo={
            <p className="resumen-portada">
              Cada cultivo en curso, en la columna de su fase. Para cambiarlo de fase, arrástralo a otra columna o usa su
              «Pasar a…»: pasa a la fase de su receta que cae en esa columna, con la misma confirmación y las mismas
              consignas que desde su página. «Por receta» enseña cada receta con sus flechas.
            </p>
          }
        />
        {selector}
        <ArrastrarFases />
        {!hayCultivos ? (
          <EstadoVacio
            data-sin-cultivos
            para="El tablero enseña en qué fase está cada cultivo en marcha y deja pasarlo a otra."
            accion={<BotonEnlace href={enlaceNuevoCultivo()}>Empezar un cultivo</BotonEnlace>}
          >
            No hay ningún cultivo en marcha.
          </EstadoVacio>
        ) : (
          <TableroFases tablero={tableroDeFlujo(flujo)} />
        )}
      </>
    );
  }

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_CULTIVOS}
        junto={<AyudaTermino clave="fase" />}
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="flujo"
        etiqueta="Subsecciones de Cultivos"
        debajo={
          <p className="resumen-portada">
          Cada receta es un flujo: sus fases y las flechas por las que se pasa de una a otra, con cuándo (por días, al
          anotar una cosecha, a mano); las que vuelven atrás son arcos discontinuos con ↺. Cada cultivo está en la fase
          que le toca. Para cambiarlo de fase, arrástralo a otra: se destacan las que siguen la receta, y si lo sueltas
          en otra te avisa de que se salta el flujo. Las salidas a mano tienen además su botón en la tarjeta, y en su
          página (pestaña Fases) está «Pasar a la fase…».
          </p>
        }
      />
      {selector}
      <ArrastrarFases />

      {!hayCultivos ? (
        <EstadoVacio
          data-sin-cultivos
          para="El flujo enseña en qué fase de su receta está cada cultivo en marcha y deja pasarlo a la siguiente."
          accion={
            <BotonEnlace href={enlaceNuevoCultivo()}>
              Empezar un cultivo
            </BotonEnlace>
          }
        >
          No hay ningún cultivo en marcha.
        </EstadoVacio>
      ) : null}

      {conCultivos.map((c) => (
        <Bloque
          key={c.receta.id}
          clave={claveBloque("carril", c.receta.id)}
          titulo={c.receta.nombre}
          ayuda={c.receta.descripcion ? <p className="ayuda-seccion" data-ayuda-seccion>{c.receta.descripcion}</p> : null}
          className="carril-flujo"
          data-carril={c.receta.nombre}
        >
          {c.sinFase.length > 0 ? (
            <div data-sin-fase>
              <p className="meta">Todavía en ninguna fase de la receta (arrástralos a la que toque):</p>
              <ul className="cultivos-flujo">
                {c.sinFase.map((cultivo) => (
                  <TarjetaCultivoFlujo key={cultivo.id} cultivo={cultivo} recetaId={c.receta.id} indice={null} arrastrable />
                ))}
              </ul>
            </div>
          ) : null}
          <FlujoReceta recetaId={c.receta.id} nombre={c.receta.nombre} nodos={c.nodos} transiciones={c.receta.transiciones} arrastrable />
        </Bloque>
      ))}

      {sinReceta.length > 0 ? (
        <Bloque
          clave="carril-sin-receta"
          titulo="Sin receta"
          ayuda={
            <p className="ayuda-seccion" data-ayuda-seccion>
              Estos cultivos no siguen ninguna receta: sus fases se anotan a mano. Arrastra uno a una fase de una receta
              (abajo, en «Otras recetas», están todas) para que la siga desde ahí.
            </p>
          }
          className="carril-flujo"
          data-carril-sin-receta
        >
          <ul className="cultivos-flujo">
            {sinReceta.map((cultivo) => (
              <TarjetaCultivoFlujo key={cultivo.id} cultivo={cultivo} recetaId={null} indice={null} arrastrable />
            ))}
          </ul>
        </Bloque>
      ) : null}

      {sinCultivos.length > 0 ? (
        <Plegable className="otras-recetas" data-otras-recetas abierto={!hayCultivos || conCultivos.length === 0} resumen={`Otras recetas (${sinCultivos.length})`}>
          {sinCultivos.map((c) => (
            <Bloque key={c.receta.id} clave={claveBloque("carril", c.receta.id)} titulo={c.receta.nombre} nivel={3} className="carril-flujo" data-carril={c.receta.nombre}>
              <FlujoReceta recetaId={c.receta.id} nombre={c.receta.nombre} nodos={c.nodos} transiciones={c.receta.transiciones} arrastrable />
            </Bloque>
          ))}
          <p className="meta">
            Las recetas se crean y se editan en <Link href="/recetas">Recetas</Link>.
          </p>
        </Plegable>
      ) : null}
    </>
  );
}
