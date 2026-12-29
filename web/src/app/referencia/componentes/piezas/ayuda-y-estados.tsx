import { Ayuda, DetallesTecnicos, Explicacion, NoDisponible, EstadoVacio } from "@/app/componentes/compartidos";
import { GrupoMedidas, Medida } from "@/app/componentes/medida";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { BotonAyudaBloque, TextoAyudaBloque } from "@/app/componentes/ayuda-bloque";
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
          (<code>src/lib/glosario.ts</code>) con el teclado o el dedo, sin pasar el ratón. <code>Explicacion</code>{" "}
          es el cómo se lee de un bloque: en las vistas que pliegan las explicaciones («Por defecto») queda tras su
          «?», que la abre en su sitio, y en «Todo» va abierta; la <code>Ayuda</code> de una <code>Seccion</code> hace
          lo mismo tras el «?» del título. <code>BotonAyudaBloque</code> y{" "}
          <code>TextoAyudaBloque</code> (<code>ayuda-bloque.tsx</code>) son la ayuda única de un grupo de un formulario o de
          una página: un «?» junto al título con el texto y los términos del glosario en una sola ventana. <code>DetallesTecnicos</code> guarda, plegado en cualquier vista, lo que
          solo necesita quien instala la web (variables de entorno, rutas).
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
          <GrupoMedidas columnas={2} tamano="compacta" className="secundarias">
            <Medida
              magnitud="vpd"
              titulo={
                <>
                  VPD
                  <AyudaTermino clave="vpd" />
                </>
              }
              valor={0.42}
              unidad="kPa"
              decimales={2}
              tamano="compacta"
            />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo nombre={<code>Explicacion resumen=&quot;Cómo leerla&quot;</code>}>
          <p>Cosecha de cada oleada, en gramos.</p>
          <Explicacion resumen="Cómo leerla">
            <p className="meta">Cada barra es una oleada; la raya, la media de los cultivos cerrados de la especie.</p>
          </Explicacion>
        </Ejemplo>
        <Ejemplo nombre={<code>BotonAyudaBloque y TextoAyudaBloque</code>}>
          <p>
            Humedad relativa
            <BotonAyudaBloque id="catalogo-ayuda-bloque" nombre="Cómo regula: Humedad relativa" />
          </p>
          <TextoAyudaBloque id="catalogo-ayuda-bloque" titulo="Humedad relativa" terminos={[{ clave: "banda" }]}>
            <p>Los atomizadores encienden por debajo de la banda y apagan por encima.</p>
          </TextoAyudaBloque>
        </Ejemplo>
        <Ejemplo nombre={<code>DetallesTecnicos</code>}>
          <p>La web busca versiones nuevas una vez al día.</p>
          <DetallesTecnicos>
            <p className="meta">
              Se apaga con <code>SETOPS_BUSCAR_VERSIONES=no</code>.
            </p>
          </DetallesTecnicos>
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
