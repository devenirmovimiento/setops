import { GrupoMedidas, Medida, MedidaPeriodo } from "@/app/componentes/medida";
import { Minigrafica } from "@/app/componentes/minigrafica";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { AHORA_S, DIA_S, PUNTOS } from "../datos";
import { Ejemplo, Pieza } from "../pieza";
import { CONSIGNAS } from "./estado-estacion";

export function CatalogoMedida() {
  return (
    <Pieza
      id="medida"
      origen={
        <>
          <code>Medida</code> (<code>medida.tsx</code>): la única tesela de una lectura en vivo, siempre dentro de un{" "}
          <code>GrupoMedidas</code>. El valor grande con su unidad y el color de su magnitud; con <code>consignas</code>,
          su estado en palabra y forma (● en consigna, ▼ por debajo, ▲ por encima, ○ sin datos), el{" "}
          <strong>indicador de franja</strong> (la banda de la consigna, la raya del objetivo, la marca del valor y los
          límites, con su texto alternativo) y el objetivo. <code>minigrafica</code> añade las últimas 24 h. Tres
          tamaños: <code>compacta</code> (la tarjeta de una caja), <code>normal</code> (la estación) y{" "}
          <code>enorme</code> (la vista de pared). La lógica está en <code>src/lib/medida.ts</code>.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre="Los cuatro estados, tamaño normal">
          <GrupoMedidas columnas={2}>
            <Medida magnitud="humedad" titulo="Humedad" valor={90.4} unidad="%" decimales={1} consignas={CONSIGNAS} />
            <Medida magnitud="humedad" titulo="Humedad" valor={85.4} unidad="%" decimales={1} consignas={CONSIGNAS} />
            <Medida magnitud="temperatura" titulo="Temperatura" valor={22.3} unidad="°C" decimales={1} consignas={CONSIGNAS} />
            <Medida magnitud="co2" titulo="CO₂" valor={null} unidad="ppm" decimales={0} consignas={CONSIGNAS} />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo nombre="CO₂ (solo máximo) y fuera de la escala">
          <GrupoMedidas columnas={2}>
            <Medida magnitud="co2" titulo="CO₂" valor={720} unidad="ppm" decimales={0} consignas={CONSIGNAS} />
            <Medida magnitud="co2" titulo="CO₂" valor={1850} unidad="ppm" decimales={0} consignas={CONSIGNAS} />
            <Medida magnitud="temperatura" titulo="Temperatura" valor={12.1} unidad="°C" decimales={1} consignas={CONSIGNAS} />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>tamano=&quot;compacta&quot;</code> con <code>minigrafica</code>
            </>
          }
        >
          <GrupoMedidas tamano="compacta">
            {(
              [
                ["humedad", "Humedad", "humedad_pct", "%", 1, 0, 4, "hr", 85.4],
                ["co2", "CO₂", "co2_ppm", "ppm", 0, 0, 200, "co2", 720],
                ["temperatura", "Temperatura", "temperatura_c", "°C", 1, 1, 2, "temp", 19.6],
              ] as const
            ).map(([magnitud, titulo, campo, unidad, decimales, decimalesMini, minimoRango, tono, valor]) => (
              <Medida
                key={magnitud}
                magnitud={magnitud}
                titulo={titulo}
                valor={valor}
                unidad={unidad}
                decimales={decimales}
                consignas={CONSIGNAS}
                tamano="compacta"
                minigrafica={
                  <Minigrafica
                    serie={PUNTOS.map((p) => ({ t: p.t, v: p[campo] }))}
                    desde_s={AHORA_S - DIA_S}
                    hasta_s={AHORA_S}
                    unidad={unidad}
                    decimales={decimalesMini}
                    minimoRango={minimoRango}
                    tono={tono}
                  />
                }
              />
            ))}
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo nombre={<><code>MedidaPeriodo</code>: el tiempo en consigna de un periodo («Histórico»)</>}>
          <GrupoMedidas>
            <MedidaPeriodo magnitud="humedad" titulo="Humedad" unidad="%" decimales={1} enConsignaPct={87} media={91.2} minimo={84} maximo={96.1} />
            <MedidaPeriodo magnitud="co2" titulo="CO₂" unidad="ppm" decimales={0} enConsignaPct={99} media={640} minimo={520} maximo={910} />
            <MedidaPeriodo magnitud="temperatura" titulo="Temperatura" unidad="°C" decimales={1} recortado enConsignaPct={null} media={20.8} minimo={19.6} maximo={22.4} />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo nombre="Sin consignas: el valor y una nota (fuera de servicio)">
          <GrupoMedidas columnas={2}>
            <Medida magnitud="humedad" titulo="Humedad" valor={88} unidad="%" decimales={1} nota="fuera de servicio" />
            <Medida magnitud="temperatura" titulo="Temperatura" valor={19.6} unidad="°C" decimales={1} />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo nombre="Secundarias: sin consigna, con su «?» o con signo">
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
            <Medida magnitud="sustrato-aire" titulo="Sustrato frente al aire" valor={1.4} unidad="°C" decimales={1} tamano="compacta" conSigno />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>tamano=&quot;enorme&quot;</code>: la vista de pared
            </>
          }
        >
          <div className="catalogo-pared">
            <GrupoMedidas columnas={1} tamano="enorme">
              <Medida magnitud="humedad" titulo="Humedad" valor={84} unidad="%" decimales={0} consignas={CONSIGNAS} tamano="enorme" />
              <Medida magnitud="temperatura" titulo="Temperatura" valor={20.2} unidad="°C" decimales={1} consignas={CONSIGNAS} tamano="enorme" />
            </GrupoMedidas>
          </div>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
