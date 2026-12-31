import { resumenDeCultivo } from "@/lib/capturas-cultivo";
import { timelapsesDeCultivo } from "@/lib/timelapse";
import { BotonEnlace, clasesBoton } from "@/app/componentes/boton";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { cultivoConTotales } from "@/lib/cultivos";
import { buscarEstacion } from "@/lib/estaciones";
import { medidaAManoPedida } from "@/lib/agua-especie";
import { tieneConQueComparar } from "@/lib/estres-cultivo";
import { medidasPropias, tieneMedidas, ultimasMedidas } from "@/lib/medidas-cultivo-datos";
import { recolector } from "@/lib/recolector";
import {
  SECCIONES_CULTIVO,
  pestanasCultivo,
  rutaPaginaCultivo,
  rutaSeccionCultivo,
  seccionesCultivo,
  tituloPaginaCultivo,
  type IdSeccionCultivo,
  type PaginaCultivo,
} from "@/lib/secciones-cultivo";
import { FormularioAnotacion } from "../../componentes/formularios-cultivo";
import { InsigniaCultivo } from "../../componentes/lista-cultivos";
import { ChipTipo, seEnsenaElTipo } from "../../componentes/chip-tipo";
import { aplicaModulo, seCosecha } from "@/lib/tipo-cultivo";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { cargarVista } from "@/lib/vista-activa";
import { seccionOculta } from "@/lib/vistas-estado";
import { RedirigirAncla } from "../../componentes/redirigir-ancla";
import { AbrirPlegada } from "../../componentes/abrir-plegada";
import { EnlacePanel, PanelDerecho, panelPedido } from "../../componentes/panel-derecho";
import { SeccionConsignas } from "../../componentes/seccion-consignas";
import { PanelEditarTarea } from "../../componentes/tareas";
import { PanelEditarAnotacion, anotacionDelPanel } from "./secciones/diario";
import { contextoCultivo } from "./secciones/contexto";
import { PanelDividir } from "./secciones/resumen";
import { PINTORES_CULTIVO } from "./secciones";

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
  const titulo = tituloPaginaCultivo(pagina, cultivo.tipo);
  return pagina === "resumen" ? `${cultivo.nombre} · Cultivos` : `${titulo} · ${cultivo.nombre} · Cultivos`;
}

/**
 * Un cultivo, repartido en subsecciones: cada ruta (`page.tsx`, `diario/`, `fases/`,
 * `rendimiento/` y `ajustes/`) pinta la suya con `pagina`, con la misma cabecera (pegada
 * arriba, con las pestañas; ← y → pasan de una a otra). Qué secciones hay y en qué subpágina
 * lo dice `src/lib/secciones-cultivo.ts`; el contenido de cada una está en `secciones/` (un
 * archivo por subpágina, con el mismo `id`), y aquí solo se decide cuáles se pintan.
 * Resumen (el día a día): su foco, cómo va, sus tareas, sus horas fuera de rango, su ficha (plegada en el móvil) y su caja. Diario: las
 * anotaciones con sus fotos, de 50 en 50. Fases: los cambios de fase. Rendimiento y clima: su línea de
 * vida, lo cosechado por oleada y el clima por fases. Ajustes: mandar en la caja o
 * trasladarlo, cerrarlo, editar sus datos y borrarlo. Anotar se abre en el panel derecho
 * (`?panel=anotar`) desde cualquiera de ellas.
 */
export async function DetalleCultivo({ params, searchParams, pagina }: ParametrosCultivo & { pagina: PaginaCultivo }) {
  // La vista de este navegador (src/lib/vista-activa.ts): lo que oculta no se pinta ni se calcula.
  await cargarVista();
  const cultivo = cultivoPedido((await params).id);
  if (!cultivo) notFound();
  const parametros = await searchParams;
  // Panel derecho: las consignas de su caja (`?panel=consignas`), sin salir del cultivo, o el
  // formulario de anotar (`?panel=anotar`).
  const panel = panelPedido(parametros);
  const cajaEnPanel = cultivo.fin === null && panel === "consignas" ? buscarEstacion(cultivo.estacion_id) : null;
  const anotarEnPanel = panel === "anotar";
  const consignasDeCaja = cajaEnPanel ? (await recolector().instantanea(cajaEnPanel)).vivo.consignas : null;
  const base = contextoCultivo(cultivo, pagina, parametros, anotarEnPanel || anotacionDelPanel(panel) !== null);
  const { ruta, enCurso, estancias, programaciones, cosecha, usadas } = base;
  const presentes: Partial<Record<IdSeccionCultivo, boolean>> = {
    caja: enCurso || estancias.length > 1,
    programadas: enCurso || programaciones.length > 0,
    cerrar: enCurso,
    // Solo con algo cosechado; en un tipo que no se cosecha (una planta de colección), nunca.
    rendimiento: seCosecha(cultivo.tipo) && cosecha.cosechas > 0,
    // La actividad del micelio solo existe en los cultivos de setas (src/lib/tipo-cultivo.ts).
    micelio: aplicaModulo(cultivo.tipo, "micelio"),
    traslado: enCurso,
    medidas: tieneMedidas(cultivo.id),
    // Solo si su especie dice entre qué valores vive.
    estres: tieneConQueComparar(cultivo),
    // Con cámara en su caja, o con fotos que le hizo.
    timelapse: (enCurso && buscarEstacion(cultivo.estacion_id)?.tiene_camara === true) || resumenDeCultivo(cultivo.id).fotos > 0 || timelapsesDeCultivo(cultivo.id).length > 0,
  };
  // Solo las secciones de esta subpágina; las pestañas, con todas.
  // Lo que oculta la vista tampoco: ni se pinta ni se calcula (el clima, la línea de vida…).
  const secciones = seccionesCultivo(presentes, pagina).filter((s) => !seccionOculta(s.id));
  const ctx = { ...base, pintadas: new Set(secciones.map((s) => s.id as IdSeccionCultivo)) };
  const pintadas = await Promise.all(secciones.map((s) => PINTORES_CULTIVO[s.id as IdSeccionCultivo](ctx)));

  // Abierto desde el QR de su etiqueta (`?desde=qr`): primero, lo que se hace con el bloque
  // delante. `?anotar=cosecha` abre el formulario ya en «Cosecha».
  const desdeQr = parametros.desde === "qr" && pagina === "resumen";
  const anotarPedido = typeof parametros.anotar === "string" ? parametros.anotar : undefined;
  // `?medida=ph` o `ec`: la medida del agua hecha a mano, ya elegida (componentes/agua-de-la-fase.tsx).
  const medidaPedida = anotarPedido === "medida" ? medidaAManoPedida(parametros.medida) : null;
  const conQr = (cambio: Record<string, string>) =>
    `${rutaPaginaCultivo(cultivo.id, "resumen")}?${new URLSearchParams({ desde: "qr", panel: "anotar", ...cambio })}`;

  return (
    <>
      <CabeceraSeccion
        data-cultivo={cultivo.nombre}
        data-pagina={pagina}
        titulo={cultivo.nombre}
        junto={
          <>
            <InsigniaCultivo enCurso={enCurso} />
            {seEnsenaElTipo() ? (
              <>
                {" "}
                <ChipTipo tipo={cultivo.tipo} />
              </>
            ) : null}
          </>
        }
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
        pestanas={pestanasCultivo(cultivo.id, presentes, cultivo.tipo)}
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
      {/* La ficha va en plegables, cerrados en el móvil: un ancla a `#coste` o a `#linaje` abre el suyo. */}
      {pagina === "resumen" ? <AbrirPlegada /> : null}

      {desdeQr ? (
        <nav className="acciones-qr fila" aria-label="Con el cultivo delante" data-desde-qr>
          <p className="meta">Con el cultivo delante:</p>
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
          {seCosecha(cultivo.tipo) ? (
            <BotonEnlace href={conQr({ anotar: "cosecha" })} nativo variante="secundario" data-accion-qr="cosecha">
              Apuntar una cosecha
            </BotonEnlace>
          ) : (
            <BotonEnlace href={conQr({ anotar: "medida" })} nativo variante="secundario" data-accion-qr="medida">
              Apuntar una medida
            </BotonEnlace>
          )}
        </nav>
      ) : null}


      {pagina === "ajustes" ? (
        // «Ajustes» son formularios cortos: en un monitor ancho, lado a lado (utilidades.css).
        <div className="rejilla-secciones" data-ajustes-cultivo>
          {secciones.map((s, i) => (
            <Fragment key={s.id}>{pintadas[i]}</Fragment>
          ))}
        </div>
      ) : (
        secciones.map((s, i) => <Fragment key={s.id}>{pintadas[i]}</Fragment>)
      )}

      {anotarEnPanel ? (
        <PanelDerecho id="anotar" titulo="Anotar" subtitulo={cultivo.nombre} ruta={ruta} parametros={parametros}>
          <FormularioAnotacion
            cultivoId={cultivo.id}
            ultimaOleada={cosecha.ultima_oleada}
            tipoCultivo={cultivo.tipo}
            tipoInicial={anotarPedido ?? "nota"}
            etiquetasUsadas={usadas}
            ultimasMedidas={ultimasMedidas(cultivo.id)}
            medidasPropias={medidasPropias()}
            medidaPedida={medidaPedida ?? undefined}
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

      {/* «Dividir la planta», en las de colección (`?panel=dividir`). */}
      <PanelDividir ctx={ctx} panel={panel} />

      {/* «Editar» de una anotación del diario (`?panel=editar-anotacion-<id>`). */}
      <PanelEditarAnotacion ctx={ctx} panel={panel} />

      {/* «Editar» de una de sus tareas (`?panel=editar-tarea-<id>`). */}
      <PanelEditarTarea panel={panel} zona={base.zona} ruta={ruta} parametros={parametros} />

    </>
  );
}
