// Sección «Mantenimiento» del panel de una estación (subsección «Mantenimiento»): una tarjeta
// por tarea, de la más urgente a la que menos, con lo que falta, una barra del uso hasta el
// recordatorio (`BarraProgreso`: lejos, «pronto» desde el 80 % y «toca ya», estos dos en ámbar),
// el uso desde la
// última vez y «Hecho hoy». Y los avisos
// de lo vencido, que salen arriba en los dos modos.

import { tituloAlerta } from "@/lib/titulo-alerta";
import Link from "./enlace";
import { ofreceRelleno, textoUso, textosVencido, vencidosSinPosponer, type EstadoMantenimiento, type TipoMantenimiento } from "@/lib/mantenimiento";
import { ETIQUETA_AGUA_POCAS_SALES } from "@/lib/agua-pocas-sales";
import { REPUESTO_DE_MANTENIMIENTO, listarInsumos } from "@/lib/inventario";
import { enlaceTarea, tareasDeMantenimiento } from "@/lib/tareas";
import { crearTareaMantenimiento } from "../estaciones/[id]/acciones-mantenimiento";
import { FormularioAguaPocasSales, FormularioDeposito, FormularioHechoHoy } from "./formularios-mantenimiento";
import { Plegable } from "./plegable";
import { Ayuda, Seccion } from "./compartidos";
import { Boton } from "./boton";
import { Aviso, ListaAvisos } from "./aviso";
import { Tarjeta } from "./tarjeta";
import { BarraProgreso, porcentajeDe } from "./barra-progreso";
import { formatearFecha, formatoFecha } from "@/lib/fechas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { apuntarMantenimiento } from "../actividad/alertas/acciones";

/**
 * La tarea de un aviso vencido: «Crear tarea» si aún no la hay, o el enlace a la que ya está
 * pendiente (una por aviso).
 */
export function TareaDelAviso({ estacionId, tipo, tareaId }: { estacionId: number; tipo: TipoMantenimiento; tareaId?: number }) {
  if (tareaId !== undefined) {
    return (
      <Link href={enlaceTarea(tareaId)} className="enlace-panel" data-tarea-del-aviso={tareaId}>
        Ver su tarea
      </Link>
    );
  }
  return (
    <form action={crearTareaMantenimiento} className="tarea-del-aviso" data-crear-tarea={tipo}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="tipo" value={tipo} />
      <Boton type="submit" variante="discreto" tamano="pequeno">
        Crear tarea
      </Boton>
    </form>
  );
}

function fecha(ts_s: number, zona: string): string {
  return formatoFecha("fecha", zona).format(new Date(ts_s * 1000));
}

/** «a las 500 h» o «a los 30 días»: la clase de horas ya la dice el uso de la misma frase. */
function umbralCorto(valor: number, unidad: EstadoMantenimiento["unidad"], conArticulo = true): string {
  const texto = unidad === "dias" ? textoUso(valor, unidad) : textoUso(valor, unidad).replace(/ de \S+$/, "");
  return conArticulo ? `${unidad === "dias" ? "a los" : "a las"} ${texto}` : texto;
}

/** Dónde va cada mantenimiento respecto a su recordatorio. `null` sin recordatorio. */
export interface AvanceMantenimiento {
  /** Uso sobre el umbral, de 0 a 100 (100 si ya ha vencido). */
  porcentaje: number;
  /** Lejos del aviso, cerca (desde el 80 %) o vencido. */
  estado: "lejos" | "cerca" | "vencido";
}

/** Desde qué porcentaje del umbral un mantenimiento está «cerca» (sale «pronto»). */
export const CERCA_DESDE_PCT = 80;

export function avanceMantenimiento(e: EstadoMantenimiento): AvanceMantenimiento | null {
  if (e.umbral === null) return null;
  if (e.vencido) return { porcentaje: 100, estado: "vencido" };
  const porcentaje = porcentajeDe(e.uso, e.umbral);
  return { porcentaje, estado: porcentaje >= CERCA_DESDE_PCT ? "cerca" : "lejos" };
}

/**
 * Las tarjetas en el orden en que piden atención: lo vencido primero, luego de más a menos
 * avanzado, y al final lo que no tiene recordatorio. A igualdad, el orden de siempre.
 */
export function ordenarMantenimientos(estado: EstadoMantenimiento[]): EstadoMantenimiento[] {
  const peso = (e: EstadoMantenimiento) => {
    const a = avanceMantenimiento(e);
    return a === null ? -1 : a.estado === "vencido" ? 1_000 : a.porcentaje;
  };
  return estado
    .map((e, i) => ({ e, i, p: peso(e) }))
    .sort((x, y) => y.p - x.p || x.i - y.i)
    .map(({ e }) => e);
}

const TEXTO_BARRA: Record<AvanceMantenimiento["estado"], (pct: number) => { texto: string; valor: string }> = {
  lejos: (pct) => ({ texto: `${pct} %`, valor: `${pct} %` }),
  cerca: (pct) => ({ texto: `${pct} % · pronto`, valor: `${pct} %, pronto` }),
  vencido: () => ({ texto: "toca ya", valor: "100 %, toca ya" }),
};

/** La barra del uso hasta el recordatorio; sin recordatorio, nada. */
function BarraMantenimiento({ e }: { e: EstadoMantenimiento }) {
  const avance = avanceMantenimiento(e);
  if (avance === null) return null;
  const { texto, valor } = TEXTO_BARRA[avance.estado](avance.porcentaje);
  return (
    <BarraProgreso
      porcentaje={avance.porcentaje}
      etiqueta={`${e.nombre}: uso hasta el aviso`}
      texto={texto}
      textoValor={valor}
      // Lo vencido, en el tono de su alerta (gravedad «aviso») y del borde de su tarjeta: lo
      // distingue de lo cercano que va lleno y que dice «toca ya».
      tono={avance.estado === "lejos" ? "normal" : "aviso"}
    />
  );
}

/** Lo que la barra no dice: cuánto falta («Faltan 481 h»), o que toca ya y cuánto se ha pasado. */
function Falta({ e }: { e: EstadoMantenimiento }) {
  if (e.umbral === null) {
    return <>{e.tipo === "deposito" ? "Sin recordatorio: define abajo lo que aguanta el depósito." : "Sin recordatorio."}</>;
  }
  if (e.vencido) {
    const pasado = e.falta !== null && e.falta < 0 ? -e.falta : 0;
    const textoPasado = pasado > 0 && !(e.unidad === "dias" && Math.floor(pasado) === 0) ? umbralCorto(pasado, e.unidad, false) : null;
    return (
      <>
        <strong>Toca ya</strong>
        {textoPasado ? ` · ${textoPasado} de más` : null}
      </>
    );
  }
  // En días, lo que falta se redondea hacia arriba: con medio día por delante no faltan «0 días».
  const falta = e.unidad === "dias" ? Math.ceil(e.falta!) : e.falta!;
  return (
    <>
      {falta === 1 && e.unidad === "dias" ? "Falta" : "Faltan"} {umbralCorto(falta, e.unidad, false)}
    </>
  );
}

/** «mar, 22 dic, 08:00»: hasta cuándo está pospuesta la alerta de un mantenimiento. */
function hastaCuando(hasta_s: number, zona: string): string {
  return formatearFecha(hasta_s, "diaSemanaHora", zona);
}

/**
 * Avisos de los mantenimientos vencidos. Con `estacionId`, cada uno se apunta ahí mismo
 * («Hecho hoy», un formulario que funciona sin JavaScript), se pasa a una tarea («Crear
 * tarea», o el enlace a la suya) o se apunta con nota o repuesto en la sección; sin él, solo
 * el enlace a la sección. La limpieza del depósito, en una caja con el recordatorio del relleno
 * (`deposito_h`), lleva además «Hecho hoy, y rellenado», que apunta las dos cosas. Los de `pospuestos` (tipo → hasta cuándo, `mantenimientosPospuestos`)
 * no son aviso: una línea discreta dice hasta cuándo, con el enlace al centro de alertas.
 * Nada si no hay ninguno vencido.
 */
export function AvisosMantenimiento({
  estado,
  enlace,
  estacionId,
  deposito_h = null,
  pospuestos = {},
  zona,
}: {
  estado: EstadoMantenimiento[];
  enlace: string;
  estacionId?: number;
  /** Lo que aguanta el depósito de la caja (`duracionDeposito`); sin él no se ofrece apuntar el relleno. */
  deposito_h?: number | null;
  pospuestos?: Partial<Record<TipoMantenimiento, number>>;
  zona?: string;
}) {
  const vencidos = estado.filter((e) => e.vencido);
  if (vencidos.length === 0) return null;
  const avisar = vencidosSinPosponer(estado, pospuestos);
  const callados = vencidos.filter((e) => pospuestos[e.tipo] !== undefined);
  const tareas = estacionId === undefined || avisar.length === 0 ? {} : tareasDeMantenimiento(estacionId);
  return (
    <>
      {avisar.length > 0 ? (
        <ListaAvisos etiqueta="Mantenimiento pendiente" data-mantenimiento-vencido>
          {avisar.map((e) => {
            const { titulo, mensaje } = textosVencido(e);
            return (
              <Aviso
                key={e.tipo}
                como="li"
                tono="aviso"
                data-tipo={e.tipo}
                titulo={tituloAlerta(titulo)}
                acciones={
                  estacionId === undefined ? (
                    <Link href={enlace}>Apuntarlo</Link>
                  ) : (
                    <>
                      <form action={apuntarMantenimiento} data-hecho-hoy={e.tipo}>
                        <input type="hidden" name="estacion_id" value={estacionId} />
                        <input type="hidden" name="tipo" value={e.tipo} />
                        <Boton type="submit" tamano="pequeno" aria-label={`Hecho hoy: ${e.nombre}`}>
                          Hecho hoy
                        </Boton>
                        {ofreceRelleno(e.tipo, deposito_h) ? (
                          <Boton type="submit" variante="secundario" tamano="pequeno" name="con_relleno" value="1" data-con-relleno>
                            Hecho hoy, y rellenado
                          </Boton>
                        ) : null}
                      </form>
                      <TareaDelAviso estacionId={estacionId} tipo={e.tipo} tareaId={tareas[e.tipo]} />
                      <Link href={enlace} className="meta" data-con-nota={e.tipo}>
                        Con nota o repuesto
                      </Link>
                    </>
                  )
                }
              >
                <p className="meta">{mensaje}.</p>
              </Aviso>
            );
          })}
        </ListaAvisos>
      ) : null}
      {callados.map((e) => (
        <p key={e.tipo} className="meta" data-mantenimiento-pospuesto={e.tipo}>
          {e.nombre}: pospuesto hasta el {hastaCuando(pospuestos[e.tipo]!, zona ?? zonaHoraria())} ·{" "}
          <Link href="/actividad/alertas">Reanudar en el centro de alertas</Link>
        </p>
      ))}
    </>
  );
}

/**
 * Por qué se vacía y se limpia el depósito de la niebla, y cómo. Solo lo que dicen las dos fuentes
 * de la decisión 5 de docs/especies-delicadas.md: la EPA («Use and Care of Home Humidifiers») y los
 * CDC («Controlling Legionella in Other Devices»). Ninguna promete que limpiar quite el riesgo.
 */
export function ComoLimpiarElDeposito() {
  return (
    <Plegable resumen="Por qué y cómo" data-como-limpiar-deposito>
      <div className="pila hueco-3">
        <p>
          Los atomizadores echan al aire lo que haya en el agua: sus minerales (el polvo blanco que dejan) y los
          microbios que crezcan en ella. En agua quieta crecen con facilidad, y la <i>Legionella</i>, sobre todo entre 25
          y 45 °C. Esa niebla la respira quien abre la caja.
        </p>
        <ol>
          <li>Vacía el depósito del todo.</li>
          <li>Frota con un cepillo todo lo que toca el agua hasta quitar la cal, los posos y la película.</li>
          <li>
            Usa el producto que diga el fabricante de tu humidificador o tus atomizadores. Si no dice nada, agua
            oxigenada al 3 % por todas las superficies que tocan el agua.
          </li>
          <li>Aclara con agua del grifo, cambiándola varias veces, para que el producto no acabe en la niebla.</li>
          <li>Rellena con agua limpia. Con agua de pocos minerales, como la destilada, la niebla no los echa al aire.</li>
        </ol>
        <p>
          Si la caja va a estar parada, límpialo y déjalo vacío y seco. Limpiar reduce el riesgo, no lo quita: si notas molestias
          al respirar que relacionas con la caja, para la niebla y consulta a tu médico.
        </p>
        <p className="meta">
          Según la EPA de EE. UU. («Use and Care of Home Humidifiers») y los CDC («Controlling Legionella in Other
          Devices»), que hablan de humidificadores domésticos: la EPA pide vaciarlos a diario y limpiarlos cada tres
          días (el plazo de fábrica de este recordatorio), y los CDC, vaciarlos y limpiarlos a diario.
        </p>
      </div>
    </Plegable>
  );
}

export function SeccionMantenimiento({
  estacionId,
  estado,
  deposito_h,
  aguaPocasSales = false,
  zona,
  pospuestos = {},
}: {
  estacionId: number;
  estado: EstadoMantenimiento[];
  deposito_h: number | null;
  /** La caja declara que su agua es de pocas sales (`declaraAguaPocasSales`). */
  aguaPocasSales?: boolean;
  zona: string;
  /** Tipo → hasta cuándo está pospuesta su alerta (`mantenimientosPospuestos`). */
  pospuestos?: Partial<Record<TipoMantenimiento, number>>;
}) {
  const tareas = tareasDeMantenimiento(estacionId);
  // Los repuestos del inventario (filtros, discos) que se ofrece descontar al cambiar la pieza.
  const insumos = listarInsumos();
  const repuestosDe = (tipo: TipoMantenimiento) =>
    insumos
      .filter((i) => i.categoria === REPUESTO_DE_MANTENIMIENTO[tipo])
      .map((i) => ({ id: i.id, nombre: i.nombre, unidad: i.unidad, existencias: i.existencias }));
  return (
    <Seccion
      id="mantenimiento"
      titulo="Mantenimiento"
      ayuda={
        <Ayuda>
          Cuánto se ha usado la caja desde la última vez que se hizo cada tarea. Las horas salen de la actividad guardada
        de los atomizadores y del ventilador; lo que nunca se ha apuntado cuenta desde el alta de la estación. Al pasar
        un recordatorio salta una alerta, que se resuelve al pulsar «Hecho hoy». Lo vencido se puede pasar a una tarea
        («Crear tarea», una por aviso); «Hecho hoy» la da por hecha. Al cambiar el filtro o los discos se ofrece
        descontar el repuesto del <Link href="/inventario">inventario</Link>. Los recordatorios del filtro, los discos,
        las calibraciones y las limpiezas son comunes a todas las cajas y se cambian en la configuración del servidor (ver{" "}
        <Link href="/sistema#alertas">Sistema</Link>); el del depósito, aquí abajo.
        </Ayuda>
      }
    >
      <ul className="mantenimientos">
        {ordenarMantenimientos(estado).map((e) => (
          <Tarjeta como="li" key={e.tipo} variante={e.vencido ? "aviso" : "normal"} data-tipo={e.tipo} data-vencido={e.vencido || undefined} titulo={e.nombre} nivel={3}>
            <p className="mantenimiento-falta" data-falta>
              <Falta e={e} />
            </p>
            <BarraMantenimiento e={e} />
            <p className="meta">
              <span data-uso>{textoUso(e.uso, e.unidad)}</span> desde {e.ultimo === null ? "el alta, el" : "el"}{" "}
              <time dateTime={new Date(e.desde * 1000).toISOString()}>{fecha(e.desde, zona)}</time>
              {e.ultimo === null ? " · nunca apuntado" : e.ultimo.origen === "calibracion" ? " (calibración desde el panel)" : ""}
              {e.ultimo?.nota ? ` · ${e.ultimo.nota}` : ""}
              {e.umbral !== null ? ` · aviso ${umbralCorto(e.umbral, e.unidad)}` : ""}
              {e.vencido && pospuestos[e.tipo] !== undefined ? (
                <>
                  {" · "}
                  <span data-pospuesto>Pospuesto hasta el {hastaCuando(pospuestos[e.tipo]!, zona)}.</span>
                </>
              ) : null}
            </p>
            {e.tipo === "limpieza_deposito" ? <ComoLimpiarElDeposito /> : null}
            <FormularioHechoHoy
              estacionId={estacionId}
              tipo={e.tipo}
              nombre={e.nombre}
              repuestos={repuestosDe(e.tipo)}
              conRelleno={ofreceRelleno(e.tipo, deposito_h)}
            />
            {e.vencido || tareas[e.tipo] !== undefined ? (
              <p className="meta">
                <TareaDelAviso estacionId={estacionId} tipo={e.tipo} tareaId={tareas[e.tipo]} />
              </p>
            ) : null}
          </Tarjeta>
        ))}
      </ul>
      {/* Sin atomizadores (`estadoMantenimiento` no da su fila), el depósito no pide nada. */}
      {estado.some((e) => e.tipo === "deposito") ? <FormularioDeposito estacionId={estacionId} horas={deposito_h} /> : null}
      <FormularioAguaPocasSales estacionId={estacionId} declara={aguaPocasSales} etiqueta={ETIQUETA_AGUA_POCAS_SALES} />
    </Seccion>
  );
}
