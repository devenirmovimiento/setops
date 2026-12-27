"use client";

// El formulario del deshumidificador (grupo `secado` de `PUT /api/funciones`), en «Luz, aire y bomba».
// Cuándo enciende lo dice la humedad máxima de las consignas; aquí, cómo se reparte con el ventilador
// y sus tiempos.

import { useEffect, useRef } from "react";
import { ORDENES_SECADO, SECADO_REPOSO_COMPRESOR_S } from "@/lib/api-estacion/secado";
import type { FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { AYUDAS_FUNCIONES, TEXTO_ORDEN_SECADO } from "@/lib/funciones-formulario";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { Aviso } from "./aviso";
import { BarraAplicar } from "./barra-aplicar";
import { Explicacion, MensajeResultado } from "./compartidos";
import Link from "./enlace";
import { Campo, cambiosDe, useFormularioGrupo } from "./formularios-funciones";

const AYUDA_ORDEN: Record<(typeof ORDENES_SECADO)[number], string> = {
  ventilar_primero: "Seca si un ciclo entero de ventilación no la ha bajado.",
  solo_secar: "El ventilador no mira la humedad; sigue con el CO₂, la temperatura y la renovación.",
  a_la_vez: "Ventila y seca en cuanto pasa del máximo.",
};

export function FormularioSecado({
  estacionId,
  funciones,
  maxima_pct,
  conVentilador,
}: {
  estacionId: number;
  funciones: FuncionesEstacion;
  /** La humedad máxima de las consignas: `null`, sin ella no seca; `undefined`, no se han leído. */
  maxima_pct?: number | null;
  /** La caja lleva algún ventilador de extracción. */
  conVentilador: boolean;
}) {
  const f = useFormularioGrupo("secado", funciones);
  const v = f.valores;
  // Como en el riego: un <select> controlado vuelve a su opción inicial al terminar la acción.
  const selector = useRef<HTMLSelectElement>(null);
  const marca = f.resultado?.marca;
  useEffect(() => {
    if (selector.current) selector.current.value = v.orden;
  }, [marca, v.orden]);
  const orden = ORDENES_SECADO.find((o) => o === v.orden);
  const numero = (k: "max_min" | "pausa_min", id: string) => (
    <input id={id} name={k} inputMode="decimal" autoComplete="off" value={v[k]} onChange={(e) => f.setValores((x) => ({ ...x, [k]: e.target.value }))} />
  );
  return (
    <form {...f.accion} className="formulario-consignas" data-funcion="secado" noValidate>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="grupo" value="secado" />
      <input type="hidden" name="original" value={JSON.stringify(f.base)} />
      <fieldset>
        <legend>Deshumidificador</legend>
        {maxima_pct === null ? (
          <Aviso tono="aviso" como="p" role="note" data-sin-maxima>
            Las consignas no tienen humedad máxima: sin ella no enciende nunca.{" "}
            <Link href={enlaceCon(rutaSeccion(estacionId, "consignas"), {}, "consignas")}>Ponerla en Consignas</Link>
          </Aviso>
        ) : maxima_pct !== undefined ? (
          <p className="ayuda" data-maxima>
            Seca cuando la humedad pasa del {maxima_pct.toLocaleString("es-ES")} %, el máximo de las consignas.
          </p>
        ) : null}
        <div className="campos">
          <Campo
            id="secado-orden"
            etiqueta="Cómo baja la humedad"
            ayuda={!conVentilador && v.orden !== "solo_secar" ? "Esta caja no lleva ventilador de extracción: seca directamente." : orden ? AYUDA_ORDEN[orden] : ""}
            errores={f.errorDe("secado.orden")}
            cambiado={v.orden !== f.valoresBase.orden}
          >
            <select ref={selector} id="secado-orden" name="orden" value={v.orden} onChange={(e) => f.setValores((x) => ({ ...x, orden: e.target.value }))}>
              {ORDENES_SECADO.map((o) => (
                <option key={o} value={o}>
                  {TEXTO_ORDEN_SECADO[o]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo
            id="secado-max"
            etiqueta="Tiempo máximo seguido"
            unidad="min"
            ayuda={AYUDAS_FUNCIONES.secado_max}
            errores={f.errorDe("secado.max_s")}
            cambiado={v.max_min !== f.valoresBase.max_min}
          >
            {numero("max_min", "secado-max")}
          </Campo>
          <Campo
            id="secado-pausa"
            etiqueta="Pausa al agotarlo"
            unidad="min"
            ayuda={AYUDAS_FUNCIONES.secado_pausa}
            errores={f.errorDe("secado.pausa_s")}
            cambiado={v.pausa_min !== f.valoresBase.pausa_min}
          >
            {numero("pausa_min", "secado-pausa")}
          </Campo>
        </div>
        <Explicacion>
          <p className="ayuda">
            Nunca va a la vez que un atomizador, y se apaga si falla el sensor de humedad o si la temperatura pasa de su
            máximo: secar calienta la caja. Entre dos arranques pasa siempre {SECADO_REPOSO_COMPRESOR_S / 60} min apagado, para no
            dañar su compresor. Si seca y la humedad no baja (suele ser el depósito lleno), deja de insistir, avisa y lo
            vuelve a intentar cada 30 min.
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
