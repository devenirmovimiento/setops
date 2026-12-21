// Qué componente de @bardioc/ui lleva debajo cada pieza de la web, y qué se queda nativo y por
// qué: la tabla de equivalencias de la sección «Bardioc en setops» del catálogo
// (piezas/bardioc.tsx) y la línea «De Bardioc» de cada sección (`Pieza`, pieza.tsx). Un
// componente que pasa a Bardioc se apunta aquí, y en web/README.md, «Componentes de Bardioc».

import type { IdSeccion } from "./secciones";

export interface Equivalencia {
  /** La pieza de la web, con su API en español. */
  setops: string;
  archivo: string;
  /** Lo que lleva debajo. */
  bardioc: string;
  /** De dónde sale: sus componentes (`@bardioc/ui/components`) o sus primitivas de shadcn. */
  de: "Bardioc" | "shadcn";
  /** Lo que la web le cambia o le pone. */
  notas: string;
  /** Las secciones del catálogo que la enseñan. */
  secciones: readonly IdSeccion[];
}

export const EQUIVALENCIAS: readonly Equivalencia[] = [
  {
    setops: "Boton, BotonEnlace",
    archivo: "boton.tsx",
    bardioc: "Button",
    de: "Bardioc",
    notas: "primario → default, secundario → outline, discreto → link, peligro → destructive; el enlace, con asChild (sigue siendo el <a> de la web). plano y clasesBoton, nativos.",
    secciones: ["botones", "selectores"],
  },
  {
    setops: "Boton ocupado",
    archivo: "boton.tsx",
    bardioc: "Spinner",
    de: "shadcn",
    notas: "Gira en el sitio del icono mientras dura aria-busy, decorativo: sin su role=\"status\" ni su «Loading».",
    secciones: ["botones"],
  },
  {
    setops: "GrupoBotones",
    archivo: "boton.tsx",
    bardioc: "ButtonGroup",
    de: "shadcn",
    notas: "role=\"group\" (o \"list\", con lista). Los botones van sueltos y bajan de línea: pegados no caben a 390 px.",
    secciones: ["botones", "selectores"],
  },
  {
    setops: "SelectorSegmentado",
    archivo: "selector-segmentado.tsx",
    bardioc: "ButtonGroup y Button",
    de: "shadcn",
    notas: "Enlaces con aria-current (o la marca ✓ / + del de varias) en un <nav> con su nombre.",
    secciones: ["selectores"],
  },
  {
    setops: "Chip (y EstadoConexion, InsigniaCultivo…)",
    archivo: "chip.tsx",
    bardioc: "Badge",
    de: "Bardioc",
    notas: "Los colores de cada tono, los de la web, con su contraste comprobado.",
    secciones: ["insignias", "estado-estacion"],
  },
  {
    setops: "EtiquetaEstado",
    archivo: "etiqueta-estado.tsx",
    bardioc: "StatusLabel",
    de: "Bardioc",
    notas: "Con la forma de la web (✓ ▲ ✕ ‖ ○ ● ◆) en lugar de su icono. EstadoGeneral, la fila de EstadoActuador y la pared.",
    secciones: ["insignias", "estado-estacion", "estado-actuador"],
  },
  {
    setops: "PuntoEstado",
    archivo: "etiqueta-estado.tsx",
    bardioc: "StatusDot",
    de: "Bardioc",
    notas: "El punto que late en «conectada» y el hueco de «comprobando…»; decorativo.",
    secciones: ["insignias", "estado-estacion"],
  },
  {
    setops: "Campo (texto, número, fecha…)",
    archivo: "campo.tsx",
    bardioc: "Input, y el Textarea de shadcn",
    de: "Bardioc",
    notas: "El mismo <input> o <textarea>, con sus atributos, su etiqueta, su ayuda y su error enlazados.",
    secciones: ["campos", "seccion-consignas", "formulario-tarea"],
  },
  {
    setops: "Campo con unidad, ConUnidad",
    archivo: "campo.tsx",
    bardioc: "InputGroup, InputGroupInput, InputGroupAddon, InputGroupText",
    de: "Bardioc",
    notas: "La unidad dentro del borde del campo, leída con él (aria-describedby).",
    secciones: ["campos", "seccion-consignas"],
  },
  {
    setops: "Tabla, TablaDatos",
    archivo: "tabla.tsx",
    bardioc: "Table (y sus partes) y Pagination",
    de: "shadcn",
    notas: "Los enlaces de la paginación, con el enlace de la web (el PaginationLink de shadcn es un <a> que recarga la página).",
    secciones: ["tabla-datos"],
  },
  {
    setops: "ListaDatos, Dato",
    archivo: "lista-datos.tsx",
    bardioc: "DescriptionList, DescriptionListItem",
    de: "Bardioc",
    notas:
      "En fila o en columnas; un dato vacío dice «—». Columnas es orientation=\"horizontal\": el nombre en una columna de 10rem (--description-list-label-width) y apilado cuando la lista mide menos de 28rem.",
    secciones: ["lista-datos"],
  },
  {
    setops: "Tecla",
    archivo: "tecla.tsx",
    bardioc: "Kbd",
    de: "Bardioc",
    notas: "Una tecla o un atajo, con fondo hundido y borde fino.",
    secciones: ["paleta"],
  },
  {
    setops: "EstadoVacio",
    archivo: "compartidos.tsx",
    bardioc: "Empty, EmptyHeader, EmptyMedia",
    de: "shadcn",
    notas: "El de shadcn y no el de Bardioc: el de Bardioc pone siempre un <h2>, y un vacío no es un título.",
    secciones: ["ayuda-y-estados"],
  },
  {
    setops: "Esqueleto",
    archivo: "esqueleto.tsx",
    bardioc: "Skeleton",
    de: "shadcn",
    notas: "Sin su parpadeo: el esqueleto entra apagado y se queda quieto.",
    secciones: [],
  },
];

export interface Nativo {
  pieza: string;
  /** Lo de Bardioc que haría lo mismo. */
  bardioc: string;
  porque: string;
  secciones: readonly IdSeccion[];
}

/** Lo que se queda nativo a propósito. La razón de casi todo: la web funciona sin JavaScript. */
export const NATIVOS: readonly Nativo[] = [
  {
    pieza: "El desplegable, las casillas y los radios de Campo (CampoCasilla, GrupoOpciones, Opcion)",
    bardioc: "Select, Checkbox, RadioGroup",
    porque: "Son de Radix: sin JavaScript no se abren ni se envían con el formulario.",
    secciones: ["campos", "vistas"],
  },
  {
    pieza: "Plegable",
    bardioc: "Accordion, Collapsible",
    porque: "Un <details> se abre sin JavaScript, con el teclado y al buscar en la página.",
    secciones: ["plegables"],
  },
  {
    pieza: "El modal de confirmación",
    bardioc: "Dialog, AlertDialog",
    porque: "Un <dialog> nativo (atrapa el foco, Escape lo cierra); sin JavaScript, BotonConfirmar es un Plegable con lo que se pierde y el botón que envía.",
    secciones: ["confirmacion"],
  },
  {
    pieza: "La ayuda de un término, la lista del estado general y el menú de una salida",
    bardioc: "Tooltip, Popover, DropdownMenu",
    porque: "El atributo popover del navegador se abre sin JavaScript (popovertarget) y con el teclado.",
    secciones: ["ayuda-y-estados", "estado-estacion", "estado-actuador"],
  },
  {
    pieza: "Pestañas",
    bardioc: "Tabs",
    porque: "Cada pestaña es una dirección (un enlace con aria-current), no un estado del navegador.",
    secciones: ["pestanas"],
  },
  {
    pieza: "Aviso, MensajeResultado y Tarjeta",
    bardioc: "Alert, Card",
    porque: "Los suyos son siempre un <div> (y el Alert, role=\"alert\"); los de la web son también <li>, <p>, <article> o <section>, y el servidor no pinta alertas.",
    secciones: ["avisos", "resultado", "tarjetas"],
  },
  {
    pieza: "Medida, GrupoMedidas",
    bardioc: "StatusLabel, DescriptionList",
    porque: "Teselas con su propio dibujo; su estado lleva la tendencia detrás y en un tercio de 390 px un StatusLabel, que no se parte, acabaría en «…».",
    secciones: ["medida", "clima-cultivo"],
  },
  {
    pieza: "Las barras de avance (fases, depósito, tiempo en consigna, BarraProgreso)",
    bardioc: "Progress",
    porque: "<meter>, <progress> y el role=\"progressbar\" de BarraProgreso dicen su valor sin JavaScript; el de Bardioc es de Radix.",
    secciones: ["foco-cultivo", "barra-progreso"],
  },
  {
    pieza: "Las gráficas",
    bardioc: "BarChart y los demás",
    porque: "SVG propio pintado en el servidor, con su tabla de datos; los de Bardioc son de Recharts y se dibujan en el navegador.",
    secciones: ["marco-grafica", "minigrafica", "grafica", "grafica-explorador", "mapa-calor", "distribucion", "oleadas-comparar"],
  },
  {
    pieza: "Las tablas de rejilla fija (la chuleta de atajos, las de la placa, las de la guía de construcción…)",
    bardioc: "Table",
    porque: "No son listas de filas que ordenar o paginar: van a mano, con su porqué en tests/a-mano.test.ts.",
    secciones: ["tabla"],
  },
  {
    pieza: "Las teselas de la portada",
    bardioc: "Tile, TileGrid",
    porque: "Su TileTrigger es un <button> con onClick, no un enlace: sin JavaScript no abre nada; la Tarjeta con href sí.",
    secciones: ["tarjetas"],
  },
  {
    pieza: "Los filtros de las listas",
    bardioc: "FacetedFilter",
    porque: "Es un menú de Radix con su estado en el cliente; los filtros de la web son formularios GET que funcionan sin JavaScript.",
    secciones: ["campos"],
  },
  {
    pieza: "El detalle de un estado",
    bardioc: "StatusLabel con details",
    porque: "El detalle sale en un tooltip de Radix; EstadoGeneral usa el popover nativo del navegador.",
    secciones: ["estado-estacion"],
  },
  {
    pieza: "El botón de copiar",
    bardioc: "CopyButton",
    porque: "Sus textos vienen de @bardioc/i18n-core, con respaldo en inglés, y la web va en español; además copia con JavaScript.",
    secciones: ["campos"],
  },
  {
    pieza: "El aviso temporal (ponerAviso)",
    bardioc: "Sonner",
    porque: "Necesita JavaScript para mostrarse; el aviso de la web llega también tras recargar la página.",
    secciones: ["avisos"],
  },
];

/** Lo de Bardioc que enseña una sección del catálogo. */
export const bardiocDe = (id: IdSeccion) => EQUIVALENCIAS.filter((e) => e.secciones.includes(id));

/** Lo que una sección enseña nativo a propósito. */
export const nativoDe = (id: IdSeccion) => NATIVOS.filter((n) => n.secciones.includes(id));
