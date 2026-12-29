import { Ejemplo, Pieza } from "../pieza";
import { Chip } from "@/app/componentes/chip";
import { CabeceraTarjeta, Tarjeta } from "@/app/componentes/tarjeta";
import { EstadoActuador } from "@/app/componentes/estado-actuador";
import { MedidasPrincipales } from "@/app/componentes/tarjeta-estado";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { contextoDe } from "@/lib/explicacion";
import type { EstadoGeneralCaja } from "@/lib/estado-general";
import type { Estacion } from "@/lib/estaciones";
import { TeselaCaja, type DatosCaja } from "@/app/panel-inicio";
import { CajasCompactas, type FilaCaja } from "@/app/componentes/cajas-compactas";
import { estadoResumen } from "@/lib/inicio";
import { AHORA_S, ZONA } from "../datos";
import { CONSIGNAS, ESTADO } from "./estado-estacion";

/** El último estado conocido de una caja que ya no responde. */
const CADUCADO: EstadoEstacion = { ...ESTADO, control: { humedad_pct: 88, co2_ppm: 640, temperatura_c: 18.9 } };

/** Una estación de ejemplo para las teselas de la portada. */
const estacion = (id: number, nombre: string): Estacion => ({
  id,
  mac: `aa:bb:cc:dd:ee:0${id}`,
  nombre,
  nombre_red: nombre,
  nombre_propio: false,
  direccion: `setops-${nombre}.local`,
  origen: "manual",
  version_firmware: "0.28.0",
  version_api: 1,
  hardware: null,
  capacidades: [],
  auth: "token",
  tiene_token: true,
  tiene_clave_ota: false,
  ota_auto: false,
  plazas: 1,
  zona_id: null,
  creada_en: "2026-11-01 10:00:00",
  actualizada_en: "2026-12-05 10:00:00",
  vista_en: "2026-12-05 10:00:00",
});

/** La caja sin agua: los atomizadores, parados por la salvaguarda (salen primero en la línea de salidas del móvil). */
const SIN_AGUA: EstadoEstacion = {
  ...ESTADO,
  actuadores: { ...ESTADO.actuadores, atomizador_a: { ...ESTADO.actuadores.atomizador_a, encendido: false, motivo: "sin_agua", encendido_s: 0 } },
};

const general = (nivel: EstadoGeneralCaja["nivel"], texto: string, motivos: string[]): EstadoGeneralCaja => ({ nivel, texto, motivos, detalles: [] });

/** La tesela de una caja de la portada en cada nivel de su estado general (y sin conexión). */
const TESELAS: DatosCaja[] = [
  tesela(1, "caja1", "conectada", general("bien", "En orden", ["Nada pendiente: sin alertas ni avisos"])),
  tesela(2, "caja2", "conectada", general("aviso", "1 aviso", ["Humedad baja en la caja"])),
  tesela(3, "caja3", "conectada", general("grave", "1 grave", ["Depósito sin agua"]), SIN_AGUA),
  tesela(4, "caja4", "conectada", general("parada", "En pausa", ["Pausa de mantenimiento"])),
  tesela(5, "caja5", "desconectada", general("grave", "No responde", ["No responde"])),
];

function tesela(id: number, nombre: string, conexion: DatosCaja["conexion"], g: EstadoGeneralCaja, estado: EstadoEstacion = ESTADO): DatosCaja {
  return {
    estacion: estacion(id, nombre),
    cultivos: [],
    conexion,
    estado,
    consignas: CONSIGNAS,
    alertas: 0,
    alertaGrave: g.nivel === "grave",
    general: g,
    deposito: { tipo: "sin-capacidad" },
  };
}

/** Las mismas cajas en la vista compacta, con zona, tendencias y cultivos. */
const FILAS: FilaCaja[] = TESELAS.map((t, i) => ({
  id: t.estacion.id,
  nombre: t.estacion.nombre,
  zona: i < 3 ? "Sala de incubación" : "Fructificación",
  conexion: t.conexion,
  general: {
    ...t.general,
    detalles: t.general.nivel === "bien" ? [] : t.general.motivos.map((m, n) => ({ clave: `m${n}`, gravedad: t.general.nivel === "grave" ? "grave" : "aviso", titulo: m, detalle: null, ir: null })),
  },
  resumen: estadoResumen(t.general, t.conexion),
  estado: t.estado,
  consignas: t.consignas,
  tendencias: { humedad: { sentido: "sube", porHora: 1.2 }, co2: { sentido: "baja", porHora: -40 }, temperatura: { sentido: "estable", porHora: 0 } },
  cultivos:
    i === 3
      ? []
      : [
          { id: 100 + i, nombre: "Shiitake · lote 02A", fase: "Incubación", dia: 13 },
          ...(i === 0 ? [{ id: 200, nombre: "Gírgola · lote 05B", fase: "Fructificación", dia: 4 }] : []),
        ],
}));

export function CatalogoTarjetas() {
  return (
    <Pieza
      id="tarjetas"
      origen={
        <>
          <code>Tarjeta</code> (<code>tarjeta.tsx</code>): la única caja de papel de la web, con su cabecera (
          <code>titulo</code>, lo que va <code>junto</code> y sus <code>acciones</code>) y su <code>pie</code>. Con{" "}
          <code>href</code> la tarjeta entera es un enlace (con <code>enlace=&quot;cabecera&quot;</code>, solo su cabecera). Variantes: <code>caducada</code> (el último estado conocido
          de algo que ya no responde), <code>destacada</code> (lo que está en curso), <code>aviso</code> (lo que pide
          atención) y <code>peligro</code> (lo grave). <code>CabeceraTarjeta</code> es su cabecera sola, para un bloque que no es una caja.
        </>
      }
    >
      <ul className="lista-limpia rejilla rejilla-ancha">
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
        <Tarjeta como="li" nivel={3} titulo="Depósito de caja3" variante="peligro">
          <p className="meta">
            <strong>✕ Sin agua:</strong> los atomizadores no echan niebla hasta que se rellene.
          </p>
        </Tarjeta>
      </ul>
      <div className="ejemplos">
        <Ejemplo
          nombre={
            <>
              <code>TeselaCaja</code> (portada), en cada nivel
            </>
          }
        >
          <p className="meta">
            La tesela de una caja en el inicio elige su variante por el estado general: <code>peligro</code> con algo grave,{" "}
            <code>aviso</code> con avisos, <code>caducada</code> sin conexión y normal lo demás. Con algo grave o un aviso, el estado
            se lee al tamaño del texto. En un hueco estrecho, las salidas son una línea: lo parado por una salvaguarda
            (caja3), lo encendido por su nombre y lo demás contado.
          </p>
          <div className="teselas-cajas">
            {TESELAS.map((caja) => (
              <TeselaCaja key={caja.estacion.id} caja={caja} ahora_s={AHORA_S} zona={ZONA} parametros={{}} arrastrable={false} oleadas={new Map()} lineas={new Map()} portadas={new Map()} />
            ))}
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>CabeceraTarjeta</code>}>
          <CabeceraTarjeta nivel={3} titulo="Mantenimiento" junto={<Chip tono="aviso">1 pendiente</Chip>} />
          <p className="meta">La cabecera de una tarjeta, sola, para un bloque que no es una caja.</p>
        </Ejemplo>
      </div>
      <div className="ejemplos-apilados pila hueco-6">
        <Ejemplo
          nombre={
            <>
              <code>CajasCompactas</code> (inicio con muchas cajas), una fila por caja
            </>
          }
        >
          <p className="meta">
            La vista compacta: el estado general (abre sus motivos), el nombre, la zona (<code>conZona</code>, si la lista no va
            agrupada), las tres medidas con su franja y su tendencia (<code>MedidaFila</code>), los cultivos como chips con su fase
            y lo que le pasa. Es una <code>Tabla</code>; en un hueco estrecho, cada caja es una ficha de tres líneas.
          </p>
          <CajasCompactas titulo="Cajas de ejemplo" conZona cajas={FILAS} />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
