import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { RUTA_CATALOGO } from "../datos";
import { Ejemplo, Pieza } from "../pieza";
import { BotonEnlace } from "@/app/componentes/boton";
import { Chip } from "@/app/componentes/chip";

export function CatalogoPestanas() {
  return (
    <Pieza
      id="pestanas"
      origen={
        <>
          <code>CabeceraSeccion</code> (<code>cabecera-seccion.tsx</code>): la cabecera de cada sección, con su
          título, lo que va junto a él (<code>junto</code>), sus botones (<code>acciones</code>) y las pestañas de
          sus subsecciones (<code>pestanas</code>, <code>actual</code>); una pestaña puede llevar una <code>marca</code>
          (▲ aviso, ✕ peligro, ● info) si dentro hay algo pendiente. La primera subsección es la del día a
          día; las siguientes añaden profundidad; ← y → pasan de una a otra; se queda pegada arriba. Las
          pestañas son enlaces y la página marca la suya: funcionan sin JavaScript. En el móvil, la de la página
          ocupa dos filas: el título con lo de junto y un «⋯» que abre las acciones (un <code>popover</code>, también
          sin JavaScript), y las pestañas, que se desplazan; la línea de <code>debajo</code> va tras ella.
          Aquí, con <code>nivel=&#123;3&#125;</code> y <code>pegada=&#123;false&#125;</code> para enseñarla dentro
          de la página (así ni se pega ni le quita las flechas a la de arriba).
        </>
      }
    >
      <Ejemplo nombre="Con título, junto, una acción y tres pestañas">
        <CabeceraSeccion
          titulo="Cultivo de ejemplo"
          nivel={3}
          pegada={false}
          junto={<Chip tono="exito">En curso</Chip>}
          acciones={
            <BotonEnlace nativo href="#pestanas" variante="secundario" tamano="pequeno">
              Una acción
            </BotonEnlace>
          }
          pestanas={[
            { id: "resumen", titulo: "Resumen", href: `${RUTA_CATALOGO}#pestanas` },
            { id: "fases", titulo: "Fases", href: `${RUTA_CATALOGO}#panel-derecho` },
            { id: "diario", titulo: "Diario", href: `${RUTA_CATALOGO}#confirmacion` },
          ]}
          actual="resumen"
          etiqueta="Pestañas de ejemplo"
        />
      </Ejemplo>
      <Ejemplo nombre="Con marcas: algo pendiente dentro de una pestaña">
        <CabeceraSeccion
          titulo="caja1"
          nivel={3}
          pegada={false}
          pestanas={[
            { id: "ahora", titulo: "Ahora", href: `${RUTA_CATALOGO}#pestanas`, marca: { tono: "peligro", etiqueta: "1 grave" } },
            { id: "mantenimiento", titulo: "Mantenimiento", href: `${RUTA_CATALOGO}#tareas`, marca: { tono: "aviso", etiqueta: "1 mantenimiento vencido" } },
            { id: "registro", titulo: "Registro", href: `${RUTA_CATALOGO}#tabla`, marca: { tono: "info", etiqueta: "firmware nuevo" } },
          ]}
          actual="ahora"
          etiqueta="Pestañas con marcas"
        />
      </Ejemplo>
    </Pieza>
  );
}
