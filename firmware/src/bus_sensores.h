// Lectura del sensor de temperatura y humedad (SHT45, SHT31 o BME280), del segundo (clima_2.h), del SCD40 (o SCD41), del sensor de luz (BH1750) y de las sondas del agua (EZO) por I2C. La interpretación de las tramas y el
// seguimiento de fallos están en lib/setops_core (sensores.h), con tests nativos.
#pragma once

#include <stdint.h>

#include <string>

#include "agua.h"
#include "bh1750.h"
#include "bus.h"
#include "clima.h"
#include "clima_2.h"
#include "sensores.h"

namespace bus_sensores {

// `sda` y `scl`: los pines del bus de la composición del arranque. Con `con_scd40` a false (la
// caja no lo lleva) no se le habla nunca: no cuenta fallos, y el bus se libera cuando falla el
// SHT45 solo. `modelo`: el de temperatura y humedad declarado en ella. `segundo`: el segundo
// sensor de clima, si lo declara.
void iniciar(uint32_t ahora_s, int sda, int scl, bool con_scd40 = true,
             setops::ModeloClima modelo = setops::ModeloClima::Sht45,
             const setops::SegundoClima& segundo = setops::SegundoClima());

// Se llama en cada vuelta de loop(); lee cuando toca, sin bloquear más de ~20 ms.
void atender(uint32_t ahora_ms, uint32_t ahora_s);

// Altitud y autocalibración que debe tener el SCD40 (de /api/ajustes). Se puede llamar
// en cada vuelta: si cambian, atender() para la medida, las envía y vuelve a arrancar.
void configurar_scd40(const setops::ConfigScd40& config);
// true si el sensor aceptó la configuración pedida.
bool scd40_configurado();

// Recalibra el SCD40 diciéndole la concentración real de CO2. Solo lo intenta si lleva
// 3 minutos midiendo sin fallos. Bloquea cerca de un segundo y deja el sensor sin
// lectura válida hasta su siguiente medida (unos 6 s).
setops::ResultadoCalibracionCo2 recalibrar_co2(int referencia_ppm, uint32_t ahora_s);

// Último diagnóstico de las líneas del bus: se mide cada vez que los dos sensores dejan
// de contestar y se borra en cuanto uno contesta.
const setops::DiagnosticoBus& diagnostico_bus();

// Para GET /api/placa. Escanea el bus si el último escaneo tiene ya un minuto (unos 25 ms,
// 250 como mucho) y devuelve el último. Hay que llamarlo fuera del lazo de control.
const setops::EscaneoI2c& escanear(uint32_t ahora_s);
// Números de serie que dan los sensores; vacíos si aún no se han podido leer. De los modelos de
// temperatura y humedad solo lo da el SHT45.
const std::string& serie_sht45();
const std::string& serie_scd40();
// Qué SCD4x dice que es, y el lector del de temperatura y humedad: su modelo, la dirección en la
// que contesta y la presión, si la mide.
setops::VarianteScd4x variante_scd4x();
const setops::LectorClima& lector_clima();

// El sensor de luz opcional: se busca solo. Sus fallos no cuentan para liberar el bus ni
// para el diagnóstico de las líneas, que son cosa de los sensores del lazo.
const setops::SensorBh1750& sensor_bh1750();

// El segundo sensor de temperatura y humedad, si la composición lo declara. Como el de luz: sus
// fallos no cuentan para liberar el bus ni para el diagnóstico de las líneas, y el lazo no lo ve.
const setops::SensorClima2& sensor_clima_2();

// Las sondas opcionales de pH y de conductividad del agua: como el de luz, se buscan solas y sus
// fallos no cuentan para el bus. `hay_temperatura` y `temperatura_c`: la del agua, si la caja lleva
// la sonda de temperatura en el depósito. Una transacción corta por vuelta de loop() como mucho.
void atender_agua(bool hay_temperatura, double temperatura_c, uint32_t ahora_ms, uint32_t ahora_s);
const setops::SondaAgua& sonda_agua(int indice);
// Deja pedida una calibración; la hacen las siguientes vueltas. false si no está para eso.
bool calibrar_agua(const setops::PeticionCalibracionAgua& peticion, uint32_t ahora_s);

const setops::SeguimientoSensor& seguimiento_sht45();
const setops::LecturaSht45& lectura_sht45();
const setops::SeguimientoSensor& seguimiento_scd40();
const setops::LecturaScd40& lectura_scd40();

}  // namespace bus_sensores
