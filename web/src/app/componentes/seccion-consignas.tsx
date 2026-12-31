// «Cambiar consignas» de una estación: el formulario, o por qué no se puede. Lo usan la
// subpágina de configuración de la estación y el panel derecho (panel-derecho.tsx) desde
// donde se controla el cultivo: el panel de inicio, la estación y la página de un cultivo.

import { cicloEnLaWeb } from "@/lib/aclimatacion";
import { porVpd, textoMotivoObjetivo } from "@/lib/api-estacion/consignas";
import { tieneLuzRegulable } from "@/lib/api-estacion/funciones";
import { CAPACIDADES, type Consignas } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { tiposDeLuces } from "@/lib/luces-perfil";
import { tieneLuz } from "@/lib/luz-caja";
import { listarPerfiles, type Perfil } from "@/lib/perfiles";
import { piezasDeEstacion } from "@/lib/piezas-estacion";
import { recolector } from "@/lib/recolector";
import { NoDisponible, Seccion } from "./compartidos";
import { FormularioConsignas } from "./formulario-consignas";
import { AyudaTermino } from "./ayuda-termino";
import Link from "./enlace";
import { rutaPlaca } from "@/lib/secciones-estacion";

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
  const piezas = piezasDeEstacion(estacion.id);
  const vivo = recolector().vivo(estacion.id);
  const conValvulaCo2 = vivo?.estado?.co2 !== undefined;
  // En una caja que regula por VPD, las consignas en uso llevan la humedad objetivo del momento
  // (recolector.ts): el formulario enseña las guardadas.
  const guardadas = consignas && porVpd(consignas) && vivo?.consignasPuestas && porVpd(vivo.consignasPuestas) ? vivo.consignasPuestas : consignas;
  const objetivoVpd = guardadas && porVpd(guardadas) ? textoMotivoObjetivo(vivo?.estado?.humedad_objetivo) : null;
  // Solo las que se programan por separado (capacidad `luz_por_canal`).
  const tiposLuz = tiposDeLuces(Object.keys(vivo?.funciones?.luces ?? {}));
  // Con día y noche no se ofrece «Aplicar poco a poco» (src/lib/acciones-caja.ts lo rechaza).
  const conCiclo = vivo?.estado?.ciclo?.activo === true || cicloEnLaWeb(estacion.id);
  const luzRegulable = Boolean(vivo?.funciones && tieneLuzRegulable(vivo.funciones) && tieneLuz(vivo.estado));
  // Se siguen pudiendo cambiar (van en los perfiles y valen al montar la pieza), pero se dice.
  const sinEfecto = [
    ...(piezas.atomizadores ? [] : ["la de humedad (no lleva atomizadores)"]),
    ...(piezas.co2 ? [] : ["la de CO₂ (no lleva su sensor)"]),
    ...(piezas.ventilador ? [] : ["la renovación del aire (no lleva ventilador)"]),
    ...(piezas.calentador ? [] : ["la de temperatura (no lleva calentador)"]),
  ];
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
        <>
          {sinEfecto.length > 0 ? (
            <p className="meta" data-consignas-sin-efecto>
              En esta caja no {sinEfecto.length > 1 ? "actúan" : "actúa"}: {sinEfecto.join("; ")}. Lo que lleva la caja se declara en{" "}
              <Link href={rutaPlaca(estacion.id)}>Placa y composición</Link>.
            </p>
          ) : null}
          {objetivoVpd ? (
            <p className="meta" data-objetivo-vpd>
              {objetivoVpd}.
            </p>
          ) : null}
          <FormularioConsignas estacionId={estacion.id} consignas={guardadas ?? consignas} perfiles={perfiles ?? listarPerfiles()} conValvulaCo2={conValvulaCo2} tiposLuz={tiposLuz} luzRegulable={luzRegulable} conCiclo={conCiclo} conTramos={tieneCapacidad(estacion, CAPACIDADES.tramos)} />
        </>
      ) : (
        <NoDisponible>
          Todavía no se han podido leer las consignas de esta estación. Cuando responda podrás cambiarlas aquí;
          mientras tanto sigue con las que tiene guardadas.
        </NoDisponible>
      )}
    </Seccion>
  );
}
