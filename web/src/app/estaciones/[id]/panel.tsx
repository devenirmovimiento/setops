import Link from "@/app/componentes/enlace";
import { notFound } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { actividadEnCache } from "@/lib/actividad-datos";
import { alertasActivas, alertasResueltas } from "@/lib/alertas";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { CAPACIDADES, esIdFijo, fueraDeServicio, nombreSalida, type FuncionSalida, type IdActuador } from "@/lib/api-estacion/tipos";
import { PLAZAS, cultivosEnCurso, diasTranscurridos, marcasCultivo } from "@/lib/cultivos";
import { buscarEstacion, listarEstaciones, pideToken, tieneCapacidad } from "@/lib/estaciones";
import { duracion } from "@/lib/duracion";
import { listarEventos } from "@/lib/eventos";
import { actualizacionPara, firmwareDisponible } from "@/lib/firmware-disponible";
import { ventiladorCitaRenovacion } from "@/lib/explicacion";
import { TAMANO_MAXIMO_FIRMWARE } from "@/lib/ota";
import { listarProgramaciones } from "@/lib/programaciones";
import { enlaceAGraficas } from "@/lib/explorador";
import { RANGOS_HISTORICO, esRangoHistorico, historicoEnCache, salidasGuardadas, type RangoHistorico } from "@/lib/historico";
import { leerRetencion } from "@/lib/mantenimiento-historico";
import { duracionDeposito, estadoMantenimientoEnCache } from "@/lib/mantenimiento";
import { serieVpd } from "@/lib/psicrometria";
import { lineaDeTiempo } from "@/lib/recetas";
import { recolector } from "@/lib/recolector";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import {
  EVENTOS_EN_PANEL,
  PAGINAS_ESTACION,
  SECCIONES_ESTACION,
  gruposDe,
  nivelDePagina,
  pestanasEstacion,
  SECCIONES_PLEGADAS,
  rutaArmado,
  rutaPagina,
  rutaPlaca,
  rutaSeccion,
  seccionesDe,
  type IdSeccionEstacion,
  type PaginaEstacion,
} from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { cargarVista } from "@/lib/vista-activa";
import { seccionOculta } from "@/lib/vistas-estado";
import { zonaHoraria } from "@/lib/zona-horaria";
import { BloqueActividad } from "../../componentes/actividad";
import { AlertasActivas, AlertasResueltas } from "../../componentes/alertas";
import { AutoRefresco } from "../../componentes/auto-refresco";
import { Ayuda, NoDisponible, Seccion, Vacio } from "../../componentes/compartidos";

import { FormularioPlazas } from "../../componentes/formularios-cultivo";
import { Avisos, EstadoConexion } from "../../componentes/avisos";
import { FormularioActualizar, FormularioPreferenciasOta } from "../../componentes/formulario-actualizacion";
import { FormularioFirmware } from "../../componentes/formulario-firmware";
import { FormularioToken } from "../../componentes/formulario-token";
import { Grafica, type ActuadorFranja } from "../../componentes/grafica";
import { resumenCosecha } from "../../componentes/lista-cultivos";
import { ListaEventos } from "../../componentes/lista-eventos";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { EnlacePanel, PanelDerecho, panelPedido } from "../../componentes/panel-derecho";
import { SeccionConsignas } from "../../componentes/seccion-consignas";
import { CicloDiaNoche } from "../../componentes/ciclo-dia-noche";
import { estadoCiclo } from "@/lib/ciclo";
import { RedirigirAncla } from "../../componentes/redirigir-ancla";
import { SeccionArranques } from "../../componentes/seccion-arranques";
import { SeccionInstalacion } from "../../componentes/seccion-instalacion";
import { SeccionFunciones } from "../../componentes/seccion-funciones";
import { SeccionCambiosComposicion, SeccionComposicion } from "../../componentes/seccion-composicion";
import { funcionDe, modeloDeEstacion } from "@/lib/api-estacion/composicion";
import { leerPiezas, listarCambios, sincronizarConPlaca } from "@/lib/composicion";
import { placaDeLaEstacion } from "@/lib/placa-en-cache";
import { componerPlaca, type DatosPlaca } from "@/lib/placas";
import { DIAS_SALUD, saludDeLaPlaca, type SaludPlaca } from "@/lib/salud";
import { datosCorreccion } from "@/lib/correccion-sht45";
import { leerConsumo } from "@/lib/actividad-datos";
import { fotoVista, salidasSinProbar } from "@/lib/composicion";
import { opcionalesDeEstado, recalcularEquipo } from "@/lib/equipo";
import { FormularioConsumo } from "../../componentes/formulario-consumo";
import { AbrirPlegada } from "../../componentes/abrir-plegada";
import { SeccionPlegable } from "../../componentes/seccion-plegable";
import { FormularioCorreccion } from "../../placas/correccion";
import { BloqueEsquema } from "../../placas/esquema";
import { BloqueSalud } from "../../placas/salud";
import { AvisosPlaca, BloquePlaca, BloqueSalidas, BloqueSensores, NotaSinFicha } from "../../placas/piezas";
import { AvisosMantenimiento, SeccionMantenimiento } from "../../componentes/seccion-mantenimiento";
import { BloqueTareas } from "../../componentes/tareas";
import { tareasPendientes } from "@/lib/tareas";
import { ahoraSegundos } from "@/lib/cultivos";
import { SeccionNombre } from "../../componentes/seccion-nombre";
import { SeccionPausa } from "../../componentes/seccion-pausa";
import { SeccionPrueba } from "../../componentes/seccion-prueba";
import { InsigniaFueraDeServicio, SeccionServicio } from "../../componentes/seccion-servicio";
import { TarjetaEstado } from "../../componentes/tarjeta-estado";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Chip } from "@/app/componentes/chip";
import { Plegable } from "@/app/componentes/plegable";
import { Aviso } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";

/** Secciones de otras subpáginas que se pueden abrir en el panel derecho desde «Ahora» e «Histórico». */
/** Cuántas alertas resueltas lee «Registro», de la última resuelta hacia atrás. */
const ALERTAS_RESUELTAS = 200;

const PANELES_DE_CONTROL = ["consignas", "instalacion", "mantenimiento", "prueba", "firmware", "nombre", "token"] as const;
/** Las que llevan botón propio junto a las pestañas; las demás se abren por su enlace. */
const BOTONES_DE_PANEL: Partial<Record<IdSeccionEstacion, string>> = {
  consignas: "Consignas",
  instalacion: "Instalación",
  mantenimiento: "Mantenimiento",
};

const ACTUADORES_FRANJA = {
  atomizador_a: { campo: "atomizador_a_on", nombre: "Atomizador A", corto: "Atom. A", verbo: "ha nebulizado" },
  atomizador_b: { campo: "atomizador_b_on", nombre: "Atomizador B", corto: "Atom. B", verbo: "ha nebulizado" },
  ventilador: { campo: "ventilador_on", nombre: "Ventilador", corto: "Vent.", verbo: "ha ventilado" },
  calentador: { campo: "calentador_on", nombre: "Calentador", corto: "Calor", verbo: "ha calentado" },
} satisfies Record<IdActuador, ActuadorFranja>;

/** Qué hace una salida añadida en pasado, para el resumen de su franja. */
const VERBO_FUNCION: Partial<Record<FuncionSalida, string>> = {
  humedad: "ha nebulizado",
  extraccion: "ha ventilado",
  recirculacion: "ha movido el aire",
  calor: "ha calentado",
};

/** La franja de una salida añadida: «Atomizador C», «Atom. C». */
function franjaExtra(id: string, funcion: FuncionSalida | null): ActuadorFranja {
  const nombre = nombreSalida(id);
  const [cabeza, ...resto] = id.split("_");
  const abreviada = { atomizador: "Atom.", ventilador: "Vent.", calentador: "Calor" }[cabeza];
  const corto = abreviada && resto.length > 0 ? `${abreviada} ${resto.join(" ").toUpperCase().slice(0, 4)}` : nombre.slice(0, 8);
  return { salida: id, nombre, corto, verbo: (funcion && VERBO_FUNCION[funcion]) ?? "ha estado encendida" };
}

/**
 * La línea junto al título de una sección plegada: lo que hay dentro, para no tener que abrirla
 * a ciegas, o lo pendiente («3 salidas sin probar» en «Cambios»).
 */
function resumenPlegada(id: IdSeccionEstacion, sinProbar: number): string | undefined {
  if (id === "cambios") return sinProbar > 0 ? `${sinProbar === 1 ? "1 salida" : `${sinProbar} salidas`} sin probar` : undefined;
  if (id === "instalacion") return "calentador, altitud, sensores y calibración del CO₂";
  return undefined;
}

function n(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

export type ParametrosPanel = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

/**
 * Título de la pestaña de una subpágina: el nombre de la estación en la primera
 * («caja1 · Estaciones · setops») y, en las demás, con el suyo delante («Histórico · caja1 · …»).
 */
export async function tituloPanel(params: ParametrosPanel["params"], pagina: PaginaEstacion): Promise<string> {
  const estacion = estacionPedida((await params).id);
  if (!estacion) return "Estación no encontrada";
  const titulo = PAGINAS_ESTACION.find((p) => p.id === pagina)!.titulo;
  return pagina === "ahora" ? `${estacion.nombre} · Estaciones` : `${titulo} · ${estacion.nombre} · Estaciones`;
}

/**
 * Panel de una estación, repartido en subsecciones: cada ruta (`page.tsx`, `historico/`,
 * `diagnostico/`, `mantenimiento/`, `configuracion/`, `composicion/` y `registro/`) pinta la suya con
 * `pagina`, con la misma cabecera (pegada arriba, con las pestañas; ← y → pasan de una a
 * otra). Qué secciones hay, en qué subpágina y en qué orden lo dice
 * `src/lib/secciones-estacion.ts`; aquí cada una recibe su contenido con el mismo `id`, y
 * solo se calcula lo de la subpágina pedida. «Ahora» es la del día a día y no pregunta nada
 * a la placa: todo sale del recolector y de la base.
 */
export async function PanelEstacion({ params, searchParams, pagina }: ParametrosPanel & { pagina: PaginaEstacion }) {
  const { id } = await params;
  const parametros = await searchParams;
  // La vista de este navegador (src/lib/vista-activa.ts): lo que oculta no se pinta ni se calcula.
  await cargarVista();
  const estacion = estacionPedida(id);
  if (!estacion) notFound();
  // Nivel de detalle de la subpágina: «Ahora» es la del día a día; las demás llevan todo.
  const vista = nivelDePagina(pagina);
  const profundo = vista === "profundo";
  const rango: RangoHistorico = pagina === "historico" && esRangoHistorico(parametros.rango) ? parametros.rango : "24h";
  /** La primera subpágina: de ella cuelgan las demás, los eventos y quitar. */
  const base = rutaPagina(estacion.id, "ahora");
  const ruta = rutaPagina(estacion.id, pagina);
  // Un mapa de calor o una distribución de un solo día dicen poco: como poco, 30 días.
  const rangoPatrones: RangoHistorico = rango === "24h" || rango === "7d" ? "30d" : rango;

  const { vivo, conexion, avisos, ahora } = await recolector().instantanea(estacion);

  const hasta_s = Math.floor(ahora / 1000);
  const { segundos, cubo_s } = RANGOS_HISTORICO[rango];
  const desde_s = hasta_s - segundos;
  // Con caché por cubo: el refresco de cada 5 s no recalcula el histórico.
  const zona = zonaHoraria();
  // Ciclo día y noche de la caja, si el perfil en vigor lo tiene (src/lib/ciclo.ts).
  const ciclo = estadoCiclo(estacion.id, hasta_s, zona);
  // Solo en su subpágina: en las demás no se lee el histórico.
  const puntos = pagina === "historico" ? historicoEnCache(estacion.id, rango, hasta_s, zona) : [];
  // Cambios de fase y cosechas de sus cultivos, como marcas verticales en las gráficas.
  const marcas = pagina === "historico" ? marcasCultivo(estacion.id, desde_s, hasta_s) : [];
  const comun = { puntos, desde_s, hasta_s, cubo_s, zona, marcas };
  // Los cultivos en curso de la caja: primero el que manda en sus consignas.
  const cultivos = cultivosEnCurso(estacion.id);
  const cultivo = cultivos[0] ?? null;
  const lineas = new Map(cultivos.map((c) => [c.id, lineaDeTiempo(listarProgramaciones(c.id), hasta_s, zona)]));
  const plazasLibres = estacion.plazas - cultivos.length;
  const c = vivo.consignas;
  const eventos =
    pagina === "registro" ? listarEventos(estacion.id, { porPagina: EVENTOS_EN_PANEL }) : { eventos: [], total: 0 };
  const alertas = alertasActivas(estacion.id);
  // Lo que toca de mantenimiento sale arriba como aviso (con caché de un
  // minuto: suma horas de actividad). Sus alertas no se repiten encima: dicen lo mismo.
  const mantenimiento = estadoMantenimientoEnCache(estacion.id);
  const alertasArriba = alertas.filter((a) => a.regla !== "mantenimiento");
  // Franjas de actividad bajo cada gráfica. Si la estación dice ahora que un actuador no
  // está instalado no se dibuja; si no responde, deciden los datos del periodo.
  // Las salidas añadidas van bajo la gráfica de lo que mueven (por su función): las del
  // estado y, si la estación no responde, las que tienen actividad guardada en el periodo.
  const extrasFranja =
    pagina === "historico"
      ? [
          ...Object.entries(vivo.estado?.actuadores ?? {})
            .filter(([id, a]) => !esIdFijo(id) && a?.instalado !== false)
            .map(([id, a]) => ({ id, funcion: a?.funcion ?? null })),
          ...salidasGuardadas(estacion.id, desde_s, hasta_s).filter((g) => !vivo.estado?.actuadores[g.id]),
        ]
      : [];
  const franjas = (...ids: IdActuador[]) => {
    const funciones = ids.map((a) => funcionDe(a));
    return [
      ...ids.filter((a) => vivo.estado?.actuadores[a]?.instalado !== false).map((a): ActuadorFranja => ACTUADORES_FRANJA[a]),
      ...extrasFranja
        .filter((e) => funciones.includes(e.funcion) || (e.funcion === "recirculacion" && funciones.includes("extraccion")))
        .map((e) => franjaExtra(e.id, e.funcion)),
    ];
  };
  const loPide = pideToken(estacion);
  const fuera = fueraDeServicio(vivo.estado);
  const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });

  // Las secciones que esta estación no tiene: las mismas condiciones con las que su
  // componente no pinta nada. `capacidades` null = aún sin leer (alta anterior).
  const presentes: Partial<Record<IdSeccionEstacion, boolean>> = {
    pausa: tieneCapacidad(estacion, CAPACIDADES.pausa),
    servicio: estacion.capacidades !== null,
    anotar: cultivo !== null,
    token: loPide || estacion.tiene_token,
    arranques: tieneCapacidad(estacion, CAPACIDADES.registro),
    funciones: [CAPACIDADES.luz, CAPACIDADES.recirculacion, CAPACIDADES.rellenado].some((x) => tieneCapacidad(estacion, x)),
  };
  // Lo que oculta la vista no se calcula: sale de los grupos (y un grupo vacío, con él).
  const grupos = gruposDe(presentes, pagina)
    .map((g) => ({ ...g, secciones: g.secciones.filter((x) => !seccionOculta(x.id)) }))
    .filter((g) => g.secciones.length > 0);
  const actualizacionPendiente = actualizacionPara(estacion);
  // Panel derecho (`?panel=<sección>`): desde «Ahora» y «Histórico» se puede abrir una
  // sección de configuración o de mantenimiento sin salir de ellas.
  const abribles =
    pagina === "ahora" || pagina === "historico"
      ? seccionesDe(presentes).filter((x) => (PANELES_DE_CONTROL as readonly string[]).includes(x.id))
      : [];
  const enPanel = abribles.find((x) => x.id === panelPedido(parametros)) ?? null;
  const titulo = PAGINAS_ESTACION.find((p) => p.id === pagina)!.titulo;

  // Lo de la placa («Placa y composición»), leído una sola vez para todas sus secciones: la
  // ficha (caché de un minuto) junto al estado del recolector, su salud de 30 días y su
  // composición. Leerla apunta lo que haya cambiado sin pasar por la web (composición y
  // equipo del inventario, src/lib/equipo.ts).
  let placaLeida: Promise<DatosPlaca> | null = null;
  const datosPlaca = () =>
    (placaLeida ??= placaDeLaEstacion(estacion, conexion).then((placa) =>
      componerPlaca(estacion, { vivo, conexion, ahora }, placa, actualizacionPendiente),
    ));
  let salud: SaludPlaca | null = null;
  const saludPlaca = (datos: DatosPlaca) =>
    (salud ??= saludDeLaPlaca(estacion.id, { sustratoInstalado: datos.sensores.find((x) => x.id === "sustrato")?.instalado ?? null }));
  let composicionPromesa: Promise<{ piezas: ReturnType<typeof leerPiezas> }> | null = null;
  const composicionLeida = () =>
    (composicionPromesa ??= Promise.all([ajustesDelPanel(estacion, conexion), datosPlaca()]).then(([{ composicion }, datos]) => {
      if (composicion) {
        try {
          sincronizarConPlaca(estacion.id, modeloDeEstacion(composicion));
        } catch (e) {
          console.error(`[setops] No se ha podido comparar la composición de ${estacion.nombre}: ${(e as Error).message}`);
        }
      }
      try {
        const deFicha = datos.placa.ficha?.sensores;
        recalcularEquipo(estacion.id, {
          ...opcionalesDeEstado(datos.enVivo ? vivo.estado : null),
          ...(deFicha ? { deposito: deFicha.deposito.instalado, sustrato: deFicha.sustrato.instalado } : {}),
        });
      } catch (e) {
        console.error(`[setops] No se ha podido poner al día el equipo de ${estacion.nombre}: ${(e as Error).message}`);
      }
      return { piezas: leerPiezas(estacion.id) };
    }));

  // El contenido de cada sección, que solo se calcula si la sección se pinta: lo de otras
  // subpáginas (ajustes de la placa, alertas resueltas, perfiles, retención) no se lee en
  // «Ahora».
  const contenido: Record<IdSeccionEstacion, () => ReactNode | Promise<ReactNode>> = {
    ahora: () => (
      <Seccion id="ahora" titulo="Ahora" tituloSoloLector className="panel" data-estacion={estacion.nombre}>
        <AlertasActivas alertas={alertasArriba} ahora={ahora} />
        <Avisos avisos={avisos} />
        <AvisosMantenimiento estacionId={estacion.id} estado={mantenimiento} enlace={enlaceCon(rutaSeccion(estacion.id, "mantenimiento"), {}, "mantenimiento")} />

        {vivo.estado ? (
          <Tarjeta variante={conexion === "desconectada" ? "caducada" : "normal"}>
            {conexion === "desconectada" ? (
              <p className="meta">Último estado conocido, ya no es actual:</p>
            ) : null}
            <TarjetaEstado estado={vivo.estado} consignas={c} funciones={vivo.funciones} vista="diario" />
          </Tarjeta>
        ) : null}

        {ciclo ? <CicloDiaNoche ciclo={ciclo} zona={zona} /> : null}

        {/* Cada medida ya lleva su objetivo y la frase del ventilador dice cada cuánto renueva
            el aire; aquí solo queda lo que no diga ninguna de las dos. */}
        {c && !vivo.estado ? (
          <p className="meta consignas-resumen">
            Consignas: HR {n(c.humedad.objetivo_pct)} ± {n(c.humedad.banda_pct)} % · CO₂ máx.{" "}
            {n(c.co2.maximo_ppm)} ppm · {n(c.temperatura.objetivo_c)} ± {n(c.temperatura.banda_c)} °C · renovación{" "}
            {duracion(c.renovacion.duracion_s)} cada {duracion(c.renovacion.periodo_s)}
          </p>
        ) : c && !fuera && !ventiladorCitaRenovacion(vivo.estado?.actuadores.ventilador, c) ? (
          <p className="meta consignas-resumen">
            Renovación del aire: {duracion(c.renovacion.duracion_s)} cada {duracion(c.renovacion.periodo_s)}
          </p>
        ) : null}
      </Seccion>
    ),

    diagnostico: () => (
      <Seccion id="diagnostico" titulo="Diagnóstico" className="panel" data-estacion={estacion.nombre}>
        <p className="meta" data-identidad>
          {estacion.direccion} · {estacion.mac} · firmware {vivo.estado?.version ?? estacion.version_firmware ?? "?"} ·{" "}
          {estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
        </p>
        {vivo.estado ? (
          <Tarjeta variante={conexion === "desconectada" ? "caducada" : "normal"}>
            {conexion === "desconectada" ? (
              <p className="meta">Último estado conocido, ya no es actual:</p>
            ) : null}
            {/* Todo: las medidas derivadas (punto de rocío, VPD) y el pie con el diagnóstico de la placa. */}
            <TarjetaEstado estado={vivo.estado} consignas={c} funciones={vivo.funciones} vista="profundo" />
          </Tarjeta>
        ) : (
          <Vacio>La estación todavía no ha respondido: su diagnóstico sale en cuanto lo haga.</Vacio>
        )}
        <p className="meta" data-enlace-placa>
          Sus sensores, sus salidas y su salud en el último mes, en{" "}
          <Link href={rutaPlaca(estacion.id)}>Placa y composición</Link>.
        </p>
      </Seccion>
    ),

    pausa: () => (
      <SeccionPausa
        estacion={estacion}
        pausa={vivo.estado?.pausa}
        conexion={conexion}
        fuera={fuera}
        vista={vista}
      />
    ),

    servicio: () => (
      <SeccionServicio
        estacion={estacion}
        fuera={vivo.estado?.fuera_de_servicio}
        conexion={conexion}
        vista={vista}
      />
    ),

    anotar: () =>
      cultivo ? (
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
      ) : null,

    cultivo: () => (
      <Seccion
        id="cultivo"
        titulo="Cultivo"
        acciones={<Link href={`/cultivos?estacion=${estacion.id}`}>Todos los cultivos</Link>}
      >
        {cultivos.length > 0 ? (
          <>
            {cultivos.length > 1 ? (
              <p className="ayuda-seccion" data-ayuda-seccion data-comparten-caja>
                {cultivos.length} cultivos comparten esta caja y su clima. Las consignas las lleva el que manda: sus
                cambios de fase programados aplican su perfil; los de los demás solo se anotan en su diario.
              </p>
            ) : null}
            {cultivos.map((cultivo) => {
              const linea = lineas.get(cultivo.id) ?? null;
              return (
                <Tarjeta
                  variante="destacada"
                  data-cultivo={cultivo.nombre}
                  key={cultivo.id}
                  nivel={3}
                  titulo={<Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>}
                  junto={
                    cultivos.length > 1 && cultivo.manda === 1 ? (
                      <Chip tono="exito" data-manda>
                        Manda en las consignas
                      </Chip>
                    ) : null
                  }
                >
                  <p className="meta">
                    Día {diasTranscurridos(cultivo.inicio, hasta_s, zona)}
                    {cultivo.especie ? ` · ${cultivo.especie}` : ""}
                    {cultivo.sustrato ? ` · ${cultivo.sustrato}` : ""} · {resumenCosecha(cultivo)}
                  </p>
                  {linea ? (
                    <p className="meta" data-linea-de-tiempo>
                      {linea.actual ? (
                        <>
                          Fase: <strong>{linea.actual.nombre}</strong>, día {linea.actual.dia}
                          {linea.actual.de !== null ? ` de ${linea.actual.de}` : ""}
                          {linea.actual.estado === "pendiente"
                            ? " (sus consignas aún no se han aplicado)"
                            : linea.actual.estado === "fallida"
                              ? " (sus consignas no se pudieron aplicar)"
                              : ""}
                          .
                        </>
                      ) : (
                        "Todavía no ha empezado ninguna fase."
                      )}
                      {linea.siguiente ? (
                        <>
                          {" "}
                          Siguiente: <strong>{linea.siguiente.nombre}</strong>, el{" "}
                          <time dateTime={new Date(linea.siguiente.cuando * 1000).toISOString()}>
                            {fechaHora.format(new Date(linea.siguiente.cuando * 1000))}
                          </time>
                          .
                        </>
                      ) : (
                        " Es la última fase de la receta."
                      )}
                    </p>
                  ) : null}
                </Tarjeta>
              );
            })}
            <p className="meta" data-plazas>
              {plazasLibres > 0 ? (
                <>
                  {plazasLibres === 1 ? "Queda una plaza libre" : `Quedan ${plazasLibres} plazas libres`} en la caja.{" "}
                  <Link href={enlaceNuevoCultivo(estacion.id)}>Empezar otro cultivo aquí</Link>
                </>
              ) : (
                `La caja tiene ${estacion.plazas === 1 ? "su plaza ocupada" : `sus ${estacion.plazas} plazas ocupadas`}.`
              )}
            </p>
          </>
        ) : (
          <Vacio
            para="El cultivo de la caja: su fase, su día y, si manda, las consignas que pone su receta."
            accion={
              <BotonEnlace href={enlaceNuevoCultivo(estacion.id)} variante="secundario">
                Empezar un cultivo aquí
              </BotonEnlace>
            }
          >
            No hay ningún cultivo en curso en esta estación.
          </Vacio>
        )}
      </Seccion>
    ),

    plazas: () => (
      <Seccion id="plazas" titulo="Plazas" ayuda={<Ayuda>Cuántos cultivos caben a la vez en la caja. Comparten su clima: las consignas las lleva el que manda.</Ayuda>}>
        <FormularioPlazas estacionId={estacion.id} plazas={estacion.plazas} maximo={PLAZAS.maximo} />
      </Seccion>
    ),

    historico: () => {
      let retencion: number | null = null;
      if (profundo) {
        try {
          retencion = leerRetencion();
        } catch {
          // Un valor que no vale no borra nada (se avisa en el registro al arrancar).
        }
      }
      // Solo en «Histórico»: recorre los minutos del periodo (con caché de un minuto).
      const actividad = profundo ? actividadEnCache(estacion.id, desde_s, hasta_s, zona) : null;
      return (
        <Seccion
          id="historico"
          titulo="Histórico"
          acciones={
            profundo ? (
              <nav className="rangos" aria-label="Periodo">
                {(Object.keys(RANGOS_HISTORICO) as RangoHistorico[]).map((r) => (
                  <Link
                    key={r}
                    href={enlaceCon(ruta, { rango: r === "24h" ? undefined : r })}
                    aria-current={r === rango ? "page" : undefined}
                    scroll={false}
                  >
                    {RANGOS_HISTORICO[r].etiqueta}
                  </Link>
                ))}
              </nav>
            ) : null
          }
          ayudaAbajo
          ayuda={
            profundo ? (
              <p className="meta" data-leyenda-historico>
                Línea: valor medido{rango === "24h" ? " (una lectura por minuto)" : ", promediado"}. Franja: objetivo ±
                banda de la consigna en cada momento; en CO₂, línea discontinua del máximo. Los huecos son ratos en que
                la estación estaba apagada, o la web sin que la estación guardara esas lecturas. Barras bajo cada
                gráfica: parte del tiempo en que estuvo encendido cada actuador{rango === "24h" ? "; los ciclos se cuentan por minuto" : ""}. Líneas verticales: cambios
                de fase (▼) y cosechas (●) del diario de cultivo. Horas en la zona {zona}.
                {RANGOS_HISTORICO[rango].horario
                  ? " En 90 días y 1 año los puntos son medias de 3 h y de un día (de medianoche a medianoche en esa zona) hechas con el resumen de cada hora."
                  : ""}
                {retencion !== null && !RANGOS_HISTORICO[rango].horario && segundos > retencion * 86_400
                  ? ` Las lecturas por minuto se guardan ${retencion} ${retencion === 1 ? "día" : "días"}: para ver más atrás, usa 90 días o 1 año.`
                  : ""}
              </p>
            ) : null
          }
        >
          {puntos.length === 0 ? (
            <Vacio>
              Todavía no hay histórico en este periodo. Mientras la web está en marcha guarda una lectura por minuto
              de cada estación que responde.
            </Vacio>
          ) : null}
          <div className="graficas">
            <Grafica
              titulo="Humedad relativa"
              unidad="%"
              decimales={1}
              minimoRango={10}
              campo="humedad_pct"
              consigna={{ tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" }}
              tono="hr"
              actuadores={franjas("atomizador_a", "atomizador_b")}
              {...comun}
            />
            <Grafica
              titulo="CO₂"
              unidad="ppm"
              decimales={0}
              minimoRango={200}
              campo="co2_ppm"
              consigna={{ tipo: "maximo", maximo: "co2_maximo_ppm" }}
              tono="co2"
              actuadores={franjas("ventilador")}
              {...comun}
            />
            <Grafica
              titulo="Temperatura"
              unidad="°C"
              decimales={1}
              minimoRango={4}
              campo="temperatura_c"
              consigna={{ tipo: "banda", objetivo: "t_objetivo_c", banda: "t_banda_c" }}
              segunda={{ campo: "sustrato_c", nombre: "Sustrato", nombrePrincipal: "Aire" }}
              tono="temp"
              actuadores={franjas("calentador")}
              {...comun}
            />
            {profundo ? (
                <Grafica
                  titulo="Déficit de presión de vapor"
                  unidad="kPa"
                  decimales={2}
                  minimoRango={0.2}
                  id="vpd"
                  serie={serieVpd(puntos)}
                  consigna={{ tipo: "ninguna" }}
                  tono="vpd"
                  nota={
                    "Lo que le falta al aire para saturarse, calculado con la temperatura y la humedad: cuanto más bajo, menos se seca el cultivo." +
                    (rango === "24h"
                      ? ""
                      : " Con promedios es una aproximación: sale de la media de temperatura y de humedad de cada tramo.")
                  }
                  {...comun}
                />
            ) : null}
          </div>
          <p className="meta" data-enlace-graficas>
            <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango })}>Abrir este periodo en el explorador de gráficas</Link>
            : otras cajas a la vez, más magnitudes, fechas libres y acercar un tramo. Para ver lo que se repite cada día
            y cuánto tiempo pasa la caja en cada valor:{" "}
            <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rangoPatrones, tipo: "calor" })} data-enlace-patron="calor">
              mapa de calor por día y hora
            </Link>{" "}
            y{" "}
            <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rangoPatrones, tipo: "distribucion" })} data-enlace-patron="distribucion">
              distribución
            </Link>
            .
          </p>
          {profundo ? (
            <div className="bloque-actividad-estacion" id="actividad">
              <h3>Actividad</h3>
              <p className="ayuda-seccion" data-ayuda-seccion>
                Cuánto trabajó cada salida en este periodo y, con la potencia y el caudal puestos en «Placa y composición»,
                la energía y el agua que gastó (estimadas).
              </p>
              <BloqueActividad
                id="actividad-estacion"
                actividad={actividad!}
                enlaceConsumo={`${rutaPlaca(estacion.id)}#consumo`}
                deposito={actividad!.deposito}
                deposito_h={actividad!.deposito_h}
                cultivos={actividad!.cultivos.map((c) => ({
                  id: c.cultivo_id,
                  nombre: c.nombre,
                  energia_kwh: c.energia_kwh,
                  agua_l: c.agua_l,
                  coste: c.coste,
                  compartido: c.compartido,
                }))}
                graficas={rango !== "24h"}
              />
              <p className="meta" data-enlace-actividad>
                <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rango === "24h" ? "7d" : rango, tipo: "actividad" })}>
                  Actividad en el explorador de gráficas
                </Link>
                : varias cajas a la vez y fechas libres.
              </p>
            </div>
          ) : null}
          {profundo ? (
            <>
              <div className="exportar">
                <p>
                  Descargar las lecturas de cada minuto, sin promediar, en CSV:{" "}
                  <a href={`/estaciones/${estacion.id}/exportar.csv`} download>
                    últimos 30 días
                  </a>{" "}
                  o entre dos fechas.
                  {retencion !== null
                    ? ` Solo quedan las de los últimos ${retencion} ${retencion === 1 ? "día" : "días"}: si pides fechas anteriores, el archivo sale incompleto y su nombre termina en «-incompleto».`
                    : ""}
                </p>
                <form className="fila" action={`/estaciones/${estacion.id}/exportar.csv`} method="get">
                  <label>
                    Desde <input type="date" name="desde" required />
                  </label>
                  <label>
                    hasta <input type="date" name="hasta" required />
                  </label>
                  <Boton type="submit" variante="secundario">
                    Descargar CSV
                  </Boton>
                </form>
              </div>
            </>
          ) : null}
        </Seccion>
      );
    },

    consignas: () => <SeccionConsignas estacion={estacion} consignas={c} />,

    nombre: () => (
      <SeccionNombre
        estacion={estacion}
        otrosNombres={listarEstaciones()
          .filter((e) => e.id !== estacion.id)
          .map((e) => e.nombre_red)}
        conexion={conexion}
      />
    ),

    token: () => (
      <Seccion
        id="token"
        titulo="Token de la estación"
        ayuda={
          <Ayuda>
            {loPide
              ? "Esta estación solo acepta cambios de consignas, de ajustes, calibraciones del CO₂, pausas, cambios de servicio y de nombre con su token. Verla no lo necesita."
              : "Esta estación no pide token ahora mismo, pero la web guarda uno suyo: se manda con cada cambio. Quítalo si ya no lo usa."}
            {loPide && estacion.tiene_token ? " La web tiene uno guardado." : ""}
          </Ayuda>
        }
      >
        <FormularioToken estacionId={estacion.id} tieneToken={estacion.tiene_token} loPide={loPide} />
      </Seccion>
    ),

    // Los ajustes de la instalación no los guarda el recolector: salen de una caché de un
    // minuto por estación, no de una petición a la placa en cada refresco de 5 s. Es lo
    // único del panel que pregunta a la placa, y solo en «Configuración» o en el panel derecho.
    instalacion: async () => {
      const { ajustes, error: errorAjustes, composicion } = await ajustesDelPanel(estacion, conexion);
      return (
        <SeccionInstalacion
          estacion={estacion}
          ajustes={ajustes}
          errorAjustes={errorAjustes}
          {...(composicion ? { composicion } : {})}
          sensorConfigurado={vivo.estado?.sensores.scd40.configurado}
        />
      );
    },

    // Lo lee el recolector (como las consignas): no pregunta a la placa.
    funciones: () => (
      <SeccionFunciones estacion={estacion} estado={vivo.estado ?? null} funciones={vivo.funciones} consignas={c} />
    ),

    // «Placa y composición»: lo del día a día arriba (salidas y sensores con su pieza, pin,
    // conmutador y estado), lo demás plegado debajo. La placa se pregunta una sola vez (con las
    // mismas cachés de un minuto que «Instalación»), y se apunta lo que haya cambiado sin pasar
    // por la web, en su composición y en el equipo del inventario.
    salidas: async () => {
      const [datos, { piezas }] = await Promise.all([datosPlaca(), composicionLeida()]);
      return <BloqueSalidas datos={datos} vista={vista} zona={zona} piezas={piezas} />;
    },

    sensores: async () => {
      const [datos, { piezas }] = await Promise.all([datosPlaca(), composicionLeida()]);
      return <BloqueSensores datos={datos} vista={vista} zona={zona} piezas={piezas} />;
    },

    piezas: async () => {
      const [{ ajustes, error, composicion }, datos, { piezas }] = await Promise.all([
        ajustesDelPanel(estacion, conexion),
        datosPlaca(),
        composicionLeida(),
      ]);
      return (
        <SeccionComposicion
          estacion={estacion}
          {...(composicion ? { composicion } : {})}
          error={error}
          ficha={datos.placa.ficha}
          piezas={piezas}
          {...(ajustes?.ventilador_potencia_pct !== undefined ? { potenciaVentilador: ajustes.ventilador_potencia_pct } : {})}
          {...(ajustes?.deposito_sensor !== undefined ? { depositoSensor: ajustes.deposito_sensor } : {})}
        />
      );
    },

    cambios: () => (
      <SeccionCambiosComposicion
        estacionId={estacion.id}
        cambios={listarCambios(estacion.id)}
        zona={zona}
        conPrueba={tieneCapacidad(estacion, CAPACIDADES.prueba)}
      />
    ),

    // La corrección del SHT45: los ajustes, de la caché del panel; la ayuda, de la
    // comparación que ya calcula «Salud».
    correccion: async () => {
      const [datos, leidos] = await Promise.all([datosPlaca(), ajustesDelPanel(estacion, conexion)]);
      const correccion = datosCorreccion(estacion, datos.enVivo ? datos.vivo.estado : null, leidos, saludPlaca(datos).comparaciones);
      return (
        <Seccion
          id="correccion"
          titulo="Corrección de calibración del SHT45"
          ayuda={
            <Ayuda larga vista={vista}>
              Lo que se suma a la humedad y a la temperatura que mide el SHT45. La estación regula con el valor corregido
              y el histórico lo guarda así.
            </Ayuda>
          }
        >
          {correccion.disponible ? (
            <FormularioCorreccion
              estacionId={estacion.id}
              nombre={estacion.nombre}
              ajustes={correccion.ajustes}
              medido={correccion.medido}
              corregido={correccion.corregido}
              ayudas={correccion.ayudas}
              dias={DIAS_SALUD}
            />
          ) : (
            <NoDisponible data-sin-correccion={correccion.motivo}>{correccion.texto}</NoDisponible>
          )}
        </Seccion>
      );
    },

    consumo: async () => {
      const datos = await datosPlaca();
      // Las salidas a las que poner consumo: las de la ficha y el estado y, si la placa no
      // responde, las añadidas de la última composición vista (src/lib/composicion.ts).
      const salidasConsumo = [
        ...datos.salidas.map((x) => ({ id: x.id, funcion: x.funcion })),
        ...Object.entries(fotoVista(estacion.id) ?? {})
          .filter(([id, f]) => typeof f.funcion === "string" && !datos.salidas.some((x) => x.id === id))
          .map(([id, f]) => ({ id, funcion: f.funcion as string })),
      ];
      return (
        <Seccion
          id="consumo"
          titulo="Consumo de las salidas"
          className="bloque-placa"
          acciones={
            <Link href={enlaceCon(rutaPagina(estacion.id, "historico"), { rango: "30d" }, "actividad")} data-enlace-actividad>
              Ver la actividad
            </Link>
          }
          ayuda={
            <Ayuda>
              Lo que gasta cada salida encendida, para estimar la energía y el agua en la actividad de la caja (histórico,
              explorador de gráficas e informe semanal). Mira la etiqueta o la hoja del fabricante; el caudal de un
              atomizador se mide con lo que baja el depósito en una hora encendido. El ventilador, a plena potencia: con
              PWM se cuenta la parte que gira. Vacío: sin estimar. Lo guarda la web, no la placa.
            </Ayuda>
          }
        >
          <FormularioConsumo
            estacionId={estacion.id}
            consumo={leerConsumo(estacion.id)}
            instaladas={Object.fromEntries(datos.salidas.map((x) => [x.id, x.instalada]))}
            salidas={salidasConsumo}
          />
        </Seccion>
      );
    },

    esquema: async () => <BloqueEsquema datos={await datosPlaca()} vista={vista} zona={zona} />,

    placa: async () => <BloquePlaca datos={await datosPlaca()} vista={vista} zona={zona} />,

    salud: async () => {
      const datos = await datosPlaca();
      return <BloqueSalud salud={saludPlaca(datos)} nombre={estacion.nombre} vista={vista} zona={zona} />;
    },

    mantenimiento: () => (
      <SeccionMantenimiento
        estacionId={estacion.id}
        estado={mantenimiento}
        deposito_h={duracionDeposito(estacion.id)}
        zona={zona}
      />
    ),

    tareas: () => (
      <Seccion id="tareas" titulo="Tareas de esta caja">
        <BloqueTareas
          tareas={tareasPendientes({ estacionId: estacion.id })}
          ahora_s={ahoraSegundos()}
          zona={zona}
          tipo="mantenimiento"
          estacionId={estacion.id}
          vacio="No hay tareas pendientes para esta caja."
        />
      </Seccion>
    ),

    prueba: () => <SeccionPrueba estacion={estacion} estado={vivo.estado ?? null} conexion={conexion} />,

    firmware: () => {
      const sinOta = estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.ota);
      // Lo que la web tiene para ofrecer (SETOPS_FIRMWARE_DIR) y si a esta estación le toca.
      const disponible = firmwareDisponible();
      const pendiente = actualizacionPara(estacion, disponible);
      return (
        <Seccion id="firmware" titulo="Firmware">
          <p>
            Versión instalada: <strong>{vivo.estado?.version ?? estacion.version_firmware ?? "desconocida"}</strong>
          </p>
          {sinOta ? (
            <NoDisponible>
              El firmware de esta estación no admite la actualización por WiFi (capacidad <code>ota</code>, desde la
              versión 0.3.0). Hay que flashearla una vez por USB; las siguientes ya se pueden hacer desde aquí.
            </NoDisponible>
          ) : (
            <>
              <Aviso tono="aviso" className="aviso-de-pagina">
                <p>
                  <strong>Mientras se actualiza, la caja no controla:</strong> apaga los atomizadores, el ventilador y el
                  calentador hasta que arranca con el firmware nuevo (unos 15–30 s de subida y unos segundos de
                  reinicio).
                </p>
                <p>
                  <strong>No cortes la alimentación de la caja</strong> durante la actualización ni en el minuto
                  siguiente: el firmware nuevo queda a prueba 60 s y, si se reinicia en ese rato, vuelve solo al
                  anterior.
                </p>
              </Aviso>
              {pendiente ? (
                <div data-actualizacion={pendiente.version}>
                  <h3>Hay una versión nueva: {pendiente.version}</h3>
                  <FormularioActualizar estacionId={estacion.id} version={pendiente.version} tieneClave={estacion.tiene_clave_ota} />
                </div>
              ) : disponible ? (
                <p data-al-dia>
                  Está al día: la web no tiene un firmware más nuevo (el último es el {disponible.version}).
                </p>
              ) : (
                <p className="meta" data-sin-carpeta>
                  La web no tiene firmwares que ofrecer: para actualizar con un clic o sola, deja los{" "}
                  <code>setops-firmware-X.Y.Z.bin</code> en la carpeta de <code>SETOPS_FIRMWARE_DIR</code> (ver
                  Sistema). Mientras tanto se puede subir el archivo a mano, abajo.
                </p>
              )}
              <h3>Actualizaciones automáticas</h3>
              <p className="ayuda-seccion" data-ayuda-seccion>
                {estacion.ota_auto
                  ? "La web actualiza sola esta estación cuando hay un firmware nuevo."
                  : estacion.tiene_clave_ota
                    ? "La web recuerda la contraseña de actualización: se actualiza con un clic. No lo hace sola."
                    : "La web no guarda la contraseña de actualización de esta estación: hay que escribirla en cada actualización."}
              </p>
              <FormularioPreferenciasOta estacionId={estacion.id} tieneClave={estacion.tiene_clave_ota} auto={estacion.ota_auto} />
              <Plegable resumen="Subir un archivo de firmware a mano">
                <FormularioFirmware estacionId={estacion.id} maximoBytes={TAMANO_MAXIMO_FIRMWARE} />
              </Plegable>
            </>
          )}
        </Seccion>
      );
    },

    eventos: () => (
      <Seccion
        id="eventos"
        titulo="Eventos"
        acciones={
          eventos.total > 0 ? (
            <Link href={`${base}/eventos`}>
              {eventos.total > eventos.eventos.length ? `Ver los ${eventos.total} eventos` : "Ver en su página"}
            </Link>
          ) : null
        }
      >
        {eventos.eventos.length === 0 ? (
          <Vacio>
            Todavía no hay eventos. Aquí aparecen las desconexiones, los fallos de sensor, los reinicios, las pausas,
            las pruebas de salida, los cambios de servicio y los cambios de consignas desde que la web la vigila.
          </Vacio>
        ) : (
          <ListaEventos eventos={eventos.eventos} zona={zona} />
        )}
      </Seccion>
    ),

    arranques: () => (
      <SeccionArranques registro={recolector().registroArranques(estacion.id)} url={{ ruta, parametros, ancla: "arranques" }} />
    ),

    alertas: () => {
      // Las últimas resueltas, en una tabla de 10 por página que se filtra y se ordena en memoria.
      const resueltas = alertasResueltas(estacion.id, ALERTAS_RESUELTAS);
      return (
        <Seccion
          id="alertas"
          titulo="Alertas"
          ayuda={
            <>
          <Ayuda>
            {alertas.length === 0
              ? "Ahora no hay ninguna alerta activa en esta estación."
              : "Las alertas activas están arriba, bajo el nombre de la estación."}{" "}
            Salta una cuando algo lleva mal más que su espera: sin conexión, fallo de sensor, humedad, temperatura o
            CO₂ fuera de consigna, un actuador que llega a su tiempo máximo una y otra vez, un reinicio por perro
            guardián o caída de tensión o más de 3 arranques en 24 h. Con la caja fuera de servicio solo saltan las de
            conexión, fallo de sensor y reinicio.
          </Ayuda>
          <Ayuda larga>
            También avisa de lo que no es un fallo declarado pero huele a avería: un sensor congelado (la humedad o la
            temperatura repiten el mismo valor 45 min con los atomizadores o el calentador encendidos), los dos
            sensores que discrepan (más de 3 °C entre el SHT45 y el SCD40 durante 30 min), el CO₂ que no baja (el
            ventilador encendido casi toda la última media hora sin que baje 50 ppm: filtro saturado o ventilador
            parado), la WiFi débil (por debajo de −80 dBm durante 30 min) y los atomizadores forzados (en las últimas
            3 h, más del doble de lo habitual a esa hora en los 7 días anteriores con la misma consigna: depósito bajo
            o fuga de humedad).
          </Ayuda>
          <Ayuda>
            Y recuerda el mantenimiento: rellenar el depósito, cambiar el filtro o los discos, calibrar el CO₂ o limpiar la
            caja cuando pasa su recordatorio. Esas salen arriba como aviso y se resuelven al pulsar «Hecho hoy» en{" "}
            <Link href={enlaceCon(rutaSeccion(estacion.id, "mantenimiento"), {}, "mantenimiento")}>
              Mantenimiento
            </Link>
            .
          </Ayuda>
            </>
          }
        >
          {resueltas.length > 0 ? (
            <>
              <h3>Resueltas</h3>
              <AlertasResueltas alertas={resueltas} zona={zona} url={{ ruta, parametros, ancla: "alertas" }} />
            </>
          ) : null}
        </Seccion>
      );
    },

    informe: () => (
      <Seccion
        id="informe"
        titulo="Informe semanal"
        ayuda={
          <Ayuda>
            Lo que pasó cada semana, de lunes a domingo: tiempo en consigna, medias y extremos, horas de cada actuador,
            alertas, reinicios y el cultivo.
          </Ayuda>
        }
      >
        <p>
          <Link href={`/informes#estacion-${estacion.id}`}>Ver el informe de la última semana</Link>.
        </p>
      </Seccion>
    ),

    quitar: () => (
      <Seccion
        id="quitar"
        titulo="Quitar esta estación"
        ayuda={
          <Ayuda>
            La web deja de vigilarla y borra su histórico, sus eventos, sus alertas, su mantenimiento y sus cultivos. La estación sigue
            funcionando sola. Antes de borrar nada se enseña lo que se pierde y se pide confirmación.
          </Ayuda>
        }
      >
        <p>
          <Link href={`${base}/quitar`} className="discreto">
            Quitar de la lista…
          </Link>
        </p>
      </Seccion>
    ),
  };

  // Las salidas cambiadas sin probar: con alguna, «Cambios» se pinta abierta.
  const sinProbar = pagina === "composicion" ? salidasSinProbar(estacion.id) : [];
  // Arriba de «Placa y composición»: los avisos de la placa y por qué falta su ficha.
  const cabezaPlaca = pagina === "composicion" ? await datosPlaca() : null;

  // Un enlace al ancla de una sección plegada (o a algo de dentro) la abre.
  const conPlegadas = grupos.some((g) => g.secciones.some((s) => SECCIONES_PLEGADAS.has(s.id as IdSeccionEstacion)));

  const pintados = await Promise.all(
    grupos.map(async (g) => ({
      ...g,
      nodos: await Promise.all(g.secciones.map((s) => contenido[s.id as IdSeccionEstacion]())),
    })),
  );

  return (
    <>
      <CabeceraSeccion
        className="cabecera-estacion"
        data-estacion={estacion.nombre}
        data-pagina={pagina}
        titulo={estacion.nombre}
        junto={
          <>
            {fuera ? <InsigniaFueraDeServicio /> : null}
            <EstadoConexion conexion={conexion} />
            <AutoRefresco segundos={5} datos={ahora} zona={zona} ambito={{ estaciones: [estacion.id] }} />
          </>
        }
        acciones={
          abribles.some((x) => BOTONES_DE_PANEL[x.id as IdSeccionEstacion]) ? (
            <span className="botones-panel" data-botones-panel>
              {(Object.keys(BOTONES_DE_PANEL) as IdSeccionEstacion[])
                .flatMap((id) => abribles.filter((x) => x.id === id))
                .map((x) => (
                  <EnlacePanel key={x.id} ruta={ruta} parametros={parametros} panel={x.id}>
                    {BOTONES_DE_PANEL[x.id as IdSeccionEstacion]}
                  </EnlacePanel>
                ))}
            </span>
          ) : null
        }
        pestanas={pestanasEstacion(estacion.id)}
        actual={pagina}
        etiqueta="Subsecciones de la estación"
      />

      {actualizacionPendiente && !estacion.ota_auto ? (
        <Aviso tono="info" como="p" className="aviso-de-pagina" data-firmware-pendiente={actualizacionPendiente.version}>
          Hay un firmware nuevo para esta estación ({actualizacionPendiente.version}; tiene el{" "}
          {estacion.version_firmware ?? "?"}).{" "}
          <Link href={enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware")}>Actualizar</Link>
        </Aviso>
      ) : null}

      {pagina === "ahora" ? (
        // Anclas de cuando todo el panel era esta página: cada una, a su subpágina.
        <RedirigirAncla
          destinos={Object.fromEntries(
            SECCIONES_ESTACION.map((s) => [s.id, rutaSeccion(estacion.id, s.id)] as const).filter(([, r]) => r !== ruta),
          )}
        />
      ) : null}

      <div className="con-pestanas">
        <div className="contenido-pagina" data-pagina-estacion={pagina}>
          {conPlegadas ? <AbrirPlegada /> : null}
          {cabezaPlaca ? (
            <>
              <AvisosPlaca avisos={cabezaPlaca.avisos} />
              <NotaSinFicha datos={cabezaPlaca} zona={zona} />
              {/* Lo que está en otras páginas, y aparte los atajos a lo plegado de más abajo. */}
              <p className="fila hueco-2 enlaces-placa" data-enlace-armado>
                <Link href={rutaArmado(estacion.id)}>Armado: materiales, esquema y pasos de montaje</Link>
                <Link href="/inventario#equipo">Equipo en el inventario</Link>
              </p>
              <p className="fila hueco-2 enlaces-placa atajos-plegadas" data-atajos-plegadas>
                <span className="meta">Más abajo:</span>
                <a href="#piezas">Cambiar la composición</a>
                <a href="#correccion">Corregir el SHT45</a>
                <a href="#consumo">Consumo</a>
                <a href="#esquema">Esquema</a>
                <a href="#salud">Salud</a>
              </p>
            </>
          ) : null}
          {pagina === "mantenimiento" ? (
            <p className="meta" data-enlace-placa>
              El hardware de esta caja (la placa, sus sensores y sus salidas):{" "}
              <Link href={rutaPlaca(estacion.id)}>Placa y composición</Link>. Para pegar en
              la caja, su <Link href={`/estaciones/${estacion.id}/etiqueta`} data-enlace-etiqueta>etiqueta con QR</Link>.
            </p>
          ) : null}
      {pintados.map((g) => (
        <div
          key={g.id}
          className="grupo-estacion"
          data-grupo={g.id}
          role="group"
          aria-label={g.conTitulo && g.titulo !== titulo ? undefined : g.titulo}
          aria-labelledby={g.conTitulo && g.titulo !== titulo ? `grupo-${g.id}` : undefined}
        >
          {/* El título del grupo no repite el de la pestaña marcada («Configuración» bajo «Configuración»). */}
          {g.conTitulo && g.titulo !== titulo ? (
            <p className="titulo-grupo" id={`grupo-${g.id}`}>
              {g.titulo}
            </p>
          ) : null}
          {g.secciones.map((s, i) =>
            SECCIONES_PLEGADAS.has(s.id as IdSeccionEstacion) ? (
              <SeccionPlegable
                key={s.id}
                id={s.id}
                titulo={s.titulo}
                abierta={s.id === "cambios" && sinProbar.length > 0}
                resumen={resumenPlegada(s.id as IdSeccionEstacion, sinProbar.length)}
              >
                {g.nodos[i]}
              </SeccionPlegable>
            ) : (
              <Fragment key={s.id}>{g.nodos[i]}</Fragment>
            ),
          )}
        </div>
      ))}
        </div>
      </div>

      {enPanel ? (
        <PanelDerecho id={enPanel.id} titulo={enPanel.titulo} subtitulo={estacion.nombre} ruta={ruta} parametros={parametros}>
          {await contenido[enPanel.id as IdSeccionEstacion]()}
        </PanelDerecho>
      ) : null}
    </>
  );
}
