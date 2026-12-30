// «Fases» de un cultivo: su receta como flujo, con la fase en la que está, y sus cambios de
// fase programados.

import { AYUDA_WEB_PARADA } from "@/lib/aclimatacion-pasos";
import Link from "@/app/componentes/enlace";
import { BotonBorrar, MenuAcciones } from "@/app/componentes/menu-acciones";
import { Chip } from "@/app/componentes/chip";
import type { TonoChip } from "@/app/componentes/tono";
import { diasTranscurridos, fechaHoraFormulario } from "@/lib/cultivos";
import { flujoDelCultivo } from "@/lib/flujo";
import { listarPerfiles } from "@/lib/perfiles";
import { ESTADOS_PROGRAMACION, type EstadoProgramacion } from "@/lib/programaciones";
import { cancelarFase } from "../../acciones";
import { ArrastrarFases } from "../../../componentes/arrastrar-fases";
import { Ayuda, Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { FlujoReceta } from "../../../componentes/flujo-receta";
import { FormularioCambioFase, FormularioProgramacion, FormularioSalidas } from "../../../componentes/formularios-cultivo";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";

const TONO_PROGRAMACION: Record<EstadoProgramacion, TonoChip> = {
  pendiente: "aviso",
  aplicada: "exito",
  fallida: "peligro",
  cancelada: "neutro",
};

export function SeccionFases({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, enCurso, ahora_s, zona, linea, programaciones, fechaHora, vista } = ctx;
  // Su receta como flujo, con la fase en la que está.
  const flujo = enCurso ? flujoDelCultivo(cultivo, ahora_s, zona) : null;
  // Propuesta: la fecha de la siguiente fase de la receta; sin ella, a los 14 días del inicio
  // (incubación → fructificación) o, si ya pasaron, en una hora.
  const propuesta = linea?.siguiente?.cuando ?? Math.max(cultivo.inicio + 14 * 86_400, ahora_s + 3600);
  return (
    <Seccion id="programadas" titulo="Fases" tituloSoloLector>
      {flujo ? (
        <Seccion clave="programadas-receta" className="flujo-del-cultivo" data-flujo-del-cultivo titulo={<>Receta «{flujo.receta.nombre}»</>}>
          <ArrastrarFases />
          <FlujoReceta
            recetaId={flujo.receta.id}
            nombre={flujo.receta.nombre}
            actual={flujo.actual}
            transiciones={flujo.receta.transiciones}
            arrastrable
            nodos={flujo.nodos.map((n) => ({
              ...n,
              cultivos:
                n.indice === flujo.actual
                  ? [
                      {
                        id: cultivo.id,
                        nombre: cultivo.nombre,
                        estacion_id: cultivo.estacion_id,
                        estacion_nombre: cultivo.estacion_nombre,
                        dia: diasTranscurridos(cultivo.inicio, ahora_s, zona),
                        manda: cultivo.manda === 1,
                        fase: linea?.actual
                          ? {
                              dia: linea.actual.dia,
                              de: linea.actual.de,
                              estado: linea.actual.estado,
                              vuelta: linea.actual.vuelta,
                              hasta: linea.actual.hasta,
                            }
                          : null,
                      },
                    ]
                  : [],
            }))}
          />
          {linea && linea.enEspera.length > 0 ? <FormularioSalidas cultivoId={cultivo.id} salidas={linea.enEspera} /> : null}
          <FormularioCambioFase
            cultivoId={cultivo.id}
            recetaId={flujo.receta.id}
            fases={flujo.receta.fases.map((f, indice) => ({ indice, nombre: f.nombre }))}
            actual={flujo.actual}
          />
        </Seccion>
      ) : enCurso ? (
        <p className="meta" data-sin-flujo>
          Este cultivo no sigue ninguna receta. En el <Link href="/flujo">flujo de fases</Link> se puede arrastrar a
          una fase de una receta para que la siga desde ahí.
        </p>
      ) : null}
      <Seccion
        clave="programadas-cambios"
        titulo="Cambios de fase programados"
        ayuda={
          <Ayuda larga vista={vista}>
            A la hora elegida, la web aplica el perfil (humedad, CO₂, temperatura, renovación y, si lo lleva, su
            horario de luz; nunca los tiempos máximos) a la estación y lo apunta en el diario. Si la estación no responde, lo reintenta cada minuto
            durante 24 h. Necesita la web encendida: si está apagada a esa hora, la caja sigue sola con las consignas
            que tenía, y al volver se aplica si no han pasado más de 24 h. Con «Aplicar poco a poco» (o «Aclimatar»
            en la fase de la receta) el perfil no se pone de golpe: la caja pasa de lo que tenía a él por pasos, en
            los días que digas. {AYUDA_WEB_PARADA}
          </Ayuda>
        }
      >
        {programaciones.length > 0 ? (
          <ol className="eventos diario programaciones">
            {programaciones.map((p) => (
              <li key={p.id} className="evento" data-estado={p.estado}>
                <time dateTime={new Date(p.cuando * 1000).toISOString()}>
                  {fechaHora.format(new Date(p.cuando * 1000))}
                </time>
                <Chip tono={TONO_PROGRAMACION[p.estado]}>
                  {ESTADOS_PROGRAMACION[p.estado]}
                </Chip>
                <span className="mensaje">
                  {p.fase ? `${p.fase}: ` : ""}
                  {p.perfil_nombre}
                  {p.detalle && p.estado !== "cancelada" ? (
                    <>
                      {" · "}
                      {p.estado === "pendiente" ? `Reintentando: ${p.detalle}` : p.detalle}
                    </>
                  ) : null}
                </span>
                {p.estado === "pendiente" ? (
                  // Sin preguntar: va a la papelera y el aviso que sale ofrece deshacerlo.
                  <MenuAcciones nombre={`«${p.perfil_nombre}» del ${fechaHora.format(new Date(p.cuando * 1000))}`} className="accion-fila">
                    <BotonBorrar
                      accion={cancelarFase}
                      campos={{ id: p.id }}
                      texto="Cancelar"
                      objeto={`«${p.perfil_nombre}» del ${fechaHora.format(new Date(p.cuando * 1000))}`}
                    />
                  </MenuAcciones>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <EstadoVacio>Ningún cambio de fase programado todavía.</EstadoVacio>
        )}
        {enCurso ? (
          <FormularioProgramacion
            cultivoId={cultivo.id}
            perfiles={listarPerfiles().map((p) => ({ id: p.id, nombre: p.nombre }))}
            propuesta={fechaHoraFormulario(propuesta, zona)}
            minimo={fechaHoraFormulario(ahora_s, zona)}
            zona={zona}
          />
        ) : null}
      </Seccion>
    </Seccion>
  );
}

export const PINTORES_FASES: PintoresCultivo<"programadas"> = {
  programadas: (ctx) => <SeccionFases ctx={ctx} />,
};
