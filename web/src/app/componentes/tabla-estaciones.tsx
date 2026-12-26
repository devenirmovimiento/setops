// `TablaEstaciones`: las cajas de «Estaciones» en tabla (src/app/estaciones/page.tsx), una fila
// por caja que se ordena por cualquier columna, se busca por nombre, se filtra por estado y se
// pagina, con el estado en la dirección (src/lib/tabla.ts). La zona se filtra con el selector
// común de la página (`?zona=`). Cada fila lleva su casilla, y debajo va la barra con lo que se
// hace con las elegidas (seleccion-cajas.tsx).
//
// Comparte celdas y ficha del móvil con `CajasCompactas` (cajas-compactas.tsx); lo suyo está en
// estilos/componentes/tabla-estaciones.css. Se enseña en /referencia/componentes/tabla-datos.

import { ESTADOS_RESUMEN } from "@/lib/inicio";
import { MEDIDAS_TARJETA, llevaMagnitud, type MedidaTarjeta } from "@/lib/magnitudes";
import { aplicarTabla, leerEstadoTabla, type OpcionesTabla, type ParametrosPagina } from "@/lib/tabla";
import { Celda, celdaCultivos, celdaEstado, celdaMedida, type FilaCaja } from "./cajas-compactas";
import Link from "./enlace";
import { Fecha } from "./fecha";
import { BarraSeleccion, CasillaCaja, SeleccionCajas } from "./seleccion-cajas";
import { Tabla, type ColumnaTabla } from "./tabla";

export interface FilaEstacion extends FilaCaja {
  /** El sitio de su zona en las listas; `null` sin zona (va al final). */
  ordenZona: number | null;
  /** Cuántas alertas activas tiene. */
  alertas: number;
  firmware: string | null;
  /** Cuándo contestó por última vez (segundos Unix); `null` si nunca. */
  ultimaLectura: number | null;
}

/** Por gravedad, que es lo que se viene a mirar. Con 50 por página, 30 cajas se ven de una vez. */
const OPCIONES: OpcionesTabla = { ordenInicial: { columna: "estado", sentido: "asc" }, porPagina: 50 };

const PESO = new Map(ESTADOS_RESUMEN.map((e, i) => [e.id, i]));
const enMayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** La cifra que se ve: la de una caja que contesta y lleva ese sensor. Lo demás va al final al ordenar. */
function valorMedida(f: FilaEstacion, m: MedidaTarjeta): number | null {
  if (f.conexion !== "conectada" || !f.estado || !llevaMagnitud(f.estado, m.magnitud)) return null;
  return f.estado.control[m.campo];
}

function columnasDe({ conZonas, ahora_s, zonaHoraria }: { conZonas: boolean; ahora_s: number; zonaHoraria: string }): ColumnaTabla<FilaEstacion>[] {
  return [
    { id: "elegir", titulo: "Elegir", sinEtiqueta: true, celda: (f) => <Celda que="elegir"><CasillaCaja id={f.id} nombre={f.nombre} /></Celda> },
    {
      id: "estado",
      titulo: "Estado",
      sinEtiqueta: true,
      orden: (f) => PESO.get(f.resumen),
      filtro: { valor: (f) => f.resumen, opciones: ESTADOS_RESUMEN.map((e) => ({ valor: e.id, texto: enMayuscula(`${e.antes}${e.corto}`) })) },
      celda: celdaEstado,
    },
    {
      id: "caja",
      titulo: "Caja",
      cabeceraDeFila: true,
      orden: (f) => f.nombre,
      texto: (f) => f.nombre,
      celda: (f) => <Link href={`/estaciones/${f.id}`}>{f.nombre}</Link>,
    },
    ...(conZonas
      ? [
          {
            id: "zona",
            titulo: "Zona",
            sinEtiqueta: true,
            orden: (f: FilaEstacion) => f.ordenZona,
            celda: (f: FilaEstacion) => (f.zona ? <Celda que="zona"><span className="meta">{f.zona}</span></Celda> : null),
          },
        ]
      : []),
    ...MEDIDAS_TARJETA.map((m) => ({
      id: m.magnitud,
      titulo: m.titulo,
      sinEtiqueta: true,
      orden: (f: FilaEstacion) => valorMedida(f, m),
      celda: (f: FilaEstacion) => celdaMedida(f, m),
    })),
    { id: "cultivos", titulo: "Cultivos", sinEtiqueta: true, orden: (f) => f.cultivos.length, primero: "desc", celda: celdaCultivos },
    {
      id: "alertas",
      titulo: "Alertas",
      sinEtiqueta: true,
      orden: (f) => f.alertas,
      primero: "desc",
      celda: (f) => (
        <Celda que="cuenta-alertas">
          <span data-alertas-caja={f.alertas}>
            {f.alertas}
            <span className="rotulo-ficha"> {f.alertas === 1 ? "alerta" : "alertas"}</span>
          </span>
        </Celda>
      ),
    },
    {
      id: "firmware",
      titulo: "Firmware",
      sinEtiqueta: true,
      orden: (f) => f.firmware,
      celda: (f) => (
        <Celda que="firmware">
          <span className="meta">
            <span className="rotulo-ficha">v</span>
            {f.firmware ?? "?"}
          </span>
        </Celda>
      ),
    },
    {
      id: "lectura",
      titulo: "Última lectura",
      sinEtiqueta: true,
      orden: (f) => f.ultimaLectura,
      primero: "desc",
      celda: (f) => (
        <Celda que="lectura">
          <span className="meta">{f.ultimaLectura === null ? "nunca" : <Fecha t={f.ultimaLectura} ahora={ahora_s} zona={zonaHoraria} />}</span>
        </Celda>
      ),
    },
  ];
}

export function TablaEstaciones({
  filas,
  todas,
  elegidas = [],
  conZonas,
  ruta,
  parametros,
  ahora_s,
  zonaHoraria,
}: {
  /** Las cajas de la zona que se mira, en el orden de la lista de estaciones. */
  filas: readonly FilaEstacion[];
  /** Los ids de todas las dadas de alta: la selección puede llevar cajas de otras zonas. */
  todas: readonly number[];
  /** Las que ya vienen elegidas en la dirección. */
  elegidas?: readonly number[];
  /** Si hay zonas creadas: sin ellas no hay columna. */
  conZonas: boolean;
  ruta: string;
  parametros: ParametrosPagina;
  ahora_s: number;
  zonaHoraria: string;
}) {
  const columnas = columnasDe({ conZonas, ahora_s, zonaHoraria });
  const estado = leerEstadoTabla(parametros, columnas, OPCIONES);
  const pagina = aplicarTabla(filas, columnas, estado);
  return (
    <SeleccionCajas todas={todas} iniciales={elegidas}>
      <Tabla
        className="cajas-compactas tabla-estaciones"
        titulo="Estaciones"
        columnas={columnas}
        clave={(f) => f.id}
        fila={(f) => ({ "data-fila-caja": f.id, "data-caja": f.nombre, "data-nivel": f.general.nivel, "data-estado-resumen": f.resumen })}
        buscar="Buscar por nombre"
        opciones={OPCIONES}
        pagina={pagina}
        estado={estado}
        url={{ ruta, parametros }}
        data-tabla-estaciones={pagina.total}
      />
      <BarraSeleccion donde={{ parametros, aLaVista: filas.map((f) => f.id) }} enPagina={pagina.filas.map((f) => f.id)} />
    </SeleccionCajas>
  );
}
