"use client";

// Atajos de teclado (src/lib/atajos.ts): escucha las teclas en toda la web y abre con `?` la
// hoja que los lista. Va en el layout, solo con sesión y con los atajos encendidos (se apagan en
// /sistema). La hoja es un modal (`<dialog>` con showModal, como la paleta): atrapa el foco y,
// al cerrarse, lo devuelve a donde estaba.
//
// Lo que hace cada atajo es lo mismo que el botón o el enlace de la página: navegar, o pulsar
// el control que ya existe (el de «Buscar» de la barra, el de plegar la barra). Si el control no está en la página, el atajo no hace nada.

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { contextoDeRuta, enlaceRapido } from "@/lib/acciones-rapidas";
import { ATAJOS, GRUPOS_ATAJOS, esCampo, nombreTecla, resolverAtajo, teclaDeAtajo, textoTeclas, type Atajo, type Secuencia } from "@/lib/atajos";
import Link from "./enlace";
import { useModal } from "./usar-modal";
import { Boton } from "./boton";
import { Tecla } from "@/app/componentes/tecla";

/** Las teclas de un atajo, como se ven (`G` `T`) y como se leen («G y luego T»). */
export function TeclasAtajo({ atajo }: { atajo: Pick<Atajo, "teclas"> }) {
  return (
    <>
      <span aria-hidden="true">
        {atajo.teclas.map((t, i) => (
          <span key={i}>
            {i > 0 ? " luego " : null}
            <Tecla>{nombreTecla(t)}</Tecla>
          </span>
        ))}
      </span>
      <span className="solo-lector">{textoTeclas(atajo)}</span>
    </>
  );
}

/**
 * La lista de atajos por grupos, en tablas (tecla y lo que hace). La usan la hoja de `?` y
 * /referencia/ayuda. `nivel`: el de los títulos de cada grupo.
 */
export function TablaAtajos({ nivel = 3 }: { nivel?: 2 | 3 }) {
  const Titulo = nivel === 2 ? "h2" : "h3";
  // La tabla sale en /referencia/ayuda y en la hoja: con la hoja abierta allí, los id no se repiten.
  const id = useId();
  return (
    <div className="tablas-atajos" data-tablas-atajos>
      {GRUPOS_ATAJOS.map((g) => (
        <div key={g.id} className="grupo-atajos">
          <Titulo id={`${id}-${g.id}`}>{g.titulo}</Titulo>
          <table className="tabla-atajos" aria-labelledby={`${id}-${g.id}`}>
            <thead>
              <tr>
                <th scope="col">Teclas</th>
                <th scope="col">Qué hace</th>
              </tr>
            </thead>
            <tbody>
              {ATAJOS.filter((a) => a.grupo === g.id).map((a) => (
                <tr key={a.id} data-atajo={a.id}>
                  <td>
                    <TeclasAtajo atajo={a} />
                  </td>
                  <td>{a.texto}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** La hoja de ayuda: un modal con todos los atajos. Se abre al montarse. */
export function HojaAtajos({ alCerrar }: { alCerrar: () => void }) {
  const ref = useModal();
  const idTitulo = useId();
  return (
    <dialog
      ref={ref}
      className="dialogo hoja-atajos"
      aria-labelledby={idTitulo}
      data-hoja-atajos
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) alCerrar();
      }}
    >
      <div className="dialogo-cuerpo">
        <h2 id={idTitulo}>Atajos de teclado</h2>
        <p className="meta">
          No actúan mientras escribes en un campo. Las secuencias se pulsan una tecla detrás de otra, sin mantener. Se
          desactivan en{" "}
          <Link href="/sistema#atajos" onClick={alCerrar}>
            Sistema
          </Link>
          .
        </p>
        <TablaAtajos />
        <div className="dialogo-botones">
          <Boton type="button" variante="secundario" onClick={alCerrar} data-autofoco data-cerrar-atajos>
            Cerrar
          </Boton>
        </div>
      </div>
    </dialog>
  );
}

/** Pulsa el control de la página que hace lo mismo que el atajo; `false` si no está. */
function pulsar(selector: string): boolean {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return false;
  el.click();
  return true;
}

/** Escucha los atajos y pinta la hoja cuando se abre. */
export function AtajosTeclado() {
  const router = useRouter();
  const ruta = usePathname();
  const [hoja, setHoja] = useState(false);
  const secuencia = useRef<Secuencia | null>(null);
  // Tras «Apuntar una tarea»: al llegar a /tareas, el foco va al primer campo del formulario.
  const enfocarTarea = useRef(false);
  const rutaActual = useRef(ruta);

  useEffect(() => {
    rutaActual.current = ruta;
    if (enfocarTarea.current && ruta === "/tareas") {
      enfocarTarea.current = false;
      enfocarFormularioTarea();
    }
  }, [ruta]);

  useEffect(() => {
    const hacer = (a: Atajo) => {
      const accion = a.accion;
      switch (accion.tipo) {
        case "ir":
          router.push(accion.href);
          return true;
        case "buscar":
          return pulsar("[data-buscar]");
        case "anotar":
          router.push(enlaceRapido("anotar", contextoDeRuta(rutaActual.current)));
          return true;
        case "tarea":
          if (rutaActual.current === "/tareas") enfocarFormularioTarea();
          else {
            enfocarTarea.current = true;
            router.push("/tareas#nueva");
          }
          return true;
        case "subseccion":
        case "ordenar-barra":
          // Los atiende la cabecera de la sección y la barra (no son teclas sueltas).
          return false;
        case "barra":
          return pulsar(".plegar-barra button");
        case "ayuda":
          setHoja(true);
          return true;
      }
    };
    const alPulsar = (e: KeyboardEvent) => {
      const tecla = teclaDeAtajo(e);
      if (tecla === null) return;
      // Ni escribiendo en un campo ni con un modal abierto (la paleta, una confirmación, esta hoja).
      if (esCampo(e.target as HTMLElement | null) || esCampo(document.activeElement as HTMLElement | null)) return;
      if (document.querySelector("dialog[open]")) return;
      const { atajo, secuencia: nueva } = resolverAtajo(tecla, secuencia.current, Date.now());
      secuencia.current = nueva;
      if (nueva) {
        e.preventDefault();
        return;
      }
      if (atajo && hacer(atajo)) e.preventDefault();
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [router]);

  return hoja ? createPortal(<HojaAtajos alCerrar={() => setHoja(false)} />, document.body) : null;
}

function enfocarFormularioTarea() {
  const campo = document.querySelector<HTMLElement>("#nueva :is(input:not([type=hidden]), textarea, select)");
  campo?.focus();
  campo?.scrollIntoView({ block: "center" });
}
