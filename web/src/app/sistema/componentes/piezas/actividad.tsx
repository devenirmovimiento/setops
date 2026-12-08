import { BloqueActividad } from "@/app/componentes/actividad";
import { calcularActividad, consumoVacio, type FilaActividad } from "@/lib/actividad";
import { Pieza } from "../pieza";

/**
 * Actividad de ejemplo: una semana con el atomizador A a ratos, el ventilador al 60 % de
 * potencia un cuarto de cada hora y el calentador de noche, el último día sin parar.
 */
const ACTIVIDAD = (() => {
  const desde_s = Date.UTC(2026, 10, 23) / 1000;
  const filas: FilaActividad[] = [];
  for (let i = 0; i < 7 * 24 * 60; i += 5) {
    const hora = Math.floor(i / 60) % 24;
    const atomizador = i % 30 < 5 ? 1 : 0;
    const ventilador = i % 60 < 15 ? 1 : 0;
    const calentador = i >= 6 * 24 * 60 || hora < 7 ? 1 : 0;
    // Una fila cada 5 min de ejemplo, repetida para los 5 minutos.
    for (let m = 0; m < 5; m++) {
      filas.push({
        t: desde_s + (i + m) * 60,
        minuto: true,
        on: { atomizador_a: atomizador, atomizador_b: null, ventilador, calentador },
        n: { atomizador_a: 1, atomizador_b: 0, ventilador: 1, calentador: 1 },
        carga: ventilador * 0.6,
        cargaN: 1,
        atomizadorAlguno: atomizador,
        pide: { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 },
      });
    }
  }
  const consumo = {
    ...consumoVacio(),
    atomizador_a: { potencia_w: 2, caudal_ml_h: 300 },
    ventilador: { potencia_w: 3, caudal_ml_h: null },
    calentador: { potencia_w: 25, caudal_ml_h: null },
  };
  const opciones = { desde_s, hasta_s: desde_s + 7 * 86_400, zona: "UTC" };
  return {
    con: calcularActividad(filas, { ...opciones, consumo, precio_kwh: 0.18 }),
    sin: calcularActividad(filas, opciones),
  };
})();

export function CatalogoActividad() {
  return (
    <Pieza
      id="actividad"
      origen={
        <>
          <code>BloqueActividad</code> y <code>GraficaBarrasDias</code> (<code>actividad.tsx</code>, con los cálculos
          de <code>src/lib/actividad.ts</code>): lo que trabajó cada salida en un periodo (tiempo encendida, encendidos,
          ciclo de trabajo y duración media), lo que destacar, y por día una gráfica de barras de cada salida. Con la
          potencia y el caudal puestos, la energía, el agua y el coste estimados, siempre con su dato de partida; sin
          ellos, solo los tiempos y la invitación a ponerlos.
        </>
      }
    >
      <BloqueActividad id="ejemplo-actividad" actividad={ACTIVIDAD.con} deposito={{ horas: 40, horasAlDia: 4, dias: 10 }} deposito_h={40} />
      <h3>Sin potencia ni caudal</h3>
      <BloqueActividad id="ejemplo-actividad-sin" actividad={ACTIVIDAD.sin} enlaceConsumo="/estaciones" graficas={false} etiqueta="Actividad de cada salida, sin consumo" />
    </Pieza>
  );
}
