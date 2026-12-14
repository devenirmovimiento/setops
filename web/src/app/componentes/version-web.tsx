"use client";

// Piezas de la sección «Versión» de /sistema que necesitan el navegador: el formulario de
// una acción con su resultado (comprobar, bajar el firmware, actualizar) y la espera
// mientras la web se reinicia con la versión nueva. Sin JavaScript el formulario sigue
// enviándose; lo que no hay es la espera: se recarga a mano.

import { useEffect, useState } from "react";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Aviso } from "./aviso";
import { useAccionFormulario } from "./usar-accion-formulario";
import { conRutaBase } from "@/lib/ruta-base";

interface ResultadoVersion {
  ok: boolean;
  mensaje: string;
  version?: string;
}

/** Cada cuánto se pregunta a /api/salud y cuánto se espera como mucho. */
export const SONDEO_MS = 4_000;
export const ESPERA_MAXIMA_MS = 5 * 60_000;

/**
 * Mientras la web se reinicia: pregunta a `/api/salud` (ruta libre, no pide sesión) hasta que
 * dice la versión `hacia` y entonces recarga; a los 5 minutos lo deja y lo dice. Con
 * `sondear={false}` solo se pinta (catálogo de componentes).
 */
export function EsperaActualizacion({ hacia, sondear = true }: { hacia: string; sondear?: boolean }) {
  const [fase, setFase] = useState<"esperando" | "lista" | "tarde">("esperando");
  useEffect(() => {
    if (!sondear) return;
    const inicio = Date.now();
    let parado = false;
    const tic = async () => {
      if (parado) return;
      try {
        const r = await fetch(conRutaBase("/api/salud"), { cache: "no-store" });
        const datos = (await r.json()) as { ok?: boolean; version?: string };
        if (datos.ok && datos.version === hacia) {
          setFase("lista");
          parado = true;
          setTimeout(() => window.location.reload(), 1_500);
          return;
        }
      } catch {
        // Reiniciándose: todavía no contesta.
      }
      if (Date.now() - inicio > ESPERA_MAXIMA_MS) {
        setFase("tarde");
        parado = true;
        return;
      }
      setTimeout(tic, SONDEO_MS);
    };
    const t = setTimeout(tic, SONDEO_MS);
    return () => {
      parado = true;
      clearTimeout(t);
    };
  }, [hacia, sondear]);
  return (
    <Aviso
      como="p"
      tono={fase === "lista" ? "exito" : "aviso"}
      className="espera-actualizacion"
      role="status"
      data-espera-actualizacion={fase}
    >
      {fase === "lista"
        ? `La web ya está en la versión ${hacia}. Recargando…`
        : fase === "tarde"
          ? `La web no ha vuelto con la versión ${hacia} en 5 minutos. Recarga la página: si no arrancó, el actualizador habrá vuelto a la anterior y lo dirá aquí.`
          : `Actualizando a la versión ${hacia}: se baja la imagen y la web se reinicia. Esta página se recargará sola.`}
    </Aviso>
  );
}

/**
 * Un botón que envía una acción de servidor de la sección de versión y enseña su resultado.
 * Si la acción devuelve una `version` (el actualizador ha aceptado), se queda esperando a que
 * la web vuelva con ella.
 */
export function FormularioVersion({
  accion,
  etiqueta,
  esperando,
  peligro = false,
  nombre,
}: {
  accion: (previo: ResultadoVersion | null, datos: FormData) => Promise<ResultadoVersion>;
  etiqueta: string;
  esperando: string;
  peligro?: boolean;
  /** `data-formulario-version`: para encontrarlo en los tests. */
  nombre: string;
}) {
  const [resultado, enviar, enviando] = useAccionFormulario<ResultadoVersion>(accion);
  const esperandoVersion = resultado?.ok && resultado.version ? resultado.version : null;
  return (
    <form {...enviar} className="formulario-version" data-formulario-version={nombre}>
      <Boton type="submit" variante={peligro ? "peligro" : "secundario"} tamano="pequeno" disabled={enviando || esperandoVersion !== null}>
        {etiqueta}
      </Boton>
      <MensajeResultado resultado={resultado} enviando={enviando} esperando={esperando} />
      {esperandoVersion ? <EsperaActualizacion hacia={esperandoVersion} /> : null}
    </form>
  );
}
