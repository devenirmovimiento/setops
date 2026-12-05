"use client";

// Los ejemplos del catálogo que necesitan estado en el navegador: el modal de confirmación y
// la paleta de búsqueda.

import { useState } from "react";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { useConfirmacion } from "@/app/componentes/dialogo-confirmar";
import { DialogoPaleta } from "@/app/componentes/paleta";
import { accionDeEjemplo } from "./acciones";

/** `useConfirmacion()`: el modal dentro de un manejador, y lo que se respondió. */
export function EjemploConfirmacion() {
  const { confirmar, dialogo } = useConfirmacion();
  const [respuesta, setRespuesta] = useState<string | null>(null);
  const preguntar = async (peligro: boolean) => {
    const si = await confirmar(
      peligro
        ? {
            titulo: "¿Cerrar el cultivo «Gírgola de ejemplo»?",
            texto: "Es un ejemplo: no se cierra nada. Un cultivo cerrado no se vuelve a abrir.",
            confirmar: "Sí, cerrar",
            cancelar: "No, volver",
            peligro: true,
          }
        : {
            titulo: "¿Pasar «Gírgola de ejemplo» a la caja 2?",
            texto: "Es un ejemplo: no se mueve nada.",
            confirmar: "Sí, pasar",
          },
    );
    setRespuesta(si ? "Se confirmó." : "Se canceló.");
  };
  return (
    <>
      <div className="fila">
        <button type="button" className="secundario" onClick={() => preguntar(false)} data-ejemplo-confirmar="normal">
          Abrir el modal
        </button>
        <button type="button" className="secundario" onClick={() => preguntar(true)} data-ejemplo-confirmar="peligro">
          Abrir el modal de algo que no se deshace
        </button>
      </div>
      <p className="meta" role="status" data-ejemplo-respuesta>
        {respuesta}
      </p>
      {dialogo}
    </>
  );
}

/** `BotonConfirmar`: pregunta y envía un formulario (aquí, a una acción que no hace nada). */
export function EjemploBotonConfirmar() {
  return (
    <BotonConfirmar
      accion={accionDeEjemplo}
      campos={{ id: 0 }}
      objeto="la anotación de ejemplo"
      aviso="Es un ejemplo: no se borra nada. Aquí se dice lo que se pierde."
    />
  );
}

/** `DialogoPaleta`: la paleta de búsqueda, la misma que abre Ctrl+K (busca de verdad). */
export function EjemploPaleta() {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <div className="fila">
        <button type="button" className="secundario" onClick={() => setAbierta(true)} data-ejemplo-paleta>
          Abrir la paleta
        </button>
      </div>
      {abierta ? <DialogoPaleta alCerrar={() => setAbierta(false)} /> : null}
    </>
  );
}
