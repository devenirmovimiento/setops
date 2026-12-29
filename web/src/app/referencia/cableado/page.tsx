import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import { redirect } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { rutaPlaca } from "@/lib/secciones-estacion";
import { BotonImprimirInforme } from "@/app/componentes/boton-imprimir-informe";
import { VARIANTES, datosVariante } from "@/lib/cableado/datos";
import { NOTA_SERIGRAFIA } from "@/lib/cableado/svg";
import { AVISO_PROPUESTA } from "@/lib/cableado/tabla";
import { aplicarAccion, leerConfigurador, parametrosDe, type Parametros } from "@/lib/cableado/configurador";
import { armadoDeEstacion } from "@/lib/cableado/estacion";
import { buscarEstacion, listarEstaciones } from "@/lib/estaciones";
import { SUBSECCIONES_REFERENCIA, tituloSubseccion, TITULO_REFERENCIA } from "@/lib/secciones-web";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { ResultadoArmado } from "./armado";
import { FormularioConfigurador } from "./formulario";
import { Seccion } from "@/app/componentes/compartidos";
import { cargarVista } from "@/lib/vista-activa";
import { Boton } from "@/app/componentes/boton";
import { Aviso, ListaAvisos } from "@/app/componentes/aviso";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";
import { conRutaBase } from "@/lib/ruta-base";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "cableado") };

/** Dónde se lee `docs/hardware.md`: la web no lleva dentro la documentación del repositorio. */
const URL_HARDWARE = "https://github.com/devenirmovimiento/setops/blob/main/docs/hardware.md";

/** El enlace de un preajuste: la base es la página sin parámetros. */
const hrefPreajuste = (id: string) => (id === "base" ? "/referencia/cableado" : `/referencia/cableado?preajuste=${id}`);

/**
 * Configurador de una caja: se eligen sus piezas (salidas con su carga, su conmutador y su
 * GPIO; sensores opcionales) y salen la lista de materiales, el esquema, la tabla de cables
 * y los pasos de montaje, todo de `src/lib/cableado/`. El estado va en la URL (formulario GET,
 * `src/lib/cableado/configurador.ts`); los preajustes son las variantes de `docs/esquemas/`
 * (`?preajuste=`, y `?variante=` de antes). «Partir de mi estación» (`?estacion=<id>`) lleva
 * a la URL la composición de una estación dada de alta. El de cada estación tal como está
 * montada, con su estado en vivo, está en su «Placa y composición» (`/estaciones/<id>/composicion#esquema`).
 */
export default async function Cableado({ searchParams }: { searchParams: Promise<Parametros> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const estaciones = listarEstaciones();

  // «Partir de mi estación»: su composición, a la URL.
  const pedida = typeof parametros.estacion === "string" && /^\d+$/.test(parametros.estacion) ? buscarEstacion(Number(parametros.estacion)) : null;
  let errorEstacion: string | null = null;
  if (pedida) {
    const { resultado, error } = await armadoDeEstacion(pedida);
    if (resultado) redirect(`/referencia/cableado?${parametrosDe(resultado.configuracion).toString()}`);
    errorEstacion = `No se ha podido leer la composición de «${pedida.nombre}»${error ? ` (${error})` : ""}: sin ella no se puede partir de esa estación. Su ficha, en Placas, enseña lo último que se supo.`;
  } else if (parametros.estacion !== undefined) {
    errorEstacion = "Esa estación no existe.";
  }

  const estado = leerConfigurador(parametros);
  // Añadir o quitar una salida: se aplica y se vuelve a la URL limpia.
  const tras = aplicarAccion(estado.configuracion, parametros);
  if (tras) redirect(`/referencia/cableado?${parametrosDe(tras).toString()}`);

  const { configuracion, errores, avisos, preajuste } = estado;
  const titulo = preajuste ? `Esquema de conexión: ${datosVariante(preajuste).titulo}` : "Esquema de conexión de la caja elegida";

  const cabecera = ayudaDePagina({
    titulo: "El configurador",
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Elige las piezas que tienes (qué enciende cada salida, con qué se conmuta y en qué GPIO) y sale la lista de
        materiales, el esquema, la tabla de cables y los pasos de montaje. {NOTA_SERIGRAFIA}
      </p>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        titulo={TITULO_REFERENCIA}
        pestanas={SUBSECCIONES_REFERENCIA}
        actual="cableado"
        etiqueta="Subsecciones de Referencia"
      />

      <Seccion id="intro" className="no-imprimir" titulo="Sobre el configurador" tituloSoloLector ayuda={cabecera.ayuda}>
        <ListaAvisos>
          <Aviso como="li" tono="aviso">
            {AVISO_PROPUESTA}
          </Aviso>
        </ListaAvisos>
        {estaciones.length > 0 ? (
          <p className="ayuda-seccion" data-ayuda-seccion data-esquemas-de-estaciones>
            El esquema de cada estación tal como está montada, con sus pines, su polaridad y lo que hace ahora, está en su
            ficha:{" "}
            {estaciones.map((e, i) => (
              <span key={e.id}>
                {i > 0 ? ", " : ""}
                <Link href={`${rutaPlaca(e.id)}#esquema`}>{e.nombre}</Link>
              </span>
            ))}
            .
          </p>
        ) : null}
      </Seccion>

      <Seccion id="preajustes" className="cableado no-imprimir" aria-labelledby="titulo-preajustes" titulo="Partir de un preajuste" idTitulo="titulo-preajustes">
        <SelectorSegmentado etiqueta="Preajustes" actual={preajuste} opciones={VARIANTES.map((v) => ({ id: v.id, texto: v.nombre, href: hrefPreajuste(v.id) }))} />
        {preajuste ? <p className="ayuda-seccion" data-ayuda-seccion>{datosVariante(preajuste).descripcion}</p> : null}
        {estaciones.length > 0 ? (
          <form method="get" action={conRutaBase("/referencia/cableado")} className="fila partir-de-estacion" data-partir-de-estacion>
            <label htmlFor="cfg-estacion">Estación</label>
            <select id="cfg-estacion" name="estacion" defaultValue={pedida ? String(pedida.id) : String(estaciones[0].id)}>
              {estaciones.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
            <Boton type="submit" variante="secundario">
              Partir de mi estación
            </Boton>
          </form>
        ) : null}
        {errorEstacion ? (
          <p className="error" role="alert" data-error-estacion>
            {errorEstacion}
          </p>
        ) : null}
      </Seccion>

      <Seccion id="piezas" className="cableado no-imprimir" aria-labelledby="titulo-piezas" titulo="Piezas de la caja" idTitulo="titulo-piezas">
        {errores.length > 0 ? (
          <Aviso tono="peligro" role="alert" titulo="Así no se puede montar:" data-errores-configurador>
            <ul>
              {errores.map((e, i) => (
                <li key={i}>
                  <a href={`#cfg-${e.campo}`}>{e.mensaje}</a>
                </li>
              ))}
            </ul>
          </Aviso>
        ) : null}
        {avisos.length > 0 ? (
          <ListaAvisos data-avisos-configurador>
            {avisos.map((a) => (
              <Aviso key={a} como="li" tono="aviso">
                {a}
              </Aviso>
            ))}
          </ListaAvisos>
        ) : null}
        <FormularioConfigurador configuracion={configuracion} errores={errores} />
      </Seccion>

      {errores.length === 0 ? (
        <>
          <div className="acciones-informe no-imprimir">
            <BotonImprimirInforme />
            <p className="ayuda-seccion" data-ayuda-seccion>
              Para tenerlo junto a la caja: imprime la página (sin el formulario) o guárdala como PDF desde el menú del navegador.
            </p>
          </div>
          <div className="hoja-armado hoja-impresion">
            <p className="titulo-impresion">Armado de una caja de setops</p>
            <ResultadoArmado
              configuracion={configuracion}
              id={preajuste ? `esquema-${preajuste}` : "esquema-configurado"}
              titulo={titulo}
              descripcion={preajuste ? datosVariante(preajuste).descripcion : "La caja con las piezas elegidas en el formulario."}
            />
          </div>
        </>
      ) : (
        <p className="ayuda-seccion" data-ayuda-seccion>Corrige lo de arriba para ver la lista de materiales, el esquema y los pasos.</p>
      )}

      <Seccion id="antes" className="no-imprimir" titulo="Antes de cablear" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          Qué MOSFET sirve, las protecciones (diodo, fusible, condensador), cómo alimentar el ESP32 y el presupuesto de
          corriente están en <a href={URL_HARDWARE}>docs/hardware.md</a>, «Etapa de potencia y alimentación». Los
          preajustes, como archivos SVG, están en <code>docs/esquemas/</code> del repositorio.
        </p>} />
    </>
  );
}
