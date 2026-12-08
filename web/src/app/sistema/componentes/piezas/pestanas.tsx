import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Insignia } from "@/app/componentes/compartidos";
import { RUTA_CATALOGO } from "../datos";
import { Ejemplo, Pieza } from "../pieza";
import { BotonEnlace } from "@/app/componentes/boton";

export function CatalogoPestanas() {
  return (
    <Pieza
      id="pestanas"
      origen={
        <>
          <code>CabeceraSeccion</code> (<code>cabecera-seccion.tsx</code>): la cabecera de cada sección, con su
          título, lo que va junto a él (<code>junto</code>), sus botones (<code>acciones</code>) y las pestañas de
          sus subsecciones (<code>pestanas</code>, <code>actual</code>). La primera subsección es la del día a
          día; las siguientes añaden profundidad; ← y → pasan de una a otra; se queda pegada arriba. Las
          pestañas son enlaces y la página marca la suya: funcionan sin JavaScript.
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
          junto={<Insignia tono="bien">En curso</Insignia>}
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
    </Pieza>
  );
}
