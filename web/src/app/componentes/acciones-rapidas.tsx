"use client";

// Los formularios de las acciones rápidas del móvil (/rapido, src/lib/acciones-rapidas.ts):
// cada uno en una sola pantalla, con pocos campos y botones grandes, y al terminar una
// confirmación clara («Anotado en Bloque A») con «Deshacer» cuando existe. Llaman a las
// acciones de servidor de siempre; no hay ninguna propia.

import { Fragment, useEffect, useState } from "react";
import {
  COOKIE_RAPIDO,
  codificarUltimos,
  enlaceRapido,
  leerUltimos,
  mensajeHecho,
  type Contexto,
  type IdAccionRapida,
  type MantenimientoDeUnToque,
} from "@/lib/acciones-rapidas";
import { DURACION_LUZ_S, detalleLuzAMano, resumenLucesAMano } from "@/lib/api-estacion/luces-a-mano";
import type { LuzAMano } from "@/lib/api-estacion/tipos";
import { duracion } from "@/lib/duracion";
import type { MedidaApuntada } from "@/lib/medidas-cultivo";
import { cambiarLucesAMano, type EstadoAccionManual } from "../estaciones/[id]/acciones";
import { anotarEnDiario, borrarAnotacion, type EstadoCultivo } from "../cultivos/acciones";
import { completar, completarConMantenimiento } from "../tareas/acciones";
import { marcarMantenimiento, type EstadoAccionMantenimiento } from "../estaciones/[id]/acciones-mantenimiento";
import { CampoFotos } from "./campo-fotos";
import { PedirClave } from "./campo-clave-actualizacion";
import { EstadoVacio, MensajeResultado } from "./compartidos";
import { textoOrdenLuz } from "./luces-a-mano";
import { AyudaTermino } from "./ayuda-termino";
import { CamposMedidaCultivo } from "./campos-medida";
import { CamposCantidad } from "./formularios-cultivo";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { FechaTarea } from "./fecha-tarea";
import { Tarjeta } from "./tarjeta";
import { useAccionFormulario } from "./usar-accion-formulario";
import { TIPO_POR_DEFECTO, mayuscula, vocabulario, type TipoCultivo } from "@/lib/tipo-cultivo";

const UN_ANO_S = 365 * 24 * 3600;

/**
 * Recuerda en el dispositivo el cultivo o la caja elegidos, para ponerlos primero la próxima
 * vez (cookie `setops_rapido`). No pinta nada.
 */
export function RecordarEleccion({ cultivo, estacion }: Contexto) {
  useEffect(() => {
    const previa = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${COOKIE_RAPIDO}=`))
      ?.slice(COOKIE_RAPIDO.length + 1);
    const valor = codificarUltimos(leerUltimos(previa), { cultivo, estacion });
    document.cookie = `${COOKIE_RAPIDO}=${valor}; path=/; max-age=${UN_ANO_S}; samesite=lax`;
  }, [cultivo, estacion]);
  return null;
}

/**
 * La confirmación al terminar: grande, con «Deshacer» si se puede y el enlace a otra acción.
 * «Deshacer» es un formulario con la acción de servidor que lo revierte: funciona también sin
 * JavaScript.
 */
function Hecho({ mensaje, deshacer }: { mensaje: string; deshacer?: { accion: (datos: FormData) => Promise<void>; id: number } }) {
  const [deshecho, setDeshecho] = useState(false);
  return (
    <div className="hecho-rapido" role="status" data-hecho-rapido={deshecho ? "deshecho" : "hecho"}>
      <p>
        <strong>{deshecho ? "Deshecho." : mensaje}</strong>
      </p>
      {deshacer && !deshecho ? (
        <form action={deshacer.accion} onSubmit={() => setDeshecho(true)}>
          <input type="hidden" name="id" value={deshacer.id} />
          <Boton type="submit" variante="secundario" data-deshacer-rapido>
            Deshacer
          </Boton>
        </form>
      ) : null}
    </div>
  );
}

/**
 * Anotar, foto o cosecha en un cultivo: la misma acción que la anotación de su página
 * (`anotarEnDiario`), con solo los campos de esa acción.
 */
export function AnotarRapido({
  accion,
  cultivo,
  ultimaOleada,
  medidas = [],
  propias = [],
  como,
}: {
  accion: Extract<IdAccionRapida, "anotar" | "foto" | "cosecha" | "medida">;
  cultivo: { id: number; nombre: string; tipo?: TipoCultivo };
  ultimaOleada: number | null;
  /** Solo en «medida»: la última de cada cosa que se mide en él, la más reciente primero. */
  medidas?: MedidaApuntada[];
  /** Las medidas con nombre propio que ya hay. */
  propias?: string[];
  /** De cuál de `medidas` se parte; sin ella, la primera. */
  como?: number;
}) {
  // Cómo se llama la tanda de una cosecha en este cultivo: «oleada» en setas, «corte» en plantas.
  const { tanda } = vocabulario(cultivo.tipo ?? TIPO_POR_DEFECTO);
  const contable = (cultivo.tipo ?? TIPO_POR_DEFECTO) !== "seta";
  const [estado, enviar, enviando] = useAccionFormulario<EstadoCultivo>(anotarEnDiario);
  const [reduciendo, setReduciendo] = useState(false);
  const hecho = estado?.ok ? mensajeHecho(accion, cultivo.nombre, estado.mensaje) : null;
  const idHecho = estado?.ok ? estado.id : undefined;
  return (
    <>
      <form {...enviar} className="formulario-rapido" data-accion-rapida={accion}>
        <input type="hidden" name="cultivo" value={cultivo.id} />
        {accion === "anotar" ? (
          <>
            <fieldset className="tipos-anotacion opciones-rapidas">
              <legend>Qué anotas</legend>
              <label className="tipo-anotacion">
                <input type="radio" name="tipo" value="nota" defaultChecked />
                <span>Nota</span>
              </label>
              <label className="tipo-anotacion">
                <input type="radio" name="tipo" value="incidencia" />
                <span>Incidencia</span>
              </label>
            </fieldset>
            <Campo etiqueta="Qué ves">
              <textarea id="texto-rapido" name="texto" rows={3} maxLength={2000} required enterKeyHint="done" />
            </Campo>
          </>
        ) : accion === "foto" ? (
          <>
            <input type="hidden" name="tipo" value="nota" />
            {/* key: tras guardar, el campo vuelve vacío (y su estado con él); con un error se queda. */}
            <CampoFotos key={estado?.ok ? estado.marca : 0} alOcupado={setReduciendo} camara />
            {/* Una anotación lleva siempre texto: «Foto» si no se dice nada más. */}
            <Campo etiqueta="Comentario">
              <input
                id="texto-rapido"
                name="texto"
                type="text"
                maxLength={2000}
                required
                defaultValue="Foto"
                autoComplete="off"
                enterKeyHint="send"
              />
            </Campo>
          </>
        ) : accion === "medida" ? (
          <>
            <input type="hidden" name="tipo" value="medida" />
            {/* key: al pasar a otra de las que ya se miden, sus campos parten de ella. */}
            <CamposMedidaCultivo key={como ?? 0} id="rapido" ultimas={medidas} propias={propias} como={como} plegado={medidas.length > 0} />
          </>
        ) : (
          <>
            <input type="hidden" name="tipo" value="cosecha" />
            <div className="campos">
              <Campo etiqueta="Peso" unidad="g">
                <input
                  id="peso-rapido"
                  name="peso_g"
                  inputMode="decimal"
                  pattern="[0-9]+([.,][0-9]+)?"
                  autoComplete="off"
                  enterKeyHint="next"
                  // Las setas se pesan; lo demás se puede contar, y el servidor pide una de las dos cosas.
                  required={!contable}
                  placeholder="350"
                />
              </Campo>
              {contable ? <CamposCantidad id="rapido" tipo={cultivo.tipo} /> : null}
              <Campo
                etiqueta={mayuscula(tanda.singular)}
                ayuda={
                  ultimaOleada === null
                    ? `${tanda.femenino ? "La primera" : "El primero"}: 1.`
                    : `${tanda.femenino ? "La última apuntada es la" : "El último apuntado es el"} ${ultimaOleada}.`
                }
                trasEtiqueta={<AyudaTermino clave={(cultivo.tipo ?? TIPO_POR_DEFECTO) === TIPO_POR_DEFECTO ? "oleada" : "tipo-cultivo"} />}
              >
                <input
                  // key: tras apuntar una oleada nueva, propone esa.
                  key={ultimaOleada ?? 0}
                  id="oleada-rapido"
                  name="oleada"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  enterKeyHint="send"
                  defaultValue={String(ultimaOleada ?? 1)}
                />
              </Campo>
            </div>
          </>
        )}
        <Boton type="submit" className="boton-enviar-rapido" disabled={enviando || reduciendo}>
          {enviando
            ? "Guardando…"
            : accion === "anotar"
              ? "Anotar"
              : accion === "foto"
                ? "Guardar la foto"
                : accion === "medida"
                  ? "Apuntar la medida"
                  : "Apuntar la cosecha"}
        </Boton>
        {estado && !estado.ok ? <MensajeResultado resultado={estado} /> : null}
      </form>
      {hecho ? (
        <Hecho
          key={estado!.marca}
          mensaje={hecho}
          deshacer={idHecho !== undefined ? { accion: borrarAnotacion, id: idHecho } : undefined}
        />
      ) : null}
    </>
  );
}

export interface TareaRapida {
  id: number;
  titulo: string;
  /** «vencida hace 2 días», «hoy». */
  cuando: string;
  vencida: boolean;
  /** Cultivo o caja a la que va, si va a alguna. */
  deQue: string | null;
  /** Es la de un aviso de mantenimiento: al marcarla se apunta también el mantenimiento. */
  mantenimiento: boolean;
  /** Y es la de limpiar el depósito, en una caja que lleva la cuenta del relleno: un segundo botón lo apunta también. */
  conRelleno: boolean;
}

/**
 * Las tareas de hoy y las vencidas, cada una con su botón «Hecha» (un formulario con la acción
 * de las tareas: funciona sin JavaScript). La confirmación con «Deshacer» es el aviso temporal
 * que pone la propia acción, el mismo que en `/tareas`: reabre la tarea y quita la siguiente
 * de una que se repite.
 */
export function TareasRapidas({ tareas }: { tareas: TareaRapida[] }) {
  return (
    <>
      {tareas.length === 0 ? (
        <EstadoVacio dibujo="en-orden">No queda ninguna tarea para hoy ni vencida.</EstadoVacio>
      ) : (
        <ul className="tareas-rapidas lista-limpia pila">
          {tareas.map((t) => (
            <Tarjeta como="li" key={t.id} data-tarea-rapida={t.id} data-urgencia={t.vencida ? "vencida" : "hoy"}>
              <div className="texto-tarea-rapida">
                <strong>{t.titulo}</strong>
                <span className="meta">
                  <FechaTarea urgencia={t.vencida ? "vencida" : "hoy"}>{t.cuando}</FechaTarea>
                  {t.deQue ? ` · ${t.deQue}` : ""}
                </span>
              </div>
              <form action={t.mantenimiento ? completarConMantenimiento : completar} className="pila">
                <input type="hidden" name="id" value={t.id} />
                <Boton type="submit" aria-label={`Marcar hecha: ${t.titulo}`}>
                  Hecha
                </Boton>
                {t.conRelleno ? (
                  <Boton type="submit" variante="secundario" name="con_relleno" value="1" aria-label={`Marcar hecha, y rellenado: ${t.titulo}`} data-con-relleno>
                    Y rellenado
                  </Boton>
                ) : null}
              </form>
            </Tarjeta>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * «Rellené el depósito» y los otros mantenimientos rápidos de una caja: la acción «Hecho hoy»
 * de su sección «Mantenimiento» (`marcarMantenimiento`), un botón por tipo.
 * La limpieza del depósito puede llevar otro que apunta también el relleno: como un botón solo
 * envía un campo, el tipo va en un formulario aparte (vale sin JavaScript).
 */
export function MantenimientoRapido({
  estacion,
  tipos,
}: {
  estacion: { id: number; nombre: string };
  /** El depósito primero (si la caja lo tiene apuntado) y después los otros mantenimientos rápidos. */
  tipos: readonly MantenimientoDeUnToque[];
}) {
  const [estado, enviar, enviando] = useAccionFormulario<EstadoAccionMantenimiento>(marcarMantenimiento);
  // El depósito, si está, es el botón grande; los demás, debajo.
  const principal = tipos[0]?.tipo === "deposito" ? tipos[0] : null;
  const otros = principal ? tipos.slice(1) : tipos;
  const idConRelleno = "mantenimiento-con-relleno";
  const conRelleno = otros.find((t) => t.conRelleno);
  return (
    <>
      <form {...enviar} className="formulario-rapido" data-accion-rapida="deposito">
        <input type="hidden" name="estacion_id" value={estacion.id} />
        {principal ? (
          <Boton type="submit" name="tipo" value={principal.tipo} className="boton-enviar-rapido" disabled={enviando}>
            {principal.texto}
          </Boton>
        ) : null}
        {otros.length > 0 ? (
          <fieldset className="otros-mantenimientos">
            <legend>Otro mantenimiento, hecho hoy</legend>
            {otros.map((t) => (
              <Fragment key={t.tipo}>
                <Boton type="submit" name="tipo" value={t.tipo} variante="secundario" disabled={enviando}>
                  {t.texto}
                </Boton>
                {t.conRelleno ? (
                  <Boton type="submit" form={idConRelleno} name="con_relleno" value="1" variante="secundario" disabled={enviando} data-con-relleno>
                    {t.conRelleno}
                  </Boton>
                ) : null}
              </Fragment>
            ))}
          </fieldset>
        ) : null}
        {estado?.ok ? (
          <Hecho key={estado.marca} mensaje={`Apuntado en ${estacion.nombre}: ${estado.mensaje.replace(/^Apuntado: /, "")}`} />
        ) : (
          <MensajeResultado resultado={estado} />
        )}
      </form>
      {conRelleno ? (
        <form {...enviar} id={idConRelleno} hidden>
          <input type="hidden" name="estacion_id" value={estacion.id} />
          <input type="hidden" name="tipo" value={conRelleno.tipo} />
        </form>
      ) : null}
    </>
  );
}

export interface LuzRapida extends Pick<LuzAMano, "modo" | "restante_s"> {
  id: string;
  nombre: string;
  /** Pedida encendida, pero una salvaguarda la tiene apagada. */
  frenada: boolean;
}

/**
 * «Encender la luz»: 15 minutos, todas o una, y de vuelta a su horario. Es la acción de «Luces a
 * mano» (`cambiarLucesAMano`), con su contraseña, que se pide al pulsar si la web no la tiene.
 * Con alguna encendida ofrece hacer la foto.
 */
export function LucesRapidas({ estacionId, luces, conFoto }: { estacionId: number; luces: readonly LuzRapida[]; /** La caja tiene un cultivo en curso al que hacerle la foto. */ conFoto: boolean }) {
  const [resultado, enviar, enviando] = useAccionFormulario<EstadoAccionManual>(cambiarLucesAMano);
  const pide = resultado?.pideClave;
  const tiempo = duracion(DURACION_LUZ_S);
  const unica = luces.length === 1 ? luces[0] : null;
  return (
    <>
      <form {...enviar} className="formulario-rapido" data-accion-rapida="luz">
        <input type="hidden" name="estacion_id" value={estacionId} />
        <input type="hidden" name="duracion_s" value={DURACION_LUZ_S} />
        {pide ? <PedirClave pide={pide} orden={textoOrdenLuz(pide.valor, luces)} enviando={enviando} /> : null}
        {unica ? (
          <p className="meta" data-luz-rapida={unica.id} data-modo={unica.modo}>
            {unica.nombre}: {detalleLuzAMano(unica)}
          </p>
        ) : (
          <p className="meta" data-resumen-luces>
            {resumenLucesAMano(luces)}
          </p>
        )}
        <Boton type="submit" name="orden_luz" value={`${unica?.id ?? "todas"}:encendido`} className="boton-enviar-rapido" disabled={enviando}>
          {unica ? `Encender ${tiempo}` : `Todas ${tiempo}`}
        </Boton>
        {unica ? null : (
          <fieldset className="luces-rapidas">
            <legend>Solo una, {tiempo}</legend>
            {luces.map((l) => (
              <Boton key={l.id} type="submit" name="orden_luz" value={`${l.id}:encendido`} variante="secundario" className="luz-rapida" disabled={enviando} data-luz-rapida={l.id} data-modo={l.modo}>
                <span>{l.nombre}</span>
                {l.modo === "auto" ? null : <span className="meta">{detalleLuzAMano(l)}</span>}
              </Boton>
            ))}
          </fieldset>
        )}
        {luces.some((l) => l.modo !== "auto") ? (
          <Boton type="submit" name="orden_luz" value="todas:auto" variante="secundario" className="boton-enviar-rapido" disabled={enviando}>
            Volver a su horario
          </Boton>
        ) : null}
        {/* Al pedir la contraseña basta el campo, que recibe el foco: no ha fallado nada. */}
        {resultado?.ok ? <Hecho key={resultado.marca} mensaje={resultado.mensaje} /> : pide?.motivo === "falta" ? null : <MensajeResultado resultado={resultado} />}
      </form>
      {conFoto && luces.some((l) => l.modo === "encendido") ? (
        <BotonEnlace href={enlaceRapido("foto", { estacion: estacionId })} className="boton-enviar-rapido" data-foto-con-luz>
          Hacer una foto
        </BotonEnlace>
      ) : null}
    </>
  );
}
