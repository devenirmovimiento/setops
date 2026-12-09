"use client";

// «Hacer una foto» en un toque (pestaña Fotos de un cultivo): un botón que en el móvil abre
// la cámara (`capture="environment"`) y, en cuanto se hace la foto, la reduce como el campo
// de fotos del diario (campo-fotos.tsx: 1600 px, JPEG 0,8, con su miniatura) y la guarda en
// una nota «Foto» del diario con la misma acción que anotar (`anotarEnDiario`). En el
// ordenador abre el selector de archivos.
//
// Sin JavaScript es un campo de archivo y un botón «Guardar la foto»: dos toques, y la foto
// va sin reducir (el servidor la valida igual).

import { useActionState, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { anotarEnDiario, type EstadoCultivo } from "../cultivos/acciones";
import { Boton, clasesBoton } from "./boton";
import { miniatura, problemaDeSeleccion, reducir } from "./campo-fotos";
import { MensajeResultado } from "./compartidos";
import { sinSuscripcion } from "./galeria-diario";
import { MAX_BYTES_ENVIO, TIPOS_FOTO } from "@/lib/fotos-formato";

/** Pone un archivo (o ninguno) en un campo de archivo; sin DataTransfer no hace nada. */
function ponerArchivo(campo: HTMLInputElement | null, archivo: File | null): void {
  if (!campo) return;
  try {
    const lote = new DataTransfer();
    if (archivo) lote.items.add(archivo);
    campo.files = lote.files;
  } catch {
    // Un navegador que no deja cambiar los archivos envía el original y sin miniatura.
  }
}

export function FotoRapida({ cultivoId, id = "foto-rapida" }: { cultivoId: number; id?: string }) {
  const [estado, enviar, enviando] = useActionState<EstadoCultivo | null, FormData>(anotarEnDiario, null);
  const [preparando, setPreparando] = useState(false);
  const [problema, setProblema] = useState("");
  const conJs = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  const formulario = useRef<HTMLFormElement>(null);
  const miniaturas = useRef<HTMLInputElement>(null);

  async function alElegir(e: ChangeEvent<HTMLInputElement>) {
    const campo = e.currentTarget;
    const elegida = campo.files?.[0];
    setProblema("");
    ponerArchivo(miniaturas.current, null);
    if (!elegida) return;
    setPreparando(true);
    try {
      ponerArchivo(campo, await reducir(elegida));
      const foto = campo.files?.[0] ?? elegida;
      const mal = problemaDeSeleccion([foto.size]);
      if (mal) {
        setProblema(mal);
        return;
      }
      const mini = await miniatura(foto);
      if (mini && foto.size + mini.size <= MAX_BYTES_ENVIO) ponerArchivo(miniaturas.current, mini);
      formulario.current?.requestSubmit();
    } finally {
      setPreparando(false);
    }
  }

  const ocupado = preparando || enviando;
  const estadoTexto = problema
    ? problema
    : preparando
      ? "Preparando la foto…"
      : enviando
        ? "Guardando la foto…"
        : estado?.ok
          ? estado.mensaje
          : "";

  return (
    // key: tras guardar, el campo vuelve vacío para la siguiente.
    <form
      key={estado?.marca ?? 0}
      ref={formulario}
      action={enviar}
      className="foto-rapida"
      data-foto-rapida={conJs ? "un-toque" : "sin-js"}
      aria-busy={ocupado || undefined}
    >
      <input type="hidden" name="cultivo" value={cultivoId} />
      <input type="hidden" name="tipo" value="nota" />
      <input type="hidden" name="texto" value="Foto" />
      {/* Las miniaturas las pone el navegador; nadie las elige a mano. */}
      <input ref={miniaturas} name="miniaturas" type="file" hidden tabIndex={-1} aria-hidden="true" />
      {/* El campo va delante de su etiqueta para que el foco del campo (oculto con JavaScript) se vea en el botón. */}
      <input
        id={id}
        name="fotos"
        type="file"
        accept={TIPOS_FOTO.join(",")}
        capture="environment"
        required
        // No se desactiva mientras se prepara: un campo desactivado no se envía.
        onChange={alElegir}
        className={conJs ? "solo-lector" : undefined}
        aria-describedby={`${id}-estado`}
      />
      <label htmlFor={id} className={conJs ? clasesBoton({ variante: "primario" }) : "etiqueta-foto-rapida"} aria-disabled={ocupado || undefined}>
        Hacer una foto
      </label>
      {conJs ? null : (
        <Boton type="submit" variante="secundario">
          Guardar la foto
        </Boton>
      )}
      <small className={problema ? "ayuda error-campo" : "ayuda"} id={`${id}-estado`} role="status" data-estado-foto-rapida>
        {estadoTexto}
      </small>
      {estado && !estado.ok ? <MensajeResultado resultado={estado} /> : null}
    </form>
  );
}
