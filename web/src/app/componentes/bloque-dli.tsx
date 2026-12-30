// La luz diaria estimada (DLI) de una caja, para «Ahora» y para «Cómo va» de sus cultivos: hoy y
// ayer, lo que pide cada fase con cuántas horas harían falta, y los últimos días en una tabla. Cada
// valor dice de dónde sale y si el día está entero; si no se puede estimar, qué falta y dónde se
// pone. Los cálculos, en src/lib/dli.ts; lo que recibe, de `resumenDli` (src/lib/dli-datos.ts).

import { enMinuscula, nombreSalida } from "@/lib/api-estacion/tipos";
import { TEXTO_ORIGEN, UNIDAD_DLI, textoDli, textoRangoDli, type DiaDli } from "@/lib/dli";
import type { FaltaDli, ResumenDli } from "@/lib/dli-datos";
import { duracion } from "@/lib/duracion";
import { formatoFecha } from "@/lib/fechas";
import { REGISTRO_MAGNITUDES } from "@/lib/magnitudes";
import { AyudaTermino } from "./ayuda-termino";
import Link from "./enlace";
import { GrupoMedidas, Medida } from "./medida";
import { Plegable } from "./plegable";
import { TablaDatos } from "./tabla";

const lista = (nombres: readonly string[]) => (nombres.length <= 1 ? nombres.join("") : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`);

function textoFalta({ que, luces }: FaltaDli): string {
  const cuales = lista(luces.map((id) => enMinuscula(nombreSalida(id))));
  if (que === "ppfd")
    return `Para estimar la luz diaria (DLI) sin sensor de luz falta el PPFD que da al 100 %: ${cuales}. Con el horario y el brillo solos no se sabe cuánta luz llega.`;
  if (que === "mezcla")
    return `Las lámparas de la caja tienen datos distintos y el sensor mide la suma: con varias encendidas, la luz diaria (DLI) no se puede estimar sin el PPFD al 100 % de cada una. Falta: ${cuales}.`;
  return `Para estimar la luz diaria (DLI) falta decir a cuánta luz útil (PPFD) equivalen los lux: ${cuales}.`;
}

const estadoDia = (d: DiaDli) => (d.enCurso ? "en curso" : d.incompleto ? "incompleto" : "entero");
const nota = (d: DiaDli | null | undefined) =>
  d ? `${TEXTO_ORIGEN[d.origen]}${d.enCurso ? "; lo que va de día" : ""}${d.incompleto ? "; incompleto, faltan datos" : ""}` : undefined;

export function BloqueDli({ resumen, zona, enlace }: { resumen: ResumenDli | null; zona: string; /** Dónde se pone lo de las lámparas. */ enlace: string }) {
  if (!resumen) return null;
  const { dias, falta, pedidas } = resumen;
  const hoy = dias.at(-1)?.dli ?? null;
  const ayer = dias.at(-2)?.dli ?? null;
  const hayAlguno = dias.some((d) => d.dli !== null);
  const { decimales } = REGISTRO_MAGNITUDES.dli;
  const fecha = formatoFecha("diaSemanaCorta", zona);
  return (
    <div className="pila" data-luz-diaria>
      {hayAlguno ? (
        <GrupoMedidas columnas={2} tamano="compacta" className="secundarias">
          <Medida
            magnitud="dli-hoy"
            titulo={
              <>
                Luz diaria (DLI) estimada hoy <AyudaTermino clave="dli" />
              </>
            }
            valor={hoy?.mol ?? null}
            unidad={UNIDAD_DLI}
            decimales={decimales}
            tamano="compacta"
            nota={nota(hoy)}
            textoSinDatos="sin datos para estimarla"
          />
          <Medida magnitud="dli-ayer" titulo="Estimada ayer" valor={ayer?.mol ?? null} unidad={UNIDAD_DLI} decimales={decimales} tamano="compacta" nota={nota(ayer)} textoSinDatos="sin datos para estimarla" />
        </GrupoMedidas>
      ) : null}
      {pedidas.map((p) => (
        <p className="meta" key={p.clave} data-luz-pedida={p.clave}>
          {lista(p.cultivos.map((c) => `«${c}»`))}, en la fase «{p.fase}», pide{" "}
          {[p.dli ? `${textoRangoDli(p.dli)} ${UNIDAD_DLI}` : null, p.horas_luz ? `${textoRangoDli(p.horas_luz)} h de luz al día` : null].filter(Boolean).join(" y ")}.
          {p.ayuda ? ` ${p.ayuda} Es una estimación: la web no cambia el horario.` : ""}
        </p>
      ))}
      {falta ? (
        <p className="meta" data-falta-dli={falta.que}>
          {textoFalta(falta)} <Link href={enlace}>Poner lo que da cada lámpara</Link>
        </p>
      ) : null}
      {hayAlguno ? (
        <Plegable resumen="Luz diaria de los últimos días" data-dias-dli>
          <TablaDatos
            titulo={`Luz diaria (DLI) estimada, en ${UNIDAD_DLI}`}
            filas={[...dias].reverse()}
            clave={(d) => d.dia}
            fila={({ dli }) => ({ "data-dia-dli": dli ? estadoDia(dli) : "sin datos" })}
            columnas={[
              { id: "dia", titulo: "Día", celda: ({ dia }) => fecha.format(new Date(dia * 1000)), cabeceraDeFila: true },
              { id: "dli", titulo: `DLI (${UNIDAD_DLI})`, celda: ({ dli }) => (dli ? textoDli(dli.mol) : "—"), numerica: true },
              { id: "luz", titulo: "Luz encendida", celda: ({ dli }) => (dli ? duracion(Math.round(dli.con_luz_s / 60) * 60) : "—"), numerica: true },
              { id: "origen", titulo: "De dónde sale", celda: ({ dli }) => (dli ? (dli.origen === "sensor" ? "Sensor" : "Horario") : "—") },
              { id: "datos", titulo: "Datos del día", celda: ({ dli }) => (dli ? estadoDia(dli) : "sin datos") },
            ]}
          />
        </Plegable>
      ) : null}
    </div>
  );
}
