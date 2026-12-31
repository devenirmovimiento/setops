// Ciclo día y noche de una caja (src/lib/ciclo.ts): qué tramo está en vigor y hasta cuándo,
// los dos juegos de consignas (y, si el perfil lleva tramos de más y la caja los sigue, el día
// entero de un vistazo y un juego por tramo; si no los sigue, lo dice), si alguien las ha cambiado a mano (con el botón de volver ya)
// y quién lleva el horario: la placa (capacidad `ciclo`) o, con un firmware anterior, la web,
// con su límite. Lo usan el panel de la estación y «Cómo va»
// de un cultivo.

import { regula, sinVpd } from "@/lib/api-estacion/consignas";
import { AVISO_CICLO_EN_PLACA, AVISO_LIMITE_CICLO, avisoSinTramos, empiezaTramo, horaDe, nombreTramo, textoTramo, tramoEn, type EstadoCiclo } from "@/lib/ciclo";
import { textoHumedad, textosMaximo, type ConsignasPerfil } from "@/lib/consignas-formulario";
import { duracion } from "@/lib/duracion";
import { textoHora } from "@/lib/perfiles";
import { PIEZAS_COMPLETAS, type PiezasCaja } from "@/lib/piezas-caja";
import { conTramosDeMas, idDeExtra } from "@/lib/tramos";
import { partesLocales } from "@/lib/zona-horaria";
import { TramosDia } from "./tramos-dia";
import { volverAlCicloAhora } from "../estaciones/[id]/acciones";
import { Boton } from "@/app/componentes/boton";
import { Chip } from "@/app/componentes/chip";
import { Tarjeta } from "./tarjeta";
import { Aviso } from "./aviso";

const n = (v: number) => String(v).replace(".", ",");

function Juego({ titulo, desde, consignas, vigente, piezas }: { titulo: string; desde: number; consignas: ConsignasPerfil; vigente: boolean; piezas: PiezasCaja }) {
  return (
    <div className={vigente ? "juego-ciclo vigente" : "juego-ciclo"} data-juego={titulo.toLowerCase()}>
      <h3>
        {titulo} <span className="meta">desde las {textoHora(desde)}</span>
        {vigente ? <span className="solo-lector"> (en vigor)</span> : null}
      </h3>
      <p className="meta">{textoConsignas(consignas, piezas)}</p>
    </div>
  );
}

/**
 * Los valores de un juego de consignas en una línea: «HR 90 ± 4 % · CO₂ máx. 900 ppm · 22 ± 1,5 °C
 * · renovación 1 min cada 15 min»; por VPD, «VPD 0,8 kPa (HR 75 % de reserva)» (`textoHumedad`).
 * Lo usan los dos juegos del ciclo y la página «Perfiles». Con `piezas`, sin lo que esa caja no lleva: el CO₂ sin su sensor y la renovación sin ventilador.
 */
export function textoConsignas(consignas: ConsignasPerfil, piezas: PiezasCaja = PIEZAS_COMPLETAS): string {
  return [
    textoHumedad(consignas),
    ...textosMaximo(consignas, "humedad"),
    ...(piezas.co2 ? [regula(consignas, "co2") ? `CO₂ máx. ${n(consignas.co2.maximo_ppm)} ppm` : "CO₂ sin límite"] : []),
    regula(consignas, "temperatura")
      ? `${n(consignas.temperatura.objetivo_c)} ± ${n(consignas.temperatura.banda_c)} °C`
      : "temperatura sin regular",
    ...textosMaximo(consignas, "temperatura"),
    ...(piezas.ventilador
      ? [
          regula(consignas, "renovacion")
            ? `renovación ${duracion(consignas.renovacion.duracion_s)} cada ${duracion(consignas.renovacion.periodo_s)}`
            : "sin renovación periódica",
        ]
      : []),
  ].join(" · ");
}

export function CicloDiaNoche({
  ciclo,
  zona,
  conPerfil = true,
  piezas = PIEZAS_COMPLETAS,
  conVpd = true,
  ahora_s,
}: {
  ciclo: EstadoCiclo;
  zona: string;
  /** El instante que se enseña, para marcar la hora en la vista del día (solo con más de dos tramos). */
  ahora_s?: number;
  /** Decir de qué perfil y cultivo es (en la página del propio cultivo sobra el cultivo). */
  conPerfil?: boolean;
  /** Qué lleva la caja: las consignas de lo que no lleva no salen. */
  piezas?: PiezasCaja;
  /** La caja regula por VPD (capacidad `humedad_vpd`); si no, un perfil por VPD va por su humedad. */
  conVpd?: boolean;
}) {
  const { perfil, tramo } = ciclo;
  const enCaja = (c: ConsignasPerfil) => (conVpd ? c : sinVpd(c));
  const siguiente = empiezaTramo(tramoEn(perfil.noche, tramo.fin, zona).tramo);
  // Más de dos tramos: el día entero de un vistazo y un juego por tramo. Con día y noche, como siempre.
  const deMas = conTramosDeMas(perfil.noche) ? (perfil.noche.tramos ?? []) : [];
  const ahora = ahora_s === undefined ? null : partesLocales(ahora_s, zona);
  const sinAplicar = avisoSinTramos(ciclo.tramos_sin_aplicar ?? 0);
  return (
    <Tarjeta className="ciclo-dia-noche" data-ciclo={tramo.tramo} data-manual={ciclo.manual ? "si" : undefined}>
      <p className="ciclo-tramo">
        <Chip tono={ciclo.manual ? "aviso" : "neutro"} data-tramo>
          {textoTramo(tramo, zona)}
        </Chip>{" "}
        {conPerfil ? (
          <span className="meta">
            Ciclo día y noche del perfil «{perfil.nombre}» de «{ciclo.cultivo_nombre}».
          </span>
        ) : (
          <span className="meta">Ciclo día y noche del perfil «{perfil.nombre}».</span>
        )}
      </p>
      {ciclo.manual ? (
        <Aviso
          tono="aviso"
          enLinea
          data-ciclo-manual
          acciones={
            <form action={volverAlCicloAhora}>
              <input type="hidden" name="estacion_id" value={ciclo.estacion_id} />
              <Boton type="submit" variante="secundario">
                Volver al ciclo ya
              </Boton>
            </form>
          }
        >
          <p>
            Consignas cambiadas a mano: el ciclo no las toca hasta las {horaDe(tramo.fin, zona)}, cuando {siguiente}.
          </p>
        </Aviso>
      ) : ciclo.fallo ? (
        <p className="error" data-ciclo-fallo>
          No se ha podido aplicar este tramo: {ciclo.fallo}. Se vuelve a intentar a las {horaDe(tramo.fin, zona)}.
        </p>
      ) : !ciclo.aplicado ? (
        <p className="meta" data-ciclo-pendiente>
          Pendiente de aplicar: la web lo pone en la próxima vuelta (una por minuto) si la caja responde y no está en
          pausa ni fuera de servicio.
        </p>
      ) : null}
      {deMas.length > 0 ? <TramosDia horas={perfil.noche} vigente={tramo.tramo} ahora_min={ahora ? ahora.hora * 60 + ahora.minuto : null} /> : null}
      <div className="juegos-ciclo">
        <Juego titulo="Día" desde={perfil.noche.dia_desde_min} consignas={enCaja(perfil.consignas)} vigente={tramo.tramo === "dia"} piezas={piezas} />
        <Juego titulo="Noche" desde={perfil.noche.noche_desde_min} consignas={enCaja(perfil.noche.consignas)} vigente={tramo.tramo === "noche"} piezas={piezas} />
        {deMas.map((t) => (
          <Juego
            key={t.desde_min}
            titulo={nombreTramo(idDeExtra(t.desde_min))}
            desde={t.desde_min}
            consignas={enCaja(t.consignas)}
            vigente={tramo.tramo === idDeExtra(t.desde_min)}
            piezas={piezas}
          />
        ))}
      </div>
      {sinAplicar ? (
        <Aviso tono="aviso" enLinea data-ciclo-sin-tramos>
          <p>{sinAplicar}</p>
        </Aviso>
      ) : null}
      <p className="meta" data-aviso-ciclo>
        {ciclo.en_placa ? AVISO_CICLO_EN_PLACA : AVISO_LIMITE_CICLO}
      </p>
    </Tarjeta>
  );
}
