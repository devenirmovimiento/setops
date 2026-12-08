import { Insignia } from "@/app/componentes/compartidos";
import { Pieza } from "../pieza";

export function CatalogoTarjetas() {
  return (
    <Pieza
      id="tarjetas"
      origen={
        <>
          <code>.tarjeta</code>: una caja de papel con <code>.tarjeta-cabecera</code> (título e insignia),{" "}
          <code>dl.medidas</code> y <code>.pie-tarjeta</code>. <code>.tarjeta.caducada</code> es el último estado
          conocido de algo que ya no responde.
        </>
      }
    >
      <ul className="estaciones">
        <li className="tarjeta">
          <div className="tarjeta-cabecera">
            <h3>
              <a href="#tarjetas">caja1</a>
            </h3>
            <Insignia tono="bien">conectada</Insignia>
          </div>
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
          <ul className="actuadores">
            <li className="actuador encendido">
              <span>Ventilador</span> <span className="estado">encendido</span>{" "}
              <span className="detalle">renovando el aire</span>
            </li>
            <li className="actuador">
              <span>Atomizador A</span> <span className="estado">apagado</span>
            </li>
          </ul>
          <div className="pie-tarjeta">
            <span className="enlaces-tarjeta">
              <a href="#tarjetas" className="enlace-panel">
                Panel e histórico →
              </a>
            </span>
          </div>
        </li>
        <li className="tarjeta caducada">
          <div className="tarjeta-cabecera">
            <h3>
              <a href="#tarjetas">caja2</a>
            </h3>
            <Insignia tono="grave">sin conexión</Insignia>
          </div>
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
        </li>
      </ul>
    </Pieza>
  );
}
