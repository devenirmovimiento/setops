import { Ejemplo, Pieza, type PropsPieza } from "../pieza";

export function CatalogoCampos({ ruta }: PropsPieza) {
  return (
    <Pieza
      id="campos"
      origen={
        <>
          Un campo es <code>.campo</code> (etiqueta, control y ayuda) dentro de una rejilla <code>.campos</code>. Con
          unidad, el control va en <code>.con-unidad</code>. <code>.cambiado</code> marca lo que aún no se ha
          enviado e <code>.invalido</code> lo que no vale. Un grupo es un <code>&lt;fieldset&gt;</code> con su{" "}
          <code>&lt;legend&gt;</code>.
        </>
      }
    >
      {/* Un formulario que no se envía a ningún sitio: solo enseña los campos. */}
      <form className="formulario-consignas" action={ruta + "#campos"} method="get">
        <fieldset>
          <legend>Humedad</legend>
          <p className="ayuda">La ayuda del grupo: qué hace la caja con estos valores.</p>
          <div className="campos">
            <div className="campo">
              <label htmlFor="ej-objetivo">Objetivo</label>
              <div className="con-unidad">
                <input id="ej-objetivo" type="number" defaultValue={90} aria-describedby="ej-objetivo-ayuda" />
                <span className="unidad">%</span>
              </div>
              <small id="ej-objetivo-ayuda" className="ayuda">
                Entre 40 y 99 %.
              </small>
            </div>
            <div className="campo cambiado">
              <label htmlFor="ej-banda">Banda (cambiado)</label>
              <div className="con-unidad">
                <input id="ej-banda" type="number" defaultValue={4} aria-describedby="ej-banda-ayuda" />
                <span className="unidad">%</span>
              </div>
              <small id="ej-banda-ayuda" className="ayuda">
                Antes: 3 %.
              </small>
            </div>
            <div className="campo invalido">
              <label htmlFor="ej-maximo">CO₂ máximo (no vale)</label>
              <div className="con-unidad">
                <input
                  id="ej-maximo"
                  type="number"
                  defaultValue={90000}
                  aria-invalid="true"
                  aria-describedby="ej-maximo-ayuda"
                />
                <span className="unidad">ppm</span>
              </div>
              <small id="ej-maximo-ayuda" className="error">
                Entre 400 y 5000 ppm.
              </small>
            </div>
          </div>
        </fieldset>
        <fieldset>
          <legend>Otros controles</legend>
          <div className="campos">
            <div className="campo">
              <label htmlFor="ej-nombre">Texto</label>
              <input id="ej-nombre" type="text" defaultValue="Gírgola de ejemplo" />
            </div>
            <div className="campo">
              <label htmlFor="ej-especie">Desplegable</label>
              <select id="ej-especie" defaultValue="girgola">
                <option value="girgola">Gírgola (Pleurotus ostreatus)</option>
                <option value="shiitake">Shiitake (Lentinula edodes)</option>
              </select>
            </div>
            <div className="campo">
              <label htmlFor="ej-fecha">Fecha</label>
              <input id="ej-fecha" type="date" defaultValue="2026-12-05" />
            </div>
            <div className="campo">
              <label htmlFor="ej-nota">Texto largo</label>
              <textarea id="ej-nota" rows={3} defaultValue="Primordios en los dos bloques." />
            </div>
            <div className="campo">
              <label htmlFor="ej-inactivo">Desactivado</label>
              <input id="ej-inactivo" type="text" defaultValue="No se puede cambiar" disabled />
            </div>
          </div>
          <div className="casilla">
            <input id="ej-casilla" type="checkbox" defaultChecked aria-describedby="ej-casilla-ayuda" />
            <div>
              <label htmlFor="ej-casilla">Esta caja lleva calentador</label>
              <small id="ej-casilla-ayuda" className="ayuda">
                <code>.casilla</code>: la casilla a la izquierda, y a su lado la etiqueta con su ayuda.
              </small>
            </div>
          </div>
        </fieldset>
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
            <button type="button">Añadir</button>
          </div>
        </Ejemplo>
      </form>
    </Pieza>
  );
}
