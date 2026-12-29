import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { RUTA_CATALOGO } from "../datos";
import { Ejemplo, Pieza } from "../pieza";
import { BotonEnlace } from "@/app/componentes/boton";
import { Chip } from "@/app/componentes/chip";
import { SelectorCaja } from "@/app/componentes/selector-caja";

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
          día; las siguientes añaden profundidad; ← y → (o deslizar el dedo) pasan de una a otra; se queda pegada arriba. Las
          pestañas son enlaces y la página marca la suya: funcionan sin JavaScript; las acciones no las repiten. La de
          la página lleva un «⋯» (un <code>popover</code>, también sin JavaScript) con «Editar vista» y la pausa de la
          actualización. En el móvil ocupa dos filas: el título con lo de junto y el «⋯», que ahí abre también las
          acciones, y las pestañas, que se desplazan; la línea de <code>debajo</code> va tras ella.
          En la de una estación, con más de una caja, va junto al nombre el ▾ de <code>SelectorCaja</code>
          (<code>selector-caja.tsx</code>): abre otro <code>popover</code> con las demás cajas, cada una en la
          misma subsección y con sus alertas pendientes; sale sin barra lateral (hasta 56rem) y con una sola
          caja no se pinta. Con zonas las agrupa por zona (<code>zonas</code>), las que tienen alertas primero, y con
          más de ocho cajas lleva arriba un buscador por nombre. Aquí, con <code>nivel=&#123;3&#125;</code> y <code>pegada=&#123;false&#125;</code> para enseñarla dentro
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
      <Ejemplo nombre="Con más pestañas de las que caben: el borde se desvanece y trae la activa a la vista">
        <div className="ejemplo-estrecho">
          <CabeceraSeccion
            titulo="caja1"
            nivel={3}
            pegada={false}
            pestanas={[
              { id: "ahora", titulo: "Ahora", href: `${RUTA_CATALOGO}#pestanas` },
              { id: "historico", titulo: "Histórico", href: `${RUTA_CATALOGO}#grafica` },
              { id: "mantenimiento", titulo: "Mantenimiento", href: `${RUTA_CATALOGO}#tareas`, marca: { tono: "aviso", etiqueta: "1 mantenimiento vencido" } },
              { id: "configuracion", titulo: "Configuración", href: `${RUTA_CATALOGO}#tabla` },
              { id: "registro", titulo: "Registro", href: `${RUTA_CATALOGO}#panel-derecho` },
            ]}
            actual="registro"
            etiqueta="Pestañas que no caben"
          />
        </div>
      </Ejemplo>
      <Ejemplo nombre="Con el selector de caja: el ▾ junto al nombre abre las demás">
        <CabeceraSeccion
          titulo="caja1"
          nivel={3}
          pegada={false}
          junto={
            <SelectorCaja
              actual="caja1"
              id="selector-caja-ejemplo"
              siempre
              otras={[
                { id: 2, nombre: "caja2", href: `${RUTA_CATALOGO}#pestanas`, insignia: { texto: "2", etiqueta: "2 alertas activas", urgente: true } },
                { id: 3, nombre: "caja3", href: `${RUTA_CATALOGO}#pestanas`, zona: 1 },
                { id: 4, nombre: "caja4", href: `${RUTA_CATALOGO}#pestanas`, zona: 1, insignia: { texto: "1", etiqueta: "1 alerta activa", urgente: false } },
              ]}
              zonas={[{ id: 1, nombre: "Sala de incubación" }]}
            />
          }
          pestanas={[
            { id: "ahora", titulo: "Ahora", href: `${RUTA_CATALOGO}#pestanas` },
            { id: "historico", titulo: "Histórico", href: `${RUTA_CATALOGO}#grafica` },
          ]}
          actual="ahora"
          etiqueta="Pestañas con selector de caja"
        />
      </Ejemplo>
    </Pieza>
  );
}
