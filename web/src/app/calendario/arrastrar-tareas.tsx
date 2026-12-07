"use client";

// Cambiar una tarea de día arrastrándola a otro día del calendario (vista de mes o de
// semana). El servidor pinta los días (`data-soltar-dia`) y las tareas que se pueden mover
// (`data-tarea-mover`); esto escucha el arrastre y llama a `moverTareaA`. Es reversible
// (se vuelve a arrastrar), así que no pide confirmación. Sin ratón, cada tarea abre su
// panel, que tiene «Mover a».

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { moverTareaA } from "./acciones";
import { avisarSiDemo } from "@/app/componentes/guarda-demo";

export function ArrastrarTareas() {
  const router = useRouter();
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    let arrastrada: { id: number; titulo: string; dia: string } | null = null;
    let sobre: HTMLElement | null = null;
    const marcar = (dia: HTMLElement | null) => {
      if (sobre === dia) return;
      sobre?.classList.remove("soltar-aqui");
      sobre = dia;
      sobre?.classList.add("soltar-aqui");
    };
    const destino = (e: DragEvent) => {
      const dia = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-soltar-dia]");
      return dia && arrastrada && dia.dataset.soltarDia !== arrastrada.dia ? dia : null;
    };
    const terminar = () => {
      marcar(null);
      arrastrada = null;
      document.body.classList.remove("arrastrando-tarea");
    };
    const alEmpezar = (e: DragEvent) => {
      const tarea = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-tarea-mover]");
      if (!tarea || !e.dataTransfer) return;
      arrastrada = {
        id: Number(tarea.dataset.tareaMover),
        titulo: tarea.dataset.titulo ?? "",
        dia: tarea.closest<HTMLElement>("[data-soltar-dia]")?.dataset.soltarDia ?? "",
      };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", arrastrada.titulo);
      document.body.classList.add("arrastrando-tarea");
    };
    const alPasar = (e: DragEvent) => {
      const dia = destino(e);
      marcar(dia);
      if (dia) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      }
    };
    const alSoltar = (e: DragEvent) => {
      const dia = destino(e);
      const tarea = arrastrada;
      terminar();
      if (!dia || !tarea) return;
      e.preventDefault();
      // En la demo no se mueve nada: el aviso y fuera (src/app/componentes/guarda-demo.tsx).
      if (avisarSiDemo()) return;
      setMensaje({ ok: true, texto: `Moviendo «${tarea.titulo}»…` });
      void moverTareaA(tarea.id, dia.dataset.soltarDia!)
        .then((r) => {
          setMensaje({ ok: r.ok, texto: r.mensaje });
          router.refresh();
        })
        .catch(() => setMensaje({ ok: false, texto: "No se pudo mover la tarea: comprueba que la web sigue en marcha y vuelve a intentarlo, o cambia su fecha en la tarea." }));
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
  }, [router]);

  return (
    <p role="status" className={mensaje && !mensaje.ok ? "error" : "meta"} data-mensaje-calendario>
      {mensaje?.texto ?? ""}
    </p>
  );
}
