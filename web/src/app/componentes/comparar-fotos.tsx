"use client";

// Dos fotos del diario de un cultivo, una frente a otra («día 5 frente a día 12»): lado a
// lado o con un deslizador que descubre la segunda sobre la primera. Las dos fotos vienen
// del `?comparar=` de la URL (src/lib/diario-filtro.ts), así que la comparación se puede
// enlazar. Sin JavaScript se ven lado a lado.

import { useState, useSyncExternalStore, type CSSProperties } from "react";
import { Boton, BotonEnlace } from "./boton";
import { altFoto, sinSuscripcion, type FotoVista } from "./galeria-diario";
import { CabeceraTarjeta } from "./tarjeta";
import { Tarjeta } from "./tarjeta";
import { conRutaBase } from "@/lib/ruta-base";

type Modo = "lado" | "deslizador";

function Pie({ f }: { f: FotoVista }) {
  return (
    <span>
      <strong>Día {f.dia}</strong> · {f.fase}
      <br />
      <time dateTime={f.fechaIso} className="meta">
        {f.fecha}
      </time>
      {f.clima ? <span className="meta"> · {f.clima}</span> : null}
    </span>
  );
}

export function CompararFotos({ a, b, quitar }: { a: FotoVista; b: FotoVista; quitar: string }) {
  const [modo, setModo] = useState<Modo>("lado");
  const [corte, setCorte] = useState(50);
  const conJs = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  // Siempre de la más antigua a la más reciente, se eligieran en el orden que fuera.
  const [antes, despues] = a.ts <= b.ts ? [a, b] : [b, a];
  const dias = despues.dia - antes.dia;

  return (
    <Tarjeta className="comparar-fotos" data-comparar-fotos={`${antes.id},${despues.id}`} data-modo={modo}>
      <CabeceraTarjeta
        nivel={3}
        titulo={
          <>
            Día {antes.dia} frente a día {despues.dia}
            <span className="meta">
              {" "}
              · {dias === 0 ? "el mismo día" : `${dias} ${dias === 1 ? "día" : "días"} después`}
            </span>
          </>
        }
        acciones={
          <>
            <div className="conmutador-comparar" role="group" aria-label="Cómo comparar" hidden={!conJs}>
              <Boton
                type="button"
                variante="secundario"
                tamano="pequeno"
                aria-pressed={modo === "lado"}
                onClick={() => setModo("lado")}
              >
                Lado a lado
              </Boton>
              <Boton
                type="button"
                variante="secundario"
                tamano="pequeno"
                aria-pressed={modo === "deslizador"}
                onClick={() => setModo("deslizador")}
                data-modo-deslizador
              >
                Deslizador
              </Boton>
            </div>
            <BotonEnlace href={quitar} scroll={false} variante="discreto" tamano="pequeno" data-quitar-comparacion>
              Dejar de comparar
            </BotonEnlace>
          </>
        }
      />
      {modo === "lado" ? (
        <div className="comparar-lado">
          {[antes, despues].map((f) => (
            <figure key={f.id} data-foto={f.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={conRutaBase(f.original)} width={f.ancho} height={f.alto} alt={altFoto(f)} loading="lazy" decoding="async" />
              <figcaption>
                <Pie f={f} />
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <figure className="comparar-deslizador pila" style={{ "--corte": `${corte}%` } as CSSProperties}>
          <div className="comparar-capas">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={conRutaBase(antes.original)} width={antes.ancho} height={antes.alto} alt={altFoto(antes)} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="comparar-encima"
              src={conRutaBase(despues.original)}
              width={despues.ancho}
              height={despues.alto}
              alt={altFoto(despues)}
            />
          </div>
          <label className="comparar-rango">
            <span>
              Día {antes.dia} <span aria-hidden="true">←</span> desliza <span aria-hidden="true">→</span> día {despues.dia}
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={corte}
              onChange={(e) => setCorte(Number(e.target.value))}
              aria-valuetext={`${corte} % de la foto del día ${despues.dia}`}
              data-corte
            />
          </label>
          <figcaption className="comparar-pies">
            <Pie f={antes} />
            <Pie f={despues} />
          </figcaption>
        </figure>
      )}
    </Tarjeta>
  );
}
