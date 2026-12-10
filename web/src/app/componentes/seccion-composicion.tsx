// La composición en «Placa y composición» de una estación: el formulario para cambiar qué
// lleva cada salida y cada sensor —su pieza del catálogo, su conmutador, su polaridad y, con
// `composicion_pines` y `salidas_extra`, sus pines y las salidas añadidas— (capacidad
// `composicion`; sin ella, lo dice). Lo que lleva ahora la caja lo enseñan las tablas
// «Salidas» y «Sensores» de la misma subsección (src/app/placas/piezas.tsx). Y el historial
// de cambios, con el enlace a probar cada salida cambiada.

import Link from "./enlace";
import { CAPACIDADES, type ComposicionEstacion, type FichaPlaca } from "@/lib/api-estacion/tipos";
import { describirDiferencia, nombreElemento, type CambioRegistrado, type PiezaMontada } from "@/lib/composicion";
import { alcanceDe } from "@/lib/composicion-formulario";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { anclaSalida } from "@/lib/menu-salida";
import { enlaceCon } from "@/lib/vista";
import { Ayuda, NoDisponible, Seccion, EstadoVacio } from "./compartidos";
import { FormularioComposicion } from "./formulario-composicion";
import { formatoFecha } from "@/lib/fechas";

export function SeccionComposicion({
  estacion,
  composicion,
  error,
  ficha,
  piezas,
  potenciaVentilador,
  depositoSensor,
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api">;
  /** `GET /api/composicion`, con la capacidad y la estación respondiendo. */
  composicion?: ComposicionEstacion;
  /** Por qué no se ha podido leer, si es el caso. */
  error?: string | null;
  /** La ficha de la placa (la última buena), para los pines libres. */
  ficha?: FichaPlaca | null;
  piezas: PiezaMontada[];
  potenciaVentilador?: number;
  /** El ajuste `deposito_sensor`, si se ha leído: una bomba de rellenado lo exige. */
  depositoSensor?: boolean;
}) {
  const incompatible = avisoIncompatible(estacion);
  const conComposicion = tieneCapacidad(estacion, CAPACIDADES.composicion);
  let formulario = null;
  if (incompatible) {
    formulario = <NoDisponible>No se puede cambiar la composición de esta estación desde la web: {incompatible}.</NoDisponible>;
  } else if (!conComposicion) {
    formulario = (
      <NoDisponible data-sin-capacidad="composicion">
        El firmware de esta estación no dice qué conmuta cada salida ni deja cambiar sus pines (capacidad{" "}
        <code>composicion</code>): lo de arriba es lo que cuenta su ficha. Actualízalo (0.21.0 o posterior) para
        declararlo desde aquí.
      </NoDisponible>
    );
  } else if (!composicion) {
    formulario = (
      <NoDisponible data-sin-composicion>
        No se ha podido leer la composición de esta estación{error ? `: ${error}` : ""}. Cuando responda podrás
        cambiarla aquí.
      </NoDisponible>
    );
  } else {
    formulario = (
      <FormularioComposicion
        estacionId={estacion.id}
        composicion={composicion}
        piezas={piezas}
        alcance={alcanceDe(estacion.capacidades, composicion, depositoSensor)}
        rutaInstalacion={`${rutaSeccion(estacion.id, "instalacion")}#instalacion`}
        libres={ficha?.pines?.libres_salida ?? null}
        {...(potenciaVentilador !== undefined ? { potenciaVentilador } : {})}
      />
    );
  }
  return (
    <Seccion
      id="piezas"
      titulo="Cambiar la composición"
      ayuda={
        <Ayuda>
          Qué lleva cada salida (su carga, qué la conmuta, su pin y su polaridad) y los sensores. La placa guarda lo que
          decide el control; la web, la pieza del catálogo y el modelo. Para armarla, el{" "}
          <a href="#esquema">esquema de conexión</a>.
        </Ayuda>
      }
    >
      {formulario}
    </Seccion>
  );
}

const fecha = (zona: string) => formatoFecha("fechaHora", zona);

/** Historial de cambios de la composición, con el enlace a probar cada salida cambiada. */
export function SeccionCambiosComposicion({
  estacionId,
  cambios,
  zona,
  conPrueba,
}: {
  estacionId: number;
  cambios: CambioRegistrado[];
  zona: string;
  /** El firmware admite la prueba de salidas. */
  conPrueba: boolean;
}) {
  const formato = fecha(zona);
  return (
    <Seccion id="cambios" titulo="Cambios">
      {cambios.length === 0 ? (
        <EstadoVacio>Todavía no hay cambios apuntados: salen aquí los que se hagan desde la web y los que se vean en la placa.</EstadoVacio>
      ) : (
        <ul className="lista-cambios-composicion" data-cambios-composicion>
          {cambios.map((c) => {
            const salida = c.despues !== null && "funcion" in c.despues;
            return (
              <li key={c.id} data-cambio={c.elemento} data-origen={c.origen} data-probado={c.probado_en ? "si" : "no"}>
                <time dateTime={new Date(c.ts * 1000).toISOString()}>{formato.format(new Date(c.ts * 1000))}</time>{" "}
                {describirDiferencia(c)}
                <span className="meta"> · {c.origen === "web" ? "desde la web" : "visto en la placa"}</span>
                {salida ? (
                  c.probado_en ? (
                    <span className="meta"> · probada el {formato.format(new Date(c.probado_en * 1000))}</span>
                  ) : conPrueba ? (
                    <>
                      {" "}
                      ·{" "}
                      <Link href={enlaceCon(rutaSeccion(estacionId, "salidas"), {}, anclaSalida(c.elemento))} data-probar-salida={c.elemento}>
                        Probar {nombreElemento(c.elemento)}
                      </Link>
                    </>
                  ) : (
                    <span className="meta"> · sin probar</span>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Seccion>
  );
}
