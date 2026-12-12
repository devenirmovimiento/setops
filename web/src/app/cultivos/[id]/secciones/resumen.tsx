// Secciones de «Resumen» de un cultivo: sus datos (con el linaje y lo que costó), sus tareas
// y su caja. «Cómo va» está en como-va.tsx.

import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { BotonEnlace } from "@/app/componentes/boton";
import { costeCultivo, hayCoste, textoCostePorKilo, textoCosteTotal } from "@/lib/coste-cultivo";
import { costeEnergiaDeCultivo } from "@/lib/coste-cultivo-datos";
import { enlaceComparar } from "@/lib/comparar";
import { MOTIVOS_CIERRE_CORTOS, diasTranscurridos, gramos } from "@/lib/cultivos";
import { ascendencia, avisoHermanos, descendencia, hermanos } from "@/lib/genealogia";
import { costeDeCultivo, textoCantidad, textoCoste as textoCosteInsumos } from "@/lib/inventario";
import { enlaceNuevoCultivo, rutaInformeCultivo, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { faseDelCultivo } from "@/lib/recetas";
import { tareasPendientes } from "@/lib/tareas";
import { Seccion } from "../../../componentes/compartidos";
import { ArbolGenealogia, AvisoContaminacionHermanos } from "../../../componentes/genealogia";
import { dias, porcentaje } from "../../../componentes/lista-cultivos";
import { EnlacePanel, enlacePanel } from "../../../componentes/panel-derecho";
import { FocoCultivo, type FaseFoco, type FotoFoco } from "../../../componentes/foco-cultivo";
import { portadaDeCultivo } from "@/lib/fotos";
import { srcsetFoto, urlFoto } from "@/lib/fotos-formato";
import { BloqueTareas } from "../../../componentes/tareas";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";

/** La fase en la que va, para la cabecera: la de su receta o, sin ella, la última anotada. */
function faseFoco(ctx: ContextoCultivo): FaseFoco | null {
  const { cultivo, linea, enCurso, ahora_s, zona } = ctx;
  if (!enCurso) return null;
  const actual = linea?.actual;
  if (actual) {
    return {
      nombre: actual.nombre,
      dia: actual.dia,
      de: actual.de,
      // Sin un cambio programado detrás, sale por un hito o a mano: sus días son orientativos.
      aproximado: actual.de !== null && linea.siguiente === null && linea.enEspera.length > 0,
      aviso:
        actual.estado === "pendiente"
          ? "sus consignas aún no se han aplicado"
          : actual.estado === "fallida"
            ? "sus consignas no se pudieron aplicar"
            : null,
    };
  }
  const anotada = faseDelCultivo(cultivo, ahora_s, zona);
  return { nombre: anotada.nombre, dia: anotada.dia, de: anotada.de, aproximado: false, aviso: null };
}

/** Lo siguiente que toca: el próximo cambio de fase, la salida que espera o su próxima tarea. */
function loSiguiente(ctx: ContextoCultivo): ReactNode {
  const { cultivo, linea, enCurso, fechaHora, fecha } = ctx;
  if (!enCurso) return null;
  if (linea?.siguiente) {
    return (
      <>
        Pasa a <strong>{linea.siguiente.nombre}</strong> el{" "}
        <time dateTime={new Date(linea.siguiente.cuando * 1000).toISOString()}>
          {fechaHora.format(new Date(linea.siguiente.cuando * 1000))}
        </time>
        .
      </>
    );
  }
  const espera = linea?.enEspera[0];
  if (espera) {
    return (
      <>
        Pasa a <strong>{espera.fase}</strong> {espera.texto}.{" "}
        <Link href={rutaPaginaCultivo(cultivo.id, "fases")}>Ver sus fases</Link>
      </>
    );
  }
  const tarea = tareasPendientes({ cultivoId: cultivo.id })[0];
  if (tarea) {
    return (
      <>
        <Link href={`/tareas#tarea-${tarea.id}`}>{tarea.titulo}</Link>
        {tarea.vence !== null ? (
          <>
            , para el <time dateTime={new Date(tarea.vence * 1000).toISOString()}>{fecha.format(new Date(tarea.vence * 1000))}</time>
          </>
        ) : null}
        .
      </>
    );
  }
  return linea?.actual ? "Es la última fase de la receta." : null;
}

/**
 * Su foto de portada (src/lib/fotos.ts): la que eligió la persona en Fotos o, si no eligió
 * ninguna, la más reciente (la primera de la última anotación que lleva alguna).
 */
function fotoPortada(ctx: ContextoCultivo): FotoFoco | null {
  const { cultivo, fechaHora } = ctx;
  const p = portadaDeCultivo(cultivo.id);
  if (!p) return null;
  return {
    src: urlFoto(p.id, "miniatura"),
    srcset: srcsetFoto(p.id, p.ancho, p.alto),
    href: `${rutaPaginaCultivo(cultivo.id, "fotos")}#galeria`,
    cuando: fechaHora.format(new Date(p.ts * 1000)),
    fechaIso: new Date(p.ts * 1000).toISOString(),
    texto: p.texto.length > 80 ? `${p.texto.slice(0, 79)}…` : p.texto,
    elegida: p.elegida,
  };
}

export function SeccionResumen({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, enCurso, fecha, zona, ahora_s } = ctx;
  const eficiencia = porcentaje(cultivo.eficiencia_pct);
  // Lo que gastó del inventario y lo que costó; con el precio del kWh puesto, más la energía
  // estimada que le toca (src/lib/actividad-datos.ts).
  // El total y el coste por kilo salen de la misma cuenta que el informe y la comparación
  // (src/lib/coste-cultivo.ts).
  const gastoInsumos = costeDeCultivo(cultivo.id);
  const costeEnergia = costeEnergiaDeCultivo(cultivo.id, { zona, ahora_s });
  const coste = costeCultivo({ insumos: gastoInsumos, energia: costeEnergia, gramos: cultivo.cosechado_g });
  // Trazabilidad (src/lib/genealogia.ts): de dónde viene, qué ha salido de él, sus hermanos
  // y, si se ha contaminado, los hermanos en curso que conviene revisar.
  const linaje = { asc: ascendencia(cultivo.id)!, desc: descendencia(cultivo.id), hermanos: hermanos(cultivo.id) };
  const contaminacion = avisoHermanos(cultivo.id);
  return (
    <Seccion id="resumen" className="panel" data-cultivo={cultivo.nombre} titulo="Resumen" tituloSoloLector>
      {contaminacion ? <AvisoContaminacionHermanos cultivoId={cultivo.id} aviso={contaminacion} fecha={fecha} /> : null}
      {enCurso ? null : (
        // Cerrado, su resumen es el informe de cierre: lo primero que se ofrece.
        <p data-enlace-informe>
          <BotonEnlace href={rutaInformeCultivo(cultivo.id)}>Ver el informe de cierre</BotonEnlace>{" "}
          <span className="meta">
            {cultivo.cierre_motivo ? `Cerrado: ${MOTIVOS_CIERRE_CORTOS[cultivo.cierre_motivo]}. ` : ""}Ficha, cosechas, clima
            por fase, fotos y la valoración, en una página para imprimir o guardar como PDF.
          </span>
        </p>
      )}
      <FocoCultivo
        especie={cultivo.especie || null}
        donde={
          <>
            En <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
            {cultivo.sustrato ? ` · ${cultivo.sustrato}` : ""}
            {cultivo.sustrato_g !== null ? ` (${gramos(cultivo.sustrato_g)})` : ""}
            {cultivo.receta ? ` · receta «${cultivo.receta}»` : ""}
          </>
        }
        fase={faseFoco(ctx)}
        siguiente={loSiguiente(ctx)}
        foto={fotoPortada(ctx)}
        anotar={enCurso ? enlacePanel(ctx.ruta, ctx.parametros, "anotar") : null}
      />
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
        {gastoInsumos.lineas.length > 0 ? (
          <div data-coste-insumos={gastoInsumos.coste ?? ""}>
            <dt>Insumos</dt>
            <dd>
              {gastoInsumos.lineas.map((l) => `${textoCantidad(l.cantidad, l.unidad)} de ${l.nombre}`).join(", ")}
              {gastoInsumos.coste !== null ? (
                <span className="meta">
                  {" "}
                  · coste {textoCosteInsumos(gastoInsumos.coste)}
                  {gastoInsumos.incompleto ? " (alguno sin precio)" : ""}
                </span>
              ) : null}
              <span className="meta">
                {" · "}
                <Link href="/inventario">ver el inventario</Link>
              </span>
            </dd>
          </div>
        ) : null}
        {hayCoste(coste) ? (
          <>
            <div data-coste-total={coste.total ?? ""}>
              <dt>Coste</dt>
              <dd>
                {textoCosteTotal(coste)}
                {coste.energia !== null ? (
                  <span className="meta">
                    {" "}
                    · {coste.insumos !== null ? `${textoCosteInsumos(coste.insumos)} de insumos y ` : ""}
                    {textoCosteInsumos(coste.energia)} de energía estimada
                  </span>
                ) : null}
              </dd>
            </div>
            <div data-coste-kilo={coste.por_kg ?? ""}>
              <dt>Coste por kilo</dt>
              <dd>{textoCostePorKilo(coste)}</dd>
            </div>
          </>
        ) : null}
      </dl>
      {cultivo.notas ? <p className="notas-cultivo">{cultivo.notas}</p> : null}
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
    </Seccion>
  );
}

export function SeccionTareasCultivo({ ctx }: { ctx: ContextoCultivo }) {
  return (
    <Seccion id="tareas" titulo="Tareas">
      <BloqueTareas
        tareas={tareasPendientes({ cultivoId: ctx.cultivo.id })}
        ahora_s={ctx.ahora_s}
        zona={ctx.zona}
        tipo="cultivo"
        cultivoId={ctx.cultivo.id}
        vacio="No hay tareas pendientes para este cultivo."
        pagina={{ ruta: ctx.ruta, parametros: ctx.parametros }}
      />
    </Seccion>
  );
}

export function SeccionCaja({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, enCurso, companeros, queManda, estancias, fechaHora, ruta, parametros } = ctx;
  return (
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
          <ol data-estancias>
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
  );
}

export const PINTORES_RESUMEN: PintoresCultivo<"resumen" | "tareas" | "caja"> = {
  resumen: (ctx) => <SeccionResumen ctx={ctx} />,
  tareas: (ctx) => <SeccionTareasCultivo ctx={ctx} />,
  caja: (ctx) => <SeccionCaja ctx={ctx} />,
};
