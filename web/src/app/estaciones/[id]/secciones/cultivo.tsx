// Sección «Cultivo» del panel de una estación: los cultivos en curso en la caja, su fase y
// las plazas que le quedan.

import { textoFuera } from "@/lib/grafo-receta";
import Link from "@/app/componentes/enlace";
import { companerosPorCaja, convivenciaCon, rutaPropuesta } from "@/lib/companeros-caja";
import { diasTranscurridos } from "@/lib/cultivos";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { BotonEnlace } from "../../../componentes/boton";
import { Chip } from "../../../componentes/chip";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { Convivencia } from "../../../componentes/convivencia";
import { trasResumenCosecha } from "../../../componentes/lista-cultivos";
import { Tarjeta } from "../../../componentes/tarjeta";
import type { ContextoPanel, Pintores } from "./contexto";
import { IlustracionEspecie } from "../../../componentes/ilustracion";

export function SeccionCultivo({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, cultivos, lineas, hasta_s, zona, fechaHora } = ctx;
  // Con más de uno, si sus especies aguantan el mismo clima (src/lib/companeros.ts).
  const juntos = cultivos.length > 1 ? convivenciaCon(companerosPorCaja(hasta_s, zona).get(estacion.id)) : null;
  const plazasLibres = estacion.plazas - cultivos.length;
  return (
    <Seccion
      id="cultivo"
      titulo="Cultivo"
      acciones={<Link href={`/cultivos?estacion=${estacion.id}`}>Todos los cultivos</Link>}
    >
      {cultivos.length > 0 ? (
        <>
          {cultivos.length > 1 ? (
            <p className="ayuda-seccion" data-ayuda-seccion data-comparten-caja>
              {cultivos.length} cultivos comparten esta caja y su clima. Las consignas las lleva el que manda: sus
              cambios de fase programados aplican su perfil; los de los demás solo se anotan en su diario.
            </p>
          ) : null}
          {juntos ? <Convivencia c={juntos} propuesta={rutaPropuesta(estacion.id)} /> : null}
          {cultivos.map((cultivo) => {
            const linea = lineas.get(cultivo.id) ?? null;
            return (
              <Tarjeta
                variante="destacada"
                data-cultivo={cultivo.nombre}
                key={cultivo.id}
                nivel={3}
                titulo={<Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>}
                junto={
                  cultivos.length > 1 && cultivo.manda === 1 ? (
                    <Chip tono="exito" data-manda>
                      Manda en las consignas
                    </Chip>
                  ) : null
                }
              >
                <div className="con-ilustracion">
                  <IlustracionEspecie especie={cultivo.especie} />
                  <div className="pila hueco-2">
                    <p className="meta">
                      Día {diasTranscurridos(cultivo.inicio, hasta_s, zona)}
                      {cultivo.especie ? ` · ${cultivo.especie}` : ""}
                      {cultivo.sustrato ? ` · ${cultivo.sustrato}` : ""}
                      {trasResumenCosecha(cultivo)}
                    </p>
                    {linea ? (
                      <p className="meta" data-linea-de-tiempo>
                        {linea.actual ? (
                          <>
                            Fase: <strong>{linea.actual.nombre}</strong>, día {linea.actual.dia}
                            {linea.actual.de !== null ? ` de ${linea.actual.de}` : ""}
                            {linea.actual.fuera
                              ? `, ${textoFuera(linea.actual)}`
                              : linea.actual.estado === "pendiente"
                              ? " (sus consignas aún no se han aplicado)"
                              : linea.actual.estado === "fallida"
                                ? " (sus consignas no se pudieron aplicar)"
                                : ""}
                            .
                          </>
                        ) : (
                          "Todavía no ha empezado ninguna fase."
                        )}
                        {linea.siguiente ? (
                          <>
                            {" "}
                            Siguiente: <strong>{linea.siguiente.nombre}</strong>, el{" "}
                            <time dateTime={new Date(linea.siguiente.cuando * 1000).toISOString()}>
                              {fechaHora.format(new Date(linea.siguiente.cuando * 1000))}
                            </time>
                            .
                          </>
                        ) : (
                          " Es la última fase de la receta."
                        )}
                      </p>
                    ) : null}
                  </div>
                </div>
              </Tarjeta>
            );
          })}
          <p className="meta" data-plazas>
            {plazasLibres > 0 ? (
              <>
                {plazasLibres === 1 ? "Queda una plaza libre" : `Quedan ${plazasLibres} plazas libres`} en la caja.{" "}
                <Link href={enlaceNuevoCultivo(estacion.id)}>Empezar otro cultivo aquí</Link>
              </>
            ) : (
              `La caja tiene ${estacion.plazas === 1 ? "su plaza ocupada" : `sus ${estacion.plazas} plazas ocupadas`}.`
            )}
          </p>
        </>
      ) : (
        <EstadoVacio
          dibujo="sin-cultivos"
          para="El cultivo de la caja: su fase, su día y, si manda, las consignas que pone su receta."
          accion={
            <BotonEnlace href={enlaceNuevoCultivo(estacion.id)} variante="secundario">
              Empezar un cultivo aquí
            </BotonEnlace>
          }
        >
          No hay ningún cultivo en curso en esta estación.
        </EstadoVacio>
      )}
    </Seccion>
  );
}

export const PINTORES_CULTIVO: Pintores<"cultivo"> = {
  cultivo: (ctx) => <SeccionCultivo ctx={ctx} />,
};
