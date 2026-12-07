import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { MAXIMO_COMPARAR, compararCultivos, leerIdsComparar } from "@/lib/comparar";
import { gruposDeOrigen } from "@/lib/genealogia";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { SUBSECCIONES_CULTIVOS } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { GraficaComparar, TablaComparar } from "../../componentes/comparar-cultivos";
import { FORMULARIO_COMPARAR, ListaCultivos } from "../../componentes/lista-cultivos";
import { Migas } from "../../componentes/migas";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Comparar cultivos" };

/**
 * Comparar de dos a cuatro cultivos (`?ids=1,2,3`, o `ids` repetido como lo manda el
 * formulario de casillas): tabla lado a lado y una gráfica por magnitud en días de cultivo.
 * Sin ids, o con ids que no valen, enseña el formulario para elegirlos.
 */
export default async function CompararCultivos({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string | string[] }>;
}) {
  const peticion = leerIdsComparar((await searchParams).ids);
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const comparacion = peticion.tipo === "valida" ? compararCultivos(peticion.ids, ahora_s, zona) : null;
  const problema =
    peticion.tipo === "invalida" ? peticion.mensaje : comparacion?.tipo === "invalida" ? comparacion.mensaje : null;
  const elegidos = peticion.tipo === "vacia" ? [] : peticion.ids;

  return (
    <>
      <Migas niveles={[{ texto: "Cultivos", href: "/cultivos" }, { texto: "Comparar" }]} />
      <CabeceraSeccion
        titulo="Comparar cultivos"
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="comparar"
        etiqueta="Subsecciones de Cultivos"
      />

      <section>
        <p className="ayuda-seccion">
          De dos a cuatro cultivos lado a lado: lo cosechado, cuánto duraron y el clima que tuvieron. Las
          gráficas ponen a todos en el mismo punto de partida: el eje horizontal son los días desde el inicio de cada
          cultivo.
        </p>
        {problema ? (
          <p className="error" role="alert">
            {problema}
          </p>
        ) : null}
      </section>

      {comparacion?.tipo === "valida" ? (
        <>
          <section className="clima-cultivo">
            <h2>Lado a lado</h2>
            <TablaComparar cultivos={comparacion.cultivos} />
          </section>
          <section>
            <h2>Clima por día de cultivo</h2>
            <p className="ayuda-seccion">
              Media de cada día, sacada de los resúmenes por hora del histórico (la hora en curso aún no cuenta). Un día
              sin datos corta la línea.
            </p>
            <div className="graficas">
              <GraficaComparar
                cultivos={comparacion.cultivos}
                variable="humedad"
                titulo="Humedad relativa"
                unidad="%"
                decimales={1}
                minimoRango={4}
              />
              <GraficaComparar
                cultivos={comparacion.cultivos}
                variable="temperatura"
                titulo="Temperatura"
                unidad="°C"
                decimales={1}
                minimoRango={2}
              />
              <GraficaComparar
                cultivos={comparacion.cultivos}
                variable="co2"
                titulo="CO₂"
                unidad="ppm"
                decimales={0}
                minimoRango={200}
              />
            </div>
          </section>
        </>
      ) : (
        <FormularioElegir elegidos={elegidos} ahora_s={ahora_s} zona={zona} />
      )}
    </>
  );
}

/** Todos los cultivos con su casilla, para elegir cuáles comparar. */
function FormularioElegir({ elegidos, ahora_s, zona }: { elegidos: number[]; ahora_s: number; zona: string }) {
  const cultivos = listarCultivos();
  if (cultivos.length < 2) {
    return (
      <section>
        <p className="vacio">
          Para comparar hacen falta al menos dos cultivos, y {cultivos.length === 0 ? "no hay ninguno" : "solo hay uno"}.{" "}
          <Link href={enlaceNuevoCultivo()}>
            Empezar un cultivo
          </Link>.
        </p>
      </section>
    );
  }
  return (
    <section>
      <h2>Elegir los cultivos</h2>
      <ListaCultivos cultivos={cultivos} ahora_s={ahora_s} zona={zona} comparar elegidos={elegidos} />
      <form id={FORMULARIO_COMPARAR} method="get" action="/cultivos/comparar" className="formulario-comparar">
        <button type="submit">Comparar</button>
        <span className="meta">Marca de dos a cuatro cultivos.</span>
      </form>
      <PorOrigen />
    </section>
  );
}

/**
 * Atajos para comparar los de un mismo linaje o un mismo lote de origen (src/lib/genealogia.ts):
 * sirve para ver si una cepa o un proveedor rinden mejor o se contaminan más.
 */
function PorOrigen() {
  const grupos = gruposDeOrigen();
  if (grupos.length === 0) return null;
  return (
    <div className="comparar-por-origen" data-comparar-por-origen>
      <h3>Por linaje o lote de origen</h3>
      <ul>
        {grupos.map((g) => (
          <li key={`${g.tipo}-${g.clave}`} data-grupo-origen={g.tipo}>
            <Link href={`/cultivos/comparar?ids=${g.ids.slice(0, MAXIMO_COMPARAR).join(",")}`}>
              {g.tipo === "linaje" ? `Linaje de «${g.nombre}»` : `Lote ${g.nombre}`}
            </Link>
            <span className="meta">
              {" "}
              · {g.ids.length} cultivos
              {g.ids.length > MAXIMO_COMPARAR ? ` (se comparan los ${MAXIMO_COMPARAR} más recientes)` : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="meta">
        Para todos a la vez, con medias por grupo, <Link href="/rendimiento?agrupar=linaje#grupos">Rendimiento por linaje</Link> o{" "}
        <Link href="/rendimiento?agrupar=lote#grupos">por lote de origen</Link>.
      </p>
    </div>
  );
}
