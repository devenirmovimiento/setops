import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { BotonImprimirInforme } from "@/app/componentes/boton-imprimir-informe";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { ResultadoArmado } from "@/app/referencia/cableado/armado";
import { avisosDe, parametrosDe } from "@/lib/cableado/configurador";
import { armadoDeEstacion } from "@/lib/cableado/estacion";
import { AVISO_PROPUESTA } from "@/lib/cableado/tabla";
import { buscarEstacion } from "@/lib/estaciones";
import { pestanasEstacion, rutaPagina, rutaPlaca } from "@/lib/secciones-estacion";
import { cargarVista } from "@/lib/vista-activa";
import { Aviso, ListaAvisos } from "@/app/componentes/aviso";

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
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const estacion = estacionPedida((await params).id);
  if (!estacion) notFound();
  const { resultado, error } = await armadoDeEstacion(estacion);
  const composicion = rutaPagina(estacion.id, "composicion");

  return (
    <>
      <CabeceraSeccion
        className="cabecera-estacion"
        titulo={`Armado de ${estacion.nombre}`}
        pestanas={pestanasEstacion(estacion.id)}
        actual="composicion"
        etiqueta="Subsecciones de la estación"
      />

      <section className="no-imprimir" data-armado-estacion={estacion.nombre}>
        <p className="ayuda-seccion" data-ayuda-seccion>
          Lo que hace falta para montar esta caja tal como dice su composición, y cómo: lista de materiales, esquema,
          cables y pasos. Para cambiar una pieza o añadir una salida, en <Link href={composicion}>Placa y composición</Link>; el
          esquema con lo que hace ahora cada salida, en <Link href={`${rutaPlaca(estacion.id)}#esquema`}>su «Placa y composición»</Link>.
        </p>
        <ListaAvisos>
          <Aviso como="li" tono="aviso">
            {AVISO_PROPUESTA}
          </Aviso>
          {resultado?.supuestos.map((s) => (
            <Aviso key={s} como="li" tono="aviso">
              {s}
            </Aviso>
          ))}
          {resultado
            ? avisosDe(resultado.configuracion).map((a) => (
                <Aviso key={a} como="li" tono="aviso">
                  {a}
                </Aviso>
              ))
            : null}
        </ListaAvisos>
      </section>

      {resultado ? (
        <>
          <div className="acciones-informe no-imprimir">
            <BotonImprimirInforme />
            <Link href={`/referencia/cableado?${parametrosDe(resultado.configuracion).toString()}`}>Probar otras piezas en el configurador</Link>
          </div>
          <div className="hoja-armado hoja-impresion">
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
        <p className="ayuda-seccion" data-ayuda-seccion data-armado-sin-datos>
          No se ha podido leer la composición de la estación{error ? ` (${error})` : ""}: sin ella no se inventa un armado.
          Mientras tanto, el <Link href="/referencia/cableado">configurador de Cableado</Link> sirve con cualquier caja.
        </p>
      )}
    </>
  );
}
