import { DiasActividad, ListaActividad } from "@/app/componentes/lista-actividad";
import { agruparPorDia, type EntradaActividad } from "@/lib/centro-actividad";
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
    texto: "Humedad baja: 72 % durante 20 min, por debajo de la banda",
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
    estacion: { id: -2, nombre: "Caja 2" },
    cultivo: null,
    enlace: null,
  },
];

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
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre="Por días, con lo nuevo">
          <DiasActividad dias={agruparPorDia(LINEA_ACTIVIDAD.slice(0, 2), AHORA_S, ZONA)} zona={ZONA} nuevas />
          <DiasActividad dias={agruparPorDia(LINEA_ACTIVIDAD.slice(2), AHORA_S, ZONA)} zona={ZONA} />
        </Ejemplo>
        <Ejemplo nombre={<code>ListaActividad</code>}>
          <ListaActividad entradas={LINEA_ACTIVIDAD.slice(0, 3)} zona={ZONA} />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
