"use client";

// `EstadoGeneral`: el estado de una caja en una `EtiquetaEstado` (el `StatusLabel` de
// Bardioc) con su forma, para leerlo sin color: ✓ en orden, ▲ avisos, ✕ grave, ‖ parada
// (pausa o fuera de servicio), ○ sin datos. Lo calcula
// `estadoGeneral` (src/lib/estado-general.ts) con la misma cola que «Qué toca ahora». Va en la
// cabecera de la estación (en sus siete subsecciones), en la tesela de cada caja del inicio y
// en «Estaciones».
//
// Con algo que mirar (`detalles`, incluido «En orden · 1 mantenimiento», y `conMotivos`), la etiqueta es un botón
// que abre la lista de motivos, cada uno con su frase y su enlace («Ir a la caja», «Ver su
// placa», «Apuntarlo»). Usa el atributo `popover` del navegador, como la ayuda de un término
// (ayuda-termino.tsx): se abre sin JavaScript (`popovertarget`) y con el teclado, y Escape o
// tocar fuera lo cierran. Los motivos siguen también en el `title` y, para el lector de
// pantalla, en el texto del botón. Es «use client» solo por `useId` (dos cajas en la misma
// página no repiten `id`); el servidor la pinta entera.
//
// No es región viva: se repinta con cada refresco. Estilos en estilos/componentes/estado-general.css.

import { useId } from "react";
import { FORMA_NIVEL, type EstadoGeneralCaja, type NivelEstado } from "@/lib/estado-general";
import Link from "./enlace";
import { Boton } from "./boton";
import { EtiquetaEstado } from "./etiqueta-estado";
import type { TonoChip } from "./tono";

const TONO_NIVEL: Record<NivelEstado, TonoChip> = {
  bien: "exito",
  aviso: "aviso",
  grave: "peligro",
  parada: "neutro",
  "sin-datos": "neutro",
};

/** La palabra de la gravedad de cada motivo, para leerla sin color. */
const PALABRA_GRAVEDAD = { grave: "Grave", aviso: "Aviso", info: "Informa" } as const;

export function EstadoGeneral({
  general,
  conMotivos = true,
}: {
  general: EstadoGeneralCaja;
  /** `false` donde los motivos ya están al lado (la tesela del inicio, sobre «Qué toca ahora»). */
  conMotivos?: boolean;
}) {
  const id = `estado-general-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const motivos = conMotivos ? general.motivos.join(" · ") : undefined;
  const detalles = general.detalles;
  // «En orden · 1 mantenimiento»: en estrecho, solo «1 mant.» (estado-general.css).
  const mantenimientos = general.nivel === "bien" && general.mantenimientos ? general.mantenimientos : 0;
  const chip = (
    <EtiquetaEstado
      tono={TONO_NIVEL[general.nivel]}
      forma={FORMA_NIVEL[general.nivel]}
      className="estado-general"
      data-estado-general={general.nivel}
      data-mantenimientos={mantenimientos || undefined}
      title={motivos}
    >
      {mantenimientos ? (
        <>
          <span className="estado-general-largo" data-texto-estado="largo">{general.texto}</span>
          {/* Lo que se ve en estrecho; el lector sigue leyendo el largo (estado-general.css). */}
          <span className="estado-general-corto" aria-hidden="true" data-texto-estado="corto">
            {mantenimientos} mant.
          </span>
        </>
      ) : (
        general.texto
      )}
      {(general.nivel === "bien" && detalles.length === 0) || !motivos ? null : <span className="solo-lector">: {motivos}</span>}
    </EtiquetaEstado>
  );
  if (!conMotivos || detalles.length === 0) return chip;

  return (
    <>
      <Boton type="button" variante="plano" className="estado-general-boton" popoverTarget={id} data-abrir-estado-general>
        {chip}
      </Boton>
      <div id={id} popover="auto" className="ayuda-desplegada estado-general-lista" role="dialog" aria-label={`Por qué: ${general.texto}`} data-lista-estado-general>
        <p className="estado-general-lista-titulo">
          <strong>{general.texto}</strong>
        </p>
        <ul>
          {detalles.map((d) => (
            <li key={d.clave} data-gravedad={d.gravedad}>
              <span className="estado-general-lista-motivo">
                <span className="solo-lector">{PALABRA_GRAVEDAD[d.gravedad]}: </span>
                <strong>{d.titulo}</strong>
                {d.detalle ? <span className="meta">{d.detalle}</span> : null}
              </span>
              {d.ir ? (
                <Link href={d.ir.href} className="estado-general-lista-ir">
                  {d.ir.texto} →
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
