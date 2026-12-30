// «Ajustes» de un cultivo: mandar en la caja o trasladarlo, cerrarlo, editar sus datos y
// borrarlo.

import { catalogoEspecies } from "@/lib/especies-propias";
import Link from "@/app/componentes/enlace";
import { Plegable } from "@/app/componentes/plegable";
import { companeroDeCultivo, companerosPorCaja, convivenciaCon, rutaPropuesta } from "@/lib/companeros-caja";
import { contarAnotaciones, cultivosEnCurso, fechaFormulario, fechaHoraFormulario } from "@/lib/cultivos";
import { textoTotales } from "@/lib/cosecha";
import { listarEstaciones } from "@/lib/estaciones";
import { seCosecha } from "@/lib/tipo-cultivo";
import { opcionesOrigen } from "@/lib/genealogia";
import { valoresOrigen } from "@/lib/origen-formulario";
import { borrar } from "../../acciones";
import { BotonConfirmar } from "../../../componentes/boton-confirmar";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { Convivencia } from "../../../componentes/convivencia";
import { BotonMandar, FormularioCierre, FormularioCultivo, FormularioTraslado } from "../../../componentes/formularios-cultivo";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";

export function SeccionTraslado({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, companeros, queManda, enCurso, ahora_s, zona } = ctx;
  const destinos = enCurso
    ? listarEstaciones()
        .filter((e) => e.id !== cultivo.estacion_id)
        .map((e) => {
          const ocupadas = cultivosEnCurso(e.id).length;
          return { id: e.id, nombre: e.nombre, llena: ocupadas >= e.plazas ? "sin plazas libres" : null };
        })
    : [];
  // Con quién compartiría cada caja con sitio, y si conviven (src/lib/companeros.ts).
  const conSitio = destinos.filter((d) => d.llena === null);
  const este = conSitio.length > 0 ? companeroDeCultivo(cultivo.id, ahora_s, zona) : null;
  const dentro = este ? companerosPorCaja(ahora_s, zona) : new Map();
  const vecinos = conSitio.flatMap((d) => {
    const c = este ? convivenciaCon(dentro.get(d.id), este) : null;
    return c ? [{ ...d, c }] : [];
  });
  return (
    <Seccion id="traslado" titulo="Caja y traslado">
      {companeros.length > 0 && cultivo.manda !== 1 ? <BotonMandar id={cultivo.id} /> : null}
      <p className="meta">
        En <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
        {companeros.length === 0
          ? ", sin compartirla."
          : cultivo.manda === 1
            ? ": manda en sus consignas."
            : `: en sus consignas manda «${queManda?.nombre ?? "otro cultivo"}».`}
      </p>
      <h3>Trasladar a otra caja</h3>
      {destinos.length === 0 ? (
        <EstadoVacio>No hay otra caja dada de alta a la que trasladarlo.</EstadoVacio>
      ) : (
        <>
          <p className="ayuda-seccion" data-ayuda-seccion>
            Por ejemplo, si esta caja se avería. El cultivo conserva su diario{seCosecha(cultivo.tipo) ? ", sus cosechas" : ""} y el clima que tuvo
            aquí; desde el traslado, su clima es el de la caja nueva.
          </p>
          {vecinos.length > 0 ? (
            <ul className="lista-limpia pila hueco-3" data-vecinos-traslado>
              {vecinos.map((v) => (
                <li key={v.id} data-vecinos-de={v.nombre}>
                  <h4>
                    En {v.nombre}, con {v.c.companeros.slice(0, -1).map((x) => `«${x.nombre}»`).join(" y ")}
                  </h4>
                  <Convivencia c={v.c} propuesta={rutaPropuesta(v.id, { cultivo: cultivo.id })} />
                </li>
              ))}
            </ul>
          ) : null}
          <FormularioTraslado id={cultivo.id} destinos={destinos} ahora={fechaHoraFormulario(ahora_s, zona)} />
        </>
      )}
    </Seccion>
  );
}

export function SeccionCerrar({ ctx }: { ctx: ContextoCultivo }) {
  return (
    <Seccion
      id="cerrar"
      titulo="Cerrar el cultivo"
      ayuda={
        <p className="ayuda-seccion" data-ayuda-seccion>
          Al cerrarlo, deja libre su plaza en la estación y lleva a su informe de cierre, con el motivo y la valoración
          que escribas aquí. El diario se conserva y se puede seguir anotando.
        </p>
      }
    >
      <FormularioCierre id={ctx.cultivo.id} hoy={fechaFormulario(ctx.ahora_s, ctx.zona)} tipo={ctx.cultivo.tipo} />
    </Seccion>
  );
}

export function SeccionEditar({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, zona } = ctx;
  return (
    <Seccion id="editar" titulo="Editar los datos del cultivo" tituloSoloLector>
      <Plegable resumen="Editar los datos del cultivo">
        <FormularioCultivo
          valores={{
            id: cultivo.id,
            nombre: cultivo.nombre,
            tipo: cultivo.tipo,
            especie: cultivo.especie,
            sustrato: cultivo.sustrato,
            sustrato_g: cultivo.sustrato_g,
            ejemplares: cultivo.ejemplares,
            semilla_g: cultivo.semilla_g,
            inicio: fechaFormulario(cultivo.inicio, zona),
            notas: cultivo.notas,
            origen: valoresOrigen(cultivo, (t) => fechaFormulario(t, zona)),
          }}
          origenes={opcionesOrigen(cultivo.id)}
          especies={catalogoEspecies()}
        />
      </Plegable>
    </Seccion>
  );
}

export function SeccionBorrar({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, programaciones } = ctx;
  const anotaciones = contarAnotaciones(cultivo.id);
  return (
    <Seccion
      id="borrar"
      titulo="Borrar el cultivo"
      ayuda={
        <p className="ayuda-seccion" data-ayuda-seccion>
          Para limpiar un cultivo de prueba o uno dado de alta por error. Se borra con su diario, sus fotos, sus timelapses y sus
          cambios de fase programados, y no se puede deshacer. Las lecturas de la caja no se tocan. Si solo ha
          terminado, mejor ciérralo: así se conserva.
        </p>
      }
    >
      <BotonConfirmar
        accion={borrar}
        campos={{ id: cultivo.id }}
        etiqueta="Borrar el cultivo"
        confirmar="Sí, borrar el cultivo"
        objeto={`el cultivo «${cultivo.nombre}»`}
        aviso={`Se borran sus ${anotaciones} ${anotaciones === 1 ? "anotación" : "anotaciones"}${
          cultivo.cosechas > 0 ? ` (${textoTotales(cultivo.cosechado_g, cultivo.cosechado_por_unidad)} cosechados)` : ""
        } y sus ${programaciones.length} ${programaciones.length === 1 ? "cambio de fase" : "cambios de fase"}. No se puede deshacer.`}
      />
    </Seccion>
  );
}

export const PINTORES_AJUSTES: PintoresCultivo<"traslado" | "cerrar" | "editar" | "borrar"> = {
  traslado: (ctx) => <SeccionTraslado ctx={ctx} />,
  cerrar: (ctx) => <SeccionCerrar ctx={ctx} />,
  editar: (ctx) => <SeccionEditar ctx={ctx} />,
  borrar: (ctx) => <SeccionBorrar ctx={ctx} />,
};
