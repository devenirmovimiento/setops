import type { Metadata } from "next";
import { ActualizarTodas } from "@/app/componentes/actualizar-todas";
import { AutoRefresco } from "@/app/componentes/auto-refresco";
import { Boton } from "@/app/componentes/boton";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { EstadoVacio, Seccion } from "@/app/componentes/compartidos";
import Link from "@/app/componentes/enlace";
import { EtiquetaEstado } from "@/app/componentes/etiqueta-estado";
import { ResultadoLote } from "@/app/componentes/resultado-lote";
import { Tabla, type ColumnaTabla } from "@/app/componentes/tabla";
import { noSeguirLote } from "@/app/estaciones/lote/acciones";
import { RUTA_LOTE } from "@/lib/acciones-lote";
import { firmwareParaTodas } from "@/lib/actualizar-todas";
import { listarEstaciones } from "@/lib/estaciones";
import { carpetaFirmware, firmwareDisponible } from "@/lib/firmware-disponible";
import { preverLote, ultimoDespliegue, type PrevisionCaja } from "@/lib/lotes";
import { conRutaBase } from "@/lib/ruta-base";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";
import { zonaHoraria } from "@/lib/zona-horaria";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "firmware") };

interface Fila extends PrevisionCaja {
  version: string | null;
  clave: boolean;
  sola: boolean;
}

/** `elegir`: con un despliegue en marcha no se prepara otro, así que no hay casillas. */
const columnas = (nueva: string | null, elegir: boolean): ColumnaTabla<Fila>[] => [
  {
    id: "elegir",
    titulo: "Elegir",
    sinEtiqueta: true,
    celda: (f) =>
      elegir && f.omitida === null ? (
        <label className="casilla-caja">
          <input type="checkbox" name="cajas" value={f.id} defaultChecked />
          <span className="solo-lector">Actualizar {f.nombre}</span>
        </label>
      ) : null,
  },
  { id: "caja", titulo: "Caja", cabeceraDeFila: true, celda: (f) => <Link href={rutaSeccion(f.id, "firmware")}>{f.nombre}</Link> },
  { id: "version", titulo: "Firmware", celda: (f) => f.version ?? "?" },
  {
    id: "nueva",
    titulo: "Versión nueva",
    celda: (f) =>
      f.omitida === null ? (
        <>
          <EtiquetaEstado tono="info" forma="●">
            {nueva ?? "?"}
          </EtiquetaEstado>{" "}
          {f.notas.map((n) => (
            <span key={n} className="meta">
              {n}
            </span>
          ))}
        </>
      ) : (
        f.omitida
      ),
  },
  { id: "clave", titulo: "Contraseña", celda: (f) => (f.clave ? "Guardada" : "Se pide al actualizar") },
  { id: "sola", titulo: "Se actualiza sola", celda: (f) => (f.sola ? "Sí" : "No") },
];

/**
 * Firmware de las cajas (`/sistema/firmware`): la versión de cada una, cuáles tienen una nueva y
 * el despliegue escalonado (src/lib/lotes.ts), con cómo va mientras ocurre.
 */
export default async function FirmwareDeLasCajas() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const estaciones = listarEstaciones();
  const disponible = firmwareDisponible();
  const lote = ultimoDespliegue();
  const enMarcha = lote !== null && !lote.terminado;
  const prevision = await preverLote({ accion: "firmware" }, estaciones);
  // La versión, después de preguntar: el sondeo puede haber visto otra.
  const alDia = new Map(listarEstaciones().map((e) => [e.id, e]));
  const filas = prevision.map((p): Fila => {
    const e = alDia.get(p.id);
    return { ...p, version: e?.version_firmware ?? null, clave: e?.tiene_clave_ota ?? false, sola: e?.ota_auto ?? false };
  });
  const pendientes = filas.filter((f) => f.omitida === null).length;
  const todas = enMarcha ? null : firmwareParaTodas();
  const ahora = new Date().getTime();
  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_SISTEMA}
        pestanas={SUBSECCIONES_SISTEMA}
        actual="firmware"
        etiqueta="Subsecciones de Sistema"
        junto={enMarcha ? <AutoRefresco segundos={3} datos={ahora} zona={zonaHoraria()} /> : undefined}
      />
      {lote ? (
        <Seccion id="despliegue-firmware" titulo={enMarcha ? "Actualización en marcha" : "Última actualización de varias cajas"}>
          <ResultadoLote lote={lote} parar={noSeguirLote} />
        </Seccion>
      ) : null}
      <Seccion id="firmware-cajas" titulo="Firmware de las cajas">
        {todas ? <ActualizarTodas nuevo={todas} /> : null}
        {estaciones.length === 0 ? (
          <EstadoVacio>Todavía no hay estaciones.</EstadoVacio>
        ) : (
          <form method="get" action={conRutaBase(RUTA_LOTE)} className="pila hueco-5" data-firmware-cajas={pendientes}>
            <input type="hidden" name="accion" value="firmware" />
            <p>
              {disponible ? (
                <>
                  La web ofrece el <strong>{disponible.version}</strong>.{" "}
                  {pendientes === 0 ? "No hay ninguna caja que actualizar." : pendientes === 1 ? "Lo puede recibir 1 caja." : `Lo pueden recibir ${pendientes} cajas.`}
                </>
              ) : carpetaFirmware() ? (
                "La carpeta del firmware no tiene ninguno que ofrecer."
              ) : (
                "La web no tiene carpeta de firmware (se define al desplegar): se sube a mano en cada caja."
              )}
            </p>
            <Tabla
              titulo="Firmware de cada caja"
              columnas={columnas(disponible?.version ?? null, !enMarcha)}
              clave={(f) => f.id}
              fila={(f) => ({ "data-firmware-caja": f.nombre, "data-pendiente": f.omitida === null ? "si" : "no" })}
              pagina={{ filas, total: filas.length, sinFiltrar: filas.length, pagina: 1, paginas: 1, porPagina: 0 }}
            />
            {pendientes > 0 && !enMarcha ? (
              <div className="fila">
                <Boton type="submit" variante="secundario" data-preparar-despliegue>
                  Actualizar solo las marcadas…
                </Boton>
                <span className="meta">Antes de empezar se ve qué cambia. Primero va una; si arranca bien, las demás.</span>
              </div>
            ) : null}
          </form>
        )}
      </Seccion>
    </>
  );
}
