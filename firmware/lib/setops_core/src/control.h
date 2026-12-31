// Lazo de control de la estación: decide qué hace cada actuador a partir de las
// lecturas y las consignas. Lógica pura (sin Arduino) para probarla en el PC.
// Las reglas y las salvaguardas son las de docs/api.md.
#pragma once

#include <stdint.h>

#include <string>

#include "aire_exterior.h"
#include "autoajuste.h"
#include "co2.h"
#include "consignas.h"
#include "desacuerdo.h"
#include "estado.h"
#include "frio.h"
#include "funciones.h"
#include "luces_a_mano.h"
#include "manual.h"
#include "prueba.h"
#include "rellenado.h"
#include "riego.h"
#include "secado.h"
#include "ventilador.h"
#include "vpd.h"

namespace setops {

// El ventilador deja de extraer por CO2 cuando baja de `maximo_ppm` menos esto.
constexpr int HISTERESIS_CO2_PPM = 100;

// Techo de las salidas de calor encendidas a mano (PUT /api/manual) o por una prueba de salida
// (POST /api/prueba): por encima de TEMPERATURA_TECHO_MANUAL_C se apagan con el motivo
// `sobretemperatura`, y vuelven a encender lo pedido al bajar de techo − histéresis. Solo
// apaga, y solo con el SHT45 dando lecturas (sin él el manual ya está apagado y la prueba no
// tiene lectura que mirar). Por encima del máximo de las consignas (32 °C, consignas.cpp),
// así que el lazo en automático nunca llega a él y no cambia.
constexpr double TEMPERATURA_TECHO_MANUAL_C = 35.0;
constexpr double HISTERESIS_TECHO_MANUAL_C = 1.0;

// Corte de la luz por temperatura alta: por encima de `luz.corte_c` (`/api/funciones`) se apaga
// con el motivo `sobretemperatura`, y vuelve al bajar HISTERESIS_CORTE_LUZ_C. Vale para todas las
// luces, reguladas o no, y también en una prueba. El ajuste no pasa nunca del techo del
// calentador. Solo apaga.
constexpr double TEMPERATURA_TECHO_LUZ_C = TEMPERATURA_TECHO_MANUAL_C;
static_assert(LUZ_CORTE_MAXIMO_C == 35 && TEMPERATURA_TECHO_LUZ_C == 35.0,
              "el tope del corte de la luz es el techo del calentador");
constexpr double HISTERESIS_CORTE_LUZ_C = 2.0;

// Tope de la luz: 20 h seguidas encendida (el horario no puede pedir más, pero un cambio de hora
// o un horario nuevo a medio tramo sí podrían alargarlo). Al agotarlo descansa LUZ_PAUSA_S.
constexpr uint32_t LUZ_MAXIMA_S = 20 * 3600;
constexpr uint32_t LUZ_PAUSA_S = 3600;
static_assert(LUZ_A_MANO_MAXIMO_S <= LUZ_MAXIMA_S, "una luz a mano no pasa del tope de la luz");

// Tiempo máximo encendido de un actuador. Cuando lo agota, lo apaga y lo bloquea
// durante la pausa. El tiempo encendido se acumula entre tramos: solo vuelve a cero
// tras una pausa completa apagado, para que un corte breve (un sensor que parpadea,
// una consigna que cambia) no sirva para saltarse el máximo.
class GuardaTiempo {
 public:
  // `pedido`: lo que quiere el control. Devuelve si la salida queda encendida.
  bool actualizar(bool pedido, uint32_t ahora_s, uint32_t maximo_s, uint32_t pausa_s);
  // La salida en modo manual (manual.h): encendida o apagada sin tiempo máximo. Mientras
  // dure no cuenta tiempo ni hay bloqueo, y la siguiente llamada a actualizar() empieza
  // desde apagado, con el tiempo a cero y sin bloqueo: al volver a `auto` el lazo decide de
  // nuevo, como si la salida acabara de arrancar. También la usa la recirculación continua
  // (`recirculacion.continua`), y ninguna otra función añadida.
  void manual(bool encendido, uint32_t ahora_s);

  bool encendido() const { return encendido_; }
  bool bloqueado() const { return bloqueado_; }
  // Segundos que lleva encendido en este tramo; 0 si está apagado.
  uint32_t encendido_s(uint32_t ahora_s) const;
  // Lo que ya llevaba gastado del máximo en tramos anteriores sin una pausa completa entre medias.
  uint32_t acumulado_s() const { return acumulado_s_; }
  // Segundos de pausa de seguridad que le quedan; 0 si no está bloqueado.
  uint32_t bloqueo_restante_s(uint32_t ahora_s) const;

 private:
  void apagar(uint32_t ahora_s);

  bool encendido_ = false;
  bool bloqueado_ = false;
  uint32_t tramo_desde_s_ = 0;
  uint32_t acumulado_s_ = 0;  // de tramos anteriores sin una pausa completa entre medias
  uint32_t apagado_desde_s_ = 0;
  uint32_t pausa_s_ = 0;
  bool manual_ = false;
};

// Actuador sin efecto (p. ej. el depósito vacío, con los discos de los atomizadores
// trabajando en seco): si un atomizador o el calentador agota su tiempo máximo
// CICLOS_SIN_EFECTO veces seguidas sin que su variable haya subido al menos la subida
// mínima entre el inicio del primer ciclo y el final del último, descansa
// BLOQUEO_SIN_EFECTO_S en vez de la pausa normal. Son salvaguardas, no consignas: no
// se cambian desde la API.
constexpr int CICLOS_SIN_EFECTO = 3;
// 30 min: sin agua, los discos trabajan como mucho un ciclo de cada bloqueo.
constexpr uint32_t BLOQUEO_SIN_EFECTO_S = 1800;
// Puntos de HR que tienen que subir los atomizadores. Muy por encima del ruido del
// SHT45 y muy por debajo de lo que sube una caja cerrada en un solo ciclo.
constexpr double SUBIDA_MINIMA_HUMEDAD_PCT = 2.0;
// Grados que tiene que subir el calentador.
constexpr double SUBIDA_MINIMA_TEMPERATURA_C = 0.5;
// Lo que tiene que bajar la medida al ventilar por un máximo (VigilanteMaximo).
constexpr double BAJADA_MINIMA_HUMEDAD_PCT = 2.0;
constexpr double BAJADA_MINIMA_TEMPERATURA_C = 0.5;

// Cuenta los ciclos al máximo sin efecto de un actuador y lleva su bloqueo largo.
// No enciende nada: solo puede negar el permiso. El tiempo máximo y la pausa siguen
// siendo cosa de GuardaTiempo.
class VigilanteEfecto {
 public:
  // false durante el bloqueo largo. Al terminar deja un solo ciclo de reintento: si
  // tampoco tiene efecto, vuelve el bloqueo.
  bool permite(uint32_t ahora_s);
  // El actuador está encendido: el primer valor de la serie es la referencia.
  void encendido(double valor);
  // Acaba de agotar su tiempo máximo con la variable en `valor`.
  void agotado(double valor, uint32_t ahora_s, double subida_minima);
  // La variable llegó a consigna: tuvo efecto. No acorta un bloqueo en curso.
  void en_consigna();
  // Al actuador se le ha quitado un encendido porque los dos sensores de clima no coinciden
  // (desacuerdo.h): de este ciclo no se puede decir si tiene efecto. Se olvida la referencia y el
  // siguiente agotamiento del tiempo máximo ni cuenta como ciclo sin efecto ni borra la cuenta.
  void dudoso();
  // Olvida todo (el actuador ya no está instalado).
  void reiniciar();

  bool bloqueado() const { return bloqueado_; }
  uint32_t bloqueo_restante_s(uint32_t ahora_s) const;
  // Desde el primer bloqueo hasta que se compruebe que vuelve a tener efecto,
  // reintentos incluidos: es lo que se cuenta en `fallos` de /api/estado.
  bool sin_efecto() const { return sin_efecto_; }
  // El último ciclo al máximo no movió la variable (o está en el bloqueo largo).
  bool fallo_un_ciclo() const { return ciclos_ > 0 || bloqueado_; }
  uint32_t sin_efecto_desde_s() const { return sin_efecto_desde_s_; }

 private:
  int ciclos_ = 0;
  bool hay_referencia_ = false;
  double referencia_ = 0;
  bool dudoso_ = false;
  bool bloqueado_ = false;
  uint32_t bloqueo_desde_s_ = 0;
  bool sin_efecto_ = false;
  uint32_t sin_efecto_desde_s_ = 0;
};

// El máximo de una variable (`humedad.maxima_pct`, `temperatura.maxima_c`): si hay que bajarla y
// si lo que la baja lo consigue. La baja ventilar (el deshumidificador y el aparato de
// frío llevan su propio VigilanteEfecto), que solo seca o enfría si el aire de fuera
// es más seco o más fresco. Con un sensor exterior la caja lo sabe y no ventila por ese máximo
// (aire_exterior.h); sin él no lo mide: tras CICLOS_SIN_EFECTO ciclos de ventilación sin
// que baje al menos la bajada mínima deja de insistir BLOQUEO_SIN_EFECTO_S. Es de la variable, no
// de una salida: un ciclo es `tiempos_maximos.ventilador_s` de extracción, la hagan los
// ventiladores que la hagan. No enciende nada ni toca GuardaTiempo.
class VigilanteMaximo {
 public:
  // Al empezar el ciclo del lazo. `hay`: las consignas tienen máximo; `mide`: su sensor va bien y
  // la caja no está parada. Pide por encima de `maximo` y deja de pedir al bajar a `vuelta`.
  void decidir(bool hay, bool mide, double valor, double maximo, double vuelta, uint32_t ahora_s);
  // Al terminarlo. `bajando`: algo la está bajando por decisión del lazo.
  void anotar(bool bajando, double valor, uint32_t ahora_s, uint32_t ciclo_s,
              double bajada_minima);

  // La medida pasa de su máximo y aún no ha vuelto: lo que la sube no debe encender.
  bool alta() const { return alta_; }
  // Hay que bajarla y no está desistido.
  bool pide() const { return alta_ && !efecto_.bloqueado(); }
  // Hay que bajarla, pero se dejó de insistir.
  bool desistido() const { return alta_ && efecto_.bloqueado(); }
  // Se lleva al menos un ciclo entero ventilando sin que baje.
  bool no_basta() const { return alta_ && efecto_.fallo_un_ciclo(); }
  uint32_t bloqueo_restante_s(uint32_t ahora_s) const {
    return efecto_.bloqueo_restante_s(ahora_s);
  }
  EstadoMaximo estado() const;

 private:
  bool alta_ = false;
  bool bajando_ = false;
  uint32_t tramo_desde_s_ = 0;
  uint32_t acumulado_s_ = 0;
  // El de los atomizadores, con la medida cambiada de signo: aquí el efecto es que baje.
  VigilanteEfecto efecto_;
};

// Pausa de mantenimiento (`POST` y `DELETE /api/pausa`): la persona abre la caja para
// cosechar o limpiar y durante unos minutos no debe nebulizar, ventilar ni calentar.
// Vive en RAM: un reinicio la termina. Solo dice si está activa; quien apaga es el lazo
// (`EntradasControl::en_pausa`).
constexpr uint32_t PAUSA_MINIMA_S = 60;
constexpr uint32_t PAUSA_MAXIMA_S = 1800;

class PausaMantenimiento {
 public:
  // Empieza la pausa o la alarga: queda activa hasta `ahora_s + duracion_s`, salvo que
  // ya fuera a durar más (pedirla otra vez nunca la acorta; para eso está terminar()).
  void empezar(uint32_t ahora_s, uint32_t duracion_s);
  void terminar();
  bool activa(uint32_t ahora_s) const { return restante_s(ahora_s) > 0; }
  // Segundos que le quedan; 0 si no hay pausa.
  uint32_t restante_s(uint32_t ahora_s) const;

 private:
  bool hay_ = false;
  uint32_t desde_s_ = 0;
  uint32_t duracion_s_ = 0;
};

// Nebulización por ráfagas (ajustes `atomizadores_rafaga_s` y `atomizadores_reposo_s` de la
// caja): con la niebla seguida, el SHT45 puede saturarse o la humedad pasarse de la consigna
// antes de que la niebla se reparta por la caja. Con `reposo_s` mayor que 0 (de fábrica, 90)
// los atomizadores nebulizan `rafaga_s`, se apagan `reposo_s` (motivo `reposo`) y solo
// entonces se vuelve a mirar la histéresis: durante el reposo no se decide nada con la
// humedad. Con `reposo_s` a 0 no hay ráfagas: niebla seguida.
// Solo añade apagado. El tiempo máximo sigue por encima: como el reposo es más corto que
// la pausa de seguridad (regla entre ajustes y consignas), las ráfagas suman en GuardaTiempo hasta
// agotar `atomizadores_s` de niebla, y entonces toca la pausa entera. Por eso
// `sin_efecto` cuenta lo mismo que sin ráfagas: cada agotamiento son las ráfagas
// equivalentes a un ciclo de `atomizadores_s`.
class Rafagas {
 public:
  // Antes de la histéresis: termina el reposo que ya haya cumplido. Con `activas` a
  // false (sin SHT45, en pausa de mantenimiento o con `reposo_s` a 0) lo olvida todo.
  void preparar(bool activas, uint32_t ahora_s, uint32_t reposo_s);
  // Tras la histéresis: empieza o termina la ráfaga según `pide` (hace falta humedad).
  void decidir(bool pide, uint32_t ahora_s, uint32_t rafaga_s, uint32_t reposo_s);
  // Tras decidir los atomizadores: una ráfaga con todo apagado (bloqueo por tiempo
  // máximo o `sin_efecto`) no cuenta; empezará entera cuando puedan encender.
  void atomizando(bool alguno_encendido);

  bool en_reposo() const { return en_reposo_; }
  bool en_rafaga() const { return en_rafaga_; }

 private:
  bool en_rafaga_ = false;
  bool en_reposo_ = false;
  uint32_t desde_s_ = 0;  // inicio de la ráfaga o del reposo en curso
};

// Lo que el lazo necesita saber en cada ciclo. Un sensor que no está `ok` no se usa:
// sus valores se ignoran.
struct EntradasControl {
  uint32_t ahora_s = 0;  // segundos desde el arranque
  bool sht45_ok = false;
  double temperatura_c = 0;
  double humedad_pct = 0;
  bool scd40_ok = false;
  int co2_ppm = 0;
  // Ajuste `co2_autocalibracion`: solo lo mira la válvula de CO2.
  bool co2_autocalibracion = false;
  bool calentador_instalado = true;
  // Los atomizadores y el ventilador de siempre, y el SCD40, que la caja puede no llevar
  // (composicion.h). Una salida no instalada no enciende nunca, ni por una prueba ni a mano
  // (motivo `no_instalado`), y no apunta nada en su vigilante. Sin SCD40 no hay lazo de CO2
  // (`scd40_ok` no se mira) y el ventilador en reposo dice `en_consigna`, no `fallo_sensor`;
  // la renovación periódica sigue. Sin ninguna salida de humedad instalada no hay ráfagas ni
  // autoajuste.
  bool atomizador_a_instalado = true;
  bool atomizador_b_instalado = true;
  bool ventilador_instalado = true;
  bool scd40_instalado = true;
  // Pausa de mantenimiento en curso: todo apagado con el motivo `pausa`. Solo añade
  // apagado: los tiempos máximos, sus pausas de seguridad y `sin_efecto` siguen contando
  // como si el control no pidiera nada.
  bool en_pausa = false;
  // Prueba de una salida en curso (prueba.h): mientras dura, ese actuador hace lo que
  // diga `prueba_encendida` en vez de lo que pida el control, sin mirar sensores ni
  // consignas y con el motivo `prueba`. El tiempo máximo y los bloqueos siguen mandando,
  // y lo que esté encendido cuenta para el máximo como cualquier otro tramo. Los demás
  // actuadores siguen con el lazo. La pausa de mantenimiento gana: con `en_pausa` no
  // se mira.
  Actuador prueba = Actuador::Ninguno;
  bool prueba_encendida = false;
  // Modo manual de las cuatro de siempre (manual.h, `PUT /api/manual`). Una salida en
  // `encendido` o `apagado` hace eso en vez de lo que pida el lazo o una prueba, con el
  // motivo `manual` y **sin tiempo máximo**. Sigue mandando sobre ella: la pausa de
  // mantenimiento (apaga), el SHT45 caído (atomizadores y calentador no encienden,
  // `fallo_sensor`) y `sin_agua` (los atomizadores no encienden). Gana a
  // `fuera_de_servicio` y a los bloqueos por `tiempo_maximo` y `sin_efecto`. Mientras está
  // en manual el vigilante de efecto no apunta nada. Las salidas añadidas no tienen modo
  // manual.
  ModosManuales manual;
  // Luces a mano (luces_a_mano.h, `PUT /api/luces`): encendidas o apagadas en vez de seguir su
  // horario, con el motivo `manual`, también sin hora, en pausa de mantenimiento (quien abre la caja
  // necesita ver) y fuera de servicio. Siguen mandando el corte por temperatura, el SHT45 caído en
  // las que calientan y las LUZ_MAXIMA_S seguidas.
  LucesAMano luces_a_mano;
  // Caja fuera de servicio (`PUT /api/servicio`, guardado en NVS): montada pero sin usar.
  // Todo apagado con el motivo `fuera_de_servicio` hasta que la persona la reactive, pasen
  // los días que pasen y se reinicie las veces que se reinicie. Como la pausa, solo añade
  // apagado (máximos, pausas de seguridad y `sin_efecto` siguen contando), gana a la
  // pausa en el motivo y con ella tampoco se mira la prueba de salidas.
  bool fuera_de_servicio = false;
  // Depósito vacío según el sensor de nivel, ya filtrado (deposito.h); siempre false si la
  // caja no lo lleva. Los atomizadores no encienden y su motivo es `sin_agua`. Solo añade
  // apagado: el tiempo máximo, su pausa y `sin_efecto` siguen como estaban, las pausas
  // pedidas por la persona ganan en el motivo y la prueba de salidas tampoco los enciende.
  bool sin_agua = false;
  // Potencia a la que gira el ventilador cuando se enciende (ajuste de la instalación,
  // ventilador.h). No cambia cuándo se enciende ni sus tiempos: solo lo que dice
  // `SalidasControl::ventilador_potencia_pct`. Un valor de fuera del rango se lleva al
  // extremo. 100 si la salida no se puede regular (relé).
  int ventilador_potencia_pct = 100;
  // Hora de pared (hora.h): si la hay y el minuto del día de la hora local. La miran la luz
  // (sin hora, apagada con el motivo `sin_hora`) y el ciclo día y noche de las consignas
  // (`funciones.ciclo`: sin hora, las de día).
  bool hora_valida = false;
  int minuto_del_dia = -1;
  // Segundo dentro de ese minuto, para que la rampa de la luz no vaya a saltos.
  int segundo_del_minuto = 0;
  // La misma hora en UTC y su día local (RelojPared), para el tope diario y la pausa del riego.
  int64_t utc_s = 0;
  int32_t dia_local = 0;
  // Parámetros de la luz, la recirculación, la bomba de rellenado, el riego, el deshumidificador, el frío y la potencia de cada
  // ventilador añadido (`/api/funciones`).
  Funciones funciones;
  // Si la caja tiene flotador (ajuste `deposito_sensor`) y si lleva 2 s seguidos con agua
  // (NivelDeposito::agua_confirmada()): lo que necesita la bomba de rellenado, que arranca con
  // `sin_agua`.
  bool deposito_sensor = false;
  bool agua_confirmada = false;
  // Solo los mira el riego: agua en la bandeja (false si no lleva flotador) y, de cada sonda de
  // suelo, si mide bien y está calibrada, y su humedad.
  bool bandeja_con_agua = false;
  bool suelo_ok[MAX_SONDAS_SUELO] = {false, false};
  double suelo_pct[MAX_SONDAS_SUELO] = {0, 0};
  // Ráfaga y reposo de la niebla (ajustes `atomizadores_rafaga_s` y `atomizadores_reposo_s`):
  // son de la caja, los mismos con las consignas de día y con las de noche. src/main.cpp los
  // pone en cada ciclo desde los ajustes (de fábrica 30 y 90); aquí, niebla seguida (reposo 0),
  // lo que hace el lazo sin ajustes. El reposo se recorta siempre por debajo de la pausa de
  // seguridad de las consignas en vigor, aunque la validación ya lo asegura.
  int atomizadores_rafaga_s = 120;
  int atomizadores_reposo_s = 0;
  // Autoajuste de la ráfaga de niebla (ajuste `atomizadores_autoajuste`, autoajuste.h): cada
  // ráfaga se calcula para llegar al objetivo sin pasarse, `atomizadores_rafaga_s` es su
  // máximo, con `atomizadores_reposo_s` a 0 se espera REPOSO_AUTO_S tras cada una, y los
  // atomizadores dejan de pedir al llegar a `objetivo_pct` (no a objetivo + banda). Solo añade
  // apagado.
  bool autoajuste_rafaga = false;
  // El aire de fuera (aire_exterior.h): el segundo sensor de clima declarado con sitio `exterior`,
  // con lectura válida y reciente, ya con su corrección. Solo sirve para no ventilar por un máximo
  // cuando no ayuda: con `exterior_ok` a false (sin ese sensor, caído, saturado o con la lectura
  // vieja) sus valores no se miran y el lazo hace exactamente lo de siempre.
  bool exterior_ok = false;
  double exterior_temperatura_c = 0;
  double exterior_humedad_pct = 0;
  // El segundo sensor de clima dentro de la caja (desacuerdo.h): declarado con sitio `caja`, con
  // lectura válida y reciente, ya con su corrección, y los modelos de los dos (de ellos sale el
  // umbral). Solo sirve para no nebulizar ni calentar si los dos no coinciden y él no lo pide: con
  // `segundo_ok` a false (sin ese sensor, caído, saturado, con la lectura vieja o fuera de la caja)
  // sus valores no se miran y el lazo hace exactamente lo de siempre.
  bool segundo_ok = false;
  double segundo_temperatura_c = 0;
  double segundo_humedad_pct = 0;
  ModeloClima modelo_clima = ModeloClima::Sht45;
  ModeloClima segundo_modelo = ModeloClima::Sht31;
};

// La decisión del lazo. Las cuatro de siempre con nombre (los tests del lazo y el resto del
// firmware las nombran así) y las añadidas en `extras`, en el orden de la composición: la de
// la posición SALIDAS_FIJAS + i es extras[i]. Sin salidas añadidas, `cuantas_extras` es 0 y
// todo `extras` está apagado.
struct SalidasControl {
  EstadoActuador atomizador_a;
  EstadoActuador atomizador_b;
  EstadoActuador ventilador;
  int ventilador_potencia_pct = 0;
  EstadoActuador calentador;
  int cuantas_extras = 0;
  ActuadorExtra extras[MAX_EXTRAS];
  EstadoMaximo humedad_maxima;
  EstadoMaximo temperatura_maxima;
  // La humedad objetivo con la que se ha regulado en este ciclo, y por qué (vpd.h).
  ObjetivoHumedad humedad_objetivo;
  // Lo comparado con el aire de fuera en este ciclo (aire_exterior.h).
  EstadoExterior aire_exterior;
  // Lo comparado con el segundo sensor de la caja en este ciclo (desacuerdo.h).
  EstadoDesacuerdo desacuerdo_clima;
};

// Una salida añadida, para el lazo (LazoControl::configurar_extras()).
struct ConfigExtraLazo {
  std::string id;
  Funcion funcion = Funcion::Humedad;
  // Si está montada. Sin montar no se enciende nunca (motivo `no_instalado`).
  bool instalada = true;
  // Se regula por PWM (composicion.h, salida_con_pwm()): un ventilador gira a su potencia de
  // `funciones.potencias` y una luz va a su brillo, con su rampa. Si no, al 100 %.
  bool regulable = false;
  // Solo las de luz: un foco que calienta. Sin lecturas del SHT45 se apaga.
  bool calienta = false;
  // Solo las de frío: lleva compresor (frio.h).
  bool compresor = true;
};

// Copia la decisión del lazo a la fotografía que sirve /api/estado.
void volcar_actuadores(const SalidasControl& salidas, Instantanea& foto);

// Nada más crearse está en estado seguro: todo apagado. La primera llamada a
// actualizar() empieza una renovación de aire; atomizadores y calentador no se
// encienden hasta que el SHT45 da una lectura válida, salvo por una prueba de salida
// (`EntradasControl::prueba`), que dura segundos. Con `en_pausa` no enciende nada;
// al terminar decide de nuevo desde apagado y hace entera la renovación que quedó a medias
// o que tocaba durante la pausa. Con `fuera_de_servicio` tampoco, ni siquiera la
// renovación del arranque; al reactivarla decide desde apagado con las consignas del
// momento y esa renovación se hace entonces.
class LazoControl {
 public:
  LazoControl();

  // Las salidas añadidas de la composición, en su orden (como mucho MAX_EXTRAS; de más se
  // ignoran). Se llama una vez, antes del primer ciclo: cada una empieza apagada, con su
  // tiempo máximo y su vigilante a cero. Las de una función comparten con las de siempre la
  // decisión (histéresis de humedad o temperatura, ráfagas, CO2 y renovación), pero cada una
  // lleva su GuardaTiempo y, las que calientan o mojan, su VigilanteEfecto, y obedece a las
  // pausas, a la prueba de salidas, al depósito sin agua y al fallo de su sensor igual que
  // las de siempre. Sin llamarlo no hay ninguna.
  void configurar_extras(const ConfigExtraLazo* extras, int cuantas);

  // La bomba de rellenado, con lo guardado en la NVS (rellenado.h): llamarlo antes del primer
  // ciclo. Lo que haya que volver a guardar lo dice rellenado().guardado().
  void restaurar_rellenado(uint8_t guardado) { bomba_.restaurar(guardado); }
  // Una persona la rearma (POST /api/rellenado/rearmar).
  void rearmar_rellenado() { bomba_.rearmar(); }
  const BombaRellenado& rellenado() const { return bomba_; }
  // El riego, igual: lo guardado antes del primer ciclo, y riego().guardado() para la NVS.
  void restaurar_riego(const RiegoGuardado& guardado, uint32_t ahora_s) {
    riego_.restaurar(guardado, ahora_s);
  }
  void desbloquear_riego() { riego_.desbloquear(); }
  const BombaRiego& riego() const { return riego_; }
  // La válvula de CO2, igual.
  void restaurar_co2(const Co2Guardado& guardado, uint32_t ahora_s) {
    co2_.restaurar(guardado, ahora_s);
  }
  void desbloquear_co2() { co2_.desbloquear(); }
  // No se ha podido guardar co2().guardado(): la cierra en la decisión en curso y la bloquea.
  void co2_no_guardado(uint32_t ahora_s);
  const DosificadorCo2& co2() const { return co2_; }
  // Se está extrayendo, renovando o a punto: la válvula de CO2 no abre.
  bool ventilando() const { return ventilando_; }
  // Lo aprendido por el autoajuste de la ráfaga (el grupo `autoajuste` de /api/estado).
  const AutoajusteRafaga& autoajuste() const { return autoajuste_; }

  // Un ciclo del lazo. Hay que llamarlo al menos una vez por segundo. `consignas` son las de
  // /api/consignas (las de día): con el ciclo día y noche activo (`entradas.funciones.ciclo`) y
  // hora de pared, en el tramo de noche regula con las de noche (consignas_en_vigor()).
  // Con `humedad.modo: "vpd"` en las del tramo, la humedad objetivo es la equivalente al VPD
  // pedido con la temperatura del SHT45 (vpd.h), dentro de los rangos de siempre.
  const SalidasControl& actualizar(const EntradasControl& entradas, const Consignas& consignas);

  // La última decisión.
  const SalidasControl& salidas() const { return salidas_; }

 private:
  // Una salida añadida que no está montada: apagada, sin vigilante, y su guarda cuenta el
  // tiempo apagado como cualquier otra.
  void sin_instalar(int i, uint32_t ahora_s, uint32_t maximo_s, uint32_t pausa_s);
  // La potencia de un ventilador añadido: 0 apagado, la suya si se regula, 100 si no.
  int potencia_extra(int i, const EntradasControl& entradas) const;
  // Las funciones que no regulan el clima: luz, recirculación y bomba de rellenado. Van después de
  // las demás porque la recirculación mira si algún atomizador nebuliza.
  void decidir_luces(const EntradasControl& entradas, const char* motivo_parada);
  void decidir_recirculacion(const EntradasControl& entradas, const Consignas& consignas,
                             const char* motivo_parada, bool atomizando,
                             const char* motivo_maximo);
  void decidir_rellenado(const EntradasControl& entradas, const char* motivo_parada);
  // Antes que el ventilador: quién baja la humedad en este ciclo, ventilar, secar o los dos.
  void repartir_humedad(const EntradasControl& entradas);
  void decidir_secado(const EntradasControl& entradas, const Consignas& consignas,
                      const char* motivo_parada, bool atomizando);
  // Lo mismo con la temperatura: ventilar, enfriar o los dos.
  void repartir_temperatura(const EntradasControl& entradas, bool calentando);
  void decidir_frio(const EntradasControl& entradas, const Consignas& consignas,
                    const char* motivo_parada, bool calentando);
  // Hay una extracción instalada que el lazo pueda usar.
  bool hay_extraccion(const EntradasControl& entradas) const;
  // La posición de la salida instalada de esa función (de las que hay como mucho una), o -1.
  int unica_instalada(Funcion funcion) const;
  // El compresor del frío, arrancado por el lazo, no ha cumplido su mínimo encendido.
  bool frio_en_minimo(uint32_t ahora_s) const;
  void decidir_riego(const EntradasControl& entradas, const char* motivo_parada);
  // Después del ventilador y de la luz: mira si se extrae y si está encendida.
  void decidir_co2(const EntradasControl& entradas, const Consignas& consignas,
                   const char* motivo_parada);

  GuardaTiempo guarda_atomizador_a_;
  GuardaTiempo guarda_atomizador_b_;
  GuardaTiempo guarda_ventilador_;
  GuardaTiempo guarda_calentador_;
  VigilanteEfecto efecto_atomizador_a_;
  VigilanteEfecto efecto_atomizador_b_;
  VigilanteEfecto efecto_calentador_;
  int cuantas_extras_ = 0;
  ConfigExtraLazo config_extras_[MAX_EXTRAS];
  GuardaTiempo guarda_extras_[MAX_EXTRAS];
  VigilanteEfecto efecto_extras_[MAX_EXTRAS];
  Rafagas rafagas_;
  AutoajusteRafaga autoajuste_;
  // Temperatura suavizada con la que el modo `vpd` traduce el VPD a humedad (vpd.h).
  TemperaturaSuavizada temperatura_vpd_;
  bool pide_humedad_ = false;
  bool pide_calor_ = false;
  // Por encima del techo de las salidas de calor a mano o en prueba (con su histéresis).
  bool sobre_techo_ = false;
  // Por encima del corte de la luz (con su histéresis).
  bool sobre_corte_luz_ = false;
  bool co2_alto_ = false;
  VigilanteMaximo maximo_humedad_;
  VigilanteMaximo maximo_temperatura_;
  // Ventilar no bajaría la humedad, o la temperatura, con el aire que hay fuera (aire_exterior.h).
  ComparadorExterior exterior_humedad_;
  ComparadorExterior exterior_temperatura_;
  bool fuera_no_seca_ = false;
  bool fuera_no_enfria_ = false;
  // Los dos sensores de clima de la caja no coinciden (desacuerdo.h), y lo que pediría el segundo.
  DetectorDesacuerdo desacuerdo_humedad_;
  DetectorDesacuerdo desacuerdo_temperatura_;
  PeticionSegundo segundo_pide_humedad_;
  PeticionSegundo segundo_pide_calor_;
  // Reparto del ciclo (repartir_humedad()) y desde cuándo está apagado el deshumidificador: 0, el
  // arranque, porque no se sabe cuándo paró antes de él.
  bool ventila_humedad_ = true;
  bool seca_humedad_ = false;
  uint32_t secado_apagado_desde_s_ = 0;
  // Lo mismo para la temperatura y el aparato de frío (repartir_temperatura()).
  bool ventila_temperatura_ = true;
  bool enfria_temperatura_ = false;
  uint32_t frio_apagado_desde_s_ = 0;
  // Lo arrancó el lazo, no una prueba: solo entonces vale el mínimo encendido.
  bool frio_por_lazo_ = false;
  // Por debajo del suelo fijo del frío (con su histéresis).
  bool bajo_suelo_frio_ = false;
  bool hubo_renovacion_ = false;
  uint32_t renovacion_desde_s_ = 0;
  bool hubo_recirculacion_ = false;
  uint32_t recirculacion_desde_s_ = 0;
  BombaRellenado bomba_;
  BombaRiego riego_;
  DosificadorCo2 co2_;
  bool ventilando_ = false;
  SalidasControl salidas_;
};

}  // namespace setops
