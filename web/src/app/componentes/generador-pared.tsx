"use client";

// `GeneradorPared`: arma el enlace de la vista de pared para una pantalla concreta (panel «Enlace
// para una pantalla» del inicio): qué zona enseña, con qué densidad y con qué tema. «Abrir» es
// un formulario GET a /pared, así que funciona sin JavaScript; con él, además, el enlace se ve
// entero según se elige y se copia, para abrirlo en la tablet o el monitor.

import { useState, useSyncExternalStore } from "react";
import { RUTA_PARED, enlacePared, type DensidadPared, type TemaPared } from "@/lib/pared";
import { conRutaBase } from "@/lib/ruta-base";
import type { OpcionZona } from "@/lib/zonas";
import { Boton } from "./boton";
import { BotonCopiar } from "./boton-copiar";
import { Campo } from "./campo";

const sinSuscripcion = () => () => {};

export function GeneradorPared({
  zonas,
  densidadInicial,
}: {
  /** Las de `opcionesZona`; vacía si no hay zonas creadas (y entonces no se pregunta). */
  zonas: readonly OpcionZona[];
  densidadInicial: DensidadPared;
}) {
  const [zona, setZona] = useState("");
  const [densidad, setDensidad] = useState<DensidadPared>(densidadInicial);
  const [tema, setTema] = useState<TemaPared>("oscuro");
  const origen = useSyncExternalStore(sinSuscripcion, () => window.location.origin, () => "");
  const enlace = `${origen}${conRutaBase(enlacePared({ zona, densidad, tema }))}`;
  return (
    <form method="get" action={conRutaBase(RUTA_PARED)} className="pila hueco-4" data-generador-pared>
      {zonas.length > 0 ? (
        <Campo etiqueta="Qué cajas">
          <select id="pared-zona" name="zona" value={zona} onChange={(e) => setZona(e.target.value)}>
            {zonas.map((z) => (
              <option key={z.valor} value={z.valor}>
                {z.texto} ({z.cajas})
              </option>
            ))}
          </select>
        </Campo>
      ) : null}
      <Campo etiqueta="Densidad">
        <select id="pared-densidad" name="densidad" value={densidad} onChange={(e) => setDensidad(e.target.value as DensidadPared)}>
          <option value="columnas">Columnas: pocas cajas, en grande; si no caben, rotan</option>
          <option value="mosaico">Mosaico: muchas cajas a la vez, en pequeño</option>
        </select>
      </Campo>
      <Campo etiqueta="Tema">
        <select id="pared-tema" name="tema" value={tema} onChange={(e) => setTema(e.target.value as TemaPared)}>
          <option value="oscuro">Oscuro</option>
          <option value="claro">Claro</option>
          <option value="auto">El del dispositivo</option>
        </select>
      </Campo>
      {origen ? (
        <p>
          <code data-enlace-generado>{enlace}</code>
        </p>
      ) : null}
      <div className="fila hueco-3">
        <Boton type="submit">Abrir</Boton>
        {origen ? <BotonCopiar texto={enlace} etiqueta="Copiar el enlace" tamano="normal" data-copiar-enlace-pared /> : null}
      </div>
    </form>
  );
}
