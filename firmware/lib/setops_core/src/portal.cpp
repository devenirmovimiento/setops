#include "portal.h"

#include "nombre.h"
#include "ota.h"
#include "polaridad.h"

namespace setops {

namespace {

// Como String::trim() de Arduino: quita los espacios de los extremos.
std::string recortar(const std::string& texto) {
  auto es_espacio = [](char c) {
    return c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '\v' || c == '\f';
  };
  size_t inicio = 0;
  size_t fin = texto.size();
  while (inicio < fin && es_espacio(texto[inicio])) inicio++;
  while (fin > inicio && es_espacio(texto[fin - 1])) fin--;
  return texto.substr(inicio, fin - inicio);
}

CambiosPortal error(const char* mensaje) {
  CambiosPortal cambios;
  cambios.valido = false;
  cambios.error = mensaje;
  return cambios;
}

}  // namespace

bool portal_toca_la_clave_ota(const FormularioPortal& formulario, const EstadoPortal& estado) {
  return formulario.quitar_ota || !formulario.clave_ota.empty() ||
         formulario.api_protegida != estado.api_protegida;
}

bool portal_cambia_la_polaridad(const FormularioPortal& formulario, const EstadoPortal& estado) {
  return formulario.salidas_activas_bajo != estado.salidas_activas_bajo;
}

CambiosPortal validar_portal(const FormularioPortal& formulario, const EstadoPortal& estado) {
  std::string nombre = normalizar_nombre(formulario.nombre);
  std::string ssid = recortar(formulario.ssid);
  const std::string& clave = formulario.clave;

  if (!nombre_valido(nombre)) {
    return error("El nombre debe tener de 1 a 24 letras minúsculas, números o guiones, sin "
                 "guion al principio ni al final.");
  }
  if (ssid.empty() || ssid.size() > 32) {
    return error("Escribe el nombre de la red WiFi (32 caracteres como mucho).");
  }
  if (!clave.empty() && (clave.size() < 8 || clave.size() > 63)) {
    return error("La contraseña de la WiFi debe tener entre 8 y 63 caracteres.");
  }

  // Con una contraseña vigente, quien esté cerca del portal (que se abre solo y puede
  // ser una red abierta) no puede cambiarla, quitarla ni tocar el token sin saberla.
  // Cuenta también la de secrets.h: la de la NVS manda sobre ella, así que guardar otra
  // sin pedirla dejaría subir cualquier firmware. Lo mismo con la polaridad de las
  // salidas: invertida, deja una carga encendida.
  bool clave_guardada = !estado.clave_ota.empty();
  const std::string& clave_vigente = clave_guardada ? estado.clave_ota : estado.clave_ota_fija;
  if (!polaridad_valida(formulario.salidas_activas_bajo)) {
    return error("La polaridad de las salidas no vale. No se ha guardado nada.");
  }
  if (!clave_vigente.empty() && (portal_toca_la_clave_ota(formulario, estado) ||
                         portal_cambia_la_polaridad(formulario, estado))) {
    if (formulario.clave_ota_actual.empty()) {
      return error("Para cambiar o quitar la contraseña de actualización, la casilla del "
                   "token o la polaridad de una salida, escribe la contraseña de "
                   "actualización actual. No se ha guardado nada.");
    }
    if (!iguales_tiempo_constante(clave_vigente, formulario.clave_ota_actual)) {
      return error("La contraseña de actualización actual no es correcta. No se ha "
                   "guardado nada.");
    }
  }

  if (!formulario.quitar_ota && !formulario.clave_ota.empty() &&
      !clave_ota_valida(formulario.clave_ota)) {
    return error("La contraseña de actualización debe tener de 8 a 64 caracteres, sin "
                 "espacios ni tildes.");
  }

  // El token de la API es la contraseña de actualización: sin una no hay qué pedir, y
  // decir que sí dejaría la API abierta creyendo que está protegida. La de secrets.h
  // cuenta solo si no hay ninguna en la NVS (el portal no la quita).
  bool clave_fija = !estado.clave_ota_fija.empty() && !clave_guardada;
  bool habra_clave_ota =
      clave_fija ||
      (!formulario.quitar_ota && (!formulario.clave_ota.empty() || clave_guardada));
  if (formulario.api_protegida && !habra_clave_ota) {
    return error("Para proteger los cambios hace falta una contraseña de actualización: "
                 "escríbela o desmarca esa casilla.");
  }

  CambiosPortal cambios;
  cambios.valido = true;
  cambios.nombre = nombre;
  cambios.calentador = formulario.calentador;
  cambios.fuera_de_servicio = formulario.fuera_de_servicio;
  // Misma red y sin contraseña nueva: se conserva la guardada.
  cambios.guardar_wifi = !(ssid == estado.ssid && clave.empty());
  cambios.ssid = ssid;
  cambios.clave = clave;
  if (formulario.quitar_ota) {
    cambios.clave_ota = CambioClaveOta::borrar;
  } else if (!formulario.clave_ota.empty()) {
    cambios.clave_ota = CambioClaveOta::guardar;
    cambios.clave_ota_nueva = formulario.clave_ota;
  }
  cambios.api_protegida = formulario.api_protegida;
  cambios.salidas_activas_bajo = formulario.salidas_activas_bajo;
  return cambios;
}

}  // namespace setops
