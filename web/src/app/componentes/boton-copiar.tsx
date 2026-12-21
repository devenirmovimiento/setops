"use client";

// El botón «Copiar» de toda la web: «Cómo empezar» (copiar-ordenes.tsx), la dirección del
// calendario (sistema/copiar-direccion.tsx), la lista de la compra y los archivos de
// integración. Es el único sitio que toca `navigator.clipboard`. Sin JavaScript no hace nada y
// el texto se selecciona a mano, como siempre. Se enseña en el catálogo
// (/referencia/componentes/botones).

import { useEffect, useRef, useState, type ComponentProps, type Ref } from "react";
import { Boton } from "./boton";

/** Lo que tarda el resultado en desaparecer. */
export const MS_RESULTADO_COPIAR = 4000;

type PropsBoton = Omit<ComponentProps<typeof Boton>, "onClick" | "children">;

/**
 * Un botón que copia `texto` (o lo que devuelva la función, que se llama al pulsar) y dice el
 * resultado en un `role="status"` a su lado: `copiado` si salió y `fallo` si el navegador no
 * deja («No se pudo copiar: selecciónalo a mano»). A los pocos segundos vuelve a estar vacío.
 * Los `data-*` y el resto de props van al botón; por defecto es `secundario` y `pequeno`.
 */
export function BotonCopiar({
  texto,
  etiqueta = "Copiar",
  copiado = "Copiado.",
  fallo = "No se pudo copiar: selecciónalo a mano.",
  variante = "secundario",
  tamano = "pequeno",
  ref,
  ...resto
}: PropsBoton & {
  texto: string | (() => string);
  etiqueta?: string;
  copiado?: string;
  fallo?: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  const [resultado, setResultado] = useState<boolean | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (temporizador.current && clearTimeout(temporizador.current)), []);

  async function copiar() {
    let bien = true;
    try {
      await navigator.clipboard.writeText(typeof texto === "function" ? texto() : texto);
    } catch {
      bien = false;
    }
    setResultado(bien);
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setResultado(null), MS_RESULTADO_COPIAR);
  }

  return (
    <>
      <Boton {...resto} ref={ref} type="button" variante={variante} tamano={tamano} onClick={copiar}>
        {etiqueta}
      </Boton>
      <span role="status" className="meta" data-resultado-copiar={resultado === null ? undefined : resultado ? "bien" : "mal"}>
        {resultado === true ? copiado : resultado === false ? fallo : ""}
      </span>
    </>
  );
}
