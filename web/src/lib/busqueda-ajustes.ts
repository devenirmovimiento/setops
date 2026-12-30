// Lo que el buscador (src/lib/busqueda.ts) sabe de los ajustes: para cada sección de una
// estación que tiene ajustes o acciones, y para cada grupo de Ajustes de la web (`/sistema`),
// las palabras por las que se encuentra y la línea de detalle que lo resume. Buscar «sonda»
// lleva a «Instalación» de cada caja; «copia», al grupo de copias de seguridad.
//
// Solo nombres y palabras fijas: ningún valor de la estación (ni tokens, ni contraseñas, ni
// direcciones) y ninguna petición a la placa. Los `id` son los de `SECCIONES_ESTACION`
// (src/lib/secciones-estacion.ts) y `GRUPOS_AJUSTES` (src/lib/secciones-web.ts); un test
// comprueba que no hay ninguno inventado (tests/busqueda.test.ts).

import { CAPACIDADES } from "./api-estacion/tipos";
import { tieneCapacidad, type Estacion } from "./estaciones";
import type { IdSeccionEstacion } from "./secciones-estacion";
import type { GrupoAjustes } from "./secciones-web";

export interface AjusteEstacion {
  seccion: IdSeccionEstacion;
  /** Lo que se ve en la segunda línea del resultado: lo que hay dentro. */
  detalle: string;
  /** Otras palabras por las que se encuentra, además del título de la sección y del detalle. */
  claves: string;
  /**
   * Además de estar la sección (src/lib/secciones-presentes.ts), la estación tiene que poder
   * con ello: sin la capacidad, la sección solo diría que no está disponible.
   */
  requiere?: (estacion: Pick<Estacion, "capacidades">) => boolean;
}

/** Las secciones de una estación con ajustes o acciones, en el orden en que se pintan. */
export const AJUSTES_ESTACION: readonly AjusteEstacion[] = [
  {
    seccion: "pausa",
    detalle: "pausa de mantenimiento, todo apagado",
    claves: "parar detener apagar todo limpiar limpieza mantenimiento reanudar",
  },
  {
    seccion: "servicio",
    detalle: "fuera de servicio, caja vacía o guardada",
    claves: "fuera de servicio en servicio vacia guardada parada sin uso",
  },
  {
    seccion: "mantenimiento",
    detalle: "filtros, limpieza y recambios",
    claves: "filtro hepa limpiar limpieza recambio repuesto vencido intervalo hecho",
  },
  {
    seccion: "riego",
    detalle: "último riego y quitar el bloqueo de la bomba",
    claves: "riego regar bomba bloqueo bloqueada desbloquear rearmar bandeja maceta agua tope diario",
  },
  {
    seccion: "suelo",
    detalle: "calibrar las sondas de humedad del suelo",
    claves: "calibrar calibracion sonda humedad suelo tierra maceta riego regar seco capacitiva aire agua",
  },
  {
    seccion: "agua",
    detalle: "calibrar las sondas de pH y de conductividad",
    claves: "calibrar calibracion sonda ph ec conductividad agua deposito hidroponia hidroponico nutrientes sales patron tampon acidez",
  },
  {
    seccion: "firmware",
    detalle: "actualizar el firmware de la placa",
    claves: "actualizar actualizacion ota version nueva subir binario release automatico",
  },
  {
    seccion: "consignas",
    detalle: "temperatura, humedad y CO₂ objetivo",
    claves: "consigna objetivo temperatura humedad co2 co₂ ventilacion niebla banda margen dia noche perfil fase",
  },
  {
    seccion: "funciones",
    detalle: "horario y brillo de la luz, recirculación, bomba de rellenado, riego, deshumidificador, frío, CO₂ y potencia de cada ventilador",
    claves: "luz horario encender apagar brillo rampa amanecer atardecer corte temperatura potencia pwm recirculacion ventilador interior aire bomba rellenado llenado deposito rearmar riego regar dosis umbral maceta deshumidificador secado secar humedad alta compresor frio enfriar enfriador nevera peltier calor temperatura alta co2 enriquecer plantas valvula electrovalvula botella pulso gas regulador",
  },
  {
    seccion: "plazas",
    detalle: "cuántos cultivos caben a la vez",
    claves: "plazas cultivos a la vez capacidad compartir",
  },
  {
    seccion: "instalacion",
    detalle: "sonda del sustrato, calentador, altitud, flotador, calibrar el CO₂…",
    claves:
      "calentador altitud presion autocalibracion co2 co₂ calibrar calibracion scd40 flotador nivel deposito agua " +
      "sonda sustrato ds18b20 correccion potencia ventilador pwm autoajuste rafaga niebla atomizadores polaridad salidas " +
      "contraseña de actualizacion",
    requiere: (e) => tieneCapacidad(e, CAPACIDADES.ajustes) || tieneCapacidad(e, CAPACIDADES.calibracion_co2),
  },
  {
    seccion: "conectar-camara",
    detalle: "conectar una cámara y programar sus fotos",
    claves: "camara usb webcam 4k foto fotos imagen video timelapse automatica captura periodo hora ver conectar",
  },
  {
    seccion: "alertas-caja",
    detalle: "alertas calladas en esta caja y volver a avisar",
    claves: "alertas calladas silenciar avisar avisos notificaciones",
  },
  {
    seccion: "nombre",
    detalle: "el nombre de la caja y el de la red",
    claves: "nombre renombrar cambiar nombre red mdns local",
  },
  {
    seccion: "clave",
    detalle: "cambiar o quitar la contraseña de la caja",
    claves: "contraseña clave password cambiar quitar actualizacion ota seguridad entregar",
  },
  {
    seccion: "token",
    detalle: "el token que pide la estación para los cambios",
    claves: "token clave contraseña autenticacion seguridad",
  },
  {
    seccion: "salidas",
    detalle: "modo manual y prueba de cada salida",
    claves: "salidas manual encender a mano luz luces foto fotografiar probar prueba rele mosfet",
  },
  {
    seccion: "piezas",
    detalle: "composición: piezas, pines y relés",
    claves: "composicion piezas pines pin rele reles mosfet ssr conmutador sensores i2c cambiar",
  },
  {
    seccion: "correccion",
    detalle: "calibrar el sensor de temperatura y humedad",
    claves: "corregir correccion calibrar calibracion sht45 sht31 bme280 temperatura humedad desfase referencia",
    requiere: (e) => tieneCapacidad(e, CAPACIDADES.correccion_sht45),
  },
  {
    seccion: "lamparas",
    detalle: "lux y PPFD de cada luz, para la luz diaria (DLI)",
    claves: "luz lampara dli ppfd par lux fotoperiodo moles factor intensidad plantas",
  },
  {
    seccion: "entregar",
    detalle: "preparar la caja para otra persona",
    claves: "entregar traspaso regalar vender dar otra persona",
  },
  {
    seccion: "quitar",
    detalle: "quitar la estación de la lista",
    claves: "quitar borrar eliminar dar de baja",
  },
];

export interface AjusteSistema {
  grupo: GrupoAjustes;
  detalle: string;
  claves: string;
}

/** Los grupos de Ajustes de la web (`/sistema#<grupo>`), en su orden. */
export const AJUSTES_SISTEMA: readonly AjusteSistema[] = [
  {
    grupo: "estaciones",
    detalle: "dar de alta una estación por su IP o su nombre, y las zonas (salas o estanterías) de las cajas",
    claves: "añadir alta nueva caja ip mdns direccion zona zonas sala salas estanteria agrupar",
  },
  { grupo: "alertas", detalle: "canales de aviso e informe semanal", claves: "alertas avisos notificaciones canal telegram ntfy correo email informe semanal" },
  { grupo: "consumo", detalle: "precio del agua y de la luz", claves: "agua energia luz electricidad precio coste kwh litros" },
  { grupo: "etiquetas", detalle: "hoja de etiquetas para imprimir", claves: "etiquetas qr imprimir pegatinas" },
  { grupo: "calendario", detalle: "suscribirse al calendario desde otra aplicación", claves: "calendario ical ics suscribir google agenda" },
  { grupo: "copia", detalle: "copias de seguridad, descargar y restaurar", claves: "copia copias seguridad backup restaurar descargar exportar programadas" },
  { grupo: "atajos", detalle: "atajos de teclado", claves: "atajos teclado teclas" },
  { grupo: "aplicacion", detalle: "instalar la web como aplicación", claves: "aplicacion instalar pwa icono movil al abrir" },
  { grupo: "acceso", detalle: "contraseña de la web y sesión", claves: "acceso contraseña clave sesion entrar" },
  { grupo: "restablecer", detalle: "borrar los datos de la instalación, por partes", claves: "restablecer reset borrar datos historico empezar de cero pruebas" },
  { grupo: "despliegue", detalle: "variables de entorno", claves: "despliegue variables entorno docker env" },
];
