"use client";

// «Luces a mano»: encender o apagar cualquier luz de la caja el tiempo que haga falta, para revisar el
// cultivo o fotografiarlo (`PUT /api/luces`, firmware 0.46.0). Al terminar, cada una vuelve sola a su
// horario. `LucesAMano` es la tarjeta de «Ahora», con todas; el menú de una luz (`MenuSalida`) lleva
// los mismos campos y botones para ella sola. Con varias luces la tarjeta va plegada, con su resumen, y se
// abre sola si hay alguna a mano; con una, sus botones están a la vista y el tiempo y el brillo, en
// «Opciones». La contraseña se pide al pulsar, si la web no la tiene (campo-clave-actualizacion.tsx). Estilos en estilos/componentes/manual.css; se enseña en
// el catálogo (/referencia/componentes).

import { useState, type InvalidEvent } from "react";
import { DURACIONES_LUZ, DURACION_LUZ_S, LUZ_A_MANO_BRILLO, TEXTOS_LUZ, resumenLucesAMano } from "@/lib/api-estacion/luces-a-mano";
import { MODOS_MANUAL, enMinuscula, type LuzAMano } from "@/lib/api-estacion/tipos";
import { cambiarLucesAMano, type EstadoAccionManual } from "../estaciones/[id]/acciones";
import { Boton, GrupoBotones } from "./boton";
import { Campo } from "./campo";
import { OtraClave, PedirClave } from "./campo-clave-actualizacion";
import { MensajeResultado } from "./compartidos";
import { Plegable } from "./plegable";
import { useAccionFormulario } from "./usar-accion-formulario";

/** Para encender otra con lo mismo no hay que volver a elegirlos. */
const CAMPOS = ["duracion_s", "brillo_pct"] as const;

/** Si el brillo cuenta en esas luces: en ninguna, en todas o solo en algunas (o no se sabe en cuáles). */
export function alcanceBrillo(regulables: readonly (boolean | undefined)[]): "ninguna" | "todas" | "algunas" {
  if (regulables.every((r) => r === false)) return "ninguna";
  return regulables.every((r) => r === true) ? "todas" : "algunas";
}

/** Un valor imposible dentro de un plegable cerrado: se abre, para que el navegador lo pueda señalar. */
const abrirSuPlegable = (e: InvalidEvent<HTMLInputElement>) => {
  const plegable = e.currentTarget.closest("details");
  if (plegable) plegable.open = true;
};

/** Cuánto tiempo y a qué brillo: los campos `duracion_s` y `brillo_pct`. Sin JavaScript vuelven con lo `elegido`. */
export function CamposLuzAMano({
  enviando,
  brillo,
  elegido,
}: {
  enviando: boolean;
  brillo: ReturnType<typeof alcanceBrillo>;
  elegido?: EstadoAccionManual["elegido"];
}) {
  return (
    <div className="luces-a-mano-campos">
      <Campo etiqueta="Durante">
        <select name="duracion_s" defaultValue={elegido?.duracion_s ?? DURACION_LUZ_S} disabled={enviando}>
          {DURACIONES_LUZ.map((d) => (
            <option key={d.s} value={d.s}>
              {d.texto}
            </option>
          ))}
        </select>
      </Campo>
      {brillo === "ninguna" ? null : (
        <Campo etiqueta="Brillo" unidad="%" ayuda={brillo === "algunas" ? "Solo en las que se regulan." : undefined}>
          <input
            name="brillo_pct"
            type="number"
            inputMode="numeric"
            min={LUZ_A_MANO_BRILLO[0]}
            max={LUZ_A_MANO_BRILLO[1]}
            step={1}
            defaultValue={elegido?.brillo_pct ?? 100}
            disabled={enviando}
            onInvalid={abrirSuPlegable}
          />
        </Campo>
      )}
    </div>
  );
}

/** Lo que dice el botón que repite una orden (`orden_luz`) con la contraseña ya escrita. */
export function textoOrdenLuz(valor: string, luces: readonly { id: string; nombre: string }[]): string {
  const [id, modo] = valor.split(":");
  const una = luces.find((l) => l.id === id);
  const cual = una ? enMinuscula(una.nombre) : "todas las luces";
  if (modo === "auto") return `Devolver ${cual} a su horario`;
  return `${modo === "encendido" ? "Encender" : "Apagar"} ${cual}`;
}

/** Los tres botones de una luz, con el modo en que está pulsado. */
export function BotonesLuz({ id, nombre, modo, enviando }: { id: string; nombre: string; modo: LuzAMano["modo"]; enviando: boolean }) {
  return (
    <GrupoBotones etiqueta={`${nombre} a mano`}>
      {MODOS_MANUAL.map((m) => (
        <Boton
          key={m}
          type="submit"
          name="orden_luz"
          value={`${id}:${m}`}
          variante="secundario"
          tamano="pequeno"
          aria-pressed={modo === m}
          disabled={enviando}
          data-opcion-luz={m}
        >
          {TEXTOS_LUZ[m]}
        </Boton>
      ))}
    </GrupoBotones>
  );
}

export interface LuzDelPanel extends LuzAMano {
  id: string;
  nombre: string;
  /** Qué hace ahora y por qué, en una frase. */
  ahora: string;
  /** Se regula por PWM. Falta si no se sabe. */
  regulable?: boolean;
}

export function LucesAMano({ estacionId, luces, tieneClave }: { estacionId: number; luces: readonly LuzDelPanel[]; tieneClave: boolean }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionManual>(cambiarLucesAMano, { conservar: CAMPOS });
  const algunaAMano = luces.some((l) => l.modo !== "auto");
  // Se abre sola al ponerse una a mano; cerrarla, solo la persona. Sin JavaScript, también tras un envío.
  const [abierta, setAbierta] = useState(algunaAMano || resultado !== null);
  const [habiaAMano, setHabiaAMano] = useState(algunaAMano);
  if (habiaAMano !== algunaAMano) {
    setHabiaAMano(algunaAMano);
    if (algunaAMano) setAbierta(true);
  }

  const resumen = resumenLucesAMano(luces);
  const pide = resultado?.pideClave;
  const pedir = pide ? <PedirClave pide={pide} orden={textoOrdenLuz(pide.valor, luces)} enviando={enviando} /> : null;
  const otraClave = tieneClave && !pide ? <OtraClave enviando={enviando} /> : null;
  const campos = <CamposLuzAMano enviando={enviando} brillo={alcanceBrillo(luces.map((l) => l.regulable))} elegido={resultado?.elegido} />;
  // Al pedir la contraseña basta el campo, que recibe el foco: no ha fallado nada.
  const mensaje = <MensajeResultado resultado={pide?.motivo === "falta" ? null : resultado} enviando={enviando} esperando={<p>Enviando…</p>} />;

  if (luces.length === 1) {
    const [luz] = luces;
    return (
      <form {...accion} className="pila hueco-3" data-formulario="luces-a-mano">
        <input type="hidden" name="estacion_id" value={estacionId} />
        {pedir}
        <div className="luz-a-mano-unica" data-luz-a-mano={luz.id} data-modo={luz.modo}>
          <div className="luces-a-mano-resumen">
            <h3>Luz a mano</h3>
            <span className="meta" data-resumen-luces>
              {resumen}
            </span>
          </div>
          <BotonesLuz id={luz.id} nombre={luz.nombre} modo={luz.modo} enviando={enviando} />
          <Plegable resumen="Opciones" className="luz-a-mano-opciones" data-opciones-luz>
            <div className="pila hueco-3">
              <p className="meta">Para revisar el cultivo o fotografiarlo. Al terminar el tiempo vuelve sola a su horario.</p>
              {luz.ahora ? (
                <p className="meta">
                  {luz.nombre}: {luz.ahora}
                </p>
              ) : null}
              {campos}
              {otraClave}
            </div>
          </Plegable>
        </div>
        {mensaje}
      </form>
    );
  }

  return (
    <form {...accion} className="pila hueco-3" data-formulario="luces-a-mano">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Plegable
        forma="titulo"
        abierto={abierta}
        onToggle={(e) => setAbierta(e.currentTarget.open)}
        data-plegable-luces
        resumen={
          <span className="luces-a-mano-resumen">
            <h3>Luces a mano</h3>
            <span className="meta" data-resumen-luces>
              {resumen}
            </span>
          </span>
        }
      >
        <div className="pila hueco-3">
          <p className="meta">Para revisar el cultivo o fotografiarlo. Al terminar el tiempo vuelven solas a su horario.</p>
          {pedir}
          {campos}
          <ul className="luces-a-mano lista-limpia">
            {luces.map((l) => (
              <li key={l.id} data-luz-a-mano={l.id} data-modo={l.modo}>
                <span>
                  <strong>{l.nombre}</strong>
                  <small className="ayuda">{l.ahora}</small>
                </span>
                <BotonesLuz id={l.id} nombre={l.nombre} modo={l.modo} enviando={enviando} />
              </li>
            ))}
            <li data-luz-a-mano="todas">
              <strong>Todas</strong>
              <GrupoBotones etiqueta="Todas las luces a mano">
                {MODOS_MANUAL.map((m) => (
                  <Boton key={m} type="submit" name="orden_luz" value={`todas:${m}`} variante="secundario" tamano="pequeno" disabled={enviando} data-opcion-luz={m}>
                    {TEXTOS_LUZ[m]}
                  </Boton>
                ))}
              </GrupoBotones>
            </li>
          </ul>
          {otraClave}
        </div>
      </Plegable>
      {mensaje}
    </form>
  );
}
