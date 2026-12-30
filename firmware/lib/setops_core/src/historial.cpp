#include "historial.h"

#include <cmath>
#include <cstdio>
#include <initializer_list>

namespace setops {

namespace {

constexpr int16_t SIN_TEMPERATURA = INT16_MIN;
constexpr uint16_t SIN_HUMEDAD = UINT16_MAX;
constexpr uint16_t SIN_CO2 = UINT16_MAX;
constexpr uint64_t MINUTO_MS = PERIODO_HISTORIAL_S * 1000ULL;

long acotar(double valor, long minimo, long maximo) {
  if (valor < minimo) return minimo;
  if (valor > maximo) return maximo;
  return std::lround(valor);
}

uint8_t a_pct(double fraccion) {
  if (!std::isfinite(fraccion)) return 0;
  return static_cast<uint8_t>(acotar(fraccion * 100.0, 0, 100));
}

// Un número guardado en centésimas, con los decimales justos: 2150 es `21.5`, -5 es `-0.05`.
void anadir_centesimas(std::string& texto, long centesimas) {
  if (centesimas < 0) {
    texto += '-';
    centesimas = -centesimas;
  }
  char numero[24];
  long decimales = centesimas % 100;
  if (decimales == 0) {
    std::snprintf(numero, sizeof(numero), "%ld", centesimas / 100);
  } else if (decimales % 10 == 0) {
    std::snprintf(numero, sizeof(numero), "%ld.%ld", centesimas / 100, decimales / 10);
  } else {
    std::snprintf(numero, sizeof(numero), "%ld.%02ld", centesimas / 100, decimales);
  }
  texto += numero;
}

void anadir_entero(std::string& texto, unsigned long valor) {
  char numero[24];
  std::snprintf(numero, sizeof(numero), "%lu", valor);
  texto += numero;
}

}  // namespace

void Historial::anadir(const MuestraHistorial& muestra) {
  if (cuantas_ > 0 && muestra.uptime_s <= en(cuantas_ - 1).uptime_s) return;

  Empaquetada e;
  e.uptime_s = muestra.uptime_s;
  e.temperatura_decimas =
      muestra.hay_temperatura && std::isfinite(muestra.temperatura_c)
          ? static_cast<int16_t>(acotar(muestra.temperatura_c * 10.0, -INT16_MAX, INT16_MAX))
          : SIN_TEMPERATURA;
  e.humedad_decimas = muestra.hay_humedad && std::isfinite(muestra.humedad_pct)
                          ? static_cast<uint16_t>(acotar(muestra.humedad_pct * 10.0, 0, 1000))
                          : SIN_HUMEDAD;
  e.co2_ppm = muestra.hay_co2 ? static_cast<uint16_t>(acotar(muestra.co2_ppm, 0, UINT16_MAX - 1))
                              : SIN_CO2;
  const bool hay_2 = muestra.hay_clima_2 && std::isfinite(muestra.temperatura_2_c) &&
                     std::isfinite(muestra.humedad_2_pct);
  e.temperatura_2_decimas =
      hay_2 ? static_cast<int16_t>(acotar(muestra.temperatura_2_c * 10.0, -INT16_MAX, INT16_MAX))
            : SIN_TEMPERATURA;
  e.humedad_2_decimas =
      hay_2 ? static_cast<uint16_t>(acotar(muestra.humedad_2_pct * 10.0, 0, 1000)) : SIN_HUMEDAD;
  e.encendido_pct[0] = a_pct(muestra.atomizador_a);
  e.encendido_pct[1] = a_pct(muestra.atomizador_b);
  e.encendido_pct[2] = a_pct(muestra.ventilador);
  e.encendido_pct[3] = a_pct(muestra.calentador);
  for (int i = 0; i < MAX_EXTRAS; i++) e.encendido_pct[SALIDAS_FIJAS + i] = a_pct(muestra.extras[i]);

  if (cuantas_ < CAPACIDAD_HISTORIAL) {
    datos_[(inicio_ + cuantas_) % CAPACIDAD_HISTORIAL] = e;
    cuantas_++;
  } else {
    datos_[inicio_] = e;
    inicio_ = (inicio_ + 1) % CAPACIDAD_HISTORIAL;
  }
}

MuestraHistorial Historial::muestra(size_t i) const {
  const Empaquetada& e = en(i);
  MuestraHistorial m;
  m.uptime_s = e.uptime_s;
  m.hay_temperatura = e.temperatura_decimas != SIN_TEMPERATURA;
  if (m.hay_temperatura) m.temperatura_c = e.temperatura_decimas / 10.0;
  m.hay_humedad = e.humedad_decimas != SIN_HUMEDAD;
  if (m.hay_humedad) m.humedad_pct = e.humedad_decimas / 10.0;
  m.hay_co2 = e.co2_ppm != SIN_CO2;
  if (m.hay_co2) m.co2_ppm = e.co2_ppm;
  m.hay_clima_2 =
      e.temperatura_2_decimas != SIN_TEMPERATURA && e.humedad_2_decimas != SIN_HUMEDAD;
  if (m.hay_clima_2) {
    m.temperatura_2_c = e.temperatura_2_decimas / 10.0;
    m.humedad_2_pct = e.humedad_2_decimas / 10.0;
  }
  m.atomizador_a = e.encendido_pct[0] / 100.0;
  m.atomizador_b = e.encendido_pct[1] / 100.0;
  m.ventilador = e.encendido_pct[2] / 100.0;
  m.calentador = e.encendido_pct[3] / 100.0;
  for (int i = 0; i < MAX_EXTRAS; i++) m.extras[i] = e.encendido_pct[SALIDAS_FIJAS + i] / 100.0;
  return m;
}

size_t Historial::primera_desde(uint32_t desde_s) const {
  // Búsqueda binaria: el búfer va en orden de `uptime_s`.
  size_t bajo = 0;
  size_t alto = cuantas_;
  while (bajo < alto) {
    size_t medio = bajo + (alto - bajo) / 2;
    if (en(medio).uptime_s < desde_s) {
      bajo = medio + 1;
    } else {
      alto = medio;
    }
  }
  return bajo;
}

std::string serializar_historial(const Historial& historial, uint32_t uptime_s, uint32_t desde_s,
                                 size_t limite, const std::vector<std::string>& extras,
                                 bool con_clima_2) {
  if (limite > LIMITE_HISTORIAL) limite = LIMITE_HISTORIAL;
  const size_t columnas_extra = extras.size() < static_cast<size_t>(MAX_EXTRAS)
                                    ? extras.size()
                                    : static_cast<size_t>(MAX_EXTRAS);
  size_t primera = historial.primera_desde(desde_s);
  size_t ultima = primera + limite;
  if (ultima > historial.tamano()) ultima = historial.tamano();

  std::string texto;
  texto.reserve(256 + (ultima - primera) * FILA_HISTORIAL_MAXIMA);
  texto += "{\"uptime_s\":";
  anadir_entero(texto, uptime_s);
  texto += ",\"periodo_s\":";
  anadir_entero(texto, PERIODO_HISTORIAL_S);
  texto += ",\"campos\":[\"uptime_s\",\"temperatura_c\",\"humedad_pct\",\"co2_ppm\","
           "\"atomizador_a\",\"atomizador_b\",\"ventilador\",\"calentador\"";
  for (size_t i = 0; i < columnas_extra; i++) {
    // Los ids ya son `[a-z][a-z0-9_]*` (composicion.h): no hay nada que escapar.
    texto += ",\"";
    texto += extras[i];
    texto += '"';
  }
  if (con_clima_2) texto += ",\"clima_2_temperatura_c\",\"clima_2_humedad_pct\"";
  texto += "],\"muestras\":[";
  for (size_t i = primera; i < ultima; i++) {
    MuestraHistorial m = historial.muestra(i);
    if (i > primera) texto += ',';
    texto += '[';
    anadir_entero(texto, m.uptime_s);
    texto += ',';
    if (m.hay_temperatura) {
      anadir_centesimas(texto, std::lround(m.temperatura_c * 100.0));
    } else {
      texto += "null";
    }
    texto += ',';
    if (m.hay_humedad) {
      anadir_centesimas(texto, std::lround(m.humedad_pct * 100.0));
    } else {
      texto += "null";
    }
    texto += ',';
    if (m.hay_co2) {
      anadir_entero(texto, static_cast<unsigned long>(m.co2_ppm));
    } else {
      texto += "null";
    }
    for (double fraccion : {m.atomizador_a, m.atomizador_b, m.ventilador, m.calentador}) {
      texto += ',';
      anadir_centesimas(texto, std::lround(fraccion * 100.0));
    }
    for (size_t j = 0; j < columnas_extra; j++) {
      texto += ',';
      anadir_centesimas(texto, std::lround(m.extras[j] * 100.0));
    }
    if (con_clima_2) {
      if (m.hay_clima_2) {
        texto += ',';
        anadir_centesimas(texto, std::lround(m.temperatura_2_c * 100.0));
        texto += ',';
        anadir_centesimas(texto, std::lround(m.humedad_2_pct * 100.0));
      } else {
        texto += ",null,null";
      }
    }
    texto += ']';
  }
  texto += "],\"siguiente_s\":";
  if (ultima < historial.tamano()) {
    anadir_entero(texto, historial.muestra(ultima).uptime_s);
  } else {
    texto += "null";
  }
  texto += '}';
  return texto;
}

void MinutoHistorial::sumar_encendido(uint64_t milisegundos) {
  uint32_t ms = static_cast<uint32_t>(milisegundos);
  observado_ms_ += ms;
  if (anterior_.atomizador_a) encendido_ms_[0] += ms;
  if (anterior_.atomizador_b) encendido_ms_[1] += ms;
  if (anterior_.ventilador) encendido_ms_[2] += ms;
  if (anterior_.calentador) encendido_ms_[3] += ms;
  for (int i = 0; i < MAX_EXTRAS; i++) {
    if (anterior_.extras[i]) encendido_ms_[SALIDAS_FIJAS + i] += ms;
  }
}

void MinutoHistorial::empezar(uint64_t minuto) {
  minuto_ = minuto;
  observado_ms_ = 0;
  for (uint32_t& ms : encendido_ms_) ms = 0;
  suma_temperatura_ = 0;
  suma_humedad_ = 0;
  lecturas_sht45_ = 0;
  suma_co2_ = 0;
  lecturas_scd40_ = 0;
  suma_temperatura_2_ = 0;
  suma_humedad_2_ = 0;
  lecturas_clima_2_ = 0;
}

bool MinutoHistorial::observar(uint64_t ahora_ms, const ObservacionHistorial& observacion,
                               MuestraHistorial& cerrada) {
  bool hay_muestra = false;
  uint64_t minuto = ahora_ms / MINUTO_MS;
  if (!hay_) {
    hay_ = true;
    empezar(minuto);
  } else if (ahora_ms >= anterior_ms_) {
    if (minuto == minuto_) {
      sumar_encendido(ahora_ms - anterior_ms_);
    } else {
      // El tramo hasta el final del minuto en curso es suyo; el resto, del que empieza
      // (si el lazo estuvo parado varios minutos, solo lo que va del último).
      uint64_t fin_ms = (minuto_ + 1) * MINUTO_MS;
      sumar_encendido(fin_ms - anterior_ms_);

      cerrada = MuestraHistorial();
      cerrada.uptime_s = static_cast<uint32_t>(fin_ms / 1000ULL);
      cerrada.hay_temperatura = lecturas_sht45_ > 0;
      cerrada.hay_humedad = lecturas_sht45_ > 0;
      if (lecturas_sht45_ > 0) {
        cerrada.temperatura_c = suma_temperatura_ / lecturas_sht45_;
        cerrada.humedad_pct = suma_humedad_ / lecturas_sht45_;
      }
      cerrada.hay_co2 = lecturas_scd40_ > 0;
      if (lecturas_scd40_ > 0) {
        cerrada.co2_ppm = static_cast<int>(std::lround(suma_co2_ / lecturas_scd40_));
      }
      cerrada.hay_clima_2 = lecturas_clima_2_ > 0;
      if (lecturas_clima_2_ > 0) {
        cerrada.temperatura_2_c = suma_temperatura_2_ / lecturas_clima_2_;
        cerrada.humedad_2_pct = suma_humedad_2_ / lecturas_clima_2_;
      }
      if (observado_ms_ > 0) {
        double total = observado_ms_;
        cerrada.atomizador_a = encendido_ms_[0] / total;
        cerrada.atomizador_b = encendido_ms_[1] / total;
        cerrada.ventilador = encendido_ms_[2] / total;
        cerrada.calentador = encendido_ms_[3] / total;
        for (int i = 0; i < MAX_EXTRAS; i++) {
          cerrada.extras[i] = encendido_ms_[SALIDAS_FIJAS + i] / total;
        }
      }
      hay_muestra = true;

      empezar(minuto);
      sumar_encendido(ahora_ms - minuto * MINUTO_MS);
    }
  }

  anterior_ms_ = ahora_ms;
  anterior_ = observacion;
  if (observacion.sht45_ok && std::isfinite(observacion.temperatura_c) &&
      std::isfinite(observacion.humedad_pct)) {
    suma_temperatura_ += observacion.temperatura_c;
    suma_humedad_ += observacion.humedad_pct;
    lecturas_sht45_++;
  }
  if (observacion.scd40_ok) {
    suma_co2_ += observacion.co2_ppm;
    lecturas_scd40_++;
  }
  if (observacion.clima_2_ok && std::isfinite(observacion.temperatura_2_c) &&
      std::isfinite(observacion.humedad_2_pct)) {
    suma_temperatura_2_ += observacion.temperatura_2_c;
    suma_humedad_2_ += observacion.humedad_2_pct;
    lecturas_clima_2_++;
  }
  return hay_muestra;
}

}  // namespace setops
