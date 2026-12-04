#include "arranques.h"

#include <ArduinoJson.h>

namespace setops {

namespace {

// Texto en la NVS: "1;<arranques>;<n>,<motivo>,<duracion_s o ->;..." del más viejo al más
// nuevo. El 1 del principio es la versión del formato: otra cosa no se lee.
constexpr const char* VERSION_TEXTO = "1";

// Lee un entero sin signo de 32 bits en [inicio, fin). false si no son solo cifras o no cabe.
bool leer_entero(const std::string& texto, size_t inicio, size_t fin, uint32_t& valor) {
  if (inicio >= fin || fin - inicio > 10) return false;
  uint64_t numero = 0;
  for (size_t i = inicio; i < fin; i++) {
    char c = texto[i];
    if (c < '0' || c > '9') return false;
    numero = numero * 10 + static_cast<uint64_t>(c - '0');
  }
  if (numero > UINT32_MAX) return false;
  valor = static_cast<uint32_t>(numero);
  return true;
}

bool motivo_valido(const std::string& motivo) {
  if (motivo.empty() || motivo.size() > RegistroArranques::MOTIVO_MAXIMO) return false;
  for (char c : motivo) {
    if ((c < 'a' || c > 'z') && c != '_') return false;
  }
  return true;
}

// Un arranque: "<n>,<motivo>,<duracion_s o ->".
bool leer_arranque(const std::string& texto, size_t inicio, size_t fin, Arranque& arranque) {
  size_t coma1 = texto.find(',', inicio);
  if (coma1 == std::string::npos || coma1 >= fin) return false;
  size_t coma2 = texto.find(',', coma1 + 1);
  if (coma2 == std::string::npos || coma2 >= fin) return false;
  if (!leer_entero(texto, inicio, coma1, arranque.n) || arranque.n == 0) return false;
  arranque.motivo = texto.substr(coma1 + 1, coma2 - coma1 - 1);
  if (!motivo_valido(arranque.motivo)) return false;
  if (fin - coma2 - 1 == 1 && texto[coma2 + 1] == '-') {
    arranque.cerrado = false;
    arranque.duracion_s = 0;
    return true;
  }
  arranque.cerrado = true;
  return leer_entero(texto, coma2 + 1, fin, arranque.duracion_s);
}

}  // namespace

void RegistroArranques::vaciar() {
  arranques_ = 0;
  inicio_ = 0;
  cantidad_ = 0;
  for (Arranque& arranque : lista_) arranque = Arranque();
}

void RegistroArranques::anadir(const Arranque& arranque) {
  if (cantidad_ < CAPACIDAD) {
    lista_[(inicio_ + cantidad_) % CAPACIDAD] = arranque;
    cantidad_++;
  } else {
    lista_[inicio_] = arranque;
    inicio_ = (inicio_ + 1) % CAPACIDAD;
  }
}

bool RegistroArranques::cargar(const char* texto_c) {
  vaciar();
  if (texto_c == nullptr) return false;
  const std::string texto = texto_c;
  size_t separador = texto.find(';');
  if (separador == std::string::npos || texto.substr(0, separador) != VERSION_TEXTO) return false;

  size_t inicio = separador + 1;
  separador = texto.find(';', inicio);
  size_t fin = separador == std::string::npos ? texto.size() : separador;
  uint32_t arranques = 0;
  if (!leer_entero(texto, inicio, fin, arranques)) return false;

  RegistroArranques leido;
  leido.arranques_ = arranques;
  uint32_t anterior = 0;
  while (separador != std::string::npos) {
    inicio = separador + 1;
    separador = texto.find(';', inicio);
    fin = separador == std::string::npos ? texto.size() : separador;
    Arranque arranque;
    // Más de 16, números que no suben o por encima del contador: no es un texto nuestro.
    if (leido.cantidad_ >= CAPACIDAD || !leer_arranque(texto, inicio, fin, arranque) ||
        arranque.n <= anterior || arranque.n > arranques) {
      return false;
    }
    anterior = arranque.n;
    leido.anadir(arranque);
  }
  // El último guardado es siempre el del contador; sin ninguno, el contador es cero.
  if (leido.cantidad_ == 0 ? arranques != 0 : anterior != arranques) return false;
  *this = leido;
  return true;
}

std::string RegistroArranques::serializar() const {
  std::string texto = VERSION_TEXTO;
  texto += ';';
  texto += std::to_string(arranques_);
  for (size_t i = 0; i < cantidad_; i++) {
    const Arranque& a = arranque(i);
    texto += ';';
    texto += std::to_string(a.n);
    texto += ',';
    texto += a.motivo;
    texto += ',';
    texto += a.cerrado ? std::to_string(a.duracion_s) : std::string("-");
  }
  return texto;
}

void RegistroArranques::arrancar(const char* motivo, bool hay_duracion,
                                 uint32_t duracion_anterior_s) {
  if (cantidad_ > 0 && hay_duracion) {
    Arranque& ultimo = lista_[(inicio_ + cantidad_ - 1) % CAPACIDAD];
    if (!ultimo.cerrado) {
      ultimo.cerrado = true;
      ultimo.duracion_s = duracion_anterior_s;
    }
  }
  // El contador no da la vuelta: con 4 000 millones de arranques, se queda ahí.
  if (arranques_ < UINT32_MAX) arranques_++;
  Arranque nuevo;
  nuevo.n = arranques_;
  nuevo.motivo = motivo != nullptr ? motivo : "";
  if (!motivo_valido(nuevo.motivo)) nuevo.motivo = "otro";
  // Si el contador ya no sube, el último se sustituye en vez de repetir su número.
  if (cantidad_ > 0 && arranque(cantidad_ - 1).n == nuevo.n) {
    lista_[(inicio_ + cantidad_ - 1) % CAPACIDAD] = nuevo;
  } else {
    anadir(nuevo);
  }
}

std::string serializar_registro(const RegistroArranques& registro) {
  JsonDocument documento;
  documento["arranques"] = registro.arranques();
  JsonArray lista = documento["reinicios"].to<JsonArray>();
  for (size_t i = 0; i < registro.cantidad(); i++) {
    const Arranque& a = registro.arranque(i);
    JsonObject objeto = lista.add<JsonObject>();
    objeto["n"] = a.n;
    objeto["motivo"] = a.motivo;
    if (a.cerrado) {
      objeto["duracion_s"] = a.duracion_s;
    } else {
      objeto["duracion_s"] = nullptr;
    }
  }
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

}  // namespace setops
