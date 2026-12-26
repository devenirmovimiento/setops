import { GrupoMedidas, Medida, MedidaPeriodo } from "@/app/componentes/medida";
import { Minigrafica } from "@/app/componentes/minigrafica";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { AHORA_S, DIA_S, PUNTOS, ZONA } from "../datos";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { AvisoMedidasViejas, MedidasPrincipales } from "@/app/componentes/tarjeta-estado";
import { Ejemplo, Pieza } from "../pieza";
import type { Consignas } from "@/lib/api-estacion/tipos";
import { FranjasCajas, type CajaComparada } from "@/app/componentes/comparar-cajas";
import { CONSIGNAS, ESTADO } from "./estado-estacion";

/** Una caja de la comparación, con su estado de ejemplo y estas temperatura y CO₂. */
function cajaFranjas(id: number, nombre: string, consignas: Consignas, temperatura_c: number, co2_ppm: number): CajaComparada {
  const estado = { ...ESTADO, control: { ...ESTADO.control, temperatura_c, co2_ppm } };
  return {
    estacion: { id, nombre },
    conexion: "conectada",
    vivo: { estacionId: id, estado, consignas, ultimaRespuesta: null, consignasLeidas: null, ultimoIntento: null, error: null },
    historico: null,
  };
}

/** El último estado conocido de una caja que no responde: la humedad, fuera de su consigna. */
const CADUCADO = { ...ESTADO, control: { ...ESTADO.control, humedad_pct: 78.2 } };

/** Dos cajas con consignas distintas, para enseñar sus franjas con la escala común. */
const CAJAS_FRANJAS = [
  cajaFranjas(1, "Gírgolas", CONSIGNAS, 20.3, 720),
  cajaFranjas(2, "Shiitake", { ...CONSIGNAS, temperatura: { objetivo_c: 24, banda_c: 1 }, co2: { maximo_ppm: 1200 } }, 23.1, 1050),
];

/** Con máximos de humedad y temperatura: por encima, la caja ventila. */
const CON_MAXIMOS: Consignas = {
  ...CONSIGNAS,
  humedad: { ...CONSIGNAS.humedad, maxima_pct: 97 },
  temperatura: { ...CONSIGNAS.temperatura, maxima_c: 26 },
};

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
          límites, con su texto alternativo) y el objetivo. <code>minigrafica</code> añade las últimas 24 h y{" "}
          <code>tendencia</code>, junto al estado, hacia dónde va frente a media hora antes (↗ sube, ↘ baja, → estable;
          en <code>compacta</code>, solo la flecha y la palabra para lectores). Tres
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
        <Ejemplo nombre="Con un máximo que ventila: su raya, por encima de la banda">
          <GrupoMedidas columnas={2}>
            <Medida magnitud="humedad" titulo="Humedad" valor={98} unidad="%" decimales={1} consignas={CON_MAXIMOS} />
            <Medida magnitud="temperatura" titulo="Temperatura" valor={21.2} unidad="°C" decimales={1} consignas={CON_MAXIMOS} />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              Con <code>tendencia</code>: sube, baja o estable frente a media hora antes
            </>
          }
        >
          <GrupoMedidas>
            <Medida magnitud="humedad" titulo="Humedad" valor={85.4} unidad="%" decimales={1} consignas={CONSIGNAS} tendencia={{ sentido: "sube", porHora: 4.2 }} />
            <Medida magnitud="co2" titulo="CO₂" valor={720} unidad="ppm" decimales={0} consignas={CONSIGNAS} tendencia={{ sentido: "estable", porHora: 12 }} />
            <Medida magnitud="temperatura" titulo="Temperatura" valor={18.4} unidad="°C" decimales={1} consignas={CONSIGNAS} tendencia={{ sentido: "baja", porHora: -0.8 }} />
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
                tendencia={{ sentido: magnitud === "temperatura" ? "baja" : "estable", porHora: magnitud === "temperatura" ? -0.8 : 0 }}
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
            <MedidaPeriodo magnitud="humedad" titulo="Humedad" unidad="%" decimales={1} enConsignaPct={87} anteriorPct={84} periodoAnterior="las 24 h anteriores" media={91.2} minimo={84} maximo={96.1} />
            <MedidaPeriodo magnitud="co2" titulo="CO₂" unidad="ppm" decimales={0} enConsignaPct={99} anteriorPct={99.2} periodoAnterior="las 24 h anteriores" media={640} minimo={520} maximo={910} />
            <MedidaPeriodo magnitud="temperatura" titulo="Temperatura" unidad="°C" decimales={1} recortado enConsignaPct={null} media={20.8} minimo={19.6} maximo={22.4} />
          </GrupoMedidas>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>FranjasCajas</code> (<code>comparar-cajas.tsx</code>): las franjas de varias cajas con la escala común
            </>
          }
        >
          <FranjasCajas cajas={CAJAS_FRANJAS} />
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              Caducadas: en una <code>Tarjeta variante=&quot;caducada&quot;</code> con <code>AvisoMedidasViejas</code>
            </>
          }
        >
          <Tarjeta variante="caducada">
            <AvisoMedidasViejas desde={(AHORA_S - 3 * 3_600 - 12 * 60) * 1000} ahora={AHORA_S * 1000} zona={ZONA} />
            <MedidasPrincipales estado={CADUCADO} consignas={CONSIGNAS} />
          </Tarjeta>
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
