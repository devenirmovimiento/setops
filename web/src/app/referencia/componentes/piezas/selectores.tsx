import { BarraFiltros } from "@/app/componentes/barra-filtros";
import { Boton } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { DesplegableCajas } from "@/app/componentes/desplegable-cajas";
import { Fecha } from "@/app/componentes/fecha";
import { BarraFiltroCajas } from "@/app/componentes/filtro-cajas";
import { BotonBorrar, MenuAcciones } from "@/app/componentes/menu-acciones";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";
import { SelectorZona } from "@/app/componentes/selector-zona";
import { leerFiltroCajas } from "@/lib/filtro-cajas";
import { leerFiltroZona, opcionesZona, type Zona } from "@/lib/zonas";
import { accionDeEjemplo } from "../acciones";
import { AHORA_S, ZONA } from "../datos";
import { Ejemplo, Pieza, type PropsPieza } from "../pieza";

/** Zonas y cajas de ejemplo para el selector de zona: dos zonas con cajas, una vacía y una caja sin zona. */
const ZONAS: Zona[] = [
  { id: 1, nombre: "Sala de incubación", orden: 1 },
  { id: 2, nombre: "Fructificación", orden: 2 },
  { id: 3, nombre: "Laboratorio", orden: 3 },
];
const CAJAS = [1, 1, 1, 2, 2, null].map((zona_id, i) => ({ id: i + 1, nombre: `Caja ${i + 1}`, zona_id }));

export function CatalogoSelectores({ ruta }: PropsPieza) {
  const aqui = `${ruta}#selectores`;
  return (
    <Pieza
      id="selectores"
      origen={
        <>
          Un concepto, una forma. <code>SelectorSegmentado</code> (<code>selector-segmentado.tsx</code>): elegir una
          opción que cambia lo que se ve (periodo, tipo, vista, cómo agrupar, el paso del zoom); cada opción es un
          enlace, la elegida lleva <code>aria-current</code> y una sin <code>href</code> sale inactiva. Con{" "}
          <code>elegidas</code> es de varias (las cajas y magnitudes del explorador): cada opción pone o quita la suya. <code>SelectorZona</code> (<code>selector-zona.tsx</code>) es
          el mismo selector para filtrar una lista de cajas por su zona (<code>?zona=&lt;id&gt;</code>, que lee{" "}
          <code>leerFiltroZona</code> de <code>lib/zonas.ts</code>): «Todas», cada zona con sus cajas y «Sin zona»; sin
          zonas creadas no pinta nada. <code>DesplegableCajas</code> (<code>desplegable-cajas.tsx</code>): elegir varias
          cajas cuando no caben en botones, con buscador y por zona (sus casillas son{" "}
          <code>ListaCajasElegibles</code>, que van también en un formulario mayor). Las pestañas de
          la cabecera son otra cosa: cambian de subsección. <code>BarraFiltros</code> (<code>barra-filtros.tsx</code>):
          el formulario GET con el que se filtra una lista, siempre con «Filtrar» y, si hay algo filtrado, «Quitar los
          filtros»; con <code>plegarEnEstrecho</code>, en el móvil sale plegada tras «Filtros». <code>BarraFiltroCajas</code>{" "}
          (<code>filtro-cajas.tsx</code>): esa barra con caja, zona y texto, la de las listas que juntan cosas de muchas cajas (Cultivos, el
          tablero por fase, Tareas y las alertas activas). <code>MenuAcciones</code> (<code>menu-acciones.tsx</code>): las acciones de una tarjeta o fila tras
          «⋯»; <code>BotonBorrar</code>, el «Borrar» de lo que va a la papelera (lo irreversible usa{" "}
          <code>BotonConfirmar</code>, con el mismo aspecto). <code>Fecha</code> (<code>fecha.tsx</code>): una fecha en
          un <code>&lt;time&gt;</code>, en uno de los estilos de <code>lib/fechas.ts</code>. Todo funciona sin
          JavaScript; aquí nada cambia ningún dato.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>SelectorSegmentado actual=&quot;7d&quot;</code>}>
          <SelectorSegmentado
            etiqueta="Periodo de ejemplo"
            actual="7d"
            desplazar={false}
            opciones={[
              { id: "24h", texto: "24 h", href: aqui },
              { id: "7d", texto: "7 días", href: aqui },
              { id: "30d", texto: "30 días", href: aqui },
            ]}
          />
        </Ejemplo>
        <Ejemplo nombre={<code>SelectorSegmentado sin actual, con una opción inactiva</code>}>
          <SelectorSegmentado
            etiqueta="Zoom de ejemplo"
            desplazar={false}
            opciones={[
              { id: "antes", texto: "← Antes", href: null },
              { id: "acercar", texto: "Acercar", href: aqui },
              { id: "despues", texto: "Después →", href: null },
            ]}
          />
        </Ejemplo>
        <Ejemplo nombre={<code>SelectorSegmentado elegidas (de varias)</code>}>
          <SelectorSegmentado
            etiqueta="Magnitudes de ejemplo"
            desplazar={false}
            elegidas={["humedad", "co2"]}
            opciones={[
              { id: "humedad", texto: "Humedad", href: aqui },
              { id: "temperatura", texto: "Temperatura", href: aqui },
              { id: "co2", texto: "CO₂", href: aqui },
            ]}
          />
        </Ejemplo>
        <Ejemplo nombre={<code>SelectorZona filtro (una zona elegida)</code>}>
          <SelectorZona ruta={aqui} opciones={opcionesZona(CAJAS, ZONAS)} filtro={leerFiltroZona("1", ZONAS)} etiqueta="Zona de ejemplo, con una elegida" data-ejemplo-zona="elegida" />
        </Ejemplo>
        <Ejemplo nombre={<code>SelectorZona sin filtro («Todas»)</code>}>
          <SelectorZona ruta={aqui} opciones={opcionesZona(CAJAS, ZONAS)} filtro={leerFiltroZona(undefined, ZONAS)} etiqueta="Zona de ejemplo, sin filtro" data-ejemplo-zona="todas" />
        </Ejemplo>
        <Ejemplo nombre={<code>DesplegableCajas zonas (con más de seis cajas)</code>}>
          <DesplegableCajas
            ruta={aqui}
            ocultos={[]}
            cajas={Array.from({ length: 12 }, (_, i) => ({ id: i + 1, nombre: `Caja ${i + 1}`, zona: i < 5 ? 1 : i < 11 ? 2 : null }))}
            zonas={ZONAS}
            elegidas={[1, 2, 7]}
            maximo={40}
            juntas={6}
            id="catalogo-desplegable-cajas"
          />
        </Ejemplo>
        <Ejemplo nombre={<code>BarraFiltros quitar</code>}>
          <BarraFiltros accion={aqui} etiqueta="Filtro de ejemplo" quitar={aqui} desplazar={false}>
            <Campo etiqueta="Texto">
              <input id="catalogo-filtro-q" type="search" name="q" defaultValue="humedad" />
            </Campo>
            <Campo etiqueta="Caja">
              <select id="catalogo-filtro-caja" name="caja" defaultValue="">
                <option value="">Todas</option>
                <option value="1">Caja 1</option>
              </select>
            </Campo>
            <fieldset>
              <legend>Tipo</legend>
              <CampoCasilla etiqueta="Nota">
                <input type="checkbox" name="tipo" value="nota" defaultChecked />
              </CampoCasilla>
              <CampoCasilla etiqueta="Cosecha">
                <input type="checkbox" name="tipo" value="cosecha" />
              </CampoCasilla>
            </fieldset>
          </BarraFiltros>
        </Ejemplo>
        <Ejemplo nombre={<code>BarraFiltroCajas filtro (una zona elegida)</code>}>
          <BarraFiltroCajas
            ruta={aqui}
            parametros={{}}
            etiqueta="Filtro por caja y zona de ejemplo"
            idBase="catalogo-cajas"
            estaciones={CAJAS}
            zonas={ZONAS}
            filtro={leerFiltroCajas({ zona: "1" }, CAJAS, ZONAS)}
          />
        </Ejemplo>
        <Ejemplo nombre={<code>MenuAcciones con BotonBorrar</code>}>
          <div className="fila">
            <span>Regar el bloque</span>
            <MenuAcciones nombre="la tarea de ejemplo">
              <form action={accionDeEjemplo}>
                <Boton type="submit" variante="discreto" tamano="pequeno">
                  Posponer 1 semana
                </Boton>
              </form>
              <BotonBorrar accion={accionDeEjemplo} campos={{ id: 1 }} objeto="la tarea de ejemplo" />
            </MenuAcciones>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>Fecha estilo=&quot;fecha&quot; | &quot;fechaHora&quot; | &quot;corta&quot; | ahora</code>}>
          <ul className="lista-limpia pila hueco-1">
            <li>
              <Fecha t={AHORA_S} zona={ZONA} />
            </li>
            <li>
              <Fecha t={AHORA_S} estilo="fechaHora" zona={ZONA} />
            </li>
            <li>
              <Fecha t={AHORA_S} estilo="corta" zona={ZONA} />
            </li>
            <li>
              <Fecha t={AHORA_S - 3 * 3600} ahora={AHORA_S} zona={ZONA} />
            </li>
          </ul>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
