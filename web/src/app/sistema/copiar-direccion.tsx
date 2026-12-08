"use client";

// Botón «Copiar» de la dirección del calendario en iCal (/sistema#calendario).

import { useState } from "react";
import { Boton } from "@/app/componentes/boton";

export function CopiarDireccion({ texto }: { texto: string }) {
  const [copiada, setCopiada] = useState<boolean | null>(null);
  return (
    <>
      <Boton
        type="button"
        variante="secundario"
        tamano="pequeno"
        data-copiar-calendario
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(texto);
            setCopiada(true);
          } catch {
            setCopiada(false);
          }
        }}
      >
        Copiar
      </Boton>
      <span role="status" className="meta">
        {copiada === true ? "Copiada." : copiada === false ? "No se pudo copiar: selecciona la dirección a mano." : ""}
      </span>
    </>
  );
}
