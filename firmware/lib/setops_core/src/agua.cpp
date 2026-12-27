#include "agua.h"

#include <cmath>
#include <cstring>

namespace setops {

namespace {

const char* const CAMPO_SONDA = "sonda";
const char* const CAMPO_PUNTO = "punto";
const char* const CAMPO_VALOR = "valor";

struct RangoPunto {
  PuntoAgua punto;
  MagnitudAgua sonda;
  double minimo;
  double maximo;
  double de_fabrica;  // 0: hay que decirlo
  const char* motivo;
};
// Los tampones de pH que se venden: 7,00 o 6,86; 4,00 o 4,01; 10,00 o 9,18.
constexpr RangoPunto RANGOS[] = {
    {PuntoAgua::Medio, MagnitudAgua::Ph, 6.5, 7.5, 7.0, "debe estar entre 6.5 y 7.5"},
    {PuntoAgua::Bajo, MagnitudAgua::Ph, 1.0, 6.0, 4.0, "debe estar entre 1 y 6"},
    {PuntoAgua::Alto, MagnitudAgua::Ph, 8.0, 13.0, 10.0, "debe estar entre 8 y 13"},
    {PuntoAgua::Patron, MagnitudAgua::Ec, agua::PATRON_MINIMO_US_CM, agua::PATRON_MAXIMO_US_CM, 0,
     "debe estar entre 50 y 150000 (µS/cm)"},
};

const RangoPunto* rango_de(PuntoAgua punto) {
  for (const RangoPunto& rango : RANGOS) {
    if (rango.punto == punto) return &rango;
  }
  return nullptr;
}

const char* id_resultado(ResultadoCalibracionAgua resultado) {
  switch (resultado) {
    case ResultadoCalibracionAgua::Hecha: return "hecha";
    case ResultadoCalibracionAgua::Rechazada: return "rechazada";
    case ResultadoCalibracionAgua::SinRespuesta: return "sin_respuesta";
    case ResultadoCalibracionAgua::Ninguno: break;
  }
  return nullptr;
}

}  // namespace

const char* id_punto_agua(PuntoAgua punto) {
  switch (punto) {
    case PuntoAgua::Medio: return "medio";
    case PuntoAgua::Bajo: return "bajo";
    case PuntoAgua::Alto: return "alto";
    case PuntoAgua::Seco: return "seco";
    case PuntoAgua::Patron: return "patron";
    case PuntoAgua::Borrar: return "borrar";
  }
  return "";
}

bool leer_calibracion_agua(JsonObjectConst cuerpo, PeticionCalibracionAgua& peticion,
                           std::vector<DetalleError>& errores) {
  for (JsonPairConst par : cuerpo) {
    const char* nombre = par.key().c_str();
    if (std::strcmp(nombre, CAMPO_SONDA) != 0 && std::strcmp(nombre, CAMPO_PUNTO) != 0 &&
        std::strcmp(nombre, CAMPO_VALOR) != 0) {
      errores.push_back({nombre, "campo desconocido"});
    }
  }
  const char* sonda = cuerpo[CAMPO_SONDA].as<const char*>();
  const bool es_ph = sonda != nullptr && std::strcmp(sonda, "ph") == 0;
  if (!es_ph && (sonda == nullptr || std::strcmp(sonda, "ec") != 0)) {
    errores.push_back({CAMPO_SONDA, "debe ser ph o ec"});
    return false;
  }
  peticion.sonda = es_ph ? MagnitudAgua::Ph : MagnitudAgua::Ec;

  const char* punto = cuerpo[CAMPO_PUNTO].as<const char*>();
  bool conocido = false;
  constexpr PuntoAgua DE_PH[] = {PuntoAgua::Medio, PuntoAgua::Bajo, PuntoAgua::Alto,
                                 PuntoAgua::Borrar};
  constexpr PuntoAgua DE_EC[] = {PuntoAgua::Seco, PuntoAgua::Patron, PuntoAgua::Borrar};
  const PuntoAgua* admitidos = es_ph ? DE_PH : DE_EC;
  const int cuantos = es_ph ? 4 : 3;
  for (int i = 0; punto != nullptr && i < cuantos; i++) {
    if (std::strcmp(punto, id_punto_agua(admitidos[i])) != 0) continue;
    peticion.punto = admitidos[i];
    conocido = true;
  }
  if (!conocido) {
    errores.push_back({CAMPO_PUNTO, es_ph ? "debe ser medio, bajo, alto o borrar"
                                          : "debe ser seco, patron o borrar"});
    return false;
  }

  JsonVariantConst valor = cuerpo[CAMPO_VALOR];
  const RangoPunto* rango = rango_de(peticion.punto);
  if (rango == nullptr) {
    if (!valor.isUnbound()) errores.push_back({CAMPO_VALOR, "ese punto no lleva valor"});
  } else if (valor.isUnbound() && rango->de_fabrica > 0) {
    peticion.valor = rango->de_fabrica;
  } else if (valor.isUnbound()) {
    errores.push_back({CAMPO_VALOR, "falta"});
  } else {
    const double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
    if (!std::isfinite(numero)) {
      errores.push_back({CAMPO_VALOR, "debe ser un número"});
    } else if (numero < rango->minimo || numero > rango->maximo) {
      errores.push_back({CAMPO_VALOR, rango->motivo});
    } else {
      peticion.valor = numero;
    }
  }
  return errores.empty();
}

bool SondaAgua::compensacion_c(double& temperatura_c) const {
  if (!compensada_) return false;
  temperatura_c = compensada_c_;
  return true;
}

bool SondaAgua::puntos(int& puntos) const {
  if (!hay_puntos_) return false;
  puntos = puntos_;
  return true;
}

bool SondaAgua::calibrar(const PeticionCalibracionAgua& peticion, uint32_t ahora_s) {
  if (!instalada_ || hay_calibracion_ || !seguimiento_.ok(ahora_s)) return false;
  calibracion_ = peticion;
  hay_calibracion_ = true;
  intento_ = 0;
  return true;
}

bool SondaAgua::enviar(BusI2c& bus, const OrdenAgua& orden, Paso paso, uint32_t ahora_ms) {
  if (!bus.escribir(direccion(), reinterpret_cast<const uint8_t*>(orden.texto.data()),
                    orden.texto.size())) {
    return false;
  }
  paso_ = paso;
  desde_ms_ = ahora_ms;
  espera_ms_ = orden.espera_ms;
  ocupada_ = 0;
  return true;
}

void SondaAgua::reposar(uint32_t espera_ms, uint32_t ahora_ms) {
  paso_ = Paso::Reposo;
  desde_ms_ = ahora_ms;
  espera_ms_ = espera_ms;
}

void SondaAgua::fallar(CodigoFallo codigo, uint32_t ahora_ms, uint32_t ahora_s) {
  reposar(instalada_ ? agua::REINTENTO_MS : agua::BUSCAR_MS, ahora_ms);
  if (!instalada_) return;
  seguimiento_.fallo(ahora_s, codigo);
  if (hay_calibracion_) {
    hay_calibracion_ = false;
    ultimo_punto_ = calibracion_.punto;
    resultado_ = ResultadoCalibracionAgua::SinRespuesta;
  }
}

void SondaAgua::terminar_calibracion(ResultadoCalibracionAgua resultado, uint32_t ahora_ms) {
  hay_calibracion_ = false;
  ultimo_punto_ = calibracion_.punto;
  resultado_ = resultado;
  // La lectura de antes es de otra calibración: se mide ya, y luego se pregunta por los puntos.
  hay_puntos_ = false;
  reposar(0, ahora_ms);
}

void SondaAgua::atender(BusI2c& bus, bool bus_bien, bool hay_temperatura, double temperatura_c,
                        uint32_t ahora_ms, uint32_t ahora_s) {
  if (!bus_bien) {
    // La última lectura caduca sola, y una calibración pedida no se queda esperando.
    if (hay_calibracion_) fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
    paso_ = Paso::Reposo;
    return;
  }
  if (paso_ == Paso::Reposo) {
    // Resta sin signo: aguanta el desbordamiento de millis() a los 49 días.
    if (!hay_calibracion_ && ahora_ms - desde_ms_ < espera_ms_) return;
    bool enviada;
    if (!instalada_) {
      enviada = enviar(bus, protocolo_->identificar(), Paso::Identificar, ahora_ms);
    } else if (hay_calibracion_) {
      // El valor de una solución es el de 25 °C, y la sonda de temperatura no está en ella.
      enviada = enviar(bus, protocolo_->compensar(agua::REFERENCIA_C), Paso::CompensarCal, ahora_ms);
    } else {
      compensa_ = hay_temperatura && temperatura_c >= agua::AGUA_MINIMA_C &&
                  temperatura_c <= agua::AGUA_MAXIMA_C;
      // Sin temperatura se manda la de referencia: la placa se queda con la última que se le dijo.
      compensa_c_ = compensa_ ? std::round(temperatura_c * 100.0) / 100.0 : agua::REFERENCIA_C;
      enviada = enviar(bus, protocolo_->compensar(compensa_c_), Paso::Compensar, ahora_ms);
    }
    if (!enviada) fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
    return;
  }
  if (ahora_ms - desde_ms_ < espera_ms_) return;

  uint8_t datos[agua::RESPUESTA_MAXIMA];
  if (!bus.leer(direccion(), datos, sizeof(datos))) {
    fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
    return;
  }
  std::string texto;
  const RespuestaAgua respuesta = protocolo_->interpretar(datos, sizeof(datos), texto);
  if (respuesta == RespuestaAgua::Ocupada && ocupada_ < agua::OCUPADA_VECES) {
    ocupada_++;
    desde_ms_ = ahora_ms;
    espera_ms_ = agua::OCUPADA_MS;
    return;
  }
  recogida(bus, respuesta, texto, ahora_ms, ahora_s);
}

void SondaAgua::recogida(BusI2c& bus, RespuestaAgua respuesta, const std::string& texto,
                         uint32_t ahora_ms, uint32_t ahora_s) {
  const bool bien = respuesta == RespuestaAgua::Bien;
  bool enviada = true;
  switch (paso_) {
    case Paso::Reposo:
      return;
    case Paso::Identificar:
      if (!bien || !protocolo_->es(sonda_, texto)) {
        reposar(agua::BUSCAR_MS, ahora_ms);  // hay alguien en esa dirección, pero no es esto
        return;
      }
      instalada_ = true;
      seguimiento_ = SeguimientoSensor(ahora_s, agua::EDAD_MAXIMA_AGUA_S);
      reposar(0, ahora_ms);
      return;
    case Paso::Compensar:
      if (!bien) return fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
      enviada = enviar(bus, protocolo_->medir(), Paso::Medir, ahora_ms);
      break;
    case Paso::Medir: {
      if (!bien) return fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
      double leido = 0;
      if (!protocolo_->valor(sonda_, texto, leido)) {
        return fallar(CodigoFallo::FueraDeRango, ahora_ms, ahora_s);
      }
      valor_ = leido;
      compensada_ = compensa_;
      compensada_c_ = compensa_c_;
      seguimiento_.lectura_valida(ahora_s);
      // La medida ya está: que falle la pregunta de la calibración no es un fallo de la sonda.
      if (!enviar(bus, protocolo_->consultar_calibracion(), Paso::Consultar, ahora_ms)) {
        reposar(agua::PERIODO_MS, ahora_ms);
      }
      return;
    }
    case Paso::Consultar: {
      int leidos = 0;
      if (bien && protocolo_->puntos(texto, leidos)) {
        puntos_ = leidos;
        hay_puntos_ = true;
      }
      reposar(agua::PERIODO_MS, ahora_ms);
      return;
    }
    case Paso::CompensarCal:
    case Paso::Calibrar: {
      if (paso_ == Paso::Calibrar) {
        if (bien) return terminar_calibracion(ResultadoCalibracionAgua::Hecha, ahora_ms);
        if (respuesta != RespuestaAgua::Rechazada) {
          return fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
        }
        intento_++;
      } else if (!bien) {
        return fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
      }
      const OrdenAgua orden = protocolo_->calibrar(calibracion_, intento_);
      if (orden.texto.empty()) {
        return terminar_calibracion(ResultadoCalibracionAgua::Rechazada, ahora_ms);
      }
      enviada = enviar(bus, orden, Paso::Calibrar, ahora_ms);
      break;
    }
  }
  if (!enviada) fallar(CodigoFallo::SinRespuesta, ahora_ms, ahora_s);
}

FotoAgua foto_agua(const SondaAgua& sonda) {
  FotoAgua foto;
  foto.instalada = sonda.instalada();
  foto.direccion = sonda.direccion();
  foto.seguimiento = sonda.seguimiento();
  foto.valor = sonda.valor();
  foto.compensada = sonda.compensacion_c(foto.compensacion_c);
  foto.hay_puntos = sonda.puntos(foto.puntos);
  foto.calibrando = sonda.calibrando();
  foto.resultado = sonda.ultimo_resultado();
  foto.punto = sonda.ultimo_punto();
  return foto;
}

void calibracion_agua_a_json(const FotoAgua fotos[SONDAS_AGUA], JsonObject destino) {
  for (int i = 0; i < SONDAS_AGUA; i++) {
    const FotoAgua& foto = fotos[i];
    if (!foto.instalada) {
      destino[IDS_SONDAS_AGUA[i]] = nullptr;
      continue;
    }
    JsonObject sonda = destino[IDS_SONDAS_AGUA[i]].to<JsonObject>();
    if (foto.hay_puntos) {
      sonda["puntos"] = foto.puntos;
    } else {
      sonda["puntos"] = nullptr;
    }
    sonda["en_curso"] = foto.calibrando;
    const char* resultado = id_resultado(foto.resultado);
    if (resultado == nullptr) {
      sonda["ultima"] = nullptr;
    } else {
      JsonObject ultima = sonda["ultima"].to<JsonObject>();
      ultima["punto"] = id_punto_agua(foto.punto);
      ultima["resultado"] = resultado;
    }
  }
}

}  // namespace setops
