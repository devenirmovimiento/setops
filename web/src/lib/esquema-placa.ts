// El esquema de conexión de UNA estación, tal como está montada (/estaciones/<id>/composicion, bloque
// «Esquema de conexión»). Aquí se saca de lo que «Placas» ya sabe de ella (src/lib/placas.ts:
// la ficha de la placa y su último estado) la configuración que dibuja el generador de
// src/lib/cableado/, el estado en vivo de cada componente y las discrepancias entre lo
// configurado y lo detectado. Sin React y sin pedir nada a la placa.

import { esModeloClima, esModeloClima2 } from "@/lib/api-estacion/modelos-sensor";
import { esSondaAgua } from "@/lib/api-estacion/agua";
import { esSondaSuelo } from "@/lib/api-estacion/suelo";
import { esFalloDeBus, NOMBRES_ACTUADOR } from "@/lib/api-estacion/tipos";
import {
  GPIO,
  IDS_SALIDA,
  PIN_DE_SALIDA,
  esquemaDe,
  type ConfiguracionFija as Configuracion,
  type Esquema,
  type IdSalida,
  type NombrePin,
  type SalidaConfigurada,
} from "@/lib/cableado/datos";
import { NOTA_CRUCES, NOTA_SERIGRAFIA, esquemaSvgDe, type EstadoComponente, type TonoEstado } from "@/lib/cableado/svg";
import { tablaDe, type FilaConexion } from "@/lib/cableado/tabla";
import { direccionesDesconocidas, type DatosPlaca, type FilaSalida, type FilaSensor } from "@/lib/placas";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";

/** Dónde se lee la documentación del repositorio: la web no la lleva dentro. */
const URL_DOCS = "https://github.com/devenirmovimiento/setops/blob/main/docs";

/** Los GPIO del ESP32 que solo son de entrada: no pueden gobernar una salida. */
const SOLO_ENTRADA = new Set([34, 35, 36, 37, 38, 39]);

/** `uso` de `pines_reservados` de los contactos de botón (ATOMIZADOR_POR_PULSO). */
const USO_BOTON: Record<string, NombrePin> = {
  boton_atomizador_a: "PIN_BOTON_ATOMIZADOR_A",
  boton_atomizador_b: "PIN_BOTON_ATOMIZADOR_B",
};

/** Componente del esquema que enseña el estado de cada salida y de cada sensor. */
const COMPONENTE_DE_SALIDA: Record<IdSalida, string> = {
  atomizador_a: "placa_a",
  atomizador_b: "placa_b",
  ventilador: "ventilador",
  calentador: "calentador",
};
/** El de luz y las sondas del agua no van en el esquema: cuelgan del mismo bus que el SHT45 (docs/hardware.md). */
const COMPONENTE_DE_SENSOR: Partial<Record<FilaSensor["id"], string>> = {
  sht45: "sht45",
  scd40: "scd40",
  deposito: "flotador",
  sustrato: "sonda",
  suelo_1: "suelo_1",
  suelo_2: "suelo_2",
  bandeja: "flotador_bandeja",
  clima_2: "clima_2",
};

export interface ConfiguracionDePlaca {
  configuracion: Configuracion;
  /** Lo que no se sabe de la estación y se ha dibujado como de fábrica, en frases. */
  supuestos: string[];
}

/**
 * La configuración de la estación, de su ficha (`GET /api/placa`) y, a falta de ella, de su
 * último estado. `null` si la web no sabe nada de cómo está montada (ni ficha ni estado): no
 * se dibuja un esquema inventado.
 */
export function configuracionDePlaca(datos: Pick<DatosPlaca, "placa" | "vivo" | "sensores" | "salidas">): ConfiguracionDePlaca | null {
  const ficha = datos.placa.ficha;
  if (!ficha && !datos.vivo.estado) return null;
  const supuestos: string[] = [];
  const pines: Partial<Record<NombrePin, number>> = {};
  const salidas = {} as Record<IdSalida, SalidaConfigurada>;
  let sinPin = false;
  let sinPolaridad = false;
  let sinConmutador = false;
  const sinDeclarar: string[] = [];
  for (const id of IDS_SALIDA) {
    const fila = datos.salidas.find((s) => s.id === id);
    if (fila?.pin !== null && fila?.pin !== undefined) pines[PIN_DE_SALIDA[id]] = fila.pin;
    else sinPin = true;
    if (fila?.activoBajo === null || fila?.activoBajo === undefined) sinPolaridad = true;
    const instalada = fila?.instalada ?? id !== "calentador";
    const conmutador = fila?.conmutador ?? null;
    if (instalada && conmutador === null) sinConmutador = true;
    if (instalada && conmutador === "sin_declarar") sinDeclarar.push(NOMBRES_ACTUADOR[id]);
    salidas[id] = {
      instalada,
      activoBajo: fila?.activoBajo ?? false,
      ...(conmutador !== null ? { conmutador } : {}),
      pwm: fila?.pwm ?? false,
      canal: fila?.canal ?? null,
    };
  }
  let porPulso = false;
  if (ficha) {
    pines.PIN_I2C_SDA = ficha.i2c.sda;
    pines.PIN_I2C_SCL = ficha.i2c.scl;
    if (ficha.sensores.deposito.pin !== undefined) pines.PIN_NIVEL_DEPOSITO = ficha.sensores.deposito.pin;
    if (ficha.sensores.sustrato.pin !== undefined) pines.PIN_SONDA_SUSTRATO = ficha.sensores.sustrato.pin;
    for (const p of ficha.pines_reservados) {
      const boton = USO_BOTON[p.uso];
      if (boton) {
        pines[boton] = p.pin;
        porPulso = true;
      }
    }
  } else {
    if (sinPin) supuestos.push("los pines son los de fábrica del firmware");
    if (sinPolaridad) supuestos.push("las salidas se dibujan con MOSFET (activas a nivel alto)");
    supuestos.push(
      "no se sabe si el ventilador va por PWM ni si las placas de atomizador piden pulsar su botón, y se dibuja sin ninguna de las dos cosas",
    );
  }
  // Qué conmuta cada salida: sin saberlo, la regla de antes (activa a nivel bajo, un relé).
  if (sinDeclarar.length > 0) {
    const una = sinDeclarar.length === 1;
    supuestos.push(
      `${listaY(sinDeclarar.map((n) => `«${n}»`))} no ${una ? "tiene" : "tienen"} declarado qué ${una ? "la" : "las"} conmuta: se ${una ? "dibuja" : "dibujan"} con un MOSFET, o con un relé si ${una ? "es activa" : "son activas"} a nivel bajo (se declara en «Placa y composición», «Cambiar la composición»)`,
    );
  } else if (sinConmutador && !sinPolaridad) {
    supuestos.push(
      "no se sabe qué conmuta cada salida: las activas a nivel bajo se dibujan con un relé y las demás con un MOSFET, aunque sean un relé activo a nivel alto como el KY-019",
    );
  }
  const instalado = (id: FilaSensor["id"]) => datos.sensores.find((s) => s.id === id)?.instalado === true;
  // El SCD40 se dibuja salvo que la caja declare que no lo lleva (firmware 0.31.0).
  const sinScd40 = datos.sensores.find((s) => s.id === "scd40")?.instalado === false;
  // Las sondas de suelo, con el pin de la ficha: sin ella no se sabe y no se dibujan.
  const suelo = { suelo_1: ficha?.sensores.suelo_1?.pin ?? null, suelo_2: ficha?.sensores.suelo_2?.pin ?? null };
  // Y el flotador de la bandeja del riego, igual.
  const bandeja = ficha?.sensores.bandeja?.pin ?? null;
  // Y los modelos de los dos del bus, con la dirección en la que está el de temperatura y humedad.
  const clima = ficha?.sensores.sht45;
  const modelos = {
    ...(esModeloClima(clima?.modelo) ? { modeloClima: clima.modelo } : {}),
    ...(clima?.modelo && clima.direccion ? { direccionClima: Number(clima.direccion) } : {}),
    ...(ficha?.sensores.scd40.modelo ? { modeloCo2: ficha.sensores.scd40.modelo } : {}),
  };
  // El segundo sensor de temperatura y humedad, con el modelo de la ficha o, sin ella, el del estado.
  const segundo = ficha?.sensores.clima_2;
  const modeloSegundo = segundo?.modelo ?? datos.vivo.estado?.sensores.clima_2?.modelo;
  const sitioSegundo = segundo?.sitio ?? datos.vivo.estado?.sensores.clima_2?.sitio;
  const clima2 =
    instalado("clima_2") && esModeloClima2(modeloSegundo)
      ? { clima2: { modelo: modeloSegundo, ...(sitioSegundo === "exterior" ? { sitio: "exterior" as const } : {}), ...(segundo?.direccion ? { direccion: Number(segundo.direccion) } : {}) } }
      : {};
  return {
    configuracion: { salidas, porPulso, flotador: instalado("deposito"), sonda: instalado("sustrato"), ...(sinScd40 ? { scd40: false } : {}), ...(suelo.suelo_1 !== null || suelo.suelo_2 !== null ? { suelo } : {}), ...(bandeja !== null ? { bandeja } : {}), ...modelos, ...clima2, pines },
    supuestos,
  };
}

/** «a», «a y b», «a, b y c». */
function listaY(partes: string[]): string {
  return partes.length <= 1 ? (partes[0] ?? "") : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;
}

const SIMBOLO: Record<TonoEstado, string> = { exito: "✓", aviso: "!", peligro: "✕", neutro: "?" };

/** Estado de un sensor en el dibujo: su insignia de «Placas», con símbolo además del tono. */
function estadoSensor(s: FilaSensor): EstadoComponente {
  const texto = s.estado.texto === "sin respuesta" ? "no responde" : s.estado.texto;
  const direccion = s.conexion?.startsWith("I²C ") ? `${s.conexion.slice(4)} ` : "";
  return {
    texto: `${direccion}${SIMBOLO[s.estado.tono]} ${texto}`,
    tono: s.estado.tono,
    explicacion: [s.mide, s.lectura ? `última lectura: ${s.lectura}` : null].filter(Boolean).join("; "),
  };
}

/** Estado de una salida en el dibujo: encendida o apagada (● / ○), y la frase del porqué. */
function estadoSalida(s: FilaSalida, enVivo: boolean): EstadoComponente {
  if (!enVivo || s.encendida === null) return { texto: "? sin datos", tono: "neutro" };
  const alerta = s.tono === "alerta";
  const texto = s.encendida ? `● encendido${s.potencia_pct !== null ? ` al ${s.potencia_pct} %` : ""}` : "○ apagado";
  return {
    texto: alerta ? `${texto} · !` : texto,
    tono: alerta ? "peligro" : s.encendida ? "exito" : "neutro",
    explicacion: s.frase ?? undefined,
  };
}

/** El estado en vivo de cada componente del esquema que lo tiene, por su `id`. */
export function estadosDelEsquema(datos: Pick<DatosPlaca, "sensores" | "salidas" | "enVivo">, e: Esquema): Record<string, EstadoComponente> {
  const estados: Record<string, EstadoComponente> = {};
  const dibujado = (id: string) => e.componentes.some((c) => c.id === id);
  for (const s of datos.sensores) {
    const id = COMPONENTE_DE_SENSOR[s.id];
    if (id && dibujado(id)) estados[id] = estadoSensor(s);
  }
  for (const s of datos.salidas) {
    const id = (COMPONENTE_DE_SALIDA as Record<string, string | undefined>)[s.id];
    if (id && dibujado(id)) estados[id] = estadoSalida(s, datos.enVivo);
  }
  return estados;
}

/** El recuadro del bus I²C: en qué pines va y qué direcciones contestaron al último escaneo. */
export function estadoDelBus(datos: Pick<DatosPlaca, "placa" | "vivo" | "enVivo" | "conexion">): { lineas: string[]; tono: TonoEstado } | undefined {
  const ficha = datos.placa.ficha;
  if (!ficha) return undefined;
  const pines = `SDA en el GPIO ${ficha.i2c.sda} · SCL en el GPIO ${ficha.i2c.scl} · ${(ficha.i2c.frecuencia_hz / 1000).toLocaleString("es-ES")} kHz`;
  if (datos.placa.motivo !== null) return { lineas: ["? sin datos de ahora", pines], tono: "neutro" };
  const averia = datos.enVivo ? (datos.vivo.estado?.fallos ?? []).find(esFalloDeBus) : undefined;
  const { escaneo } = ficha.i2c;
  const desconocidas = direccionesDesconocidas(ficha);
  const lineas: string[] = [];
  let tono: TonoEstado;
  if (averia) {
    tono = "peligro";
    lineas.push("✕ averiado");
  } else if (escaneo.edad_s === null) {
    tono = "neutro";
    lineas.push("? sin escanear todavía");
  } else if (escaneo.direcciones.length === 0) {
    tono = "peligro";
    lineas.push("✕ no responde ninguna dirección");
  } else {
    tono = desconocidas.length > 0 ? "aviso" : "exito";
    lineas.push(`${SIMBOLO[tono]} responden ${escaneo.direcciones.join(", ")}`);
  }
  lineas.push(pines);
  if (desconocidas.length > 0) lineas.push(`No es de ningún sensor de la estación: ${desconocidas.join(", ")}`);
  if (escaneo.edad_s !== null && !escaneo.completo) lineas.push("El escaneo no terminó: puede faltar alguna dirección");
  return { lineas, tono };
}

export interface Discrepancia {
  /** Estable de un refresco a otro: `sensor:scd40`, `i2c:0x3C`, `pin:ventilador`… */
  clave: string;
  mensaje: string;
  /** Dónde mirar: la documentación o la sección de la web que lo resuelve. */
  mirar: { texto: string; href: string }[];
  /** `id` del componente del esquema al que se refiere, si se dibuja. */
  componente?: string;
}

/**
 * Lo que no cuadra entre lo configurado y lo que la placa detecta: un sensor configurado
 * que no responde, una dirección I²C que no es de nadie, el bus averiado y una salida
 * instalada en un pin que usa otra cosa (o que no puede ser una salida). Con la estación
 * desconectada no hay ninguna: serían de datos viejos.
 */
export function discrepancias(datos: Pick<DatosPlaca, "estacion" | "placa" | "vivo" | "enVivo" | "conexion" | "sensores" | "salidas">): Discrepancia[] {
  if (datos.conexion === "desconectada") return [];
  const lista: Discrepancia[] = [];
  const ficha = datos.placa.motivo === null ? datos.placa.ficha : null;
  const problemas = (ancla: string, texto: string) => ({ texto, href: `${URL_DOCS}/problemas.md#${ancla}` });
  const hardware = (ancla: string, texto: string) => ({ texto, href: `${URL_DOCS}/hardware.md#${ancla}` });
  const prueba = {
    texto: "Probar las salidas (toca cada una en «Salidas»)",
    href: enlaceCon(rutaSeccion(datos.estacion.id, "salidas"), {}, "salidas"),
  };

  for (const f of datos.enVivo ? (datos.vivo.estado?.fallos ?? []) : []) {
    if (esFalloDeBus(f)) {
      lista.push({
        clave: `bus:${f.codigo}`,
        mensaje: `El bus I²C está averiado (${f.mensaje}): ningún sensor del bus puede contestar.`,
        mirar: [hardware("los-sensores-no-aparecen", "«Los sensores no aparecen» en docs/hardware.md")],
      });
    }
  }
  for (const s of datos.sensores) {
    if (s.instalado !== true || s.responde !== false) continue;
    lista.push({
      clave: `sensor:${s.id}`,
      componente: COMPONENTE_DE_SENSOR[s.id],
      mensaje: `${s.nombre} está configurado${s.conexion ? ` (${s.conexion})` : ""} pero no responde: revisa sus cables en el esquema.`,
      mirar: [
        problemas("un-sensor-sale-en-fallo", "«Un sensor sale en fallo» en docs/problemas.md"),
        s.id === "sustrato"
          ? hardware("sonda-de-temperatura-del-sustrato-opcional", "«Sonda de temperatura del sustrato» en docs/hardware.md")
          : s.id === "bh1750"
          ? hardware("sensor-de-luz-bh1750-opcional", "«Sensor de luz BH1750» en docs/hardware.md")
          : s.id === "clima_2"
          ? hardware("segundo-sensor-de-temperatura-y-humedad-opcional", "«Segundo sensor de temperatura y humedad» en docs/hardware.md")
          : s.id === "bandeja"
          ? hardware("riego-con-una-bomba-opcional", "«Riego con una bomba» en docs/hardware.md")
          : esSondaSuelo(s.id)
          ? hardware("sondas-de-humedad-del-suelo-opcionales", "«Sondas de humedad del suelo» en docs/hardware.md")
          : esSondaAgua(s.id)
          ? hardware("sondas-de-ph-y-de-conductividad-opcionales", "«Sondas de pH y de conductividad» en docs/hardware.md")
          : hardware("los-sensores-no-aparecen", "«Los sensores no aparecen» en docs/hardware.md"),
      ],
    });
  }
  if (ficha) {
    for (const direccion of direccionesDesconocidas(ficha)) {
      lista.push({
        clave: `i2c:${direccion}`,
        mensaje: `En el bus I²C responde ${direccion}, que no es de ningún sensor de la estación: hay otro aparato colgado del bus o un sensor que no es el esperado.`,
        mirar: [hardware("sensores", "«Sensores» en docs/hardware.md")],
      });
    }
  }

  // Pines: cada salida instalada, contra todo lo demás que ocupa un GPIO.
  const ocupados: { pin: number; uso: string; salida?: string }[] = [];
  if (ficha) {
    ocupados.push({ pin: ficha.i2c.sda, uso: "el bus I²C (SDA)" }, { pin: ficha.i2c.scl, uso: "el bus I²C (SCL)" });
    for (const s of datos.sensores) {
      const pin = ficha.sensores[s.id]?.pin;
      if (pin !== undefined && s.instalado) ocupados.push({ pin, uso: `el sensor «${s.nombre}»` });
    }
    for (const p of ficha.pines_reservados) ocupados.push({ pin: p.pin, uso: `un pin reservado de la placa (${p.uso})` });
  }
  const instaladas = datos.salidas.filter((s) => s.instalada === true && s.pin !== null);
  for (const s of instaladas) ocupados.push({ pin: s.pin!, uso: `la salida «${s.nombre}»`, salida: s.id });
  for (const s of instaladas) {
    const componente = (COMPONENTE_DE_SALIDA as Record<string, string | undefined>)[s.id];
    const otros = ocupados.filter((o) => o.pin === s.pin && o.salida !== s.id).map((o) => o.uso);
    if (otros.length > 0) {
      lista.push({
        clave: `pin:${s.id}`,
        componente,
        mensaje: `La salida «${s.nombre}» está en el GPIO ${s.pin}, el mismo que ${otros.join(" y ")}: las dos cosas no pueden compartir pin.`,
        mirar: [prueba, hardware("asignación-de-pines-la-de-fábrica-se-cambia-en-la-placa-sin-recompilar", "«Asignación de pines» en docs/hardware.md")],
      });
    }
    if (SOLO_ENTRADA.has(s.pin!)) {
      lista.push({
        clave: `entrada:${s.id}`,
        componente,
        mensaje: `La salida «${s.nombre}» está en el GPIO ${s.pin}, que en el ESP32 solo es de entrada: no puede encender nada.`,
        mirar: [prueba, hardware("asignación-de-pines-la-de-fábrica-se-cambia-en-la-placa-sin-recompilar", "«Asignación de pines» en docs/hardware.md")],
      });
    }
  }
  return lista;
}

/** Actuadores que da el estado y el esquema no dibuja: la placa no dice dónde van. */
export function salidasSinDibujar(datos: Pick<DatosPlaca, "salidas">): string[] {
  return datos.salidas.filter((s) => !(IDS_SALIDA as readonly string[]).includes(s.id) && s.instalada !== false).map((s) => s.nombre);
}

/** Prefijo de los `id` del SVG de una estación. */
export function idEsquema(estacionId: number): string {
  return `esquema-placa-${estacionId}`;
}

export interface EsquemaDePlaca {
  esquema: Esquema;
  filas: FilaConexion[];
  supuestos: string[];
  /** Los GPIO que no son los de fábrica, para decirlo: «Ventilador en el GPIO 14 (de fábrica, el 27)». */
  pinesPropios: string[];
}

/** El esquema y la tabla de la estación; `null` si la web no sabe cómo está montada. */
export function esquemaDePlaca(datos: Pick<DatosPlaca, "placa" | "vivo" | "sensores" | "salidas">): EsquemaDePlaca | null {
  const conf = configuracionDePlaca(datos);
  if (!conf) return null;
  const esquema = esquemaDe(conf.configuracion);
  const esp32 = esquema.componentes.find((c) => c.id === "esp32")!;
  const pinesPropios = esp32.bornes.flatMap((b) =>
    b.pin && b.gpio !== undefined && b.gpio !== GPIO[b.pin] ? [`${b.rotulo} (de fábrica, el ${GPIO[b.pin]})`] : [],
  );
  return { esquema, filas: tablaDe(esquema), supuestos: conf.supuestos, pinesPropios };
}

/**
 * El SVG del esquema de la estación. Con `enVivo`, el estado de cada sensor y cada salida y
 * el recuadro del bus, y las marcas que lo enlazan con la tabla (la página); sin él, solo el
 * cableado (el archivo que se descarga o se imprime).
 */
export function svgDePlaca(
  datos: Pick<DatosPlaca, "estacion" | "placa" | "vivo" | "enVivo" | "conexion" | "sensores" | "salidas">,
  e: Esquema,
  opciones: { enVivo: boolean; hora?: string },
): string {
  const nombre = datos.estacion.nombre;
  const origen = `Generado de la configuración de «${nombre}»: es lo que la placa dice tener, no una foto del cableado. Contrástalo antes de tocar.`;
  const notas = [origen, NOTA_SERIGRAFIA, NOTA_CRUCES];
  if (opciones.enVivo) {
    notas.push(
      datos.enVivo
        ? `Estado${opciones.hora ? ` de las ${opciones.hora}` : " de ahora"}: ✓ responde, ✕ no responde, ● encendido, ○ apagado, ! mira los avisos, ? sin datos.`
        : "La estación no está dando datos ahora: el estado de sensores y salidas no se conoce (?).",
    );
  }
  return esquemaSvgDe(e, {
    id: idEsquema(datos.estacion.id),
    titulo: `Esquema de conexión de ${nombre}, tal como está montada`,
    rotulo: `Esquema de conexión de ${nombre}`,
    descripcion: opciones.enVivo
      ? `Dibuja los ${e.conexiones.length} cables de la estación, con el estado de sus sensores y sus salidas. Lo mismo, en texto, está en la tabla «Conexiones» que sigue al esquema y en las tablas «Sensores» y «Salidas» de la página.`
      : `Dibuja los ${e.conexiones.length} cables de la estación, cada uno con su código. ${NOTA_SERIGRAFIA}`,
    notas,
    ...(opciones.enVivo ? { estados: estadosDelEsquema(datos, e), bus: estadoDelBus(datos), marcas: true } : {}),
  });
}
