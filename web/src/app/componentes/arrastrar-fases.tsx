"use client";

// Cambiar un cultivo de fase arrastrándolo a otro paso del flujo (flujo-receta.tsx) o a otra
// columna del tablero (tablero-fases.tsx). El servidor pinta los pasos, las columnas y las
// tarjetas con sus datos; este componente escucha el arrastre, pide confirmación y llama a la
// acción `cambiarDeFase`. Al empezar a arrastrar se destacan (con un texto, no solo con el
// color) las fases a las que la suya tiene transición en la receta (`data-destinos` de la
// tarjeta); soltar en otra sigue permitido, pero la confirmación avisa de que se salta el flujo
// de la receta. En el tablero, la fase a la que va al soltarlo en cada columna la trae la
// tarjeta (`data-destinos-columna`), y una columna sin fase de su receta no lo admite. Sin ratón
// (teclado, pantalla táctil) están el «Pasar a…» de cada tarjeta del tablero (pasar-a-fase.tsx),
// los botones de las salidas a mano y el desplegable «Pasar a la fase…» de la página de cada
// cultivo. El resultado, de un arrastre o de un «Pasar a…», sale en la misma región viva.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cambiarDeFase } from "../cultivos/acciones";
import { useConfirmacion, type OpcionesConfirmacion } from "./dialogo-confirmar";
import { avisarSiDemo } from "@/app/componentes/guarda-demo";
import { Aviso } from "./aviso";

interface Arrastrado {
  id: string;
  nombre: string;
  receta: string;
  fase: string;
  /** Nombre de la fase en la que está, si está en una. */
  faseNombre: string;
  /** Fases de su receta a las que la suya tiene transición. */
  destinos: string[];
  /** En el tablero: la columna en la que está y la fase a la que va en cada columna. */
  columna?: string;
  porColumna?: Record<string, { recetaId: string; recetaNombre: string; indice: number; fase: string }>;
}

/** Dónde se suelta: una fase de una receta. */
export interface Soltar {
  recetaId?: string;
  recetaNombre?: string;
  soltarFase?: string;
  /** Nombre de la fase. */
  fase?: string;
}

/** Si soltar en `paso` sigue una transición de la receta desde la fase en la que está. */
export function sigueElFlujo(
  arrastrado: Pick<Arrastrado, "receta" | "fase" | "destinos">,
  paso: { recetaId?: string; soltarFase?: string },
): boolean {
  return arrastrado.fase !== "" && paso.recetaId === arrastrado.receta && arrastrado.destinos.includes(paso.soltarFase ?? "");
}

/**
 * La confirmación de un cambio de fase, igual al arrastrar que con «Pasar a…»: a otra receta,
 * saltándose el flujo de la suya (en rojo) o siguiéndolo.
 */
export function confirmacionCambioFase(
  cultivo: Pick<Arrastrado, "nombre" | "receta" | "fase" | "faseNombre" | "destinos">,
  paso: Soltar,
): OpcionesConfirmacion {
  const fase = paso.fase ?? "esa fase";
  const receta = paso.recetaNombre ?? "";
  const otraReceta = paso.recetaId !== cultivo.receta;
  const saltaElFlujo = !otraReceta && cultivo.fase !== "" && !sigueElFlujo(cultivo, paso);
  return otraReceta
    ? {
        titulo: `¿Pasar «${cultivo.nombre}» a la receta «${receta}», en la fase «${fase}»?`,
        texto: "Se cancelan sus cambios de fase pendientes y se programan los de esa receta desde ahí.",
        confirmar: "Cambiar de receta",
      }
    : saltaElFlujo
      ? {
          titulo: `¿Pasar «${cultivo.nombre}» a la fase «${fase}», saltándose el flujo de la receta?`,
          texto: `La receta no lleva de «${cultivo.faseNombre || "su fase"}» a «${fase}»: este cambio se sale de su flujo. La fase empieza ahora; se cancelan sus cambios de fase pendientes y se reprograman los siguientes desde ahí.`,
          confirmar: "Saltarse el flujo",
          peligro: true,
        }
      : {
          titulo: `¿Pasar «${cultivo.nombre}» a la fase «${fase}»?`,
          texto: "La fase empieza ahora; se cancelan sus cambios de fase pendientes y se reprograman los siguientes.",
          confirmar: "Cambiar de fase",
        };
}

/** Lo que dice una tarjeta de cultivo (flujo-receta.tsx o tablero-fases.tsx) de sí misma. */
export function leerTarjeta(tarjeta: HTMLElement): Arrastrado {
  let porColumna: Arrastrado["porColumna"];
  try {
    porColumna = tarjeta.dataset.destinosColumna ? JSON.parse(tarjeta.dataset.destinosColumna) : undefined;
  } catch {
    porColumna = undefined;
  }
  return {
    id: tarjeta.dataset.cultivoFaseId!,
    nombre: tarjeta.dataset.cultivo ?? "",
    receta: tarjeta.dataset.recetaActual ?? "",
    fase: tarjeta.dataset.faseActual ?? "",
    faseNombre: tarjeta.dataset.faseNombre ?? "",
    destinos: (tarjeta.dataset.destinos ?? "").split(" ").filter(Boolean),
    columna: tarjeta.dataset.columnaActual,
    porColumna,
  };
}

/** La fase a la que va un cultivo al soltarlo en una columna del tablero; `null` si la columna no lo admite. */
function faseDeColumna(columna: HTMLElement, arrastrado: Arrastrado): Required<Soltar> | null {
  const d = arrastrado.porColumna?.[columna.dataset.soltarColumna ?? ""];
  return d ? { recetaId: d.recetaId, recetaNombre: d.recetaNombre, soltarFase: String(d.indice), fase: d.fase } : null;
}

/** El paso o la columna sobre la que está el puntero, si el cultivo puede ir ahí. */
function destinoDe(e: DragEvent, arrastrado: Arrastrado | null): { elemento: HTMLElement; paso: Soltar } | null {
  const elemento = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-soltar-fase], [data-soltar-columna]");
  if (!elemento || !arrastrado) return null;
  if (elemento.dataset.soltarColumna !== undefined) {
    const paso = faseDeColumna(elemento, arrastrado);
    return paso ? { elemento, paso } : null;
  }
  if (elemento.dataset.recetaId === arrastrado.receta && elemento.dataset.soltarFase === arrastrado.fase) return null;
  return { elemento, paso: elemento.dataset };
}

/** El evento con el que el «Pasar a…» del tablero cuenta su resultado en la región viva de aquí. */
export const EVENTO_RESULTADO_FASE = "setops:resultado-fase";

export function ArrastrarFases() {
  const router = useRouter();
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  const { confirmar, dialogo } = useConfirmacion();

  useEffect(() => {
    let arrastrado: Arrastrado | null = null;
    let sobre: HTMLElement | null = null;
    const marcar = (paso: HTMLElement | null) => {
      if (sobre === paso) return;
      sobre?.classList.remove("soltar-aqui");
      sobre = paso;
      sobre?.classList.add("soltar-aqui");
    };
    const terminar = () => {
      marcar(null);
      arrastrado = null;
      document.body.classList.remove("arrastrando-fase");
      document
        .querySelectorAll(".destino-valido, .destino-imposible, .destino-sin-receta")
        .forEach((el) => el.classList.remove("destino-valido", "destino-imposible", "destino-sin-receta"));
    };

    const alEmpezar = (e: DragEvent) => {
      const tarjeta = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-cultivo-fase-id]");
      if (!tarjeta || !e.dataTransfer) return;
      arrastrado = leerTarjeta(tarjeta);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", arrastrado.nombre);
      document.body.classList.add("arrastrando-fase");
      const cultivo = arrastrado;
      document.querySelectorAll<HTMLElement>("[data-soltar-fase]").forEach((paso) => {
        if (sigueElFlujo(cultivo, paso.dataset)) paso.classList.add("destino-valido");
      });
      // En el tablero: las columnas que siguen la receta, y las que no tienen fase de la suya.
      document.querySelectorAll<HTMLElement>("[data-soltar-columna]").forEach((columna) => {
        if (columna.dataset.soltarColumna === cultivo.columna) return;
        const paso = faseDeColumna(columna, cultivo);
        // Sin receta no hay fase a la que llevarlo en ninguna columna: con «Pasar a…» se elige la receta.
        if (!paso) columna.classList.add(cultivo.receta === "" ? "destino-sin-receta" : "destino-imposible");
        else if (sigueElFlujo(cultivo, paso)) columna.classList.add("destino-valido");
      });
    };
    const alPasar = (e: DragEvent) => {
      const destino = destinoDe(e, arrastrado);
      marcar(destino?.elemento ?? null);
      if (destino) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      }
    };
    const alSoltar = async (e: DragEvent) => {
      const destino = destinoDe(e, arrastrado);
      const cultivo = arrastrado;
      terminar();
      if (!destino || !cultivo) return;
      e.preventDefault();
      // En la demo no se mueve nada: el aviso y fuera (src/app/componentes/guarda-demo.tsx).
      if (avisarSiDemo()) return;
      const { paso } = destino;
      const fase = paso.fase ?? "esa fase";
      const aceptado = await confirmar(confirmacionCambioFase(cultivo, paso));
      if (!aceptado) return;
      const datos = new FormData();
      datos.set("cultivo", cultivo.id);
      datos.set("receta", paso.recetaId!);
      datos.set("fase", paso.soltarFase!);
      setMensaje({ ok: true, texto: `Pasando «${cultivo.nombre}» a «${fase}»…` });
      void cambiarDeFase(null, datos)
        .then((r) => {
          setMensaje({ ok: r.ok, texto: r.mensaje });
          router.refresh();
        })
        .catch(() => setMensaje({ ok: false, texto: "No se pudo cambiar la fase: comprueba que la web sigue en marcha y vuelve a intentarlo, o cámbiala desde la página del cultivo." }));
    };
    const alResultado = (e: Event) => setMensaje((e as CustomEvent<{ ok: boolean; texto: string }>).detail);

    document.addEventListener("dragstart", alEmpezar);
    document.addEventListener("dragover", alPasar);
    document.addEventListener("drop", alSoltar);
    document.addEventListener("dragend", terminar);
    window.addEventListener(EVENTO_RESULTADO_FASE, alResultado);
    return () => {
      window.removeEventListener(EVENTO_RESULTADO_FASE, alResultado);
      document.removeEventListener("dragstart", alEmpezar);
      document.removeEventListener("dragover", alPasar);
      document.removeEventListener("drop", alSoltar);
      document.removeEventListener("dragend", terminar);
      terminar();
    };
  }, [router, confirmar]);

  return (
    <>
      {dialogo}
      <div className={mensaje ? undefined : "solo-lector"} role="status" data-resultado-arrastre>
        {mensaje ? (
          <Aviso tono={mensaje.ok ? "exito" : "peligro"} como="p">
            {mensaje.texto}
          </Aviso>
        ) : null}
      </div>
    </>
  );
}
