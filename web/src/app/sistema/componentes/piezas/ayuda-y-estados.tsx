import { Ayuda, NoDisponible, Vacio } from "@/app/componentes/compartidos";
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
          <code>Vacio</code> dice que no hay nada y <code>NoDisponible</code>, que algo no se puede usar ahora y por
          qué. <code>Vacio</code> distingue «todavía» de «con este filtro» (<code>motivo</code>) y, en una pantalla,
          lleva para qué sirve (<code>para</code>) y la primera acción (<code>accion</code>). <code>AyudaTermino</code>{" "}
          (<code>ayuda-termino.tsx</code>) es el «?» junto a un término: despliega su definición del glosario
          (<code>src/lib/glosario.ts</code>) con el teclado o el dedo, sin pasar el ratón.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>Ayuda</code>}>
          <Ayuda>Lo que la caja intenta mantener. Se cambia aquí y se guarda en la estación.</Ayuda>
        </Ejemplo>
        <Ejemplo nombre={<code>Vacio</code>}>
          <Vacio>Todavía no hay ningún cultivo.</Vacio>
        </Ejemplo>
        <Ejemplo nombre={<code>Vacio motivo=&quot;filtro&quot;</code>}>
          <Vacio motivo="filtro">Ningún cultivo pasa el filtro.</Vacio>
        </Ejemplo>
        <Ejemplo nombre={<code>Vacio para accion</code>}>
          <div inert>
            <Vacio
              para="Cada cultivo es un lote en una caja, de su inicio a su cierre."
              accion={
                <BotonEnlace nativo href="#ayuda-y-estados">
                  Empezar un cultivo
                </BotonEnlace>
              }
            >
              Ninguna estación tiene un cultivo en curso.
            </Vacio>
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
