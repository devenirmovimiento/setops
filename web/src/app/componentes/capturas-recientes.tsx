"use client";

// Las últimas fotos automáticas de un cultivo (sección «Timelapse»): al tocar una se abre en el
// visor, sin salir de la página. Sin JavaScript, cada una es un enlace a su foto.

import { useState } from "react";
import { conRutaBase } from "@/lib/ruta-base";
import { VisorImagen } from "./visor-imagen";

export interface CapturaVista {
  id: number;
  fecha: string;
  /** Medidas de la miniatura, en píxeles CSS. */
  ancho: number;
  alto: number;
}

export function CapturasRecientes({ capturas }: { capturas: CapturaVista[] }) {
  // Por su id y no por su sitio: al llegar una nueva, las demás se corren.
  const [abierta, setAbierta] = useState<number | null>(null);
  const indice = capturas.findIndex((c) => c.id === abierta);
  const vista = capturas[indice];
  const ruta = (c: CapturaVista) => `/cultivos/capturas/${c.id}`;
  return (
    <>
      <ul className="lista-limpia capturas">
        {capturas.map((c) => (
          <li key={c.id}>
            <a
              href={conRutaBase(ruta(c))}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                setAbierta(c.id);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- foto servida por la propia web, con sesión */}
              <img
                src={conRutaBase(`${ruta(c)}?tam=miniatura`)}
                width={c.ancho}
                height={c.alto}
                alt={`Foto automática del ${c.fecha}`}
                loading="lazy"
                decoding="async"
              />
            </a>
            <span className="meta">{c.fecha}</span>
          </li>
        ))}
      </ul>
      {vista ? (
        <VisorImagen
          titulo={`Foto automática del ${vista.fecha}`}
          src={ruta(vista)}
          alt={`Foto automática del ${vista.fecha}`}
          descarga={ruta(vista)}
          nombreDescarga={`setops-captura-${vista.id}.jpg`}
          posicion={{ indice, total: capturas.length }}
          alPasar={(paso) => setAbierta(capturas[indice + paso]?.id ?? null)}
          alCerrar={() => setAbierta(null)}
        />
      ) : null}
    </>
  );
}
