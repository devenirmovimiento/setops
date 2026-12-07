// Tipos de la API HTTP de la estación (contrato en docs/api.md, versión 1).
// Si cambias algo aquí, actualiza docs/api.md y el firmware en el mismo PR.

/** Versión más nueva del contrato que entiende esta web. */
export const VERSION_API = 1;
/**
 * Versión más vieja del contrato que entiende esta web. Una estación fuera de
 * `API_MINIMA`..`VERSION_API` se puede dar de alta, pero queda marcada como
 * incompatible y no se le envían escrituras.
 */
export const API_MINIMA = 1;

/** `true` si la web entiende esa versión de la API. Sin versión conocida (`null`), no se marca. */
export function apiCompatible(api: number | null | undefined): boolean {
  if (api === null || api === undefined) return true;
  return Number.isInteger(api) && api >= API_MINIMA && api <= VERSION_API;
}

/** Qué hay que actualizar para que la web y una estación con esa versión de la API se entiendan. */
export function motivoIncompatible(api: number): string {
  return api < API_MINIMA
    ? `la estación usa la versión ${api} de la API y esta web necesita al menos la ${API_MINIMA}: actualiza el firmware de la estación`
    : `la estación usa la versión ${api} de la API y esta web solo entiende hasta la ${VERSION_API}: actualiza la web`;
}

export interface InfoEstacion {
  nombre: string;
  /** MAC en mayúsculas separada por `:`. Identificador estable de la estación. */
  mac: string;
  version: string;
  api: number;
  hardware: string;
  auth: "ninguna" | "token" | (string & {});
  /**
   * Lo que sabe hacer el firmware (`consignas`, `ota`…). La web decide por estas
   * cadenas qué ofrece. Vacía si la estación es anterior a este campo.
   */
  capacidades: string[];
  /** Estado de la actualización por WiFi. Falta en los firmwares anteriores al 0.3.0. */
  ota?: InfoOta;
}

/** `ota` de `/api/info` (docs/api.md). */
export interface InfoOta {
  /** Tiene contraseña de actualización y admite `POST /api/ota`. */
  habilitado: boolean;
  /** Partición de aplicación en marcha (`app0`, `app1`); cambia con cada actualización. */
  particion: string | null;
  /** `false` durante los primeros 60 s de un firmware recién llegado por OTA. */
  confirmado: boolean;
}

/** Respuesta `200` de `POST /api/ota`. */
export interface RespuestaOta {
  ok: true;
  bytes: number;
  md5: string;
  /** Segundos hasta que la estación se reinicia con el firmware nuevo. */
  reinicio_s: number;
}

/** Capacidades conocidas de `/api/info` (docs/api.md, «Capacidades»). */
export const CAPACIDADES = {
  consignas: "consignas",
  ota: "ota",
  diagnostico: "diagnostico",
  ajustes: "ajustes",
  calibracion_co2: "calibracion_co2",
  pausa: "pausa",
  prueba: "prueba",
  fuera_de_servicio: "fuera_de_servicio",
  rafagas: "rafagas",
  historial: "historial",
  nombre: "nombre",
  registro: "registro",
  deposito: "deposito",
  sustrato: "sustrato",
  ventilador_pwm: "ventilador_pwm",
  polaridad: "polaridad",
  /** `POST /api/prueba` se admite también con la caja fuera de servicio (firmware 0.17.0). */
  prueba_fuera_de_servicio: "prueba_fuera_de_servicio",
  /** `GET /api/placa`: la ficha de la placa (firmware 0.19.0). */
  placa: "placa",
  /**
   * Corrección de calibración del SHT45: `correccion_humedad_pct` y `correccion_temperatura_c`
   * en `/api/ajustes` y `sensores.sht45.medido` en `GET /api/estado` (firmware 0.20.0).
   */
  correccion_sht45: "correccion_sht45",
  /**
   * `GET` y `PUT /api/composicion`: qué conmuta cada salida (MOSFET, relé, SSR), aparte de su
   * polaridad, y `salidas.<id>.conmutador` en `GET /api/placa` (firmware 0.21.0).
   */
  composicion: "composicion",
} as const;

/** Rango de `referencia_ppm` en `POST /api/calibracion/co2`. */
export const REFERENCIA_CO2_MINIMA_PPM = 400;
export const REFERENCIA_CO2_MAXIMA_PPM = 2000;

export interface LecturaSht45 {
  ok: boolean;
  /** Con la capacidad `correccion_sht45`, ya con la corrección de calibración sumada. */
  temperatura_c: number | null;
  humedad_pct: number | null;
  edad_s: number | null;
  /**
   * Lo que mide el sensor, sin la corrección de calibración (`null` si no está bien). Falta
   * en los firmwares sin la capacidad `correccion_sht45`, que publican lo medido tal cual.
   */
  medido?: { temperatura_c: number | null; humedad_pct: number | null };
}

export interface LecturaScd40 {
  ok: boolean;
  co2_ppm: number | null;
  temperatura_c: number | null;
  humedad_pct: number | null;
  edad_s: number | null;
  /**
   * El sensor aceptó la altitud y la autocalibración de `/api/ajustes`. Falta en los
   * firmwares sin la capacidad `calibracion_co2`, que no configuran el sensor.
   */
  configurado?: boolean;
}

export type MotivoActuador =
  | "en_consigna"
  | "bajo_consigna"
  | "reposo"
  | "renovacion"
  | "co2_alto"
  | "tiempo_maximo"
  | "sin_efecto"
  | "sin_agua"
  | "pausa"
  | "prueba"
  | "fuera_de_servicio"
  | "fallo_sensor"
  | "no_instalado"
  | (string & {});

/** Motivo de un atomizador que espera entre dos ráfagas de niebla (capacidad `rafagas`). */
export const MOTIVO_REPOSO = "reposo";

/** Motivo de un atomizador apagado porque el sensor de nivel no detecta agua (capacidad `deposito`). */
export const MOTIVO_SIN_AGUA = "sin_agua";

/** Motivo de un actuador apagado por la pausa de mantenimiento (`POST /api/pausa`). */
export const MOTIVO_PAUSA = "pausa";

/** Motivo de un actuador mandado por una prueba de salida (`POST /api/prueba`). */
export const MOTIVO_PRUEBA = "prueba";

/** Motivo de un actuador apagado porque la caja está fuera de servicio (`PUT /api/servicio`). */
export const MOTIVO_FUERA_DE_SERVICIO = "fuera_de_servicio";

/**
 * La salida de un actuador en la placa (capacidad `prueba`): para comparar con el LED del
 * relé o con un polímetro al cablear. `nivel` es el que el firmware pone en el pin, no una
 * medida.
 */
export interface SalidaActuador {
  /** GPIO del ESP32. */
  pin: number;
  /** La salida se activa con el pin a nivel bajo (módulos de relé sin puente H/L). */
  activo_bajo: boolean;
  nivel: "alto" | "bajo";
}

export interface EstadoActuador {
  instalado: boolean;
  encendido: boolean;
  motivo: MotivoActuador;
  encendido_s: number;
  bloqueo_restante_s: number;
  /** Solo el ventilador: ciclo de PWM 0–100. */
  potencia_pct?: number;
  /** Falta en firmwares anteriores a la capacidad `prueba`. */
  salida?: SalidaActuador;
}

export const IDS_ACTUADOR = ["atomizador_a", "atomizador_b", "ventilador", "calentador"] as const;
export type IdActuador = (typeof IDS_ACTUADOR)[number];

/** Nombre legible de cada actuador (los de IDS_ACTUADOR y otros que puede traer). */
export const NOMBRES_ACTUADOR: Record<string, string> = {
  atomizador_a: "Atomizador A",
  atomizador_b: "Atomizador B",
  ventilador: "Ventilador",
  ventilador_interior: "Ventilador interior",
  calentador: "Calentador",
};

export type SensorId = "sht45" | "scd40";

/**
 * `sensores.deposito` de `/api/estado` (capacidad `deposito`): el sensor opcional de nivel
 * del depósito, un interruptor de flotador. `ok` es «hay agua», ya filtrado (5 s seguidos
 * sin agua para darlo por vacío y 30 s con agua para volver); `null` si la caja no lo lleva.
 */
export interface NivelDeposito {
  /** El ajuste `deposito_sensor` de `/api/ajustes`. */
  instalado: boolean;
  ok: boolean | null;
}

/** `fallos[].sensor` del sensor de nivel del depósito. */
export const ORIGEN_DEPOSITO = "deposito";
/** Código de `fallos[]` del depósito sin agua; también el motivo de los atomizadores. */
export const CODIGO_SIN_AGUA = "sin_agua";

/** `true` si el estado dice que el flotador no detecta agua. Sin sensor o sin el grupo, no. */
export function depositoSinAgua(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): boolean {
  const d = estado?.sensores.deposito;
  return d !== undefined && d.instalado && d.ok === false;
}

/**
 * `sensores.sustrato` de `/api/estado` (capacidad `sustrato`): la sonda opcional DS18B20
 * clavada en el sustrato. Solo informa: ningún actuador la mira. El grupo solo viene con el
 * ajuste `sonda_sustrato` activado. Con la sonda caída, `temperatura_c` es `null`.
 */
export interface LecturaSustrato {
  ok: boolean;
  temperatura_c: number | null;
  edad_s: number | null;
}

/** `fallos[].sensor` de la sonda del sustrato. */
export const ORIGEN_SUSTRATO = "sustrato";

/**
 * Temperatura del sustrato que vale ahora: `null` si la caja no lleva sonda, si el firmware
 * no la conoce o si la sonda no está bien (nunca su último valor).
 */
export function temperaturaSustrato(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): number | null {
  const s = estado?.sensores.sustrato;
  return s?.ok ? s.temperatura_c : null;
}

/** `fallos[].sensor` del diagnóstico del bus I²C: no es un sensor, es el cableado de los dos. */
export const ORIGEN_BUS = "bus";

/**
 * Códigos de `fallos[]` del bus I²C (`sensor: "bus"`), cuando no contesta ningún sensor y
 * la estación mide las líneas: `…_bajo` es una línea sujeta a masa y `…_sin_subida`, una
 * sin resistencia de subida (cable suelto o sensor sin alimentar). Sin `sda`/`scl`, las dos.
 */
export const CODIGOS_BUS = [
  "bus_sda_bajo",
  "bus_scl_bajo",
  "bus_bajo",
  "bus_sda_sin_subida",
  "bus_scl_sin_subida",
  "bus_sin_subida",
] as const;
export type CodigoBus = (typeof CODIGOS_BUS)[number];

/** `true` si la entrada de `fallos` es del bus I²C y no de un sensor ni de un actuador. */
export function esFalloDeBus(fallo: { sensor: string }): boolean {
  return fallo.sensor === ORIGEN_BUS;
}

/** Nombre para mostrar de quien firma una entrada de `fallos`: un sensor, un actuador o el bus. */
export function nombreOrigenFallo(id: string): string {
  if (id === ORIGEN_BUS) return "Bus I²C";
  if (id === ORIGEN_DEPOSITO) return "Depósito";
  if (id === ORIGEN_SUSTRATO) return "Sonda del sustrato";
  return NOMBRES_ACTUADOR[id] ?? id.toUpperCase();
}

/** Código de `fallos[]` de un actuador que agota su tiempo máximo sin mover su variable. */
export const CODIGO_SIN_EFECTO = "sin_efecto";

/**
 * Entrada de `fallos`: un sensor caído; con el código `sin_efecto`, un actuador que no
 * consigue nada (p. ej. atomizadores con el depósito vacío); con `sensor: "bus"`, el
 * diagnóstico de las líneas del bus I²C, que acompaña a los `sin_respuesta` de los sensores;
 * con `sensor: "deposito"` y el código `sin_agua`, el flotador que no detecta agua; o, con
 * `sensor: "sustrato"`, la sonda del sustrato, que solo informa.
 */
export interface FalloSensor {
  /** Id del sensor; con `sin_efecto`, id del actuador (`atomizador_a`, `calentador`…); `bus` con los códigos `bus_…`. */
  sensor: SensorId | IdActuador | typeof ORIGEN_BUS | typeof ORIGEN_DEPOSITO | (string & {});
  codigo: "sin_respuesta" | "crc" | "fuera_de_rango" | "saturado" | "sin_efecto" | "sin_agua" | CodigoBus | (string & {});
  mensaje: string;
  desde_s: number;
}

/** `diagnostico.motivo_reinicio`: por qué arrancó la placa la última vez. */
export type MotivoReinicio =
  | "encendido"
  | "perro_guardian"
  | "caida_tension"
  | "reinicio_pedido"
  | "panico"
  | "otro"
  | (string & {});

/** Grupo `diagnostico` de `/api/estado` (capacidad `diagnostico`). */
export interface Diagnostico {
  motivo_reinicio: MotivoReinicio;
  memoria_libre_bytes: number;
  /** La menor memoria libre desde el arranque. */
  memoria_minima_bytes: number;
  /** Mayor tiempo entre dos ciclos del lazo en el último minuto; `null` sin medida aún. */
  ciclo_maximo_ms: number | null;
  /**
   * Cuántas veces ha arrancado la placa, este arranque incluido (capacidad `registro`).
   * Falta en los firmwares sin esa capacidad.
   */
  arranques?: number;
}

/**
 * Pausa de mantenimiento (capacidad `pausa`): el grupo `pausa` de `/api/estado` y la
 * respuesta de `POST` y `DELETE /api/pausa`. Mientras está activa, todos los actuadores
 * van apagados con el motivo `pausa`.
 */
export interface Pausa {
  activa: boolean;
  /** Segundos que le quedan; 0 si no hay pausa. */
  restante_s: number;
}

/**
 * Prueba de una salida (capacidad `prueba`): el grupo `prueba` de `/api/estado` y la
 * respuesta de `POST /api/prueba`. Mientras está activa, ese actuador hace lo que diga la
 * prueba, con el motivo `prueba`.
 */
export interface Prueba {
  activa: boolean;
  /** El actuador en prueba; `null` si no hay ninguna. */
  actuador: string | null;
  /** Segundos que le quedan; 0 si no hay prueba. */
  restante_s: number;
}

/**
 * Caja fuera de servicio (capacidad `fuera_de_servicio`): la respuesta de `GET` y `PUT
 * /api/servicio`. Mientras lo está no regula nada: todos los actuadores van apagados con
 * el motivo `fuera_de_servicio`, los sensores siguen midiendo y sobrevive a reinicios y a
 * actualizaciones hasta que alguien la reactive.
 */
export interface Servicio {
  fuera_de_servicio: boolean;
}

/**
 * Respuesta de `PUT /api/nombre` (capacidad `nombre`): el nombre que queda guardado y
 * anunciado, el host mDNS que le corresponde y si la estación se va a reiniciar para
 * anunciarlo (`reinicio`, solo si mDNS no ha vuelto a arrancar en marcha).
 */
export interface CambioNombre {
  nombre: string;
  host: string;
  reinicio: boolean;
}

export interface EstadoEstacion {
  nombre: string;
  /** Como en `/api/info`. Falta en firmwares anteriores a este campo. */
  mac?: string;
  version: string;
  uptime_s: number;
  wifi_rssi_dbm: number | null;
  sensores: {
    sht45: LecturaSht45;
    scd40: LecturaScd40;
    /** Falta en firmwares anteriores a la capacidad `deposito`. */
    deposito?: NivelDeposito;
    /** Solo con la capacidad `sustrato` y el ajuste `sonda_sustrato` activado. */
    sustrato?: LecturaSustrato;
  };
  control: {
    temperatura_c: number | null;
    humedad_pct: number | null;
    co2_ppm: number | null;
  };
  /** Los cuatro de IDS_ACTUADOR; puede traer otros (p. ej. `ventilador_interior`). */
  actuadores: Record<IdActuador, EstadoActuador> & Record<string, EstadoActuador>;
  fallos: FalloSensor[];
  /** Falta en firmwares anteriores a la capacidad `diagnostico`. */
  diagnostico?: Diagnostico;
  /** Falta en firmwares anteriores a la capacidad `pausa`. */
  pausa?: Pausa;
  /** Falta en firmwares anteriores a la capacidad `prueba`. */
  prueba?: Prueba;
  /** La caja no regula nada hasta reactivarla. Falta en firmwares sin la capacidad `fuera_de_servicio`. */
  fuera_de_servicio?: boolean;
}

/** `true` si la estación dice que está fuera de servicio. Sin estado o sin el campo, no. */
export function fueraDeServicio(estado: Pick<EstadoEstacion, "fuera_de_servicio"> | null | undefined): boolean {
  return estado?.fuera_de_servicio === true;
}

/**
 * Una muestra de `GET /api/historial` (capacidad `historial`): lo que pasó en el minuto
 * que termina en `uptime_s`. Las medidas son la media de las lecturas válidas de ese
 * minuto, o `null` si no hubo ninguna.
 */
export interface MuestraHistorial {
  /** Segundos desde el arranque de la estación al acabar el minuto. */
  uptime_s: number;
  temperatura_c: number | null;
  humedad_pct: number | null;
  co2_ppm: number | null;
  /** Fracción del minuto que estuvo encendido cada actuador, de 0 a 1. */
  actuadores: Record<IdActuador, number>;
}

/** Una página de `GET /api/historial`. Un reinicio de la estación vacía su historial. */
export interface HistorialEstacion {
  /** Segundos desde el arranque en el momento de responder: sitúa las muestras en el tiempo. */
  uptime_s: number;
  /** Segundos entre dos muestras. */
  periodo_s: number;
  /** En orden, de la más vieja a la más nueva. */
  muestras: MuestraHistorial[];
  /** `desde_s` de la página siguiente; `null` si no quedan más. */
  siguiente_s: number | null;
}

/** Un arranque de `GET /api/registro` (capacidad `registro`). */
export interface ArranquePlaca {
  /** Número de arranque, desde 1. */
  n: number;
  /** Por qué arrancó esa vez: las cadenas de `diagnostico.motivo_reinicio`. */
  motivo: MotivoReinicio;
  /**
   * Cuánto estuvo encendida en ese arranque, un mínimo (la placa guarda su uptime una vez
   * por hora). `null` en el arranque en curso.
   */
  duracion_s: number | null;
}

/** `GET /api/registro`: los últimos 16 arranques que la placa guarda en su NVS. */
export interface RegistroArranques {
  /** Arranques contados, este incluido: el `n` del último de `reinicios`. */
  arranques: number;
  /** Del más viejo al más nuevo; el último es el arranque en curso. */
  reinicios: ArranquePlaca[];
}

/** Arranques que guarda la placa en su registro. */
export const CAPACIDAD_REGISTRO = 16;

/** Grupo `chip` de `GET /api/placa`. */
export interface ChipPlaca {
  /** Por ejemplo `ESP32-D0WD-V3`. */
  modelo: string;
  /** Revisión del silicio: mayor × 100 + menor (`301` es la v3.1). */
  revision: number;
  nucleos: number;
  frecuencia_mhz: number;
  flash_bytes: number;
  /** Partición de aplicación en marcha (`app0` o `app1`), como `ota.particion` de `/api/info`. */
  particion: string | null;
  /** Versión del ESP-IDF con la que se compiló. */
  sdk: string;
}

/** Grupo `red` de `GET /api/placa`. Nunca trae la contraseña de la WiFi. */
export interface RedPlaca {
  conectada: boolean;
  /** `null` sin conexión, igual que `ssid`, `canal` y `rssi_dbm`. */
  ip: string | null;
  /** `setops-<nombre>.local`; `null` si mDNS no ha arrancado. */
  mdns: string | null;
  ssid: string | null;
  canal: number | null;
  rssi_dbm: number | null;
}

/** El último escaneo del bus I²C: la placa lo repite como mucho una vez por minuto. */
export interface EscaneoI2c {
  /** Segundos desde que se hizo; `null` si aún no hay ninguno. */
  edad_s: number | null;
  /**
   * `false` si no se pudo recorrer el bus entero (bus averiado o escaneo cortado): que una
   * dirección falte en `direcciones` entonces no quiere decir que no haya nadie.
   */
  completo: boolean;
  /** Las que contestaron, como `0x44`, de menor a mayor. */
  direcciones: string[];
}

/** Grupo `i2c` de `GET /api/placa`. */
export interface BusI2cPlaca {
  sda: number;
  scl: number;
  frecuencia_hz: number;
  escaneo: EscaneoI2c;
}

/** Cómo va conectado un sensor (`sensores.<id>.conexion`). La web acepta otras cadenas. */
export const CONEXIONES_SENSOR = { i2c: "i2c", digital: "digital", un_hilo: "un_hilo" } as const;

/** Un sensor en `GET /api/placa`. */
export interface SensorPlaca {
  /** La caja lo lleva: siempre el SHT45 y el SCD40; los opcionales, según su ajuste. */
  instalado: boolean;
  /**
   * La placa lo ve conectado. `null` si no se puede saber: un flotador (es un contacto),
   * una sonda con el ajuste apagado o un sensor I²C sin escaneo completo ni lecturas.
   */
  detectado: boolean | null;
  /** `i2c`, `digital` o `un_hilo` (`CONEXIONES_SENSOR`). */
  conexion: string;
  /** Solo con `conexion: "i2c"`: su dirección, como `0x44`. */
  direccion?: string;
  /** Solo si no va por I²C: su GPIO. */
  pin?: number;
  /** En hexadecimal; `null` si el sensor no lo da o todavía no se ha leído. */
  serie: string | null;
  /** Fallos desde el arranque (o desde que se activó su ajuste). */
  fallos: number;
}

/** Los sensores que describe `GET /api/placa`. */
export const IDS_SENSOR_PLACA = ["sht45", "scd40", "deposito", "sustrato"] as const;
export type IdSensorPlaca = (typeof IDS_SENSOR_PLACA)[number];

/**
 * Qué conmuta una salida (capacidad `composicion`): `sin_declarar` (nadie lo ha dicho; va todo
 * o nada), `mosfet` (MOSFET de canal N de nivel lógico o un módulo con él), `rele` (módulo de
 * relé electromecánico, de cualquier polaridad) o `ssr` (relé de estado sólido). Solo un
 * MOSFET activo a nivel alto se regula por PWM.
 */
export const CONMUTADORES = ["sin_declarar", "mosfet", "rele", "ssr"] as const;
export type Conmutador = (typeof CONMUTADORES)[number];

/** Una salida en `GET /api/composicion` (y en la respuesta del `PUT`). */
export interface SalidaComposicion {
  /** Lo guardado: si difiere del que usan los pines, la placa se está reiniciando. */
  conmutador: Conmutador;
  /** La polaridad guardada, la misma de `salidas_activas_bajo` en `/api/ajustes`. */
  activo_bajo: boolean;
  /** Con lo guardado se podría regular por PWM: solo `mosfet` y activa a nivel alto. */
  admite_pwm: boolean;
  /** Se regula por PWM ahora mismo (lo configurado al arrancar). */
  pwm: boolean;
  pin: number;
  /** La caja la lleva (el calentador, según `calentador_instalado`). */
  instalada: boolean;
}

/** `GET /api/composicion` (capacidad `composicion`): qué conmuta cada una de las cuatro salidas. */
export interface ComposicionEstacion {
  salidas: Record<IdActuador, SalidaComposicion>;
  /** Solo en la respuesta de un `PUT` que ha cambiado algo: la estación se reinicia. */
  reinicio?: boolean;
}

/** Cuerpo de `PUT /api/composicion`: solo las salidas y los campos que cambian. */
export type CambioComposicion = {
  salidas: Partial<Record<IdActuador, { conmutador?: Conmutador; activo_bajo?: boolean }>>;
};

/** La salida de un actuador en `GET /api/placa`. */
export interface SalidaPlaca {
  pin: number;
  instalado: boolean;
  /** La polaridad que usan los pines, como `actuadores.<id>.salida.activo_bajo` del estado. */
  activo_bajo: boolean;
  /** La salida se regula por PWM (hoy, solo el ventilador, y solo con un MOSFET activo a nivel alto). */
  pwm: boolean;
  /** Canal del periférico LEDC; `null` sin PWM. */
  canal: number | null;
  /** Qué la conmuta (el del arranque). Solo con la capacidad `composicion`; sin ella falta. */
  conmutador?: Conmutador;
}

/** Un GPIO que no es de un sensor ni de una salida y tampoco está libre. */
export interface PinReservado {
  pin: number;
  /** `boton_boot`, `led`, `flash`, `serie_tx`, `serie_rx`… La web acepta otras cadenas. */
  uso: string;
}

/**
 * `GET /api/placa` (capacidad `placa`): la placa descrita por ella misma. Solo lectura y
 * sin token.
 */
export interface FichaPlaca {
  chip: ChipPlaca;
  red: RedPlaca;
  i2c: BusI2cPlaca;
  sensores: Record<IdSensorPlaca, SensorPlaca>;
  /** Los cuatro de `IDS_ACTUADOR`. */
  salidas: Record<IdActuador, SalidaPlaca>;
  /** Ordenados por número de pin. */
  pines_reservados: PinReservado[];
}

/** GPIO más alto del ESP32: un pin de `GET /api/placa` va de 0 a este. */
export const PIN_MAXIMO = 39;

export interface Consignas {
  humedad: {
    objetivo_pct: number;
    banda_pct: number;
    /**
     * Nebulización por ráfagas: segundos de niebla y segundos de reposo antes de volver a
     * medir. Con `reposo_s` a 0 la niebla es seguida. Faltan los dos en los firmwares sin
     * la capacidad `rafagas`: la web entonces ni los muestra ni los envía.
     */
    rafaga_s?: number;
    reposo_s?: number;
  };
  co2: { maximo_ppm: number };
  temperatura: { objetivo_c: number; banda_c: number };
  renovacion: { periodo_s: number; duracion_s: number };
  tiempos_maximos: {
    atomizadores_s: number;
    ventilador_s: number;
    calentador_s: number;
    pausa_s: number;
  };
}

/** Cuerpo de `PUT /api/consignas`: todos o solo algunos grupos y campos. */
export type ConsignasParciales = { [G in keyof Consignas]?: Partial<Consignas[G]> };

/** `GET /api/ajustes` (capacidad `ajustes`): lo que describe la instalación, no el cultivo. */
export interface Ajustes {
  /** Si esta caja lleva calentador. Quitarlo con él encendido lo apaga en el siguiente ciclo. */
  calentador_instalado: boolean;
  /** Altitud de la caja, entero de 0 a 3000. */
  altitud_m: number;
  /** Autocalibración del SCD40. De fábrica apagada: en una cámara cerrada no hay aire de ~400 ppm. */
  co2_autocalibracion: boolean;
  /**
   * El depósito lleva un interruptor de flotador en el GPIO 32: sin agua, los atomizadores
   * no encienden (motivo `sin_agua`). De fábrica `false`. Falta en los firmwares sin la
   * capacidad `deposito`: la web entonces ni lo muestra ni lo envía.
   */
  deposito_sensor?: boolean;
  /**
   * Hay una sonda DS18B20 en el sustrato (GPIO 4). Solo informa: no cambia ningún actuador.
   * De fábrica `false`. Falta en los firmwares sin la capacidad `sustrato`: la web entonces
   * ni lo muestra ni lo envía.
   */
  sonda_sustrato?: boolean;
  /**
   * Potencia a la que gira el ventilador cuando el control lo enciende: entero de 30 a 100
   * en pasos de 5. De fábrica 100 (todo o nada). No cambia cuándo se enciende. Falta en los
   * firmwares sin la capacidad `ventilador_pwm`: la web entonces ni lo muestra ni lo envía.
   */
  ventilador_potencia_pct?: number;
  /**
   * Corrección de calibración del SHT45: lo que se suma a su humedad (de −10 a 10 %) y a su
   * temperatura (de −3 a 3 °C) antes de publicarlas y de regular con ellas, con un decimal
   * como mucho. De fábrica 0. Faltan en los firmwares sin la capacidad `correccion_sht45`:
   * la web entonces ni las muestra ni las envía.
   */
  correccion_humedad_pct?: number;
  correccion_temperatura_c?: number;
  /**
   * Salidas que se activan con el pin a nivel bajo (módulos de relé que cierran con la
   * entrada a masa; la carga va al borne NO). De fábrica, ninguna. Es lo guardado en la
   * placa: cambiarlo pide la contraseña de actualización y reinicia la estación. Falta en
   * los firmwares sin la capacidad `polaridad`, que la fijan al compilar.
   */
  salidas_activas_bajo?: IdActuador[];
}

/** Cuerpo de `PUT /api/ajustes`: todos o solo algunos campos. */
export type AjustesParciales = Partial<Ajustes>;

/** Respuesta de `POST /api/calibracion/co2` (capacidad `calibracion_co2`). */
export interface CalibracionCo2 {
  /** La concentración real que se le dijo al sensor. */
  referencia_ppm: number;
  /** Lo que se ha movido la medida: negativa si el sensor medía de más. */
  correccion_ppm: number;
}

export interface DetalleError {
  campo: string;
  motivo: string;
}

export interface CuerpoError {
  error: { codigo: string; mensaje: string; detalles: DetalleError[] };
}
