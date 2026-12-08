// «Cambiar consignas» de una estación: el formulario, o por qué no se puede. Lo usan la
// subpágina de configuración de la estación y el panel derecho (panel-derecho.tsx) desde
// donde se controla el cultivo: el panel de inicio, la estación y la página de un cultivo.

import { CAPACIDADES, type Consignas } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { listarPerfiles, type Perfil } from "@/lib/perfiles";
import { NoDisponible, Seccion } from "./compartidos";
import { FormularioConsignas } from "./formulario-consignas";
import { AyudaTermino } from "./ayuda-termino";

export function SeccionConsignas({
  estacion,
  consignas,
  id,
  perfiles,
}: {
  estacion: Estacion;
  consignas: Consignas | null | undefined;
  /** El ancla de la sección, si no es `consignas`: solo cuando hay varias en la página (el catálogo). */
  id?: string;
  /** Los perfiles del desplegable; sin él, los de la base (`listarPerfiles`). */
  perfiles?: Perfil[];
}) {
  const incompatible = avisoIncompatible(estacion);
  const sinConsignas = estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.consignas);
  return (
    <Seccion
      id="consignas"
      // Otro ancla solo si se pide (las varias del catálogo); en las páginas, siempre «consignas».
      {...(id ? { id } : {})}
      titulo={
        <>
          Cambiar consignas
          <AyudaTermino clave="consigna" />
        </>
      }
    >
      {incompatible ? (
        <NoDisponible>
          No se pueden cambiar las consignas de esta estación desde la web: {incompatible}. Sigue con las que tiene
          guardadas.
        </NoDisponible>
      ) : sinConsignas ? (
        <NoDisponible>
          El firmware de esta estación no anuncia que admita cambiar las consignas por la API (capacidad{" "}
          <code>consignas</code>). Actualiza su firmware para cambiarlas desde aquí.
        </NoDisponible>
      ) : consignas ? (
        <FormularioConsignas estacionId={estacion.id} consignas={consignas} perfiles={perfiles ?? listarPerfiles()} />
      ) : (
        <NoDisponible>
          Todavía no se han podido leer las consignas de esta estación. Cuando responda podrás cambiarlas aquí;
          mientras tanto sigue con las que tiene guardadas.
        </NoDisponible>
      )}
    </Seccion>
  );
}
