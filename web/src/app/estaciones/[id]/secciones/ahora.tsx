// Secciones del panel de una estación: «Ahora» (el día a día: medidas con su última hora, la
// caja dibujada con sus salidas y, al lado, lo que se puede hacer con ella), «Diagnóstico» y las acciones
// (pausa, servicio y anotar en el diario de sus cultivos).

import { BloqueDli } from "../../../componentes/bloque-dli";
import { IconoTono } from "../../../componentes/aviso";
import Link from "@/app/componentes/enlace";
import { configuracionAlertas } from "@/lib/alertas";
import { nombreReglaCallada } from "@/lib/alertas-calladas";
import { regula } from "@/lib/api-estacion/consignas";
import { textoEstadoCo2 } from "@/lib/api-estacion/co2";
import { textoEstadoRiego } from "@/lib/api-estacion/riego";
import { CAPACIDADES, MOTIVO_LECTURA_DUDOSA, ORIGEN_BANDEJA, ORIGEN_DEPOSITO, ORIGEN_RELLENADO, ORIGEN_RIEGO, bandejaConAgua, bombaBloqueada, co2Bloqueado, riegoBloqueado } from "@/lib/api-estacion/tipos";
import { diasTranscurridos } from "@/lib/cultivos";
import { duracion } from "@/lib/duracion";
import { formatearFecha } from "@/lib/fechas";
import { nombresSensoresDelBus } from "@/lib/equipo";
import { esquemaDeEstado, type EsquemaCaja as DatosEsquemaCaja } from "@/lib/esquema-caja";
import { tieneCapacidad } from "@/lib/estaciones";
import { contextoDe, explicarActuador, rafagaDeAjustes, ventiladorCitaRenovacion, type RafagaNiebla } from "@/lib/explicacion";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { franjaDeCaja } from "@/lib/franja-caja";
import { historicoEnCache } from "@/lib/historico";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { piezasDeLaCaja } from "@/lib/piezas-caja";
import { piezasDeEstacion } from "@/lib/piezas-estacion";
import { consignasPuestas } from "@/lib/recolector";
import { rutaPlaca, rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { AlertasActivas } from "../../../componentes/alertas";
import { Avisos } from "../../../componentes/avisos";
import { BotonEnlace } from "../../../componentes/boton";
import { Aclimatacion } from "../../../componentes/aclimatacion";
import { CicloDiaNoche, textoConsignas } from "../../../componentes/ciclo-dia-noche";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { duracionDeposito } from "@/lib/mantenimiento";
import { AvisosMantenimiento } from "../../../componentes/seccion-mantenimiento";
import { SeccionPausa } from "../../../componentes/seccion-pausa";
import { SeccionServicio } from "../../../componentes/seccion-servicio";
import { lucesEnManual, resumenLuzEnManual } from "@/lib/api-estacion/luces-a-mano";
import { resumenManual, salidasEnManual } from "@/lib/api-estacion/manual";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { LucesAMano } from "../../../componentes/luces-a-mano";
import { EnlacePanel } from "../../../componentes/panel-derecho";
import { Tarjeta } from "../../../componentes/tarjeta";
import { EsquemaCaja } from "../../../componentes/esquema-caja";
import { AvisoMedidasViejas, ListaSalidas, MedidaAgua, MedidaClima2, MedidaLuz, MedidaSuelo, MedidaSustrato, MedidasCaja, MedidasPrincipales, TarjetaEstado } from "../../../componentes/tarjeta-estado";
import type { ContextoPanel, Pintores } from "./contexto";
import { BloquePlaca } from "../../../placas/piezas";
import { textoLuzDeCaja } from "@/lib/luz-caja";
import { tieneRiego } from "@/lib/riego-caja";
import { resumenDli } from "@/lib/dli-datos";
import { luzDeHoyYAyer } from "@/lib/luz-medida";
import { opcionesSalida } from "@/lib/menu-salida";
import type { MenuDeSalida } from "../../../componentes/estado-actuador";

/** Las salidas que se regulan por PWM y las que no, por su id. Sin saberlo, vacío. */
type Regulables = Readonly<Record<string, boolean>>;

/**
 * El menú de cada salida del panel (modo manual y prueba, `MenuSalida`): tocar su nombre en la
 * lista de «Ahora» o en la tabla de «Placa y composición» lo despliega.
 */
export function menusDe(ctx: Pick<ContextoPanel, "estacion" | "vivo" | "conexion">, regulables: Regulables = {}): (id: string) => MenuDeSalida | null {
  const { estacion, vivo, conexion } = ctx;
  return (id) => {
    const opciones = opcionesSalida(estacion, vivo.estado ?? null, conexion, id, regulables[id]);
    return opciones ? { estacionId: estacion.id, tieneClave: estacion.tiene_clave_ota === true, opciones } : null;
  };
}

/** Las medidas de «Ahora» llevan la minigráfica de la última hora, minuto a minuto. */
const HORA_S = 3_600;

/**
 * Si un problema de una pieza ya sale en la zona de avisos de arriba de «Ahora»: el aviso de
 * su sensor (`avisosDe` en el recolector, clave `fallo_sensor:<origen>:<código>`) o una alerta
 * activa de las que se enseñan arriba, de esa regla o de fallo de ese sensor.
 */
function saleArriba(ctx: Pick<ContextoPanel, "avisos" | "alertasArriba">, origen: string, regla?: string): boolean {
  return (
    ctx.avisos.some((a) => a.clave?.startsWith(`fallo_sensor:${origen}:`)) ||
    ctx.alertasArriba.some((a) => (regla !== undefined && a.regla === regla) || (a.regla === "fallo_sensor" && a.clave === origen))
  );
}

/**
 * Lo que se puede hacer con la caja, junto a su esquema: pausarla, el depósito, el riego, la luz y el
 * cultivo en curso. Cada una con su estado en una línea y un enlace a donde se hace. Ninguna
 * enciende nada: llevan a la pausa, al mantenimiento, a los horarios o al cultivo.
 */
export function AccionesCaja({ ctx, esquema }: { ctx: ContextoPanel; esquema: DatosEsquemaCaja }) {
  const { estacion, vivo, fuera, cultivo, mantenimiento, hasta_s, zona } = ctx;
  const estado = vivo.estado;
  // `tono`: lo que pide atención lleva su icono y, si no sale ya arriba, el fondo de su tono
  // (aviso o peligro); lo normal, sin. `arriba`: el mismo problema ya es un aviso o una alerta
  // de la zona de arriba, que lleva el color y la acción principal («un problema, un sitio
  // con color»): la fila se queda con su icono, su texto y su enlace, sin fondo tintado.
  const filas: {
    clave: string;
    titulo: string;
    estado: string;
    enlace: { href: string; texto: string };
    tono?: "aviso" | "peligro";
    arriba?: boolean;
  }[] = [];
  if (tieneCapacidad(estacion, CAPACIDADES.pausa) || fuera) {
    const pausa = estado?.pausa;
    filas.push({
      clave: "pausa",
      titulo: "Pausa",
      tono: fuera || pausa?.activa ? "aviso" : undefined,
      estado: fuera ? "Fuera de servicio: no regula nada." : pausa?.activa ? `En pausa: vuelve a regular en unos ${duracion(pausa.restante_s)}.` : "Regulando.",
      enlace: fuera
        ? { href: "#servicio", texto: "Ponerla en servicio" }
        : { href: "#pausa", texto: pausa?.activa ? "Reanudar o alargar la pausa" : "Pausar para abrir la caja" },
    });
  }
  // El depósito es de los atomizadores y del riego: sin ninguno, solo pide algo si su bomba se bloquea.
  const conAtomizadores = piezasDeLaCaja(estado).atomizadores;
  const conRiego = tieneRiego(estado);
  if (esquema.deposito && (conAtomizadores || conRiego || bombaBloqueada(estado))) {
    const bloqueada = bombaBloqueada(estado);
    // Con su alerta pospuesta, el vencido no pide atención hasta que vuelva: lo dice sin icono.
    const pospuesto = ctx.mantenimientoPospuesto.deposito;
    const vencidoSinPosponer = mantenimiento.find((m) => m.tipo === "deposito")?.vencido ?? false;
    const vencido = vencidoSinPosponer && pospuesto === undefined;
    const { agua } = esquema.deposito;
    filas.push({
      clave: "deposito",
      titulo: "Depósito",
      tono: bloqueada || agua === false ? "peligro" : vencido ? "aviso" : undefined,
      // El vencido siempre sale arriba (`AvisosMantenimiento`); la bomba bloqueada y la falta
      // de agua, solo si hay su aviso de sensor o su alerta (no con la caja sin responder).
      arriba: bloqueada
        ? saleArriba(ctx, ORIGEN_RELLENADO, "bomba_bloqueada")
        : agua === false
          ? saleArriba(ctx, ORIGEN_DEPOSITO)
          : vencido,
      estado: bloqueada
        ? "La bomba de rellenado está bloqueada."
        : agua === false
          ? `Sin agua: ${[conAtomizadores ? "los atomizadores no nebulizan" : "", conRiego ? "no se riega" : ""].filter(Boolean).join(" y ") || "hay que rellenarlo"}.`
          : vencido
            ? "Toca rellenarlo."
            : vencidoSinPosponer
              ? `Pospuesto hasta el ${formatearFecha(pospuesto!, "diaSemanaHora", zona)}.`
              : agua === true
              ? "Con agua."
              : "Sin aviso de rellenarlo.",
      enlace: bloqueada
        ? { href: enlaceCon(rutaSeccion(estacion.id, "funciones"), {}, "funciones"), texto: "Rearmar la bomba" }
        : { href: enlaceCon(rutaSeccion(estacion.id, "mantenimiento"), {}, "mantenimiento"), texto: "Apuntar que lo has rellenado" },
    });
  }
  // El riego: qué hace, cuánto lleva hoy y por qué no riega, si no puede.
  const riego = estado?.riego;
  if (riego && conRiego) {
    const bloqueado = riegoBloqueado(estado);
    const conAgua = bandejaConAgua(estado);
    const actuador = Object.values(estado.actuadores).find((a) => a.funcion === "riego");
    const sinSonda = actuador?.motivo === "sin_regular";
    filas.push({
      clave: "riego",
      titulo: "Riego",
      tono: bloqueado ? "peligro" : conAgua || riego.tope_diario || sinSonda ? "aviso" : undefined,
      arriba: bloqueado
        ? saleArriba(ctx, ORIGEN_RIEGO, "riego_bloqueado")
        : conAgua
          ? saleArriba(ctx, ORIGEN_BANDEJA)
          : saleArriba(ctx, ORIGEN_RIEGO, riego.tope_diario ? "riego_tope" : undefined),
      estado:
        !bloqueado && conAgua
          ? "Hay agua en la bandeja: no riega hasta que se vacíe."
          : !bloqueado && sinSonda
            ? "No riega: la sonda del suelo no da una medida."
            : textoEstadoRiego(riego),
      enlace: bloqueado
        ? { href: enlaceCon(rutaSeccion(estacion.id, "riego"), {}, "riego"), texto: "Quitar el bloqueo" }
        : { href: enlaceCon(rutaSeccion(estacion.id, "funciones"), {}, "funciones"), texto: "Cambiar cuándo y cuánto riega" },
    });
  }
  // La válvula de CO₂: qué hace, el gas de hoy y por qué no dosifica, si no puede.
  const valvula = estado?.co2;
  if (valvula && estado) {
    const bloqueada = co2Bloqueado(estado);
    const [idValvula, actuador] = Object.entries(estado.actuadores).find(([, a]) => a.funcion === "co2" && a.instalado) ?? [];
    const sinMedida = actuador?.motivo === "fallo_sensor" || actuador?.motivo === MOTIVO_LECTURA_DUDOSA;
    // Cerrada por algo que `textoEstadoCo2` no dice (la luz, la ventilación, el sensor…): su frase entera.
    const conMotivo = !bloqueada && actuador !== undefined && !actuador.encendido && !["en_consigna", "reposo", "tope_diario"].includes(actuador.motivo);
    filas.push({
      clave: "co2",
      titulo: "CO₂",
      tono: valvula.peligro || bloqueada ? "peligro" : sinMedida || valvula.tope_diario ? "aviso" : undefined,
      arriba: saleArriba(ctx, idValvula ?? "", valvula.peligro ? "co2_peligroso" : bloqueada ? "co2_bloqueado" : valvula.tope_diario ? "co2_tope" : undefined),
      estado: valvula.peligro
        ? "Demasiado CO₂ en la caja: ventila la habitación y cierra la botella."
        : conMotivo
          ? `${explicarActuador(idValvula!, actuador, contextoDe(estado, vivo.consignas, vivo.funciones)).frase}.`
          : textoEstadoCo2(valvula),
      enlace: { href: enlaceCon(rutaSeccion(estacion.id, "co2"), {}, "co2"), texto: bloqueada ? "Quitar el bloqueo" : "Ver el gas gastado y los pulsos" },
    });
  }
  // Lo que está a mano no vuelve solo a automático: que se vea junto al dibujo de la caja.
  // Sin ninguna salida montada no hay nada que poner a mano.
  if (tieneCapacidad(estacion, CAPACIDADES.manual) && Object.values(estado?.actuadores ?? {}).some((a) => a.instalado)) {
    const aMano = salidasEnManual(estado);
    const lucesAMano = lucesEnManual(estado);
    filas.push({
      clave: "manual",
      titulo: "Control manual",
      tono: aMano.length > 0 ? "aviso" : undefined,
      estado: aMano.length + lucesAMano.length === 0 ? "Todo en automático." : `${[resumenManual(aMano), ...lucesAMano.map(resumenLuzEnManual)].filter(Boolean).join(", ")}.`,
      enlace: { href: "#lista-salidas", texto: aMano.length + lucesAMano.length === 0 ? "Toca una salida para encenderla o apagarla" : "Volver a automático" },
    });
  }
  const luces = esquema.piezas.filter((p) => p.clase === "luz");
  if (luces.length > 0) {
    const encendidas = luces.filter((p) => p.estado === "encendido").length;
    const horario = textoLuzDeCaja(estado, vivo.funciones, hasta_s, zona);
    filas.push({
      clave: "luz",
      titulo: luces.length > 1 ? "Luces" : "Luz",
      estado: `${encendidas === 0 ? (luces.length > 1 ? "Apagadas" : "Apagada") : encendidas === luces.length ? (luces.length > 1 ? "Encendidas" : "Encendida") : `${encendidas} de ${luces.length} encendidas`}${horario ? `; ${horario}` : ""}.`,
      enlace: { href: enlaceCon(rutaSeccion(estacion.id, "funciones"), {}, "funciones"), texto: "Cambiar su horario" },
    });
  }
  filas.push(
    cultivo
      ? {
          clave: "cultivo",
          titulo: "Cultivo",
          estado: `«${cultivo.nombre}», día ${diasTranscurridos(cultivo.inicio, hasta_s, zona)}${ctx.cultivos.length > 1 ? ` (y ${ctx.cultivos.length - 1} más)` : ""}.`,
          enlace: { href: `/cultivos/${cultivo.id}`, texto: "Ver el cultivo" },
        }
      : {
          clave: "cultivo",
          titulo: "Cultivo",
          estado: "Ninguno en curso.",
          enlace: { href: enlaceNuevoCultivo(estacion.id), texto: "Empezar un cultivo" },
        },
  );
  return (
    <ul className="acciones-caja lista-limpia pila hueco-2" aria-label="Qué hacer con la caja" data-acciones-caja>
      {filas.map((f) => (
        <li key={f.clave} data-accion-caja={f.clave} data-tono={f.arriba ? undefined : f.tono} data-arriba={f.tono && f.arriba ? f.tono : undefined}>
          <span className="accion-caja-titulo">
            {f.tono ? <IconoTono tono={f.tono} /> : null}
            {f.titulo}
          </span>
          <span className="accion-caja-estado">{f.estado}</span>
          <Link href={f.enlace.href}>{f.enlace.texto}</Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * La ráfaga y el reposo de la niebla de una caja que los lleva en sus ajustes (capacidad
 * `rafagas_caja`), para que las frases de los atomizadores los citen. De la caché de los ajustes
 * (un minuto); `null` si el firmware los lleva en las consignas o no se han podido leer.
 */
async function rafagaDeLaCaja(ctx: ContextoPanel): Promise<RafagaNiebla | null> {
  if (!tieneCapacidad(ctx.estacion, CAPACIDADES.rafagas_caja)) return null;
  return rafagaDeAjustes((await ajustesDelPanel(ctx.estacion, ctx.conexion)).ajustes);
}

/**
 * Qué salidas se regulan, para no ofrecer el brillo en una luz que va todo o nada. De la caché de los
 * ajustes, y solo si la caja tiene luces que poner a mano.
 */
export async function regulablesDeLaCaja(ctx: ContextoPanel): Promise<Regulables> {
  if (Object.keys(ctx.vivo.estado?.luces_a_mano ?? {}).length === 0) return {};
  const { composicion } = await ajustesDelPanel(ctx.estacion, ctx.conexion);
  return Object.fromEntries(Object.entries(composicion?.salidas ?? {}).map(([id, s]) => [id, s.pwm]));
}

export function SeccionAhora({ ctx, rafagaCaja = null, regulables = {} }: { ctx: ContextoPanel; rafagaCaja?: RafagaNiebla | null; regulables?: Regulables }) {
  const { estacion, vivo, conexion, consignas: c, ciclo, zona, fuera, hasta_s } = ctx;
  const estado = vivo.estado;
  const conVpd = tieneCapacidad(estacion, CAPACIDADES.humedad_vpd);
  const piezas = estado ? piezasDeLaCaja(estado) : piezasDeEstacion(estacion.id);
  const contexto = estado ? { ...contextoDe(estado, c, vivo.funciones), rafagaCaja } : null;
  const esquema = estado && contexto ? esquemaDeEstado(estado, contexto, nombresSensoresDelBus(estacion.id)) : null;
  // Las horas de luz reales, solo en las cajas que la miden.
  const luz = estado?.sensores.bh1750 ? luzDeHoyYAyer(estacion.id, hasta_s, zona, configuracionAlertas().config.luzLux) : null;
  const dli = resumenDli(estacion.id, { estado, funciones: vivo.funciones, ahora_s: hasta_s, zona });
  const ultimaHora = estado
    ? {
        puntos: historicoEnCache(estacion.id, "24h", hasta_s, zona).filter((p) => p.t >= hasta_s - HORA_S),
        desde_s: hasta_s - HORA_S,
        hasta_s,
        cubo_s: 60,
        periodo: "última hora",
      }
    : undefined;
  // Lo que más se cambia, junto a lo que se mide: abre las consignas en el panel derecho.
  const cambiarConsignas = (
    <EnlacePanel ruta={ctx.ruta} parametros={ctx.parametros} panel="consignas" comoEnlace className="enlace-panel">
      Cambiar consignas
    </EnlacePanel>
  );
  return (
    <Seccion id="ahora" titulo="Ahora" tituloSoloLector className="panel" data-estacion={estacion.nombre}>
      <AlertasActivas alertas={ctx.alertasArriba} ahora={ctx.ahora} marcar />
      <Avisos avisos={ctx.avisos} />
      <AvisosMantenimiento
        estacionId={estacion.id}
        estado={ctx.mantenimiento}
        deposito_h={ctx.mantenimiento.some((e) => e.vencido && e.tipo === "limpieza_deposito") ? duracionDeposito(estacion.id) : null}
        pospuestos={ctx.mantenimientoPospuesto}
        zona={zona}
        enlace={enlaceCon(rutaSeccion(estacion.id, "mantenimiento"), {}, "mantenimiento")}
      />

      {estado && esquema ? (
        <Tarjeta variante={conexion === "desconectada" ? "caducada" : "normal"}>
          {conexion === "desconectada" ? <AvisoMedidasViejas desde={vivo.ultimaRespuesta} ahora={ctx.ahora} zona={ctx.zona} /> : null}
          <MedidasCaja>
            <MedidasPrincipales estado={estado} consignas={c} historico={ultimaHora} />
            <MedidaClima2 estado={estado} />
            <MedidaSustrato estado={estado} />
            <MedidaLuz estado={estado} dias={luz} />
            <MedidaSuelo estado={estado} />
            <MedidaAgua estado={estado} franja={estado.sensores.ph || estado.sensores.ec ? franjaDeCaja(estacion.id, hasta_s)?.franja : null} />
          </MedidasCaja>
          <BloqueDli resumen={dli} zona={zona} enlace={`${rutaPlaca(estacion.id)}#lamparas`} />
          <p>{cambiarConsignas}</p>
          {/* La caja dibujada, lo que se puede hacer con ella y sus salidas: en fila cuando
              caben los tres, y si no, las salidas debajo, a lo ancho. Lo que dice el dibujo
              está en su pie y en la lista de salidas. */}
          <div className="ahora-caja" data-ahora-caja>
            <EsquemaCaja esquema={esquema} menus={menusDe(ctx, regulables)} />
            <AccionesCaja ctx={ctx} esquema={esquema} />
            <div className="ahora-salidas pila" data-ahora-salidas>
              <ListaSalidas estado={estado} consignas={c} funciones={vivo.funciones} rafagaCaja={rafagaCaja} menus={menusDe(ctx, regulables)} />
            </div>
          </div>
        </Tarjeta>
      ) : (
        <p>{cambiarConsignas}</p>
      )}

      {estado?.luces_a_mano && conexion !== "desconectada" && Object.keys(estado.luces_a_mano).length > 0 ? (
        <Tarjeta id="luces-a-mano">
          <LucesAMano
            estacionId={estacion.id}
            tieneClave={estacion.tiene_clave_ota === true}
            luces={Object.entries(estado.luces_a_mano).map(([id, l]) => ({
              id,
              nombre: nombreSalida(id),
              ...l,
              ahora: contexto && estado.actuadores[id] ? explicarActuador(id, estado.actuadores[id], contexto).frase : "",
              regulable: regulables[id],
            }))}
          />
        </Tarjeta>
      ) : null}

      {ctx.aclimatacion ? <Aclimatacion aclimatacion={ctx.aclimatacion} zona={zona} ahora_s={hasta_s} conVpd={conVpd} /> : null}
      {ciclo ? <CicloDiaNoche ciclo={ciclo} zona={zona} ahora_s={hasta_s} piezas={piezas} conVpd={conVpd} /> : null}

      {/* Cada medida ya lleva su objetivo y la frase del ventilador dice cada cuánto renueva
          el aire; aquí solo queda lo que no diga ninguna de las dos. */}
      {c && !vivo.estado ? (
        <p className="meta">
          Consignas: {textoConsignas(consignasPuestas(vivo) ?? c, piezas)}
        </p>
      ) : c && !fuera && piezas.ventilador && !ventiladorCitaRenovacion(vivo.estado?.actuadores.ventilador, c) ? (
        <p className="meta">
          Renovación del aire:{" "}
          {regula(c, "renovacion") ? `${duracion(c.renovacion.duracion_s)} cada ${duracion(c.renovacion.periodo_s)}` : "sin renovación periódica"}
        </p>
      ) : null}
    </Seccion>
  );
}

export function SeccionDiagnostico({ ctx, rafagaCaja = null }: { ctx: ContextoPanel; rafagaCaja?: RafagaNiebla | null }) {
  const { estacion, vivo, conexion } = ctx;
  return (
    <Seccion id="diagnostico" titulo="Diagnóstico" className="panel" data-estacion={estacion.nombre}>
      <p className="meta" data-identidad>
        {estacion.direccion} · {estacion.mac} · firmware {vivo.estado?.version ?? estacion.version_firmware ?? "?"} ·{" "}
        {estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
      </p>
      {vivo.estado ? (
        <Tarjeta variante={conexion === "desconectada" ? "caducada" : "normal"}>
          {conexion === "desconectada" ? <AvisoMedidasViejas desde={vivo.ultimaRespuesta} ahora={ctx.ahora} zona={ctx.zona} /> : null}
          {/* Todo: las medidas derivadas (punto de rocío, VPD) y el pie con el diagnóstico de la placa. */}
          <TarjetaEstado
            estado={vivo.estado}
            consignas={ctx.consignas}
            funciones={vivo.funciones}
            rafagaCaja={rafagaCaja}
            vista="profundo"
          />
        </Tarjeta>
      ) : (
        <EstadoVacio>La estación todavía no ha respondido: su diagnóstico sale en cuanto lo haga.</EstadoVacio>
      )}
      {ctx.calladas.length > 0 ? (
        <p className="meta" data-calladas={ctx.calladas.length}>
          Esta caja no avisa de: {ctx.calladas.map((c) => `«${nombreReglaCallada(c.regla)}»`).join(", ")}. Se cambia en{" "}
          <Link href={enlaceCon(rutaSeccion(estacion.id, "alertas-caja"), {}, "alertas-caja")}>Alertas de esta caja</Link>.
        </p>
      ) : null}
      <p className="meta" data-enlace-placa>
        Sus sensores y sus salidas, en <Link href={rutaPlaca(estacion.id)}>Placa y composición</Link>; su salud en el
        último mes, en <Link href={enlaceCon(rutaSeccion(estacion.id, "salud"), {}, "salud")}>Registro</Link>.
      </p>
    </Seccion>
  );
}

/** Un botón «Anotar» por cultivo en curso de la caja: el diario se abre en el panel derecho del cultivo. */
export function SeccionAnotar({ ctx }: { ctx: ContextoPanel }) {
  const { cultivos, cultivo } = ctx;
  if (!cultivo) return null;
  return (
    <Seccion id="anotar" titulo="Diario de cultivo">
      <p className="fila hueco-2">
        {cultivos.map((c) => (
          <BotonEnlace key={c.id} href={`/cultivos/${c.id}?panel=anotar`}>
            {cultivos.length === 1 ? "Anotar" : `Anotar en «${c.nombre}»`}
          </BotonEnlace>
        ))}
      </p>
      <p className="meta">
        Una cosecha, una observación o un cambio de fase
        {cultivos.length === 1 ? ` de «${cultivo.nombre}»` : ": cada cultivo lleva su propio diario"}.
      </p>
    </Seccion>
  );
}

export const PINTORES_AHORA: Pintores<"ahora" | "diagnostico" | "placa" | "pausa" | "servicio" | "anotar"> = {
  ahora: async (ctx) => <SeccionAhora ctx={ctx} rafagaCaja={await rafagaDeLaCaja(ctx)} regulables={await regulablesDeLaCaja(ctx)} />,
  diagnostico: async (ctx) => <SeccionDiagnostico ctx={ctx} rafagaCaja={await rafagaDeLaCaja(ctx)} />,
  // Lo que la placa dice de sí misma (GET /api/placa), bajo «Diagnóstico».
  placa: async (ctx) => <BloquePlaca datos={await ctx.datosPlaca()} vista={ctx.vista} zona={ctx.zona} />,
  pausa: (ctx) => (
    <SeccionPausa estacion={ctx.estacion} pausa={ctx.vivo.estado?.pausa} conexion={ctx.conexion} fuera={ctx.fuera} vista={ctx.vista} />
  ),
  servicio: (ctx) => (
    <SeccionServicio estacion={ctx.estacion} fuera={ctx.vivo.estado?.fuera_de_servicio} conexion={ctx.conexion} vista={ctx.vista} />
  ),
  anotar: (ctx) => <SeccionAnotar ctx={ctx} />,
};
