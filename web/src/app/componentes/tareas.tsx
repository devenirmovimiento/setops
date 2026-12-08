// Las tareas en pantalla (src/lib/tareas.ts): la lista, con cada tarea y sus botones, y el
// bloque «Tareas» que se repite en el panel de inicio, en un cultivo y en una estación.

import Link from "@/app/componentes/enlace";
import {
  TIPOS_TAREA,
  textoVence,
  urgencia,
  type TareaConNombres,
  type TipoTarea,
} from "@/lib/tareas";
import { abreviaturaUnidad } from "@/lib/inventario-formato";
import { completarConEntrada } from "../inventario/acciones";
import { borrar, completar, completarConMantenimiento, posponer, reabrir } from "../tareas/acciones";
import { EstadoVacio } from "./compartidos";
import { BotonHecha, FormularioTarea } from "./formulario-tarea";
import { TablaDatos, type ColumnaTabla, type UrlTabla } from "./tabla";
import { Boton } from "@/app/componentes/boton";
import { Plegable } from "./plegable";
import { TransicionTarea } from "./transicion-tarea";
import { BotonBorrar, MenuAcciones } from "./menu-acciones";
import { formatoFecha } from "@/lib/fechas";

const fechaHecha = formatoFecha("corta");

/** Una lista de tareas. `conVinculo`: enseña de qué cultivo o estación es cada una. */
export function ListaTareas({
  tareas,
  ahora_s,
  zona,
  conVinculo = true,
  compacta = false,
  conAncla = false,
}: {
  tareas: TareaConNombres[];
  ahora_s: number;
  zona: string;
  conVinculo?: boolean;
  /** Sin posponer ni borrar: solo marcar hecha (para el panel de inicio). */
  compacta?: boolean;
  /** Cada pendiente lleva su ancla (`#tarea-<id>`): solo donde la lista no se repite en la página (`/tareas`). */
  conAncla?: boolean;
}) {
  return (
    <ul className="lista-tareas lista-limpia pila" data-tareas={tareas.length}>
      {tareas.map((t) => {
        const hecha = t.hecha_en !== null;
        const cuando = hecha ? "hecha" : urgencia(t, ahora_s, zona);
        return (
          // Al marcarla con su casilla, la tarjeta que se va de la lista se pliega y las de
          // debajo suben a ocupar su sitio (transicion-tarea.tsx). Sin JavaScript o sin
          // transiciones de vista, desaparece de golpe y nada deja de funcionar.
          <TransicionTarea key={t.id}>
            <li id={conAncla && !hecha ? `tarea-${t.id}` : undefined} className="tarea" data-tarea={t.id} data-urgencia={cuando} data-tipo={t.tipo}>
              <form action={hecha ? reabrir : completar}>
                <input type="hidden" name="id" value={t.id} />
                <BotonHecha titulo={t.titulo} hecha={hecha} />
              </form>
              <div className="tarea-cuerpo pila hueco-1">
                <p className="tarea-titulo" data-tarea-titulo>{t.titulo}</p>
                {t.detalle ? <p className="meta tarea-detalle" data-tarea-detalle>{t.detalle}</p> : null}
                <p className="meta tarea-datos">
                  <span className="tarea-tipo" data-tarea-tipo>{TIPOS_TAREA[t.tipo]}</span>
                  {hecha ? (
                    <span> · hecha el {fechaHecha.format(new Date(t.hecha_en! * 1000))}</span>
                  ) : (
                    <span className="tarea-vence"> · {textoVence(t, ahora_s, zona)}</span>
                  )}
                  {t.repetir_dias !== null ? <span> · cada {t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}</span> : null}
                  {conVinculo && t.cultivo_id !== null ? (
                    <span>
                      {" "}
                      · <Link href={`/cultivos/${t.cultivo_id}`}>{t.cultivo_nombre}</Link>
                    </span>
                  ) : null}
                  {t.fase !== null ? <span className="tarea-origen"> · de la fase «{t.fase}»</span> : null}
                  {conVinculo && t.cultivo_id === null && t.estacion_id !== null ? (
                    <span>
                      {" "}
                      · <Link href={`/estaciones/${t.estacion_id}/mantenimiento`}>{t.estacion_nombre}</Link>
                    </span>
                  ) : null}
                </p>
                {!compacta && !hecha && t.mantenimiento !== null && t.estacion_id !== null ? (
                  // Hacer la tarea de un aviso ofrece apuntar el mantenimiento a la vez.
                  <form action={completarConMantenimiento} className="tarea-mantenimiento">
                    <input type="hidden" name="id" value={t.id} />
                    <Boton type="submit" variante="secundario" tamano="pequeno" data-hecha-y-apuntada>
                      Hecha y apuntar el mantenimiento
                    </Boton>
                  </form>
                ) : null}
                {!compacta && !hecha && t.insumo_id !== null ? (
                  // Hacer la tarea de compra de un insumo ofrece apuntar lo comprado a la vez.
                  <form action={completarConEntrada} className="tarea-mantenimiento tarea-compra fila" data-compra-insumo={t.insumo_id}>
                    <input type="hidden" name="id" value={t.id} />
                    <span className="con-unidad fila fila-continua">
                      <input
                        name="cantidad"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`Cuánto has comprado (${t.insumo_unidad ?? ""})`}
                        placeholder="Cantidad"
                      />
                      <span className="unidad">{abreviaturaUnidad(t.insumo_unidad)}</span>
                    </span>
                    <Boton type="submit" variante="secundario" tamano="pequeno" data-hecha-y-apuntada>
                      Hecha y apuntar la compra
                    </Boton>
                    <Link href={`/inventario/${t.insumo_id}`} className="meta">
                      Ver en el inventario
                    </Link>
                  </form>
                ) : null}
              </div>
              {compacta ? null : (
                <MenuAcciones nombre={`la tarea: ${t.titulo}`} className="tarea-acciones">
                  {hecha ? null : (
                    <>
                      <form action={posponer}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="dias" value="1" />
                        <Boton type="submit" variante="discreto" tamano="pequeno" title="Pasarla a mañana (o un día más)">
                          Posponer 1 día
                        </Boton>
                      </form>
                      <form action={posponer}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="dias" value="7" />
                        <Boton type="submit" variante="discreto" tamano="pequeno" title="Pasarla una semana">
                          Posponer 1 semana
                        </Boton>
                      </form>
                    </>
                  )}
                  <BotonBorrar accion={borrar} campos={{ id: t.id }} objeto={`la tarea: ${t.titulo}`} />
                </MenuAcciones>
              )}
            </li>
          </TransicionTarea>
        );
      })}
    </ul>
  );
}

/** Prefijo de los parámetros de la tabla de tareas hechas (`?hechas-orden=…`). */
export const PREFIJO_HECHAS = "hechas";

const fechaHechaLarga = formatoFecha("fecha");

/**
 * Las tareas hechas, en una tabla que se ordena, se filtra por texto y se pagina desde la
 * URL. Cada una se puede volver a dejar pendiente o borrar.
 */
export function TablaTareasHechas({ tareas, url }: { tareas: TareaConNombres[]; url?: UrlTabla }) {
  const columnas: ColumnaTabla<TareaConNombres>[] = [
    {
      id: "tarea",
      titulo: "Tarea",
      cabeceraDeFila: true,
      orden: (t) => t.titulo,
      texto: (t) => `${t.titulo} ${t.detalle} ${TIPOS_TAREA[t.tipo]} ${t.cultivo_nombre ?? t.estacion_nombre ?? ""}`,
      celda: (t) => (
        <>
          <span className="tarea-titulo" data-tarea-titulo>{t.titulo}</span>
          {t.detalle ? <span className="meta tarea-detalle" data-tarea-detalle>{t.detalle}</span> : null}
          <span className="meta tarea-datos">
            <span className="tarea-tipo" data-tarea-tipo>{TIPOS_TAREA[t.tipo]}</span>
            {t.repetir_dias !== null ? ` · cada ${t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}` : null}
            {t.cultivo_id !== null ? (
              <>
                {" · "}
                <Link href={`/cultivos/${t.cultivo_id}`}>{t.cultivo_nombre}</Link>
              </>
            ) : t.estacion_id !== null ? (
              <>
                {" · "}
                <Link href={`/estaciones/${t.estacion_id}/mantenimiento`}>{t.estacion_nombre}</Link>
              </>
            ) : null}
          </span>
        </>
      ),
    },
    {
      id: "hecha",
      titulo: "Hecha el",
      primero: "desc",
      orden: (t) => t.hecha_en,
      celda: (t) =>
        t.hecha_en === null ? null : (
          <time dateTime={new Date(t.hecha_en * 1000).toISOString()}>{fechaHechaLarga.format(new Date(t.hecha_en * 1000))}</time>
        ),
    },
  ];
  return (
    <TablaDatos
      titulo="Tareas hechas"
      className="tabla-tareas-hechas"
      columnas={columnas}
      filas={tareas}
      clave={(t) => t.id}
      fila={(t) => ({ "data-tarea": t.id, "data-urgencia": "hecha", "data-tipo": t.tipo })}
      acciones={(t) => (
        <>
          <form action={reabrir}>
            <input type="hidden" name="id" value={t.id} />
            <BotonHecha titulo={t.titulo} hecha />
          </form>
          <MenuAcciones nombre={`la tarea: ${t.titulo}`}>
            <BotonBorrar accion={borrar} campos={{ id: t.id }} objeto={`la tarea: ${t.titulo}`} />
          </MenuAcciones>
        </>
      )}
      url={url}
      opciones={{ prefijo: PREFIJO_HECHAS, ordenInicial: { columna: "hecha", sentido: "desc" }, porPagina: 20, tamanos: [10, 20, 50] }}
      buscar="Buscar una tarea hecha"
      vacio="No hay tareas hechas."
    />
  );
}

/**
 * Bloque «Tareas» de un cultivo o de una estación: sus pendientes y, plegado, el formulario
 * para apuntar otra (abierto si no hay ninguna).
 */
export function BloqueTareas({
  tareas,
  ahora_s,
  zona,
  tipo,
  cultivoId,
  estacionId,
  vacio,
}: {
  tareas: TareaConNombres[];
  ahora_s: number;
  zona: string;
  tipo: TipoTarea;
  cultivoId?: number;
  estacionId?: number;
  vacio: string;
}) {
  return (
    <>
      {tareas.length === 0 ? <EstadoVacio>{vacio}</EstadoVacio> : <ListaTareas tareas={tareas} ahora_s={ahora_s} zona={zona} conVinculo={false} />}
      <Plegable resumen="Apuntar una tarea">
        <FormularioTarea tipo={tipo} cultivoId={cultivoId} estacionId={estacionId} />
      </Plegable>
      <p className="meta">
        <Link href="/tareas">Todas las tareas</Link>
      </p>
    </>
  );
}
