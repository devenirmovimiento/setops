// La vista de actividad del explorador (/graficas?tipo=actividad): cuánto trabajó cada
// salida de cada caja por día en lo visible, con el agua y la energía estimadas
// (src/lib/actividad.ts). Con un cultivo, cada caja cuenta solo durante su estancia y arriba
// va lo que le toca a él, repartido con los cultivos que compartían la caja. La página
// (page.tsx) pone el formulario, que es el mismo que el de las demás vistas.

import Link from "@/app/componentes/enlace";
import { rutaPlaca } from "@/lib/secciones-estacion";
import { textoAgua, textoCoste, textoEnergia } from "@/lib/actividad";
import type { DatosActividadExplorador } from "@/lib/actividad-datos";
import { enlaceExplorador } from "@/lib/explorador";
import { fechaHora } from "@/lib/grafica";
import { BloqueActividad } from "../componentes/actividad";
import { Seccion, EstadoVacio } from "../componentes/compartidos";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";

export function SeccionActividad({ datos, zona }: { datos: DatosActividadExplorador; zona: string }) {
  const { estado, visible, cultivo, consumoCultivo } = datos;
  if (datos.cajas.length === 0) {
    return (
      <Seccion id="graficas" titulo="Gráficas" tituloSoloLector>
        <EstadoVacio>No hay nada que enseñar con lo elegido.</EstadoVacio>
      </Seccion>
    );
  }
  return (
    <Seccion id="graficas" className="actividad" data-tipo="actividad" data-desde={visible.desde_s} data-hasta={visible.hasta_s} titulo={<>{cultivo ? `«${cultivo.nombre}»: ` : ""}actividad del {fechaHora(visible.desde_s, zona)} al {fechaHora(visible.hasta_s, zona)}</>} acciones={<SelectorSegmentado
          etiqueta="Otras vistas de este periodo"
          desplazar={false}
          opciones={[
            { id: "lineas", texto: "Ver las líneas", href: enlaceExplorador(estado, { tipo: "lineas" }) },
            ...(estado.zoom !== null ? [{ id: "todo", texto: "Ver todo el periodo", href: enlaceExplorador(estado, { zoom: null }) }] : []),
          ]}
        />}>
      <p className="meta">
        Por día (medianoche a medianoche en la zona {zona}): cuánto tiempo estuvo encendida cada salida, cuántas veces se
        encendió y qué parte del tiempo con dato. La energía y el agua son estimaciones con la potencia y el caudal
        puestos en la ficha de cada placa.
      </p>
      {cultivo && consumoCultivo && (consumoCultivo.energia_kwh !== null || consumoCultivo.agua_l !== null) ? (
        <p className="meta" data-consumo-cultivo>
          Le toca a «{cultivo.nombre}» en este periodo:{" "}
          {[
            consumoCultivo.energia_kwh !== null ? `≈ ${textoEnergia(consumoCultivo.energia_kwh)}` : null,
            consumoCultivo.agua_l !== null ? `≈ ${textoAgua(consumoCultivo.agua_l)} de agua` : null,
            consumoCultivo.coste !== null ? `unos ${textoCoste(consumoCultivo.coste)} de electricidad` : null,
          ]
            .filter(Boolean)
            .join(", ")}
          {consumoCultivo.compartido ? " (con la caja compartida parte del tiempo: se reparte a partes iguales)" : ""}. Lo de
          cada caja, abajo, cuenta solo mientras estaba en ella, sin repartir.
        </p>
      ) : null}
      {datos.cajas.map((c) => (
        <div key={c.id} data-actividad-caja={c.id}>
          <h3>
            <Link href={`/estaciones/${c.id}/historico#actividad`}>{c.nombre}</Link>
          </h3>
          <BloqueActividad
            id={`actividad-e${c.id}`}
            actividad={c.actividad}
            enlaceConsumo={`${rutaPlaca(c.id)}#consumo`}
            deposito={cultivo ? null : c.actividad.deposito}
            deposito_h={cultivo ? 0 : c.actividad.deposito_h}
            etiqueta={`Actividad de cada salida de ${c.nombre}`}
          />
        </div>
      ))}
    </Seccion>
  );
}
