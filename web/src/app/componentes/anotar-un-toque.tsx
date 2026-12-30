"use client";

// «Anotar» en la tarjeta de un cultivo del panel de inicio: abre la anotación mínima en un
// modal, sin pasar por el panel derecho. Una foto (en el móvil, la cámara: se abre sola con el
// primer toque), un peso opcional (no en una planta de colección, que no se cosecha) y una línea de texto; el segundo toque, «Anotar», la guarda.
// Qué anotación es lo decide src/lib/anotar-un-toque.ts (con peso, cosecha; sin él, nota) y la
// guarda la acción de siempre (`anotarEnDiario`: sesión, demo y validación incluidas). Al
// terminar, la confirmación queda junto al botón con «Deshacer» (`borrarAnotacion`, que la
// manda a la papelera).
//
// Sin JavaScript es el enlace de antes: el formulario entero en el panel derecho del cultivo.

import { useState, type MouseEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { anotacionUnToque } from "@/lib/anotar-un-toque";
import { enlaceAnotar } from "@/lib/secciones-cultivo";
import { seCosecha, vocabulario, type TipoCultivo } from "@/lib/tipo-cultivo";
import { anotarEnDiario, borrarAnotacion, type EstadoCultivo } from "../cultivos/acciones";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { CampoFotos } from "./campo-fotos";
import { MensajeResultado } from "./compartidos";
import Link from "./enlace";
import { useAccionFormulario } from "./usar-accion-formulario";
import { useModal } from "./usar-modal";

interface Cultivo {
  id: number;
  nombre: string;
  tipo: TipoCultivo;
}

/** El campo de fotos del modal (CampoFotos le da siempre este id). */
const ID_CAMPO_FOTOS = "fotos-anotacion";

export function AnotarUnToque({ cultivo }: { cultivo: Cultivo }) {
  // Abierto, y si con el dedo (la cámara se abre sola y el foco no va al texto, que sacaría el teclado).
  const [abierto, setAbierto] = useState<{ tactil: boolean } | null>(null);
  const [hecho, setHecho] = useState<{ mensaje: string; id?: number; marca: number } | null>(null);

  function abrir(e: MouseEvent<HTMLAnchorElement>) {
    // Con una tecla (nueva pestaña) o un botón que no es el principal, el enlace de siempre.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setHecho(null);
    const tactil = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    flushSync(() => setAbierto({ tactil }));
    // En una pantalla táctil, el primer toque ya abre la cámara: tiene que ser dentro de este
    // mismo toque, el navegador no deja abrirla después.
    if (tactil) document.getElementById(ID_CAMPO_FOTOS)?.click();
  }

  return (
    <>
      <Link
        href={enlaceAnotar(cultivo.id)}
        onClick={abrir}
        aria-haspopup="dialog"
        aria-label={`Anotar en ${cultivo.nombre}`}
        data-anotar-un-toque={cultivo.id}
      >
        Anotar
      </Link>
      {hecho ? (
        <span className="hecho-un-toque" role="status" data-hecho-un-toque={hecho.id ?? ""}>
          {hecho.mensaje}
          {hecho.id !== undefined ? (
            <form action={borrarAnotacion} onSubmit={() => setHecho(null)}>
              <input type="hidden" name="id" value={hecho.id} />
              <Boton type="submit" variante="secundario" tamano="pequeno" data-deshacer-un-toque>
                Deshacer
              </Boton>
            </form>
          ) : null}
        </span>
      ) : null}
      {abierto
        ? // En <body>: la tarjeta del cultivo se arrastra, y un campo dentro de algo arrastrable no deja seleccionar su texto.
          createPortal(
            <DialogoUnToque
              cultivo={cultivo}
              tactil={abierto.tactil}
              alCerrar={() => setAbierto(null)}
              alAnotar={(r) => {
                setAbierto(null);
                setHecho({ mensaje: `${cultivo.nombre}: ${r.mensaje}`, id: r.id, marca: r.marca });
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function DialogoUnToque({
  cultivo,
  tactil,
  alCerrar,
  alAnotar,
}: {
  cultivo: Cultivo;
  tactil: boolean;
  alCerrar: () => void;
  alAnotar: (resultado: EstadoCultivo) => void;
}) {
  const ref = useModal();
  // Mientras el navegador reduce la foto no se puede enviar (campo-fotos.tsx).
  const [reduciendo, setReduciendo] = useState(false);
  const [estado, enviar, enviando] = useAccionFormulario<EstadoCultivo>(async (previo, datos) => {
    const fotos = datos.getAll("fotos").filter((v) => typeof v !== "string" && v.size > 0).length;
    const anotacion = anotacionUnToque({ peso: String(datos.get("peso_g") ?? ""), texto: String(datos.get("texto") ?? ""), fotos });
    if (!anotacion.ok) return { ok: false, mensaje: anotacion.mensaje, marca: Date.now() };
    datos.set("tipo", anotacion.tipo);
    datos.set("texto", anotacion.texto);
    const resultado = await anotarEnDiario(previo, datos);
    if (resultado.ok) alAnotar(resultado);
    return resultado;
  });
  const idTitulo = `titulo-anotar-${cultivo.id}`;

  return (
    <dialog
      ref={ref}
      className="dialogo"
      aria-labelledby={idTitulo}
      data-dialogo-un-toque={cultivo.id}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
      // Pulsar fuera (en el fondo) es cerrar.
      onClick={(e) => {
        if (e.target === e.currentTarget) alCerrar();
      }}
    >
      <form {...enviar} className="dialogo-cuerpo">
        <h2 id={idTitulo}>Anotar en {cultivo.nombre}</h2>
        <input type="hidden" name="cultivo" value={cultivo.id} />
        <CampoFotos alOcupado={setReduciendo} camara opcional />
        {/* El peso es de una cosecha: en una planta de colección no se pregunta. */}
        {seCosecha(cultivo.tipo) ? (
          <Campo etiqueta="Peso cosechado" unidad="g" ayuda="Opcional. Con peso se apunta como cosecha.">
            <input
              id={`peso-un-toque-${cultivo.id}`}
              name="peso_g"
              inputMode="decimal"
              pattern="[0-9]+([.,][0-9]+)?"
              autoComplete="off"
              enterKeyHint="next"
              placeholder="350"
            />
          </Campo>
        ) : null}
        <Campo etiqueta="Qué ves">
          <input
            id={`texto-un-toque-${cultivo.id}`}
            name="texto"
            type="text"
            maxLength={2000}
            autoComplete="off"
            enterKeyHint="send"
            placeholder={vocabulario(cultivo.tipo).ejemplos.diario.nota}
            // Con el ratón no se abre la cámara: el foco, en lo que se escribe.
            data-autofoco={tactil ? undefined : true}
          />
        </Campo>
        {estado && !estado.ok ? <MensajeResultado resultado={estado} /> : null}
        <div className="dialogo-botones">
          <Link href={enlaceAnotar(cultivo.id)} className="dialogo-un-toque-mas">
            Más campos
          </Link>
          <Boton type="button" variante="secundario" onClick={alCerrar} data-cancelar>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando || reduciendo} data-enviar-un-toque>
            {enviando ? "Anotando…" : "Anotar"}
          </Boton>
        </div>
      </form>
    </dialog>
  );
}
