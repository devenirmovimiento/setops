import { EnlacePanel } from "@/app/componentes/panel-derecho";
import { Pieza, type PropsPieza } from "../pieza";

export function CatalogoPanelDerecho({ ruta, parametros }: PropsPieza) {
  return (
    <Pieza
      id="panel-derecho"
      origen={
        <>
          <code>PanelDerecho</code> y <code>EnlacePanel</code> (<code>panel-derecho.tsx</code>): algo que se hace
          sin salir de la pantalla. Lo abre <code>?panel=</code> en la URL, así que funciona sin JavaScript; con
          él, se cierra con Escape y su ancho se cambia arrastrando el borde.
        </>
      }
    >
      <div className="fila">
        <EnlacePanel ruta={ruta} parametros={parametros} panel="ejemplo">
          Abrir el panel derecho
        </EnlacePanel>
      </div>
    </Pieza>
  );
}
