"use client";

// El formulario del aparato de frío (grupo `frio` de `PUT /api/funciones`), en «Luz, aire y bomba».
// Cuándo enciende lo dice la temperatura máxima de las consignas; aquí, cómo se reparte con el ventilador
// y sus tiempos.

import { useEffect, useRef } from "react";
import { FRIO_MINIMO_ENCENDIDO_S, FRIO_REPOSO_COMPRESOR_S, FRIO_SUELO_C, ORDENES_FRIO } from "@/lib/api-estacion/frio";
import type { FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { AYUDAS_FUNCIONES, TEXTO_ORDEN_FRIO } from "@/lib/funciones-formulario";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { Aviso } from "./aviso";
import { BarraAplicar } from "./barra-aplicar";
import { Explicacion, MensajeResultado } from "./compartidos";
import Link from "./enlace";
import { Campo, cambiosDe, useFormularioGrupo } from "./formularios-funciones";

const AYUDA_ORDEN: Record<(typeof ORDENES_FRIO)[number], string> = {
  ventilar_primero: "Enfría si un ciclo entero de ventilación no la ha bajado. Si fuera hace más calor que dentro, mejor «Solo enfriar».",
  solo_enfriar: "El ventilador no mira la temperatura; sigue con el CO₂, la humedad y la renovación.",
  a_la_vez: "Ventila y enfría en cuanto pasa del máximo.",
};

export function FormularioFrio({
  estacionId,
  funciones,
  maxima_c,
  conVentilador,
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** La temperatura máxima de las consignas: `null`, sin ella no enfría; `undefined`, no se han leído. */
  maxima_c?: number | null;
  /** La caja lleva algún ventilador de extracción. */
  conVentilador: boolean;
}) {
  const f = useFormularioGrupo("frio", funciones);
  const v = f.valores;
  // Como en el riego: un <select> controlado vuelve a su opción inicial al terminar la acción.
  const selector = useRef<HTMLSelectElement>(null);
  const marca = f.resultado?.marca;
  useEffect(() => {
    if (selector.current) selector.current.value = v.orden;
  }, [marca, v.orden]);
  const orden = ORDENES_FRIO.find((o) => o === v.orden);
  const numero = (k: "max_min" | "pausa_min", id: string) => (
    <input id={id} name={k} inputMode="decimal" autoComplete="off" value={v[k]} onChange={(e) => f.setValores((x) => ({ ...x, [k]: e.target.value }))} />
  );
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="frio" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="frio" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>Frío</legend>
        {maxima_c === null ? (
          <Aviso tono="aviso" como="p" role="note" data-sin-maxima>
            Las consignas no tienen temperatura máxima: sin ella no enciende nunca.{" "}
            <Link href={enlaceCon(rutaSeccion(estacionId, "consignas"), {}, "consignas")}>Ponerla en Consignas</Link>
          </Aviso>
        ) : maxima_c !== undefined ? (
          <p className="ayuda" data-maxima>
            Enfría cuando la temperatura pasa de {maxima_c.toLocaleString("es-ES")} °C, el máximo de las consignas.
          </p>
        ) : null}
        <div className="campos">
          <Campo
            id="frio-orden"
            etiqueta="Cómo baja la temperatura"
            ayuda={!conVentilador && v.orden !== "solo_enfriar" ? "Esta caja no lleva ventilador de extracción: enfría directamente." : orden ? AYUDA_ORDEN[orden] : ""}
            errores={f.errorDe("frio.orden")}
            cambiado={v.orden !== f.valoresBase.orden}
          >
            <select ref={selector} id="frio-orden" name="orden" value={v.orden} onChange={(e) => f.setValores((x) => ({ ...x, orden: e.target.value }))}>
              {ORDENES_FRIO.map((o) => (
                <option key={o} value={o}>
                  {TEXTO_ORDEN_FRIO[o]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo
            id="frio-max"
            etiqueta="Tiempo máximo seguido"
            unidad="min"
            ayuda={AYUDAS_FUNCIONES.frio_max}
            errores={f.errorDe("frio.max_s")}
            cambiado={v.max_min !== f.valoresBase.max_min}
          >
            {numero("max_min", "frio-max")}
          </Campo>
          <Campo
            id="frio-pausa"
            etiqueta="Pausa al agotarlo"
            unidad="min"
            ayuda={AYUDAS_FUNCIONES.frio_pausa}
            errores={f.errorDe("frio.pausa_s")}
            cambiado={v.pausa_min !== f.valoresBase.pausa_min}
          >
            {numero("pausa_min", "frio-pausa")}
          </Campo>
        </div>
        <Explicacion>
          <p className="ayuda">
            Nunca va a la vez que un calentador, se apaga si falla el sensor de temperatura y no enfría a {FRIO_SUELO_C} °C o
            menos. Con compresor pasa siempre {FRIO_REPOSO_COMPRESOR_S / 60} min apagado entre dos arranques y, una vez en marcha, no
            para antes de {FRIO_MINIMO_ENCENDIDO_S / 60} min salvo por seguridad. Si enfría y la temperatura no baja, deja de insistir,
            avisa y lo vuelve a intentar cada 30 min. Al enfriar condensa agua: la web avisa si la caja se acerca a su punto de
            rocío.
          </p>
        </Explicacion>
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
