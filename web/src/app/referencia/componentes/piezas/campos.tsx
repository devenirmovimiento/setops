import { Boton } from "@/app/componentes/boton";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { Campo, CampoCasilla, ConUnidad, GrupoOpciones, Opcion } from "@/app/componentes/campo";
import { Ejemplo, Pieza, type PropsPieza } from "../pieza";
import { conRutaBase } from "@/lib/ruta-base";

export function CatalogoCampos({ ruta }: PropsPieza) {
  return (
    <Pieza
      id="campos"
      origen={
        <>
          Todo campo es <code>Campo</code> (etiqueta, control, <code>unidad</code>, <code>ayuda</code> y{" "}
          <code>error</code>), <code>CampoCasilla</code> o <code>GrupoOpciones</code> con <code>Opcion</code>, de{" "}
          <code>campo.tsx</code>, dentro de una rejilla <code>.campos</code>. El control va como hijo; el campo le pone el{" "}
          <code>id</code>, <code>aria-describedby</code> (ayuda y error) y, con error, <code>aria-invalid</code>.{" "}
          <code>estado=&quot;cambiado&quot;</code> marca lo que aún no se ha enviado y <code>obligatorio</code>, lo
          que no puede quedar vacío. Un grupo es un <code>&lt;fieldset&gt;</code> con su <code>&lt;legend&gt;</code>.
          La <code>unidad</code> va dentro del borde del campo y el control la lleva en su{" "}
          <code>aria-describedby</code>; <code>ConUnidad</code> hace lo mismo con un control suelto.
        </>
      }
    >
      {/* Un formulario que no se envía a ningún sitio: solo enseña los campos. */}
      <form className="formulario-consignas" action={conRutaBase(ruta + "#campos")} method="get">
        <fieldset>
          <legend>Humedad</legend>
          <p className="ayuda">La ayuda del grupo: qué hace la caja con estos valores.</p>
          <div className="campos">
            <Campo etiqueta="Objetivo" unidad="%" ayuda="Entre 40 y 99 %.">
              <input id="ej-objetivo" type="number" defaultValue={90} />
            </Campo>
            <Campo etiqueta="Banda (cambiado)" unidad="%" ayuda="Antes: 3 %." estado="cambiado">
              <input id="ej-banda" type="number" defaultValue={4} />
            </Campo>
            <Campo etiqueta="CO₂ máximo (no vale)" unidad="ppm" error="Entre 400 y 5000 ppm.">
              <input id="ej-maximo" type="number" defaultValue={90000} />
            </Campo>
          </div>
        </fieldset>
        <fieldset>
          <legend>Otros controles</legend>
          <div className="campos">
            <Campo etiqueta="Texto" obligatorio ayuda="Obligatorio: el asterisco es solo para la vista.">
              <input id="ej-nombre" type="text" defaultValue="Gírgola de ejemplo" />
            </Campo>
            <Campo etiqueta="Desplegable">
              <select id="ej-especie" defaultValue="girgola">
                <option value="girgola">Gírgola (Pleurotus ostreatus)</option>
                <option value="shiitake">Shiitake (Lentinula edodes)</option>
              </select>
            </Campo>
            <Campo etiqueta="Fecha">
              <input id="ej-fecha" type="date" defaultValue="2026-12-05" />
            </Campo>
            <Campo etiqueta="Texto largo" error="Escribe algo más de dos palabras.">
              <textarea id="ej-nota" rows={3} defaultValue="Primordios." />
            </Campo>
            <Campo etiqueta="Desactivado">
              <input id="ej-inactivo" type="text" defaultValue="No se puede cambiar" disabled />
            </Campo>
          </div>
          <CampoCasilla
            etiqueta="Esta caja lleva calentador"
            ayuda={
              <>
                <code>CampoCasilla</code>: la casilla a la izquierda, y a su lado la etiqueta con su ayuda.
              </>
            }
          >
            <input id="ej-casilla" type="checkbox" defaultChecked />
          </CampoCasilla>
          <CampoCasilla
            etiqueta="Autocalibración del sensor de CO₂"
            trasEtiqueta={<AyudaTermino clave="autocalibracion-co2" />}
            ayuda="Con ayuda larga: la casilla no encoge y mantiene su tamaño, la «?» queda en la línea de la etiqueta y este texto, que ocupa tres líneas o más en una pantalla estrecha, va debajo de las dos. Sirve para comprobar que ninguna casilla cambia de medida según lo que tenga al lado."
          >
            <input id="ej-casilla-larga" type="checkbox" defaultChecked />
          </CampoCasilla>
          <CampoCasilla etiqueta="Avisar al quedarse sin agua (cambiado)" estado="cambiado">
            <input id="ej-casilla-cambiada" type="checkbox" />
          </CampoCasilla>
          <CampoCasilla etiqueta="Tengo el relé conectado (no vale)" error="Sin relé, el calentador no se enciende.">
            <input id="ej-casilla-error" type="checkbox" />
          </CampoCasilla>
        </fieldset>
        <GrupoOpciones leyenda="Origen" radios ayuda="GrupoOpciones con radios: un radiogroup.">
          <Opcion etiqueta="Sin indicar">
            <input type="radio" name="ej-origen" value="" defaultChecked />
          </Opcion>
          <Opcion etiqueta="Otro cultivo">
            <input type="radio" name="ej-origen" value="cultivo" />
          </Opcion>
          <Opcion etiqueta="Lote externo">
            <input type="radio" name="ej-origen" value="lote" />
          </Opcion>
        </GrupoOpciones>
        <GrupoOpciones leyenda="Avisar por (no vale)" error="Elige al menos una forma de avisar.">
          <Opcion etiqueta="Correo">
            <input type="checkbox" name="ej-avisos" value="correo" />
          </Opcion>
          <Opcion etiqueta="Telegram">
            <input type="checkbox" name="ej-avisos" value="telegram" />
          </Opcion>
        </GrupoOpciones>
        <Ejemplo
          nombre={
            <>
              <code>accion</code>: un botón en la misma línea que el control
            </>
          }
        >
          <Campo
            etiqueta="Precio del kWh"
            ayuda="Vacío: sin coste."
            accion={
              <Boton type="button" variante="secundario">
                Guardar
              </Boton>
            }
          >
            <input id="ej-precio" type="text" inputMode="decimal" defaultValue="0,18" />
          </Campo>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>ConUnidad</code>: un control suelto (una celda, «cada 7 días») con lo de <code>antes</code> y su unidad
            </>
          }
        >
          <div className="repetir-cada">
            <ConUnidad antes="cada" unidad="días">
              <input name="ej-repetir" inputMode="numeric" defaultValue="7" aria-label="Cada cuántos días se repite" />
            </ConUnidad>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>.fila</code>: etiqueta, campo y botón en una línea; el campo se lleva el sitio que sobra
            </>
          }
        >
          <div className="fila">
            <label htmlFor="ej-direccion">Dirección</label>
            <input id="ej-direccion" type="text" placeholder="setops-caja1.local" />
            <Boton type="button">Añadir</Boton>
          </div>
        </Ejemplo>
      </form>
    </Pieza>
  );
}
