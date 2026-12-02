#include "nombre.h"

#include <cstdio>

namespace setops {

bool nombre_valido(const std::string& nombre) {
  if (nombre.empty() || nombre.size() > 24) return false;
  if (nombre.front() == '-' || nombre.back() == '-') return false;
  for (char c : nombre) {
    bool vale = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-';
    if (!vale) return false;
  }
  return true;
}

std::string normalizar_nombre(const std::string& nombre) {
  size_t inicio = 0;
  size_t fin = nombre.size();
  auto es_espacio = [](char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; };
  while (inicio < fin && es_espacio(nombre[inicio])) inicio++;
  while (fin > inicio && es_espacio(nombre[fin - 1])) fin--;
  std::string resultado = nombre.substr(inicio, fin - inicio);
  for (char& c : resultado) {
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  }
  return resultado;
}

std::string nombre_por_defecto(const uint8_t mac[6]) {
  char texto[5];
  std::snprintf(texto, sizeof(texto), "%02x%02x", mac[4], mac[5]);
  return texto;
}

std::string formatear_mac(const uint8_t mac[6]) {
  char texto[18];
  std::snprintf(texto, sizeof(texto), "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2],
                mac[3], mac[4], mac[5]);
  return texto;
}

std::string escapar_html(const std::string& texto) {
  std::string resultado;
  resultado.reserve(texto.size());
  for (char c : texto) {
    switch (c) {
      case '&': resultado += "&amp;"; break;
      case '<': resultado += "&lt;"; break;
      case '>': resultado += "&gt;"; break;
      case '"': resultado += "&quot;"; break;
      case '\'': resultado += "&#39;"; break;
      default: resultado += c;
    }
  }
  return resultado;
}

}  // namespace setops
