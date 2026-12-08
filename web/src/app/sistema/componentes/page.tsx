import type { Metadata } from "next";
import { CicloDiaNoche } from "@/app/componentes/ciclo-dia-noche";
import { TablaAtajos } from "@/app/componentes/atajos-teclado";
import { tramoEn, type EstadoCiclo } from "@/lib/ciclo";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import { SUBSECCIONES_SISTEMA } from "@/lib/secciones-web";
import type { ReactNode } from "react";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { SeccionPlegable } from "@/app/componentes/seccion-plegable";
import { CasillaVista, ControlesSeccion } from "@/app/componentes/controles-vista";
import { SelectorVista } from "@/app/componentes/selector-vista";
import { Ayuda, Insignia, MensajeResultado, NoDisponible, Seccion, Vacio } from "@/app/componentes/compartidos";
import { FlujoReceta } from "@/app/componentes/flujo-receta";
import { FormularioSalidas } from "@/app/componentes/formularios-cultivo";
import { Grafica } from "@/app/componentes/grafica";
import { GraficaExplorador } from "@/app/componentes/grafica-explorador";
import { LineaDeVidaCultivo } from "@/app/componentes/linea-de-vida";
import { Minigrafica } from "@/app/componentes/minigrafica";
import { Resaltado } from "@/app/componentes/resaltado";
import { EnlacePanel, PanelDerecho, panelPedido } from "@/app/componentes/panel-derecho";
import { TablaDatos, type ColumnaTabla } from "@/app/componentes/tabla";
import { GraficaDistribucion } from "@/app/componentes/grafica-distribucion";
import { BloqueActividad } from "@/app/componentes/actividad";
import { ResumenActividadMicelio, SeccionMicelio } from "@/app/componentes/micelio";
import { tendenciaMicelio, type PuntoMicelio } from "@/lib/micelio";
import type { MicelioCultivo, ResumenMicelio } from "@/lib/micelio-datos";
import { calcularActividad, consumoVacio, type FilaActividad } from "@/lib/actividad";
import { MapaCalor } from "@/app/componentes/mapa-calor";
import { ListaTareas } from "@/app/componentes/tareas";
import { DiasActividad, ListaActividad } from "@/app/componentes/lista-actividad";
import { agruparPorDia, type EntradaActividad } from "@/lib/centro-actividad";
import type { NodoFlujo } from "@/lib/flujo";
import { previsualizar } from "@/lib/grafo-receta";
import type { TransicionReceta } from "@/lib/recetas";
import type { PuntoHistorico } from "@/lib/historico";
import { construirLineaDeVida } from "@/lib/linea-de-vida";
import { distribucion, escalaCalor, histograma, intervalosPara, mapaDeCalor, type Muestra } from "@/lib/patrones";
import type { Programacion } from "@/lib/programaciones";
import type { TareaConNombres } from "@/lib/tareas";
import { VistaPreviaReceta } from "@/app/componentes/vista-previa-receta";
import { EjemploAvisoTemporal, EjemploBotonConfirmar, EjemploConfirmacion, EjemploPaleta } from "./ejemplos-cliente";
import { SECCIONES_CATALOGO, type IdSeccion } from "./secciones";
import { ArbolGenealogia, AvisoContaminacionHermanos } from "@/app/componentes/genealogia";
import { CodigoQr, HojasEtiquetas } from "@/app/componentes/etiquetas";
import { FORMATOS_ETIQUETA, etiquetaCultivo, etiquetaEstacion } from "@/lib/etiquetas";
import { GaleriaDiario, type FotoVista } from "@/app/componentes/galeria-diario";
import { CompararFotos } from "@/app/componentes/comparar-fotos";
import { BotonesPaso, PasosAsistente } from "@/app/componentes/pasos-asistente";
import { PASOS_ASISTENTE } from "@/lib/asistente-cultivo";
import { CampoEtiquetas } from "@/app/componentes/campo-etiquetas";
import { EtiquetasAnotacion } from "@/app/componentes/filtro-diario";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { EsperaActualizacion } from "@/app/componentes/version-web";
import { LeyendaDemo } from "@/app/componentes/leyenda-demo";
import Link from "@/app/componentes/enlace";
import { cargarVista } from "@/lib/vista-activa";

export const metadata: Metadata = { title: "Catálogo de componentes" };

const RUTA = "/sistema/componentes";

// --- Datos de ejemplo: fijos, para que el catálogo se vea igual siempre ---------------

const ZONA = "Europe/Madrid";
/** 5 de diciembre de 2026, 12:00 en Madrid: el «ahora» de todos los ejemplos. */
const AHORA_S = Date.UTC(2026, 11, 5, 11, 0) / 1000;
/** Medianoche de ese día en Madrid. */
const HOY_S = Date.UTC(2026, 11, 4, 23, 0) / 1000;
const DIA_S = 86_400;
const CUBO_S = 15 * 60;

/** Un cambio de fase de receta, para la línea de vida de ejemplo. */
function faseDeEjemplo(id: number, fase: string, cuando: number, dias: number | null, estado: Programacion["estado"]): Programacion {
  return {
    id,
    cultivo_id: 7,
    perfil: "predefinido:girgola",
    perfil_nombre: fase,
    cuando,
    estado,
    detalle: "",
    creada_en: AHORA_S - 30 * DIA_S,
    actualizada_en: cuando,
    fase,
    fase_dias: dias,
    nodo: null,
    vuelta: 1,
    receta: "Gírgola de ejemplo",
    borrada_en: null,
  };
}

/** Un cultivo de 24 días con traslado, tres fases (una programada), cosechas, una incidencia y tareas. */
const VIDA = construirLineaDeVida(
  {
    cultivo: { id: 7, nombre: "Gírgola de ejemplo", inicio: AHORA_S - 24 * DIA_S, fin: null, manda: 1, estacion_id: 2, estacion_nombre: "caja2" },
    programaciones: [
      faseDeEjemplo(1, "Incubación", AHORA_S - 24 * DIA_S, 14, "aplicada"),
      faseDeEjemplo(2, "Fructificación", AHORA_S - 10 * DIA_S, 14, "aplicada"),
      faseDeEjemplo(3, "Descanso", AHORA_S + 4 * DIA_S, 5, "pendiente"),
    ],
    anotaciones: [
      { id: 1, ts: AHORA_S - 20 * DIA_S, tipo: "nota", texto: "Micelio ya visible", peso_g: null, oleada: null },
      { id: 2, ts: AHORA_S - 12 * DIA_S, tipo: "incidencia", texto: "Moho verde en una esquina", peso_g: null, oleada: null },
      { id: 3, ts: AHORA_S - 5 * DIA_S, tipo: "cosecha", texto: "", peso_g: 420, oleada: 1 },
      { id: 4, ts: AHORA_S - 4 * DIA_S, tipo: "cosecha", texto: "", peso_g: 180, oleada: 1 },
      { id: 5, ts: AHORA_S - 2 * DIA_S, tipo: "nota", texto: "Segunda tanda de primordios", peso_g: null, oleada: null },
    ],
    estancias: [
      { id: 1, estacion_id: 1, estacion_nombre: "caja1", desde: AHORA_S - 24 * DIA_S, hasta: AHORA_S - 15 * DIA_S },
      { id: 2, estacion_id: 2, estacion_nombre: "caja2", desde: AHORA_S - 15 * DIA_S, hasta: null },
    ],
    // En caja1 mandaba; en caja2 llegó sin mandar y pasó a hacerlo al cerrarse el otro cultivo.
    mandos: [
      { estancia_id: 1, desde: AHORA_S - 24 * DIA_S, manda: 1 },
      { estancia_id: 2, desde: AHORA_S - 15 * DIA_S, manda: 0 },
      { estancia_id: 2, desde: AHORA_S - 8 * DIA_S, manda: 1 },
    ],
    fotos: new Map([[5, [1, 2]]]),
    tareas: [
      { id: 1, titulo: "Abrir las bolsas", vence: null, hecha_en: AHORA_S - 10 * DIA_S },
      { id: 2, titulo: "Limpiar el filtro", vence: HOY_S - 2 * DIA_S, hecha_en: null },
      { id: 3, titulo: "Pesar la segunda oleada", vence: HOY_S + 3 * DIA_S, hecha_en: null },
    ],
    // Un clima inventado pero fijo: flojo al principio, con un día sin lecturas.
    clima: (desde_s) => {
      const dia = Math.round((desde_s - (AHORA_S - 24 * DIA_S)) / DIA_S);
      if (dia === 9) return { en_consigna: { humedad: null, temperatura: null, co2: null }, cobertura_pct: 0, recortado: false };
      return {
        en_consigna: { humedad: dia < 6 ? 45 + dia * 6 : 92, temperatura: dia % 7 === 3 ? 70 : 97, co2: 100 },
        cobertura_pct: 100,
        recortado: false,
      };
    },
  },
  AHORA_S,
  ZONA,
);

/** Las últimas 24 h de una caja, un punto cada 15 minutos, con un hueco de una hora. */
const PUNTOS: PuntoHistorico[] = Array.from({ length: 96 }, (_, i) => {
  const hueco = i >= 40 && i < 44;
  const onda = Math.sin((i / 96) * Math.PI * 4);
  return {
    t: AHORA_S - DIA_S + i * CUBO_S,
    temperatura_c: hueco ? null : Math.round((19.5 + onda * 0.8) * 10) / 10,
    humedad_pct: hueco ? null : Math.round((90 + onda * 4) * 10) / 10,
    co2_ppm: hueco ? null : Math.round(720 + Math.cos((i / 96) * Math.PI * 6) * 90),
    sustrato_c: null,
    hr_objetivo_pct: 90,
    hr_banda_pct: 3,
    co2_maximo_ppm: 800,
    t_objetivo_c: 19.5,
    t_banda_c: 1,
    atomizador_a_on: null,
    atomizador_b_on: null,
    ventilador_on: null,
    calentador_on: null,
  };
});

/** Medias horarias de diez días para el mapa de calor: la caja se seca cada tarde. */
const HORAS_MAPA: PuntoHistorico[] = Array.from({ length: 10 * 24 }, (_, i) => {
  const hora = i % 24;
  const tarde = hora >= 14 && hora <= 17;
  return {
    ...PUNTOS[0],
    t: AHORA_S - 10 * DIA_S + i * 3_600,
    humedad_pct: i >= 100 && i < 103 ? null : (tarde ? 84 : 90) + ((i * 7) % 5) * 0.6,
    // El segundo día aún no había consigna guardada.
    hr_objetivo_pct: i >= 24 && i < 48 ? null : 90,
  };
});
const VENTANA_MAPA = { desde_s: AHORA_S - 10 * DIA_S, hasta_s: AHORA_S };
const MAPA = mapaDeCalor(HORAS_MAPA, "humedad", VENTANA_MAPA, ZONA);
const ESCALA_MAPA = escalaCalor(
  MAPA.filas.flatMap((f) => f.celdas.flatMap((c) => (c.v === null ? [] : [c.v]))),
  1,
);

/** Minutos en cada valor de humedad, para el histograma. */
/**
 * Actividad del micelio de ejemplo: 24 días de un cultivo que pasó de incubación a
 * fructificación, con la subida del CO₂ creciendo al colonizar, un pico en la primera
 * oleada y la bajada después de cosecharla.
 */
const MICELIO = (() => {
  const dia = 86_400;
  const inicio = AHORA_S - 24 * dia;
  const valor = (d: number) => (d < 10 ? 0.6 + d * 0.35 : d < 16 ? 4.1 + (d - 10) * 0.25 : 5.6 - (d - 16) * 0.4);
  const puntos: PuntoMicelio[] = Array.from({ length: 24 }, (_, d) => ({
    t: inicio + d * dia,
    v: d === 7 ? null : Number(valor(d).toFixed(2)),
    tramos: d === 7 ? 0 : 40 + (d % 5),
    descartados: d === 7 ? 12 : 3,
  }));
  const datos: MicelioCultivo = {
    cubo_s: dia,
    cajas: [{ estacion_id: 1, nombre: "caja1", desde_s: inicio, hasta_s: AHORA_S, puntos }],
    tramos: puntos.reduce((s, p) => s + p.tramos, 0),
    descartados: puntos.reduce((s, p) => s + p.descartados, 0),
    compartida: [{ id: 2, nombre: "Shiitake de ejemplo", estacion_nombre: "caja1" }],
  };
  const dias = puntos.slice(-7);
  const resumen: ResumenMicelio = {
    ...tendenciaMicelio(dias),
    dias,
    linea: dias.flatMap((p) => [0, 1, 2, 3].map((k) => ({ t: p.t + k * 6 * 3_600, v: p.v === null ? null : p.v + (k - 1.5) * 0.1, tramos: 10, descartados: 1 }))),
    desde_s: dias[0].t,
    hasta_s: AHORA_S,
  };
  const marcas = [
    { t: inicio + 10 * dia, tipo: "fase" as const, texto: "Fase: fructificación", estacion_id: 1 },
    { t: inicio + 15 * dia, tipo: "cosecha" as const, texto: "Cosecha, oleada 1: 420 g", estacion_id: 1 },
  ];
  return { datos, resumen, marcas, inicio };
})();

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

const MUESTRAS: Muestra[] = Array.from({ length: 60 }, (_, i) => {
  const v = 84 + i * 0.2;
  return { v, n: Math.round(400 * Math.exp(-(((v - 90.5) / 2.2) ** 2))) + (i < 8 ? 40 : 0), posicion: v < 87 ? "debajo" : v > 93 ? "encima" : "dentro" };
});
const INTERVALOS = intervalosPara(84, 95.8, 1);
const BARRAS = histograma(MUESTRAS, INTERVALOS);

const tarea = (id: number, datos: Partial<TareaConNombres> & Pick<TareaConNombres, "titulo">): TareaConNombres => ({
  id,
  tipo: "cultivo",
  detalle: "",
  cultivo_id: null,
  estacion_id: null,
  vence: null,
  repetir_dias: null,
  hecha_en: null,
  creada_en: HOY_S - 7 * DIA_S,
  borrada_en: null,
  fase: null,
  programacion_id: null,
  mantenimiento: null,
  insumo_id: null,
  cultivo_nombre: null,
  estacion_nombre: null,
  ...datos,
});

/** Una tarea de cada urgencia. Los id son negativos: no coinciden con ninguna tarea real. */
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

const TAREAS: TareaConNombres[] = [
  tarea(-1, { titulo: "Cambiar el filtro HEPA", tipo: "mantenimiento", vence: HOY_S - 2 * DIA_S, detalle: "El repuesto está en el cajón de la caja 1." }),
  tarea(-2, { titulo: "Rellenar el depósito", tipo: "mantenimiento", vence: HOY_S, repetir_dias: 3 }),
  tarea(-3, { titulo: "Revisar si hay contaminación", vence: HOY_S + 2 * DIA_S, fase: "Incubación" }),
  tarea(-4, { titulo: "Comprar paja de trigo", tipo: "compra" }),
  tarea(-5, { titulo: "Pasteurizar el sustrato", tipo: "preparacion", hecha_en: AHORA_S - DIA_S }),
];

/** Lotes de ejemplo para la tabla de datos: bastantes para que se pagine. */
interface Lote {
  id: number;
  nombre: string;
  especie: string;
  caja: string;
  dias: number;
  cosechado_g: number | null;
}

const LOTES: Lote[] = [
  ["Gírgola en paja", "Gírgola", "caja1", 41, 1570],
  ["Shiitake en serrín", "Shiitake", "caja2", 96, 820],
  ["Melena de león", "Melena de león", "caja1", 38, 410],
  ["Gírgola rosa", "Gírgola", "caja2", 29, 640],
  ["Gírgola en café", "Gírgola", "caja1", 33, null],
  ["Seta de cardo", "Seta de cardo", "caja2", 52, 930],
  ["Shiitake en tronco", "Shiitake", "caja1", 180, 1210],
  ["Gírgola dorada", "Gírgola", "caja2", 27, 380],
  ["Pioppino", "Pioppino", "caja1", 47, 290],
  ["Reishi", "Reishi", "caja2", 88, null],
  ["Gírgola azul", "Gírgola", "caja1", 31, 1105],
  ["Enoki", "Enoki", "caja2", 44, 260],
].map(([nombre, especie, caja, dias, cosechado_g], i) => ({ id: i + 1, nombre, especie, caja, dias, cosechado_g }) as Lote);

const COLUMNAS_LOTES: ColumnaTabla<Lote>[] = [
  { id: "lote", titulo: "Lote", cabeceraDeFila: true, orden: (l) => l.nombre, texto: (l) => l.nombre, celda: (l) => l.nombre },
  {
    id: "especie",
    titulo: "Especie",
    orden: (l) => l.especie,
    texto: (l) => l.especie,
    celda: (l) => l.especie,
  },
  {
    id: "caja",
    titulo: "Caja",
    orden: (l) => l.caja,
    filtro: {
      valor: (l) => l.caja,
      opciones: [
        { valor: "caja1", texto: "caja1" },
        { valor: "caja2", texto: "caja2" },
      ],
      todos: "Todas",
    },
    celda: (l) => l.caja,
  },
  { id: "dias", titulo: "Días", numerica: true, primero: "desc", orden: (l) => l.dias, celda: (l) => l.dias },
  {
    id: "cosechado",
    titulo: "Cosechado",
    numerica: true,
    primero: "desc",
    orden: (l) => l.cosechado_g,
    celda: (l) => (l.cosechado_g === null ? "—" : `${l.cosechado_g.toLocaleString("es-ES")} g`),
  },
];

const NODOS: NodoFlujo[] = [
  { indice: 0, nombre: "Incubación", dias: 14, hasta: "hasta el cierre", perfil: "incubacion", perfil_nombre: "Incubación", cultivos: [], salidas: [] },
  {
    indice: 1,
    hasta: "hasta el cierre",
    salidas: [],
    nombre: "Inducción",
    dias: 5,
    perfil: "induccion",
    perfil_nombre: "Inducción de primordios",
    cultivos: [
      {
        id: -1,
        nombre: "Gírgola de ejemplo",
        estacion_id: -1,
        estacion_nombre: "caja1",
        dia: 16,
        manda: true,
        fase: { dia: 2, de: 5, estado: "aplicada", vuelta: 1, hasta: null },
      },
      {
        id: -2,
        nombre: "Shiitake de ejemplo",
        estacion_id: -1,
        estacion_nombre: "caja1",
        dia: 15,
        manda: false,
        fase: { dia: 1, de: 5, estado: "pendiente", vuelta: 1, hasta: null },
      },
    ],
  },
  { indice: 2, nombre: "Fructificación", dias: null, hasta: "hasta el cierre", perfil: "fructificacion", perfil_nombre: "Fructificación", cultivos: [], salidas: [] },
];

/** Una receta con ramas y un bucle de oleadas, con un cultivo en su segunda fructificación. */
const NODOS_OLEADAS: NodoFlujo[] = [
  {
    indice: 0,
    nombre: "Incubación",
    dias: 14,
    hasta: "hasta el cierre",
    perfil: "incubacion",
    perfil_nombre: "Incubación",
    cultivos: [],
    salidas: [{ a: 1, fase: "Fructificación", condicion: "a los 14 días", rama: "", max_vueltas: null }],
  },
  {
    indice: 1,
    nombre: "Fructificación",
    dias: null,
    hasta: "hasta la cosecha o hasta pasarla a mano",
    perfil: "girgola",
    perfil_nombre: "Gírgola",
    cultivos: [
      {
        id: -3,
        nombre: "Bloque de ejemplo",
        estacion_id: -1,
        estacion_nombre: "caja2",
        dia: 30,
        manda: true,
        fase: { dia: 3, de: null, estado: "aplicada", vuelta: 2, hasta: "hasta la cosecha o hasta pasarla a mano" },
      },
    ],
    salidas: [
      { a: 2, fase: "Reposo", condicion: "al anotar una cosecha", rama: "Otra oleada", max_vueltas: 2 },
      { a: 3, fase: "Bloque agotado", condicion: "al anotar una cosecha", rama: "Terminar", max_vueltas: null },
      { a: 3, fase: "Bloque agotado", condicion: "a mano", rama: "Terminar ya", max_vueltas: null },
    ],
  },
  {
    indice: 2,
    nombre: "Reposo",
    dias: 7,
    hasta: "hasta el cierre",
    perfil: "incubacion",
    perfil_nombre: "Incubación",
    cultivos: [],
    salidas: [{ a: 1, fase: "Fructificación", condicion: "a los 7 días", rama: "Otra oleada", max_vueltas: null }],
  },
  { indice: 3, nombre: "Bloque agotado", dias: null, hasta: "hasta el cierre", perfil: "incubacion", perfil_nombre: "Incubación", cultivos: [], salidas: [] },
];

/** Las transiciones de la receta de oleadas: una rama tras la cosecha y la vuelta del reposo. */
const TRANSICIONES_OLEADAS: TransicionReceta[] = [
  { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
  { desde: 1, a: 2, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: 2, nombre: "Otra oleada" },
  { desde: 1, a: 3, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: null, nombre: "Terminar" },
  { desde: 1, a: 3, condicion: "manual", hito: null, max_vueltas: null, nombre: "Terminar ya" },
  { desde: 2, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "Otra oleada" },
];

/** Una imagen de muestra para la galería, sin pasar por la base: un SVG con el día escrito. */
function imagenMuestra(dia: number, tono: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${tono}"/><text x="200" y="165" font-size="48" text-anchor="middle" fill="#fff" font-family="sans-serif">Día ${dia}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const FOTOS_EJEMPLO: FotoVista[] = (
  [
    [5, "Incubación", "#6b7f5a", "nota", "El micelio cubre medio bloque."],
    [12, "Fructificación", "#8a7350", "nota", "Primeros primordios en la cara norte."],
    [16, "Fructificación", "#5a6b7f", "cosecha", "Primera oleada."],
  ] as const
).map(([dia, fase, tono, tipo, texto], i) => ({
  id: 9000 + i,
  ancho: 400,
  alto: 300,
  miniAncho: 180,
  miniAlto: 135,
  mini: imagenMuestra(dia, tono),
  original: imagenMuestra(dia, tono),
  ts: AHORA_S - (20 - dia) * 86_400,
  dia,
  fase,
  fecha: `${dia} de noviembre, 10:00`,
  fechaIso: new Date((AHORA_S - (20 - dia) * 86_400) * 1000).toISOString(),
  tipo: tipo === "cosecha" ? "Cosecha" : "Nota",
  texto,
  etiquetas: dia === 12 ? ["primordios"] : [],
  clima: "88 % de humedad · 21,5 °C · 720 ppm de CO₂",
  climaAproximado: dia === 5,
  anotacion: "#galeria",
  comparar: "/sistema/componentes#galeria",
  elegida: i > 0,
}));

/** Ciclo día y noche de ejemplo: la gírgola de verano con su noche prudente activada. */
const CICLO = (() => {
  const base = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:girgola-verano")!;
  const perfil = { ...base, noche: { ...base.noche!, activa: true } };
  const tramo = tramoEn(perfil.noche, AHORA_S, ZONA);
  const estado: EstadoCiclo = {
    estacion_id: 1,
    cultivo_id: 1,
    cultivo_nombre: "Gírgola lote 3",
    perfil,
    tramo,
    aplicado: true,
    manual: false,
    fallo: null,
  };
  return { estado, manual: { ...estado, manual: true } };
})();

const tituloDe = (id: IdSeccion) => SECCIONES_CATALOGO.find((s) => s.id === id)!.titulo;

/** Una variante de un componente, con el nombre con el que se escribe. */
function Ejemplo({ nombre, children }: { nombre: ReactNode; children: ReactNode }) {
  return (
    <div className="ejemplo">
      <p className="meta ejemplo-nombre">{nombre}</p>
      {children}
    </div>
  );
}

/** Una sección del catálogo: el componente, de dónde sale y sus variantes. */
function Pieza({ id, origen, children }: { id: IdSeccion; origen: ReactNode; children: ReactNode }) {
  return (
    <Seccion id={id} titulo={tituloDe(id)} ayuda={<Ayuda>{origen}</Ayuda>} data-catalogo={id}>
      {children}
    </Seccion>
  );
}

/**
 * Catálogo de componentes: cada pieza compartida de la interfaz con sus variantes, con datos
 * de ejemplo fijos. Es la referencia al hacer una pantalla nueva; lo que se añada y sea
 * reutilizable se enseña aquí (web/README.md, «Estilos»).
 */
export default async function Catalogo({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const panel = panelPedido(parametros);

  return (
    <>
      <CabeceraSeccion
        titulo="Catálogo de componentes"
        pestanas={SUBSECCIONES_SISTEMA}
        actual="componentes"
        etiqueta="Subsecciones de Sistema"
      />

      <section>
        <p className="ayuda-seccion">
          Las piezas que se repiten en la web, con sus variantes y con datos de ejemplo. Para quien toca el código:
          antes de escribir algo nuevo, mira si ya está aquí; y lo nuevo que sirva en más de una pantalla, añádelo.
          Nada de lo que se pulsa en esta página cambia ningún dato.
        </p>
        <nav aria-label="Componentes del catálogo">
          <ul className="indice-catalogo">
            {SECCIONES_CATALOGO.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.titulo}</a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      <Pieza
        id="botones"
        origen={
          <>
            Un <code>&lt;button&gt;</code> sin clase es el principal. Las variantes son clases:{" "}
            <code>secundario</code>, <code>discreto</code>, <code>peligro</code> y <code>pequeno</code>. Un enlace
            con aspecto de botón lleva <code>boton</code>.
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre={<code>&lt;button&gt;</code>}>
            <div className="fila">
              <button type="button">Aplicar a la estación</button>
            </div>
          </Ejemplo>
          <Ejemplo nombre={<code>button.secundario</code>}>
            <div className="fila">
              <button type="button" className="secundario">
                Guardar como perfil
              </button>
            </div>
          </Ejemplo>
          <Ejemplo nombre={<code>button.discreto</code>}>
            <div className="fila">
              <button type="button" className="discreto">
                Descartar los cambios
              </button>
            </div>
          </Ejemplo>
          <Ejemplo nombre={<code>button.peligro</code>}>
            <div className="fila">
              <button type="button" className="peligro">
                Sí, borrar
              </button>
            </div>
          </Ejemplo>
          <Ejemplo
            nombre={
              <>
                <code>.pequeno</code>, con cualquiera de las anteriores
              </>
            }
          >
            <div className="fila">
              <button type="button" className="pequeno">
                Hecho hoy
              </button>
              <button type="button" className="secundario pequeno">
                Editar
              </button>
              <button type="button" className="discreto pequeno">
                +1 día
              </button>
              <button type="button" className="peligro pequeno">
                Sí, borrar
              </button>
            </div>
          </Ejemplo>
          <Ejemplo
            nombre={
              <>
                <code>disabled</code> (no disponible) y <code>aria-busy</code> (trabajando)
              </>
            }
          >
            <div className="fila">
              <button type="button" disabled>
                Sin cambios que aplicar
              </button>
              <button type="button" disabled aria-busy="true">
                Aplicando…
              </button>
            </div>
          </Ejemplo>
          <Ejemplo
            nombre={
              <>
                <code>a.boton</code> y <code>a.boton.secundario</code>: enlaces que parecen botones
              </>
            }
          >
            <div className="fila">
              <a href="#botones" className="boton">
                Empezar un cultivo
              </a>
              <a href="#botones" className="boton secundario">
                Cambiar consignas
              </a>
              <a href="#botones" className="boton secundario pequeno">
                Cerrar
              </a>
            </div>
          </Ejemplo>
          <Ejemplo
            nombre={
              <>
                <code>a.enlace-panel</code> y <code>a.discreto</code>: enlaces de acción
              </>
            }
          >
            <div className="fila">
              <a href="#botones" className="enlace-panel">
                Panel e histórico →
              </a>
              <a href="#botones" className="discreto">
                Ver todas
              </a>
            </div>
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="insignias"
        origen={
          <>
            <code>Insignia</code> (<code>compartidos.tsx</code>): un estado en una píldora, siempre con texto además
            del color.
          </>
        }
      >
        <div className="fila">
          <Insignia tono="bien">conectada</Insignia>
          <Insignia tono="aviso">sin datos recientes</Insignia>
          <Insignia tono="grave">sin conexión</Insignia>
          <Insignia tono="neutro">cerrado</Insignia>
        </div>
        <p className="meta">
          Tonos: <code>bien</code>, <code>aviso</code>, <code>grave</code> y <code>neutro</code>.
        </p>
      </Pieza>

      <Pieza
        id="resultado"
        origen={
          <>
            <code>MensajeResultado</code> (<code>compartidos.tsx</code>): lo que devuelve una acción. La región está
            siempre en la página, vacía hasta que llega algo, para que el lector de pantalla lo anuncie.
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre="Ha ido bien">
            <MensajeResultado resultado={{ ok: true, mensaje: "Consignas aplicadas en la estación." }} />
          </Ejemplo>
          <Ejemplo nombre="Ha ido mal">
            <MensajeResultado resultado={{ ok: false, mensaje: "La estación no responde. No se ha cambiado nada." }} />
          </Ejemplo>
          <Ejemplo nombre="Mal, con la lista de errores">
            <MensajeResultado
              resultado={{
                ok: false,
                mensaje: "Hay 2 valores que no valen.",
                errores: [
                  { campo: "hr_objetivo_pct", mensaje: "Humedad objetivo: entre 40 y 99 %." },
                  { campo: "co2_maximo_ppm", mensaje: "CO₂ máximo: entre 400 y 5000 ppm." },
                ],
              }}
            />
          </Ejemplo>
          <Ejemplo
            nombre={
              <>
                Mientras se envía, con <code>esperando</code>
              </>
            }
          >
            <MensajeResultado resultado={null} enviando esperando="Enviando la prueba…" />
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="ayuda-y-estados"
        origen={
          <>
            Tres textos que no se mezclan (<code>compartidos.tsx</code>): <code>Ayuda</code> explica una sección,{" "}
            <code>Vacio</code> dice que no hay nada y <code>NoDisponible</code>, que algo no se puede usar ahora y por
            qué. <code>Vacio</code> distingue «todavía» de «con este filtro» (<code>motivo</code>) y, en una pantalla,
            lleva para qué sirve (<code>para</code>) y la primera acción (<code>accion</code>). <code>AyudaTermino</code>{" "}
            (<code>ayuda-termino.tsx</code>) es el «?» junto a un término: despliega su definición del glosario
            (<code>src/lib/glosario.ts</code>) con el teclado o el dedo, sin pasar el ratón.
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre={<code>Ayuda</code>}>
            <Ayuda>Lo que la caja intenta mantener. Se cambia aquí y se guarda en la estación.</Ayuda>
          </Ejemplo>
          <Ejemplo nombre={<code>Vacio</code>}>
            <Vacio>Todavía no hay ningún cultivo.</Vacio>
          </Ejemplo>
          <Ejemplo nombre={<code>Vacio motivo=&quot;filtro&quot;</code>}>
            <Vacio motivo="filtro">Ningún cultivo pasa el filtro.</Vacio>
          </Ejemplo>
          <Ejemplo nombre={<code>Vacio para accion</code>}>
            <div inert>
              <Vacio
                para="Cada cultivo es un lote en una caja, de su inicio a su cierre."
                accion={
                  <a href="#ayuda-y-estados" className="boton">
                    Empezar un cultivo
                  </a>
                }
              >
                Ninguna estación tiene un cultivo en curso.
              </Vacio>
            </div>
          </Ejemplo>
          <Ejemplo nombre={<code>AyudaTermino</code>}>
            <dl className="medidas secundarias">
              <div>
                <dt>
                  VPD
                  <AyudaTermino clave="vpd" />
                </dt>
                <dd>
                  0,42<small> kPa</small>
                </dd>
              </div>
            </dl>
          </Ejemplo>
          <Ejemplo nombre={<code>NoDisponible</code>}>
            <NoDisponible>La estación no responde: las consignas no se pueden cambiar hasta que vuelva.</NoDisponible>
          </Ejemplo>
          <Ejemplo
            nombre={
              <>
                Ayuda de un campo: <code>small.ayuda</code>; un dato secundario: <code>.meta</code>
              </>
            }
          >
            <small className="ayuda">Entre 40 y 99 %.</small>
            <p className="meta">192.168.1.40 · firmware 1.9.0 · descubierta por mDNS</p>
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="avisos"
        origen={
          <>
            Las clases de estado no se mezclan: <code>.avisos</code> son los avisos de una estación,{" "}
            <code>.alertas</code> sus alertas, <code>.advertencia</code> una advertencia suelta de una página y{" "}
            <code>.error</code> el texto de un campo que no vale.
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre={<code>ul.avisos</code>}>
            <ul className="avisos">
              <li>SCD40: sin lectura válida (desde hace 40 s)</li>
              <li className="grave">Atomizador A: apagado por tiempo máximo encendido</li>
            </ul>
          </Ejemplo>
          <Ejemplo nombre={<code>ul.alertas</code>}>
            <ul className="alertas">
              <li>
                <strong>Humedad baja</strong> · 78 % durante 20 min · desde hace 25 min
              </li>
              <li className="grave">
                <strong>Sin conexión</strong> · La estación no responde · desde hace 2 h
              </li>
            </ul>
          </Ejemplo>
          <Ejemplo nombre={<code>p.advertencia</code>}>
            <p className="advertencia">La semana «2026-W60» no existe: se enseña la última.</p>
          </Ejemplo>
          <Ejemplo nombre={<code>p.error</code>}>
            <p className="error">La última copia automática falló: no hay sitio en el disco.</p>
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="seccion"
        origen={
          <>
            <code>Seccion</code> (<code>compartidos.tsx</code>): <code>&lt;section id&gt;</code> con su título, las
            acciones a la derecha del título y la ayuda debajo. Todas las secciones de esta página lo son.{" "}
            <code>SeccionPlegable</code> (<code>seccion-plegable.tsx</code>) la envuelve en un <code>&lt;details&gt;</code>{" "}
            con su título: lo que no se mira a diario en una subsección larga («Placa y composición»).
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre="Con acciones y ayuda">
            <Seccion
              titulo="Eventos"
              nivel={3}
              acciones={
                <a href="#seccion" className="enlace-panel">
                  Ver todos →
                </a>
              }
              ayuda={<Ayuda>Lo último que ha pasado en la caja.</Ayuda>}
            >
              <Vacio>No hay eventos en este periodo.</Vacio>
            </Seccion>
          </Ejemplo>
          <Ejemplo nombre="Solo con título">
            <Seccion titulo="Mantenimiento" nivel={3}>
              <p className="meta">El contenido de la sección.</p>
            </Seccion>
          </Ejemplo>
          <Ejemplo nombre={<code>SeccionPlegable</code>}>
            <SeccionPlegable id="ejemplo-plegada" titulo="Salud en el último mes" resumen="1 salida sin probar">
              <Seccion id="ejemplo-plegada-seccion" titulo="Salud en el último mes">
                <p className="meta">Lo que no se mira a diario, plegado: un enlace a su ancla la abre.</p>
              </Seccion>
            </SeccionPlegable>
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="vistas"
        origen={
          <>
            Las vistas (web/README.md, «Vistas»): <code>Seccion</code>, <code>SeccionPlegable</code>,{" "}
            <code>CabeceraSeccion</code> y la barra obedecen solas a la vista de la página (la carga{" "}
            <code>await cargarVista()</code>). En «Editar vista» pintan estas casillas (<code>controles-vista.tsx</code>):
            un botón de un formulario por cada cosa, con <code>aria-pressed</code> si se ve. El desplegable de la barra
            es <code>SelectorVista</code> (<code>selector-vista.tsx</code>), un formulario GET. Aquí no envían nada.
          </>
        }
      >
        <div className="ejemplos" inert>
          <Ejemplo nombre={<code>ControlesSeccion</code>}>
            <ControlesSeccion
              vista={0}
              clave="seccion:ejemplo/pausa"
              visibilidad={{ seccion: true, datos: true, explicacion: false }}
              conDatos
              conExplicacion
              nombre="Pausa"
            />
          </Ejemplo>
          <Ejemplo nombre={<code>CasillaVista</code>}>
            <ul className="lista-ejemplo-vistas">
              <li>
                Diagnóstico <CasillaVista vista={0} clave="pestana:ejemplo/diagnostico" visible nombre="Diagnóstico" />
              </li>
              <li>
                Registro <CasillaVista vista={0} clave="pestana:ejemplo/registro" visible={false} nombre="Registro" />
              </li>
            </ul>
          </Ejemplo>
          <Ejemplo nombre={<code>SelectorVista</code>}>
            <SelectorVista
              vistas={[
                { id: 1, nombre: "Todo" },
                { id: 2, nombre: "Por defecto" },
                { id: 3, nombre: "Solo lo diario" },
              ]}
              actual={2}
              volverInicial="/sistema/componentes"
            />
          </Ejemplo>
          <Ejemplo nombre="Lo oculto, al editar">
            <div className="vista-oculto" data-vista-oculto="explicacion">
              <p className="ayuda-seccion">Una explicación que la vista oculta: solo se ve mientras se edita.</p>
            </div>
          </Ejemplo>
        </div>
      </Pieza>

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

      <Pieza
        id="tabla"
        origen={
          <>
            Una <code>&lt;table&gt;</code> sin clase ya lleva el estilo: sin bordes verticales, cifras alineadas y el{" "}
            <code>&lt;caption&gt;</code> encima. Si puede ser ancha o larga, va dentro de{" "}
            <code>.tabla-desplazable</code> para que se desplace ella y no la página.
          </>
        }
      >
        <div className="tabla-desplazable">
          <table>
            <caption>Cosechas del cultivo, por oleada</caption>
            <thead>
              <tr>
                <th scope="col">Oleada</th>
                <th scope="col">Fecha</th>
                <th scope="col">Peso</th>
                <th scope="col">Días desde el inicio</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">1.ª</th>
                <td>21 nov</td>
                <td>412 g</td>
                <td>24</td>
              </tr>
              <tr>
                <th scope="row">2.ª</th>
                <td>2 dic</td>
                <td>268 g</td>
                <td>35</td>
              </tr>
              <tr>
                <th scope="row">3.ª</th>
                <td>—</td>
                <td>—</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Pieza>

      <Pieza
        id="tabla-datos"
        origen={
          <>
            <code>TablaDatos</code> y <code>Tabla</code> (<code>tabla.tsx</code>): una lista que se ordena pulsando la
            cabecera de una columna (con <code>aria-sort</code>), se filtra por texto o por el valor de una columna y
            se pagina. El estado va en la URL (<code>src/lib/tabla.ts</code>), así que funciona sin JavaScript y el
            enlace se puede compartir; con <code>prefijo</code>, dos tablas conviven en una página. En pantallas
            estrechas cada fila es una ficha o, con <code>estrecho=&quot;desplaza&quot;</code>, la tabla se desplaza
            con la primera columna fija. Sin filas, el estado vacío.
          </>
        }
      >
        <div className="ejemplos-apilados">
          <Ejemplo nombre="Con filtros, acciones y paginación (filas en ficha en el móvil)">
            <div id="tabla-ejemplo">
              <TablaDatos
                titulo="Lotes de ejemplo"
                columnas={COLUMNAS_LOTES}
                filas={LOTES}
                clave={(l) => l.id}
                fila={(l) => ({ "data-lote": l.id })}
                acciones={(l) => (
                  <button type="button" className="discreto pequeno" aria-label={`Ver el lote ${l.nombre}`}>
                    Ver
                  </button>
                )}
                url={{ ruta: RUTA, parametros, ancla: "tabla-ejemplo" }}
                opciones={{ prefijo: "lotes", porPagina: 5, tamanos: [5, 10, 25] }}
                buscar="Buscar un lote"
              />
            </div>
          </Ejemplo>
          <Ejemplo nombre={<code>estrecho=&quot;desplaza&quot;</code>}>
            <TablaDatos
              titulo="Lotes de ejemplo, sin controles"
              columnas={COLUMNAS_LOTES}
              filas={LOTES.slice(0, 4)}
              clave={(l) => l.id}
              estrecho="desplaza"
            />
          </Ejemplo>
          <Ejemplo nombre="Sin filas">
            <TablaDatos
              titulo="Lotes de ejemplo, vacía"
              columnas={COLUMNAS_LOTES}
              filas={[]}
              clave={(l) => l.id}
              vacio="Todavía no hay ningún lote."
            />
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="campos"
        origen={
          <>
            Un campo es <code>.campo</code> (etiqueta, control y ayuda) dentro de una rejilla <code>.campos</code>. Con
            unidad, el control va en <code>.con-unidad</code>. <code>.cambiado</code> marca lo que aún no se ha
            enviado e <code>.invalido</code> lo que no vale. Un grupo es un <code>&lt;fieldset&gt;</code> con su{" "}
            <code>&lt;legend&gt;</code>.
          </>
        }
      >
        {/* Un formulario que no se envía a ningún sitio: solo enseña los campos. */}
        <form className="formulario-consignas" action={RUTA + "#campos"} method="get">
          <fieldset>
            <legend>Humedad</legend>
            <p className="ayuda">La ayuda del grupo: qué hace la caja con estos valores.</p>
            <div className="campos">
              <div className="campo">
                <label htmlFor="ej-objetivo">Objetivo</label>
                <div className="con-unidad">
                  <input id="ej-objetivo" type="number" defaultValue={90} aria-describedby="ej-objetivo-ayuda" />
                  <span className="unidad">%</span>
                </div>
                <small id="ej-objetivo-ayuda" className="ayuda">
                  Entre 40 y 99 %.
                </small>
              </div>
              <div className="campo cambiado">
                <label htmlFor="ej-banda">Banda (cambiado)</label>
                <div className="con-unidad">
                  <input id="ej-banda" type="number" defaultValue={4} aria-describedby="ej-banda-ayuda" />
                  <span className="unidad">%</span>
                </div>
                <small id="ej-banda-ayuda" className="ayuda">
                  Antes: 3 %.
                </small>
              </div>
              <div className="campo invalido">
                <label htmlFor="ej-maximo">CO₂ máximo (no vale)</label>
                <div className="con-unidad">
                  <input
                    id="ej-maximo"
                    type="number"
                    defaultValue={90000}
                    aria-invalid="true"
                    aria-describedby="ej-maximo-ayuda"
                  />
                  <span className="unidad">ppm</span>
                </div>
                <small id="ej-maximo-ayuda" className="error">
                  Entre 400 y 5000 ppm.
                </small>
              </div>
            </div>
          </fieldset>
          <fieldset>
            <legend>Otros controles</legend>
            <div className="campos">
              <div className="campo">
                <label htmlFor="ej-nombre">Texto</label>
                <input id="ej-nombre" type="text" defaultValue="Gírgola de ejemplo" />
              </div>
              <div className="campo">
                <label htmlFor="ej-especie">Desplegable</label>
                <select id="ej-especie" defaultValue="girgola">
                  <option value="girgola">Gírgola (Pleurotus ostreatus)</option>
                  <option value="shiitake">Shiitake (Lentinula edodes)</option>
                </select>
              </div>
              <div className="campo">
                <label htmlFor="ej-fecha">Fecha</label>
                <input id="ej-fecha" type="date" defaultValue="2026-12-05" />
              </div>
              <div className="campo">
                <label htmlFor="ej-nota">Texto largo</label>
                <textarea id="ej-nota" rows={3} defaultValue="Primordios en los dos bloques." />
              </div>
              <div className="campo">
                <label htmlFor="ej-inactivo">Desactivado</label>
                <input id="ej-inactivo" type="text" defaultValue="No se puede cambiar" disabled />
              </div>
            </div>
            <div className="casilla">
              <input id="ej-casilla" type="checkbox" defaultChecked aria-describedby="ej-casilla-ayuda" />
              <div>
                <label htmlFor="ej-casilla">Esta caja lleva calentador</label>
                <small id="ej-casilla-ayuda" className="ayuda">
                  <code>.casilla</code>: la casilla a la izquierda, y a su lado la etiqueta con su ayuda.
                </small>
              </div>
            </div>
          </fieldset>
          <Ejemplo
            nombre={
              <>
                <code>.fila</code>: etiqueta, campo y botón en una línea; el campo se lleva el sitio que sobra
              </>
            }
          >
            <div className="fila">
              <label htmlFor="ej-direccion">Dirección</label>
              <input id="ej-direccion" type="text" placeholder="setops-caja1.local" />
              <button type="button">Añadir</button>
            </div>
          </Ejemplo>
        </form>
      </Pieza>

      <Pieza
        id="pestanas"
        origen={
          <>
            <code>CabeceraSeccion</code> (<code>cabecera-seccion.tsx</code>): la cabecera de cada sección, con su
            título, lo que va junto a él (<code>junto</code>), sus botones (<code>acciones</code>) y las pestañas de
            sus subsecciones (<code>pestanas</code>, <code>actual</code>). La primera subsección es la del día a
            día; las siguientes añaden profundidad; ← y → pasan de una a otra; se queda pegada arriba. Las
            pestañas son enlaces y la página marca la suya: funcionan sin JavaScript.
            Aquí, con <code>nivel=&#123;3&#125;</code> y <code>pegada=&#123;false&#125;</code> para enseñarla dentro
            de la página (así ni se pega ni le quita las flechas a la de arriba).
          </>
        }
      >
        <Ejemplo nombre="Con título, junto, una acción y tres pestañas">
          <CabeceraSeccion
            titulo="Cultivo de ejemplo"
            nivel={3}
            pegada={false}
            junto={<Insignia tono="bien">En curso</Insignia>}
            acciones={
              <a href="#pestanas" className="boton secundario pequeno">
                Una acción
              </a>
            }
            pestanas={[
              { id: "resumen", titulo: "Resumen", href: `${RUTA}#pestanas` },
              { id: "fases", titulo: "Fases", href: `${RUTA}#panel-derecho` },
              { id: "diario", titulo: "Diario", href: `${RUTA}#confirmacion` },
            ]}
            actual="resumen"
            etiqueta="Pestañas de ejemplo"
          />
        </Ejemplo>
      </Pieza>

      <Pieza
        id="panel-derecho"
        origen={
          <>
            <code>PanelDerecho</code> y <code>EnlacePanel</code> (<code>panel-derecho.tsx</code>): algo que se hace
            sin salir de la pantalla. Lo abre <code>?panel=</code> en la URL, así que funciona sin JavaScript; con
            él, se cierra con Escape y su ancho se cambia arrastrando el borde.
          </>
        }
      >
        <div className="fila">
          <EnlacePanel ruta={RUTA} parametros={parametros} panel="ejemplo">
            Abrir el panel derecho
          </EnlacePanel>
        </div>
      </Pieza>

      <Pieza
        id="confirmacion"
        origen={
          <>
            El modal de <code>dialogo-confirmar.tsx</code>, uno para todo lo que pregunta antes de hacer algo:{" "}
            <code>useConfirmacion()</code> dentro de un manejador y <code>BotonConfirmar</code> para enviar un
            formulario. Sin JavaScript, <code>BotonConfirmar</code> es un desplegable con el botón dentro.
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre={<code>useConfirmacion()</code>}>
            <EjemploConfirmacion />
          </Ejemplo>
          <Ejemplo nombre={<code>BotonConfirmar</code>}>
            <div className="fila">
              <EjemploBotonConfirmar />
            </div>
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="aviso-temporal"
        origen={
          <>
            <code>AvisoTemporal</code> dentro de <code>RegionAvisos</code> (<code>aviso-temporal.tsx</code>): la frase
            que sale abajo tras una acción y se va sola a los 8 segundos; se puede cerrar antes y espera mientras tiene
            el ratón encima o el foco dentro. Es para lo que se puede recuperar: en vez de preguntar antes de borrar, se
            borra y se ofrece «Deshacer» (lo borrado queda en la <a href="/sistema/papelera">papelera</a>). Lo que no
            se puede deshacer sigue con el modal de confirmación. Desde una acción de servidor se pone con{" "}
            <code>ponerAviso()</code> (<code>src/lib/aviso-servidor.ts</code>) y lo pinta el layout.
          </>
        }
      >
        <EjemploAvisoTemporal />
      </Pieza>

      <Pieza
        id="paleta"
        origen={
          <>
            La paleta de <code>paleta.tsx</code>: el buscador global, que se abre con Ctrl+K (⌘K en Mac) o con «Buscar»
            en la barra lateral. Es un modal con un combobox: las flechas mueven la opción activa, Intro la abre y Escape
            cierra. <code>Resaltado</code> (<code>resaltado.tsx</code>) marca lo buscado sin mirar acentos ni mayúsculas,
            y <code>&lt;kbd className=&quot;atajo&quot;&gt;</code> pinta una tecla. Los atajos de teclado
            (<code>atajos-teclado.tsx</code>, definidos en <code>src/lib/atajos.ts</code>) salen en la hoja que abre{" "}
            <kbd className="atajo">?</kbd> y en la ayuda con <code>TablaAtajos</code>.
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre={<code>DialogoPaleta</code>}>
            <EjemploPaleta />
          </Ejemplo>
          <Ejemplo nombre={<code>Resaltado</code>}>
            <p>
              <Resaltado texto="Gírgola en paja de trigo" terminos={["girgola", "trigo"]} />
            </p>
          </Ejemplo>
          <Ejemplo nombre="Atajo de teclado">
            <p>
              <kbd className="atajo">Ctrl K</kbd> <kbd className="atajo">Esc</kbd>
            </p>
          </Ejemplo>
          <Ejemplo nombre={<code>TablaAtajos</code>}>
            <TablaAtajos nivel={3} />
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="tareas"
        origen={
          <>
            <code>ListaTareas</code> (<code>tareas.tsx</code>): el borde izquierdo dice cuándo toca cada una (vencida,
            hoy, próxima, sin fecha, hecha). Con <code>compacta</code>, solo marcar hecha. Aquí no se pueden pulsar:
            sus botones actúan sobre tareas de verdad.
          </>
        }
      >
        <div className="ejemplos">
          <Ejemplo nombre="Completa">
            <div inert>
              <ListaTareas tareas={TAREAS} ahora_s={AHORA_S} zona={ZONA} />
            </div>
          </Ejemplo>
          <Ejemplo nombre={<code>compacta</code>}>
            <div inert>
              <ListaTareas tareas={TAREAS.slice(0, 3)} ahora_s={AHORA_S} zona={ZONA} compacta />
            </div>
          </Ejemplo>
        </div>
      </Pieza>

      <Pieza
        id="linea-actividad"
        origen={
          <>
            <code>DiasActividad</code> y <code>ListaActividad</code> (<code>lista-actividad.tsx</code>): las entradas del
            centro de actividad, con el icono y el nombre de su tipo, qué pasó, dónde (cultivo y caja, enlazados) y
            cuándo. Lo importante lleva una raya de color a la izquierda; lo nuevo desde la última visita, el fondo
            verde. <code>ListaActividad</code> es la de «Lo último» del panel, con fecha y hora.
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

      <Pieza
        id="flujo"
        origen={
          <>
            <code>FlujoReceta</code> (<code>flujo-receta.tsx</code>): las fases de una receta colocadas por niveles
            (de arriba abajo en pantallas estrechas), unidas por flechas con su condición escrita, con los cultivos
            que están en cada una. <code>actual</code> resalta una fase. Las flechas las traza{" "}
            <code>FlechasFlujo</code> en el navegador; sin JavaScript, una lineal pone «→» entre fases y una con
            ramas dice sus salidas en lista. El ejemplo no se puede pulsar: sus cultivos no existen.
          </>
        }
      >
        <div inert>
          <FlujoReceta recetaId="ejemplo" nombre="Gírgola en paja" nodos={NODOS} actual={1} />
        </div>
        <p className="meta">
          Con ramas (<code>transiciones</code>): una fase con varias salidas se abre en dos filas, y la vuelta del
          reposo es un arco discontinuo por encima con ↺. La lista de salidas de cada fase se queda para los lectores
          de pantalla. Debajo,{" "}
          <code>FormularioSalidas</code> (<code>formularios-cultivo.tsx</code>): un botón por cada salida de la fase actual
          que no va por días.
        </p>
        <div inert>
          <FlujoReceta
            recetaId="ejemplo-oleadas"
            nombre="Gírgola por oleadas"
            nodos={NODOS_OLEADAS}
            transiciones={TRANSICIONES_OLEADAS}
            actual={1}
          />
          <FormularioSalidas
            cultivoId={-3}
            salidas={[
              { transicion: 1, fase: "Reposo", rama: "Otra oleada", condicion: "hito", texto: "al anotar una cosecha" },
              { transicion: 3, fase: "Bloque agotado", rama: "Terminar ya", condicion: "manual", texto: "a mano" },
            ]}
          />
        </div>
        <p className="meta">
          <code>VistaPreviaReceta</code> (<code>vista-previa-receta.tsx</code>): el calendario de una receta empezada un
          día, si todo fuera por días (<code>previsualizar</code>), con la fase que espera un hito o una decisión
          marcada. Lo enseñan las fichas de <code>/recetas</code> y el editor visual.
        </p>
        <VistaPreviaReceta
          previa={previsualizar(
            { fases: NODOS_OLEADAS.map((n) => ({ nombre: n.nombre, perfil: n.perfil, dias: n.dias })), transiciones: TRANSICIONES_OLEADAS },
            AHORA_S,
            ZONA,
          )}
          zona={ZONA}
        />
      </Pieza>

      <Pieza
        id="minigrafica"
        origen={
          <>
            <code>Minigrafica</code> (<code>minigrafica.tsx</code>): las últimas 24 h de una magnitud, sin ejes, junto
            a su valor. El dibujo es decorativo; lo que dice va en un texto para lectores de pantalla.
          </>
        }
      >
        <dl className="medidas">
          {(
            [
              ["Humedad", "humedad_pct", "%", 0, 4, "hr", "91,2"],
              ["CO₂", "co2_ppm", "ppm", 0, 200, "co2", "720"],
              ["Temperatura", "temperatura_c", "°C", 1, 2, "temp", "19,6"],
            ] as const
          ).map(([titulo, campo, unidad, decimales, minimoRango, tono, valor]) => (
            <div key={campo}>
              <dt>{titulo}</dt>
              <dd>
                {valor}
                <small> {unidad}</small>
              </dd>
              <dd className="mini">
                <Minigrafica
                  serie={PUNTOS.map((p) => ({ t: p.t, v: p[campo] }))}
                  desde_s={AHORA_S - DIA_S}
                  hasta_s={AHORA_S}
                  unidad={unidad}
                  decimales={decimales}
                  minimoRango={minimoRango}
                  tono={tono}
                />
              </dd>
            </div>
          ))}
        </dl>
        <p className="meta">
          Tonos: <code>hr</code>, <code>co2</code> y <code>temp</code>.
        </p>
      </Pieza>

      <Pieza
        id="grafica"
        origen={
          <>
            <code>Grafica</code> (<code>grafica.tsx</code>): una serie con su consigna (banda, máximo o ninguna), el
            resumen en texto y la tabla por horas desplegable. Un hueco en los datos se deja en blanco, no se une.
          </>
        }
      >
        <div className="graficas">
          <Grafica
            titulo="Humedad relativa"
            unidad="%"
            decimales={1}
            minimoRango={10}
            campo="humedad_pct"
            consigna={{ tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" }}
            tono="hr"
            puntos={PUNTOS}
            desde_s={AHORA_S - DIA_S}
            hasta_s={AHORA_S}
            cubo_s={CUBO_S}
            zona={ZONA}
          />
          <Grafica
            titulo="CO₂"
            unidad="ppm"
            decimales={0}
            minimoRango={200}
            campo="co2_ppm"
            consigna={{ tipo: "maximo", maximo: "co2_maximo_ppm" }}
            tono="co2"
            puntos={PUNTOS}
            desde_s={AHORA_S - DIA_S}
            hasta_s={AHORA_S}
            cubo_s={CUBO_S}
            zona={ZONA}
          />
          <Grafica
            titulo="Temperatura (sin datos)"
            unidad="°C"
            decimales={1}
            minimoRango={4}
            id="ejemplo-sin-datos"
            serie={[]}
            consigna={{ tipo: "ninguna" }}
            tono="temp"
            puntos={[]}
            desde_s={AHORA_S - DIA_S}
            hasta_s={AHORA_S}
            cubo_s={CUBO_S}
            zona={ZONA}
          />
        </div>
      </Pieza>

      <Pieza
        id="grafica-explorador"
        origen={
          <>
            <code>GraficaExplorador</code> (<code>grafica-explorador.tsx</code>): una magnitud con una línea por
            caja, la del explorador de <code>/graficas</code>. Cada caja se distingue por el trazo y el marcador de su
            línea además del color, la leyenda va dentro del SVG y las marcas del periodo son líneas verticales con su
            texto. Con <code>hrefZoom</code> se acerca arrastrando; debajo, la descarga en PNG o SVG, el resumen por
            caja y la tabla.
          </>
        }
      >
        <div className="graficas-explorador">
          <GraficaExplorador
            id="ejemplo-varias-cajas"
            magnitud="humedad"
            series={[
              { nombre: "caja1", indice: 0, puntos: PUNTOS },
              {
                nombre: "caja2",
                indice: 1,
                puntos: PUNTOS.map((p) => ({ ...p, humedad_pct: p.humedad_pct === null ? null : p.humedad_pct - 4 })),
              },
            ]}
            visible={{ desde_s: AHORA_S - DIA_S, hasta_s: AHORA_S }}
            cubo_s={CUBO_S}
            zona={ZONA}
            marcas={[
              { t: AHORA_S - DIA_S / 2, tipo: "fase", texto: "Fase: fructificación", estacion_id: 1 },
              { t: AHORA_S - DIA_S / 4, tipo: "alerta", texto: "Alerta: humedad baja", estacion_id: 2 },
            ]}
          />
        </div>
      </Pieza>

      <Pieza
        id="mapa-calor"
        origen={
          <>
            <code>MapaCalor</code> (<code>mapa-calor.tsx</code>, con los datos de <code>src/lib/patrones.ts</code>): una
            fila por día y una columna por hora del reloj; cada celda, la media de esa hora. Por valor, una escala de un
            solo tono en cinco pasos (<code>--calor-1</code> a <code>--calor-5</code>) con su leyenda; por consigna,
            dentro o fuera, y fuera con una flecha hacia arriba o hacia abajo. Cada celda dice su valor al señalarla o
            enfocarla (con las flechas del teclado se recorre), y debajo van el resumen y la tabla con las cifras.
          </>
        }
      >
        <div className="graficas-explorador">
          <MapaCalor id="ejemplo-mapa-valor" titulo="Humedad relativa · por valor" mapa={MAPA} escala={ESCALA_MAPA} color="valor" zona={ZONA} />
          <MapaCalor id="ejemplo-mapa-consigna" titulo="Humedad relativa · por consigna" mapa={MAPA} escala={ESCALA_MAPA} color="consigna" zona={ZONA} />
        </div>
      </Pieza>

      <Pieza
        id="distribucion"
        origen={
          <>
            <code>GraficaDistribucion</code> (<code>grafica-distribucion.tsx</code>): el histograma de una magnitud, con
            la franja de la consigna de fondo y la mediana y los percentiles 5 y 95 rotulados. Los intervalos y la
            altura vienen de fuera, para comparar varios barra a barra. Debajo, el tiempo dentro, por encima y por
            debajo de la consigna en una frase, y la tabla de los intervalos.
          </>
        }
      >
        <div className="graficas-explorador">
          <GraficaDistribucion
            id="ejemplo-distribucion"
            titulo="Humedad relativa · caja1"
            magnitud="humedad"
            cifras={distribucion(MUESTRAS)}
            barras={BARRAS}
            intervalos={INTERVALOS}
            barraMaxima={Math.max(...BARRAS)}
            franja={{ tipo: "banda", abajo: 87, arriba: 93 }}
          />
        </div>
      </Pieza>

      <Pieza
        id="linea-de-vida"
        origen={
          <>
            <code>LineaDeVidaCultivo</code> (<code>linea-de-vida.tsx</code>, con los datos de{" "}
            <code>src/lib/linea-de-vida.ts</code>): la historia de un cultivo en bandas alineadas sobre un eje de
            tiempo. Lo que aún no ha llegado va con trazo discontinuo, cada hito tiene su símbolo y el clima se lee en
            la altura de la barra de cada día. Cada elemento es un enlace a su detalle; debajo, la tabla cronológica. En
            pantallas estrechas el eje baja en vertical. Con <code>compacta</code>, en pequeño y sin interacción, para
            un informe.
          </>
        }
      >
        <LineaDeVidaCultivo linea={VIDA} zona={ZONA} />
        <h3>Compacta</h3>
        <LineaDeVidaCultivo linea={VIDA} zona={ZONA} compacta />
      </Pieza>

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

      <Pieza
        id="micelio"
        origen={
          <>
            <code>SeccionMicelio</code>, <code>ResumenActividadMicelio</code> y <code>ExplicacionMicelio</code> (
            <code>micelio.tsx</code>, con los cálculos de <code>src/lib/micelio.ts</code>): la velocidad de subida del CO₂
            con el ventilador parado a lo largo de la vida de un cultivo, con sus cambios de fase y cosechas marcados, y
            la tendencia de los últimos días en una frase con su minigráfica. Siempre con la explicación de qué es y qué
            no es, y con el aviso si la caja se comparte.
          </>
        }
      >
        <SeccionMicelio
          cultivoId={1}
          datos={MICELIO.datos}
          visible={{ desde_s: MICELIO.inicio, hasta_s: AHORA_S }}
          marcas={MICELIO.marcas}
          zona={ZONA}
        />
        <h3>Tendencia en «Cómo va»</h3>
        <ResumenActividadMicelio resumen={MICELIO.resumen} companeros={[]} href="#micelio" />
      </Pieza>

      <Pieza
        id="ciclo"
        origen={
          <>
            <code>CicloDiaNoche</code> (<code>ciclo-dia-noche.tsx</code>, con los datos de <code>src/lib/ciclo.ts</code>):
            en el panel de una caja y en «Cómo va» de un cultivo, el tramo en vigor y hasta cuándo, los dos juegos de
            consignas del perfil y el límite de que el horario vive en la web. Si alguien ha cambiado las consignas a
            mano, cuándo vuelve el ciclo y el botón para volver ya.
          </>
        }
      >
        <CicloDiaNoche ciclo={CICLO.estado} zona={ZONA} />
        <h3>Consignas cambiadas a mano</h3>
        <CicloDiaNoche ciclo={CICLO.manual} zona={ZONA} conPerfil={false} />
      </Pieza>

      <Pieza
        id="genealogia"
        origen={
          <>
            <code>ArbolGenealogia</code> y <code>AvisoContaminacionHermanos</code> (<code>genealogia.tsx</code>, con los
            datos de <code>src/lib/genealogia.ts</code>): en el resumen de un cultivo, de quién viene hasta el primero de
            la cadena (y su lote externo), qué ha salido de él y cuántos hermanos tiene.
          </>
        }
      >
        <ArbolGenealogia
          cultivo={{ id: 3, nombre: "Gírgola lote 3", relacion: "inoculo" }}
          ascendencia={{
            antepasados: [
              { id: 2, nombre: "Grano madre G2", especie: "Pleurotus ostreatus", inicio: AHORA_S - 40 * 86_400, fin: AHORA_S - 20 * 86_400, estacion_nombre: "caja1", relacion: "division" },
              { id: 1, nombre: "Placa HK35", especie: "Pleurotus ostreatus", inicio: AHORA_S - 60 * 86_400, fin: AHORA_S - 45 * 86_400, estacion_nombre: "caja1", relacion: null },
            ],
            lote: { proveedor: "Micelios del Norte", referencia: "HK35", fecha: AHORA_S - 62 * 86_400 },
          }}
          descendencia={[
            {
              id: 4,
              nombre: "Gírgola lote 3 · división A",
              especie: "Pleurotus ostreatus",
              inicio: AHORA_S - 3 * 86_400,
              fin: null,
              estacion_nombre: "caja2",
              relacion: "division",
              hijos: [],
            },
          ]}
          hermanos={[
            { id: 5, nombre: "Gírgola lote 4", especie: "Pleurotus ostreatus", inicio: AHORA_S - 9 * 86_400, fin: null, estacion_nombre: "caja2", relacion: "inoculo", en_curso: true },
          ]}
          fecha={new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, dateStyle: "medium" })}
        />
        <h3>Aviso de un cultivo contaminado</h3>
        <AvisoContaminacionHermanos
          cultivoId={3}
          aviso={{
            incidencia: { id: 1, ts: AHORA_S - 3_600, texto: "Moho verde (Trichoderma) en una esquina del bloque" },
            hermanos: [
              { id: 5, nombre: "Gírgola lote 4", especie: "Pleurotus ostreatus", inicio: AHORA_S - 9 * 86_400, fin: null, estacion_nombre: "caja2", relacion: "inoculo", en_curso: true, con_tarea: false },
              { id: 7, nombre: "Gírgola lote 5", especie: "Pleurotus ostreatus", inicio: AHORA_S - 8 * 86_400, fin: null, estacion_nombre: "caja1", relacion: "inoculo", en_curso: true, con_tarea: true },
            ],
          }}
          fecha={new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, dateStyle: "medium", timeStyle: "short" })}
        />
        <h3>Sin origen ni descendencia</h3>
        <ArbolGenealogia
          cultivo={{ id: 6, nombre: "Melena de león", relacion: null }}
          ascendencia={{ antepasados: [], lote: null }}
          descendencia={[]}
          hermanos={[]}
          fecha={new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, dateStyle: "medium" })}
        />
      </Pieza>

      <Pieza
        id="etiquetas"
        origen={
          <>
            <code>CodigoQr</code>, <code>Etiqueta</code>, <code>HojasEtiquetas</code> y <code>OpcionesImpresion</code> (
            <code>etiquetas.tsx</code>): el QR se genera en la web (<code>src/lib/qr.ts</code>, sin servicios externos) y
            sale oscuro sobre claro en los dos temas. Las hojas van a tamaño real, en mm, y al imprimir sale solo la hoja.
          </>
        }
      >
        <div className="fila">
          <CodigoQr texto="http://setops.local:3000/cultivos/3?desde=qr" etiqueta="QR de ejemplo" className="qr-catalogo" />
        </div>
        <h3>Hoja adhesiva de 105 × 57 mm, con una etiqueta de cultivo y otra de estación</h3>
        <HojasEtiquetas
          formato={FORMATOS_ETIQUETA.find((f) => f.id === "adhesiva-105x57")!}
          etiquetas={[
            etiquetaCultivo(
              { id: 3, nombre: "Gírgola lote 3", especie: "Pleurotus ostreatus", inicio: AHORA_S - 10 * 86_400, origen_cultivo_id: 2, origen_relacion: "inoculo" },
              { antepasados: [{ id: 2, nombre: "Grano madre G2", especie: "", inicio: AHORA_S - 40 * 86_400, fin: null, estacion_nombre: "caja1", relacion: null }], lote: null },
              "http://setops.local:3000",
              ZONA,
            ),
            etiquetaEstacion({ id: 1, nombre: "caja1", plazas: 2 }, "http://setops.local:3000"),
          ]}
        />
      </Pieza>

      <Pieza
        id="galeria"
        origen={
          <>
            <code>GaleriaDiario</code> y su visor (<code>galeria-diario.tsx</code>), <code>CompararFotos</code> (
            <code>comparar-fotos.tsx</code>), <code>CampoEtiquetas</code> (<code>campo-etiquetas.tsx</code>) y{" "}
            <code>EtiquetasAnotacion</code> (<code>filtro-diario.tsx</code>): la pestaña Diario de un cultivo, con los
            datos de <code>src/lib/diario.ts</code>. Aquí, con imágenes de muestra.
          </>
        }
      >
        <GaleriaDiario
          fotos={FOTOS_EJEMPLO}
          tramos={[
            { fase: "Incubación", desde: 0, hasta: 1 },
            { fase: "Fructificación", desde: 1, hasta: 3 },
          ]}
        />
        <h3>Dos fotos comparadas</h3>
        <CompararFotos a={FOTOS_EJEMPLO[1]} b={FOTOS_EJEMPLO[2]} quitar="/sistema/componentes#galeria" />
        <h3>Campo de etiquetas y etiquetas de una anotación</h3>
        <CampoEtiquetas id="ej-etiquetas" usadas={["primordios", "riego", "contaminación"]} valorInicial="primordios, " />
        <EtiquetasAnotacion etiquetas={["primordios", "riego"]} />
      </Pieza>

      <Pieza
        id="pasos"
        origen={
          <>
            <code>PasosAsistente</code> y <code>BotonesPaso</code> (<code>pasos-asistente.tsx</code>): el asistente para
            empezar un cultivo (<code>/cultivos/nuevo</code>). Los pasos hechos son enlaces para volver; cada botón envía el
            formulario del paso con <code>name=&quot;paso&quot;</code>, así que funciona sin JavaScript.
          </>
        }
      >
        <PasosAsistente pasos={PASOS_ASISTENTE} actual="donde" enlace={() => "/sistema/componentes#pasos"} etiqueta="Pasos de ejemplo" />
        <form action="/sistema/componentes" method="get" className="formulario-cultivo">
          <BotonesPaso anterior={PASOS_ASISTENTE[1]} siguiente={PASOS_ASISTENTE[3]} />
        </form>
      </Pieza>

      <Pieza
        id="version"
        origen={
          <>
            <code>AvisoVersion</code> (<code>aviso-version.tsx</code>): la línea de arriba cuando se ha publicado una versión
            nueva, con «Ver» y «Ahora no». <code>EsperaActualizacion</code> (<code>version-web.tsx</code>): mientras la web
            se reinicia con el botón de «Versión» de <Link href="/sistema#version">Sistema</Link>, pregunta a{" "}
            <code>/api/salud</code> hasta ver la versión nueva y recarga.
          </>
        }
      >
        <div className="aviso-version" role="note" data-ejemplo-aviso-version>
          <span>Hay una versión nueva de setops (0.3.0).</span>
          <a href="/sistema/componentes#version" className="boton secundario pequeno">
            Ver
          </a>
          <button type="button" className="secundario pequeno">
            Ahora no
          </button>
        </div>
        <EsperaActualizacion hacia="0.3.0" sondear={false} />
      </Pieza>

      <Pieza
        id="demo"
        origen={
          <>
            <code>LeyendaDemo</code> (<code>leyenda-demo.tsx</code>): la franja fija de arriba en modo demo (
            <code>SETOPS_DEMO</code>), en todas las páginas. <code>GuardaDemo</code> (<code>guarda-demo.tsx</code>): el aviso
            que sale abajo al pulsar un botón que escribiría; en la demo no se envía nada.
          </>
        }
      >
        <LeyendaDemo ejemplo />
        <p className="aviso-demo" data-ejemplo-aviso-demo>
          En la demo no se puede modificar nada. Es una instancia de demostración.
        </p>
      </Pieza>

      {panel === "ejemplo" ? (
        <PanelDerecho id="ejemplo" titulo="Panel de ejemplo" subtitulo="Lo que se hace sin salir de la pantalla" ruta={RUTA} parametros={parametros}>
          <section>
            <p className="ayuda-seccion">
              Aquí va el contenido: un formulario, casi siempre. Se cierra con «Cerrar», con Escape o pulsando fuera,
              y su ancho se cambia arrastrando el borde izquierdo.
            </p>
            <Vacio>El panel de ejemplo no tiene nada que guardar.</Vacio>
          </section>
        </PanelDerecho>
      ) : null}
    </>
  );
}
