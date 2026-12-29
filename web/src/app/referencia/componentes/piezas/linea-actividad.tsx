import { DiasActividad, ListaActividad } from "@/app/componentes/lista-actividad";
import { agruparPorDia, type EntradaActividad } from "@/lib/centro-actividad";
import { agruparRepetidas } from "@/lib/grupos-actividad";
import { AHORA_S, ZONA } from "../datos";
import { Ejemplo, Pieza } from "../pieza";

/** Entradas de ejemplo del centro de actividad: ids negativos, enlaces que no llevan a nada real. */
const LINEA_ACTIVIDAD: EntradaActividad[] = [
  {
    clave: "aa000000000001",
    ts: AHORA_S - 600,
    tipo: "alerta",
    nombre: "Alerta",
    gravedad: "grave",
    importante: true,
    texto: "Humedad fuera de consigna",
    detalle: "72 %, por debajo de 85 % (consigna 90 ± 5 %)",
    causa: "humedad:",
    fin: false,
    estacion: { id: -1, nombre: "Caja 1" },
    cultivo: null,
    enlace: null,
  },
  {
    clave: "an000000000002",
    ts: AHORA_S - 3600,
    tipo: "cosecha",
    nombre: "Cosecha",
    gravedad: "info",
    importante: false,
    texto: "Cosecha de 350 g: primera oleada",
    detalle: null,
    causa: null,
    fin: false,
    estacion: { id: -1, nombre: "Caja 1" },
    cultivo: { id: -1, nombre: "Ostra gris" },
    enlace: null,
  },
  {
    clave: "an000000000003",
    ts: AHORA_S - 26 * 3600,
    tipo: "incidencia",
    nombre: "Incidencia",
    gravedad: "aviso",
    importante: true,
    texto: "Moho verde en una esquina del bloque",
    detalle: null,
    causa: null,
    fin: false,
    estacion: { id: -2, nombre: "Caja 2" },
    cultivo: { id: -2, nombre: "Shiitake" },
    enlace: null,
  },
  {
    clave: "ev000000000004",
    ts: AHORA_S - 27 * 3600,
    tipo: "consignas",
    nombre: "Consignas por ciclo",
    gravedad: "info",
    importante: false,
    texto: "Ciclo día y noche: empieza la noche con el perfil «Fructificación»",
    detalle: null,
    causa: null,
    fin: false,
    estacion: { id: -2, nombre: "Caja 2" },
    cultivo: null,
    enlace: null,
  },
];

/** Lo mismo tres veces seguidas en la misma caja: sale como una fila que se despliega. */
const REPETIDAS: EntradaActividad[] = [0, 1, 2].map((i) => ({
  clave: `aa00000000001${i}`,
  ts: AHORA_S - 1380 - i * 3600,
  tipo: "alerta",
  nombre: "Alerta",
  gravedad: "aviso",
  importante: true,
  texto: "Calentador en tiempo máximo una y otra vez",
  detalle: `${3 + i} veces en 1 h: no consigue llegar a la consigna`,
  causa: "tiempo_maximo:calentador",
  fin: false,
  estacion: { id: -3, nombre: "Caja 3" },
  cultivo: null,
  enlace: null,
}));

export function CatalogoLineaActividad() {
  return (
    <Pieza
      id="linea-actividad"
      origen={
        <>
          <code>DiasActividad</code> y <code>ListaActividad</code> (<code>lista-actividad.tsx</code>): las entradas del
          centro de actividad, con el icono y el nombre de su tipo, qué pasó, dónde (cultivo y caja, enlazados) y
          cuándo. En la lista por días, lo importante lleva una raya de color a la izquierda; lo nuevo desde la
          última visita, el fondo verde. <code>ListaActividad</code> es la de «Lo último» del panel, con fecha y hora,
          y sin raya ni rótulo en color: es historia ya pasada y no compite con «Qué toca ahora».
          Las seguidas de la misma causa y caja (<code>agruparRepetidas</code>) van en una fila, con cuántas veces y
          cuándo fue la última, que se despliega para verlas todas.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre="Por días, con lo nuevo">
          <DiasActividad dias={agruparPorDia(LINEA_ACTIVIDAD.slice(0, 2), AHORA_S, ZONA)} zona={ZONA} nuevas />
          <DiasActividad dias={agruparPorDia(LINEA_ACTIVIDAD.slice(2), AHORA_S, ZONA)} zona={ZONA} />
        </Ejemplo>
        <Ejemplo nombre={<code>ListaActividad</code>}>
          <ListaActividad grupos={agruparRepetidas(LINEA_ACTIVIDAD.slice(0, 3))} zona={ZONA} />
        </Ejemplo>
        <Ejemplo nombre="Repetidas, en una sola fila">
          <ListaActividad grupos={agruparRepetidas(REPETIDAS)} zona={ZONA} ahora={AHORA_S} />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
