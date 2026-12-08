import { Ayuda, NoDisponible, EstadoVacio } from "@/app/componentes/compartidos";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { Ejemplo, Pieza } from "../pieza";
import { BotonEnlace } from "@/app/componentes/boton";

export function CatalogoAyudaYEstados() {
  return (
    <Pieza
      id="ayuda-y-estados"
      origen={
        <>
          Tres textos que no se mezclan (<code>compartidos.tsx</code>): <code>Ayuda</code> explica una sección,{" "}
          <code>EstadoVacio</code> dice que no hay nada y <code>NoDisponible</code>, que algo no se puede usar ahora y por
          qué. <code>EstadoVacio</code> distingue «todavía» de «con este filtro» (<code>motivo</code>) y, en una pantalla,
          lleva para qué sirve (<code>para</code>), la primera acción (<code>accion</code>) y un dibujo
          (<code>dibujo</code>: una escena o una especie de <code>ilustracion.tsx</code>; por defecto, «sin datos»). <code>AyudaTermino</code>{" "}
          (<code>ayuda-termino.tsx</code>) es el «?» junto a un término: despliega su definición del glosario
          (<code>src/lib/glosario.ts</code>) con el teclado o el dedo, sin pasar el ratón.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>Ayuda</code>}>
          <Ayuda>Lo que la caja intenta mantener. Se cambia aquí y se guarda en la estación.</Ayuda>
        </Ejemplo>
        <Ejemplo nombre={<code>EstadoVacio</code>}>
          <EstadoVacio>Todavía no hay ningún cultivo.</EstadoVacio>
        </Ejemplo>
        <Ejemplo nombre={<code>EstadoVacio motivo=&quot;filtro&quot;</code>}>
          <EstadoVacio motivo="filtro">Ningún cultivo pasa el filtro.</EstadoVacio>
        </Ejemplo>
        <Ejemplo nombre={<code>EstadoVacio para accion</code>}>
          <div inert>
            <EstadoVacio
              para="Cada cultivo es un lote en una caja, de su inicio a su cierre."
              accion={
                <BotonEnlace nativo href="#ayuda-y-estados">
                  Empezar un cultivo
                </BotonEnlace>
              }
            >
              Ninguna estación tiene un cultivo en curso.
            </EstadoVacio>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>EstadoVacio dibujo=&quot;en-orden&quot;</code>}>
          <EstadoVacio dibujo="en-orden">No hay tareas pendientes.</EstadoVacio>
        </Ejemplo>
        <Ejemplo nombre={<code>EstadoVacio dibujo=&quot;sin-cultivos&quot; accion</code>}>
          <div inert>
            <EstadoVacio
              dibujo="sin-cultivos"
              accion={
                <BotonEnlace nativo href="#ayuda-y-estados" variante="secundario">
                  Empezar un cultivo aquí
                </BotonEnlace>
              }
            >
              No hay ningún cultivo en curso en esta estación.
            </EstadoVacio>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>AyudaTermino</code>}>
          <dl className="medidas secundarias">
            <div>
              <dt>
                VPD
                <AyudaTermino clave="vpd" />
              </dt>
              <dd>
                0,42<small> kPa</small>
              </dd>
            </div>
          </dl>
        </Ejemplo>
        <Ejemplo nombre={<code>NoDisponible</code>}>
          <NoDisponible>La estación no responde: las consignas no se pueden cambiar hasta que vuelva.</NoDisponible>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              Ayuda de un campo: <code>small.ayuda</code>; un dato secundario: <code>.meta</code>
            </>
          }
        >
          <small className="ayuda">Entre 40 y 99 %.</small>
          <p className="meta">192.168.1.40 · firmware 1.9.0 · descubierta por mDNS</p>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
