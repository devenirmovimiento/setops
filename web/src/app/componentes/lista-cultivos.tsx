import Link from "next/link";
import { diasTranscurridos, gramos, type CultivoConTotales } from "@/lib/cultivos";
import type { FaseCultivo } from "@/lib/recetas";
import { Insignia } from "./compartidos";

/** Insignia «en curso» o «cerrado» de un cultivo. */
export function InsigniaCultivo({ enCurso }: { enCurso: boolean }) {
  return (
    <Insignia tono={enCurso ? "bien" : "neutro"} className="estado-cultivo">
      {enCurso ? "en curso" : "cerrado"}
    </Insignia>
  );
}

/** «12 días» / «1 día». */
export function dias(n: number): string {
  return `${n} ${n === 1 ? "día" : "días"}`;
}

/** «38 %» de eficiencia biológica, o `null`. */
export function porcentaje(v: number | null): string | null {
  return v === null ? null : `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;
}

/** Resumen de la cosecha: «3 cosechas, 1,2 kg · eficiencia 40 %». */
export function resumenCosecha(c: CultivoConTotales): string {
  if (c.cosechas === 0) return "sin cosechas todavía";
  const partes = [`${c.cosechas} ${c.cosechas === 1 ? "cosecha" : "cosechas"}, ${gramos(c.cosechado_g)}`];
  const ef = porcentaje(c.eficiencia_pct);
  if (ef) partes.push(`eficiencia ${ef}`);
  return partes.join(" · ");
}

/** «Fase: Fructificación, día 3 de 10.» (texto de `faseDelCultivo`). */
export function TextoFase({ fase }: { fase: FaseCultivo }) {
  return (
    <>
      Fase: <strong>{fase.nombre}</strong>
      {fase.dia !== null ? `, día ${fase.dia}${fase.de !== null ? ` de ${fase.de}` : ""}` : ""}.
    </>
  );
}

/** Id del formulario `GET` de /cultivos que lleva las casillas a /cultivos/comparar. */
export const FORMULARIO_COMPARAR = "comparar-cultivos";

/**
 * Lista de cultivos con su estación, sus fechas y lo cosechado. Con `comparar`, cada uno
 * lleva una casilla `ids` del formulario `FORMULARIO_COMPARAR` (atributo `form`: el
 * formulario puede estar en otra parte de la página y funciona sin JavaScript). Con
 * `fases` (por id, de `faseDelCultivo`), los cultivos en curso dicen en qué fase van.
 */
export function ListaCultivos({
  cultivos,
  ahora_s,
  zona,
  comparar = false,
  elegidos = [],
  fases,
}: {
  cultivos: CultivoConTotales[];
  ahora_s: number;
  zona: string;
  comparar?: boolean;
  /** Ids que salen ya marcados. */
  elegidos?: number[];
  fases?: ReadonlyMap<number, FaseCultivo>;
}) {
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" });
  return (
    <ul className="cultivos">
      {cultivos.map((c) => (
        <li key={c.id} className={c.fin === null ? "tarjeta en-curso" : "tarjeta"} data-cultivo={c.nombre}>
          <div className="tarjeta-cabecera">
            <h3>
              <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link>
            </h3>
            <InsigniaCultivo enCurso={c.fin === null} />
          </div>
          <p className="meta">
            {[c.especie, c.sustrato].filter(Boolean).join(" · ") || "Sin especie ni sustrato"} · en{" "}
            <Link href={`/estaciones/${c.estacion_id}`}>{c.estacion_nombre}</Link>
          </p>
          {c.fin === null && fases?.has(c.id) ? (
            <p className="meta" data-fase>
              <TextoFase fase={fases.get(c.id)!} />
            </p>
          ) : null}
          <p className="meta">
            {c.fin === null
              ? `Desde el ${fecha.format(new Date(c.inicio * 1000))}: día ${diasTranscurridos(c.inicio, ahora_s, zona)}`
              : `Del ${fecha.format(new Date(c.inicio * 1000))} al ${fecha.format(new Date(c.fin * 1000))} (${dias(
                  diasTranscurridos(c.inicio, c.fin, zona),
                )})`}{" "}
            · {resumenCosecha(c)}
          </p>
          {comparar ? (
            <p className="casilla-comparar">
              <input
                type="checkbox"
                id={`comparar-${c.id}`}
                name="ids"
                value={c.id} form={FORMULARIO_COMPARAR}
                defaultChecked={elegidos.includes(c.id)}
              />
              <label htmlFor={`comparar-${c.id}`}>Comparar «{c.nombre}»</label>
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
