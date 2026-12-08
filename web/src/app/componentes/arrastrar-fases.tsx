"use client";

// Cambiar un cultivo de fase arrastrándolo a otro paso del flujo (flujo-receta.tsx). El
// servidor pinta los pasos y las tarjetas con sus datos; este componente escucha el
// arrastre, pide confirmación y llama a la acción `cambiarDeFase`. Al empezar a arrastrar se
// destacan (con un texto, no solo con el color) las fases a las que la suya tiene transición
// en la receta (`data-destinos` de la tarjeta); soltar en otra sigue permitido, pero la
// confirmación avisa de que se salta el flujo de la receta. Sin ratón (teclado, pantalla
// táctil) están los botones de las salidas a mano de cada tarjeta y el desplegable «Pasar a
// la fase…» de la página de cada cultivo.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cambiarDeFase } from "../cultivos/acciones";
import { useConfirmacion } from "./dialogo-confirmar";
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
}

/** Si soltar en `paso` sigue una transición de la receta desde la fase en la que está. */
export function sigueElFlujo(
  arrastrado: Pick<Arrastrado, "receta" | "fase" | "destinos">,
  paso: { recetaId?: string; soltarFase?: string },
): boolean {
  return arrastrado.fase !== "" && paso.recetaId === arrastrado.receta && arrastrado.destinos.includes(paso.soltarFase ?? "");
}

/** El paso sobre el que está el puntero, si el cultivo no está ya en él. */
function destinoDe(e: DragEvent, arrastrado: Arrastrado | null): HTMLElement | null {
  const paso = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-soltar-fase]");
  if (!paso || !arrastrado) return null;
  if (paso.dataset.recetaId === arrastrado.receta && paso.dataset.soltarFase === arrastrado.fase) return null;
  return paso;
}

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
      document.querySelectorAll(".destino-valido").forEach((el) => el.classList.remove("destino-valido"));
    };

    const alEmpezar = (e: DragEvent) => {
      const tarjeta = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-cultivo-fase-id]");
      if (!tarjeta || !e.dataTransfer) return;
      arrastrado = {
        id: tarjeta.dataset.cultivoFaseId!,
        nombre: tarjeta.dataset.cultivo ?? "",
        receta: tarjeta.dataset.recetaActual ?? "",
        fase: tarjeta.dataset.faseActual ?? "",
        faseNombre: tarjeta.dataset.faseNombre ?? "",
        destinos: (tarjeta.dataset.destinos ?? "").split(" ").filter(Boolean),
      };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", arrastrado.nombre);
      document.body.classList.add("arrastrando-fase");
      const cultivo = arrastrado;
      document.querySelectorAll<HTMLElement>("[data-soltar-fase]").forEach((paso) => {
        if (sigueElFlujo(cultivo, paso.dataset)) paso.classList.add("destino-valido");
      });
    };
    const alPasar = (e: DragEvent) => {
      const paso = destinoDe(e, arrastrado);
      marcar(paso);
      if (paso) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      }
    };
    const alSoltar = async (e: DragEvent) => {
      const paso = destinoDe(e, arrastrado);
      const cultivo = arrastrado;
      terminar();
      if (!paso || !cultivo) return;
      e.preventDefault();
      // En la demo no se mueve nada: el aviso y fuera (src/app/componentes/guarda-demo.tsx).
      if (avisarSiDemo()) return;
      const fase = paso.dataset.fase ?? "esa fase";
      const receta = paso.dataset.recetaNombre ?? "";
      const otraReceta = paso.dataset.recetaId !== cultivo.receta;
      const saltaElFlujo = !otraReceta && cultivo.fase !== "" && !sigueElFlujo(cultivo, paso.dataset);
      const aceptado = await confirmar(
        otraReceta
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
              },
      );
      if (!aceptado) return;
      const datos = new FormData();
      datos.set("cultivo", cultivo.id);
      datos.set("receta", paso.dataset.recetaId!);
      datos.set("fase", paso.dataset.soltarFase!);
      setMensaje({ ok: true, texto: `Pasando «${cultivo.nombre}» a «${fase}»…` });
      void cambiarDeFase(null, datos)
        .then((r) => {
          setMensaje({ ok: r.ok, texto: r.mensaje });
          router.refresh();
        })
        .catch(() => setMensaje({ ok: false, texto: "No se pudo cambiar la fase: comprueba que la web sigue en marcha y vuelve a intentarlo, o cámbiala desde la página del cultivo." }));
    };

    document.addEventListener("dragstart", alEmpezar);
    document.addEventListener("dragover", alPasar);
    document.addEventListener("drop", alSoltar);
    document.addEventListener("dragend", terminar);
    return () => {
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
