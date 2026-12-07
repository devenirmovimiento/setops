// Subsección «Composición» de una estación: qué salidas y sensores lleva, con su pieza del
// catálogo, su función, su pin, qué la conmuta y su polaridad, y el formulario para cambiarlo
// (capacidad `composicion`; pines y salidas añadidas con `composicion_pines` y
// `salidas_extra`). Sin la capacidad, solo lectura con lo que diga la ficha de la placa o el
// estado. Y el historial de cambios, con el enlace a probar cada salida cambiada.

import Link from "./enlace";
import { NOMBRES_CONMUTADOR, modeloDeEstacion } from "@/lib/api-estacion/composicion";
import { salidasDe } from "@/lib/api-estacion/salidas";
import {
  CAPACIDADES,
  NOMBRES_FUNCION,
  esIdFijo,
  type ComposicionEstacion,
  type Conmutador,
  type EstadoEstacion,
  type FichaPlaca,
  type FuncionConocida,
} from "@/lib/api-estacion/tipos";
import { piezaCatalogo, sensoresDe, textoConsumo } from "@/lib/componentes/catalogo";
import {
  describirDiferencia,
  nombreElemento,
  piezasPorElemento,
  type CambioRegistrado,
  type PiezaMontada,
} from "@/lib/composicion";
import { alcanceDe } from "@/lib/composicion-formulario";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { Ayuda, NoDisponible, Seccion, Vacio } from "./compartidos";
import { FormularioComposicion } from "./formulario-composicion";

/** Una fila de la tabla: lo que se sabe de una salida, salga de donde salga. */
interface FilaSalida {
  id: string;
  nombre: string;
  funcion: string | null;
  pin: number | null;
  pinPulso: number | null;
  conmutador: Conmutador | null;
  activoBajo: boolean | null;
  instalada: boolean;
  fija: boolean;
}

/** Las filas: de la composición, si la hay; si no, de la ficha de la placa y del estado. */
export function filasSalidas(
  composicion: ComposicionEstacion | null | undefined,
  ficha: FichaPlaca | null | undefined,
  estado: Pick<EstadoEstacion, "actuadores"> | null | undefined,
): FilaSalida[] {
  if (composicion) {
    return modeloDeEstacion(composicion).salidas.map((s) => ({
      id: s.id,
      nombre: nombreElemento(s.id),
      funcion: s.funcion,
      pin: s.pin,
      pinPulso: s.pinPulso,
      conmutador: s.conmutador,
      activoBajo: s.activoBajo,
      instalada: composicion.salidas[s.id].instalada,
      fija: esIdFijo(s.id),
    }));
  }
  const conFicha = ficha ? { salidas: Object.fromEntries(Object.entries(ficha.salidas).map(([id, s]) => [id, { ...s, instalada: s.instalado }])) } : null;
  return salidasDe(estado, conFicha as Pick<ComposicionEstacion, "salidas"> | null).map((s) => {
    const deFicha = ficha?.salidas[s.id];
    const deEstado = estado?.actuadores[s.id]?.salida;
    return {
      id: s.id,
      nombre: s.nombre,
      funcion: s.funcion,
      pin: deFicha?.pin ?? deEstado?.pin ?? null,
      pinPulso: null,
      conmutador: deFicha?.conmutador ?? null,
      activoBajo: deFicha?.activo_bajo ?? deEstado?.activo_bajo ?? null,
      instalada: s.instalada,
      fija: s.fija,
    };
  });
}

function textoFuncion(f: string | null): string {
  return f ? (NOMBRES_FUNCION[f as FuncionConocida] ?? f) : "—";
}

function TablaPiezas({
  filas,
  piezas,
  composicion,
  ficha,
}: {
  filas: FilaSalida[];
  piezas: readonly PiezaMontada[];
  composicion: ComposicionEstacion | null | undefined;
  ficha: FichaPlaca | null | undefined;
}) {
  const de = piezasPorElemento(piezas);
  const pieza = (elemento: string, rol: "carga" | "conmutador" | "sensor") => {
    const p = de.get(elemento)?.[rol];
    if (!p) return null;
    const nombre = p.pieza ? (piezaCatalogo(p.pieza)?.nombre ?? p.pieza) : null;
    return [nombre, p.modelo].filter(Boolean).join(" · ") || null;
  };
  const pinSensor = (id: "deposito" | "sustrato") => composicion?.sensores?.[id].pin ?? ficha?.sensores[id].pin ?? null;
  const sda = composicion?.i2c?.sda ?? ficha?.i2c.sda ?? null;
  const scl = composicion?.i2c?.scl ?? ficha?.i2c.scl ?? null;
  const sensores = [
    { id: "sht45", texto: `I²C 0x44 (SDA ${sda ?? "?"}, SCL ${scl ?? "?"})`, instalado: true },
    { id: "scd40", texto: `I²C 0x62 (SDA ${sda ?? "?"}, SCL ${scl ?? "?"})`, instalado: true },
    { id: "deposito", texto: pinSensor("deposito") === null ? "—" : `GPIO ${pinSensor("deposito")}`, instalado: ficha?.sensores.deposito.instalado },
    { id: "sustrato", texto: pinSensor("sustrato") === null ? "—" : `GPIO ${pinSensor("sustrato")}`, instalado: ficha?.sensores.sustrato.instalado },
  ];
  return (
    <div className="tabla-desplazable tabla-composicion">
      <table data-tabla-composicion>
        <caption>Salidas de la placa y lo que lleva cada una</caption>
        <thead>
          <tr>
            <th scope="col">Salida</th>
            <th scope="col">Función</th>
            <th scope="col">Pieza</th>
            <th scope="col">Pin</th>
            <th scope="col">Conmutador</th>
            <th scope="col">Polaridad</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id} data-fila-salida={f.id} data-instalada={f.instalada ? "si" : "no"}>
              <th scope="row">
                {f.nombre}
                {f.instalada ? "" : " (sin instalar)"}
                {f.fija ? "" : <span className="meta"> · añadida</span>}
              </th>
              <td>{textoFuncion(f.funcion)}</td>
              <td>{pieza(f.id, "carga") ?? "—"}</td>
              <td>
                {f.pin === null ? "—" : `GPIO ${f.pin}`}
                {f.pinPulso !== null ? `, pulso en GPIO ${f.pinPulso}` : ""}
              </td>
              <td>{pieza(f.id, "conmutador") ?? (f.conmutador ? NOMBRES_CONMUTADOR[f.conmutador] : "—")}</td>
              <td>{f.activoBajo === null ? "—" : f.activoBajo ? "activa a nivel bajo" : "activa a nivel alto"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table data-tabla-sensores>
        <caption>Sensores</caption>
        <thead>
          <tr>
            <th scope="col">Sensor</th>
            <th scope="col">Pieza</th>
            <th scope="col">Conexión</th>
          </tr>
        </thead>
        <tbody>
          {sensores.map((s) => {
            const catalogo = sensoresDe(s.id)[0];
            return (
              <tr key={s.id} data-fila-sensor={s.id}>
                <th scope="row">
                  {nombreElemento(s.id)}
                  {s.instalado === false ? " (no instalado)" : ""}
                </th>
                <td>{pieza(s.id, "sensor") ?? (catalogo ? `${catalogo.nombre} (${textoConsumo(catalogo)})` : "—")}</td>
                <td>{s.texto}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function SeccionComposicion({
  estacion,
  composicion,
  error,
  ficha,
  estado,
  piezas,
  potenciaVentilador,
  depositoSensor,
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api">;
  /** `GET /api/composicion`, con la capacidad y la estación respondiendo. */
  composicion?: ComposicionEstacion;
  /** Por qué no se ha podido leer, si es el caso. */
  error?: string | null;
  /** La ficha de la placa (la última buena), para los pines libres y la lectura sin composición. */
  ficha?: FichaPlaca | null;
  estado?: EstadoEstacion | null;
  piezas: PiezaMontada[];
  potenciaVentilador?: number;
  /** El ajuste `deposito_sensor`, si se ha leído: una bomba de rellenado lo exige. */
  depositoSensor?: boolean;
}) {
  const incompatible = avisoIncompatible(estacion);
  const conComposicion = tieneCapacidad(estacion, CAPACIDADES.composicion);
  const filas = filasSalidas(composicion, ficha, estado);
  let formulario = null;
  if (incompatible) {
    formulario = <NoDisponible>No se puede cambiar la composición de esta estación desde la web: {incompatible}.</NoDisponible>;
  } else if (!conComposicion) {
    formulario = (
      <NoDisponible data-sin-capacidad="composicion">
        El firmware de esta estación no dice qué conmuta cada salida ni deja cambiar sus pines (capacidad{" "}
        <code>composicion</code>): esto es lo que cuenta su ficha. Actualízalo (0.21.0 o posterior) para declararlo
        desde aquí.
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
      titulo="Salidas y sensores"
      ayuda={
        <Ayuda>
          Lo que lleva la caja: cada salida con su carga, qué la conmuta, su pin y su polaridad, y los sensores. La
          placa guarda lo que decide el control; la web, la pieza del catálogo y el modelo. Para armarla, el{" "}
          <Link href={`/placas/${estacion.id}#esquema`}>esquema de la placa</Link>.
        </Ayuda>
      }
    >
      <TablaPiezas filas={filas} piezas={piezas} composicion={composicion} ficha={ficha} />
      {formulario}
    </Seccion>
  );
}

const fecha = (zona: string) => new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });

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
        <Vacio>Todavía no hay cambios apuntados: salen aquí los que se hagan desde la web y los que se vean en la placa.</Vacio>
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
                      <Link href={enlaceCon(rutaSeccion(estacionId, "prueba"), {}, `prueba-${c.elemento}`)} data-probar-salida={c.elemento}>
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
