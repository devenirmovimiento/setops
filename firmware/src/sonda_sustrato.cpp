#include "sonda_sustrato.h"

#include <DallasTemperature.h>
#include <OneWire.h>

#include "config.h"

namespace sonda_sustrato {

namespace {

// Sin pin hasta iniciar(): el de la composición del arranque.
OneWire bus;
bool hay_pin = false;
DallasTemperature sondas(&bus);
setops::SondaSustrato estado;
// Dirección de la sonda encontrada en el bus. Se busca al pedir la primera medida y cada
// vez que deja de contestar: así vale cambiar la sonda por otra sin reiniciar la placa.
DeviceAddress direccion = {0};
bool hay_direccion = false;
bool bus_iniciado = false;

void pedir() {
  if (!hay_pin) return;
  if (!bus_iniciado) {
    sondas.begin();
    // Sin esto, pedir una medida esperaría aquí los 750 ms de la conversión.
    sondas.setWaitForConversion(false);
    bus_iniciado = true;
  }
  if (!hay_direccion) hay_direccion = sondas.getAddress(direccion, 0);
  if (hay_direccion) sondas.requestTemperaturesByAddress(direccion);
}

double leer() {
  if (!hay_direccion) return setops::sustrato::DESCONECTADA_C;
  double valor = sondas.getTempC(direccion);
  // −127 °C es «no contesta» (o un CRC que no cuadra): la siguiente vez se vuelve a buscar.
  if (valor <= setops::sustrato::DESCONECTADA_C) hay_direccion = false;
  return valor;
}

}  // namespace

void iniciar(int pin) {
  bus.begin(static_cast<uint8_t>(pin));
  hay_pin = true;
}

void atender(bool instalada, uint32_t ahora_ms, uint32_t ahora_s) {
  switch (estado.atender(instalada, ahora_ms, ahora_s)) {
    case setops::AccionSustrato::Pedir:
      pedir();
      break;
    case setops::AccionSustrato::Leer:
      estado.lectura(leer(), ahora_s);
      break;
    case setops::AccionSustrato::Nada:
      break;
  }
  if (!instalada) hay_direccion = false;
}

const setops::SondaSustrato& sonda() { return estado; }

bool detectada() { return hay_direccion; }

std::string serie() { return hay_direccion ? setops::serie_un_hilo(direccion) : std::string(); }

}  // namespace sonda_sustrato
