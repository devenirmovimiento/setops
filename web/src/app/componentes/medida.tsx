// `Medida`: la única tesela de una lectura en vivo (la tarjeta de una caja, «Ahora» de la
// estación, el cultivo, la vista de pared). El valor grande con su unidad y el color de su
// magnitud, su estado frente a la consigna en palabra y forma, el indicador de franja (el
// valor dentro de su banda, con objetivo y límites) y, si se pasa, la minigráfica de 24 h.
// Va siempre dentro de un `GrupoMedidas` (un `<dl>`): cada medida es su `<div>` de `<dt>` y
// `<dd>`. La lógica (estado, escala, texto alternativo) está en src/lib/medida.ts.

import type { CSSProperties, ReactNode } from "react";
import type { Consignas } from "@/lib/api-estacion/tipos";
import { FORMA_ESTADO_MEDIDA, estadoMedida, indicadorFranja, type EscalaFranja, type EstadoMedida } from "@/lib/medida";
import { objetivoMedida, type Magnitud } from "@/lib/portada";
import { ValorVivo } from "./valor-vivo";

/** `compacta` en la tarjeta de una caja, `normal` en la estación y `enorme` en la pared. */
export type TamanoMedida = "compacta" | "normal" | "enorme";

/** Las magnitudes con color propio (`--serie-*`); las demás van en tinta. */
export type MagnitudMedida = Magnitud | "vpd" | (string & {});

const MAGNITUDES_CON_CONSIGNA: readonly string[] = ["humedad", "co2", "temperatura"];

function cifra(valor: number | null, decimales: number, conSigno = false): string {
  if (valor === null || !Number.isFinite(valor)) return "—";
  const texto = Math.abs(valor).toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
  if (valor < 0) return `−${texto}`;
  return conSigno && valor > 0 ? `+${texto}` : texto;
}

/**
 * Un grupo de medidas: un `<dl>` en rejilla. `columnas` 3 para las tres principales y 2 para
 * las secundarias (VPD y rocío, sustrato); el tamaño lo hereda cada `Medida`.
 */
export function GrupoMedidas({
  children,
  columnas = 3,
  tamano = "normal",
  className,
  ...resto
}: {
  children: ReactNode;
  columnas?: 1 | 2 | 3;
  tamano?: TamanoMedida;
  className?: string;
} & { [dato: `data-${string}`]: string | boolean | undefined }) {
  return (
    <dl className={["medidas", className].filter(Boolean).join(" ")} data-columnas={columnas} data-tamano={tamano} {...resto}>
      {children}
    </dl>
  );
}

/**
 * El indicador de franja: una pista con la banda de la consigna, la raya del objetivo y la
 * marca del valor (un triángulo que apunta a la pista; en el borde y hacia fuera si se sale
 * de la escala). Es una imagen con su texto: «Humedad: 85,4 %, por debajo (franja de 87 a
 * 93 %, objetivo 90 %)». Debajo, los límites de la banda en cifras, salvo en `compacta`.
 */
export function IndicadorFranja({
  indicador,
  estado,
  tamano,
}: {
  indicador: NonNullable<ReturnType<typeof indicadorFranja>>;
  estado: EstadoMedida | null;
  tamano: TamanoMedida;
}) {
  const posiciones = {
    "--desde": indicador.desde,
    "--hasta": indicador.hasta,
    ...(indicador.objetivo !== null ? { "--meta": indicador.objetivo } : {}),
    ...(indicador.valor !== null ? { "--valor": indicador.valor } : {}),
  } as CSSProperties;
  return (
    <div
      className="franja"
      role="img"
      aria-label={indicador.texto}
      data-franja
      data-estado={estado ?? undefined}
      data-fuera-escala={indicador.fueraDeEscala ?? undefined}
      data-solo-maximo={indicador.limiteBajo === null ? "" : undefined}
      style={posiciones}
    >
      <span className="franja-pista" aria-hidden="true">
        <span className="franja-banda" />
        {indicador.objetivo !== null ? <span className="franja-objetivo" /> : null}
        {indicador.valor !== null ? <span className="franja-marca" /> : null}
      </span>
      {tamano !== "compacta" ? (
        <span className="franja-limites" aria-hidden="true">
          {indicador.limiteBajo !== null ? <span className="franja-limite-bajo" data-limite="bajo">{indicador.limiteBajo}</span> : null}
          <span className="franja-limite-alto" data-limite="alto">{indicador.limiteAlto}</span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * Una medida en vivo. Con `consignas` (y si la magnitud tiene consigna: humedad, CO₂ o
 * temperatura), su estado, el indicador de franja y su objetivo; sin ellas (no leídas, o la
 * caja fuera de servicio), solo el valor y, si se pasa, una `nota` («fuera de servicio»).
 * Sin lectura, el estado es «sin datos» (o `textoSinDatos`, «sonda sin lectura»).
 */
export function Medida({
  magnitud,
  titulo,
  valor,
  unidad,
  decimales,
  consignas,
  tamano = "normal",
  minigrafica,
  nota,
  textoSinDatos,
  conIndicador = true,
  conSigno = false,
  vivo = false,
  escala,
}: {
  magnitud: MagnitudMedida;
  /** El rótulo; puede llevar la «?» de su término (`AyudaTermino`). */
  titulo: ReactNode;
  valor: number | null;
  unidad: string;
  decimales: number;
  consignas?: Consignas | null;
  tamano?: TamanoMedida;
  minigrafica?: ReactNode;
  /** Lo que se dice en lugar del estado si no hay con qué compararla. */
  nota?: string;
  textoSinDatos?: string;
  /** `false` quita el indicador aunque haya consignas (el valor y el estado bastan). */
  conIndicador?: boolean;
  /** Con «+» delante si es positivo (una diferencia). */
  conSigno?: boolean;
  /** Lectura en vivo: la cifra destella al cambiar (`ValorVivo`). */
  vivo?: boolean;
  /** La escala del indicador de franja, si no es la suya (la común de las cajas que se comparan). */
  escala?: EscalaFranja | null;
}) {
  const conConsigna = MAGNITUDES_CON_CONSIGNA.includes(magnitud);
  const m = magnitud as Magnitud;
  const leido = valor !== null && Number.isFinite(valor) ? valor : null;
  const estado = conConsigna ? estadoMedida(m, leido, consignas) : leido === null ? "sin datos" : null;
  const objetivo = conConsigna ? objetivoMedida(m, consignas) : null;
  const rotulo = typeof titulo === "string" ? titulo : String(magnitud);
  const indicador = conConsigna && conIndicador ? indicadorFranja(m, rotulo, leido, unidad, decimales, consignas, escala) : null;
  const textoEstado = estado === "sin datos" && textoSinDatos ? textoSinDatos : estado;
  return (
    <div className="medida" data-medida={magnitud} data-frente={estado ?? undefined} data-tamano={tamano}>
      <dt>{titulo}</dt>
      <dd>
        {vivo ? <ValorVivo valor={cifra(leido, decimales, conSigno)} /> : cifra(leido, decimales, conSigno)}
        <small> {unidad}</small>
      </dd>
      {estado ? (
        <dd className="medida-estado" data-frente-consigna data-estado={estado}>
          <span className="forma-estado" data-forma aria-hidden="true">
            {FORMA_ESTADO_MEDIDA[estado]}
          </span>
          {` ${textoEstado}`}
        </dd>
      ) : nota ? (
        <dd className="medida-estado" data-nota-medida>
          {nota}
        </dd>
      ) : null}
      {indicador ? (
        <dd className="medida-franja">
          <IndicadorFranja indicador={indicador} estado={estado} tamano={tamano} />
        </dd>
      ) : null}
      {objetivo ? (
        <dd className="medida-objetivo" data-objetivo-medida>
          {objetivo}
        </dd>
      ) : null}
      {minigrafica ? <dd className="medida-mini">{minigrafica}</dd> : null}
    </div>
  );
}

/**
 * El tiempo en consigna de una magnitud en un periodo («Histórico»): el porcentaje como cifra,
 * una barra que lo dibuja y, debajo, la media y los extremos. Misma tesela y color de magnitud
 * que `Medida`. Con `recortado` (la retención ya borró parte del periodo), «no disponible».
 */
export function MedidaPeriodo({
  magnitud,
  titulo,
  enConsignaPct,
  media,
  minimo,
  maximo,
  unidad,
  decimales,
  recortado = false,
}: {
  magnitud: Magnitud;
  titulo: string;
  enConsignaPct: number | null;
  media: number | null;
  minimo: number | null;
  maximo: number | null;
  unidad: string;
  decimales: number;
  recortado?: boolean;
}) {
  const n = (v: number | null, d: number) => (v === null ? "—" : v.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = recortado ? null : enConsignaPct;
  return (
    <div className="medida" data-medida={magnitud} data-tamano="normal" data-medida-periodo>
      <dt>{titulo}</dt>
      <dd>
        {pct === null ? (
          <span className="medida-periodo-nada">{recortado ? "no disponible" : "sin datos"}</span>
        ) : (
          <>
            {n(pct, 0)} <small>%</small>
          </>
        )}
      </dd>
      {pct !== null ? <dd className="medida-estado">del tiempo en consigna</dd> : null}
      {pct !== null ? (
        <dd className="medida-periodo-barra">
          <progress max={100} value={pct} aria-label={`${titulo}: ${n(pct, 0)} % del tiempo en consigna`} />
        </dd>
      ) : null}
      <dd className="medida-objetivo">
        media {n(media, decimales)} {unidad} ({n(minimo, decimales)}–{n(maximo, decimales)})
      </dd>
    </div>
  );
}
