"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ANCHO_MINIMO_CAJA_REM,
  DESPLAZAMIENTO_MS,
  ROTACION_MS,
  TESELA_MOSAICO_EM,
  cajasPorPagina,
  columnasMosaico,
  desplazamiento,
  grupoConFijas,
  grupoDePagina,
  numeroPaginas,
  siguientePagina,
} from "@/lib/pared";
import { Boton } from "@/app/componentes/boton";

// ------------------------------------------------------------------ pantalla completa

function suscribirPantallaCompleta(avisar: () => void): () => void {
  document.addEventListener("fullscreenchange", avisar);
  return () => document.removeEventListener("fullscreenchange", avisar);
}

/** `true` si se puede pedir la pantalla completa y aún no se está en ella. */
function puedePantallaCompleta(): boolean {
  return document.fullscreenEnabled !== false && !document.fullscreenElement;
}

/**
 * Botón para entrar en la pantalla completa del navegador. Desaparece dentro de ella (se
 * sale con Esc o el gesto del sistema) y en los navegadores que no la dejan pedir (el
 * Safari del iPhone): ahí sirve «Añadir a pantalla de inicio», que abre la web sin barras.
 * En el servidor se pinta: sin JavaScript no hace nada, pero no estorba.
 */
function BotonPantallaCompleta() {
  const visible = useSyncExternalStore(suscribirPantallaCompleta, puedePantallaCompleta, () => true);
  if (!visible) return null;
  return (
    <Boton
      type="button"
      variante="secundario"
      className="pared-boton"
      data-pantalla-completa
      onClick={() => {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      }}
    >
      Pantalla completa
    </Boton>
  );
}

// ------------------------------------------------------------------ pantalla encendida

/** Si se ha podido pedir al navegador que no apague la pantalla. */
type EstadoBloqueo = "pidiendo" | "activo" | "no-disponible" | "denegado";

/**
 * Pide al navegador que no apague la pantalla mientras la vista esté abierta (Screen Wake
 * Lock). El navegador lo suelta al ocultar la pestaña, así que se vuelve a pedir al volver
 * a ella. Solo existe en un contexto seguro (HTTPS o localhost): en `http://setops.local`
 * no está, y entonces se explica cómo configurarlo en el dispositivo.
 */
function useBloqueoPantalla(): EstadoBloqueo {
  const [estado, setEstado] = useState<EstadoBloqueo>("pidiendo");
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock;
    if (!wl) {
      const t = setTimeout(() => setEstado("no-disponible"), 0);
      return () => clearTimeout(t);
    }
    let vivo = true;
    let actual: WakeLockSentinel | null = null;
    const pedir = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        actual = await wl.request("screen");
        if (!vivo) {
          void actual.release();
          return;
        }
        setEstado("activo");
      } catch {
        if (vivo) setEstado("denegado");
      }
    };
    void pedir();
    const alCambiar = () => {
      if (document.visibilityState === "visible") void pedir();
    };
    document.addEventListener("visibilitychange", alCambiar);
    return () => {
      vivo = false;
      document.removeEventListener("visibilitychange", alCambiar);
      void actual?.release().catch(() => {});
    };
  }, []);
  return estado;
}

/** Qué hacer si el navegador no deja mantener la pantalla encendida. */
function AvisoPantalla({ estado }: { estado: EstadoBloqueo }) {
  if (estado !== "no-disponible" && estado !== "denegado") return null;
  return (
    <p className="pared-nota" data-bloqueo={estado}>
      {estado === "no-disponible"
        ? "Este navegador no deja mantener la pantalla encendida desde la web (hace falta HTTPS o abrirla en el propio equipo)."
        : "El navegador no ha dejado mantener la pantalla encendida."}{" "}
      Configura el dispositivo para que no la apague: en Android, Ajustes › Pantalla › Tiempo de espera (o «Pantalla
      activa» mientras carga); en el iPad, Ajustes › Pantalla y brillo › Bloqueo automático › Nunca; en un ordenador,
      las opciones de energía.
    </p>
  );
}

// ------------------------------------------------------------------ rotación

/** La página que toca de `paginas`: pasa a la siguiente cada `ROTACION_MS` si hay más de una. */
function usePagina(paginas: number): number {
  const [pagina, setPagina] = useState(0);
  useEffect(() => {
    if (paginas <= 1) return;
    const t = setInterval(() => setPagina((p) => siguientePagina(p, paginas)), ROTACION_MS);
    return () => clearInterval(t);
  }, [paginas]);
  return pagina;
}

/**
 * Las columnas de las cajas. Mide cuántas caben a lo ancho (columnas de al menos
 * `ANCHO_MINIMO_CAJA_REM`) y, si no caben todas, enseña un grupo cada vez y pasa al
 * siguiente cada `ROTACION_MS`, con el indicador de página en texto. Con «reducir
 * movimiento» el cambio es de golpe (la animación de entrada la quita base.css). Sin
 * JavaScript, o antes de medir, van todas, una tras otra, y la vista se desplaza.
 */
function Rotacion({ cajas }: { cajas: ReactNode[] }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [porPagina, setPorPagina] = useState<number | null>(null);
  const total = cajas.length;

  useEffect(() => {
    const el = contenedor.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const medir = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setPorPagina(cajasPorPagina(el.clientWidth, ANCHO_MINIMO_CAJA_REM * rem));
    };
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    medir();
    return () => observador.disconnect();
  }, []);

  const n = porPagina ?? total;
  const paginas = numeroPaginas(total, n);
  const pagina = usePagina(paginas);

  const [desde, hasta] = grupoDePagina(total, n, pagina);
  const actual = desde / Math.max(1, n);
  const columnas = porPagina === null ? undefined : Math.max(1, hasta - desde);

  return (
    <>
      <div ref={contenedor} className="pared-rotacion">
        {/* Con otra `key` en cada página, el grupo nuevo entra con su animación. */}
        <div
          className="pared-cajas"
          data-grupo-cajas
          data-columnas={columnas}
          data-pagina={paginas > 1 ? actual + 1 : undefined}
          style={columnas ? ({ "--pared-columnas": columnas } as React.CSSProperties) : undefined}
          key={paginas > 1 ? `pagina-${actual}` : "todas"}
        >
          {porPagina === null ? cajas : cajas.slice(desde, hasta)}
        </div>
      </div>
      {paginas > 1 ? (
        <p className="pared-paginas" data-paginas={paginas}>
          <span aria-hidden="true" className="pared-puntos">
            {Array.from({ length: paginas }, (_, i) => (i === actual ? "●" : "○")).join(" ")}
          </span>{" "}
          Cajas {desde + 1}–{hasta} de {total} · página {actual + 1} de {paginas}
        </p>
      ) : null}
    </>
  );
}

/**
 * Las cajas en mosaico: mide cuántas teselas caben a lo ancho y a lo alto (`TESELA_MOSAICO_EM`,
 * en la letra del mosaico, que crece con la ventana) y las pone todas. Solo si no caben rota,
 * con las `fijas` primeras (las que piden algo) siempre a la vista. En una ventana estrecha (un
 * móvil), sin JavaScript o antes de medir van todas y la vista se desplaza.
 */
function Mosaico({ cajas, fijas }: { cajas: ReactNode[]; fijas: number }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [hueco, setHueco] = useState<{ columnas: number; filas: number } | null>(null);
  const total = cajas.length;

  useEffect(() => {
    const el = contenedor.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const medir = () => {
      const letra = parseFloat(getComputedStyle(el).fontSize) || 16;
      const separacion = parseFloat(getComputedStyle(el).getPropertyValue("column-gap")) || 0;
      // Con n huecos hay n − 1 separaciones: se cuenta una de más en lo que se reparte.
      const caben = (px: number, em: number) => cajasPorPagina(px + separacion, em * letra + separacion);
      // En estrecho el mosaico no se recorta al alto de la ventana (pared.css): se desplaza.
      const conAlto = getComputedStyle(el).overflowY === "hidden";
      setHueco({ columnas: caben(el.clientWidth, TESELA_MOSAICO_EM.ancho), filas: conAlto ? caben(el.clientHeight, TESELA_MOSAICO_EM.alto) : Infinity });
    };
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    medir();
    return () => observador.disconnect();
  }, []);

  const capacidad = hueco && Number.isFinite(hueco.filas) ? hueco.columnas * hueco.filas : total;
  const pagina = usePagina(grupoConFijas(total, fijas, capacidad, 0).paginas);
  const grupo = grupoConFijas(total, fijas, capacidad, pagina);
  // Pocas cajas: menos columnas, para que las teselas llenen la pantalla en vez de una sola fila.
  const columnas = hueco ? columnasMosaico(grupo.indices.length, hueco.columnas, hueco.filas) : undefined;

  return (
    <>
      <div
        ref={contenedor}
        className="pared-mosaico"
        data-mosaico={total}
        data-columnas={columnas}
        style={columnas ? ({ "--pared-columnas": columnas } as React.CSSProperties) : undefined}
      >
        {hueco === null ? cajas : grupo.indices.map((i) => cajas[i])}
      </div>
      {grupo.paginas > 1 ? (
        <p className="pared-paginas" data-paginas={grupo.paginas}>
          {grupo.indices.length} de {total} cajas · página {grupo.pagina + 1} de {grupo.paginas}
        </p>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ todo junto

/**
 * La parte viva de la vista de pared: la barra de arriba (hora de los datos, actualización
 * y pantalla completa), lo urgente, las cajas que rotan, el pie y el aviso de la pantalla.
 * Mueve todo unos píxeles cada `DESPLAZAMIENTO_MS` para que nada quede fijo en la pantalla
 * (sin animación: es un salto que no se nota de lejos).
 */
export function ParedCliente({
  barra,
  urgente,
  cajas,
  pie,
  mosaico = null,
}: {
  barra: ReactNode;
  urgente: ReactNode;
  cajas: ReactNode[];
  pie: ReactNode;
  /** En mosaico, cuántas de las primeras cajas no rotan nunca; `null`, en columnas. */
  mosaico?: { fijas: number } | null;
}) {
  const bloqueo = useBloqueoPantalla();
  const [paso, setPaso] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPaso((p) => p + 1), DESPLAZAMIENTO_MS);
    return () => clearInterval(t);
  }, []);
  const { x, y } = desplazamiento(paso);

  return (
    <div className="pared-contenido" style={paso > 0 ? { transform: `translate(${x}px, ${y}px)` } : undefined} data-bloqueo={bloqueo}>
      <div className="pared-barra" data-pared-barra>
        {barra}
        <BotonPantallaCompleta />
      </div>
      {urgente}
      {mosaico ? <Mosaico cajas={cajas} fijas={mosaico.fijas} /> : <Rotacion cajas={cajas} />}
      <footer className="pared-pie">
        {pie}
        <AvisoPantalla estado={bloqueo} />
      </footer>
    </div>
  );
}
