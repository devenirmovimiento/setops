import { Ejemplo, Pieza } from "../pieza";
import { Chip } from "@/app/componentes/chip";
import { CabeceraTarjeta, Tarjeta } from "@/app/componentes/tarjeta";
import { EstadoActuador } from "@/app/componentes/estado-actuador";
import { MedidasPrincipales } from "@/app/componentes/tarjeta-estado";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { contextoDe } from "@/lib/explicacion";
import { CONSIGNAS, ESTADO } from "./estado-estacion";

/** El último estado conocido de una caja que ya no responde. */
const CADUCADO: EstadoEstacion = { ...ESTADO, control: { humedad_pct: 88, co2_ppm: 640, temperatura_c: 18.9 } };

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
          <MedidasPrincipales estado={ESTADO} consignas={CONSIGNAS} tamano="compacta" />
          <ul className="actuadores lista-limpia pila hueco-2">
            <EstadoActuador id="ventilador" actuador={ESTADO.actuadores.ventilador} contexto={contextoDe(ESTADO, CONSIGNAS)} />
            <EstadoActuador id="calentador" actuador={ESTADO.actuadores.calentador} contexto={contextoDe(ESTADO, CONSIGNAS)} />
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
          <MedidasPrincipales estado={CADUCADO} tamano="compacta" />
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
