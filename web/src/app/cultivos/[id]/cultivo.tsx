import Link from "@/app/componentes/enlace";
import { Boton, BotonEnlace, clasesBoton } from "@/app/componentes/boton";
import { notFound } from "next/navigation";
import {
  MOTIVOS_CIERRE_CORTOS,
  TIPOS_ANOTACION,
  ahoraSegundos,
  cultivoConTotales,
  cultivosEnCurso,
  diasTranscurridos,
  estanciasDe,
  fechaFormulario,
  fechaHoraFormulario,
  gramos,
  listarAnotaciones,
  rendimiento,
} from "@/lib/cultivos";
import { buscarEstacion, listarEstaciones } from "@/lib/estaciones";
import { recolector } from "@/lib/recolector";
import { alertasActivas } from "@/lib/alertas";
import { climaCultivoEnCache, estadisticasCultivo } from "@/lib/estadisticas";
import { flujoDelCultivo } from "@/lib/flujo";
import { historicoEnCache } from "@/lib/historico";
import { progresoFase } from "@/lib/panel-cultivos";
import { fotosDeCultivo } from "@/lib/fotos";
import { medidasMiniatura } from "@/lib/fotos-formato";
import { buscarAnotaciones, etiquetasDe, etiquetasUsadas, galeriaDeCultivo, textoClima, type FotoGaleria } from "@/lib/diario";
import {
  alternarComparacion,
  describirFiltro,
  hayFiltro,
  textoResultado,
  leerComparacion,
  leerFiltroDiario,
  parametrosFiltro,
} from "@/lib/diario-filtro";
import { listarPerfiles } from "@/lib/perfiles";
import { ESTADOS_PROGRAMACION, listarProgramaciones, type EstadoProgramacion } from "@/lib/programaciones";
import { lineaDeTiempo, recetaPorNombre } from "@/lib/recetas";
import {
  PAGINAS_CULTIVO,
  SECCIONES_CULTIVO,
  enlaceAnotar,
  enlaceNuevoCultivo,
  nivelDePaginaCultivo,
  pestanasCultivo,
  rutaInformeCultivo,
  rutaPaginaCultivo,
  rutaSeccionCultivo,
  seccionesCultivo,
  type IdSeccionCultivo,
  type PaginaCultivo,
} from "@/lib/secciones-cultivo";
import { enlaceComparar } from "@/lib/comparar";
import { enlaceAGraficas } from "@/lib/explorador";
import { lineaDeVida } from "@/lib/linea-de-vida";
import { marcasExplorador } from "@/lib/explorador-datos";
import { micelioDeCultivo, resumenMicelio } from "@/lib/micelio-datos";
import { consumoDeCultivo, leerPrecioKwh } from "@/lib/actividad-datos";
import { costeDeCultivo, textoCantidad, textoCoste as textoCosteInsumos } from "@/lib/inventario";
import { zonaHoraria } from "@/lib/zona-horaria";
import { estadoCiclo } from "@/lib/ciclo";
import { CicloDiaNoche } from "@/app/componentes/ciclo-dia-noche";
import { TablaClima } from "../../componentes/clima-cultivo";
import { LineaDeVidaCultivo } from "../../componentes/linea-de-vida";
import { ResumenActividadMicelio, SeccionMicelio } from "../../componentes/micelio";
import { BarrasOleadas, TablaRendimiento, nombreOleada } from "../../componentes/rendimiento-cultivo";
import { borrar, borrarAnotacion, borrarFoto, cancelarFase } from "../acciones";
import {
  BotonMandar,
  FormularioCambioFase,
  FormularioSalidas,
  FormularioAnotacion,
  FormularioCierre,
  FormularioTraslado,
  FormularioCultivo,
  FormularioProgramacion,
} from "../../componentes/formularios-cultivo";
import { InsigniaCultivo, dias, porcentaje } from "../../componentes/lista-cultivos";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { cargarVista } from "@/lib/vista-activa";
import { seccionOculta } from "@/lib/vistas-estado";
import { RedirigirAncla } from "../../componentes/redirigir-ancla";
import { Ayuda, NoDisponible, Seccion, Vacio } from "../../componentes/compartidos";

import { BotonConfirmar } from "../../componentes/boton-confirmar";
import { EnlacePanel, PanelDerecho, panelPedido } from "../../componentes/panel-derecho";
import { SeccionConsignas } from "../../componentes/seccion-consignas";
import { AlertasActivas } from "../../componentes/alertas";
import { ArrastrarFases } from "../../componentes/arrastrar-fases";
import { Avisos, EstadoConexion } from "../../componentes/avisos";
import { FlujoReceta } from "../../componentes/flujo-receta";
import { BloqueTareas } from "../../componentes/tareas";
import { tareasPendientes } from "@/lib/tareas";
import { TarjetaEstado } from "../../componentes/tarjeta-estado";
import { ArbolGenealogia, AvisoContaminacionHermanos } from "../../componentes/genealogia";
import { valoresOrigen } from "@/lib/origen-formulario";
import { GaleriaDiario, type FotoVista } from "../../componentes/galeria-diario";
import { CompararFotos } from "../../componentes/comparar-fotos";
import { AutoRefresco } from "../../componentes/auto-refresco";
import { EtiquetasAnotacion, FiltroDiarioFormulario } from "../../componentes/filtro-diario";
import { ascendencia, avisoHermanos, descendencia, hermanos, opcionesOrigen } from "@/lib/genealogia";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { Chip } from "@/app/componentes/chip";
import type { TonoChip } from "@/app/componentes/tono";
import { Plegable } from "@/app/componentes/plegable";
import { CabeceraTarjeta } from "@/app/componentes/tarjeta";
import { Tarjeta } from "@/app/componentes/tarjeta";

const TONO_PROGRAMACION: Record<EstadoProgramacion, TonoChip> = {
  pendiente: "aviso",
  aplicada: "exito",
  fallida: "peligro",
  cancelada: "neutro",
};

export type ParametrosCultivo = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function cultivoPedido(id: string) {
  return /^\d+$/.test(id) ? cultivoConTotales(Number(id)) : null;
}

/**
 * Título de la pestaña de una subpágina: el nombre del cultivo en la primera («Gírgola
 * otoño · Cultivos · setops») y, en las demás, con el suyo delante («Diario · Gírgola otoño · …»).
 */
export async function tituloCultivo(params: ParametrosCultivo["params"], pagina: PaginaCultivo): Promise<string> {
  const cultivo = cultivoPedido((await params).id);
  if (!cultivo) return "Cultivo no encontrado";
  const titulo = PAGINAS_CULTIVO.find((p) => p.id === pagina)!.titulo;
  return pagina === "resumen" ? `${cultivo.nombre} · Cultivos` : `${titulo} · ${cultivo.nombre} · Cultivos`;
}

/**
 * Un cultivo, repartido en subsecciones: cada ruta (`page.tsx`, `diario/`, `fases/`,
 * `rendimiento/` y `ajustes/`) pinta la suya con `pagina`, con la misma cabecera (pegada
 * arriba, con las pestañas; ← y → pasan de una a otra). Qué secciones hay y en qué subpágina
 * lo dice `src/lib/secciones-cultivo.ts`. Resumen (el día a día): sus datos, cómo va, sus
 * tareas y su caja. Diario: todas las anotaciones con sus fotos. Fases: los cambios de fase.
 * Rendimiento y clima: su línea de vida, lo cosechado por oleada y el clima por fases.
 * Ajustes: mandar en la caja o trasladarlo, cerrarlo, editar sus datos y borrarlo.
 * Anotar se abre en el panel derecho (`?panel=anotar`) desde cualquiera de ellas.
 */
export async function DetalleCultivo({ params, searchParams, pagina }: ParametrosCultivo & { pagina: PaginaCultivo }) {
  // La vista de este navegador (src/lib/vista-activa.ts): lo que oculta no se pinta ni se calcula.
  await cargarVista();
  const cultivo = cultivoPedido((await params).id);
  if (!cultivo) notFound();
  const parametros = await searchParams;
  // Nivel de detalle de la subpágina: «Resumen» es la del día a día; las demás llevan todo.
  const vista = nivelDePaginaCultivo(pagina);
  const profundo = vista === "profundo";
  const ruta = rutaPaginaCultivo(cultivo.id, pagina);
  // Panel derecho: las consignas de su caja (`?panel=consignas`), sin salir del cultivo, o el
  // formulario de anotar (`?panel=anotar`).
  const panel = panelPedido(parametros);
  const cajaEnPanel = cultivo.fin === null && panel === "consignas" ? buscarEstacion(cultivo.estacion_id) : null;
  const anotarEnPanel = panel === "anotar";
  const consignasDeCaja = cajaEnPanel ? (await recolector().instantanea(cajaEnPanel)).vivo.consignas : null;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  // Ciclo día y noche de su caja (src/lib/ciclo.ts), si lo hay; solo con el cultivo en curso.
  const cicloCaja = cultivo.fin === null ? estadoCiclo(cultivo.estacion_id, ahora_s, zona) : null;
  const anotaciones = listarAnotaciones(cultivo.id);
  const fotos = fotosDeCultivo(cultivo.id);
  const cosecha = rendimiento(cultivo.id, zona, undefined, ahora_s)!;
  const ultima = cosecha.oleadas.find((o) => o.oleada !== null && o.oleada === cosecha.ultima_oleada) ?? null;
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" });
  const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });
  const enCurso = cultivo.fin === null;
  const eficiencia = porcentaje(cultivo.eficiencia_pct);
  const programaciones = listarProgramaciones(cultivo.id);
  // Búsqueda en el diario (`?q=…&tipo=…`, src/lib/diario-filtro.ts): con filtro salen las
  // que lo cumplen; sin él, todas.
  const filtro = { ...leerFiltroDiario(parametros), cultivo: cultivo.id };
  const filtrado = hayFiltro(filtro);
  const busqueda = filtrado && pagina === "diario" ? buscarAnotaciones(filtro, zona) : null;
  const anotacionesVistas = busqueda ? busqueda.anotaciones : anotaciones;
  const etiquetasVistas = pagina === "diario" ? etiquetasDe(anotacionesVistas.map((a) => a.id)) : new Map<number, string[]>();
  // Para el autocompletado del formulario de anotar y el selector del filtro.
  const usadas = pagina === "diario" || anotarEnPanel ? etiquetasUsadas().map((e) => e.etiqueta) : [];
  // Su caja: las estancias (más de una si se ha trasladado) y los cultivos con los que la comparte.
  const estancias = estanciasDe(cultivo.id);
  const enLaCaja = enCurso ? cultivosEnCurso(cultivo.estacion_id) : [];
  const companeros = enLaCaja.filter((c) => c.id !== cultivo.id);
  const queManda = enLaCaja.find((c) => c.manda === 1) ?? null;
  const destinos = enCurso
    ? listarEstaciones()
        .filter((e) => e.id !== cultivo.estacion_id)
        .map((e) => {
          const ocupadas = cultivosEnCurso(e.id).length;
          return { id: e.id, nombre: e.nombre, llena: ocupadas >= e.plazas ? "sin plazas libres" : null };
        })
    : [];
  const presentes: Partial<Record<IdSeccionCultivo, boolean>> = {
    caja: enCurso || estancias.length > 1,
    programadas: enCurso || programaciones.length > 0,
    cerrar: enCurso,
    rendimiento: cosecha.cosechas > 0,
    traslado: enCurso,
  };
  // Solo las secciones de esta subpágina; las pestañas, con todas.
  // Lo que oculta la vista tampoco: ni se pinta ni se calcula (el clima, la línea de vida…).
  const pintadas = new Set(seccionesCultivo(presentes, pagina).filter((s) => !seccionOculta(s.id)).map((s) => s.id));
  // El clima del cultivo (consultas agregadas sobre sus lecturas) solo se calcula en su subpágina.
  const clima = pintadas.has("clima") ? climaCultivoEnCache(cultivo, anotaciones, ahora_s) : null;
  // Con su receta: en qué fase del grafo está y qué salidas esperan a un hito o a alguien.
  const linea = enCurso ? lineaDeTiempo(programaciones, ahora_s, zona, recetaPorNombre(cultivo.receta)) : null;
  // Su línea de vida (pestaña «Rendimiento y clima»): una consulta de clima por día vivido.
  const vida = pintadas.has("vida") ? lineaDeVida(cultivo, ahora_s, zona) : null;
  // Propuesta: la fecha de la siguiente fase de la receta; sin ella, a los 14 días del inicio
  // (incubación → fructificación) o, si ya pasaron, en una hora.
  const propuesta = linea?.siguiente?.cuando ?? Math.max(cultivo.inicio + 14 * 86_400, ahora_s + 3600);
  // «Cómo va» (Resumen): el clima de su caja ahora, con las 24 h de las minigráficas, sus
  // alertas, y cuánto del último día ha estado en consigna (en las cajas por las que pasó).
  const caja = pintadas.has("estado") && enCurso ? buscarEstacion(cultivo.estacion_id) : null;
  const vivoCaja = caja ? await recolector().instantanea(caja) : null;
  const historicoCaja = caja && vivoCaja?.conexion === "conectada" && vivoCaja.vivo.estado ? historicoEnCache(caja.id, "24h") : null;
  const alertasCaja = caja ? alertasActivas(caja.id).filter((a) => a.regla !== "mantenimiento") : [];
  const ultimoDia = pintadas.has("estado") && enCurso ? estadisticasCultivo(cultivo, Math.max(cultivo.inicio, ahora_s - 86_400), ahora_s) : null;
  const progreso = linea?.actual ? progresoFase(linea.actual.dia, linea.actual.de) : null;
  // Actividad del micelio: su serie entera (Rendimiento y clima) y la tendencia de su caja
  // en los últimos días (Cómo va).
  const micelio = pintadas.has("micelio") ? micelioDeCultivo(cultivo, ahora_s, zona) : null;
  const marcasMicelio = micelio
    ? marcasExplorador(
        micelio.cajas.map((c) => ({
          estacion: { id: c.estacion_id, nombre: c.nombre },
          tramos: [{ desde_s: c.desde_s, hasta_s: c.hasta_s }],
        })),
        cultivo.id,
      ).filter((m) => m.tipo === "fase" || m.tipo === "cosecha" || m.tipo === "traslado")
    : [];
  const tendenciaMicelio = caja ? resumenMicelio(caja.id, ahora_s, zona, cultivo.inicio) : null;
  // Lo que gastó del inventario y lo que costó; con el precio del kWh puesto, más la energía
  // estimada que le toca (src/lib/actividad-datos.ts).
  const gastoInsumos = pintadas.has("resumen") ? costeDeCultivo(cultivo.id) : null;
  const costeEnergia =
    gastoInsumos?.coste != null && leerPrecioKwh() !== null ? consumoDeCultivo(cultivo.id, { zona, ahora_s }).coste : null;
  // Su receta como flujo, con la fase en la que está (pestaña Fases).
  const flujo = pintadas.has("programadas") && enCurso ? flujoDelCultivo(cultivo, ahora_s, zona) : null;
  // Trazabilidad (src/lib/genealogia.ts): de dónde viene, qué ha salido de él, sus hermanos
  // y, si se ha contaminado, los hermanos en curso que conviene revisar.
  const linaje = pintadas.has("resumen")
    ? { asc: ascendencia(cultivo.id)!, desc: descendencia(cultivo.id), hermanos: hermanos(cultivo.id) }
    : null;
  const contaminacion = pintadas.has("resumen") ? avisoHermanos(cultivo.id) : null;
  // Galería de fotos (pestaña Diario), con las dos elegidas para comparar (`?comparar=a,b`).
  const galeria = pagina === "diario" ? galeriaDeCultivo(cultivo, zona, ahora_s) : null;
  const elegidas = leerComparacion(parametros.comparar).filter((id) => galeria?.fotos.some((f) => f.id === id));
  /** La URL de esta página con el `?comparar=` cambiado, conservando el filtro. */
  const conComparar = (ids: number[]) => {
    const q = parametrosFiltro({ ...filtro, cultivo: null });
    if (ids.length > 0) q.set("comparar", ids.join(","));
    const texto = q.toString();
    return `${ruta}${texto ? `?${texto}` : ""}#galeria`;
  };
  const aVista = (f: FotoGaleria): FotoVista => {
    const mini = medidasMiniatura(f.ancho, f.alto, 180);
    return {
      id: f.id,
      ancho: f.ancho,
      alto: f.alto,
      miniAncho: mini.ancho,
      miniAlto: mini.alto,
      mini: `/cultivos/fotos/${f.id}?miniatura=1`,
      original: `/cultivos/fotos/${f.id}`,
      ts: f.ts,
      dia: f.dia,
      fase: f.fase,
      fecha: fechaHora.format(new Date(f.ts * 1000)),
      fechaIso: new Date(f.ts * 1000).toISOString(),
      tipo: TIPOS_ANOTACION[f.tipo],
      texto: f.texto,
      etiquetas: f.etiquetas,
      clima: textoClima(f.clima),
      climaAproximado: f.clima?.media_hora ?? false,
      anotacion: `#anotacion-${f.anotacion_id}`,
      comparar: conComparar(alternarComparacion(elegidas, f.id)),
      elegida: elegidas.includes(f.id),
    };
  };
  const fotosGaleria = galeria ? galeria.fotos.map(aVista) : [];
  const comparadas = elegidas.length === 2 ? elegidas.map((id) => fotosGaleria.find((f) => f.id === id)!) : null;
  const enlaceEtiqueta = (e: string) => {
    const q = parametrosFiltro({ ...filtro, etiqueta: e, cultivo: null });
    return `${ruta}?${q}#diario`;
  };

  // Abierto desde el QR de su etiqueta (`?desde=qr`): primero, lo que se hace con el bloque
  // delante. `?anotar=cosecha` abre el formulario ya en «Cosecha».
  const desdeQr = parametros.desde === "qr" && pagina === "resumen";
  const anotarPedido = typeof parametros.anotar === "string" ? parametros.anotar : undefined;
  const conQr = (cambio: Record<string, string>) =>
    `${rutaPaginaCultivo(cultivo.id, "resumen")}?${new URLSearchParams({ desde: "qr", panel: "anotar", ...cambio })}`;

  return (
    <>
      <CabeceraSeccion
        className="cabecera-estacion"
        data-cultivo={cultivo.nombre}
        data-pagina={pagina}
        titulo={cultivo.nombre}
        junto={<InsigniaCultivo enCurso={enCurso} />}
        acciones={
          <span className="botones-panel" data-botones-panel>
            <EnlacePanel ruta={ruta} parametros={parametros} panel="anotar" variante="primario">
              Anotar
            </EnlacePanel>
            {enCurso ? (
              <EnlacePanel ruta={ruta} parametros={parametros} panel="consignas">
                Consignas de la caja
              </EnlacePanel>
            ) : null}
          </span>
        }
        pestanas={pestanasCultivo(cultivo.id, presentes)}
        actual={pagina}
        etiqueta="Subsecciones del cultivo"
      />

      {pagina === "resumen" ? (
        // Anclas de cuando todo el cultivo era esta página: cada una, a su subpágina.
        <RedirigirAncla
          destinos={Object.fromEntries(
            SECCIONES_CULTIVO.map((x) => [x.id, rutaSeccionCultivo(cultivo.id, x.id)] as const).filter(([, r]) => r !== ruta),
          )}
        />
      ) : null}

      {desdeQr ? (
        <nav className="acciones-qr fila" aria-label="Con el bloque delante" data-desde-qr>
          <p className="meta">Con el bloque delante:</p>
          <BotonEnlace href={conQr({})} nativo data-accion-qr="anotar">
            Anotar
          </BotonEnlace>
          {/* Con el panel de anotar abierto, la etiqueta de su campo de fotos: al tocarla, el móvil ofrece la cámara. */}
          {anotarEnPanel ? (
            <label htmlFor="fotos-anotacion" className={clasesBoton({ variante: "secundario" })} data-accion-qr="foto">
              Hacer una foto
            </label>
          ) : (
            <BotonEnlace href={conQr({})} nativo variante="secundario" data-accion-qr="foto">
              Hacer una foto
            </BotonEnlace>
          )}
          <BotonEnlace href={conQr({ anotar: "cosecha" })} nativo variante="secundario" data-accion-qr="cosecha">
            Apuntar una cosecha
          </BotonEnlace>
        </nav>
      ) : null}

      {pintadas.has("resumen") ? (
      <Seccion id="resumen" className="panel" data-cultivo={cultivo.nombre} titulo="Resumen" tituloSoloLector>
        {contaminacion ? <AvisoContaminacionHermanos cultivoId={cultivo.id} aviso={contaminacion} fecha={fecha} /> : null}
        {enCurso ? null : (
          // Cerrado, su resumen es el informe de cierre: lo primero que se ofrece.
          <p className="enlace-informe" data-enlace-informe>
            <BotonEnlace href={rutaInformeCultivo(cultivo.id)}>Ver el informe de cierre</BotonEnlace>{" "}
            <span className="meta">
              {cultivo.cierre_motivo ? `Cerrado: ${MOTIVOS_CIERRE_CORTOS[cultivo.cierre_motivo]}. ` : ""}Ficha, cosechas, clima
              por fase, fotos y la valoración, en una página para imprimir o guardar como PDF.
            </span>
          </p>
        )}
        <p className="meta">
          En <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
          {cultivo.especie ? ` · ${cultivo.especie}` : ""}
          {cultivo.sustrato ? ` · ${cultivo.sustrato}` : ""}
          {cultivo.sustrato_g !== null ? ` (${gramos(cultivo.sustrato_g)})` : ""}
          {cultivo.receta ? ` · receta «${cultivo.receta}»` : ""}
        </p>
        {linea ? (
          <p className="linea-de-tiempo" data-linea-de-tiempo>
            {linea.actual ? (
              <>
                <strong>{linea.actual.nombre}</strong>, día {linea.actual.dia}
                {linea.actual.de !== null ? ` de ${linea.actual.de}` : ""}
                {linea.actual.estado === "pendiente"
                  ? " (sus consignas aún no se han aplicado)"
                  : linea.actual.estado === "fallida"
                    ? " (sus consignas no se pudieron aplicar)"
                    : ""}
                .
              </>
            ) : null}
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
        <dl className="datos-cultivo">
          <div>
            <dt>{enCurso ? "Día" : "Duración"}</dt>
            <dd>
              {enCurso
                ? `${diasTranscurridos(cultivo.inicio, ahora_s, zona)}, desde el ${fecha.format(new Date(cultivo.inicio * 1000))}`
                : `${dias(diasTranscurridos(cultivo.inicio, cultivo.fin!, zona))}, del ${fecha.format(
                    new Date(cultivo.inicio * 1000),
                  )} al ${fecha.format(new Date(cultivo.fin! * 1000))}`}
            </dd>
          </div>
          <div>
            <dt>Cosechado</dt>
            <dd>
              {gramos(cultivo.cosechado_g)} en {cultivo.cosechas} {cultivo.cosechas === 1 ? "cosecha" : "cosechas"}
            </dd>
          </div>
          <div>
            <dt>
              Eficiencia biológica
              <AyudaTermino clave="eficiencia-biologica" />
            </dt>
            <dd>{eficiencia ?? "sin peso del sustrato"}</dd>
          </div>
          {gastoInsumos && gastoInsumos.lineas.length > 0 ? (
            <div data-coste-insumos={gastoInsumos.coste ?? ""}>
              <dt>Insumos</dt>
              <dd>
                {gastoInsumos.lineas.map((l) => `${textoCantidad(l.cantidad, l.unidad)} de ${l.nombre}`).join(", ")}
                {gastoInsumos.coste !== null ? (
                  <span className="meta">
                    {" "}
                    · coste {textoCosteInsumos(gastoInsumos.coste)}
                    {gastoInsumos.incompleto ? " (alguno sin precio)" : ""}
                    {costeEnergia !== null
                      ? ` + ${textoCosteInsumos(costeEnergia)} de energía estimada = ${textoCosteInsumos(gastoInsumos.coste + costeEnergia)}`
                      : ""}
                  </span>
                ) : null}
                <span className="meta">
                  {" · "}
                  <Link href="/inventario">ver el inventario</Link>
                </span>
              </dd>
            </div>
          ) : null}
        </dl>
        {cultivo.notas ? <p className="notas-cultivo">{cultivo.notas}</p> : null}
        {linaje ? (
          <div className="linaje-cultivo" data-linaje>
            <h3>Origen y linaje</h3>
            <ArbolGenealogia
              cultivo={{ id: cultivo.id, nombre: cultivo.nombre, relacion: cultivo.origen_cultivo_id === null ? null : cultivo.origen_relacion }}
              ascendencia={linaje.asc}
              descendencia={linaje.desc}
              hermanos={linaje.hermanos}
              fecha={fecha}
            />
            <p className="fila hueco-2">
              <BotonEnlace href={`/cultivos/${cultivo.id}/etiqueta`} variante="secundario" tamano="pequeno" data-enlace-etiqueta>
                Etiqueta con QR
              </BotonEnlace>
              <BotonEnlace
                href={enlaceNuevoCultivo(undefined, cultivo.id)}
                variante="secundario"
                tamano="pequeno"
                data-enlace-derivar
              >
                Empezar uno que salga de este
              </BotonEnlace>
              {linaje.hermanos.length > 0 ? (
                <BotonEnlace
                  href={enlaceComparar([cultivo.id, ...linaje.hermanos.slice(0, 3).map((h) => h.id)])}
                  variante="secundario"
                  tamano="pequeno"
                  data-comparar-hermanos
                >
                  Comparar con sus hermanos
                </BotonEnlace>
              ) : null}
            </p>
          </div>
        ) : null}
      </Seccion>
      ) : null}

      {pintadas.has("estado") ? (
        <Seccion id="estado" className="como-va" data-como-va titulo="Cómo va" acciones={<>{enCurso ? (
              <AutoRefresco
                segundos={5}
                datos={ahora_s * 1000}
                zona={zona}
                ambito={{ estaciones: [cultivo.estacion_id], cultivos: [cultivo.id] }}
              />
            ) : null}</>}>
          {!enCurso ? (
            <p className="meta">
              Cultivo cerrado. Su clima por fases y lo cosechado por oleada están en{" "}
              <Link href={rutaPaginaCultivo(cultivo.id, "rendimiento")}>Rendimiento y clima</Link>{" "}
              y, todo junto, en su <Link href={rutaInformeCultivo(cultivo.id)}>informe de cierre</Link>.
            </p>
          ) : (
            <div className="como-va-rejilla">
              <Tarjeta className="como-va-bloque" data-bloque="caja">
                <CabeceraTarjeta
                  nivel={3}
                  titulo={
                    <>
                      Ahora en <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
                    </>
                  }
                  junto={vivoCaja ? <EstadoConexion conexion={vivoCaja.conexion} /> : null}
                />
                <AlertasActivas alertas={alertasCaja} ahora={vivoCaja?.ahora ?? ahora_s * 1000} />
                {vivoCaja ? <Avisos avisos={vivoCaja.avisos} /> : null}
                {vivoCaja?.conexion === "conectada" && vivoCaja.vivo.estado ? (
                  <TarjetaEstado
                    estado={vivoCaja.vivo.estado}
                    consignas={vivoCaja.vivo.consignas}
                    historico={historicoCaja ? { puntos: historicoCaja, desde_s: ahora_s - 86_400, hasta_s: ahora_s } : undefined}
                    vista="diario"
                  />
                ) : (
                  <NoDisponible>La estación no responde: no hay datos de ahora.</NoDisponible>
                )}
                {cicloCaja ? <CicloDiaNoche ciclo={cicloCaja} zona={zona} conPerfil={cicloCaja.cultivo_id !== cultivo.id} /> : null}
              </Tarjeta>
              <Tarjeta className="como-va-bloque" data-bloque="evaluacion">
                <h3>Fase</h3>
                {linea?.actual ? (
                  <div className="fase-en-marcha" data-fase={linea.actual.nombre}>
                    <p>
                      <strong>{linea.actual.nombre}</strong>, día {linea.actual.dia}
                      {linea.actual.de !== null ? ` de ${linea.actual.de}` : ""}
                    </p>
                    {progreso !== null ? (
                      <progress max={100} value={progreso} aria-label={`Avance de la fase: ${progreso} %`} />
                    ) : null}
                    {linea.siguiente ? (
                      <p className="meta">
                        Siguiente: <strong>{linea.siguiente.nombre}</strong>, el {fechaHora.format(new Date(linea.siguiente.cuando * 1000))}
                      </p>
                    ) : (
                      <p className="meta">Es la última fase de la receta.</p>
                    )}
                  </div>
                ) : (
                  <p className="meta">
                    Sin receta en marcha. <Link href={rutaPaginaCultivo(cultivo.id, "fases")}>Ver sus fases</Link>
                  </p>
                )}
                <h3>Últimas 24 horas</h3>
                {ultimoDia && ultimoDia.minutos_con_dato > 0 ? (
                  <dl className="datos-cultivo" data-ultimo-dia>
                    {(
                      [
                        ["Humedad en consigna", ultimoDia.humedad],
                        ["Temperatura en consigna", ultimoDia.temperatura],
                        ["CO₂ en consigna", ultimoDia.co2],
                      ] as const
                    ).map(([etiqueta, e]) => (
                      <div key={etiqueta}>
                        <dt>{etiqueta}</dt>
                        <dd>{e.en_consigna_pct === null ? "sin datos" : (porcentaje(e.en_consigna_pct) ?? "sin datos")}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Lecturas guardadas</dt>
                      <dd>{ultimoDia.cobertura_pct === null ? "sin datos" : (porcentaje(ultimoDia.cobertura_pct) ?? "sin datos")}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="meta">Todavía no hay lecturas de las últimas 24 horas.</p>
                )}
                {tendenciaMicelio ? (
                  <>
                    <h3>
                      Actividad del micelio
                      <AyudaTermino clave="actividad-micelio" />
                    </h3>
                    <ResumenActividadMicelio
                      resumen={tendenciaMicelio}
                      companeros={companeros.map((c) => ({ id: c.id, nombre: c.nombre, estacion_nombre: cultivo.estacion_nombre }))}
                      href={`${rutaPaginaCultivo(cultivo.id, "rendimiento")}#micelio`}
                    />
                  </>
                ) : null}
                <h3>Lo último anotado</h3>
                {anotaciones.length === 0 ? (
                  <p className="meta">Nada todavía.</p>
                ) : (
                  <ul className="ultimas-anotaciones lista-limpia pila" data-ultimas-anotaciones>
                    {anotaciones.slice(0, 3).map((a) => (
                      <li key={a.id}>
                        <span className="meta">
                          {fechaHora.format(new Date(a.ts * 1000))} · {TIPOS_ANOTACION[a.tipo]}
                          {a.peso_g !== null ? ` · ${gramos(a.peso_g)}` : ""}
                        </span>{" "}
                        {a.texto.length > 140 ? `${a.texto.slice(0, 139)}…` : a.texto}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="meta">
                  <Link href={rutaPaginaCultivo(cultivo.id, "diario")}>Ver el diario</Link>
                </p>
              </Tarjeta>
            </div>
          )}
        </Seccion>
      ) : null}

      {pintadas.has("programadas") ? (
        <Seccion id="programadas" titulo="Fases" tituloSoloLector>
          {flujo ? (
            <Seccion clave="programadas-receta" className="flujo-del-cultivo" data-flujo-del-cultivo titulo={<>Receta «{flujo.receta.nombre}»</>}>
              <ArrastrarFases />
              <FlujoReceta
                recetaId={flujo.receta.id}
                nombre={flujo.receta.nombre}
                actual={flujo.actual}
                transiciones={flujo.receta.transiciones}
                arrastrable
                nodos={flujo.nodos.map((n) => ({
                  ...n,
                  cultivos:
                    n.indice === flujo.actual
                      ? [
                          {
                            id: cultivo.id,
                            nombre: cultivo.nombre,
                            estacion_id: cultivo.estacion_id,
                            estacion_nombre: cultivo.estacion_nombre,
                            dia: diasTranscurridos(cultivo.inicio, ahora_s, zona),
                            manda: cultivo.manda === 1,
                            fase: linea?.actual
                              ? {
                                  dia: linea.actual.dia,
                                  de: linea.actual.de,
                                  estado: linea.actual.estado,
                                  vuelta: linea.actual.vuelta,
                                  hasta: linea.actual.hasta,
                                }
                              : null,
                          },
                        ]
                      : [],
                }))}
              />
              {linea && linea.enEspera.length > 0 ? <FormularioSalidas cultivoId={cultivo.id} salidas={linea.enEspera} /> : null}
              <FormularioCambioFase
                cultivoId={cultivo.id}
                recetaId={flujo.receta.id}
                fases={flujo.receta.fases.map((f, indice) => ({ indice, nombre: f.nombre }))}
                actual={flujo.actual}
              />
            </Seccion>
          ) : enCurso ? (
            <p className="meta" data-sin-flujo>
              Este cultivo no sigue ninguna receta. En el <Link href="/flujo">flujo de fases</Link> se puede arrastrar a
              una fase de una receta para que la siga desde ahí.
            </p>
          ) : null}
          <Seccion
            clave="programadas-cambios"
            titulo="Cambios de fase programados"
            ayuda={
              <Ayuda larga vista={vista}>
                A la hora elegida, la web aplica el perfil (humedad, CO₂, temperatura y renovación; nunca los tiempos
                máximos) a la estación y lo apunta en el diario. Si la estación no responde, lo reintenta cada minuto
                durante 24 h. Necesita la web encendida: si está apagada a esa hora, la caja sigue sola con las consignas
                que tenía, y al volver se aplica si no han pasado más de 24 h.
              </Ayuda>
            }
          >
          {programaciones.length > 0 ? (
            <ol className="eventos diario programaciones">
              {programaciones.map((p) => (
                <li key={p.id} className={`evento programacion-${p.estado}`} data-estado={p.estado}>
                  <time dateTime={new Date(p.cuando * 1000).toISOString()}>
                    {fechaHora.format(new Date(p.cuando * 1000))}
                  </time>
                  <Chip tono={TONO_PROGRAMACION[p.estado]} className="gravedad">
                    {ESTADOS_PROGRAMACION[p.estado]}
                  </Chip>
                  <span className="mensaje">
                    {p.fase ? `${p.fase}: ` : ""}
                    {p.perfil_nombre}
                    {p.detalle && p.estado !== "cancelada" ? (
                      <>
                        {" · "}
                        {p.estado === "pendiente" ? `Reintentando: ${p.detalle}` : p.detalle}
                      </>
                    ) : null}
                  </span>
                  {p.estado === "pendiente" ? (
                    // Sin preguntar: va a la papelera y el aviso que sale ofrece deshacerlo.
                    <form action={cancelarFase} className="accion-fila">
                      <input type="hidden" name="id" value={p.id} />
                      <Boton
                        type="submit"
                        variante="discreto"
                        tamano="pequeno"
                        aria-label={`Cancelar «${p.perfil_nombre}» del ${fechaHora.format(new Date(p.cuando * 1000))}`}
                      >
                        Cancelar
                      </Boton>
                    </form>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <Vacio>Ningún cambio de fase programado todavía.</Vacio>
          )}
          {enCurso ? (
            <FormularioProgramacion
              cultivoId={cultivo.id}
              perfiles={listarPerfiles().map((p) => ({ id: p.id, nombre: p.nombre }))}
              propuesta={fechaHoraFormulario(propuesta, zona)}
              minimo={fechaHoraFormulario(ahora_s, zona)}
              zona={zona}
            />
          ) : null}
          </Seccion>
        </Seccion>
      ) : null}

      {vida ? (
        <Seccion id="vida" className="vida-cultivo" titulo="Línea de vida" ayuda={<Ayuda larga vista={vista}>
            Toda la historia del cultivo sobre un mismo eje de tiempo: sus fases (las que aún no han llegado, con
            trazo discontinuo), las cajas por las que ha pasado, lo anotado en el diario, cuánto de cada día estuvo
            cada magnitud en consigna y sus tareas. En un cultivo largo se puede acercar y desplazar; en el móvil se
            lee de arriba abajo.
          </Ayuda>}>
          <LineaDeVidaCultivo linea={vida} zona={zona} />
        </Seccion>
      ) : null}

      {micelio ? (
        <Seccion id="micelio" className="micelio-cultivo" titulo={<>Actividad del micelio
            <AyudaTermino clave="actividad-micelio" /></>}>
          <SeccionMicelio
            cultivoId={cultivo.id}
            datos={micelio}
            visible={{ desde_s: cultivo.inicio, hasta_s: Math.max(cultivo.fin ?? ahora_s, cultivo.inicio + 3_600) }}
            marcas={marcasMicelio}
            zona={zona}
            vista={vista}
          />
        </Seccion>
      ) : null}

      {pintadas.has("rendimiento") ? (
        <Seccion id="rendimiento" className="rendimiento-cultivo" titulo="Rendimiento">
          <p data-rendimiento-resumen>
            Cosechado: <strong>{gramos(cosecha.total_g)}</strong> en {cosecha.cosechas}{" "}
            {cosecha.cosechas === 1 ? "cosecha" : "cosechas"}
            {ultima ? (
              <>
                {" "}
                · última oleada: <strong>la {ultima.oleada}</strong>, {gramos(ultima.gramos)} en {ultima.cosechas}{" "}
                {ultima.cosechas === 1 ? "cosecha" : "cosechas"}
              </>
            ) : (
              " · sin oleada apuntada"
            )}
            .
          </p>
          {profundo ? (
            <>
              <Ayuda larga vista={vista}>
                Una oleada es una tanda de setas: tras cosecharla, el sustrato descansa y vuelve a fructificar. Los días
                son de calendario. Las cosechas apuntadas antes de que hubiera oleadas salen como «sin oleada» y no
                cuentan para los días entre oleadas.
              </Ayuda>
              <TablaRendimiento rendimiento={cosecha} nombre={cultivo.nombre} fecha={fecha} />
              <BarrasOleadas oleadas={cosecha.oleadas} id={`barras-oleadas-${cultivo.id}`} />
            </>
          ) : null}
          {clima ? null : (
            <p className="meta" data-enlace-graficas>
              <Link href={enlaceAGraficas({ cultivo: cultivo.id })}>Ver las gráficas de todo el cultivo</Link>, con sus
              fases, cosechas y traslados marcados.
            </p>
          )}
        </Seccion>
      ) : null}

      {clima ? (
        <Seccion id="clima" className="clima-cultivo" titulo="Clima del cultivo" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Lo que ha medido la estación en cada fase (los tramos entre cambios de fase del diario) y en todo el
            cultivo. «En consigna» es el tiempo con la humedad y la temperatura dentro de la banda que había puesta en
            cada momento, y con el CO₂ sin pasar de su máximo; «cobertura», los minutos con lectura guardada sobre los
            del tramo.
          </p>}>
          <TablaClima clima={clima} nombre={cultivo.nombre} fechaHora={fechaHora} />
          <p className="meta" data-enlace-graficas>
            <Link href={enlaceAGraficas({ cultivo: cultivo.id })}>Ver las gráficas de todo el cultivo</Link>: el clima de
            cada caja durante su estancia, con las fases, las cosechas y los traslados marcados. También su{" "}
            <Link href={enlaceAGraficas({ cultivo: cultivo.id, tipo: "calor" })} data-enlace-patron="calor">
              mapa de calor por día y hora
            </Link>{" "}
            y la{" "}
            <Link href={enlaceAGraficas({ cultivo: cultivo.id, tipo: "distribucion" })} data-enlace-patron="distribucion">
              distribución de cada fase
            </Link>
            , y la{" "}
            <Link href={enlaceAGraficas({ cultivo: cultivo.id, tipo: "actividad" })} data-enlace-patron="actividad">
              actividad de las salidas
            </Link>{" "}
            con el agua y la energía que le tocan (estimadas, a partes iguales si compartía la caja).
          </p>
        </Seccion>
      ) : null}

      {pintadas.has("galeria") ? (
        <Seccion id="galeria" className="galeria-cultivo" titulo="Fotos">
          {comparadas ? (
            <CompararFotos a={comparadas[0]} b={comparadas[1]} quitar={conComparar([])} />
          ) : elegidas.length === 1 ? (
            <p className="meta" data-comparar-falta>
              Elegida la foto del día {fotosGaleria.find((f) => f.id === elegidas[0])?.dia}: elige otra con «Comparar»
              para verlas una frente a otra. <Link href={conComparar([])} scroll={false}>Cancelar</Link>
            </p>
          ) : null}
          {fotosGaleria.length === 0 ? (
            <Vacio>
              Todavía no hay fotos. Se añaden al anotar en el diario, con el{" "}
              <EnlacePanel ruta={ruta} parametros={parametros} panel="anotar" comoEnlace>formulario de anotar</EnlacePanel>.
            </Vacio>
          ) : (
            <GaleriaDiario
              fotos={fotosGaleria}
              tramos={galeria!.grupos.reduce<{ fase: string; desde: number; hasta: number }[]>((tramos, g) => {
                const desde = tramos.at(-1)?.hasta ?? 0;
                tramos.push({ fase: g.fase, desde, hasta: desde + g.fotos.length });
                return tramos;
              }, [])}
            />
          )}
        </Seccion>
      ) : null}

      {pintadas.has("diario") ? (
      <Seccion id="diario" titulo="Diario">
        {anotaciones.length > 0 ? (
          <FiltroDiarioFormulario
            filtro={filtro}
            accion={ruta}
            etiquetas={usadas}
            ancla="diario"
          />
        ) : null}
        {busqueda ? (
          <p className="meta" role="status" data-resultado-busqueda={busqueda.total}>
            {textoResultado(busqueda.total, describirFiltro(filtro, TIPOS_ANOTACION))}
            {busqueda.total > busqueda.anotaciones.length ? ` Salen las ${busqueda.anotaciones.length} más recientes.` : ""}
          </p>
        ) : null}
        {anotaciones.length === 0 ? (
          <Vacio
            para="El diario guarda las notas, las cosechas, las incidencias y los cambios de fase de este cultivo."
            accion={
              enCurso ? (
                <BotonEnlace href={enlaceAnotar(cultivo.id)} variante="secundario">
                  Anotar algo
                </BotonEnlace>
              ) : null
            }
          >
            Todavía no hay anotaciones. Los cambios de fase y las cosechas salen también como marcas en las gráficas de
            la estación.
          </Vacio>
        ) : anotacionesVistas.length === 0 ? null : (
          <ol className="eventos diario" data-diario>
            {anotacionesVistas.map((a) => {
              const suyas = fotos.get(a.id) ?? [];
              const cuando = fechaHora.format(new Date(a.ts * 1000));
              return (
                // El `id` es el ancla a la que lleva la búsqueda global (src/lib/busqueda.ts).
                <li key={a.id} className={`evento anotacion-${a.tipo}`} data-tipo={a.tipo} id={`anotacion-${a.id}`}>
                  <time dateTime={new Date(a.ts * 1000).toISOString()}>{cuando}</time>
                  <span className="gravedad">{TIPOS_ANOTACION[a.tipo]}</span>
                  <span className="mensaje">
                    {a.tipo === "cosecha" ? (
                      <span className="oleada" data-oleada={a.oleada ?? "sin"}>
                        {nombreOleada(a.oleada)}
                        {a.peso_g !== null || a.texto ? " · " : null}
                      </span>
                    ) : null}
                    {a.peso_g !== null ? <strong>{gramos(a.peso_g)}</strong> : null}
                    {a.peso_g !== null && a.texto ? " · " : null}
                    {a.texto}
                    <EtiquetasAnotacion etiquetas={etiquetasVistas.get(a.id) ?? []} enlace={enlaceEtiqueta} />
                  </span>
{/* Sin preguntar: va a la papelera (con sus fotos) y el aviso que sale ofrece deshacerlo. */}
                  <form action={borrarAnotacion} className="accion-fila">
                    <input type="hidden" name="id" value={a.id} />
                    <Boton type="submit" variante="discreto" tamano="pequeno" aria-label={`Borrar la anotación del ${cuando}`}>
                      Borrar
                    </Boton>
                  </form>
                  {suyas.length > 0 ? (
                    <ul className="fotos-anotacion" data-fotos={suyas.length}>
                      {suyas.map((f, i) => {
                        const mini = medidasMiniatura(f.ancho, f.alto);
                        const cual = suyas.length > 1 ? `Foto ${i + 1} de ${suyas.length}` : "Foto";
                        const de = `de la anotación del ${cuando} (${TIPOS_ANOTACION[a.tipo].toLowerCase()})`;
                        return (
                          <li key={f.id}>
                            <a href={`/cultivos/fotos/${f.id}`}>
                              {/* La foto sale de la base y pide sesión: no pasa por el optimizador de Next. */}
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`/cultivos/fotos/${f.id}?miniatura=1`}
                                width={mini.ancho}
                                height={mini.alto}
                                loading="lazy"
                                decoding="async"
                                alt={`${cual} ${de}`}
                              />
                            </a>
                            <BotonConfirmar
                              accion={borrarFoto}
                              campos={{ id: f.id }}
                              objeto={`la ${cual.toLowerCase()} ${de}`}
                              aviso="Se borra solo esta foto; la anotación se queda. No se puede deshacer."
                            />
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </Seccion>
      ) : null}

      {pintadas.has("tareas") ? (
        <Seccion id="tareas" titulo="Tareas">
          <BloqueTareas
            tareas={tareasPendientes({ cultivoId: cultivo.id })}
            ahora_s={ahora_s}
            zona={zona}
            tipo="cultivo"
            cultivoId={cultivo.id}
            vacio="No hay tareas pendientes para este cultivo."
          />
        </Seccion>
      ) : null}

      {pintadas.has("caja") ? (
        <Seccion id="caja" data-caja={cultivo.estacion_nombre} titulo="Caja">
          {enCurso ? (
            <p className="fila hueco-2">
              <EnlacePanel ruta={ruta} parametros={parametros} panel="consignas">
                Consignas de la caja
              </EnlacePanel>
              <BotonEnlace href={`/estaciones/${cultivo.estacion_id}`} variante="secundario" tamano="pequeno">
                Ver la caja
              </BotonEnlace>
            </p>
          ) : null}
          {enCurso ? (
            <p data-en-caja>
              Está en <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
              {companeros.length === 0 ? (
                ", sin compartirla: manda en sus consignas."
              ) : (
                <>
                  , que comparte con{" "}
                  {companeros.map((c, i) => (
                    <span key={c.id}>
                      {i > 0 ? (i === companeros.length - 1 ? " y " : ", ") : ""}
                      <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link>
                    </span>
                  ))}
                  .{" "}
                  {cultivo.manda === 1 ? (
                    <strong data-manda="si">Este cultivo manda en las consignas de la caja.</strong>
                  ) : (
                    <span data-manda="no">
                      En las consignas manda «{queManda?.nombre ?? "otro cultivo"}»: los cambios de fase de este solo se
                      anotan en su diario.
                    </span>
                  )}
                  <AyudaTermino clave="manda" />
                </>
              )}
            </p>
          ) : null}
          {estancias.length > 1 ? (
            <>
              <h3>Cajas por las que ha pasado</h3>
              <ol className="estancias" data-estancias>
                {estancias.map((e) => (
                  <li key={e.id}>
                    <Link href={`/estaciones/${e.estacion_id}`}>{e.estacion_nombre}</Link>: del{" "}
                    {fechaHora.format(new Date(e.desde * 1000))}{" "}
                    {e.hasta === null ? "hasta hoy" : `al ${fechaHora.format(new Date(e.hasta * 1000))}`}
                  </li>
                ))}
              </ol>
              <p className="meta">
                El clima y la comparación de este cultivo salen de las lecturas de cada caja mientras estuvo en ella.
              </p>
            </>
          ) : null}
          {enCurso ? (
            <p className="meta">
              Para mandar en las consignas o trasladarlo a otra caja:{" "}
              <Link href={`${rutaPaginaCultivo(cultivo.id, "ajustes")}#traslado`}>Ajustes</Link>.
            </p>
          ) : null}
        </Seccion>
      ) : null}

      {pintadas.has("traslado") ? (
        <Seccion id="traslado" titulo="Caja y traslado">
          {companeros.length > 0 && cultivo.manda !== 1 ? <BotonMandar id={cultivo.id} /> : null}
          <p className="meta">
            En <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
            {companeros.length === 0
              ? ", sin compartirla."
              : cultivo.manda === 1
                ? ": manda en sus consignas."
                : `: en sus consignas manda «${queManda?.nombre ?? "otro cultivo"}».`}
          </p>
          <h3>Trasladar a otra caja</h3>
          {destinos.length === 0 ? (
            <Vacio>No hay otra caja dada de alta a la que trasladarlo.</Vacio>
          ) : (
            <>
              <p className="ayuda-seccion" data-ayuda-seccion>
                Por ejemplo, si esta caja se avería. El cultivo conserva su diario, sus cosechas y el clima que tuvo
                aquí; desde el traslado, su clima es el de la caja nueva.
              </p>
              <FormularioTraslado id={cultivo.id} destinos={destinos} ahora={fechaHoraFormulario(ahora_s, zona)} />
            </>
          )}
        </Seccion>
      ) : null}

      {pintadas.has("cerrar") ? (
        <Seccion id="cerrar" titulo="Cerrar el cultivo" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Al cerrarlo, deja libre su plaza en la estación y lleva a su informe de cierre, con el motivo y la valoración
            que escribas aquí. El diario se conserva y se puede seguir anotando.
          </p>}>
          <FormularioCierre id={cultivo.id} hoy={fechaFormulario(ahora_s, zona)} />
        </Seccion>
      ) : null}

      {pintadas.has("editar") ? (
        <Seccion id="editar" titulo="Editar los datos del cultivo" tituloSoloLector>
          <Plegable resumen="Editar los datos del cultivo">
            <FormularioCultivo
              valores={{
                id: cultivo.id,
                nombre: cultivo.nombre,
                especie: cultivo.especie,
                sustrato: cultivo.sustrato,
                sustrato_g: cultivo.sustrato_g,
                inicio: fechaFormulario(cultivo.inicio, zona),
                notas: cultivo.notas,
                origen: valoresOrigen(cultivo, (t) => fechaFormulario(t, zona)),
              }}
              origenes={opcionesOrigen(cultivo.id)}
            />
          </Plegable>
        </Seccion>
      ) : null}

      {pintadas.has("borrar") ? (
        <Seccion id="borrar" className="zona-peligro" titulo="Borrar el cultivo" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Para limpiar un cultivo de prueba o uno dado de alta por error. Se borra con su diario, sus fotos y sus
            cambios de fase programados, y no se puede deshacer. Las lecturas de la caja no se tocan. Si solo ha
            terminado, mejor ciérralo: así se conserva.
          </p>}>
          <BotonConfirmar
            accion={borrar}
            campos={{ id: cultivo.id }}
            etiqueta="Borrar el cultivo"
            confirmar="Sí, borrar el cultivo"
            objeto={`el cultivo «${cultivo.nombre}»`}
            aviso={`Se borran sus ${anotaciones.length} ${anotaciones.length === 1 ? "anotación" : "anotaciones"}${
              cultivo.cosechas > 0 ? ` (${gramos(cultivo.cosechado_g)} cosechados)` : ""
            } y sus ${programaciones.length} ${programaciones.length === 1 ? "cambio de fase" : "cambios de fase"}. No se puede deshacer.`}
          />
        </Seccion>
      ) : null}

      {anotarEnPanel ? (
        <PanelDerecho id="anotar" titulo="Anotar" subtitulo={cultivo.nombre} ruta={ruta} parametros={parametros}>
          <FormularioAnotacion
            cultivoId={cultivo.id}
            ultimaOleada={cosecha.ultima_oleada}
            tipoInicial={anotarPedido === "cosecha" ? "cosecha" : "nota"}
            etiquetasUsadas={usadas}
          />
        </PanelDerecho>
      ) : null}

      {cajaEnPanel ? (
        <PanelDerecho id="consignas" titulo="Consignas" subtitulo={cajaEnPanel.nombre} ruta={ruta} parametros={parametros}>
          {cultivo.manda !== 1 ? (
            <p className="ayuda-seccion" data-ayuda-seccion>
              Este cultivo comparte la caja y no manda en sus consignas: lo que cambies aquí vale para todos los que
              están en ella.
            </p>
          ) : null}
          <SeccionConsignas estacion={cajaEnPanel} consignas={consignasDeCaja} />
        </PanelDerecho>
      ) : null}

    </>
  );
}
