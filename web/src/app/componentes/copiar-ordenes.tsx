"use client";

// Bloque de órdenes de la terminal con su botón «Copiar» («Cómo empezar», en
// /referencia/empezar). Las órdenes parten de línea en vez de desbordar; sin JavaScript se
// seleccionan a mano y el botón no hace nada. Estilos en estilos/componentes/copiar-ordenes.css;
// se enseña en el catálogo (/referencia/componentes/botones).

import { useState } from "react";
import { Boton } from "./boton";

export function CopiarOrdenes({ ordenes, etiqueta }: { ordenes: string; etiqueta: string }) {
  const [copiadas, setCopiadas] = useState<boolean | null>(null);
  return (
    <div className="copiar-ordenes" data-copiar-ordenes>
      <pre aria-label={etiqueta}>
        <code>{ordenes}</code>
      </pre>
      <div className="copiar-ordenes-pie">
        <span role="status" className="meta">
          {copiadas === true ? "Copiadas." : copiadas === false ? "No se pudieron copiar: selecciónalas a mano." : ""}
        </span>
        <Boton
          type="button"
          variante="secundario"
          tamano="pequeno"
          data-copiar
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(ordenes);
              setCopiadas(true);
            } catch {
              setCopiadas(false);
            }
          }}
        >
          Copiar
        </Boton>
      </div>
    </div>
  );
}
