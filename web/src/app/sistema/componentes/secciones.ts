// Las secciones del catálogo de componentes (/sistema/componentes). Un componente compartido
// nuevo se añade aquí y en la página; `tests/catalogo.test.ts` comprueba que las dos coinciden.

/** Las secciones del catálogo, en su orden: el índice de arriba y los `id` de las anclas. */
export const SECCIONES_CATALOGO = [
  { id: "botones", titulo: "Botones" },
  { id: "insignias", titulo: "Insignias" },
  { id: "resultado", titulo: "MensajeResultado" },
  { id: "ayuda-y-estados", titulo: "Ayuda, Vacio, NoDisponible y AyudaTermino" },
  { id: "avisos", titulo: "Avisos y alertas" },
  { id: "seccion", titulo: "Seccion" },
  { id: "vistas", titulo: "Vistas: casillas y desplegable" },
  { id: "tarjetas", titulo: "Tarjetas" },
  { id: "tabla", titulo: "Tabla" },
  { id: "tabla-datos", titulo: "Tabla de datos" },
  { id: "campos", titulo: "Campos de formulario" },
  { id: "pestanas", titulo: "Pestañas" },
  { id: "panel-derecho", titulo: "Panel derecho" },
  { id: "confirmacion", titulo: "Modal de confirmación" },
  { id: "aviso-temporal", titulo: "Aviso temporal" },
  { id: "paleta", titulo: "Paleta de búsqueda" },
  { id: "tareas", titulo: "Lista de tareas" },
  { id: "linea-actividad", titulo: "Línea de actividad" },
  { id: "flujo", titulo: "Flujo de fases" },
  { id: "minigrafica", titulo: "Minigráfica" },
  { id: "grafica", titulo: "Gráfica" },
  { id: "grafica-explorador", titulo: "Gráfica de varias cajas" },
  { id: "mapa-calor", titulo: "Mapa de calor por día y hora" },
  { id: "distribucion", titulo: "Distribución (histograma)" },
  { id: "linea-de-vida", titulo: "Línea de vida de un cultivo" },
  { id: "actividad", titulo: "Actividad de las salidas" },
  { id: "micelio", titulo: "Actividad del micelio" },
  { id: "ciclo", titulo: "Ciclo día y noche" },
  { id: "genealogia", titulo: "Genealogía de un cultivo" },
  { id: "etiquetas", titulo: "Etiquetas con QR" },
  { id: "galeria", titulo: "Galería y comparación de fotos" },
  { id: "pasos", titulo: "Pasos de un asistente" },
  { id: "version", titulo: "Versión nueva y actualización" },
  { id: "demo", titulo: "Leyenda y aviso de la demo" },
] as const;

export type IdSeccion = (typeof SECCIONES_CATALOGO)[number]["id"];
