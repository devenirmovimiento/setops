"use client";

// Cambiar un cultivo de fase arrastrándolo a otro paso del flujo (flujo-receta.tsx). El
// servidor pinta los pasos y las tarjetas con sus datos; este componente escucha el
// arrastre, pide confirmación y llama a la acción `cambiarDeFase`. Sin ratón (teclado,
// pantalla táctil) está el desplegable «Pasar a la fase…» de la página de cada cultivo.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cambiarDeFase } from "../cultivos/acciones";
import { useConfirmacion } from "./dialogo-confirmar";

interface Arrastrado {
  id: string;
  nombre: string;
  receta: string;
  fase: string;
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
    };

    const alEmpezar = (e: DragEvent) => {
      const tarjeta = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-cultivo-fase-id]");
      if (!tarjeta || !e.dataTransfer) return;
      arrastrado = {
        id: tarjeta.dataset.cultivoFaseId!,
        nombre: tarjeta.dataset.cultivo ?? "",
        receta: tarjeta.dataset.recetaActual ?? "",
        fase: tarjeta.dataset.faseActual ?? "",
      };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", arrastrado.nombre);
      document.body.classList.add("arrastrando-fase");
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
      const fase = paso.dataset.fase ?? "esa fase";
      const receta = paso.dataset.recetaNombre ?? "";
      const otraReceta = paso.dataset.recetaId !== cultivo.receta;
      const aceptado = await confirmar(
        otraReceta
          ? {
              titulo: `¿Pasar «${cultivo.nombre}» a la receta «${receta}», en la fase «${fase}»?`,
              texto: "Se cancelan sus cambios de fase pendientes y se programan los de esa receta desde ahí.",
              confirmar: "Cambiar de receta",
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
        .catch(() => setMensaje({ ok: false, texto: "No se pudo cambiar la fase." }));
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
      <p className={mensaje ? (mensaje.ok ? "resultado-arrastre" : "resultado-arrastre error") : "solo-lector"} role="status" data-resultado-arrastre>
      {mensaje?.texto ?? ""}
    </p>
    </>
  );
}
