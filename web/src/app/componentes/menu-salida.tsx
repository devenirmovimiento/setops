"use client";

// `MenuSalida`: el nombre de una salida (el ventilador, el calentador, un atomizador…) como
// botón que despliega lo que se puede hacer con ella: su modo manual (Auto, Encendido,
// Apagado; `PUT /api/manual`) y sus dos pruebas (encender 5 s y parpadear 3 veces; `POST
// /api/prueba`). Lo lleva cada salida en «Ahora» (su pieza en el dibujo de la caja, con
// `variante="pieza"`, y la lista de debajo) y en «Placa y composición» (la tabla «Salidas»); lo que ofrece lo decide `opcionesSalida`
// (src/lib/menu-salida.ts). Sustituye a las secciones «Control manual» y «Probar las salidas».
//
// Es un `popover` de HTML: se cierra al pulsar fuera o con Escape, y como va en la capa de
// arriba no lo recorta una tabla con desplazamiento. Al abrirlo se coloca bajo su botón (sin
// JavaScript, centrado en la pantalla). En una luz, el modo manual es el suyo: un tiempo, con su brillo
// (`CamposLuzAMano`, `PUT /api/luces`). Un enlace a `#salida-<id>` lo abre al llegar.
// Estilos en estilos/componentes/manual.css; se enseña en el catálogo (/referencia/componentes).

import { useCallback, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { PRUEBAS_DEL_PANEL, type PruebaDelPanel } from "@/lib/api-estacion/prueba";
import { TEXTOS_MODO } from "@/lib/api-estacion/manual";
import { MODOS_MANUAL } from "@/lib/api-estacion/tipos";
import { anclaSalida, type OpcionesSalida } from "@/lib/menu-salida";
import { accionMenuSalida, type EstadoAccionManual, type PideClave } from "../estaciones/[id]/acciones";
import { Boton, GrupoBotones } from "./boton";
import { BotonesLuz, CamposLuzAMano, alcanceBrillo, textoOrdenLuz } from "./luces-a-mano";
import { restoDeLuz } from "@/lib/api-estacion/luces-a-mano";
import { ClaveSinJavaScript, OtraClave, PedirClave } from "./campo-clave-actualizacion";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

/** Lo que dice el botón que repite la orden pulsada con la contraseña ya escrita. */
function textoOrden({ campo, valor }: PideClave, id: string, nombre: string, segundos: number): string {
  if (campo === "orden_luz") return textoOrdenLuz(valor, [{ id, nombre }]);
  const que = valor.split(":")[1];
  if (campo === "modo") return `Ponerlo en «${TEXTOS_MODO[que as keyof typeof TEXTOS_MODO] ?? que}»`;
  return que === "encender" ? `Encender ${segundos} s` : PRUEBAS_DEL_PANEL.parpadear.texto;
}

/** Hueco entre el botón y el menú, y con los bordes de la ventana, en px. */
const MARGEN = 6;

export function MenuSalida({
  estacionId,
  nombre,
  opciones,
  tieneClave = false,
  ahora,
  variante = "nombre",
  children,
}: {
  estacionId: number;
  /** «Ventilador», «Atomizador A»…: el título del menú y su nombre accesible. */
  nombre: string;
  opciones: OpcionesSalida;
  /** La web tiene guardada la contraseña de actualización de la estación. Si no, se pide al pulsar. */
  tieneClave?: boolean;
  /** Qué hace ahora y por qué, en una línea («encendido · por humedad»). */
  ahora?: string;
  /**
   * `nombre` (de serie): el nombre de la salida con una flecha, y el ancla `#salida-<id>` que lo
   * abre al llegar. `pieza`: un botón redondo y transparente sobre su pieza en `EsquemaCaja`, sin
   * ancla (ya la lleva la lista de salidas de debajo).
   */
  variante?: "nombre" | "pieza";
  /** Lo que se ve y se toca: el nombre de la salida (por defecto, `nombre`). */
  children?: ReactNode;
}) {
  const enPieza = variante === "pieza";
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionManual>(accionMenuSalida);
  const idMenu = `menu-${useId().replace(/:/g, "")}`;
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const { id, manual, prueba, luz } = opciones;

  // Bajo el botón, alineado a su izquierda, sin salirse de la ventana (por arriba si no cabe, y si
  // tampoco, pegado al borde de abajo aunque tape el botón).
  const colocar = useCallback(() => {
    const b = boton.current?.getBoundingClientRect();
    const m = menu.current;
    if (!b || !m) return;
    const ancho = m.offsetWidth;
    const alto = m.offsetHeight;
    const izquierda = Math.max(MARGEN, Math.min(b.left, window.innerWidth - ancho - MARGEN));
    const debajo = b.bottom + MARGEN;
    const encima = b.top - alto - MARGEN;
    const cabe = debajo + alto <= window.innerHeight;
    const arriba = cabe ? debajo : encima > 0 ? encima : Math.max(MARGEN, window.innerHeight - alto - MARGEN);
    m.style.left = `${izquierda}px`;
    m.style.top = `${arriba}px`;
  }, []);

  useEffect(() => {
    const m = menu.current;
    if (!m) return;
    // Antes de pintarse, ya bajo su botón (sin el salto desde el centro); al abrirse, otra vez
    // con su alto de verdad, por si no cabe debajo.
    const antes = (e: Event) => {
      if ((e as ToggleEvent).newState !== "open") return;
      m.dataset.colocado = "si";
      colocar();
    };
    const alCambiar = (e: Event) => {
      const abierto = (e as ToggleEvent).newState === "open";
      if (abierto) {
        colocar();
        window.addEventListener("scroll", colocar, true);
        window.addEventListener("resize", colocar);
      } else {
        window.removeEventListener("scroll", colocar, true);
        window.removeEventListener("resize", colocar);
      }
    };
    m.addEventListener("beforetoggle", antes);
    m.addEventListener("toggle", alCambiar);
    // Llegar con `#salida-<id>` (desde «Cambios», el asistente de la composición…) lo abre.
    if (!enPieza && decodeURIComponent(window.location.hash.slice(1)) === anclaSalida(id) && typeof m.showPopover === "function") {
      boton.current?.scrollIntoView({ block: "center" });
      m.showPopover();
    }
    return () => {
      m.removeEventListener("beforetoggle", antes);
      m.removeEventListener("toggle", alCambiar);
      window.removeEventListener("scroll", colocar, true);
      window.removeEventListener("resize", colocar);
    };
  }, [colocar, id, enPieza]);

  // Con la contraseña o el resultado, el menú crece: que siga dentro de la ventana.
  useLayoutEffect(() => {
    if (resultado && menu.current?.matches(":popover-open")) colocar();
  }, [resultado, colocar]);

  const pide = resultado?.pideClave;
  const usaClave = (manual?.disponible ?? false) || (luz?.disponible ?? false) || (prueba?.disponible ?? false);
  const modo = manual?.disponible ? manual.modo : luz?.disponible ? luz.modo : null;

  return (
    <span className="menu-salida" data-menu-salida={id} data-modo={modo ?? undefined} data-variante={variante}>
      {enPieza ? (
        <Boton
          ref={boton}
          type="button"
          variante="plano"
          className="menu-salida-pieza"
          popoverTarget={idMenu}
          aria-haspopup="true"
          aria-label={ahora ? `${nombre}: ${ahora}. Encender, apagar o probar` : `${nombre}: encender, apagar o probar`}
          data-abrir-menu-pieza={id}
        >
          {children}
        </Boton>
      ) : (
        <Boton
          ref={boton}
          type="button"
          variante="plano"
          id={anclaSalida(id)}
          className="menu-salida-boton"
          popoverTarget={idMenu}
          aria-haspopup="true"
          title={`Encender, apagar o probar: ${nombre}`}
          data-abrir-menu-salida={id}
        >
          {children ?? nombre}
          <svg className="menu-salida-flecha" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
            <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Boton>
      )}
      <div ref={menu} id={idMenu} popover="auto" className="menu-salida-panel" role="dialog" aria-label={`Acciones de ${nombre}`} data-panel-salida={id}>
        <p className="menu-salida-titulo">
          <strong>{nombre}</strong>
          {ahora ? <span className="meta"> · {ahora}</span> : null}
        </p>
        <form {...accion} className="pila hueco-3">
          <input type="hidden" name="estacion_id" value={estacionId} />
          {pide ? <PedirClave pide={pide} orden={textoOrden(pide, id, nombre, prueba?.disponible ? prueba.segundos : 5)} enviando={enviando} /> : null}

          {manual ? (
            <fieldset className="menu-salida-grupo" data-grupo-salida="manual">
              <legend>A mano</legend>
              {manual.disponible ? (
                <>
                  <GrupoBotones etiqueta={`Modo de ${nombre}`}>
                    {MODOS_MANUAL.filter((m) => m !== "encendido" || manual.instalada).map((m) => (
                      <Boton
                        key={m}
                        type="submit"
                        name="modo"
                        value={`${id}:${m}`}
                        variante="secundario"
                        tamano="pequeno"
                        aria-pressed={manual.modo === m}
                        disabled={enviando}
                        data-opcion-manual={m}
                      >
                        {TEXTOS_MODO[m]}
                      </Boton>
                    ))}
                  </GrupoBotones>
                  <small className="ayuda menu-salida-nota">
                    {manual.instalada
                      ? "Encendida a mano no se apaga sola por tiempo: sigue hasta «Auto». La paran el SHT45 caído, el depósito sin agua o una pausa; un reinicio la vuelve a «Auto»."
                      : "La caja no la lleva instalada: solo se puede dejar apagada o en «Auto»."}
                  </small>
                </>
              ) : (
                <small className="ayuda menu-salida-nota" data-sin-manual>
                  No ahora: {manual.motivo}.
                </small>
              )}
            </fieldset>
          ) : null}

          {luz ? (
            <fieldset className="menu-salida-grupo" data-grupo-salida="luz">
              <legend>A mano</legend>
              {luz.disponible ? (
                <>
                  <CamposLuzAMano enviando={enviando} brillo={alcanceBrillo([luz.regulable])} elegido={resultado?.elegido} />
                  <BotonesLuz id={id} nombre={nombre} modo={luz.modo} enviando={enviando} />
                  <small className="ayuda menu-salida-nota">
                    {luz.modo === "auto"
                      ? "Al terminar el tiempo vuelve sola a su horario. La temperatura alta la apaga igual."
                      : `Vuelve sola a su horario en ${restoDeLuz(luz.restante_s)}. La temperatura alta la apaga igual.`}
                  </small>
                </>
              ) : (
                <small className="ayuda menu-salida-nota" data-sin-manual>
                  No ahora: {luz.motivo}.
                </small>
              )}
            </fieldset>
          ) : null}

          {prueba ? (
            <fieldset className="menu-salida-grupo" data-grupo-salida="prueba">
              <legend>Probar</legend>
              {prueba.disponible ? (
                <>
                  <span className="fila hueco-2">
                    {(Object.keys(PRUEBAS_DEL_PANEL) as PruebaDelPanel[]).filter((p) => p !== "parpadear" || !prueba.sinParpadeo).map((p) => (
                      <Boton
                        key={p}
                        type="submit"
                        name="prueba"
                        value={`${id}:${p}`}
                        variante="secundario"
                        tamano="pequeno"
                        disabled={enviando || prueba.pega !== null}
                        data-opcion-prueba={p}
                      >
                        {p === "encender" ? `Encender ${prueba.segundos} s` : PRUEBAS_DEL_PANEL[p].texto}
                      </Boton>
                    ))}
                  </span>
                  <small className="ayuda menu-salida-nota">
                    {prueba.pega
                      ? `No ahora: ${prueba.pega}.`
                      : prueba.enCurso
                        ? "En prueba ahora mismo."
                        : "Enciende de verdad y sin mirar los sensores, unos segundos: con la caja a la vista y el depósito lleno."}
                  </small>
                </>
              ) : (
                <small className="ayuda menu-salida-nota" data-sin-prueba>
                  No ahora: {prueba.motivo}.
                </small>
              )}
            </fieldset>
          ) : null}

          {!usaClave || pide ? null : tieneClave ? <OtraClave enviando={enviando} /> : <ClaveSinJavaScript />}

          <MensajeResultado resultado={pide?.motivo === "falta" ? null : resultado} enviando={enviando} esperando={<p>Enviando…</p>} />
        </form>
      </div>
    </span>
  );
}
