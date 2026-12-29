// `Medida`: la única tesela de una lectura en vivo (la tarjeta de una caja, «Ahora» de la
// estación, el cultivo, la vista de pared). El valor grande con su unidad y el color de su
// magnitud, su estado frente a la consigna en palabra y forma, el indicador de franja (el
// valor dentro de su banda, con objetivo y límites) y, si se pasa, la minigráfica de 24 h.
// Va siempre dentro de un `GrupoMedidas` (un `<dl>`): cada medida es su `<div>` de `<dt>` y
// `<dd>`. La lógica (estado, escala, texto alternativo) está en src/lib/medida.ts.

import type { CSSProperties, ReactNode } from "react";
import type { Consignas } from "@/lib/api-estacion/tipos";
import {
  diferenciaConsigna,
  FORMA_DIFERENCIA,
  textoDiferenciaConsigna,
  FORMA_ESTADO_MEDIDA,
  FORMA_TENDENCIA,
  estadoMedida,
  indicadorFranja,
  type EscalaFranja,
  type EstadoMedida,
  type Tendencia,
} from "@/lib/medida";
import { esClaveRegulada } from "@/lib/magnitudes";
import { objetivoMedida, type Magnitud } from "@/lib/portada";
import { ValorVivo } from "./valor-vivo";
import { BarraProgreso } from "./barra-progreso";

/** `compacta` en la tarjeta de una caja, `normal` en la estación y `enorme` en la pared. */
export type TamanoMedida = "compacta" | "normal" | "enorme";

/** Las magnitudes con color propio (`--serie-*`); las demás van en tinta. */
export type MagnitudMedida = Magnitud | "vpd" | (string & {});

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
    ...(indicador.maximo !== null ? { "--tope": indicador.maximo } : {}),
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
        {indicador.maximo !== null ? <span className="franja-maximo" data-maximo-ventila /> : null}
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
 * Hacia dónde va la medida, junto a su estado: flecha y palabra («↗ sube»), nunca solo
 * color. En `compacta` (tres teselas en una tarjeta) la palabra queda para lectores y la
 * flecha basta, para que la tesela no gane una línea. El ritmo por hora va en el `title` y
 * en el texto para lectores.
 */
function TendenciaMedida({
  tendencia,
  unidad,
  decimales,
  soloFlecha,
}: {
  tendencia: Tendencia;
  unidad: string;
  decimales: number;
  soloFlecha: boolean;
}) {
  const redondeado = Number(tendencia.porHora.toFixed(decimales));
  const ritmo = `${cifra(redondeado === 0 ? 0 : redondeado, decimales, true)} ${unidad} por hora`;
  return (
    <span className="medida-tendencia" data-tendencia={tendencia.sentido} title={ritmo}>
      <span className="solo-lector">, </span>
      <span className="forma-estado" data-forma aria-hidden="true">
        {FORMA_TENDENCIA[tendencia.sentido]}
      </span>
      {soloFlecha ? <span className="solo-lector">{` ${tendencia.sentido}`}</span> : ` ${tendencia.sentido}`}
      <span className="solo-lector"> ({ritmo})</span>
    </span>
  );
}

/**
 * Una medida en vivo. Con `consignas` (y si la magnitud tiene consigna: humedad, CO₂ o
 * temperatura), su estado, el indicador de franja y su objetivo; sin ellas (no leídas, o la
 * caja fuera de servicio), solo el valor y, si se pasa, una `nota` («fuera de servicio»).
 * Sin lectura, el estado es «sin datos» (o `textoSinDatos`, «sonda sin lectura»). Con
 * `tendencia` (y lectura), junto al estado, hacia dónde va («↗ sube», «↘ baja», «→ estable»).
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
  tendencia,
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
  /** Hacia dónde va, comparada con media hora antes (`tendencia` de src/lib/medida.ts); sin ella, nada. */
  tendencia?: Tendencia | null;
}) {
  const conConsigna = esClaveRegulada(magnitud);
  const m = magnitud as Magnitud;
  const leido = valor !== null && Number.isFinite(valor) ? valor : null;
  const estado = conConsigna ? estadoMedida(m, leido, consignas) : leido === null ? "sin datos" : null;
  const objetivo = conConsigna ? objetivoMedida(m, consignas) : null;
  const rotulo = typeof titulo === "string" ? titulo : String(magnitud);
  const indicador = conConsigna && conIndicador ? indicadorFranja(m, rotulo, leido, unidad, decimales, consignas, escala) : null;
  const textoEstado = estado === "sin datos" && textoSinDatos ? textoSinDatos : estado;
  const flecha = tendencia && leido !== null ? <TendenciaMedida tendencia={tendencia} unidad={unidad} decimales={decimales} soloFlecha={tamano === "compacta"} /> : null;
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
          {flecha}
        </dd>
      ) : nota ? (
        <dd className="medida-estado" data-nota-medida>
          {nota}
          {flecha}
        </dd>
      ) : flecha && !objetivo ? (
        <dd className="medida-estado">{flecha}</dd>
      ) : null}
      {indicador ? (
        <dd className="medida-franja">
          <IndicadorFranja indicador={indicador} estado={estado} tamano={tamano} />
        </dd>
      ) : null}
      {objetivo ? (
        <dd className="medida-objetivo" data-objetivo-medida>
          {objetivo}
          {/* Sin estado (un CO₂ sin límite), la flecha va aquí: nunca sola en su renglón. */}
          {!estado && !nota ? flecha : null}
        </dd>
      ) : null}
      {minigrafica ? <dd className="medida-mini">{minigrafica}</dd> : null}
    </div>
  );
}

/**
 * Una medida en una fila (la vista compacta de las cajas, `cajas-compactas.tsx`): la cifra con
 * su unidad, hacia dónde va (solo la flecha; la palabra, para lectores) y debajo el mismo
 * indicador de franja que la tesela. Fuera de consigna, la forma (▼ ▲) delante de la cifra y
 * su color de aviso; el texto entero («Humedad: 85,4 %, por debajo…») lo lleva el indicador.
 * Sin tesela, sin rótulo (lo pone la columna) y sin objetivo: una línea y media por caja. Con
 * `conFranja={false}` (la tira del inicio en el móvil), solo la cifra, y el nombre de la
 * magnitud y su estado van en texto para el lector.
 */
export function MedidaFila({
  magnitud,
  titulo,
  valor,
  unidad,
  decimales,
  consignas,
  tendencia,
  vivo = false,
  conFranja = true,
}: {
  magnitud: Magnitud;
  /** El nombre de la magnitud, para el texto del indicador. */
  titulo: string;
  valor: number | null;
  unidad: string;
  decimales: number;
  consignas?: Consignas | null;
  tendencia?: Tendencia | null;
  vivo?: boolean;
  conFranja?: boolean;
}) {
  const leido = valor !== null && Number.isFinite(valor) ? valor : null;
  const estado = estadoMedida(magnitud, leido, consignas);
  const indicador = conFranja ? indicadorFranja(magnitud, titulo, leido, unidad, decimales, consignas) : null;
  const fuera = estado === "por debajo" || estado === "por encima";
  return (
    <div className="medida-fila" data-medida-fila={magnitud} data-frente={estado ?? undefined}>
      {conFranja ? null : <span className="solo-lector">{titulo}: </span>}
      <span className="medida-fila-valor">
        {fuera ? (
          <span className="forma-estado" data-forma aria-hidden="true">
            {FORMA_ESTADO_MEDIDA[estado]}
          </span>
        ) : null}
        {vivo ? <ValorVivo valor={cifra(leido, decimales)} /> : cifra(leido, decimales)}
        <small> {unidad}</small>
        {tendencia && leido !== null ? <TendenciaMedida tendencia={tendencia} unidad={unidad} decimales={decimales} soloFlecha /> : null}
      </span>
      {indicador ? <IndicadorFranja indicador={indicador} estado={estado} tamano="compacta" /> : leido === null ? <span className="solo-lector">sin datos</span> : null}
      {!conFranja && fuera ? <span className="solo-lector">, {estado}</span> : null}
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
  anteriorPct,
  periodoAnterior,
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
  /**
   * El tiempo en consigna del periodo anterior de la misma duración; con `periodoAnterior`
   * («las 24 h anteriores»), debajo de la cifra se dice la diferencia. Sin él, nada.
   */
  anteriorPct?: number | null;
  periodoAnterior?: string;
}) {
  const n = (v: number | null, d: number) => (v === null ? "—" : v.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = recortado ? null : enConsignaPct;
  const dif = periodoAnterior ? diferenciaConsigna(pct, anteriorPct) : null;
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
      {dif && periodoAnterior ? (
        <dd className="medida-periodo-cambio" data-cambio-consigna={dif.sentido}>
          <span className="forma-estado" data-forma aria-hidden="true">
            {FORMA_DIFERENCIA[dif.sentido]}
          </span>
          {` ${textoDiferenciaConsigna(dif, periodoAnterior)}`}
        </dd>
      ) : null}
      {pct !== null ? (
        <dd className="medida-periodo-barra">
          <BarraProgreso porcentaje={pct} etiqueta={`${titulo}: tiempo en consigna`} textoValor={`${n(pct, 0)} %`} tono="magnitud" sinTexto />
        </dd>
      ) : null}
      <dd className="medida-objetivo">
        media {n(media, decimales)} {unidad} ({n(minimo, decimales)}–{n(maximo, decimales)})
      </dd>
    </div>
  );
}
