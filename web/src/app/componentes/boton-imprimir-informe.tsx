"use client";

// «Imprimir o guardar como PDF» del informe de un cultivo: abre el diálogo de impresión del
// navegador, que ofrece las dos cosas. La hoja de impresión (paginas/informe-cultivo.css)
// deja solo el informe. Sin JavaScript no se pinta: la página dice que se use el menú del
// navegador.

import { useSyncExternalStore } from "react";
import { Boton } from "./boton";

const nada = () => () => {};

export function BotonImprimirInforme() {
  // Solo en el navegador: en el servidor (y sin JavaScript) no hay botón que no haga nada.
  const enNavegador = useSyncExternalStore(nada, () => true, () => false);
  if (!enNavegador) return null;
  return (
    <Boton type="button" variante="secundario" data-imprimir-informe onClick={() => window.print()}>
      Imprimir o guardar como PDF
    </Boton>
  );
}
