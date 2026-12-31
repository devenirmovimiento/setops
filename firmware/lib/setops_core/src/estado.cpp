#include "estado.h"

#include <cmath>

#include "polaridad.h"

namespace setops {

namespace {

struct InfoSensor {
  const char* id;
  const char* nombre;
  const char* direccion;
};

std::string mensaje_fallo(const InfoSensor& sensor, CodigoFallo codigo) {
  std::string nombre = std::string("El ") + sensor.nombre;
  switch (codigo) {
    case CodigoFallo::SinRespuesta: return nombre + " no responde en " + sensor.direccion;
    case CodigoFallo::Crc: return nombre + " devuelve datos corruptos (CRC incorrecto)";
    case CodigoFallo::FueraDeRango: return nombre + " da valores fuera de rango";
    case CodigoFallo::Saturado: return nombre + " está saturado por condensación";
    case CodigoFallo::Ninguno: break;
  }
  return nombre + " falla";
}

void edad_a_json(const SeguimientoSensor& seguimiento, uint32_t ahora_s, JsonObject destino) {
  uint32_t edad = 0;
  if (seguimiento.edad_s(ahora_s, edad)) {
    destino["edad_s"] = edad;
  } else {
    destino["edad_s"] = nullptr;
  }
}

void fallo_a_json(const InfoSensor& sensor, const SeguimientoSensor& seguimiento,
                  uint32_t ahora_s, JsonArray fallos) {
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  if (!seguimiento.fallo_activo(ahora_s, codigo, desde)) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = sensor.id;
  fallo["codigo"] = texto_codigo(codigo);
  fallo["mensaje"] = mensaje_fallo(sensor, codigo);
  fallo["desde_s"] = desde;
}

// El bus I2C con una línea sujeta a masa o sin resistencia de subida va en `fallos` con
// `sensor: "bus"`, delante de los `sin_respuesta` de los sensores: es su causa.
void bus_a_json(const Instantanea& estado, JsonArray fallos) {
  LineasBus lineas;
  uint32_t desde = 0;
  if (!estado.bus.fallo(lineas, desde)) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = "bus";
  fallo["codigo"] = codigo_bus_de(lineas);
  fallo["mensaje"] = mensaje_bus(lineas, estado.bus_pin_sda, estado.bus_pin_scl);
  fallo["desde_s"] = desde;
}

// Un actuador sin efecto va en `fallos` con su id en `sensor`, para que la web lo
// trate como un aviso más.
void sin_efecto_a_json(const char* id, const char* mensaje, const EstadoActuador& actuador,
                       JsonArray fallos) {
  if (!actuador.instalado || !actuador.sin_efecto) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = id;
  fallo["codigo"] = motivo::SIN_EFECTO;
  fallo["mensaje"] = mensaje;
  fallo["desde_s"] = actuador.sin_efecto_desde_s;
}

// Un máximo que ventilar no consigue cumplir (control.h).
void maximo_a_fallos(const char* id, const char* mensaje, const EstadoMaximo& maximo,
                     JsonArray fallos) {
  if (!maximo.sin_efecto) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = id;
  fallo["codigo"] = motivo::SIN_EFECTO;
  fallo["mensaje"] = mensaje;
  fallo["desde_s"] = maximo.sin_efecto_desde_s;
}

// El depósito sin agua va en `fallos` con `sensor: "deposito"`. Un flotador desconectado
// se lee igual: por eso el mensaje habla de lo que ve el flotador.
void deposito_a_json(const Instantanea& estado, JsonArray fallos) {
  if (!estado.deposito_instalado || !estado.deposito_sin_agua) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = "deposito";
  fallo["codigo"] = motivo::SIN_AGUA;
  fallo["mensaje"] =
      estado.hay_riego
          ? "El flotador no detecta agua; los atomizadores y el riego quedan apagados hasta "
            "rellenarlo"
          : "El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo";
  fallo["desde_s"] = estado.deposito_sin_agua_desde_s;
}

// La sonda del sustrato que falla va en `fallos` con `sensor: "sustrato"`. Es solo un
// aviso: ningún actuador la mira.
void sustrato_a_json(const Instantanea& estado, uint32_t ahora_s, JsonArray fallos) {
  if (!estado.sustrato_instalada) return;
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  if (!estado.sustrato.fallo_activo(ahora_s, codigo, desde)) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = "sustrato";
  fallo["codigo"] = texto_codigo(codigo);
  fallo["mensaje"] = codigo == CodigoFallo::FueraDeRango
                         ? "La sonda del sustrato da valores imposibles: revisa su alimentación"
                         : "La sonda del sustrato no responde: revisa el cable y la resistencia "
                           "de 4,7 kΩ";
  fallo["desde_s"] = desde;
}

// El sensor de luz que contestó y ha dejado de hacerlo va en `fallos` con `sensor: "bh1750"`.
// Como la sonda del sustrato, es solo un aviso.
void bh1750_a_fallos(const Instantanea& estado, uint32_t ahora_s, JsonArray fallos) {
  if (!estado.bh1750_instalado) return;
  const std::string direccion = texto_direccion_i2c(estado.bh1750_direccion);
  fallo_a_json({"bh1750", "BH1750", direccion.c_str()}, estado.bh1750, ahora_s, fallos);
}

// Una sonda de humedad del suelo que falla va en `fallos` con su id en `sensor`. Es solo un aviso.
void suelo_a_fallos(const Instantanea& estado, uint32_t ahora_s, JsonArray fallos) {
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    CodigoFallo codigo = CodigoFallo::Ninguno;
    uint32_t desde = 0;
    if (!estado.suelo[i].instalada() ||
        !estado.suelo[i].seguimiento().fallo_activo(ahora_s, codigo, desde)) {
      continue;
    }
    JsonObject fallo = fallos.add<JsonObject>();
    fallo["sensor"] = IDS_SONDAS_SUELO[i];
    fallo["codigo"] = texto_codigo(codigo);
    fallo["mensaje"] =
        "La sonda de humedad del suelo " + std::to_string(i + 1) +
        (codigo == CodigoFallo::FueraDeRango
             ? " da una lectura imposible: revisa el cable o vuelve a calibrarla"
             : " no responde: revisa el cable y la alimentación");
    fallo["desde_s"] = desde;
  }
}

// Una sonda del agua que contestó y ha dejado de hacerlo, o da algo imposible. Es solo un aviso.
void agua_a_fallos(const Instantanea& estado, uint32_t ahora_s, JsonArray fallos) {
  static const char* const NOMBRES[SONDAS_AGUA] = {"sensor de pH", "sensor de conductividad"};
  for (int i = 0; i < SONDAS_AGUA; i++) {
    const FotoAgua& sonda = estado.agua[i];
    if (!sonda.instalada) continue;
    const std::string direccion = texto_direccion_i2c(sonda.direccion);
    fallo_a_json({IDS_SONDAS_AGUA[i], NOMBRES[i], direccion.c_str()}, sonda.seguimiento, ahora_s,
                 fallos);
  }
}

// El segundo sensor de clima que falla va en `fallos` con `sensor: "clima_2"`. Es solo un aviso:
// ningún actuador lo mira, y el principal sigue regulando igual.
void clima_2_a_fallos(const Instantanea& estado, uint32_t ahora_s, JsonArray fallos) {
  if (!estado.clima_2.instalado) return;
  const std::string nombre =
      std::string("segundo sensor de clima (") + nombre_modelo_clima(estado.clima_2.modelo) + ")";
  const std::string direcciones = texto_direcciones_clima_2(estado.clima_2.modelo);
  fallo_a_json({"clima_2", nombre.c_str(), direcciones.c_str()}, estado.seguimiento_clima_2,
               ahora_s, fallos);
}

// Una composición guardada que no se entiende va en `fallos` con `sensor: "composicion"`:
// la placa funciona con las cuatro salidas de siempre en sus pines de fábrica.
void composicion_a_fallos(const Instantanea& estado, JsonArray fallos) {
  if (!estado.composicion_invalida) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = "composicion";
  fallo["codigo"] = "invalida";
  fallo["mensaje"] =
      "La composición guardada en la placa no vale: funcionan solo las cuatro salidas de "
      "siempre, en sus pines de fábrica; las añadidas quedan sin controlar. Vuelve a guardarla";
  fallo["desde_s"] = 0;
}

// Sin hora, la luz y el riego por horario quedan apagados: va en `fallos` con `sensor: "hora"` si
// hay alguna luz montada o un riego en ese modo.
void hora_a_fallos(const Instantanea& estado, JsonArray fallos) {
  if (estado.hora.valida()) return;
  bool hay_luz = false;
  for (int i = 0; i < estado.cuantas_extras && i < MAX_EXTRAS; i++) {
    const ActuadorExtra& extra = estado.extras[i];
    if (extra.id != nullptr && extra.funcion == Funcion::Luz && extra.estado.instalado) {
      hay_luz = true;
    }
  }
  const bool hay_riego = estado.hay_riego && estado.riego_param.modo == ModoRiego::Horario;
  const bool hay_co2 = estado.hay_co2 && estado.co2_activo;
  if (!hay_luz && !hay_riego && !hay_co2) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = "hora";
  fallo["codigo"] = motivo::SIN_HORA;
  std::string que = hay_luz ? "la luz queda apagada" : "";
  if (hay_riego) que += que.empty() ? "no se riega" : hay_co2 ? ", no se riega" : " y no se riega";
  if (hay_co2) que += que.empty() ? "no se dosifica CO₂" : " y no se dosifica CO₂";
  fallo["mensaje"] = "La placa no tiene hora: " + que + " hasta que la web se la ponga";
  fallo["desde_s"] = 0;
}

// La luz apagada por temperatura alta dentro de su horario va en `fallos` con su id.
void corte_a_fallos(const ActuadorExtra& extra, JsonArray fallos) {
  if (!extra.corte || !extra.estado.instalado) return;
  JsonObject fallo = fallos.add<JsonObject>();
  fallo["sensor"] = extra.id;
  fallo["codigo"] = motivo::SOBRETEMPERATURA;
  fallo["mensaje"] = std::string("La luz ") + extra.id +
                     " está apagada por temperatura alta y vuelve sola al enfriarse la caja: "
                     "revisa la ventilación, el brillo y dónde va el foco";
  fallo["desde_s"] = extra.corte_desde_s;
}

// La bomba de rellenado sin flotador o bloqueada va en `fallos` con `sensor: "rellenado"`.
void rellenado_a_fallos(const Instantanea& estado, JsonArray fallos) {
  bool montada = false;
  for (int i = 0; i < estado.cuantas_extras && i < MAX_EXTRAS; i++) {
    const ActuadorExtra& extra = estado.extras[i];
    if (extra.id != nullptr && extra.funcion == Funcion::Rellenado && extra.estado.instalado) {
      montada = true;
    }
  }
  if (!montada) return;
  if (!estado.deposito_instalado) {
    JsonObject fallo = fallos.add<JsonObject>();
    fallo["sensor"] = "rellenado";
    fallo["codigo"] = "sin_flotador";
    fallo["mensaje"] =
        "La bomba de rellenado necesita el flotador del depósito: activa deposito_sensor; "
        "hasta entonces no se enciende";
    fallo["desde_s"] = 0;
  }
  if (estado.hay_rellenado && estado.rellenado.bloqueada()) {
    JsonObject fallo = fallos.add<JsonObject>();
    fallo["sensor"] = "rellenado";
    fallo["codigo"] = motivo::SIN_EFECTO;
    switch (estado.rellenado.causa()) {
      case CausaBloqueo::LimiteDiario:
        fallo["mensaje"] =
            "La bomba de rellenado ha llegado a su límite de llenados en 24 h: puede haber una "
            "fuga o el flotador fallar. Queda bloqueada hasta que la rearmes";
        break;
      case CausaBloqueo::Reinicio:
        fallo["mensaje"] =
            "La placa se reinició con la bomba de rellenado llenando: revisa el nivel del "
            "depósito y la alimentación. Queda bloqueada hasta que la rearmes";
        break;
      default:
        fallo["mensaje"] =
            "La bomba de rellenado agotó su tiempo sin que el flotador detectara agua: revisa "
            "el flotador, la bomba y el agua de reserva. Queda bloqueada hasta que la rearmes";
        break;
    }
    fallo["desde_s"] = estado.rellenado.bloqueada_desde_s();
  }
}

// El riego que no puede regar: bloqueado, con el tope diario gastado o sin su sonda van con
// `sensor: "riego"`; el agua en la bandeja, con `sensor: "bandeja"`.
void riego_a_fallos(const Instantanea& estado, uint32_t ahora_s, JsonArray fallos) {
  auto anadir = [&](const char* sensor, const char* codigo, const std::string& mensaje,
                    uint32_t desde_s) {
    JsonObject fallo = fallos.add<JsonObject>();
    fallo["sensor"] = sensor;
    fallo["codigo"] = codigo;
    fallo["mensaje"] = mensaje;
    fallo["desde_s"] = desde_s;
  };
  if (estado.bandeja_instalada && estado.bandeja_con_agua) {
    anadir("bandeja", motivo::BANDEJA_CON_AGUA,
           "Hay agua en la bandeja, o su flotador está suelto: no se riega hasta que se vacíe",
           estado.bandeja_con_agua_desde_s);
  }
  if (!estado.hay_riego) return;
  const ParamRiego& param = estado.riego_param;
  if (estado.riego.bloqueada()) {
    anadir("riego", motivo::SIN_EFECTO,
           estado.riego.causa() == CausaRiego::Ilegible
               ? "Lo guardado del riego no se entiende y, ante la duda, no se riega: comprueba la "
                 "maceta y quita el bloqueo"
               : "Se ha regado dos veces sin que suba la humedad del suelo: revisa el agua, el tubo "
                 "y que la sonda esté en la maceta. No se riega hasta que quites el bloqueo",
           estado.riego.bloqueada_desde_s());
  }
  if (param.modo == ModoRiego::Apagado) return;
  if (estado.riego.tope_alcanzado(param, ahora_s)) {
    uint32_t hace = 0;
    const bool se_sabe = estado.riego.ultimo_hace_s(ahora_s, hace) && hace <= ahora_s;
    anadir("riego", motivo::TOPE_DIARIO,
           "El riego ha llegado a su tope de hoy (" + std::to_string(param.max_dia_s) +
               " s de bomba): no vuelve a regar hasta mañana",
           se_sabe ? ahora_s - hace : 0);
  }
  if (param.modo == ModoRiego::Humedad && param.sonda >= 0 && param.sonda < MAX_SONDAS_SUELO) {
    const SondaSuelo& sonda = estado.suelo[param.sonda];
    if (!sonda.instalada() || !sonda.calibracion().hecha()) {
      anadir("riego", "sin_sonda",
             std::string("El riego por humedad necesita la sonda ") + IDS_SONDAS_SUELO[param.sonda] +
                 (sonda.instalada() ? " calibrada" : " montada") + ": hasta entonces no se riega",
             0);
    }
  }
}

// La válvula de CO2, con su id. El peligro va aunque esté bloqueada, en pausa o fuera de servicio.
void co2_a_fallos(const Instantanea& estado, uint32_t ahora_s, JsonArray fallos) {
  if (!estado.hay_co2) return;
  const char* id = nullptr;
  for (int i = 0; i < estado.cuantas_extras && i < MAX_EXTRAS; i++) {
    const ActuadorExtra& extra = estado.extras[i];
    if (extra.funcion == Funcion::Co2 && extra.estado.instalado) id = extra.id;
  }
  if (id == nullptr) return;
  auto anadir = [&](const char* codigo, const std::string& mensaje, uint32_t desde_s) {
    JsonObject fallo = fallos.add<JsonObject>();
    fallo["sensor"] = id;
    fallo["codigo"] = codigo;
    fallo["mensaje"] = mensaje;
    fallo["desde_s"] = desde_s;
  };
  if (estado.co2.peligro()) {
    anadir("co2_peligroso",
           "El CO₂ de la caja ha pasado de " + std::to_string(CO2_PELIGRO_PPM) +
               " ppm: ventila la habitación y cierra la botella. El CO₂ es un gas asfixiante y no huele",
           estado.co2.peligro_desde_s());
  }
  if (estado.co2.bloqueada()) {
    anadir(motivo::SIN_EFECTO,
           estado.co2.causa() == CausaCo2::Ilegible
               ? "La placa no puede leer o guardar lo que lleva dosificado de CO₂ y, ante la duda, no "
                 "abre la válvula: revisa la botella y quita el bloqueo"
               : "Se ha abierto la válvula " + std::to_string(CO2_PULSOS_SIN_SUBIDA) +
                     " veces sin que suba el CO₂: la botella está vacía o cerrada, o el gas se escapa a "
                     "la habitación. Ventílala, cierra la botella y revisa el tubo. No se abre hasta "
                     "que quites el bloqueo",
           estado.co2.bloqueada_desde_s());
  }
  if (!estado.co2_activo) return;
  if (estado.co2.tope_alcanzado(estado.co2_param, ahora_s)) {
    anadir(motivo::TOPE_DIARIO,
           "El CO₂ ha llegado a su tope de hoy (" + std::to_string(estado.co2_param.max_dia_s) +
               " s de válvula abierta): no vuelve a abrirse hasta mañana",
           estado.co2.tope_desde_s());
  }
  if (!estado.scd40_instalado) {
    anadir("sin_sensor", "Para dosificar CO₂ hace falta el SCD4x: hasta entonces no se abre la válvula", 0);
  } else if (estado.co2_autocalibracion) {
    anadir(motivo::LECTURA_DUDOSA,
           "La autocalibración del SCD4x está activada y con CO₂ añadido mide de menos: apágala en los "
           "ajustes. Hasta entonces no se abre la válvula",
           0);
  }
}

void actuador_a_json(const EstadoActuador& actuador, const int* potencia_pct,
                     JsonObject destino) {
  // Un actuador no instalado va siempre apagado, diga lo que diga quien lo rellenó.
  bool encendido = actuador.instalado && actuador.encendido;
  destino["instalado"] = actuador.instalado;
  destino["encendido"] = encendido;
  if (potencia_pct != nullptr) {
    int potencia = *potencia_pct < 0 ? 0 : (*potencia_pct > 100 ? 100 : *potencia_pct);
    destino["potencia_pct"] = encendido ? potencia : 0;
  }
  if (actuador.funcion != nullptr) destino["funcion"] = actuador.funcion;
  destino["motivo"] = actuador.instalado ? actuador.motivo : motivo::NO_INSTALADO;
  destino["encendido_s"] = encendido ? actuador.encendido_s : 0;
  destino["bloqueo_restante_s"] = actuador.instalado ? actuador.bloqueo_restante_s : 0;
  if (actuador.pin >= 0) {
    // El nivel que el firmware pone en el pin, no una medida: para compararlo con el LED
    // del relé o con un polímetro al cablear.
    JsonObject salida = destino["salida"].to<JsonObject>();
    salida["pin"] = actuador.pin;
    salida["activo_bajo"] = actuador.activo_bajo;
    salida["nivel"] = nivel_alto(encendido, actuador.activo_bajo) ? "alto" : "bajo";
  }
}

}  // namespace

EstadoActuador actuador_sin_control(bool instalado) {
  EstadoActuador actuador;
  actuador.instalado = instalado;
  actuador.encendido = false;
  actuador.motivo = instalado ? motivo::SIN_CONTROL : motivo::NO_INSTALADO;
  return actuador;
}

void ota_a_json(const InfoOta& ota, JsonObject destino) {
  destino["habilitado"] = ota.habilitado;
  if (ota.particion.empty()) {
    destino["particion"] = nullptr;
  } else {
    destino["particion"] = ota.particion;
  }
  destino["confirmado"] = ota.confirmado;
}

void pausa_a_json(bool activa, uint32_t restante_s, JsonObject destino) {
  destino["activa"] = activa;
  destino["restante_s"] = activa ? restante_s : 0;
}

void prueba_a_json(const char* actuador, uint32_t restante_s, JsonObject destino) {
  destino["activa"] = actuador != nullptr;
  if (actuador != nullptr) {
    destino["actuador"] = actuador;
  } else {
    destino["actuador"] = nullptr;
  }
  destino["restante_s"] = actuador != nullptr ? restante_s : 0;
}

void manual_a_json(const ModosManuales& modos, JsonObject destino) {
  static const char* const IDS[SALIDAS_FIJAS] = {"atomizador_a", "atomizador_b", "ventilador",
                                                 "calentador"};
  for (int i = 0; i < SALIDAS_FIJAS; i++) destino[IDS[i]] = texto_modo_manual(modos.modo[i]);
}

bool es_luz_instalada(const Instantanea& estado, int i) {
  const ActuadorExtra& extra = estado.extras[i];
  return i < estado.cuantas_extras && extra.id != nullptr && extra.funcion == Funcion::Luz &&
         extra.estado.instalado;
}

void luces_a_mano_a_json(const Instantanea& estado, JsonObject destino) {
  for (int i = 0; i < MAX_EXTRAS; i++) {
    if (!es_luz_instalada(estado, i)) continue;
    const LuzAMano& luz = estado.luces_a_mano.luz[i];
    const ModoManual modo = luz.modo_ahora(estado.uptime_s);
    JsonObject suya = destino[estado.extras[i].id].to<JsonObject>();
    suya["modo"] = texto_modo_manual(modo);
    suya["restante_s"] = luz.restante_s(estado.uptime_s);
    if (modo == ModoManual::Encendido) {
      suya["brillo_pct"] = luz.brillo_pct;
    } else {
      suya["brillo_pct"] = nullptr;
    }
  }
}

void servicio_a_json(bool fuera_de_servicio, JsonObject destino) {
  destino["fuera_de_servicio"] = fuera_de_servicio;
}

void diagnostico_a_json(const Diagnostico& diagnostico, JsonObject destino) {
  destino["motivo_reinicio"] = diagnostico.motivo_reinicio;
  destino["memoria_libre_bytes"] = diagnostico.memoria_libre_bytes;
  destino["memoria_minima_bytes"] = diagnostico.memoria_minima_bytes;
  if (diagnostico.hay_ciclo) {
    destino["ciclo_maximo_ms"] = diagnostico.ciclo_maximo_ms;
  } else {
    destino["ciclo_maximo_ms"] = nullptr;
  }
  destino["arranques"] = diagnostico.arranques;
}

void estado_a_json(const Instantanea& estado, JsonObject destino) {
  uint32_t ahora = estado.uptime_s;
  bool sht45_ok = estado.sht45.ok(ahora);
  bool scd40_ok = estado.scd40_instalado && estado.scd40.ok(ahora);

  destino["nombre"] = estado.nombre;
  destino["mac"] = estado.mac;
  destino["version"] = estado.version;
  destino["uptime_s"] = estado.uptime_s;
  if (estado.wifi_conectada) {
    destino["wifi_rssi_dbm"] = estado.wifi_rssi_dbm;
  } else {
    destino["wifi_rssi_dbm"] = nullptr;
  }

  // Un sensor que no está bien da null, nunca ceros ni su último valor.
  JsonObject sensores = destino["sensores"].to<JsonObject>();
  JsonObject sht45 = sensores["sht45"].to<JsonObject>();
  // Lo publicado lleva ya la corrección de calibración; lo que mide el sensor va aparte,
  // en `medido`, para que se vea qué se está corrigiendo.
  LecturaSht45 corregida = corregir_sht45(estado.lectura_sht45, estado.correccion_sht45);
  sht45["ok"] = sht45_ok;
  if (sht45_ok) {
    sht45["temperatura_c"] = corregida.temperatura_c;
    sht45["humedad_pct"] = corregida.humedad_pct;
  } else {
    sht45["temperatura_c"] = nullptr;
    sht45["humedad_pct"] = nullptr;
  }
  edad_a_json(estado.sht45, ahora, sht45);
  JsonObject medido = sht45["medido"].to<JsonObject>();
  if (sht45_ok) {
    medido["temperatura_c"] = estado.lectura_sht45.temperatura_c;
    medido["humedad_pct"] = estado.lectura_sht45.humedad_pct;
  } else {
    medido["temperatura_c"] = nullptr;
    medido["humedad_pct"] = nullptr;
  }

  // El segundo de temperatura y humedad: el grupo solo sale si la caja lo lleva. Como el
  // principal, con su corrección ya sumada y lo medido aparte.
  if (estado.clima_2.instalado) {
    JsonObject segundo = sensores["clima_2"].to<JsonObject>();
    const bool segundo_ok = estado.seguimiento_clima_2.ok(ahora);
    const LecturaSht45 segunda =
        corregir_sht45(estado.lectura_clima_2, estado.correccion_clima_2);
    segundo["modelo"] = id_modelo_clima(estado.clima_2.modelo);
    segundo["sitio"] = id_sitio_clima(estado.clima_2.sitio);
    segundo["ok"] = segundo_ok;
    if (segundo_ok) {
      segundo["temperatura_c"] = segunda.temperatura_c;
      segundo["humedad_pct"] = segunda.humedad_pct;
    } else {
      segundo["temperatura_c"] = nullptr;
      segundo["humedad_pct"] = nullptr;
    }
    edad_a_json(estado.seguimiento_clima_2, ahora, segundo);
    JsonObject medido_2 = segundo["medido"].to<JsonObject>();
    if (segundo_ok) {
      medido_2["temperatura_c"] = estado.lectura_clima_2.temperatura_c;
      medido_2["humedad_pct"] = estado.lectura_clima_2.humedad_pct;
    } else {
      medido_2["temperatura_c"] = nullptr;
      medido_2["humedad_pct"] = nullptr;
    }
  }

  JsonObject scd40 = sensores["scd40"].to<JsonObject>();
  scd40["instalado"] = estado.scd40_instalado;
  scd40["ok"] = scd40_ok;
  if (scd40_ok) {
    scd40["co2_ppm"] = estado.lectura_scd40.co2_ppm;
    scd40["temperatura_c"] = estado.lectura_scd40.temperatura_c;
    scd40["humedad_pct"] = estado.lectura_scd40.humedad_pct;
  } else {
    scd40["co2_ppm"] = nullptr;
    scd40["temperatura_c"] = nullptr;
    scd40["humedad_pct"] = nullptr;
  }
  if (estado.scd40_instalado) {
    edad_a_json(estado.scd40, ahora, scd40);
  } else {
    scd40["edad_s"] = nullptr;
  }
  scd40["configurado"] = estado.scd40_instalado && estado.scd40_configurado;

  // Sensor de nivel del depósito: `ok` es «hay agua»; sin sensor no se sabe y va null.
  JsonObject deposito = sensores["deposito"].to<JsonObject>();
  deposito["instalado"] = estado.deposito_instalado;
  if (estado.deposito_instalado) {
    deposito["ok"] = !estado.deposito_sin_agua;
  } else {
    deposito["ok"] = nullptr;
  }

  // Flotador de la bandeja: solo si la caja lo lleva. `ok` es «sin agua».
  if (estado.bandeja_instalada) {
    JsonObject bandeja = sensores["bandeja"].to<JsonObject>();
    bandeja["instalado"] = true;
    bandeja["ok"] = !estado.bandeja_con_agua;
  }

  // Sonda del sustrato: el grupo solo sale si la caja la lleva (ajuste `sonda_sustrato`).
  if (estado.sustrato_instalada) {
    JsonObject sustrato = sensores["sustrato"].to<JsonObject>();
    bool sustrato_ok = estado.sustrato.ok(ahora);
    sustrato["ok"] = sustrato_ok;
    // Como el SHT45: lo publicado lleva la corrección de calibración y lo que mide la
    // sonda va aparte, en `medido`.
    if (sustrato_ok) {
      sustrato["temperatura_c"] =
          corregir_sustrato(estado.sustrato_c, estado.correccion_sustrato_c);
    } else {
      sustrato["temperatura_c"] = nullptr;
    }
    edad_a_json(estado.sustrato, ahora, sustrato);
    JsonObject medido_sustrato = sustrato["medido"].to<JsonObject>();
    if (sustrato_ok) {
      medido_sustrato["temperatura_c"] = estado.sustrato_c;
    } else {
      medido_sustrato["temperatura_c"] = nullptr;
    }
  }

  // Sensor de luz: el grupo solo sale si ha contestado alguna vez desde el arranque.
  if (estado.bh1750_instalado) {
    JsonObject luz = sensores["bh1750"].to<JsonObject>();
    const bool luz_ok = estado.bh1750.ok(ahora);
    luz["ok"] = luz_ok;
    if (luz_ok) {
      luz["luz_lux"] = estado.luz_lux;
    } else {
      luz["luz_lux"] = nullptr;
    }
    edad_a_json(estado.bh1750, ahora, luz);
  }

  // Sondas de humedad del suelo: cada grupo solo sale si la caja la lleva. Sin calibrar puede
  // estar `ok` y no tener porcentaje.
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    const SondaSuelo& sonda = estado.suelo[i];
    if (!sonda.instalada()) continue;
    JsonObject suelo = sensores[IDS_SONDAS_SUELO[i]].to<JsonObject>();
    suelo["ok"] = sonda.seguimiento().ok(ahora);
    double humedad = 0;
    if (sonda.humedad_pct(ahora, humedad)) {
      suelo["humedad_pct"] = humedad;
    } else {
      suelo["humedad_pct"] = nullptr;
    }
    edad_a_json(sonda.seguimiento(), ahora, suelo);
    suelo["calibrada"] = sonda.calibracion().hecha();
    int mv = 0;
    if (sonda.lectura_mv(mv)) {
      suelo["lectura_mv"] = mv;
    } else {
      suelo["lectura_mv"] = nullptr;
    }
  }

  // Sondas del agua: cada grupo solo sale si ha contestado alguna vez desde el arranque.
  static const char* const CAMPOS_AGUA[SONDAS_AGUA] = {"ph", "ec_us_cm"};
  for (int i = 0; i < SONDAS_AGUA; i++) {
    const FotoAgua& sonda = estado.agua[i];
    if (!sonda.instalada) continue;
    JsonObject grupo = sensores[IDS_SONDAS_AGUA[i]].to<JsonObject>();
    const bool ok = sonda.seguimiento.ok(ahora);
    grupo["ok"] = ok;
    if (ok) {
      grupo[CAMPOS_AGUA[i]] = sonda.valor;
    } else {
      grupo[CAMPOS_AGUA[i]] = nullptr;
    }
    edad_a_json(sonda.seguimiento, ahora, grupo);
    if (sonda.hay_puntos) {
      grupo["puntos_calibracion"] = sonda.puntos;
    } else {
      grupo["puntos_calibracion"] = nullptr;
    }
    if (ok && sonda.compensada) {
      grupo["compensacion_c"] = sonda.compensacion_c;
    } else {
      grupo["compensacion_c"] = nullptr;
    }
  }

  // Lo que usa el lazo: T y HR del SHT45 ya corregidas, CO2 del SCD40. Sin respaldo entre sensores.
  JsonObject control = destino["control"].to<JsonObject>();
  if (sht45_ok) {
    control["temperatura_c"] = corregida.temperatura_c;
    control["humedad_pct"] = corregida.humedad_pct;
  } else {
    control["temperatura_c"] = nullptr;
    control["humedad_pct"] = nullptr;
  }
  if (scd40_ok) {
    control["co2_ppm"] = estado.lectura_scd40.co2_ppm;
  } else {
    control["co2_ppm"] = nullptr;
  }

  JsonObject actuadores = destino["actuadores"].to<JsonObject>();
  actuador_a_json(estado.atomizador_a, nullptr, actuadores["atomizador_a"].to<JsonObject>());
  actuador_a_json(estado.atomizador_b, nullptr, actuadores["atomizador_b"].to<JsonObject>());
  actuador_a_json(estado.ventilador, &estado.ventilador_potencia_pct,
                  actuadores["ventilador"].to<JsonObject>());
  actuador_a_json(estado.calentador, nullptr, actuadores["calentador"].to<JsonObject>());
  // Las añadidas, detrás y con su id. Los ventiladores y la luz llevan su potencia, como el
  // ventilador.
  for (int i = 0; i < estado.cuantas_extras && i < MAX_EXTRAS; i++) {
    const ActuadorExtra& extra = estado.extras[i];
    if (extra.id == nullptr) continue;
    EstadoActuador con_funcion = extra.estado;
    con_funcion.funcion = id_funcion(extra.funcion);
    actuador_a_json(con_funcion,
                    funcion_regulable(extra.funcion) ? &extra.potencia_pct : nullptr,
                    actuadores[extra.id].to<JsonObject>());
  }

  JsonArray fallos = destino["fallos"].to<JsonArray>();
  bus_a_json(estado, fallos);
  const std::string direcciones = texto_direcciones_clima(estado.modelo_clima);
  fallo_a_json({"sht45", nombre_modelo_clima(estado.modelo_clima), direcciones.c_str()},
               estado.sht45, ahora, fallos);
  if (estado.scd40_instalado) {
    fallo_a_json({"scd40", nombre_variante_scd4x(estado.variante_scd4x), "0x62"}, estado.scd40,
                 ahora, fallos);
  }
  deposito_a_json(estado, fallos);
  sustrato_a_json(estado, ahora, fallos);
  bh1750_a_fallos(estado, ahora, fallos);
  clima_2_a_fallos(estado, ahora, fallos);
  suelo_a_fallos(estado, ahora, fallos);
  agua_a_fallos(estado, ahora, fallos);
  sin_efecto_a_json("atomizador_a", "El atomizador A no sube la humedad: revisa el agua del depósito",
                    estado.atomizador_a, fallos);
  sin_efecto_a_json("atomizador_b", "El atomizador B no sube la humedad: revisa el agua del depósito",
                    estado.atomizador_b, fallos);
  sin_efecto_a_json("calentador", "El calentador no sube la temperatura", estado.calentador,
                    fallos);
  for (int i = 0; i < estado.cuantas_extras && i < MAX_EXTRAS; i++) {
    const ActuadorExtra& extra = estado.extras[i];
    if (extra.id == nullptr) continue;
    if (extra.funcion == Funcion::Humedad) {
      sin_efecto_a_json(extra.id,
                        (std::string("El atomizador ") + extra.id +
                         " no sube la humedad: revisa el agua del depósito")
                            .c_str(),
                        extra.estado, fallos);
    } else if (extra.funcion == Funcion::Calor) {
      sin_efecto_a_json(extra.id,
                        (std::string("El calentador ") + extra.id + " no sube la temperatura").c_str(),
                        extra.estado, fallos);
    } else if (extra.funcion == Funcion::Secado) {
      sin_efecto_a_json(extra.id,
                        "El deshumidificador no baja la humedad: vacía su depósito y mira que esté "
                        "encendido y la caja cerrada. Se vuelve a intentar cada 30 min",
                        extra.estado, fallos);
    } else if (extra.funcion == Funcion::Frio) {
      sin_efecto_a_json(extra.id,
                        "El aparato de frío no baja la temperatura: mira que esté encendido, que "
                        "eche fuera su calor y la caja cerrada. Se vuelve a intentar cada 30 min",
                        extra.estado, fallos);
    }
  }
  maximo_a_fallos("humedad_maxima",
                  "Ventilar no baja la humedad del máximo: puede que el aire de fuera no sea más "
                  "seco. Se vuelve a intentar cada 30 min",
                  estado.humedad_maxima, fallos);
  maximo_a_fallos("temperatura_maxima",
                  "Ventilar no baja la temperatura del máximo: puede que el aire de fuera no sea "
                  "más fresco. Se vuelve a intentar cada 30 min",
                  estado.temperatura_maxima, fallos);
  for (int i = 0; i < estado.cuantas_extras && i < MAX_EXTRAS; i++) {
    if (estado.extras[i].id != nullptr) corte_a_fallos(estado.extras[i], fallos);
  }
  hora_a_fallos(estado, fallos);
  rellenado_a_fallos(estado, fallos);
  riego_a_fallos(estado, ahora, fallos);
  co2_a_fallos(estado, ahora, fallos);
  composicion_a_fallos(estado, fallos);

  ota_a_json(estado.ota, destino["ota"].to<JsonObject>());
  diagnostico_a_json(estado.diagnostico, destino["diagnostico"].to<JsonObject>());
  pausa_a_json(estado.pausa_activa, estado.pausa_restante_s, destino["pausa"].to<JsonObject>());
  prueba_a_json(estado.prueba_actuador, estado.prueba_restante_s,
                destino["prueba"].to<JsonObject>());
  destino["fuera_de_servicio"] = estado.fuera_de_servicio;
  hora_a_json(estado.hora, ahora, destino["hora"].to<JsonObject>());
  if (estado.hay_rellenado) {
    rellenado_a_json(estado.rellenado, ahora, estado.rellenado_pausa_s,
                     destino["rellenado"].to<JsonObject>());
  }
  if (estado.hay_riego) {
    riego_a_json(estado.riego, estado.riego_param, ahora, destino["riego"].to<JsonObject>());
  }
  if (estado.hay_co2) {
    co2_a_json(estado.co2, estado.co2_param, ahora, destino["co2"].to<JsonObject>());
  }
  JsonObject ciclo = destino["ciclo"].to<JsonObject>();
  ciclo["activo"] = estado.ciclo_activo;
  ciclo["tramo"] = estado.ciclo_activo && estado.ciclo_noche ? "noche" : "dia";
  ciclo["sin_hora"] = estado.ciclo_activo && !estado.hora.valida();
  if (estado.ciclo_activo && estado.hora.valida() && estado.ciclo_extra >= 0) {
    ciclo["extra"] = estado.ciclo_extra;
  } else {
    ciclo["extra"] = nullptr;
  }
  JsonObject objetivo = destino["humedad_objetivo"].to<JsonObject>();
  const ObjetivoHumedad& humedad = estado.humedad_objetivo;
  objetivo["modo"] = humedad.por_vpd ? "vpd" : "humedad";
  if (humedad.hay) {
    objetivo["objetivo_pct"] = std::round(humedad.objetivo_pct * 10.0) / 10.0;
  } else {
    objetivo["objetivo_pct"] = nullptr;
  }
  objetivo["motivo"] = humedad.motivo;
  if (humedad.por_vpd) {
    objetivo["vpd_objetivo_kpa"] = std::round(humedad.vpd_objetivo_kpa * 100.0) / 100.0;
  } else {
    objetivo["vpd_objetivo_kpa"] = nullptr;
  }
  if (humedad.por_vpd && humedad.hay_temperatura) {
    objetivo["temperatura_c"] = std::round(humedad.temperatura_c * 10.0) / 10.0;
  } else {
    objetivo["temperatura_c"] = nullptr;
  }
  if (estado.clima_2.instalado && estado.clima_2.sitio == SitioClima::Exterior) {
    // Lo que el lazo comparó en su último ciclo. Sin comparación (el de fuera o el principal sin
    // lecturas) todo va a null: la caja ventila por sus máximos como si no lo llevara.
    JsonObject exterior = destino["aire_exterior"].to<JsonObject>();
    const EstadoExterior& aire = estado.aire_exterior;
    exterior["ok"] = aire.hay;
    if (aire.hay) {
      exterior["humedad_absoluta_g_m3"] = std::round(aire.humedad_absoluta_g_m3 * 10.0) / 10.0;
      exterior["interior_humedad_absoluta_g_m3"] =
          std::round(aire.interior_humedad_absoluta_g_m3 * 10.0) / 10.0;
      exterior["ventilar_seca"] = aire.ventilar_seca;
      exterior["ventilar_enfria"] = aire.ventilar_enfria;
    } else {
      exterior["humedad_absoluta_g_m3"] = nullptr;
      exterior["interior_humedad_absoluta_g_m3"] = nullptr;
      exterior["ventilar_seca"] = nullptr;
      exterior["ventilar_enfria"] = nullptr;
    }
  }
  if (estado.clima_2.instalado && estado.clima_2.sitio == SitioClima::Caja) {
    // Lo que el lazo comparó en su último ciclo entre los dos sensores de la caja. Sin comparación
    // (uno de los dos sin lecturas) todo va a null: la caja decide solo con el principal.
    JsonObject grupo = destino["desacuerdo_clima"].to<JsonObject>();
    const EstadoDesacuerdo& d = estado.desacuerdo_clima;
    grupo["ok"] = d.hay;
    const auto variable = [&](const char* nombre, const char* unidad, const DesacuerdoVariable& v) {
      JsonObject o = grupo[nombre].to<JsonObject>();
      const std::string diferencia = std::string("diferencia_") + unidad;
      const std::string umbral = std::string("umbral_") + unidad;
      if (d.hay) {
        o["en_desacuerdo"] = v.en_desacuerdo;
        o[diferencia] = std::round(static_cast<double>(v.diferencia) * 10.0) / 10.0;
        o[umbral] = std::round(static_cast<double>(v.umbral) * 10.0) / 10.0;
        o["frena"] = v.frena;
      } else {
        o["en_desacuerdo"] = nullptr;
        o[diferencia] = nullptr;
        o[umbral] = nullptr;
        o["frena"] = nullptr;
      }
    };
    variable("humedad", "pct", d.humedad);
    variable("temperatura", "c", d.temperatura);
  }
  manual_a_json(estado.manual, destino["manual"].to<JsonObject>());
  JsonObject autoajuste = destino["autoajuste"].to<JsonObject>();
  autoajuste["activo"] = estado.autoajuste_activo;
  // Con dos decimales: es lo que se lee, y así no sale ruido binario.
  autoajuste["ganancia_pct_s"] = std::round(estado.autoajuste_ganancia_pct_s * 100.0) / 100.0;
  autoajuste["aprendida"] = estado.autoajuste_aprendida;
  autoajuste["ciclos"] = estado.autoajuste_ciclos;
  autoajuste["rafaga_s"] = estado.autoajuste_rafaga_s;
  bool hay_luz = false;
  for (int i = 0; i < MAX_EXTRAS; i++) hay_luz = hay_luz || es_luz_instalada(estado, i);
  if (hay_luz) luces_a_mano_a_json(estado, destino["luces_a_mano"].to<JsonObject>());
}

std::string serializar_estado(const Instantanea& estado) {
  JsonDocument documento;
  estado_a_json(estado, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

}  // namespace setops
