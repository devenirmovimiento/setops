// Sección «Luz, aire y bomba» de la subsección «Configuración» de una estación: el horario de la
// luz, la recirculación del aire y la bomba de rellenado (`/api/funciones`), cada uno solo si el
// firmware lo tiene (capacidades `luz`, `recirculacion` y `rellenado`) y la caja lleva alguna
// salida de esa función; si no, una línea que lleva a «Placa y composición» para añadirla. Con
// `potencia_propia` y algún ventilador añadido, también la potencia de cada uno. La bomba
// enseña además su estado y, bloqueada, el botón que la rearma.

import type { ReactNode } from "react";
import { maximoDe, minimoCo2 } from "@/lib/api-estacion/consignas";
import { luzDeSalida } from "@/lib/api-estacion/funciones";
import { salidasDe } from "@/lib/api-estacion/salidas";
import { textoCausaBloqueo } from "@/lib/api-estacion/rellenado";
import { textoEstadoCo2 } from "@/lib/api-estacion/co2";
import { textoEstadoRiego } from "@/lib/api-estacion/riego";
import { IDS_SONDAS_SUELO } from "@/lib/api-estacion/suelo";
import {
  CAPACIDADES,
  co2Bloqueado,
  riegoBloqueado,
  type ComposicionEstacion,
  type Consignas,
  type EstadoEstacion,
  type FuncionConocida,
  type FuncionesEstacion,
} from "@/lib/api-estacion/tipos";
import { duracion } from "@/lib/duracion";
import { enlaceCon } from "@/lib/vista";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { resumenBrillo, resumenLuces, resumenLuz } from "@/lib/funciones-formulario";
import { rutaPagina, rutaSeccion } from "@/lib/secciones-estacion";
import Link from "./enlace";
import { Ayuda, NoDisponible, Seccion } from "./compartidos";
import { FormularioLuces, FormularioLuz, FormularioPotencias, FormularioRecirculacion, FormularioRellenado, RearmarBomba } from "./formularios-funciones";
import { FormularioRiego } from "./formulario-riego";
import { FormularioSecado } from "./formulario-secado";
import { FormularioCo2 } from "./formulario-co2";
import { FormularioFrio } from "./formulario-frio";
import { Aviso } from "./aviso";

const QUE_ES: Record<"luz" | "recirculacion" | "rellenado" | "riego" | "secado" | "frio" | "co2", { titulo: string; pieza: string }> = {
  luz: { titulo: "Luz", pieza: "una tira LED u otra luz" },
  recirculacion: { titulo: "Recirculación", pieza: "un ventilador interior" },
  rellenado: { titulo: "Bomba de rellenado", pieza: "una bomba para el depósito (con su flotador)" },
  riego: { titulo: "Riego", pieza: "una bomba de riego" },
  secado: { titulo: "Deshumidificador", pieza: "un deshumidificador (por relé o enchufe con relé)" },
  frio: { titulo: "Frío", pieza: "un aparato de frío (por contactor o enchufe con relé)" },
  co2: { titulo: "CO₂ para plantas", pieza: "una electroválvula de CO₂ (de botella, normalmente cerrada)" },
};

/** Qué hace ahora la bomba, en una frase. */
function estadoBomba(r: NonNullable<EstadoEstacion["rellenado"]>): string {
  if (r.estado === "bloqueada") return `Bloqueada: ${textoCausaBloqueo(r.causa)}.`;
  const llenados = `${r.llenados_24h} ${r.llenados_24h === 1 ? "llenado" : "llenados"} en las últimas 24 h`;
  if (r.estado === "llenando") return `Llenando el depósito desde hace ${duracion(r.llenando_s)} · ${llenados}.`;
  return `En reposo${r.espera_s > 0 ? `, ${duracion(r.espera_s)} de pausa antes de poder volver a llenar` : ""} · ${llenados}.`;
}

/** Qué hace ahora el riego, con el enlace a quitar el bloqueo si lo hay. */
function EstadoDelRiego({ estacionId, riego, nombre }: { estacionId: number; riego: EstadoEstacion["riego"]; nombre: string }) {
  if (!riego) return null;
  if (!riegoBloqueado({ riego })) {
    return (
      <p className="meta" data-estado-riego={riego.estado}>
        <strong>{nombre}:</strong> {textoEstadoRiego(riego)}
      </p>
    );
  }
  return (
    <Aviso tono="aviso" como="p" data-estado-riego={riego.estado}>
      <strong>{nombre}:</strong> {textoEstadoRiego(riego)}{" "}
      <Link href={enlaceCon(rutaSeccion(estacionId, "riego"), {}, "riego")}>Revisarlo y quitar el bloqueo</Link>
    </Aviso>
  );
}

export function SeccionFunciones({
  estacion,
  estado,
  funciones,
  consignas,
  composicion,
}: {
  estacion: Pick<Estacion, "id" | "capacidades" | "version_api">;
  /** El último estado de la estación: qué salidas tiene, la bomba y el flotador. */
  estado: EstadoEstacion | null;
  /** `GET /api/funciones` (lo lee el recolector cada minuto). */
  funciones: FuncionesEstacion | null | undefined;
  consignas: Consignas | null;
  /** `GET /api/composicion`, si se ha leído: qué salidas se regulan por PWM. */
  composicion?: ComposicionEstacion | null;
}) {
  const incompatible = avisoIncompatible(estacion);
  const grupos = (["luz", "recirculacion", "rellenado", "riego", "secado", "frio", "co2"] as const).filter((g) => tieneCapacidad(estacion, CAPACIDADES[g]));
  const rutaComposicion = rutaPagina(estacion.id, "composicion");

  let contenido: ReactNode;
  if (incompatible) {
    contenido = <NoDisponible>No se puede cambiar nada de esta estación desde la web: {incompatible}.</NoDisponible>;
  } else if (!estado) {
    contenido = <NoDisponible>La estación todavía no ha respondido: sus formularios salen en cuanto lo haga.</NoDisponible>;
  } else if (!funciones) {
    contenido = (
      <NoDisponible data-sin-funciones>
        No se han podido leer el horario de la luz, la recirculación, la bomba, el riego, el deshumidificador, el frío y el CO₂ de esta estación. Cuando responda podrás
        cambiarlos aquí.
      </NoDisponible>
    );
  } else {
    const salidas = salidasDe(estado).filter((s) => s.instalada);
    const de = (f: FuncionConocida) => salidas.filter((s) => s.funcion === f);
    contenido = grupos.map((g) => {
      const suyas = de(g);
      if (suyas.length === 0) {
        return (
          <p key={g} className="meta" data-sin-salidas={g}>
            <strong>{QUE_ES[g].titulo}:</strong> esta caja no tiene ninguna salida de {g === "luz" ? "luz" : g === "recirculacion" ? "recirculación" : g === "co2" ? "CO₂" : g}.
            Para usarla, añade {QUE_ES[g].pieza} en <Link href={rutaComposicion}>Placa y composición</Link>.
          </p>
        );
      }
      const nombres = suyas.map((s) => s.nombre).join(", ");
      if (g === "luz") {
        const sinHora = estado.hora && !estado.hora.valida;
        const programables = tieneCapacidad(estacion, CAPACIDADES.luz_por_canal) ? suyas.filter((s) => funciones.luces?.[s.id] !== undefined) : [];
        const propias = programables.some((s) => funciones.luces?.[s.id]);
        const encendidaAlguna = suyas.some((s) => !luzDeSalida(funciones, s.id).apagada);
        return (
          <div key={g} className="bloque-funcion pila" data-bloque-funcion="luz">
            <p className="meta">
              {propias ? (
                <span data-resumen-luces>{resumenLuces(funciones)}. Horario común: </span>
              ) : (
                `${nombres}: `
              )}
              {funciones.luz.apagada ? "" : "encendida "}{[resumenLuz(funciones.luz), resumenBrillo(funciones.luz)].filter(Boolean).join(", ")}.
              {sinHora && encendidaAlguna ? " Ahora la placa no tiene hora: la luz está apagada hasta que la web se la ponga." : ""}
            </p>
            <FormularioLuz
              estacionId={estacion.id}
              funciones={funciones}
              comun={programables.length > 1 || propias}
              {...(composicion ? { regulada: suyas.some((s) => composicion.salidas[s.id]?.pwm) } : {})}
            />
            {/* Con una sola luz sobra: su horario es el común, salvo que ya tenga el suyo. */}
            {programables.length > 1 || propias ? (
              <FormularioLuces
                estacionId={estacion.id}
                funciones={funciones}
                sinRegular={composicion ? programables.filter((s) => !composicion.salidas[s.id]?.pwm).map((s) => s.id) : []}
              />
            ) : null}
          </div>
        );
      }
      if (g === "recirculacion") {
        return (
          <div key={g} className="bloque-funcion pila" data-bloque-funcion="recirculacion">
            <p className="meta">{nombres}.</p>
            <FormularioRecirculacion
              estacionId={estacion.id}
              funciones={funciones}
              maxVentilador_s={consignas?.tiempos_maximos.ventilador_s ?? null}
            />
          </div>
        );
      }
      if (g === "riego") {
        const sondas = IDS_SONDAS_SUELO.filter((id) => estado.sensores[id] !== undefined);
        return (
          <div key={g} className="bloque-funcion pila" data-bloque-funcion="riego">
            <EstadoDelRiego estacionId={estacion.id} riego={estado.riego} nombre={nombres} />
            {funciones.riego ? (
              <FormularioRiego estacionId={estacion.id} funciones={funciones} sondas={sondas} bandeja={estado.sensores.bandeja !== undefined} />
            ) : null}
          </div>
        );
      }
      if (g === "secado") {
        return (
          <div key={g} className="bloque-funcion pila" data-bloque-funcion="secado">
            <p className="meta">{nombres}.</p>
            {funciones.secado ? (
              <FormularioSecado
                estacionId={estacion.id}
                funciones={funciones}
                {...(consignas ? { maxima_pct: maximoDe(consignas, "humedad") } : {})}
                conVentilador={salidas.some((s) => s.funcion === "extraccion")}
              />
            ) : null}
          </div>
        );
      }
      if (g === "frio") {
        return (
          <div key={g} className="bloque-funcion pila" data-bloque-funcion="frio">
            <p className="meta">{nombres}.</p>
            {funciones.frio ? (
              <FormularioFrio
                estacionId={estacion.id}
                funciones={funciones}
                {...(consignas ? { maxima_c: maximoDe(consignas, "temperatura") } : {})}
                conVentilador={salidas.some((s) => s.funcion === "extraccion")}
              />
            ) : null}
          </div>
        );
      }
      if (g === "co2") {
        return (
          <div key={g} className="bloque-funcion pila" data-bloque-funcion="co2">
            {estado.co2 ? (
              co2Bloqueado(estado) ? (
                <Aviso tono="aviso" como="p" data-estado-co2={estado.co2.estado}>
                  <strong>{nombres}:</strong> {textoEstadoCo2(estado.co2)}{" "}
                  <Link href={enlaceCon(rutaSeccion(estacion.id, "co2"), {}, "co2")}>Revisarla y quitar el bloqueo</Link>
                </Aviso>
              ) : (
                <p className="meta" data-estado-co2={estado.co2.estado}>
                  <strong>{nombres}:</strong> {textoEstadoCo2(estado.co2)}
                </p>
              )
            ) : null}
            {funciones.co2 ? (
              <FormularioCo2 estacionId={estacion.id} funciones={funciones} {...(consignas ? { minimo_ppm: minimoCo2(consignas) } : {})} />
            ) : null}
          </div>
        );
      }
      const r = estado.rellenado;
      return (
        <div key={g} className="bloque-funcion pila" data-bloque-funcion="rellenado">
          {r ? (
            r.estado === "bloqueada" ? (
              <Aviso tono="aviso" como="p" data-estado-bomba={r.estado}>
                <strong>{nombres}:</strong> {estadoBomba(r)}
              </Aviso>
            ) : (
              <p className="meta" data-estado-bomba={r.estado}>
                <strong>{nombres}:</strong> {estadoBomba(r)}
              </p>
            )
          ) : null}
          {r?.estado === "bloqueada" ? (
            <RearmarBomba
              estacionId={estacion.id}
              rellenado={r}
              {...(estado.sensores.deposito ? { deposito: estado.sensores.deposito } : {})}
              max_s={funciones.rellenado.max_s}
            />
          ) : null}
          <FormularioRellenado estacionId={estacion.id} funciones={funciones} />
        </div>
      );
    });
  }

  const potencias = funciones && !incompatible && estado ? Object.keys(funciones.potencias ?? {}) : [];

  return (
    <Seccion
      id="funciones"
      titulo="Luz, aire y bomba"
      ayuda={
        <Ayuda>
          Ajustes de la caja que no dependen del cultivo: se guardan en la placa, se aplican sin reiniciar y los perfiles
          no los tocan, salvo la luz: su horario y el brillo de cada color, si el perfil los lleva.
        </Ayuda>
      }
    >
      {/* Cada función, en su columna cuando caben (utilidades.css). */}
      <div className="rejilla-secciones hueco-6" data-bloques-funciones>
        {contenido}
        {funciones && potencias.length > 0 && tieneCapacidad(estacion, CAPACIDADES.potencia_propia) ? (
          <div className="bloque-funcion pila" data-bloque-funcion="potencias">
            <FormularioPotencias
              estacionId={estacion.id}
              funciones={funciones}
              sinRegular={composicion ? potencias.filter((id) => !composicion.salidas[id]?.pwm) : []}
            />
          </div>
        ) : null}
      </div>
    </Seccion>
  );
}
