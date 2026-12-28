// `EsquemaCaja`: la caja dibujada (interfaz 3.3). La estación vista de frente, con cada salida
// montada en su sitio (los atomizadores sobre el agua del depósito, el ventilador en la pared,
// la luz en el techo…), sus sensores y el depósito, generada de su composición
// (src/lib/esquema-caja.ts). En vivo («Ahora»), cada pieza se ilumina o se anima según su
// estado real (con su forma, ● ○ ‖ ◆, para leerlo sin color) y dice su motivo al tocarla,
// pasar por encima o enfocarla con el teclado; en estático («Placa y composición»), solo lo
// montado. Con `menus`, cada pieza es además el botón de su menú (`MenuSalida`, variante
// `pieza`: un `foreignObject` sobre su círculo): al tocarla se despliegan su modo manual y sus
// pruebas. Todo lo que dice el dibujo está también en texto: el pie (qué salidas hay, sensores
// y depósito) y, al lado, la lista de salidas (`EstadoActuador`). Sin JavaScript: es SVG
// pintado en el servidor y el motivo sale con CSS. En estrecho (el móvil), los rótulos no
// encogen con el dibujo (miden 12 px de pantalla, con `--unidades-por-px`). En estrecho y en
// cualquier pantalla táctil (una tablet), con `menus`, las piezas dejan de ser botones: no caben
// 44 px por pieza sin pisar la vecina, y la pista remite a la lista de salidas. Estilos en estilos/componentes/actuadores.css.

import { useId, type CSSProperties } from "react";
import {
  ALTO_ESQUEMA,
  ANCHO_ESQUEMA,
  CAJA,
  DEPOSITO,
  FRANJA_MOTIVO_Y,
  SUSTRATO,
  type EsquemaCaja as DatosEsquema,
  type PiezaEsquema,
} from "@/lib/esquema-caja";
import { FORMA_ESTADO_SALIDA } from "@/lib/explicacion";
import { TRAZOS_SALIDA, type MenuDeSalida } from "./estado-actuador";
import { MenuSalida } from "./menu-salida";

/** Radio del círculo de cada pieza. */
const R = 15;
/** Lo que se toca para abrir el menú de una pieza: su círculo y su rótulo (con ratón: en táctil no se toca). */
const ZONA = 58;
/** Tamaños de letra, en unidades del viewBox (se escalan con la figura): rótulos y franja del motivo. */
const ROTULO = 10;
const FRANJA = 12;

function Pieza({ p, enVivo, menu }: { p: PiezaEsquema; enVivo: boolean; menu: MenuDeSalida | null }) {
  // Con menú, lo que se enfoca y se lee es su botón (dentro de la pieza, para que el motivo
  // siga saliendo al pasar por encima); sin él, la pieza entera.
  const conMenu = enVivo && menu !== null;
  return (
    <g
      className="pieza-caja"
      transform={`translate(${p.x} ${p.y})`}
      data-pieza={p.id}
      data-clase={p.clase}
      data-luz={p.tipoLuz ?? undefined}
      data-estado-salida={p.estado ?? undefined}
      data-tono={p.tono ?? undefined}
      data-con-menu={conMenu ? "" : undefined}
      role={conMenu ? undefined : "img"}
      aria-label={conMenu ? undefined : p.texto}
      tabIndex={enVivo && !conMenu ? 0 : undefined}
    >
      <title>{p.texto}</title>
      {/* Lo que hace cuando está encendida: la niebla del atomizador, el haz de la luz. */}
      {p.clase === "atomizador" ? (
        <g className="pieza-niebla" aria-hidden="true">
          <circle cx="-6" cy="-22" r="3.5" />
          <circle cx="1" cy="-27" r="4.5" />
          <circle cx="7" cy="-21" r="3" />
        </g>
      ) : null}
      {p.clase === "luz" ? <path className="pieza-haz" data-haz d={`M-9 ${R - 2}L-34 120H34L9 ${R - 2}z`} aria-hidden="true" /> : null}
      <circle className="pieza-fondo" r={R} />
      <g className="pieza-giro">
        <g
          transform="translate(-10 -10)"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {TRAZOS_SALIDA[p.clase]}
        </g>
      </g>
      {p.estado ? (
        <text className="pieza-forma" x={R - 2} y={-R + 4} fontSize="10" textAnchor="middle" aria-hidden="true">
          {FORMA_ESTADO_SALIDA[p.estado]}
        </text>
      ) : null}
      <text className="pieza-rotulo" data-rotulo-pieza={p.rotuloArriba ? "arriba" : "abajo"} y={p.rotuloArriba ? -R - 9 : R + 12} fontSize={ROTULO} textAnchor="middle" aria-hidden="true">
        {p.rotulo}
      </text>
      {conMenu ? (
        <foreignObject className="pieza-menu" data-pieza-menu x={-ZONA / 2} y={-R - 8} width={ZONA} height={ZONA}>
          <MenuSalida
            estacionId={menu.estacionId}
            nombre={p.nombre}
            opciones={menu.opciones}
            tieneClave={menu.tieneClave}
            ahora={[p.estado, p.motivo].filter(Boolean).join(" · ") || undefined}
            variante="pieza"
          />
        </foreignObject>
      ) : null}
      {/* El motivo, en la franja de abajo del dibujo: solo se ve con la pieza enfocada o bajo el puntero. */}
      {enVivo ? (
        <text
          className="pieza-motivo"
          data-motivo-pieza
          x={ANCHO_ESQUEMA / 2 - p.x}
          y={FRANJA_MOTIVO_Y - p.y}
          fontSize={FRANJA}
          textAnchor="middle"
          aria-hidden="true"
        >
          {p.texto}
        </text>
      ) : null}
    </g>
  );
}

export function EsquemaCaja({
  esquema,
  className,
  menus,
}: {
  esquema: DatosEsquema;
  className?: string;
  /** El menú de cada salida (solo en vivo): al tocar su pieza se despliega. */
  menus?: (id: string) => MenuDeSalida | null;
}) {
  const id = useId();
  const { enVivo, deposito } = esquema;
  const bomba = esquema.piezas.find((p) => p.clase === "bomba");
  const riego = esquema.piezas.find((p) => p.clase === "riego");
  const secado = esquema.piezas.find((p) => p.clase === "secado");
  const frio = esquema.piezas.find((p) => p.clase === "frio");
  const co2 = esquema.piezas.find((p) => p.clase === "co2");
  const titulo = `${esquema.resumen}.`;
  const conMenus = enVivo && menus !== undefined && esquema.piezas.length > 0;
  return (
    <figure
      className={["esquema-caja", className].filter(Boolean).join(" ")}
      data-esquema-caja={enVivo ? "vivo" : "estatico"}
      data-piezas={esquema.piezas.length}
      data-con-menus={conMenus ? "" : undefined}
    >
      <svg
        viewBox={`0 0 ${ANCHO_ESQUEMA} ${ALTO_ESQUEMA}`}
        // El ancho del viewBox, para que la letra de los rótulos no encoja con el dibujo en estrecho (actuadores.css).
        style={{ "--ancho-vb": ANCHO_ESQUEMA } as CSSProperties}
        role={enVivo ? "group" : "img"}
        aria-labelledby={`${id}-titulo`}
        aria-describedby={`${id}-pie`}
      >
        <title id={`${id}-titulo`}>{titulo}</title>
        <g aria-hidden="true">
          {/* La cámara, con su tapa. */}
          <rect className="caja-camara" x={CAJA.x} y={CAJA.y} width={CAJA.ancho} height={CAJA.alto} rx="10" />
          <path className="caja-tapa" d={`M${CAJA.x - 6} ${CAJA.y}H${CAJA.x + CAJA.ancho + 6}`} />
          {/* El bloque de sustrato del cultivo. */}
          <rect className="caja-sustrato" x={SUSTRATO.x} y={SUSTRATO.y} width={SUSTRATO.ancho} height={SUSTRATO.alto} rx="6" />
          {bomba ? (
            <path
              className="caja-tubo"
              data-tubo
              d={`M${bomba.x + R} ${bomba.y}H${CAJA.x - 4}V${DEPOSITO.y + 6}H${DEPOSITO.x + 10}`}
            />
          ) : null}
          {secado ? <path className="caja-tubo" data-tubo-secado d={`M${secado.x + R} ${secado.y}H${CAJA.x + 6}`} /> : null}
          {frio ? <path className="caja-tubo" data-tubo-frio d={`M${frio.x - R} ${frio.y}H${CAJA.x + CAJA.ancho - 6}`} /> : null}
          {co2 ? <path className="caja-tubo" data-tubo-co2 d={`M${co2.x - R} ${co2.y}H${CAJA.x + CAJA.ancho - 6}`} /> : null}
          {riego ? <path className="caja-tubo" data-tubo-riego d={`M${riego.x + R} ${riego.y}H${SUSTRATO.x}`} /> : null}
        </g>
        {deposito ? (
          <g
            className="caja-deposito"
            data-deposito={deposito.conFlotador ? (deposito.agua === true ? "agua" : deposito.agua === false ? "sin-agua" : "sin-lectura") : "sin-flotador"}
            aria-hidden="true"
          >
            <rect className="deposito-vaso" x={DEPOSITO.x} y={DEPOSITO.y} width={DEPOSITO.ancho} height={DEPOSITO.alto} rx="4" />
            {deposito.agua !== false ? (
              <rect className="deposito-agua" x={DEPOSITO.x + 2} y={DEPOSITO.y + 10} width={DEPOSITO.ancho - 4} height={DEPOSITO.alto - 12} rx="3" />
            ) : null}
            {deposito.conFlotador ? (
              <g className="deposito-flotador">
                <path d={`M${DEPOSITO.x + DEPOSITO.ancho - 14} ${DEPOSITO.y - 6}V${DEPOSITO.y + (deposito.agua === false ? 28 : 12)}`} />
                <circle cx={DEPOSITO.x + DEPOSITO.ancho - 14} cy={DEPOSITO.y + (deposito.agua === false ? 28 : 12)} r="3.5" />
              </g>
            ) : null}
            <text className="deposito-rotulo" data-rotulo-deposito x={DEPOSITO.x + DEPOSITO.ancho / 2} y={DEPOSITO.y + DEPOSITO.alto - 6} fontSize={ROTULO} textAnchor="middle">
              {deposito.agua === false ? "Depósito · sin agua" : "Depósito"}
            </text>
          </g>
        ) : null}
        {esquema.sensores.map((s) => (
          <g
            key={s.id}
            className="sensor-caja"
            transform={`translate(${s.x} ${s.y})`}
            data-sensor={s.id}
            data-responde={s.responde === null ? undefined : String(s.responde)}
            aria-hidden="true"
          >
            <title>{s.texto}</title>
            {s.id === "sustrato" ? (
              <path className="sensor-sonda" d="M0 -26V6" />
            ) : (
              <rect className="sensor-chip" x="-11" y="-8" width="22" height="16" rx="3" />
            )}
            {s.id === "sustrato" ? <circle className="sensor-chip" cy="6" r="3.5" /> : null}
            <text className="sensor-rotulo" fontSize={ROTULO} x={s.id === "sustrato" ? 0 : 16} y={s.id === "sustrato" ? 20 : 4} textAnchor={s.id === "sustrato" ? "middle" : "start"}>
              {s.id === "sustrato" ? "Sonda" : s.nombre}
              {s.responde === false ? " ✕" : ""}
            </text>
          </g>
        ))}
        {esquema.piezas.map((p) => (
          <Pieza key={p.id} p={p} enVivo={enVivo} menu={menus?.(p.id) ?? null} />
        ))}
        {enVivo && esquema.piezas.length > 0 ? (
          <text className="esquema-caja-pista" data-pista-esquema="dibujo" x={ANCHO_ESQUEMA / 2} y={FRANJA_MOTIVO_Y} fontSize={FRANJA} textAnchor="middle" aria-hidden="true">
            {menus ? "Toca una pieza para encenderla, apagarla o probarla" : "Toca o enfoca una pieza para ver por qué está así"}
          </text>
        ) : null}
        {/* En estrecho o en una pantalla táctil las piezas quedan demasiado juntas para tocarlas
            una a una (los tres atomizadores, a 30-50 px): el dibujo deja de ser tocable y remite a la lista,
            que abre el mismo menú. Se elige con CSS, así que vale sin JavaScript. */}
        {conMenus ? (
          <text
            className="esquema-caja-pista esquema-caja-pista-lista"
            data-pista-esquema="lista"
            x={ANCHO_ESQUEMA / 2}
            y={FRANJA_MOTIVO_Y}
            fontSize={FRANJA}
            textAnchor="middle"
            aria-hidden="true"
          >
            Toca una salida en la lista<tspan className="pista-lista-abajo"> de abajo</tspan>
          </text>
        ) : null}
      </svg>
      <figcaption className="meta" id={`${id}-pie`} data-pie-esquema>
        {titulo} {esquema.textoSensores}
      </figcaption>
    </figure>
  );
}
