"use client";

// Trasladar un cultivo de caja arrastrándolo, en el panel de inicio. El servidor pinta las
// tarjetas y las cajas con sus datos (`data-cultivo-id`, `data-caja-id`…); este componente
// solo escucha el arrastre, pide confirmación y llama a la misma acción que el formulario
// de traslado de la página del cultivo, que sigue siendo la forma de hacerlo con el teclado
// o en una pantalla táctil (el arrastre de HTML no funciona con el dedo).

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { mover } from "../cultivos/acciones";
import { useConfirmacion } from "./dialogo-confirmar";
import { avisarSiDemo } from "@/app/componentes/guarda-demo";
import { Aviso } from "./aviso";

interface Arrastrado {
  id: string;
  nombre: string;
  caja: string;
}

/** La caja sobre la que está el puntero, si se puede soltar en ella. */
function destinoDe(e: DragEvent, arrastrado: Arrastrado | null): HTMLElement | null {
  const zona = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-soltar-caja]");
  if (!zona || !arrastrado) return null;
  // Ni su propia caja ni una sin plazas.
  if (zona.dataset.soltarCaja === arrastrado.caja || Number(zona.dataset.plazasLibres ?? "0") <= 0) return null;
  return zona;
}

export function ArrastrarCultivos() {
  const router = useRouter();
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  const { confirmar, dialogo } = useConfirmacion();

  useEffect(() => {
    let arrastrado: Arrastrado | null = null;
    let sobre: HTMLElement | null = null;
    const marcar = (zona: HTMLElement | null) => {
      if (sobre === zona) return;
      sobre?.classList.remove("soltar-aqui");
      sobre = zona;
      sobre?.classList.add("soltar-aqui");
    };
    const terminar = () => {
      marcar(null);
      arrastrado = null;
      document.body.classList.remove("arrastrando-cultivo");
    };

    const alEmpezar = (e: DragEvent) => {
      const tarjeta = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-cultivo-id]");
      if (!tarjeta || !e.dataTransfer) return;
      arrastrado = { id: tarjeta.dataset.cultivoId!, nombre: tarjeta.dataset.cultivo ?? "", caja: tarjeta.dataset.cajaId ?? "" };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", arrastrado.nombre);
      document.body.classList.add("arrastrando-cultivo");
    };
    const alPasar = (e: DragEvent) => {
      const zona = destinoDe(e, arrastrado);
      marcar(zona);
      if (zona) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      }
    };
    const alSoltar = async (e: DragEvent) => {
      const zona = destinoDe(e, arrastrado);
      const cultivo = arrastrado;
      terminar();
      if (!zona || !cultivo) return;
      e.preventDefault();
      // En la demo no se mueve nada: el aviso y fuera (src/app/componentes/guarda-demo.tsx).
      if (avisarSiDemo()) return;
      const destino = zona.dataset.cajaNombre ?? "esa caja";
      const aceptado = await confirmar({
        titulo: `¿Trasladar «${cultivo.nombre}» a «${destino}»?`,
        texto: "Su clima anterior se conserva y, si va a mandar allí, se lleva las consignas de su caja.",
        confirmar: "Trasladar",
      });
      if (!aceptado) return;
      const datos = new FormData();
      datos.set("id", cultivo.id);
      datos.set("destino", zona.dataset.soltarCaja!);
      datos.set("consignas", "si");
      setMensaje({ ok: true, texto: `Trasladando «${cultivo.nombre}» a «${destino}»…` });
      void mover(null, datos)
        .then((r) => {
          setMensaje({ ok: r.ok, texto: r.mensaje });
          router.refresh();
        })
        .catch(() => setMensaje({ ok: false, texto: "No se pudo trasladar el cultivo: comprueba que la web sigue en marcha y vuelve a intentarlo, o usa «Trasladar a otra caja» en su página." }));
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
