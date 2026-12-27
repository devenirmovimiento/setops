"use client";

// El formulario de la válvula de CO₂ (grupo `co2` de `PUT /api/funciones`), en «Luz, aire y bomba»,
// y el botón que quita su bloqueo, en «Mantenimiento». Por debajo de cuánto dosifica lo dice el CO₂
// mínimo de las consignas; aquí, cómo son los pulsos. Los límites van a la vista: son fijos en la placa.

import { useActionState, useState } from "react";
import { CO2_MARGEN_PPM, CO2_MINIMO_PPM, CO2_PULSOS_SIN_SUBIDA, CO2_TECHO_PPM, revisarAntesDeDesbloquearCo2, textoCausaCo2 } from "@/lib/api-estacion/co2";
import type { EstadoCo2, FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { AYUDAS_FUNCIONES } from "@/lib/funciones-formulario";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { desbloquearCo2, type EstadoAccionDesbloqueo } from "../estaciones/[id]/acciones";
import { Aviso } from "./aviso";
import { BarraAplicar } from "./barra-aplicar";
import { Boton } from "./boton";
import { Campo as CampoPrimitiva } from "./campo";
import { MensajeResultado } from "./compartidos";
import { DialogoConfirmar } from "./dialogo-confirmar";
import Link from "./enlace";
import { Campo, cambiosDe, useFormularioGrupo } from "./formularios-funciones";

export function FormularioCo2({
  estacionId,
  funciones,
  minimo_ppm,
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** El CO₂ mínimo de las consignas: `null`, sin él no dosifica; `undefined`, no se han leído. */
  minimo_ppm?: number | null;
}) {
  const f = useFormularioGrupo("co2", funciones);
  const v = f.valores;
  const campo = (k: keyof typeof v, id: string, etiqueta: string, unidad: string, ayuda: string, api: string) => (
    <Campo id={id} etiqueta={etiqueta} unidad={unidad} ayuda={ayuda} errores={f.errorDe(`co2.${api}`)} cambiado={v[k] !== f.valoresBase[k]}>
      <input id={id} name={k} inputMode="decimal" autoComplete="off" value={v[k]} onChange={(e) => f.setValores((x) => ({ ...x, [k]: e.target.value }))} />
    </Campo>
  );
  const consignas = <Link href={enlaceCon(rutaSeccion(estacionId, "consignas"), {}, "consignas")}>Consignas</Link>;
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="co2" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="co2" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>CO₂ para plantas</legend>
        {minimo_ppm === null ? (
          <Aviso tono="aviso" como="p" role="note" data-sin-minimo>
            No hay CO₂ mínimo: la válvula no se abre nunca. Se pone en {consignas}, aceptando el aviso de seguridad.
          </Aviso>
        ) : minimo_ppm !== undefined ? (
          <p className="ayuda" data-minimo>
            Dosifica por debajo de {minimo_ppm.toLocaleString("es-ES")} ppm, el CO₂ mínimo de {consignas}.
          </p>
        ) : null}
        <div className="campos">
          {campo("pulso_s", "co2-pulso", "Pulso de la válvula", "s", AYUDAS_FUNCIONES.co2_pulso, "pulso_s")}
          {campo("pausa_min", "co2-pausa", "Pausa entre pulsos", "min", AYUDAS_FUNCIONES.co2_pausa, "pausa_s")}
          {campo("dia_min", "co2-dia", "Tope de válvula abierta al día", "min", AYUDAS_FUNCIONES.co2_dia, "max_dia_s")}
          {campo("caudal", "co2-caudal", "Caudal del regulador", "L/h", AYUDAS_FUNCIONES.co2_caudal, "caudal_l_h")}
        </div>
        <div data-limites-co2>
          <p className="ayuda">Límites fijos de la placa, que no se pueden cambiar:</p>
          <ul className="ayuda">
            <li>
              El CO₂ mínimo va de {CO2_MINIMO_PPM[0]} a {CO2_MINIMO_PPM[1]} ppm y queda al menos {CO2_MARGEN_PPM} ppm por debajo del máximo.
            </li>
            <li>A partir de {CO2_TECHO_PPM} ppm no se abre nunca y se ventila.</li>
            <li>Solo dosifica con la luz encendida según su horario, y nunca mientras se ventila.</li>
            <li>
              Si falla el sensor de CO₂ o la placa no tiene hora, se queda cerrada; tras {CO2_PULSOS_SIN_SUBIDA} pulsos sin que suba el CO₂,
              se bloquea hasta que alguien lo revise.
            </li>
          </ul>
        </div>
      </fieldset>
      <BarraAplicar
        enviando={f.enviando}
        modificado={f.modificado}
        cambios={cambiosDe(f.valores, f.valoresBase)}
        errores={f.hayErrores}
        deshacer={() => f.setValores(f.valoresBase)}
      />
      <MensajeResultado resultado={f.resultado} />
    </form>
  );
}

/** El botón que quita el bloqueo de la válvula: enseña la causa y qué revisar, y pide la contraseña de actualización. */
export function DesbloquearCo2({ estacionId, co2, guardada }: { estacionId: number; co2: EstadoCo2; guardada: boolean }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionDesbloqueo | null, FormData>(desbloquearCo2, null);
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="rearmar-bomba" data-desbloquear-co2>
      <Boton type="button" variante="peligro" onClick={() => setAbierto(true)} disabled={enviando}>
        Quitar el bloqueo
      </Boton>
      {abierto ? (
        <DialogoConfirmar
          titulo="¿Quitar el bloqueo de la válvula de CO₂?"
          confirmar="Sí, lo he revisado: quitar"
          cancelar="No, volver"
          peligro
          accion={accion}
          campos={{ estacion_id: estacionId }}
          extra={
            <CampoPrimitiva
              id="co2-clave"
              etiqueta="Contraseña de actualización de la estación"
              ayuda={
                guardada
                  ? "La web la tiene guardada: déjala vacía para usarla."
                  : "La que se puso en el portal de configuración de la caja. La web no la guarda."
              }
            >
              <input id="co2-clave" name="clave" type="password" required={!guardada} minLength={8} maxLength={64} autoComplete="off" />
            </CampoPrimitiva>
          }
          alConfirmar={() => setAbierto(false)}
          alCancelar={() => setAbierto(false)}
        >
          <p data-causa-bloqueo>
            <strong>Se bloqueó porque {textoCausaCo2(co2.causa)}.</strong>
          </p>
          <p>{revisarAntesDeDesbloquearCo2(co2.causa)}</p>
          <p>Volverá a dosificar sola, con la misma pausa y el mismo tope del día, y se bloqueará otra vez si pasa lo mismo.</p>
        </DialogoConfirmar>
      ) : null}
      <MensajeResultado resultado={resultado} enviando={enviando} esperando="Quitando el bloqueo…" />
    </div>
  );
}
