import { Ejemplo, Pieza } from "../pieza";
import { Chip } from "@/app/componentes/chip";
import { CabeceraTarjeta, Tarjeta } from "@/app/componentes/tarjeta";

export function CatalogoTarjetas() {
  return (
    <Pieza
      id="tarjetas"
      origen={
        <>
          <code>Tarjeta</code> (<code>tarjeta.tsx</code>): la única caja de papel de la web, con su cabecera (
          <code>titulo</code>, lo que va <code>junto</code> y sus <code>acciones</code>) y su <code>pie</code>. Con{" "}
          <code>href</code> la tarjeta entera es un enlace. Variantes: <code>caducada</code> (el último estado conocido
          de algo que ya no responde), <code>destacada</code> (lo que está en curso) y <code>aviso</code> (lo que pide
          atención). <code>CabeceraTarjeta</code> es su cabecera sola, para un bloque que no es una caja.
        </>
      }
    >
      <ul className="estaciones lista-limpia rejilla rejilla-ancha">
        <Tarjeta
          como="li"
          nivel={3}
          titulo={<a href="#tarjetas">caja1</a>}
          junto={<Chip tono="exito">conectada</Chip>}
          pie={
            <span className="enlaces-tarjeta">
              <a href="#tarjetas" className="enlace-panel">
                Panel e histórico →
              </a>
            </span>
          }
        >
          <p className="meta">192.168.1.40 · firmware 1.9.0</p>
          <dl className="medidas">
            <div>
              <dt>Humedad</dt>
              <dd>
                91,2<small> %</small>
              </dd>
              <dd className="frente-consigna">en consigna</dd>
              <dd className="objetivo-medida">objetivo 90 ± 3 %</dd>
            </div>
            <div>
              <dt>CO₂</dt>
              <dd>
                860<small> ppm</small>
              </dd>
              <dd className="frente-consigna fuera">por encima</dd>
              <dd className="objetivo-medida">máximo 800 ppm</dd>
            </div>
            <div>
              <dt>Temperatura</dt>
              <dd>
                19,6<small> °C</small>
              </dd>
              <dd className="frente-consigna">en consigna</dd>
              <dd className="objetivo-medida">objetivo 19,5 ± 1 °C</dd>
            </div>
          </dl>
          <ul className="actuadores lista-limpia pila hueco-2">
            <li className="actuador encendido">
              <span>Ventilador</span> <span className="estado">encendido</span>{" "}
              <span className="detalle">renovando el aire</span>
            </li>
            <li className="actuador">
              <span>Atomizador A</span> <span className="estado">apagado</span>
            </li>
          </ul>
        </Tarjeta>
        <Tarjeta
          como="li"
          variante="caducada"
          nivel={3}
          titulo={<a href="#tarjetas">caja2</a>}
          junto={<Chip tono="peligro">sin conexión</Chip>}
        >
          <p className="meta">Último estado conocido, de hace 2 h.</p>
          <dl className="medidas">
            <div>
              <dt>Humedad</dt>
              <dd>
                88,0<small> %</small>
              </dd>
            </div>
            <div>
              <dt>CO₂</dt>
              <dd>
                640<small> ppm</small>
              </dd>
            </div>
            <div>
              <dt>Temperatura</dt>
              <dd>
                18,9<small> °C</small>
              </dd>
            </div>
          </dl>
        </Tarjeta>
        <Tarjeta como="li" nivel={3} titulo="Gírgola de ejemplo" href="#tarjetas" variante="destacada" junto={<Chip tono="exito">en curso</Chip>}>
          <p className="meta">Variante enlace y destacada: toda la tarjeta lleva al cultivo.</p>
        </Tarjeta>
        <Tarjeta como="li" nivel={3} titulo="Filtro HEPA" variante="aviso">
          <p className="meta">
            <strong>Toca cambiarlo:</strong> lleva 2.100 h de las 2.000 que aguanta.
          </p>
        </Tarjeta>
      </ul>
      <div className="ejemplos">
        <Ejemplo nombre={<code>CabeceraTarjeta</code>}>
          <CabeceraTarjeta nivel={3} titulo="Mantenimiento" junto={<Chip tono="aviso">1 pendiente</Chip>} />
          <p className="meta">La cabecera de una tarjeta, sola, para un bloque que no es una caja.</p>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
