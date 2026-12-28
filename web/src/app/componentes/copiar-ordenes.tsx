"use client";

// Bloque de órdenes de la terminal con su botón «Copiar» («Cómo empezar», en
// /referencia/empezar, y la cámara, en /referencia/construir). Las órdenes parten de línea en vez de desbordar; sin JavaScript se
// seleccionan a mano y el botón no hace nada. Estilos en estilos/componentes/copiar-ordenes.css;
// se enseña en el catálogo (/referencia/componentes/botones).

import { BotonCopiar } from "./boton-copiar";

export function CopiarOrdenes({ ordenes, etiqueta }: { ordenes: string; etiqueta: string }) {
  return (
    <div className="copiar-ordenes" data-copiar-ordenes>
      <pre aria-label={etiqueta}>
        <code>{ordenes}</code>
      </pre>
      <div className="copiar-ordenes-pie">
        <BotonCopiar texto={ordenes} data-copiar copiado="Copiadas." fallo="No se pudieron copiar: selecciónalas a mano." />
      </div>
    </div>
  );
}
