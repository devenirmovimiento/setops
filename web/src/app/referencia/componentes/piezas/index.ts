// Una sección del catálogo por archivo (piezas/<id>.tsx). Una sección nueva se añade a
// `secciones.ts` y aquí; `tests/catalogo.test.ts` comprueba que coinciden.

import type { ComponentType } from "react";
import type { IdSeccion } from "../secciones";
import type { PropsPieza } from "../pieza";
import { CatalogoFundamentos } from "./fundamentos";
import { CatalogoBardioc } from "./bardioc";
import { CatalogoBotones } from "./botones";
import { CatalogoInsignias } from "./insignias";
import { CatalogoResultado } from "./resultado";
import { CatalogoAyudaYEstados } from "./ayuda-y-estados";
import { CatalogoAvisos } from "./avisos";
import { CatalogoPlegables } from "./plegables";
import { CatalogoEstadoEstacion } from "./estado-estacion";
import { CatalogoMedida } from "./medida";
import { CatalogoEstadoActuador } from "./estado-actuador";
import { CatalogoClimaCultivo } from "./clima-cultivo";
import { CatalogoSeccion } from "./seccion";
import { CatalogoVistas } from "./vistas";
import { CatalogoTarjetas } from "./tarjetas";
import { CatalogoComposicion } from "./composicion";
import { CatalogoListaDatos } from "./lista-datos";
import { CatalogoTabla } from "./tabla";
import { CatalogoTablaDatos } from "./tabla-datos";
import { CatalogoCampos } from "./campos";
import { CatalogoSelectores } from "./selectores";
import { CatalogoSeccionConsignas } from "./seccion-consignas";
import { CatalogoFormularioTarea } from "./formulario-tarea";
import { CatalogoPestanas } from "./pestanas";
import { CatalogoIconos } from "./iconos";
import { CatalogoIlustraciones } from "./ilustraciones";
import { CatalogoPanelDerecho } from "./panel-derecho";
import { CatalogoConfirmacion } from "./confirmacion";
import { CatalogoAvisoTemporal } from "./aviso-temporal";
import { CatalogoPaleta } from "./paleta";
import { CatalogoTareas } from "./tareas";
import { CatalogoLineaActividad } from "./linea-actividad";
import { CatalogoFlujo } from "./flujo";
import { CatalogoMarcoGrafica } from "./marco-grafica";
import { CatalogoMinigrafica } from "./minigrafica";
import { CatalogoGrafica } from "./grafica";
import { CatalogoGraficaExplorador } from "./grafica-explorador";
import { CatalogoGraficaMedida } from "./grafica-medida";
import { CatalogoMapaCalor } from "./mapa-calor";
import { CatalogoDistribucion } from "./distribucion";
import { CatalogoOleadasComparar } from "./oleadas-comparar";
import { CatalogoLineaDeVida } from "./linea-de-vida";
import { CatalogoFocoCultivo } from "./foco-cultivo";
import { CatalogoBarraProgreso } from "./barra-progreso";
import { CatalogoActividad } from "./actividad";
import { CatalogoMicelio } from "./micelio";
import { CatalogoLuzDiaria } from "./luz-diaria";
import { CatalogoAguaDeLaFase } from "./agua-de-la-fase";
import { CatalogoCiclo } from "./ciclo";
import { CatalogoTramosDia } from "./tramos-dia";
import { CatalogoAclimatacion } from "./aclimatacion";
import { CatalogoConvivencia } from "./convivencia";
import { CatalogoEncajeCaja } from "./encaje-caja";
import { CatalogoEstresCultivo } from "./horas-fuera-de-rango";
import { CatalogoGenealogia } from "./genealogia";
import { CatalogoEtiquetas } from "./etiquetas";
import { CatalogoGaleria } from "./galeria";
import { CatalogoPasos } from "./pasos";
import { CatalogoVersion } from "./version";
import { CatalogoDemo } from "./demo";

/** El componente que pinta cada sección del catálogo. */
export const PIEZAS: Record<IdSeccion, ComponentType<PropsPieza>> = {
  fundamentos: CatalogoFundamentos,
  bardioc: CatalogoBardioc,
  botones: CatalogoBotones,
  insignias: CatalogoInsignias,
  resultado: CatalogoResultado,
  "ayuda-y-estados": CatalogoAyudaYEstados,
  avisos: CatalogoAvisos,
  plegables: CatalogoPlegables,
  "estado-estacion": CatalogoEstadoEstacion,
  medida: CatalogoMedida,
  "estado-actuador": CatalogoEstadoActuador,
  "clima-cultivo": CatalogoClimaCultivo,
  seccion: CatalogoSeccion,
  vistas: CatalogoVistas,
  tarjetas: CatalogoTarjetas,
  composicion: CatalogoComposicion,
  "lista-datos": CatalogoListaDatos,
  tabla: CatalogoTabla,
  "tabla-datos": CatalogoTablaDatos,
  campos: CatalogoCampos,
  selectores: CatalogoSelectores,
  "seccion-consignas": CatalogoSeccionConsignas,
  "formulario-tarea": CatalogoFormularioTarea,
  pestanas: CatalogoPestanas,
  iconos: CatalogoIconos,
  ilustraciones: CatalogoIlustraciones,
  "panel-derecho": CatalogoPanelDerecho,
  confirmacion: CatalogoConfirmacion,
  "aviso-temporal": CatalogoAvisoTemporal,
  paleta: CatalogoPaleta,
  tareas: CatalogoTareas,
  "linea-actividad": CatalogoLineaActividad,
  flujo: CatalogoFlujo,
  "marco-grafica": CatalogoMarcoGrafica,
  minigrafica: CatalogoMinigrafica,
  grafica: CatalogoGrafica,
  "grafica-explorador": CatalogoGraficaExplorador,
  "grafica-medida": CatalogoGraficaMedida,
  "mapa-calor": CatalogoMapaCalor,
  distribucion: CatalogoDistribucion,
  "oleadas-comparar": CatalogoOleadasComparar,
  "linea-de-vida": CatalogoLineaDeVida,
  "foco-cultivo": CatalogoFocoCultivo,
  "barra-progreso": CatalogoBarraProgreso,
  actividad: CatalogoActividad,
  micelio: CatalogoMicelio,
  "luz-diaria": CatalogoLuzDiaria,
  "agua-de-la-fase": CatalogoAguaDeLaFase,
  ciclo: CatalogoCiclo,
  "tramos-dia": CatalogoTramosDia,
  aclimatacion: CatalogoAclimatacion,
  convivencia: CatalogoConvivencia,
  "encaje-caja": CatalogoEncajeCaja,
  "horas-fuera-de-rango": CatalogoEstresCultivo,
  genealogia: CatalogoGenealogia,
  etiquetas: CatalogoEtiquetas,
  galeria: CatalogoGaleria,
  pasos: CatalogoPasos,
  version: CatalogoVersion,
  demo: CatalogoDemo,
};
