import type { Metadata } from "next";
import { Aviso } from "@/app/componentes/aviso";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Campo } from "@/app/componentes/campo";
import { Seccion } from "@/app/componentes/compartidos";
import { CopiarOrdenes } from "@/app/componentes/copiar-ordenes";
import { listarEstaciones } from "@/lib/estaciones";
import { formatearDia } from "@/lib/fechas";
import { CORREO_ERRORES, LARGO_COMENTARIO, componerRegistro, redesDeLasCajas, type PeticionRegistro, type Registro } from "@/lib/registro-errores";
import { conRutaBase } from "@/lib/ruta-base";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";

// El registro se compone con lo que hay en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "errores") };

/**
 * Registro de errores: se elige caja y periodo, se ve el texto exacto y se envía desde el
 * correo de la persona. La web no envía nada. Funciona sin JavaScript: el formulario es un GET.
 */
export default async function RegistroErrores({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const q = (await searchParams) ?? {};
  const uno = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : null);
  const peticion: PeticionRegistro = { estacion: uno("estacion"), desde: uno("desde"), hasta: uno("hasta"), comentario: uno("comentario") };
  let registro: Registro | null = null;
  let error: string | null = null;
  try {
    registro = componerRegistro(peticion, { redes: await redesDeLasCajas() });
  } catch (e) {
    error = (e as Error).message;
  }
  const descarga = registro
    ? `/sistema/errores/descargar?${new URLSearchParams({
        estacion: registro.estacion ? String(registro.estacion.id) : "",
        desde: registro.rango.desde,
        hasta: registro.rango.hasta,
        comentario: registro.comentario,
      })}`
    : "";

  return (
    <>
      <CabeceraSeccion titulo={TITULO_SISTEMA} pestanas={SUBSECCIONES_SISTEMA} actual="errores" etiqueta="Subsecciones de Sistema" />
      <Seccion
        id="elegir"
        titulo="Registro de errores"
        ayuda={
          <p className="ayuda-seccion" data-ayuda-seccion>
            ¿Algo no va bien? Junta aquí los fallos, las alertas y los reinicios de unos días y envíalos por correo a quien hace
            setops. La web no envía nada por su cuenta: lo mandas tú, y antes ves el texto exacto.
          </p>
        }
      >
        <form action={conRutaBase("/sistema/errores")} className="pila" data-formulario-errores>
          <div className="campos">
            <Campo etiqueta="Caja">
              <select name="estacion" defaultValue={peticion.estacion ?? ""}>
                <option value="">Todas</option>
                {listarEstaciones().map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Desde">
              <input type="date" name="desde" defaultValue={registro?.rango.desde ?? peticion.desde ?? ""} />
            </Campo>
            <Campo etiqueta="Hasta">
              <input type="date" name="hasta" defaultValue={registro?.rango.hasta ?? peticion.hasta ?? ""} />
            </Campo>
          </div>
          <Campo etiqueta="¿Qué ha pasado?" ayuda="Opcional: qué hacías y qué esperabas que pasara.">
            <textarea name="comentario" rows={3} maxLength={LARGO_COMENTARIO} defaultValue={peticion.comentario ?? ""} />
          </Campo>
          <div>
            <Boton type="submit">Preparar el registro</Boton>
          </div>
        </form>
        {error ? (
          <Aviso tono="peligro" como="p">
            {error}
          </Aviso>
        ) : null}
      </Seccion>

      {registro ? (
        <Seccion id="enviar" titulo="Enviar" data-problemas={registro.problemas}>
          <div className="pila hueco-4">
          <p>
            {registro.problemas === 0 ? "No hay ningún error apuntado en" : `${registro.problemas.toLocaleString("es-ES")} ${registro.problemas === 1 ? "problema apuntado" : "problemas apuntados"} en`}{" "}
            {registro.estacion ? `«${registro.estacion.nombre}»` : "todas las cajas"} y en la web, del {formatearDia(registro.rango.desde, "fecha")} al{" "}
            {formatearDia(registro.rango.hasta, "fecha")}.
          </p>
          <ol className="lista-marcada">
            <li>Descarga el registro completo.</li>
            <li>
              Abre el correo, que ya lleva el resumen, adjunta el archivo y envíalo a <strong>{CORREO_ERRORES}</strong>.
            </li>
          </ol>
          <div className="fila">
            <BotonEnlace nativo href={descarga} download={registro.archivo} variante="secundario" data-descargar-errores>
              Descargar el registro
            </BotonEnlace>
            <BotonEnlace nativo href={registro.correo} target="_top" data-correo-errores>
              Abrir el correo
            </BotonEnlace>
          </div>
          <p className="meta">
            Si no se abre tu programa de correo, copia el texto y pégalo en un correo nuevo. Van tapadas las IP, las MAC, las
            direcciones y las contraseñas; los nombres de tus cajas sí salen.
          </p>
          <CopiarOrdenes ordenes={registro.texto} etiqueta="El registro que se envía" conTope />
          </div>
        </Seccion>
      ) : null}
    </>
  );
}
