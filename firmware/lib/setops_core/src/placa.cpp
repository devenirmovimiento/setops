#include "placa.h"

#include <algorithm>

#include "prueba.h"
#include "sensores.h"

namespace setops {

namespace {

void texto_o_null(JsonObject destino, const char* campo, const std::string& texto) {
  if (texto.empty()) {
    destino[campo] = nullptr;
  } else {
    destino[campo] = texto;
  }
}

void deteccion_a_json(JsonObject destino, Deteccion deteccion) {
  if (deteccion == Deteccion::NoSeSabe) {
    destino["detectado"] = nullptr;
  } else {
    destino["detectado"] = deteccion == Deteccion::Si;
  }
}

// Un sensor de I2C está detectado si contestó en el último escaneo o si está dando
// lecturas válidas; si no, solo se puede decir que no está cuando el escaneo recorrió el
// bus entero.
Deteccion deteccion_i2c(const FichaPlaca& ficha, const SensorPlaca& sensor, uint8_t direccion) {
  if (sensor.responde || ficha.escaneo.respondio(direccion)) return Deteccion::Si;
  return ficha.escaneo.completo() ? Deteccion::No : Deteccion::NoSeSabe;
}

void fallos_por_tipo_a_json(const SensorPlaca& sensor, JsonObject destino) {
  if (!sensor.hay_fallos_por_tipo) return;
  JsonObject tipos = destino["fallos_por_tipo"].to<JsonObject>();
  tipos[texto_codigo(CodigoFallo::SinRespuesta)] = sensor.fallos_sin_respuesta;
  tipos[texto_codigo(CodigoFallo::Crc)] = sensor.fallos_crc;
  tipos[texto_codigo(CodigoFallo::FueraDeRango)] = sensor.fallos_fuera_de_rango;
  tipos[texto_codigo(CodigoFallo::Saturado)] = sensor.fallos_saturado;
}

void sensor_i2c_a_json(const FichaPlaca& ficha, const SensorPlaca& sensor, uint8_t direccion,
                       JsonObject destino, const char* modelo = nullptr) {
  destino["instalado"] = sensor.instalado;
  if (modelo != nullptr) destino["modelo"] = modelo;
  deteccion_a_json(destino, deteccion_i2c(ficha, sensor, direccion));
  destino["conexion"] = conexion_sensor::I2C;
  destino["direccion"] = texto_direccion_i2c(direccion);
  texto_o_null(destino, "serie", sensor.serie);
  destino["fallos"] = sensor.fallos;
  fallos_por_tipo_a_json(sensor, destino);
}

void sensor_en_pin_a_json(const SensorPlaca& sensor, const char* conexion, int pin,
                          JsonObject destino) {
  destino["instalado"] = sensor.instalado;
  // Sin el ajuste activado el pin ni se mira: no se sabe qué hay conectado.
  deteccion_a_json(destino, sensor.instalado ? sensor.detectado : Deteccion::NoSeSabe);
  destino["conexion"] = conexion;
  destino["pin"] = pin;
  texto_o_null(destino, "serie", sensor.instalado ? sensor.serie : std::string());
  destino["fallos"] = sensor.instalado ? sensor.fallos : 0;
  // Sin instalar, como `fallos`: a cero.
  SensorPlaca desglose;
  if (sensor.instalado) desglose = sensor;
  desglose.hay_fallos_por_tipo = sensor.hay_fallos_por_tipo;
  fallos_por_tipo_a_json(desglose, destino);
}

void salida_a_json(const SalidaPlaca& salida, JsonObject destino) {
  destino["pin"] = salida.pin;
  destino["instalado"] = salida.instalado;
  destino["activo_bajo"] = salida.activo_bajo;
  destino["pwm"] = salida.pwm;
  if (salida.pwm && salida.canal >= 0) {
    destino["canal"] = salida.canal;
  } else {
    destino["canal"] = nullptr;
  }
  if (salida.conmutador != nullptr) destino["conmutador"] = salida.conmutador;
  if (salida.funcion != nullptr) destino["funcion"] = salida.funcion;
}

void error_red_a_json(uint8_t codigo, JsonObject destino) {
  if (codigo == ERROR_RED_NINGUNO) {
    destino["ultimo_error"] = nullptr;
    return;
  }
  JsonObject error = destino["ultimo_error"].to<JsonObject>();
  error["codigo"] = codigo;
  error["clase"] = clase_error_red(codigo);
}

}  // namespace

void SeguimientoRed::actualizar(bool conectada, uint32_t ahora_ms) {
  if (!iniciado_) {
    iniciado_ = true;
    conectada_ = conectada;
    anterior_ms_ = ahora_ms;
    return;
  }
  // Resta sin signo: aguanta el desbordamiento de millis() (cada 49 días).
  const uint32_t pasado_ms = ahora_ms - anterior_ms_;
  anterior_ms_ = ahora_ms;
  // El tramo que acaba ahora se pasó como estaba la red al empezarlo.
  if (!conectada_) {
    sin_red_ms_ += pasado_ms;
    if (en_caida_) ultima_caida_ms_ += pasado_ms;
  }
  if (conectada_ && !conectada) {
    if (caidas_ < UINT32_MAX) caidas_++;
    hubo_caida_ = true;
    en_caida_ = true;
    ultima_caida_ms_ = 0;
  } else if (!conectada_ && conectada) {
    en_caida_ = false;
  }
  conectada_ = conectada;
}

bool SeguimientoRed::ultima_caida_s(uint32_t& segundos) const {
  if (!hubo_caida_) return false;
  segundos = a_segundos(ultima_caida_ms_);
  return true;
}

uint32_t SeguimientoRed::a_segundos(uint64_t ms) {
  const uint64_t segundos = ms / 1000;
  return segundos > UINT32_MAX ? UINT32_MAX : static_cast<uint32_t>(segundos);
}

void SeguimientoRed::rellenar(RedPlaca& red) const {
  red.hay_caidas = true;
  red.caidas = caidas_;
  red.hubo_caida = ultima_caida_s(red.ultima_caida_s);
  red.sin_red_s = sin_red_s();
  red.portales_sin_red = portales_;
}

void rellenar_fallos(const SeguimientoSensor& seguimiento, SensorPlaca& sensor) {
  sensor.fallos = seguimiento.fallos_totales();
  sensor.hay_fallos_por_tipo = true;
  sensor.fallos_sin_respuesta = seguimiento.fallos_de(CodigoFallo::SinRespuesta);
  sensor.fallos_crc = seguimiento.fallos_de(CodigoFallo::Crc);
  sensor.fallos_fuera_de_rango = seguimiento.fallos_de(CodigoFallo::FueraDeRango);
  sensor.fallos_saturado = seguimiento.fallos_de(CodigoFallo::Saturado);
}

void placa_a_json(const FichaPlaca& ficha, JsonObject destino) {
  JsonObject chip = destino["chip"].to<JsonObject>();
  chip["modelo"] = ficha.chip.modelo;
  chip["revision"] = ficha.chip.revision;
  chip["nucleos"] = ficha.chip.nucleos;
  chip["frecuencia_mhz"] = ficha.chip.frecuencia_mhz;
  chip["flash_bytes"] = ficha.chip.flash_bytes;
  texto_o_null(chip, "particion", ficha.chip.particion);
  chip["sdk"] = ficha.chip.sdk;

  JsonObject red = destino["red"].to<JsonObject>();
  red["conectada"] = ficha.red.conectada;
  texto_o_null(red, "ip", ficha.red.conectada ? ficha.red.ip : std::string());
  texto_o_null(red, "mdns", ficha.red.mdns);
  texto_o_null(red, "ssid", ficha.red.conectada ? ficha.red.ssid : std::string());
  if (ficha.red.conectada) {
    red["canal"] = ficha.red.canal;
    red["rssi_dbm"] = ficha.red.rssi_dbm;
  } else {
    red["canal"] = nullptr;
    red["rssi_dbm"] = nullptr;
  }
  if (ficha.red.hay_caidas) {
    red["caidas"] = ficha.red.caidas;
    if (ficha.red.hubo_caida) {
      red["ultima_caida_s"] = ficha.red.ultima_caida_s;
    } else {
      red["ultima_caida_s"] = nullptr;
    }
    red["sin_red_s"] = ficha.red.sin_red_s;
    red["portales_sin_red"] = ficha.red.portales_sin_red;
  }
  if (ficha.red.hay_recuperacion) {
    JsonObject recuperacion = red["recuperacion"].to<JsonObject>();
    recuperacion["reintentos"] = ficha.red.reintentos;
    recuperacion["reinicios_radio"] = ficha.red.reinicios_radio;
    recuperacion["clientes_portal"] = ficha.red.clientes_portal;
    error_red_a_json(ficha.red.ultimo_error, recuperacion);
    if (ficha.red.hay_ultima_larga) {
      const CaidaRed& caida = ficha.red.ultima_larga;
      JsonObject ultima = recuperacion["ultima_larga"].to<JsonObject>();
      ultima["sin_red_s"] = caida.sin_red_s;
      ultima["reintentos"] = caida.reintentos;
      ultima["reinicios_radio"] = caida.reinicios_radio;
      ultima["reinicios_placa"] = caida.reinicios_placa;
      ultima["clientes_portal"] = caida.clientes_portal;
      error_red_a_json(caida.ultimo_error, ultima);
      ultima["resuelta_con"] = id_paso_red(caida.resuelta_con);
    } else {
      recuperacion["ultima_larga"] = nullptr;
    }
  }

  JsonObject i2c = destino["i2c"].to<JsonObject>();
  i2c["sda"] = ficha.i2c_pin_sda;
  i2c["scl"] = ficha.i2c_pin_scl;
  i2c["frecuencia_hz"] = ficha.i2c_frecuencia_hz;
  if (ficha.hay_recuperaciones) i2c["recuperaciones"] = ficha.i2c_recuperaciones;
  JsonObject escaneo = i2c["escaneo"].to<JsonObject>();
  if (ficha.escaneo.hecho()) {
    escaneo["edad_s"] = ficha.escaneo.edad_s(ficha.ahora_s);
  } else {
    escaneo["edad_s"] = nullptr;
  }
  escaneo["completo"] = ficha.escaneo.completo();
  JsonArray direcciones = escaneo["direcciones"].to<JsonArray>();
  for (uint8_t direccion : ficha.escaneo.direcciones()) {
    direcciones.add(texto_direccion_i2c(direccion));
  }

  JsonObject sensores = destino["sensores"].to<JsonObject>();
  JsonObject sht45 = sensores["sht45"].to<JsonObject>();
  sensor_i2c_a_json(ficha, ficha.sht45, ficha.sht45_direccion, sht45,
                    id_modelo_clima(ficha.modelo_clima));
  if (ficha.modelo_clima == ModeloClima::Bme280) {
    if (ficha.hay_presion) {
      sht45["presion_hpa"] = ficha.presion_hpa;
    } else {
      sht45["presion_hpa"] = nullptr;
    }
  }
  JsonObject scd40 = sensores["scd40"].to<JsonObject>();
  sensor_i2c_a_json(ficha, ficha.scd40, DIRECCION_I2C_SCD40, scd40);
  // El modelo del SCD4x lo dice él: null hasta que se ha leído.
  scd40["modelo"] = id_variante_scd4x(ficha.variante_scd4x);
  // Un flotador es un contacto: no hay forma de saber si está conectado.
  SensorPlaca deposito = ficha.deposito;
  deposito.detectado = Deteccion::NoSeSabe;
  deposito.serie.clear();
  sensor_en_pin_a_json(deposito, conexion_sensor::DIGITAL, ficha.deposito_pin,
                       sensores["deposito"].to<JsonObject>());
  sensor_en_pin_a_json(ficha.sustrato, conexion_sensor::UN_HILO, ficha.sustrato_pin,
                       sensores["sustrato"].to<JsonObject>());
  if (ficha.bh1750.instalado) {
    sensor_i2c_a_json(ficha, ficha.bh1750, ficha.bh1750_direccion,
                      sensores["bh1750"].to<JsonObject>());
  }
  if (ficha.clima_2.instalado) {
    JsonObject segundo = sensores["clima_2"].to<JsonObject>();
    sensor_i2c_a_json(ficha, ficha.clima_2, ficha.clima_2_direccion, segundo,
                      id_modelo_clima(ficha.clima_2_modelo));
    segundo["sitio"] = id_sitio_clima(ficha.clima_2_sitio);
  }
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    if (!ficha.suelo[i].instalado) continue;
    sensor_en_pin_a_json(ficha.suelo[i], conexion_sensor::ANALOGICA, ficha.suelo_pin[i],
                         sensores[IDS_SONDAS_SUELO[i]].to<JsonObject>());
  }
  for (int i = 0; i < SONDAS_AGUA; i++) {
    if (!ficha.agua[i].instalado) continue;
    sensor_i2c_a_json(ficha, ficha.agua[i], ficha.agua_direccion[i],
                      sensores[IDS_SONDAS_AGUA[i]].to<JsonObject>(), ficha.agua_modelo[i]);
  }

  if (ficha.bandeja.instalado) {
    SensorPlaca bandeja = ficha.bandeja;
    bandeja.detectado = Deteccion::NoSeSabe;
    sensor_en_pin_a_json(bandeja, conexion_sensor::DIGITAL, ficha.bandeja_pin,
                         sensores["bandeja"].to<JsonObject>());
  }

  JsonObject salidas = destino["salidas"].to<JsonObject>();
  salida_a_json(ficha.atomizador_a, salidas[id_actuador(Actuador::AtomizadorA)].to<JsonObject>());
  salida_a_json(ficha.atomizador_b, salidas[id_actuador(Actuador::AtomizadorB)].to<JsonObject>());
  salida_a_json(ficha.ventilador, salidas[id_actuador(Actuador::Ventilador)].to<JsonObject>());
  salida_a_json(ficha.calentador, salidas[id_actuador(Actuador::Calentador)].to<JsonObject>());
  for (const SalidaPlacaExtra& extra : ficha.extras) {
    salida_a_json(extra.salida, salidas[extra.id].to<JsonObject>());
  }

  std::vector<PinReservado> reservados = ficha.reservados;
  std::stable_sort(reservados.begin(), reservados.end(),
                   [](const PinReservado& a, const PinReservado& b) { return a.pin < b.pin; });
  JsonArray lista = destino["pines_reservados"].to<JsonArray>();
  for (const PinReservado& reservado : reservados) {
    JsonObject objeto = lista.add<JsonObject>();
    objeto["pin"] = reservado.pin;
    objeto["uso"] = reservado.uso;
  }

  if (ficha.hay_pines) {
    JsonObject pines = destino["pines"].to<JsonObject>();
    JsonArray libres = pines["libres_salida"].to<JsonArray>();
    for (int pin : ficha.libres_salida) libres.add(pin);
    JsonArray entrada = pines["solo_entrada"].to<JsonArray>();
    for (int pin : ficha.solo_entrada) entrada.add(pin);
  }

  if (ficha.hay_nvs) {
    JsonObject nvs = destino["nvs"].to<JsonObject>();
    if (ficha.nvs.hay_estadisticas) {
      nvs["entradas_usadas"] = ficha.nvs.entradas_usadas;
      nvs["entradas_libres"] = ficha.nvs.entradas_libres;
      nvs["entradas_total"] = ficha.nvs.entradas_total;
    } else {
      nvs["entradas_usadas"] = nullptr;
      nvs["entradas_libres"] = nullptr;
      nvs["entradas_total"] = nullptr;
    }
    if (ficha.nvs.hay_error) {
      JsonObject error = nvs["ultimo_error"].to<JsonObject>();
      error["codigo"] = ficha.nvs.error_codigo;
      error["clave"] = ficha.nvs.error_clave;
      error["hace_s"] = ficha.ahora_s - ficha.nvs.error_desde_s;
    } else {
      nvs["ultimo_error"] = nullptr;
    }
  }
}

std::string serializar_placa(const FichaPlaca& ficha) {
  JsonDocument documento;
  placa_a_json(ficha, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

}  // namespace setops
