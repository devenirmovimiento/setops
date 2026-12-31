// Aclimatación de una caja (src/lib/aclimatacion.ts): por qué día va, las consignas de hoy y las
// del final, cuándo es el paso siguiente, si alguien las ha cambiado a mano (con el botón de
// volver ya) y los botones de saltar al final y de parar. Lo usan el panel de la estación y
// «Cómo va» de un cultivo. Sin JavaScript: todo son formularios con su acción de servidor.

import { momento, textoValores, type EstadoAclimatacion } from "@/lib/aclimatacion";
import { AYUDA_WEB_PARADA, textoPaso, textoPlan } from "@/lib/aclimatacion-pasos";
import { sinVpd } from "@/lib/api-estacion/consignas";
import { deTramo, horaDe } from "@/lib/ciclo";
import type { ConsignasPerfil } from "@/lib/consignas-formulario";
import { idDeExtra } from "@/lib/tramos";
import { extrasDePerfil } from "@/lib/umbral-riego";
import { pararAclimatacionAhora, saltarAclimatacion, volverALaAclimatacionAhora } from "../estaciones/[id]/acciones";
import { Aviso } from "./aviso";
import { Boton } from "./boton";
import { Chip } from "./chip";
import { Tarjeta } from "./tarjeta";

function Juego({ titulo, consignas, luces, vigente }: { titulo: string; consignas: ConsignasPerfil; luces: string; vigente: boolean }) {
  return (
    <div className={vigente ? "juego-ciclo vigente" : "juego-ciclo"} data-juego={titulo.toLowerCase()}>
      <h3>
        {titulo}
        {vigente ? <span className="solo-lector"> (en vigor)</span> : null}
      </h3>
      <p className="meta">
        {textoValores(consignas)}
        {luces ? ` · ${luces}` : ""}
      </p>
    </div>
  );
}

export function Aclimatacion({
  aclimatacion: a,
  zona,
  ahora_s,
  conCultivo = true,
  conVpd = true,
}: {
  aclimatacion: EstadoAclimatacion;
  zona: string;
  ahora_s: number;
  /** Decir de qué cultivo es (en la página del propio cultivo sobra). */
  conCultivo?: boolean;
  /** La caja regula por VPD (capacidad `humedad_vpd`); si no, un perfil por VPD va por su humedad. */
  conVpd?: boolean;
}) {
  const enCaja = (c: ConsignasPerfil) => (conVpd ? c : sinVpd(c));
  const vigente = a.tramo?.tramo ?? "dia";
  // Los tramos de más que sigue la caja (los del paso de hoy), con lo que tendrán al final.
  const deMas = (a.hoy.noche?.tramos ?? []).map((t) => ({
    id: idDeExtra(t.desde_min),
    hoy: t.consignas,
    final: a.perfil.noche?.tramos?.find((f) => f.desde_min === t.desde_min)?.consignas ?? t.consignas,
  }));
  const suelta = a.cultivo_id === null;
  const conNoche = a.tramo !== null && a.hoy.noche !== null && a.perfil.noche !== null;
  const luces = (p: EstadoAclimatacion["hoy"]) => extrasDePerfil({ luz_brillo_pct: p.luz_brillo_pct, luces: p.luces });
  const siguiente = a.siguiente_s === null ? null : momento(a.siguiente_s, ahora_s, zona);
  const oculto = <input type="hidden" name="estacion_id" value={a.estacion_id} />;
  return (
    <Tarjeta className="ciclo-dia-noche" data-aclimatacion data-paso={a.paso} data-manual={a.manual ? "si" : undefined}>
      <p className="ciclo-tramo">
        <Chip tono={a.manual || a.fallo ? "aviso" : "neutro"} data-aclimatando>
          Aclimatando: {textoPaso(a.plan, a.paso)}
        </Chip>{" "}
        <span className="meta">
          {suelta
            ? "Hacia las consignas elegidas en «Cambiar consignas»"
            : `${a.origen_nombre ? `De «${a.origen_nombre}» al` : "Hacia el"} perfil «${a.perfil.nombre}»`}
          {conCultivo && !suelta ? ` de «${a.cultivo_nombre}»` : ""}, {textoPlan(a.plan)}.{" "}
          {a.saltando
            ? "Pedido saltar al final: se pone en la próxima vuelta."
            : siguiente
              ? `Paso siguiente, ${siguiente}; ${suelta ? "las del final" : "el perfil entero"}, ${momento(a.final_s, ahora_s, zona)}.`
              : "Es el último paso."}
        </span>
      </p>
      {a.manual ? (
        <Aviso
          tono="aviso"
          enLinea
          data-aclimatacion-manual
          acciones={
            <form action={volverALaAclimatacionAhora}>
              {oculto}
              <Boton type="submit" variante="secundario">
                Volver a la aclimatación ya
              </Boton>
            </form>
          }
        >
          <p>
            Consignas cambiadas a mano: la aclimatación no las toca hasta{" "}
            {a.tramo && !a.en_placa ? `las ${horaDe(a.tramo.fin, zona)}${siguiente ? ` o el paso siguiente (${siguiente})` : ""}` : siguiente ? `el paso siguiente (${siguiente})` : "que acabe"}.
          </p>
        </Aviso>
      ) : a.fallo ? (
        <p className="error" data-aclimatacion-fallo>
          No se ha podido poner este paso: {a.fallo}. La caja sigue con las consignas que tenía{siguiente ? ` hasta el paso siguiente (${siguiente})` : ""}.
        </p>
      ) : !a.aplicado ? (
        <p className="meta" data-aclimatacion-pendiente>
          Pendiente de poner: la web lo hace en la próxima vuelta (una por minuto) si la caja responde y no está en pausa
          ni fuera de servicio.
        </p>
      ) : null}
      <div className="juegos-ciclo">
        {conNoche ? (
          <>
            <Juego titulo="Hoy, de día" consignas={enCaja(a.hoy.consignas)} luces={luces(a.hoy)} vigente={vigente === "dia"} />
            <Juego titulo="Hoy, de noche" consignas={enCaja(a.hoy.noche!.consignas)} luces="" vigente={vigente === "noche"} />
            {deMas.map((t) => (
              <Juego key={`hoy-${t.id}`} titulo={`Hoy, ${deTramo(t.id)}`} consignas={enCaja(t.hoy)} luces="" vigente={vigente === t.id} />
            ))}
            <Juego titulo="Al final, de día" consignas={enCaja(a.perfil.consignas)} luces={luces(a.perfil)} vigente={false} />
            <Juego titulo="Al final, de noche" consignas={enCaja(a.perfil.noche!.consignas)} luces="" vigente={false} />
            {deMas.map((t) => (
              <Juego key={`final-${t.id}`} titulo={`Al final, ${deTramo(t.id)}`} consignas={enCaja(t.final)} luces="" vigente={false} />
            ))}
          </>
        ) : (
          <>
            <Juego titulo="Hoy" consignas={enCaja(a.hoy.consignas)} luces={luces(a.hoy)} vigente />
            <Juego titulo="Al final" consignas={enCaja(a.perfil.consignas)} luces={luces(a.perfil)} vigente={false} />
          </>
        )}
      </div>
      <div className="fila">
        <form action={saltarAclimatacion}>
          {oculto}
          <Boton type="submit" variante="secundario" tamano="pequeno" data-saltar-aclimatacion>
            Saltar al final
          </Boton>
        </form>
        <form action={pararAclimatacionAhora}>
          {oculto}
          <Boton type="submit" variante="secundario" tamano="pequeno" data-parar-aclimatacion>
            Parar aquí
          </Boton>
        </form>
      </div>
      <p className="meta" data-aviso-aclimatacion>
        {AYUDA_WEB_PARADA}
      </p>
    </Tarjeta>
  );
}
