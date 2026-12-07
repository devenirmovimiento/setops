import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { BotonImprimirInforme } from "@/app/componentes/boton-imprimir-informe";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Migas } from "@/app/componentes/migas";
import { ResultadoArmado } from "@/app/cableado/armado";
import { avisosDe, parametrosDe } from "@/lib/cableado/configurador";
import { armadoDeEstacion } from "@/lib/cableado/estacion";
import { AVISO_PROPUESTA } from "@/lib/cableado/tabla";
import { buscarEstacion } from "@/lib/estaciones";
import { pestanasEstacion, rutaPagina, rutaPlaca } from "@/lib/secciones-estacion";

export const dynamic = "force-dynamic";

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

/** Título de la pestaña: «Armado · caja1 · Estaciones · setops». */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const estacion = estacionPedida((await params).id);
  return { title: estacion ? `Armado · ${estacion.nombre} · Estaciones` : "Estación no encontrada" };
}

/**
 * «Armado» de una estación, dentro de su subsección «Placa y composición»: la lista de materiales,
 * el esquema, la tabla de cables y los pasos de montaje de la caja tal como dice su
 * composición (src/lib/cableado/estacion.ts), con las cargas y los módulos que la web tenga
 * apuntados. Es para montarla o ampliarla; el esquema con el estado en vivo sigue en su
 * ficha de «Placas». Pensado también para imprimir.
 */
export default async function ArmadoEstacion({ params }: { params: Promise<{ id: string }> }) {
  const estacion = estacionPedida((await params).id);
  if (!estacion) notFound();
  const { resultado, error } = await armadoDeEstacion(estacion);
  const composicion = rutaPagina(estacion.id, "composicion");

  return (
    <>
      <Migas
        niveles={[
          { texto: "Estaciones", href: "/estaciones" },
          { texto: estacion.nombre, href: rutaPagina(estacion.id, "ahora") },
          { texto: "Placa y composición", href: composicion },
          { texto: "Armado" },
        ]}
      />
      <CabeceraSeccion
        className="cabecera-estacion"
        titulo={`Armado de ${estacion.nombre}`}
        pestanas={pestanasEstacion(estacion.id)}
        actual="composicion"
        etiqueta="Subsecciones de la estación"
      />

      <section className="no-imprimir" data-armado-estacion={estacion.nombre}>
        <p className="ayuda-seccion">
          Lo que hace falta para montar esta caja tal como dice su composición, y cómo: lista de materiales, esquema,
          cables y pasos. Para cambiar una pieza o añadir una salida, en <Link href={composicion}>Placa y composición</Link>; el
          esquema con lo que hace ahora cada salida, en <Link href={`${rutaPlaca(estacion.id)}#esquema`}>su «Placa y composición»</Link>.
        </p>
        <ul className="avisos">
          <li>{AVISO_PROPUESTA}</li>
          {resultado?.supuestos.map((s) => (
            <li key={s}>{s}</li>
          ))}
          {resultado ? avisosDe(resultado.configuracion).map((a) => <li key={a}>{a}</li>) : null}
        </ul>
      </section>

      {resultado ? (
        <>
          <div className="acciones-informe no-imprimir">
            <BotonImprimirInforme />
            <Link href={`/cableado?${parametrosDe(resultado.configuracion).toString()}`}>Probar otras piezas en el configurador</Link>
          </div>
          <div className="hoja-armado">
            <p className="titulo-impresion">Armado de {estacion.nombre}</p>
            <ResultadoArmado
              configuracion={resultado.configuracion}
              id={`armado-${estacion.id}`}
              titulo={`Esquema de conexión de ${estacion.nombre}`}
              descripcion={`La caja ${estacion.nombre} tal como dice su composición.`}
            />
          </div>
        </>
      ) : (
        <p className="ayuda-seccion" data-armado-sin-datos>
          No se ha podido leer la composición de la estación{error ? ` (${error})` : ""}: sin ella no se inventa un armado.
          Mientras tanto, el <Link href="/cableado">configurador de Cableado</Link> sirve con cualquier caja.
        </p>
      )}
    </>
  );
}
