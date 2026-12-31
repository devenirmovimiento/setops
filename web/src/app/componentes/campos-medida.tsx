"use client";

// Los campos de una medida del cultivo (src/lib/medidas-cultivo.ts): cuánto mide y qué se mide, con
// su unidad y, si se quiere, de qué ejemplar. Parten de la última: para repetirla basta el número.
// Los usan el formulario del diario y la acción rápida del móvil. Al elegir otra medida se pone
// la unidad con la que se apuntó por última vez; sin JavaScript, la unidad se escribe (vacía, la
// habitual) y el servidor la comprueba.

import { useId, useState } from "react";
import {
  CLAVES_MEDIDA,
  LONGITUD_MEDIDA,
  MEDIDAS_CULTIVO,
  MEDIDA_OTRA,
  cifraMedida,
  esClaveMedida,
  nombreMedida,
  valorConUnidad,
  type CamposMedida,
  type MedidaApuntada,
} from "@/lib/medidas-cultivo";
import { Campo } from "./campo";
import { Plegable } from "./plegable";

const UNIDADES_PROPUESTAS = ["cm", "mm", "m", "g", "kg"];

export function CamposMedidaCultivo({
  id,
  ultimas,
  propias = [],
  como,
  editada,
  pedida,
  plegado = false,
}: {
  /** Para los `id` de los campos: uno por formulario. */
  id: string;
  /** La última de cada cosa que se mide en el cultivo, la más reciente primero. */
  ultimas: readonly MedidaApuntada[];
  /** Medidas con nombre propio que ya hay, para elegirlas. */
  propias?: readonly string[];
  /** De cuál de `ultimas` se parte (su id); sin ella, la primera. */
  como?: number;
  /** La medida con la que se abre, con su unidad, si no se corrige otra: gana a la última apuntada. */
  pedida?: { medida: string; unidad: string };
  /** La medida que se corrige: sus campos, con su valor. */
  editada?: CamposMedida;
  /** Qué se mide, la unidad y el ejemplar van plegados detrás del número. */
  plegado?: boolean;
}) {
  const lista = useId();
  const dePedida: CamposMedida | undefined = pedida && (ultimas.find((m) => m.medida === pedida.medida) ?? { medida: pedida.medida, unidad_medida: pedida.unidad || null });
  const partida: CamposMedida | undefined = editada ?? dePedida ?? ultimas.find((m) => m.id === como) ?? ultimas[0];
  const [medida, setMedida] = useState(partida?.medida ?? "altura");
  const [unidad, setUnidad] = useState(partida ? (partida.unidad_medida ?? "") : MEDIDAS_CULTIVO.altura.unidades[0]);
  const [ejemplar, setEjemplar] = useState(partida?.ejemplar ?? "");
  // Las propias, con la de partida aunque ya no esté en la lista.
  const opciones = [...new Set([...propias, ...(medida === MEDIDA_OTRA || esClaveMedida(medida) ? [] : [medida])])];
  const deEsta = ultimas.filter((m) => m.medida === medida);
  const anterior = editada ? undefined : (deEsta.find((m) => (m.ejemplar ?? "") === ejemplar.trim()) ?? deEsta[0]);

  function elegir(nueva: string) {
    setMedida(nueva);
    const previa = ultimas.find((m) => m.medida === nueva);
    setUnidad(previa ? (previa.unidad_medida ?? "") : esClaveMedida(nueva) ? (MEDIDAS_CULTIVO[nueva].unidades[0] ?? "") : "");
  }

  const cuanto = (
    <Campo
      etiqueta={medida === MEDIDA_OTRA ? "Cuánto mide" : `${nombreMedida(medida)}${plegado && ejemplar ? ` · ${ejemplar}` : ""}`}
      unidad={plegado && unidad ? unidad : undefined}
      ayuda={
        anterior
          ? `La última: ${valorConUnidad(anterior.valor, anterior.unidad_medida)}${anterior.ejemplar && !plegado ? ` (${anterior.ejemplar})` : ""}.`
          : undefined
      }
    >
      <input
        id={`valor-${id}`}
        name="valor"
        inputMode="decimal"
        pattern="[0-9]+([.,][0-9]+)?"
        autoComplete="off"
        required
        enterKeyHint={plegado ? "send" : "next"}
        placeholder={anterior ? cifraMedida(anterior.valor).replaceAll(".", "") : esClaveMedida(medida) ? MEDIDAS_CULTIVO[medida].ejemplo : undefined}
        defaultValue={editada?.valor === null || editada?.valor === undefined ? undefined : String(editada.valor).replace(".", ",")}
      />
    </Campo>
  );
  const que = (
    <>
      <Campo etiqueta="Qué se mide">
        <select id={`medida-${id}`} name="medida" value={medida} onChange={(e) => elegir(e.target.value)}>
          {CLAVES_MEDIDA.map((m) => (
            <option key={m} value={m}>
              {MEDIDAS_CULTIVO[m].nombre}
            </option>
          ))}
          {opciones.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
          <option value={MEDIDA_OTRA}>Otra…</option>
        </select>
      </Campo>
      {/* Solo se ve con «Otra…» (anotacion.css): sin JavaScript también. */}
      <Campo etiqueta="Nombre de la medida" className="campo-otra-medida">
        <input id={`medida-nombre-${id}`} name="medida_nombre" type="text" maxLength={LONGITUD_MEDIDA.nombre} autoComplete="off" placeholder="Grosor del tallo" />
      </Campo>
      <Campo etiqueta="Unidad">
        <input
          id={`unidad-medida-${id}`}
          name="unidad_medida"
          type="text"
          list={lista}
          maxLength={LONGITUD_MEDIDA.unidad}
          autoComplete="off"
          autoCapitalize="none"
          value={unidad}
          onChange={(e) => setUnidad(e.target.value)}
        />
      </Campo>
      <datalist id={lista}>
        {(esClaveMedida(medida) ? MEDIDAS_CULTIVO[medida].unidades : UNIDADES_PROPUESTAS).map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <Campo etiqueta="Ejemplar (opcional)" ayuda="De qué planta o bloque, si mides más de uno.">
        <input
          id={`ejemplar-${id}`}
          name="ejemplar"
          type="text"
          maxLength={LONGITUD_MEDIDA.ejemplar}
          autoComplete="off"
          placeholder="Planta 1"
          value={ejemplar}
          onChange={(e) => setEjemplar(e.target.value)}
        />
      </Campo>
    </>
  );
  return plegado ? (
    <div className="campos-medida pila hueco-4">
      {cuanto}
      <Plegable resumen="Cambiar qué se mide" data-que-se-mide>
        <div className="campos">{que}</div>
      </Plegable>
    </div>
  ) : (
    <div className="campos campos-medida">
      {que}
      {cuanto}
    </div>
  );
}
