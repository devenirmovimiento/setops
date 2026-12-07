"use client";

// Los formularios de las acciones rápidas del móvil (/rapido, src/lib/acciones-rapidas.ts):
// cada uno en una sola pantalla, con pocos campos y botones grandes, y al terminar una
// confirmación clara («Anotado en Bloque A») con «Deshacer» cuando existe. Llaman a las
// acciones de servidor de siempre; no hay ninguna propia.

import { useActionState, useEffect, useState } from "react";
import {
  COOKIE_RAPIDO,
  codificarUltimos,
  leerUltimos,
  mensajeHecho,
  type Contexto,
  type IdAccionRapida,
} from "@/lib/acciones-rapidas";
import { anotarEnDiario, borrarAnotacion, type EstadoCultivo } from "../cultivos/acciones";
import { completar, completarConMantenimiento, reabrir } from "../tareas/acciones";
import { marcarMantenimiento, type EstadoAccionMantenimiento } from "../estaciones/[id]/acciones-mantenimiento";
import { CampoFotos } from "./campo-fotos";
import { MensajeResultado } from "./compartidos";
import { AyudaTermino } from "./ayuda-termino";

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
          <button type="submit" className="secundario" data-deshacer-rapido>
            Deshacer
          </button>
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
}: {
  accion: Extract<IdAccionRapida, "anotar" | "foto" | "cosecha">;
  cultivo: { id: number; nombre: string };
  ultimaOleada: number | null;
}) {
  const [estado, enviar, enviando] = useActionState<EstadoCultivo | null, FormData>(anotarEnDiario, null);
  const [reduciendo, setReduciendo] = useState(false);
  const hecho = estado?.ok ? mensajeHecho(accion, cultivo.nombre, estado.mensaje) : null;
  const idHecho = estado?.ok ? estado.id : undefined;
  return (
    <>
      <form action={enviar} className="formulario-rapido" data-accion-rapida={accion}>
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
            <div className="campo">
              <label htmlFor="texto-rapido">Qué ves</label>
              <textarea id="texto-rapido" name="texto" rows={3} maxLength={2000} required enterKeyHint="done" />
            </div>
          </>
        ) : accion === "foto" ? (
          <>
            <input type="hidden" name="tipo" value="nota" />
            {/* key: tras guardar, el campo vuelve vacío (y su estado con él). */}
            <CampoFotos key={estado?.marca ?? 0} alOcupado={setReduciendo} camara />
            <div className="campo">
              <label htmlFor="texto-rapido">Comentario</label>
              {/* Una anotación lleva siempre texto: «Foto» si no se dice nada más. */}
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
            </div>
          </>
        ) : (
          <>
            <input type="hidden" name="tipo" value="cosecha" />
            <div className="campos">
              <div className="campo">
                <label htmlFor="peso-rapido">Peso</label>
                <span className="con-unidad">
                  <input
                    id="peso-rapido"
                    name="peso_g"
                    inputMode="decimal"
                    pattern="[0-9]+([.,][0-9]+)?"
                    autoComplete="off"
                    enterKeyHint="next"
                    required
                    placeholder="350"
                  />
                  <span className="unidad">g</span>
                </span>
              </div>
              <div className="campo">
                <label htmlFor="oleada-rapido">Oleada</label>
                <AyudaTermino clave="oleada" />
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
                  aria-describedby="ayuda-oleada-rapido"
                />
                <small className="ayuda" id="ayuda-oleada-rapido">
                  {ultimaOleada === null ? "La primera: 1." : `La última apuntada es la ${ultimaOleada}.`}
                </small>
              </div>
            </div>
          </>
        )}
        <button type="submit" className="boton-enviar-rapido" disabled={enviando || reduciendo}>
          {enviando
            ? "Guardando…"
            : accion === "anotar"
              ? "Anotar"
              : accion === "foto"
                ? "Guardar la foto"
                : "Apuntar la cosecha"}
        </button>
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
}

/**
 * Las tareas de hoy y las vencidas, cada una con su botón «Hecha» (un formulario con la acción
 * de las tareas: funciona sin JavaScript) y, después, «Deshacer» (la reabre).
 */
export function TareasRapidas({ tareas }: { tareas: TareaRapida[] }) {
  const [hecha, setHecha] = useState<{ id: number; titulo: string; marca: number } | null>(null);
  return (
    <>
      {hecha ? <Hecho key={hecha.marca} mensaje={`Hecha: «${hecha.titulo}».`} deshacer={{ accion: reabrir, id: hecha.id }} /> : null}
      {tareas.length === 0 ? (
        <p className="vacio-rapido">No queda ninguna tarea para hoy ni vencida.</p>
      ) : (
        <ul className="tareas-rapidas">
          {tareas.map((t) => (
            <li key={t.id} data-tarea-rapida={t.id} data-urgencia={t.vencida ? "vencida" : "hoy"}>
              <div className="texto-tarea-rapida">
                <strong>{t.titulo}</strong>
                <span className="meta">
                  {t.cuando}
                  {t.deQue ? ` · ${t.deQue}` : ""}
                </span>
              </div>
              <form
                action={t.mantenimiento ? completarConMantenimiento : completar}
                onSubmit={() => setHecha({ id: t.id, titulo: t.titulo, marca: Date.now() })}
              >
                <input type="hidden" name="id" value={t.id} />
                <button type="submit" aria-label={`Marcar hecha: ${t.titulo}`}>
                  Hecha
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * «Rellené el depósito» y los otros mantenimientos rápidos de una caja: la acción «Hecho hoy»
 * de su sección «Mantenimiento» (`marcarMantenimiento`), un botón por tipo.
 */
export function MantenimientoRapido({
  estacion,
  tipos,
}: {
  estacion: { id: number; nombre: string };
  /** El depósito primero (si la caja lo tiene apuntado) y después los otros mantenimientos rápidos. */
  tipos: { tipo: string; texto: string }[];
}) {
  const [estado, enviar, enviando] = useActionState<EstadoAccionMantenimiento | null, FormData>(marcarMantenimiento, null);
  // El depósito, si está, es el botón grande; los demás, debajo.
  const principal = tipos[0]?.tipo === "deposito" ? tipos[0] : null;
  const otros = principal ? tipos.slice(1) : tipos;
  return (
    <form action={enviar} className="formulario-rapido" data-accion-rapida="deposito">
      <input type="hidden" name="estacion_id" value={estacion.id} />
      {principal ? (
        <button type="submit" name="tipo" value={principal.tipo} className="boton-enviar-rapido" disabled={enviando}>
          {principal.texto}
        </button>
      ) : null}
      {otros.length > 0 ? (
        <fieldset className="otros-mantenimientos">
          <legend>Otro mantenimiento, hecho hoy</legend>
          {otros.map((t) => (
            <button key={t.tipo} type="submit" name="tipo" value={t.tipo} className="secundario" disabled={enviando}>
              {t.texto}
            </button>
          ))}
        </fieldset>
      ) : null}
      {estado?.ok ? (
        <Hecho key={estado.marca} mensaje={`Apuntado en ${estacion.nombre}: ${estado.mensaje.replace(/^Apuntado: /, "")}`} />
      ) : (
        <MensajeResultado resultado={estado} />
      )}
    </form>
  );
}
