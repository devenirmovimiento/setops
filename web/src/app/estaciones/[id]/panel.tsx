import Link from "@/app/componentes/enlace";
import { EstadoGeneral } from "../../componentes/estado-general";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { buscarEstacion, listarEstaciones } from "@/lib/estaciones";
import { textoFirmwareFallido } from "@/lib/firmware-fallido";
import { seccionesPresentes } from "@/lib/secciones-presentes";
import { alertasPendientes } from "@/lib/alertas";
import { vencidosSinPosponer } from "@/lib/mantenimiento";
import { hrefEstacionEn, insigniaEstacion } from "@/lib/navegacion";
import { listarZonas } from "@/lib/zonas";
import {
  PAGINAS_ESTACION,
  SECCIONES_ESTACION,
  gruposDe,
  pestanasConMarcas,
  pestanasEstacion,
  SECCIONES_PLEGADAS,
  rutaArmado,
  rutaPlaca,
  rutaSeccion,
  seccionesDe,
  type IdSeccionEstacion,
  type PaginaEstacion,
} from "@/lib/secciones-estacion";
import { resumenSeccion, type DatosResumenPlaca } from "@/lib/resumen-secciones";
import { leerConsumo } from "@/lib/actividad-datos";
import { listarCambios } from "@/lib/composicion";
import { esquemaDePlaca } from "@/lib/esquema-placa";
import { enlaceCon } from "@/lib/vista";
import { cargarVista } from "@/lib/vista-activa";
import { seccionOculta } from "@/lib/vistas-estado";
import { AutoRefresco } from "../../componentes/auto-refresco";
import { EstadoConexion } from "../../componentes/avisos";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { EnlacePanel, PanelDerecho, panelPedido } from "../../componentes/panel-derecho";
import { RedirigirAncla } from "../../componentes/redirigir-ancla";
import { PanelEditarTarea } from "../../componentes/tareas";
import { AbrirPlegada } from "../../componentes/abrir-plegada";
import { SeccionPlegable } from "../../componentes/seccion-plegable";
import { ConIndice } from "../../componentes/indice-lateral";
import { AvisosPlaca, NotaSinFicha } from "../../placas/piezas";
import { InsigniaFueraDeServicio } from "../../componentes/seccion-servicio";
import { InsigniaManual } from "../../componentes/insignia-manual";
import { SelectorCaja } from "../../componentes/selector-caja";
import { Aviso } from "@/app/componentes/aviso";
import { contextoPanel } from "./secciones/contexto";
import { PINTORES_ESTACION } from "./secciones";

/** Secciones de otras subpáginas que se pueden abrir en el panel derecho desde «Ahora» e «Histórico». */
/** Las secciones de «Configuración» que van a todo el ancho: reparten dentro sus grupos de campos. */
const SECCIONES_ANCHAS: ReadonlySet<string> = new Set(["consignas", "funciones", "instalacion"]);

const PANELES_DE_CONTROL = ["consignas", "instalacion", "mantenimiento", "firmware", "nombre", "token"] as const;
/** Las que llevan botón propio junto a las pestañas; las demás se abren por su enlace. */
const BOTONES_DE_PANEL: Partial<Record<IdSeccionEstacion, string>> = {
  consignas: "Consignas",
  instalacion: "Instalación",
  mantenimiento: "Mantenimiento",
};
/** Los paneles del acordeón de «Placa y composición» que van abiertos de entrada en el móvil. */
const ABIERTAS_COMPOSICION: ReadonlySet<string> = new Set<IdSeccionEstacion>(["salidas", "sensores"]);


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
 * `src/lib/secciones-estacion.ts`; el contenido de cada una está en `secciones/` (un archivo
 * por grupo, con el mismo `id`), y aquí solo se decide cuáles se pintan y se calcula lo de la
 * subpágina pedida. «Ahora» es la del día a día y no pregunta nada a la placa: todo sale del
 * recolector y de la base.
 */
export async function PanelEstacion({ params, searchParams, pagina }: ParametrosPanel & { pagina: PaginaEstacion }) {
  const { id } = await params;
  const parametros = await searchParams;
  // La vista de este navegador (src/lib/vista-activa.ts): lo que oculta no se pinta ni se calcula.
  await cargarVista();
  const estacion = estacionPedida(id);
  if (!estacion) notFound();
  const ctx = await contextoPanel(estacion, pagina, parametros);
  const { ruta, conexion, ahora, zona, fuera, cultivo, loPide, actualizacionPendiente, firmwareQueFallo } = ctx;

  // Las secciones que esta estación no tiene (src/lib/secciones-presentes.ts; el buscador usa
  // las mismas).
  const presentes = seccionesPresentes(estacion, cultivo !== null, ctx.vivo.estado);
  // Lo que oculta la vista no se calcula: sale de los grupos (y un grupo vacío, con él).
  const grupos = gruposDe(presentes, pagina)
    .map((g) => ({ ...g, secciones: g.secciones.filter((x) => !seccionOculta(x.id)) }))
    .filter((g) => g.secciones.length > 0);
  // Panel derecho (`?panel=<sección>`): desde «Ahora» y «Histórico» se puede abrir una
  // sección de configuración o de mantenimiento sin salir de ellas.
  const abribles =
    pagina === "ahora" || pagina === "historico"
      ? seccionesDe(presentes).filter((x) => (PANELES_DE_CONTROL as readonly string[]).includes(x.id))
      : [];
  const enPanel = abribles.find((x) => x.id === panelPedido(parametros)) ?? null;
  const titulo = PAGINAS_ESTACION.find((p) => p.id === pagina)!.titulo;
  // Las demás cajas, para el ▾ junto al nombre (sin barra lateral): cada una, en la misma
  // subsección y con sus alertas pendientes, como en la barra.
  const otrasCajas = listarEstaciones().filter((x) => x.id !== estacion.id);
  const pendientes = otrasCajas.length > 0 ? alertasPendientes() : [];
  const selector = otrasCajas.map((x) => ({
    id: x.id,
    nombre: x.nombre,
    href: hrefEstacionEn(ruta, `/estaciones/${x.id}`),
    insignia: insigniaEstacion(pendientes.filter((a) => a.estacion_id === x.id)),
    zona: x.zona_id,
  }));
  const zonasSelector = otrasCajas.length > 0 ? listarZonas().map((z) => ({ id: z.id, nombre: z.nombre })) : [];
  // El contenido de cada sección, que solo se calcula si la sección se pinta: lo de otras
  // subpáginas (ajustes de la placa, alertas resueltas, perfiles, retención) no se lee en
  // «Ahora».
  const contenido = (s: string) => PINTORES_ESTACION[s as IdSeccionEstacion](ctx);
  // Arriba de «Placa y composición»: los avisos de la placa y por qué falta su ficha. Es la misma
  // lectura (una por petición) que usan sus secciones y sus resúmenes.
  const cabezaPlaca = pagina === "composicion" ? await ctx.datosPlaca() : null;
  // Lo de la placa para los resúmenes del acordeón de «Placa y composición»: lo ya leído y lo
  // que la web guarda (cambios y consumo), sin preguntar nada más a la placa.
  const placaResumen: DatosResumenPlaca | undefined = cabezaPlaca
    ? {
        salidas: cabezaPlaca.salidas,
        sensores: cabezaPlaca.sensores,
        enVivo: cabezaPlaca.enVivo,
        cables: esquemaDePlaca(cabezaPlaca)?.esquema.conexiones.length ?? null,
        ultimoCambio_s: listarCambios(estacion.id, 1)[0]?.ts ?? null,
        consumo: leerConsumo(estacion.id),
        zona,
      }
    : undefined;
  // La línea junto al título de un panel del acordeón (o de una sección plegada): su valor
  // actual, con lo que ya tiene el contexto (src/lib/resumen-secciones.ts), sin preguntar a la placa.
  const resumen = (s: string) =>
    resumenSeccion(s as IdSeccionEstacion, {
      estacion,
      estado: ctx.vivo.estado,
      consignas: ctx.consignas,
      funciones: ctx.vivo.funciones ?? null,
      calladas: ctx.calladas.length,
      loPide,
      ...(placaResumen ? { placa: placaResumen } : {}),
    });

  // Un enlace al ancla de una sección plegada (o a algo de dentro) la abre. En «Histórico», la
  // actividad va plegada en el móvil (`#actividad`, secciones/historico.tsx).
  const conPlegadas =
    pagina === "historico" || grupos.some((g) => g.secciones.some((s) => SECCIONES_PLEGADAS.has(s.id as IdSeccionEstacion)));

  const pintados = await Promise.all(
    grupos.map(async (g) => ({
      ...g,
      nodos: await Promise.all(g.secciones.map((s) => contenido(s.id))),
    })),
  );

  // «Configuración» es una página de ajustes larga: índice lateral en escritorio y, en el
  // móvil, cada sección es un acordeón (la primera, abierta), con su valor actual junto al
  // título. En un monitor ancho, las secciones cortas (plazas, alertas, nombre, contraseña…) se
  // reparten en columnas (`rejilla-secciones`) y las largas (`SECCIONES_ANCHAS`), que reparten
  // sus propios grupos, van a todo el ancho. Lo que va plegado (`SECCIONES_PLEGADAS`, hoy nada) sigue plegado en los dos.
  // «Placa y composición», igual en el móvil (abiertas «Salidas» y «Sensores»), pero con el
  // índice solo desde 80rem de contenido (su tabla de salidas no cabe con el índice al lado
  // antes); entre el acordeón y el índice, sus atajos «Más abajo:». «Registro» también es larga:
  // el mismo índice, pero sin el acordeón en el móvil (sus secciones son cortas).
  const acordeon = pagina === "configuracion" || pagina === "composicion";
  const anchoComposicion = pagina === "composicion";
  const conIndice = acordeon || pagina === "registro" || anchoComposicion;
  const gruposPintados = pintados.map((g) => (
        <div
          key={g.id}
          className={pagina === "configuracion" ? "grupo-estacion rejilla-secciones" : "grupo-estacion"}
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
                resumen={resumen(s.id)}
              >
                {g.nodos[i]}
              </SeccionPlegable>
            ) : acordeon ? (
              <SeccionPlegable
                key={s.id}
                id={s.id}
                titulo={s.titulo}
                resumen={resumen(s.id)}
                soloEstrecho
                enColumna={pagina === "configuracion" && !SECCIONES_ANCHAS.has(s.id)}
                abierta={pagina === "composicion" ? ABIERTAS_COMPOSICION.has(s.id) : g === pintados[0] && i === 0}
              >
                {g.nodos[i]}
              </SeccionPlegable>
            ) : (
              <Fragment key={s.id}>{g.nodos[i]}</Fragment>
            ),
          )}
        </div>
      ));

  return (
    <>
      <CabeceraSeccion
        data-estacion={estacion.nombre}
        data-pagina={pagina}
        titulo={estacion.nombre}
        junto={
          <>
            <SelectorCaja actual={estacion.nombre} otras={selector} zonas={zonasSelector} />
            {fuera ? <InsigniaFueraDeServicio /> : null}
            <InsigniaManual estado={ctx.vivo.estado} />
            {fuera && ctx.general.nivel === "parada" ? null : <EstadoGeneral general={ctx.general} />}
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
        pestanas={pestanasConMarcas(pestanasEstacion(estacion.id), ctx.general, vencidosSinPosponer(ctx.mantenimiento, ctx.mantenimientoPospuesto).length, actualizacionPendiente && !estacion.ota_auto ? actualizacionPendiente.version : null)}
        actual={pagina}
        etiqueta="Subsecciones de la estación"
      />

      {actualizacionPendiente && !estacion.ota_auto ? (
        <Aviso tono="info" como="p" className="aviso-de-pagina" data-firmware-pendiente={actualizacionPendiente.version}>
          Hay un firmware nuevo para esta estación ({actualizacionPendiente.version}; tiene el{" "}
          {estacion.version_firmware ?? "?"}).{" "}
          <Link href={enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware")}>Actualizar</Link>
        </Aviso>
      ) : firmwareQueFallo ? (
        <Aviso tono="info" como="p" className="aviso-de-pagina" data-firmware-fallido={firmwareQueFallo.version}>
          {textoFirmwareFallido(firmwareQueFallo.version)}{" "}
          <Link href={enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware")}>Ver qué pasó</Link>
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
          {conPlegadas || conIndice ? <AbrirPlegada /> : null}
          {cabezaPlaca ? (
            <>
              <AvisosPlaca avisos={cabezaPlaca.avisos} />
              <NotaSinFicha datos={cabezaPlaca} zona={zona} />
              {/* Lo que está en otras páginas, y aparte los atajos a lo de más abajo (solo entre el
                  acordeón del móvil y el índice lateral: paginas/placas.css). */}
              <p className="fila hueco-2 enlaces-placa" data-enlace-armado>
                <Link href={rutaArmado(estacion.id)}>Armado: materiales, esquema y pasos de montaje</Link>
                <Link href="/inventario#equipo">Equipo en el inventario</Link>
              </p>
              <p className="fila hueco-2 enlaces-placa atajos-plegadas" data-atajos-plegadas>
                <span className="meta">Más abajo:</span>
                <a href="#piezas">Cambiar la composición</a>
                <a href="#esquema">Esquema</a>
                <a href="#cambios">Cambios</a>
                <a href="#correccion">Corregir temperatura y humedad</a>
                <a href="#consumo">Consumo</a>
              </p>
            </>
          ) : null}
          {pagina === "mantenimiento" ? (
            <p className="meta fila hueco-2" data-enlace-placa>
              <Link href={rutaPlaca(estacion.id)}>Placa y composición</Link>
              <Link href={`/estaciones/${estacion.id}/etiqueta`} data-enlace-etiqueta>
                Etiqueta con QR
              </Link>
            </p>
          ) : null}
      {conIndice ? (
        <ConIndice entradas={grupos.flatMap((g) => g.secciones.map((x) => ({ id: x.id, titulo: x.titulo })))} etiqueta={pagina === "configuracion" ? "Secciones de la configuración" : anchoComposicion ? "Secciones de la placa" : "Secciones del registro"} ancho={anchoComposicion} data-indice-estacion={pagina}>
          {gruposPintados}
        </ConIndice>
      ) : (
        gruposPintados
      )}
        </div>
      </div>

      {enPanel ? (
        <PanelDerecho id={enPanel.id} titulo={enPanel.titulo} subtitulo={estacion.nombre} ruta={ruta} parametros={parametros}>
          {await contenido(enPanel.id)}
        </PanelDerecho>
      ) : null}

      {/* «Editar» de una tarea de la caja (`?panel=editar-tarea-<id>`). */}
      <PanelEditarTarea panel={panelPedido(parametros)} zona={zona} ruta={ruta} parametros={parametros} />
    </>
  );
}

