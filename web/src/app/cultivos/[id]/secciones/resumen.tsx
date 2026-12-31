// Secciones de «Resumen» de un cultivo: su foco y sus tres números, sus tareas, sus horas fuera de rango, su ficha (lo
// que costó, sus notas y el linaje, en plegables) y su caja. «Cómo va» está en como-va.tsx.

import { textoFuera } from "@/lib/grafo-receta";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { BotonEnlace } from "@/app/componentes/boton";
import { Plegable } from "@/app/componentes/plegable";
import { costeCultivo, hayCoste, textoCostePorKilo, textoCosteTotal } from "@/lib/coste-cultivo";
import { costeEnergiaDeCultivo } from "@/lib/coste-cultivo-datos";
import { enlaceComparar } from "@/lib/comparar";
import { faltaAguaPocasSales } from "@/lib/agua-pocas-sales";
import { Aviso } from "@/app/componentes/aviso";
import { motivoCorto } from "@/lib/cierre-cultivo";
import { textoReparto, textoTotales } from "@/lib/cosecha";
import { diasTranscurridos, gramos } from "@/lib/cultivos";
import { ascendencia, avisoHermanos, descendencia, hermanos, resumenLinaje } from "@/lib/genealogia";
import { costeDeCultivo, textoCantidad, textoCoste as textoCosteInsumos } from "@/lib/inventario";
import { enlaceNuevoCultivo, rutaInformeCultivo, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { faseDelCultivo } from "@/lib/recetas";
import { rutaRecetaDeCultivo } from "@/lib/receta-de-cultivo";
import { enlaceTarea, tareasPendientes } from "@/lib/tareas";
import { aplicaModulo, mayuscula, seCosecha, vocabulario } from "@/lib/tipo-cultivo";
import { tieneHechos } from "@/lib/hechos-planta";
import { listarEstaciones } from "@/lib/estaciones";
import { cultivosEnCurso, fechaFormulario, listarAnotaciones } from "@/lib/cultivos";
import { estresCultivoEnCache } from "@/lib/estres-cultivo";
import { FormularioDivision } from "../../../componentes/formulario-division";
import { Seccion } from "../../../componentes/compartidos";
import { HorasFueraDeRango } from "../../../componentes/estres-cultivo";
import { ArbolGenealogia, AvisoContaminacionHermanos } from "../../../componentes/genealogia";
import { dias, porcentaje } from "../../../componentes/lista-cultivos";
import { EnlacePanel, PanelDerecho, enlacePanel } from "../../../componentes/panel-derecho";
import { FocoCultivo, type FaseFoco, type FotoFoco } from "../../../componentes/foco-cultivo";
import { portadaDeCultivo } from "@/lib/fotos";
import { srcsetFoto, urlFoto } from "@/lib/fotos-formato";
import { BloqueTareas } from "../../../componentes/tareas";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";
import { Dato, ListaDatos } from "@/app/componentes/lista-datos";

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
      aviso: actual.fuera
        ? textoFuera(actual)
        : actual.estado === "pendiente"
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
        <Link href={enlaceTarea(tarea.id)}>{tarea.titulo}</Link>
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
  // En lo que no son setas, en vez de la eficiencia: lo cosechado por día y por planta o bandeja.
  const { total_g, por_unidad, dias_cultivo, ejemplares } = ctx.cosecha;
  const { ejemplar } = vocabulario(cultivo.tipo);
  const porDia = textoReparto(total_g, por_unidad, dias_cultivo);
  const porEjemplar = textoReparto(total_g, por_unidad, ejemplares);
  // Si se ha contaminado, los hermanos en curso que conviene revisar (src/lib/genealogia.ts).
  const contaminacion = avisoHermanos(cultivo.id);
  return (
    <Seccion id="resumen" className="panel" data-cultivo={cultivo.nombre} titulo="Resumen" tituloSoloLector>
      {contaminacion ? <AvisoContaminacionHermanos cultivoId={cultivo.id} aviso={contaminacion} fecha={fecha} /> : null}
      {enCurso ? null : (
        // Cerrado, su resumen es el informe de cierre: lo primero que se ofrece.
        <p data-enlace-informe>
          <BotonEnlace href={rutaInformeCultivo(cultivo.id)}>Ver el informe de cierre</BotonEnlace>{" "}
          <span className="meta">
            {cultivo.cierre_motivo ? `Cerrado: ${motivoCorto(cultivo.cierre_motivo, cultivo.tipo)}. ` : ""}
            {seCosecha(cultivo.tipo) ? "Ficha, cosechas, clima" : "Ficha, clima"} por fase, fotos y la valoración, en una página para imprimir o guardar como PDF.
          </span>{" "}
          <Link href={rutaRecetaDeCultivo(cultivo.id)} data-crear-receta>
            Crear receta de este cultivo
          </Link>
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
      <ListaDatos>
        <Dato termino={enCurso ? "Día" : "Duración"}>
          {enCurso
            ? `${diasTranscurridos(cultivo.inicio, ahora_s, zona)}, desde el ${fecha.format(new Date(cultivo.inicio * 1000))}`
            : `${dias(diasTranscurridos(cultivo.inicio, cultivo.fin!, zona))}, del ${fecha.format(
                new Date(cultivo.inicio * 1000),
              )} al ${fecha.format(new Date(cultivo.fin! * 1000))}`}
        </Dato>
        {seCosecha(cultivo.tipo) ? (
          <Dato termino="Cosechado">
            {textoTotales(cultivo.cosechado_g, cultivo.cosechado_por_unidad)} en {cultivo.cosechas} {cultivo.cosechas === 1 ? "cosecha" : "cosechas"}
          </Dato>
        ) : null}
        {!seCosecha(cultivo.tipo) ? null : aplicaModulo(cultivo.tipo, "eficiencia") ? (
          <Dato
            termino={
              <>
                Eficiencia biológica
                <AyudaTermino clave="eficiencia-biologica" />
              </>
            }
          >
            {eficiencia ?? "sin peso del sustrato"}
          </Dato>
        ) : (
          <>
            {porDia ? <Dato termino="Por día de cultivo">{porDia}</Dato> : null}
            {ejemplar && cultivo.ejemplares !== null ? (
              <Dato termino={mayuscula(ejemplar.plural)} data-ejemplares>
                {cultivo.ejemplares}
                {porEjemplar ? ` · ${porEjemplar} por ${ejemplar.singular}` : ""}
              </Dato>
            ) : null}
            {cultivo.semilla_g !== null ? <Dato termino="Semilla por bandeja" data-semilla>{gramos(cultivo.semilla_g)}</Dato> : null}
          </>
        )}
      </ListaDatos>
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

/** Lo que se ha salido el clima de lo que admite su especie, con sus tres peores episodios; el resto, en el informe. */
export function SeccionEstres({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, ahora_s, zona } = ctx;
  return (
    <Seccion id="estres" titulo="Horas fuera de rango">
      <HorasFueraDeRango
        estres={estresCultivoEnCache(cultivo, listarAnotaciones(cultivo.id), ahora_s, zona)}
        nombre={cultivo.nombre}
        zona={zona}
        episodios={3}
        todos={`${rutaInformeCultivo(cultivo.id)}#horas-fuera-de-rango`}
      />
    </Seccion>
  );
}

/**
 * La ficha: lo que se apunta una vez y se consulta de tarde en tarde (lo que gastó y costó, sus
 * notas y de dónde viene). Va detrás de lo que cambia cada día («Cómo va» y «Tareas»). Cada
 * bloque es un plegable con su resumen en el título: con sitio se ve abierto y con su título
 * de siempre; en pantallas estrechas, cerrado (`plegable-estrecho`, plegables.css). Un enlace a
 * `#coste` o a `#linaje` abre el suyo (`AbrirPlegada`); sin JavaScript se abren con un toque.
 */
export function SeccionFicha({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, fecha, zona, ahora_s } = ctx;
  // Lo que gastó del inventario y lo que costó; con el precio del kWh puesto, más la energía
  // estimada que le toca (src/lib/actividad-datos.ts).
  // El total y el coste por kilo salen de la misma cuenta que el informe y la comparación
  // (src/lib/coste-cultivo.ts).
  const gastoInsumos = costeDeCultivo(cultivo.id);
  const costeEnergia = costeEnergiaDeCultivo(cultivo.id, { zona, ahora_s });
  const coste = costeCultivo({ insumos: gastoInsumos, energia: costeEnergia, gramos: cultivo.cosechado_g });
  // Trazabilidad (src/lib/genealogia.ts): de dónde viene, qué ha salido de él y sus hermanos.
  const linaje = { asc: ascendencia(cultivo.id)!, desc: descendencia(cultivo.id), hermanos: hermanos(cultivo.id) };
  const conGasto = gastoInsumos.lineas.length > 0 || hayCoste(coste);
  // Una planta de colección en curso se puede dividir: sale otra, enlazada aquí (panel `?panel=dividir`).
  const divisible = ctx.enCurso && tieneHechos(cultivo.tipo);
  const tituloCoste = conGasto ? "Insumos y coste" : "Notas";
  const resumenCoste = [
    coste.total !== null ? textoCosteTotal(coste) : null,
    coste.por_kg !== null ? textoCostePorKilo(coste) : null,
    coste.total === null && gastoInsumos.lineas.length > 0
      ? `${gastoInsumos.lineas.length} ${gastoInsumos.lineas.length === 1 ? "insumo" : "insumos"}`
      : null,
    conGasto && cultivo.notas ? "con notas" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Seccion id="ficha" titulo="Ficha" data-ficha-cultivo>
      {conGasto || cultivo.notas ? (
        <Plegable
          className="seccion-plegable plegable-estrecho"
          data-plegable="coste"
          resumen={
            <>
              <h3 className="titulo-plegable">{tituloCoste}</h3>
              {resumenCoste ? (
                <span className="meta" data-resumen-plegable>
                  {resumenCoste}
                </span>
              ) : null}
            </>
          }
        >
          <div id="coste" className="bloque-ficha-cultivo pila hueco-3" data-coste-cultivo>
            <h3>{tituloCoste}</h3>
            {conGasto ? (
              <ListaDatos>
                {gastoInsumos.lineas.length > 0 ? (
                  <Dato termino="Insumos" data-coste-insumos={gastoInsumos.coste ?? ""}>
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
                  </Dato>
                ) : null}
                {hayCoste(coste) ? (
                  <>
                    <Dato termino="Coste" data-coste-total={coste.total ?? ""}>
                      {textoCosteTotal(coste)}
                      {coste.energia !== null ? (
                        <span className="meta">
                          {" "}
                          · {coste.insumos !== null ? `${textoCosteInsumos(coste.insumos)} de insumos y ` : ""}
                          {textoCosteInsumos(coste.energia)} de energía estimada
                        </span>
                      ) : null}
                    </Dato>
                    {seCosecha(cultivo.tipo) ? <Dato termino="Coste por kilo" data-coste-kilo={coste.por_kg ?? ""}>{textoCostePorKilo(coste)}</Dato> : null}
                  </>
                ) : null}
              </ListaDatos>
            ) : null}
            {cultivo.notas ? <p className="notas-cultivo">{cultivo.notas}</p> : null}
          </div>
        </Plegable>
      ) : null}
      <Plegable
        className="seccion-plegable plegable-estrecho"
        data-plegable="linaje"
        resumen={
          <>
            <h3 className="titulo-plegable">Origen y linaje</h3>
            <span className="meta" data-resumen-plegable>
              {resumenLinaje(linaje.asc, linaje.desc, linaje.hermanos)}
            </span>
          </>
        }
      >
        <div id="linaje" className="bloque-ficha-cultivo pila hueco-3" data-linaje>
          <h3>Origen y linaje</h3>
          <ArbolGenealogia
            cultivo={{
              id: cultivo.id,
              nombre: cultivo.nombre,
              relacion: cultivo.origen_cultivo_id === null ? null : cultivo.origen_relacion,
              tipo: cultivo.tipo,
            }}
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
            {divisible ? (
              <EnlacePanel ruta={ctx.ruta} parametros={ctx.parametros} panel="dividir" variante="secundario" tamano="pequeno">
                Dividir la planta
              </EnlacePanel>
            ) : null}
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
      </Plegable>
    </Seccion>
  );
}

export function SeccionCaja({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, enCurso, companeros, queManda, estancias, fechaHora, ruta, parametros } = ctx;
  // La especie pide agua de pocas sales y la caja no la declara: se dice mientras siga ahí.
  const sinAgua = enCurso ? faltaAguaPocasSales(cultivo, cultivo.estacion_id) : null;
  return (
    <Seccion id="caja" data-caja={cultivo.estacion_nombre} titulo="Caja">
      {sinAgua ? (
        <Aviso tono="aviso" titulo="Pide agua de pocas sales" data-falta-agua-pocas-sales>
          <p>
            {sinAgua.nombre} pide agua de pocas sales (destilada, de ósmosis o de lluvia) y «{cultivo.estacion_nombre}» no la
            declara: la niebla deja en las hojas las sales del agua. Si ya la usas, márcalo en{" "}
            <Link href={`/estaciones/${cultivo.estacion_id}/mantenimiento#mantenimiento`}>Mantenimiento de la caja</Link>.
          </p>
        </Aviso>
      ) : null}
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
        <div className="fila fila-continua">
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
              </>
            )}
          </p>
          {companeros.length > 0 ? <AyudaTermino clave="manda" /> : null}
        </div>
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

/** El id del panel derecho de «Dividir la planta». */
export const PANEL_DIVIDIR = "dividir";

/**
 * «Dividir la planta» (`?panel=dividir`): el nombre de la que sale, su caja (las que tienen una
 * plaza libre) y la fecha. Solo en una planta de colección en curso (src/lib/hechos-planta.ts).
 */
export function PanelDividir({ ctx, panel }: { ctx: ContextoCultivo; panel: string | null }) {
  const { cultivo, ruta, parametros, zona, ahora_s, enCurso } = ctx;
  if (panel !== PANEL_DIVIDIR || !enCurso || !tieneHechos(cultivo.tipo)) return null;
  const cajas = listarEstaciones().map((e) => ({
    id: e.id,
    nombre: e.nombre,
    llena: cultivosEnCurso(e.id).length >= e.plazas,
  }));
  return (
    <PanelDerecho id={PANEL_DIVIDIR} titulo="Dividir la planta" subtitulo={cultivo.nombre} ruta={ruta} parametros={parametros}>
      <p className="ayuda-seccion" data-ayuda-seccion>
        Crea otra planta con la misma especie y el mismo sustrato, que sale de esta por división: queda enlazada en
        «Origen y linaje» de las dos, y en el diario de esta se apunta la división. La nueva empieza sin receta.
      </p>
      <FormularioDivision
        cultivoId={cultivo.id}
        nombre={`${cultivo.nombre}, división`}
        cajas={cajas}
        cajaActual={cultivo.estacion_id}
        hoy={fechaFormulario(ahora_s, zona)}
        inicio={fechaFormulario(cultivo.inicio, zona)}
      />
    </PanelDerecho>
  );
}

export const PINTORES_RESUMEN: PintoresCultivo<"resumen" | "tareas" | "estres" | "ficha" | "caja"> = {
  resumen: (ctx) => <SeccionResumen ctx={ctx} />,
  tareas: (ctx) => <SeccionTareasCultivo ctx={ctx} />,
  estres: (ctx) => <SeccionEstres ctx={ctx} />,
  ficha: (ctx) => <SeccionFicha ctx={ctx} />,
  caja: (ctx) => <SeccionCaja ctx={ctx} />,
};
