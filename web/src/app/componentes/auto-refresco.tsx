"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { afecta, esperaParaRefrescar, FlujoEnVivo, minimoEntreRefrescos, type AmbitoVista, type ModoActualizacion } from "@/lib/en-vivo";
import { estadoRefresco, horaDe, intervaloMs, sinRespuesta } from "@/lib/refresco";
import { Boton } from "./boton";
import { Aviso } from "./aviso";
import { conRutaBase } from "@/lib/ruta-base";

/** Clave de localStorage: la pausa se mantiene al cambiar de página y al recargar. */
const CLAVE_PAUSA = "setops:refresco-pausado";

// La pausa vive en localStorage (compartida entre pestañas por el evento `storage`); sin
// localStorage (modo privado estricto) vale solo mientras no se recargue la página.
let pausaEnMemoria = false;
const oyentes = new Set<() => void>();

function leerPausa(): boolean {
  try {
    return localStorage.getItem(CLAVE_PAUSA) === "1";
  } catch {
    return pausaEnMemoria;
  }
}

function guardarPausa(pausado: boolean) {
  pausaEnMemoria = pausado;
  try {
    if (pausado) localStorage.setItem(CLAVE_PAUSA, "1");
    else localStorage.removeItem(CLAVE_PAUSA);
  } catch {
    // Se queda en memoria.
  }
  for (const avisar of oyentes) avisar();
}

function suscribir(avisar: () => void): () => void {
  oyentes.add(avisar);
  window.addEventListener("storage", avisar);
  return () => {
    oyentes.delete(avisar);
    window.removeEventListener("storage", avisar);
  };
}

/** La cabecera de sección (cabecera-seccion.tsx) que contiene el refresco. */
interface Cabecera {
  titulo: Element | null;
  /** El menú del «⋯» (`data-menu-cabecera`), si la cabecera lo tiene. */
  menu: HTMLElement | null;
  /** El refresco va dentro de las acciones, no junto al título. */
  enMenu: boolean;
}

/** Cada cuánto se mira si toca pedir la página o avisar de que no llega nada. */
const TIC_MS = 1000;

/**
 * Si el servidor de la web contesta. Se pregunta antes de `router.refresh()` porque, si la
 * petición de este falla por la red, Next navega a la página entera y el navegador acaba
 * en su pantalla de error, en vez de quedarse con los datos y avisar. Basta con que
 * conteste algo: el manifiesto es estático, ligero y no pide sesión.
 */
async function servidorResponde(limite_ms: number): Promise<boolean> {
  try {
    await fetch(conRutaBase("/manifest.webmanifest"), { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(limite_ms) });
    return true;
  } catch {
    return false;
  }
}

function visible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function suscribirVisibilidad(avisar: () => void): () => void {
  document.addEventListener("visibilitychange", avisar);
  return () => document.removeEventListener("visibilitychange", avisar);
}

/** Ruta del flujo de avisos (src/app/api/eventos/route.ts). */
const RUTA_EVENTOS = "/api/eventos";

/**
 * Mantiene la página al día y dice en qué modo lo hace.
 *
 * **En vivo.** Abre el flujo de avisos del servidor (`GET /api/eventos`, src/lib/en-vivo.ts)
 * y, cuando llega uno que afecta a lo que se ve (`ambito`: de qué estaciones y cultivos
 * depende la página; sin él, de todo), vuelve a pedir la página (`router.refresh()`), como
 * mucho una vez cada `segundos`: una ráfaga de avisos da un refresco ahora y otro al
 * cumplirse el mínimo. Si no llega nada, no pide nada. Con `segundosLecturas` (una página con
 * muchas cajas, `segundosDeLecturas`), los avisos que solo dicen que hay lecturas nuevas se
 * juntan hasta ese tiempo; cualquier otro adelanta el refresco pendiente.
 *
 * **Cada `segundos`.** Mientras el flujo no se ha abierto, si no se puede abrir o si se
 * corta (un proxy que lo almacena, una red que lo cierra), pide la página cada `segundos`,
 * (o `segundosLecturas`), y reintenta el flujo con espera creciente. docs/api.md pide no consultar
 * /api/estado más de una vez cada 5 s por estación.
 *
 * La hora que enseña es la de los datos (`datos`, el instante de la instantánea del
 * servidor, escrita en la zona `zona`), no la del navegador: si `router.refresh()` deja de
 * traer datos nuevos (la web no responde), la hora se queda quieta y, pasados tres
 * intervalos, lo dice con estilo de aviso hasta que vuelvan a llegar. En vivo no hace falta:
 * los latidos del flujo dicen que el servidor contesta, y si dejan de llegar se vuelve al
 * modo periódico. Con la pestaña oculta no pide nada y cierra el flujo; al volver a ella
 * lo reabre y pide la página ya.
 *
 * La hora de la última actualización no es una región viva (`aria-live`): cambiaría cada
 * pocos segundos y un lector de pantalla no dejaría de leerla. Solo se anuncia, en una
 * región aparte, que la web ha dejado de responder. El botón pausa y reanuda la
 * actualización (y con ella el flujo), para leer o rellenar un formulario sin que la
 * página se mueva. Sin JavaScript no hace nada: la página se ve como se cargó.
 *
 * En la cabecera de una sección no hay botón de pausa junto al título (al lado del nombre de
 * una caja se leería como «pausar la caja»): va, con su texto, en el menú «⋯». A la vista
 * queda la hora de los datos; en el móvil, solo el punto de en vivo. Con la actualización en
 * pausa sí hay botón, sin abrir nada: «Reanudar la actualización» y, en el móvil,
 * «Actualización en pausa · Reanudar».
 *
 * Con `pared` (la vista de pared, /pared) no hay botón ni pausa que valga (la guardada en
 * el dispositivo no cuenta: una pantalla fija no se queda parada), y cuando la web deja de
 * responder lo dice en grande, en una franja que ocupa el ancho de la pantalla.
 */
export function AutoRefresco({
  segundos,
  segundosLecturas = segundos,
  datos,
  zona,
  ambito,
  pared = false,
}: {
  segundos: number;
  segundosLecturas?: number;
  datos: number;
  zona: string;
  ambito?: AmbitoVista;
  pared?: boolean;
}) {
  const router = useRouter();
  // En el servidor no hay preferencia guardada: se pinta sin pausa y se corrige al hidratar.
  const pausaGuardada = useSyncExternalStore(suscribir, leerPausa, () => false);
  const pausado = pared ? false : pausaGuardada;
  const enVista = useSyncExternalStore(suscribirVisibilidad, visible, () => true);
  const [modo, setModo] = useState<ModoActualizacion>("periodico");
  // Hora del navegador desde la que se esperan datos nuevos, y los últimos que se vieron.
  const esperandoDesde = useRef(0);
  const ultimosDatos = useRef(datos);
  // Cuándo se pidió la página por última vez (por aviso, por tiempo o al volver a la pestaña).
  const ultimaPeticion = useRef(0);
  // El ámbito llega como un objeto nuevo en cada render: se lee de aquí para no reabrir el flujo.
  const ambitoActual = useRef(ambito);
  // Los datos con los que se ha visto que la web no responde: deja de valer en cuanto llegan otros.
  const [sinRespuestaCon, setSinRespuestaCon] = useState<number | null>(null);
  // La cabecera de sección en la que está, si está en una: dónde van sus botones.
  const [cabecera, setCabecera] = useState<Cabecera | null>(null);
  const situar = useCallback((elemento: HTMLSpanElement | null) => {
    const raiz = elemento?.closest("[data-cabecera-seccion]");
    if (!elemento || !raiz) return;
    const acciones = raiz.querySelector("[data-cabecera-acciones]");
    setCabecera({
      titulo: raiz.querySelector("[data-cabecera-titulo]"),
      menu: raiz.querySelector<HTMLElement>("[data-menu-cabecera]"),
      enMenu: acciones?.contains(elemento) ?? false,
    });
  }, []);

  useEffect(() => {
    ultimosDatos.current = datos;
    esperandoDesde.current = Date.now();
  }, [datos]);

  useEffect(() => {
    ambitoActual.current = ambito;
  }, [ambito]);

  const pedir = useCallback(async () => {
    ultimaPeticion.current = Date.now();
    // Sin respuesta, la página se queda como está y el aviso sale solo al pasar el tiempo.
    if (await servidorResponde(intervaloMs(segundos) - TIC_MS)) router.refresh();
  }, [router, segundos]);

  // El flujo de avisos: abierto mientras la pestaña se ve y no está en pausa.
  useEffect(() => {
    if (pausado || !enVista || typeof EventSource === "undefined") return;
    let programado: { t: ReturnType<typeof setTimeout>; a_ms: number } | null = null;
    const pedirLimitado = (minimo_ms: number) => {
      const ahora = Date.now();
      const espera = esperaParaRefrescar({ ultimo_ms: ultimaPeticion.current, ahora_ms: ahora, minimo_ms });
      // El que ya está pendiente vale, salvo que este corra más prisa.
      if (programado && programado.a_ms <= ahora + espera) return;
      if (programado) clearTimeout(programado.t);
      programado = null;
      if (espera === 0) {
        void pedir();
        return;
      }
      const t = setTimeout(() => {
        programado = null;
        void pedir();
      }, espera);
      programado = { t, a_ms: ahora + espera };
    };
    const flujo = new FlujoEnVivo({
      abrir: () => new EventSource(conRutaBase(RUTA_EVENTOS)),
      programar: (fn, ms) => {
        const t = setTimeout(fn, ms);
        return () => clearTimeout(t);
      },
      alCambio: (m) => {
        if (afecta(m, ambitoActual.current)) pedirLimitado(minimoEntreRefrescos(m.tipo, segundos, segundosLecturas));
      },
      alModo: setModo,
    });
    flujo.abrir();
    return () => {
      flujo.cerrar();
      if (programado) clearTimeout(programado.t);
      setModo("periodico");
    };
  }, [pedir, segundos, segundosLecturas, pausado, enVista]);

  // El refresco periódico (sin flujo) y la vigilancia de que la web responde.
  useEffect(() => {
    if (pausado) return;
    esperandoDesde.current = Date.now();
    const t = setInterval(() => {
      if (!visible()) return;
      const ahora = Date.now();
      if (modo === "vivo") {
        // Los latidos del flujo dicen que la web contesta.
        esperandoDesde.current = ahora;
        setSinRespuestaCon(null);
        return;
      }
      if (ahora - ultimaPeticion.current >= intervaloMs(segundosLecturas)) void pedir();
      const vencido = sinRespuesta({ segundos: segundosLecturas, esperandoDesde_ms: esperandoDesde.current, ahora_ms: ahora });
      setSinRespuestaCon(vencido ? ultimosDatos.current : null);
    }, TIC_MS);
    return () => clearInterval(t);
  }, [pedir, segundosLecturas, pausado, modo]);

  // Al volver a la pestaña se pide la página una vez (el flujo se reabre aparte).
  useEffect(() => {
    if (pausado) return;
    const alCambiarVisibilidad = () => {
      if (!visible()) return;
      // Mientras estaba oculta no se ha pedido nada: se vuelve a contar desde ahora.
      esperandoDesde.current = Date.now();
      setSinRespuestaCon(null);
      void pedir();
    };
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => document.removeEventListener("visibilitychange", alCambiarVisibilidad);
  }, [pedir, pausado]);

  function alternar() {
    const nuevo = !pausado;
    guardarPausa(nuevo);
    setSinRespuestaCon(null);
    // Al reanudar, refresca ya en vez de esperar al siguiente ciclo.
    if (!nuevo) {
      esperandoDesde.current = Date.now();
      void pedir();
    }
  }

  /** Desde el «⋯»: cierra el `popover` en el que está (en el móvil, el de las acciones). */
  function alternarDesdeMenu() {
    alternar();
    cabecera?.menu?.closest<HTMLElement>(":popover-open")?.hidePopover();
  }

  const { estado, texto } = estadoRefresco({
    segundos,
    segundosLecturas,
    pausado,
    sinRespuesta: sinRespuestaCon === datos,
    datos_ms: datos,
    zona,
    modo,
  });

  if (pared) {
    return (
      <>
        <span className="refresco" data-refresco={estado} data-modo={modo}>
          {estado === "sin-respuesta" ? null : texto}
        </span>
        {estado === "sin-respuesta" ? (
          <Aviso como="p" tono="peligro" className="pared-sin-conexion" role="alert" data-sin-conexion>
            <strong>Sin conexión con la web</strong> desde las {horaDe(datos, zona)}: lo que se ve es de entonces. Se reconecta sola.
          </Aviso>
        ) : null}
      </>
    );
  }

  const textoBoton = pausado ? "Reanudar la actualización" : "Pausar la actualización";
  // Lo que se ve en el móvil con la actualización en pausa, sin abrir ningún menú.
  const textoEnPausa = "Actualización en pausa · Reanudar";

  return (
    <span className="refresco" ref={situar} data-en-pausa={pausado ? "" : undefined}>
      <span
        data-refresco={estado}
        data-modo={pausado ? undefined : modo}
        className={estado === "sin-respuesta" ? "refresco-aviso" : undefined}
      >
        {texto}
      </span>
      <span role="status" className="solo-lector">
        {estado === "sin-respuesta" ? texto : ""}
      </span>
      {estado === "activo" ? <span className="refresco-punto" data-punto={modo} title={texto} aria-hidden="true" /> : null}
      <Boton
        type="button"
        variante="secundario"
        tamano="pequeno"
        className="boton-refresco"
        onClick={alternar}
        title={texto}
        data-pausado={pausado ? "" : undefined}
      >
        <span className="refresco-texto-boton">{textoBoton}</span>
        {pausado ? <span className="refresco-texto-movil">{textoEnPausa}</span> : null}
      </Boton>
      {cabecera?.menu
        ? createPortal(
            <Boton
              type="button"
              variante="secundario"
              tamano="pequeno"
              className="boton-refresco-menu"
              onClick={alternarDesdeMenu}
              data-pausado={pausado ? "" : undefined}
            >
              {textoBoton}
            </Boton>,
            cabecera.menu,
          )
        : null}
      {/* Cuando el refresco va en las acciones (el inicio), que en el móvil se abren con el «⋯», la
          pausa se dice ahí además junto al título. */}
      {pausado && cabecera?.enMenu && cabecera.titulo
        ? createPortal(
            <span className="refresco refresco-junto-titulo" data-en-pausa="">
              <Boton type="button" variante="secundario" tamano="pequeno" onClick={alternar} title={texto}>
                {textoEnPausa}
              </Boton>
            </span>,
            cabecera.titulo,
          )
        : null}
    </span>
  );
}
