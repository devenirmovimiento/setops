"use client";

// Botón «Copiar» de la dirección del calendario en iCal (/sistema#calendario).

import { BotonCopiar } from "@/app/componentes/boton-copiar";

export function CopiarDireccion({ texto }: { texto: string }) {
  return (
    <BotonCopiar texto={texto} data-copiar-calendario copiado="Copiada." fallo="No se pudo copiar: selecciona la dirección a mano." />
  );
}
