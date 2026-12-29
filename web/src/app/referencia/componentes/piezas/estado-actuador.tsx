import type { EstadoActuador as DatosActuador, FuncionSalida, MotivoActuador } from "@/lib/api-estacion/tipos";
import { EstadoActuador } from "@/app/componentes/estado-actuador";
import { EsquemaCaja } from "@/app/componentes/esquema-caja";
import { LucesAMano } from "@/app/componentes/luces-a-mano";
import { ResumenSalidas } from "@/app/componentes/resumen-salidas";
import { MenuSalida } from "@/app/componentes/menu-salida";
import type { OpcionesSalida } from "@/lib/menu-salida";
import { esquemaDeEstado, esquemaDePlaca } from "@/lib/esquema-caja";
import { contextoDe } from "@/lib/explicacion";
import { Ejemplo, Pieza } from "../pieza";
import { CONSIGNAS, ESTADO } from "./estado-estacion";

const salida = (encendido: boolean, motivo: MotivoActuador, extra: Partial<DatosActuador> = {}): DatosActuador => ({
  instalado: true,
  encendido,
  motivo,
  encendido_s: encendido ? 40 : 0,
  bloqueo_restante_s: 0,
  ...extra,
});

/** Una salida en cada estado y con cada motivo que cambia su aspecto. */
const CASOS: { id: string; nombre?: string; a: DatosActuador; caso: string }[] = [
  { id: "atomizador_a", a: salida(true, "bajo_consigna"), caso: "encendido" },
  { id: "ventilador", a: salida(true, "renovacion", { potencia_pct: 60 }), caso: "encendido con PWM" },
  { id: "calentador", a: salida(false, "en_consigna"), caso: "apagado" },
  { id: "atomizador_b", a: salida(false, "sin_agua"), caso: "apagado por una salvaguarda" },
  { id: "calentador", a: salida(false, "tiempo_maximo", { bloqueo_restante_s: 300 }), caso: "tiempo máximo" },
  { id: "atomizador_a", a: salida(false, "pausa"), caso: "pausado" },
  { id: "ventilador", a: salida(false, "fuera_de_servicio"), caso: "fuera de servicio" },
  { id: "ventilador", a: salida(true, "prueba"), caso: "en prueba" },
];

const funcion = (f: FuncionSalida) => ({ funcion: f });

/** Las funciones que añade `salidas_extra`, cada una con su icono. */
const FUNCIONES: { id: string; a: DatosActuador }[] = [
  { id: "luz", a: salida(true, "horario", funcion("luz")) },
  { id: "ventilador_int", a: salida(false, "en_consigna", funcion("recirculacion")) },
  { id: "bomba", a: salida(true, "rellenando", funcion("rellenado")) },
  { id: "bomba_riego", a: salida(true, "regando", funcion("riego")) },
  { id: "deshumidificador", a: salida(true, "humedad_alta", funcion("secado")) },
  { id: "frio", a: salida(true, "temperatura_alta", funcion("frio")) },
  { id: "valvula_co2", a: salida(true, "co2_bajo", funcion("co2")) },
  { id: "enchufe", a: salida(false, "en_consigna", funcion("otra")) },
];

/** Lo que ofrece el menú de una salida de ejemplo: el modo manual y las pruebas, disponibles. */
const opcionesDe = (id: string): OpcionesSalida => ({
  id,
  manual: { disponible: true, modo: "auto", instalada: true },
  prueba: { disponible: true, pega: null, enCurso: false, segundos: 5 },
});

export function CatalogoEstadoActuador() {
  const contexto = contextoDe(ESTADO, CONSIGNAS);
  const pausa = contextoDe({ ...ESTADO, pausa: { activa: true, restante_s: 600 } }, CONSIGNAS);
  const prueba = contextoDe({ ...ESTADO, prueba: { activa: true, actuador: "ventilador", restante_s: 4 } }, CONSIGNAS);
  // Una caja con ocho salidas, para ver cada función en el esquema.
  const ocho = {
    ...ESTADO,
    sensores: { ...ESTADO.sensores, deposito: { instalado: true, ok: true } },
    actuadores: {
      ...ESTADO.actuadores,
      atomizador_b: salida(false, "reposo"),
      calentador: salida(true, "bajo_consigna"),
      ...Object.fromEntries(FUNCIONES.map(({ id, a }) => [id, a])),
    },
  } as typeof ESTADO;
  const ctx = (a: DatosActuador) => (a.motivo === "pausa" ? pausa : a.motivo === "prueba" ? prueba : contexto);
  return (
    <Pieza
      id="estado-actuador"
      origen={
        <>
          <code>EstadoActuador</code> (<code>estado-actuador.tsx</code>): la única forma de pintar una salida. El icono
          de su función (<code>IconoSalida</code>), su nombre, su estado en palabra y forma (● encendido, ○ apagado, ‖
          pausado, ◆ en prueba) y el motivo breve; la frase entera de qué hace y por qué, al desplegarlo. En{" "}
          <code>forma=&quot;fila&quot;</code> va en la lista de salidas; en <code>forma=&quot;punto&quot;</code>, en línea
          (la vista de pared), y con <code>rotulo=&quot;estado&quot;</code> en una tabla que ya la nombra (placa,
          prueba de salidas). <code>ResumenSalidas</code> (<code>resumen-salidas.tsx</code>) las dice todas en una línea, para el
          móvil: lo parado o a mano, lo encendido y cuántas hay apagadas. <code>EsquemaCaja</code> (<code>esquema-caja.tsx</code>) dibuja la caja entera con sus
          salidas, generada de su composición (<code>src/lib/esquema-caja.ts</code>): en vivo en «Ahora», cada pieza
          en su estado y con su motivo al enfocarla; en estático en «Placa y composición». Con{" "}
          <code>menu</code>, el nombre despliega <code>MenuSalida</code> (<code>menu-salida.tsx</code>): el modo manual
          (Auto, Encendido, Apagado) y las dos pruebas de esa salida, con lo que no se puede ahora y por qué (
          <code>opcionesSalida</code>, <code>src/lib/menu-salida.ts</code>). En una luz, un tiempo y un
          brillo; <code>LucesAMano</code> (<code>luces-a-mano.tsx</code>) las junta todas en «Ahora», plegada mientras sigan
          su horario. Los dos piden la contraseña al pulsar, si la web no la tiene (<code>PedirClave</code>,{" "}
          <code>campo-clave-actualizacion.tsx</code>). Lo lleva cada salida en «Ahora» y en la
          tabla «Salidas» de «Placa y composición». En un hueco estrecho (el móvil), la lista va en una línea por
          salida y el dibujo mantiene su letra a 12 px de pantalla. Ahí, y en
          cualquier pantalla táctil (una tablet), sus piezas dejan de ser botones: no caben 44 px por pieza sin
          pisar la vecina, y su pista remite a la lista.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>forma=&quot;fila&quot;</code>}>
          <ul className="actuadores lista-limpia pila hueco-2">
            {CASOS.map(({ id, a, caso }) => (
              <EstadoActuador key={caso} id={id} actuador={a} contexto={ctx(a)} />
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre={<code>ResumenSalidas</code>}>
          <p>
            <ResumenSalidas estado={ocho} consignas={CONSIGNAS} />
          </p>
        </Ejemplo>
        <Ejemplo nombre={<><code>LucesAMano</code> con todas en su horario: plegada</>}>
          <LucesAMano
            estacionId={0}
            tieneClave
            luces={[
              { id: "luz_fria", nombre: "Luz blanca fría", modo: "auto", restante_s: 0, brillo_pct: null, ahora: "Encendida: dentro de su horario", regulable: true },
              { id: "luz_roja", nombre: "Luz roja", modo: "auto", restante_s: 0, brillo_pct: null, ahora: "Apagada: fuera de su horario", regulable: true },
            ]}
          />
        </Ejemplo>
        <Ejemplo nombre={<><code>LucesAMano</code> con una sola luz</>}>
          <LucesAMano
            estacionId={0}
            tieneClave
            luces={[{ id: "luz_roja", nombre: "Luz roja", modo: "auto", restante_s: 0, brillo_pct: null, ahora: "Apagada: fuera de su horario (enciende de 08:00 a 20:00)", regulable: false }]}
          />
        </Ejemplo>
        <Ejemplo nombre={<><code>LucesAMano</code> con una a mano: abierta</>}>
          <LucesAMano
            estacionId={0}
            tieneClave
            luces={[
              { id: "luz_fria", nombre: "Luz blanca fría", modo: "encendido", restante_s: 720, brillo_pct: 100, ahora: "Encendida a mano desde hace 3 min: vuelve a su horario en 12 min" },
              { id: "luz_roja", nombre: "Luz roja", modo: "auto", restante_s: 0, brillo_pct: null, ahora: "Apagada: fuera de su horario (enciende de 08:00 a 20:00)" },
            ]}
          />
        </Ejemplo>
        <Ejemplo nombre={<>Con <code>menu</code> (<code>MenuSalida</code>): toca el nombre</>}>
          <ul className="actuadores lista-limpia pila hueco-2">
            <EstadoActuador
              id="ventilador"
              actuador={salida(true, "manual")}
              contexto={contexto}
              menu={{
                estacionId: 0,
                tieneClave: true,
                opciones: {
                  id: "ventilador",
                  manual: { disponible: true, modo: "encendido", instalada: true },
                  prueba: { disponible: true, pega: "está a mano: vuelve a «Auto» para probarla", enCurso: false, segundos: 5 },
                },
              }}
            />
            <EstadoActuador
              id="calentador"
              actuador={salida(false, "en_consigna")}
              contexto={contexto}
              menu={{
                estacionId: 0,
                tieneClave: false,
                opciones: {
                  id: "calentador",
                  manual: { disponible: false, motivo: "el modo manual llega con el firmware 0.22.0: actualízalo en «Firmware»" },
                  prueba: { disponible: true, pega: null, enCurso: false, segundos: 5 },
                },
              }}
            />
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Con el detalle desplegado (vista a fondo) y las demás funciones">
          <ul className="actuadores lista-limpia pila hueco-2">
            {FUNCIONES.map(({ id, a }) => (
              <EstadoActuador key={id} id={id} actuador={a} contexto={contexto} detalleAbierto />
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre={<code>forma=&quot;punto&quot;</code>}>
          <ul className="lista-limpia fila hueco-4">
            {CASOS.map(({ id, a, caso }) => (
              <li key={caso}>
                <EstadoActuador id={id} actuador={a} contexto={ctx(a)} forma="punto" />
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre={<code>EsquemaCaja</code>}>
          <EsquemaCaja esquema={esquemaDeEstado(ocho, contextoDe(ocho, CONSIGNAS))} />
        </Ejemplo>
        <Ejemplo nombre={<>EsquemaCaja con <code>menus</code>: toca una pieza</>}>
          <EsquemaCaja
            esquema={esquemaDeEstado(ESTADO, contexto)}
            menus={(id) => ({ estacionId: 0, tieneClave: true, opciones: opcionesDe(id) })}
          />
        </Ejemplo>
        <Ejemplo nombre={<>En un móvil: rótulos a 12 px, el dibujo no se toca y remite a la lista, una salida por línea</>}>
          {/* Un hueco de móvil que es su propio contenedor `contenido`: se ve como en «Ahora» a 390 px. */}
          <div className="ejemplo-estrecho ejemplo-movil">
            <EsquemaCaja
              esquema={esquemaDeEstado(ocho, contextoDe(ocho, CONSIGNAS))}
              menus={(id) => ({ estacionId: 0, tieneClave: true, opciones: opcionesDe(id) })}
            />
            <ul className="actuadores lista-limpia pila hueco-2">
              {Object.entries(ocho.actuadores).map(([id, a]) => (
                <EstadoActuador
                  key={id}
                  id={id}
                  actuador={a}
                  contexto={contextoDe(ocho, CONSIGNAS)}
                  // Otro id para el ancla (`#salida-<id>`): las de los ejemplos de arriba ya lo llevan.
                  menu={{ estacionId: 0, tieneClave: true, opciones: opcionesDe(`${id}_movil`) }}
                />
              ))}
            </ul>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<><code>MenuSalida</code> suelto</>}>
          <MenuSalida estacionId={0} nombre="Enchufe" opciones={opcionesDe("enchufe")} tieneClave ahora="apagado · en consigna" />
        </Ejemplo>
        <Ejemplo nombre={<>EsquemaCaja estático (<code>esquemaDePlaca</code>)</>}>
          <EsquemaCaja
            esquema={esquemaDePlaca({
              salidas: Object.entries(ESTADO.actuadores).map(([id, a]) => ({ id, funcion: a.funcion ?? null, instalada: a.instalado })),
              sensores: [
                { id: "sht45", instalado: true, responde: null },
                { id: "scd40", instalado: true, responde: null },
              ],
            })}
          />
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>forma=&quot;punto&quot; rotulo=&quot;estado&quot;</code>
            </>
          }
        >
          <ul className="lista-limpia fila hueco-4">
            {CASOS.map(({ id, a, caso }) => (
              <li key={caso}>
                <EstadoActuador id={id} actuador={a} contexto={ctx(a)} forma="punto" rotulo="estado" />
              </li>
            ))}
          </ul>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
