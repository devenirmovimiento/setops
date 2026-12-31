# API HTTP de la estación

Contrato entre el firmware (`firmware/`) y la web (`web/`). Cada ESP32 expone esta API
en la LAN; la web la consume para mostrar el estado, guardar el histórico y cambiar
consignas. **Si cambias un lado, actualiza este documento y el otro lado en el mismo PR.**

La estación no depende de la API para funcionar: el lazo de control corre en el ESP32 y
las consignas viven en su NVS. La API solo deja leer el estado y cambiar consignas y
ajustes de la instalación. Repetir un `PUT` con lo que la placa ya tiene guardado no
escribe en la flash (desde el 0.26.1): solo se escribe en la NVS lo que cambia.

## Convenciones

- **Transporte**: HTTP/1.1 sin TLS, puerto **80**, solo en la LAN. La placa
  cierra la conexión tras cada respuesta (`Connection: close`), y el simulador también.
- **Formato**: JSON en UTF-8. Las peticiones con cuerpo llevan
  `Content-Type: application/json`; las respuestas, `application/json; charset=utf-8`.
- **Nombres de campo**: en español, `snake_case`, sin tildes.
- **Unidades**: temperatura en °C, humedad relativa en %, CO₂ en ppm, tiempos en
  segundos (los campos de tiempo terminan en `_s`). Los decimales usan punto y como
  mucho un decimal en temperatura y humedad.
- **Valores desconocidos**: un dato que no se puede medir va como `null`, nunca como
  `0`, `-1` ni `NaN`.
- **Tiempo**: la placa no tiene hora propia. Toda referencia temporal de la API es relativa
  al arranque (`uptime_s`, `desde_s`). La web pone la marca de tiempo al recibir la lectura;
  las muestras de `GET /api/historial` las sitúa restando su `uptime_s` del `uptime_s` de
  la respuesta. Con la capacidad `hora`, la web le pone además la hora de pared
  (`PUT /api/hora`, con el desfase de su zona y el próximo cambio de hora), porque la red de
  las estaciones no inicia conexiones (nada de NTP); la placa **solo la usa para el horario
  de la luz y para el ciclo día y noche de las consignas** (capacidad `ciclo`), vive en RAM y
  se pierde al reiniciar, y sin ella la luz queda apagada y se regula con las consignas de día.
  Nada más de la API cambia por tenerla.
- **Versión del contrato**: `GET /api/info` devuelve `api` (entero, ahora `1`). Se sube
  solo con cambios incompatibles (quitar o renombrar campos, cambiar unidades). Añadir
  campos no sube la versión: la web debe ignorar los que no conozca. La web declara el
  rango que entiende (`API_MINIMA`..`VERSION_API` en `web/src/lib/api-estacion/tipos.ts`):
  una estación fuera de él se puede dar de alta, pero queda marcada como incompatible y
  no se le envían escrituras.
- **Tamaño**: el cuerpo de una petición no pasa de 4 KiB (2 KiB hasta el 0.51.0; salvo el
  firmware de `POST /api/ota`).
- **CORS**: no se envían cabeceras CORS. La web llama a las estaciones desde su servidor
  (rutas o acciones de Next.js), nunca desde el navegador.
- **Frecuencia**: el SCD40 da un dato cada 5 s. La web no debe consultar `/api/estado`
  más de una vez cada 5 s por estación; lo recomendado es cada 10 s. La web lo hace desde
  un único proceso de su servidor (`web/src/lib/recolector.ts`), cada 10 s, y además lee
  `/api/consignas` una vez por minuto, sin importar cuántos navegadores tengan el panel
  abierto. `/api/info` lo vuelve a pedir al primer sondeo, cada 10 minutos y cuando
  `uptime_s` baja, para refrescar nombre, versiones y capacidades. Si una estación no responde en 25 s, la web la muestra como desconectada.

## Descubrimiento por mDNS

Cada estación se anuncia con:

- **Nombre de host**: `setops-<nombre>.local` (p. ej. `setops-caja1.local`).
- **Servicio DNS-SD**: `_setops._tcp`, puerto 80, nombre de instancia `<nombre>`.
- **Registros TXT**:

| Clave | Ejemplo | Significado |
|---|---|---|
| `nombre` | `caja1` | Nombre de la estación |
| `mac` | `24:6F:28:A1:B2:C3` | MAC de la interfaz WiFi, identificador estable |
| `version` | `0.4.0` | Versión del firmware |
| `api` | `1` | Versión de este contrato |
| `ruta` | `/api` | Prefijo de la API |
| `auth` | `ninguna` | `ninguna`, o `token` si las escrituras lo piden (ver «Autenticación»). El token no se anuncia nunca |
| `capacidades` | `consignas,ota,diagnostico,ajustes,calibracion_co2,pausa,prueba,fuera_de_servicio,rafagas,historial,nombre,registro,deposito,sustrato,ventilador_pwm,polaridad,prueba_fuera_de_servicio,placa,correccion_sht45` | Las mismas cadenas que `capacidades` de `/api/info`, separadas por comas, en su orden y **mientras quepan**: una cadena TXT no pasa de 255 bytes con su clave, así que las últimas que no caben se quedan fuera (desde el 0.21.0, `salidas_extra`). La lista completa es la de `/api/info`. Falta en los firmwares anteriores a este campo |

`<nombre>`: de 1 a 24 caracteres `[a-z0-9-]`, sin guion al principio ni al final. De
fábrica son los 4 últimos dígitos hexadecimales de la MAC en minúsculas (p. ej. `b2c3`).
Se cambia en el portal de configuración del firmware (ver `firmware/README.md`) y, con la
capacidad `nombre`, con `PUT /api/nombre`, que vuelve a anunciar mDNS en marcha.

La web identifica cada estación por su **MAC**, no por la IP ni por el nombre: la IP
puede cambiar con DHCP y el nombre puede repetirse por error. Si mDNS no funciona en la
red, la estación se da de alta por IP y se comprueba con `GET /api/info`.

Prueba rápida desde Linux: `avahi-browse -rt _setops._tcp`.

## Endpoints

| Método | Ruta | Uso |
|---|---|---|
| `GET` | `/api/info` | Identidad de la estación |
| `GET` | `/api/estado` | Lecturas, actuadores y fallos |
| `GET` | `/api/historial` | Una muestra por minuto de las últimas 24 h, guardadas en la memoria de la estación |
| `GET` | `/api/registro` | Los últimos 16 arranques de la placa: motivo y cuánto estuvo encendida |
| `GET` | `/api/placa` | La ficha de la placa: chip, red, bus I²C y lo que contesta en él, sensores, salidas y pines ocupados |
| `GET` | `/api/consignas` | Consignas en uso |
| `PUT` | `/api/consignas` | Cambiar consignas |
| `GET` | `/api/ajustes` | Ajustes de la instalación (calentador, altitud, autocalibración del CO₂) |
| `PUT` | `/api/ajustes` | Cambiar ajustes de la instalación |
| `GET` | `/api/composicion` | Salidas de la estación (las cuatro de siempre y las añadidas), qué conmuta cada una, su polaridad y sus pines, y los pines de los sensores |
| `PUT` | `/api/composicion` | Cambiar conmutadores, polaridad y pines, y añadir o quitar salidas (con contraseña; reinicia) |
| `GET` | `/api/hora` | La hora de pared que tiene la placa |
| `PUT` | `/api/hora` | Ponerle la hora (la pone la web; solo la usa el horario de la luz) |
| `GET` | `/api/funciones` | Horario de la luz, recirculación del aire, bomba de rellenado, riego, deshumidificador, aparato de frío, pulsos de CO₂ y ciclo día y noche de las consignas |
| `PUT` | `/api/funciones` | Cambiar esos parámetros (sin reinicio) |
| `POST` | `/api/rellenado/rearmar` | Rearmar la bomba de rellenado bloqueada |
| `POST` | `/api/riego/desbloquear` | Quitar el bloqueo del riego (con contraseña) |
| `POST` | `/api/co2/desbloquear` | Quitar el bloqueo de la válvula de CO₂ (con contraseña) |
| `POST` | `/api/calibracion/co2` | Recalibrar el SCD40 con una concentración de CO₂ conocida |
| `POST` | `/api/pausa` | Empezar o alargar la pausa de mantenimiento (todo apagado unos minutos) |
| `DELETE` | `/api/pausa` | Terminar la pausa de mantenimiento |
| `GET` | `/api/servicio` | Si la caja está en servicio o fuera de servicio |
| `PUT` | `/api/servicio` | Poner la caja fuera de servicio (todo apagado hasta reactivarla) o reactivarla |
| `PUT` | `/api/nombre` | Cambiar el nombre de la estación (y su `setops-<nombre>.local`) |
| `POST` | `/api/prueba` | Encender una salida unos segundos para comprobar el cableado (con contraseña) |
| `GET` | `/api/manual` | Modo de cada salida de siempre: automático, encendida o apagada a mano |
| `PUT` | `/api/manual` | Encender o apagar a mano una salida, sin tiempo máximo, o devolverla a automático (con contraseña) |
| `GET` | `/api/luces` | Cada luz: si sigue su horario o está encendida o apagada a mano, y cuánto le queda |
| `PUT` | `/api/luces` | Encender o apagar una o varias luces a mano un tiempo, o devolverlas a su horario (con contraseña) |
| `PUT` | `/api/clave` | Cambiar o quitar la contraseña de actualización (con la actual) |
| `POST` | `/api/ota` | Actualizar el firmware por WiFi (con contraseña) |

### `GET /api/info`

Identidad de la estación. Es barato y no toca los sensores: sirve para el alta y como
comprobación de que la estación responde.

```http
GET /api/info HTTP/1.1
Host: setops-caja1.local
```

```json
{
  "nombre": "caja1",
  "mac": "24:6F:28:A1:B2:C3",
  "version": "0.4.0",
  "api": 1,
  "hardware": "esp32-devkit-38",
  "auth": "ninguna",
  "capacidades": ["consignas", "ota", "diagnostico", "ajustes", "calibracion_co2", "pausa", "prueba", "fuera_de_servicio", "rafagas", "historial", "nombre", "registro", "deposito", "sustrato", "ventilador_pwm", "polaridad", "prueba_fuera_de_servicio", "placa", "correccion_sht45"],
  "ota": {
    "habilitado": true,
    "particion": "app0",
    "confirmado": true
  }
}
```

Con la capacidad `modelos_sensor` lleva además, entre `capacidades` y `ota`, qué modelo hay en cada
hueco del bus I²C: `"sensores": {"sht45": {"modelo": "sht31"}, "scd40": {"modelo": "scd41"}}`.

| Campo | Tipo | Notas |
|---|---|---|
| `nombre` | string | Igual que en mDNS |
| `mac` | string | Mayúsculas, separada por `:` |
| `version` | string | SemVer del firmware |
| `api` | entero | Versión de este contrato |
| `hardware` | string | Placa para la que se compiló |
| `auth` | string | `ninguna` o `token`. Con `token`, `PUT /api/consignas`, `PUT /api/ajustes`, `PUT /api/servicio`, `PUT /api/nombre`, `POST /api/calibracion/co2` y `POST` y `DELETE /api/pausa` piden `Authorization: Bearer` (ver «Autenticación»). No habla de `POST /api/ota` ni de `POST /api/prueba`, que siempre piden la contraseña de actualización |
| `capacidades` | array de string | Lo que sabe hacer este firmware (ver «Capacidades» más abajo). Si falta, la web la trata como vacía |
| `sensores.sht45.modelo` | string | El sensor de temperatura y humedad **declarado** en `/api/composicion` con el que arrancó: `sht45`, `sht31` o `bme280`. Solo con `modelos_sensor`. La clave es el hueco y no cambia con el modelo |
| `sensores.scd40.modelo` | string \| null | El sensor de CO₂ que hay, **leído** de él: `scd40`, `scd41` o `scd43`. `null` si aún no se ha leído, si no se reconoce o si la caja no lo lleva. Solo con `modelos_sensor` |
| `ota.habilitado` | booleano | `true` si la estación tiene contraseña de actualización y admite `POST /api/ota`. La contraseña no se expone nunca. Desde el firmware `0.3.0`; si falta `ota`, la estación no se puede actualizar por WiFi |
| `ota.particion` | string \| null | Partición de aplicación en marcha: `app0` o `app1`. Cambia con cada actualización por WiFi |
| `ota.confirmado` | booleano | `false` durante los primeros 60 s de un firmware recién llegado por OTA: si se reinicia antes, vuelve el anterior |

#### Capacidades

`capacidades` dice qué partes opcionales de la API implementa el firmware que responde,
para que la web no tenga que deducirlo de `version`:

| Cadena | Significa |
|---|---|
| `consignas` | `GET` y `PUT /api/consignas` |
| `ota` | `POST /api/ota`. Que el firmware lo sepa hacer no quiere decir que esté activo: eso lo dice `ota.habilitado` |
| `diagnostico` | El grupo `diagnostico` de `GET /api/estado`: motivo del último reinicio, memoria libre y retraso del lazo |
| `ajustes` | `GET` y `PUT /api/ajustes`. Sin ella, el calentador solo se cambia en el portal del firmware |
| `calibracion_co2` | `POST /api/calibracion/co2`, y además el firmware envía al SCD40 `altitud_m` y `co2_autocalibracion` de `/api/ajustes` y lo cuenta en `sensores.scd40.configurado` de `GET /api/estado`. Sin ella esos dos ajustes solo se guardan |
| `pausa` | `POST` y `DELETE /api/pausa`, el grupo `pausa` de `GET /api/estado` y el motivo `pausa` de los actuadores |
| `fuera_de_servicio` | `GET` y `PUT /api/servicio`, el campo `fuera_de_servicio` de `GET /api/estado` y el motivo `fuera_de_servicio` de los actuadores. Sin ella la caja no se puede dejar sin regular |
| `rafagas` | Las consignas `humedad.rafaga_s` y `humedad.reposo_s` (nebulización por ráfagas con reposo, también en `ciclo.noche`) y el motivo `reposo` de los atomizadores. Sin ella `GET /api/consignas` no trae esos dos campos y `PUT` los rechaza como desconocidos. **Desde el 0.29.0 ya no se anuncia**: la ráfaga y el reposo pasan a los ajustes (`rafagas_caja`), y una web anterior que viera `rafagas` los mandaría en las consignas |
| `rafagas_caja` | La ráfaga y el reposo de la niebla son ajustes de la caja (desde el 0.29.0): `atomizadores_rafaga_s` y `atomizadores_reposo_s` de `/api/ajustes` (de fábrica 30 y 90), iguales con las consignas de día y con las de noche, y el motivo `reposo` de los atomizadores. Ya no van en `/api/consignas` ni en `ciclo.noche` de `/api/funciones` (un `PUT` con ellos se rechaza como campo desconocido). Se anuncia en lugar de `rafagas`, en su mismo sitio de la lista |
| `prueba` | `POST /api/prueba`, los grupos `prueba` y `actuadores.<id>.salida` de `GET /api/estado` y el motivo `prueba` de los actuadores. Que el firmware lo sepa hacer no quiere decir que se pueda usar: hace falta que la estación tenga contraseña de actualización (`ota.habilitado`) |
| `historial` | `GET /api/historial`: las muestras por minuto de las últimas 24 h que la estación guarda en memoria |
| `nombre` | `PUT /api/nombre`: cambiar el nombre de la estación sin pasar por el portal. Sin ella, el nombre solo se cambia en el portal de configuración (botón BOOT 3 s) |
| `registro` | `GET /api/registro` y `diagnostico.arranques` de `GET /api/estado`: los últimos arranques de la placa, guardados en la NVS |
| `placa` | `GET /api/placa`: la placa descrita por ella misma (chip, red, bus I²C con las direcciones que contestan, sensores detectados, salidas y pines reservados). Desde el 0.19.0. Sin ella la web solo sabe de la placa lo que traen `/api/info` y `/api/estado` |
| `diagnostico_red` | En `GET /api/placa`, lo que hace falta para saber por qué hay un hueco en el histórico (desde el 0.26.0): las caídas de la WiFi desde el arranque (`red.caidas`, `red.ultima_caida_s`, `red.sin_red_s` y `red.portales_sin_red`), los fallos de cada sensor por tipo (`sensores.<id>.fallos_por_tipo`) y las veces que se ha liberado el bus I²C (`i2c.recuperaciones`). Sin ella esos campos faltan |
| `deposito` | Sensor opcional de nivel del depósito: el ajuste `deposito_sensor` de `/api/ajustes`, el grupo `sensores.deposito` de `GET /api/estado`, el motivo `sin_agua` de los atomizadores y el fallo `{"sensor": "deposito", "codigo": "sin_agua"}`. Sin ella `GET /api/ajustes` no trae ese campo y `PUT` lo rechaza como desconocido |
| `sustrato` | Sonda opcional de temperatura del sustrato (DS18B20), solo informativa: el ajuste `sonda_sustrato` de `/api/ajustes`, el grupo `sensores.sustrato` de `GET /api/estado` y el fallo `{"sensor": "sustrato", …}`. No cambia la decisión de ningún actuador. Sin ella `GET /api/ajustes` no trae ese campo y `PUT` lo rechaza como desconocido |
| `ventilador_pwm` | Potencia del ventilador regulable por PWM: el ajuste `ventilador_potencia_pct` de `/api/ajustes`, y `actuadores.ventilador.potencia_pct` de `GET /api/estado` dice la potencia real en vez de solo `0` o `100`. Sin ella `GET /api/ajustes` no trae ese campo, `PUT` lo rechaza como desconocido y el ventilador es todo o nada |
| `polaridad` | La polaridad de cada salida es un ajuste guardado en la placa: `salidas_activas_bajo` de `/api/ajustes`. Sin ella se fija al compilar (entornos `esp32dev` y `esp32dev-reles`) y solo se ve en `actuadores.<id>.salida.activo_bajo` |
| `prueba_fuera_de_servicio` | `POST /api/prueba` se admite también con la caja fuera de servicio (desde el 0.17.0). Sin ella responde `409 fuera_de_servicio`. |
| `composicion` | `GET` y `PUT /api/composicion` (desde el 0.21.0): qué conmuta cada salida, aparte de su polaridad, y `salidas.<id>.conmutador` en `GET /api/placa`. Solo un MOSFET activo a nivel alto se regula por PWM: un relé, aunque sea activo a nivel alto (KY-019), nunca. Sin ella la placa supone que lo activo a nivel bajo es un relé y lo demás un MOSFET |
| `composicion_pines` | `PUT /api/composicion` cambia también los pines (desde el 0.21.0): `pin` y `pin_pulso` de cada salida, `sensores.deposito.pin`, `sensores.sustrato.pin` e `i2c.sda`/`i2c.scl`, validados contra la tabla de la DevKit de 38 pines; y el grupo `pines` (`libres_salida`, `solo_entrada`) de `GET /api/placa`. Los pines de `firmware/include/config.h` pasan a ser los de fábrica. Sin ella los pines son fijos y `PUT` rechaza `pin` como campo desconocido |
| `salidas_extra` | Salidas añadidas (desde el 0.21.0): `PUT /api/composicion` crea y quita salidas de las funciones `humedad`, `extraccion` y `calor` (y, con las capacidades de abajo, `luz`, `recirculacion` y `rellenado`; hasta 10 en total), que salen detrás de las cuatro de siempre en `actuadores` de `GET /api/estado`, en `salidas` de `GET /api/placa`, como columnas de `GET /api/historial` y en `POST /api/prueba`; y `actuadores.<id>.funcion` y `salidas.<id>.funcion` dicen qué hace cada una. Sin ella solo existen las cuatro de siempre |
| `hora` | `GET` y `PUT /api/hora` (desde el 0.21.0): la web pone la hora de pared con el desfase de su zona y el próximo cambio de hora; el grupo `hora` de `GET /api/estado`. Sin ella la placa no tiene hora y no hay luz con horario |
| `luz` | Salidas de la función `luz` (desde el 0.21.0) con su horario en `GET` y `PUT /api/funciones` (grupo `luz`), los motivos `horario`, `fuera_de_horario` y `sin_hora`, el fallo `{"sensor": "hora", "codigo": "sin_hora"}` y la prueba de 10 s |
| `recirculacion` | Salidas de la función `recirculacion` (desde el 0.21.0), el grupo `recirculacion` de `/api/funciones` y los motivos `recirculacion` y `niebla` |
| `rellenado` | Una salida de la función `rellenado` (bomba del depósito, desde el 0.21.0), el grupo `rellenado` de `/api/funciones` y de `GET /api/estado`, `POST /api/rellenado/rearmar`, el motivo `rellenando` y los fallos `{"sensor": "rellenado", "codigo": "sin_efecto"}` y `{"sensor": "rellenado", "codigo": "sin_flotador"}` |
| `ciclo` | Ciclo día y noche de las consignas en la placa (desde el 0.27.0): el grupo `ciclo` de `GET` y `PUT /api/funciones` (si está activo, a qué minuto empiezan el día y la noche y las consignas de noche) y el grupo `ciclo` de `GET /api/estado` (el tramo en vigor). Con él activo la placa regula de noche con esas consignas y de día con las de `/api/consignas`, sola y con su hora de pared; **sin hora, con las de día**. Sin ella el cambio de consignas de cada tramo lo hace la web con `PUT /api/consignas`, y con la web parada la caja se queda con las últimas que recibió |
| `correccion_sht45` | Corrección de calibración del SHT45 (desde el 0.20.0): los ajustes `correccion_humedad_pct` y `correccion_temperatura_c` de `/api/ajustes`, que se suman a lo que mide el sensor antes de publicarlo y de regular con ello, y el grupo `sensores.sht45.medido` de `GET /api/estado`, con lo medido sin corregir. Sin ella `GET /api/ajustes` no trae esos campos, `PUT` los rechaza como desconocidos y la estación publica y regula con lo que mide el sensor, tal cual |
| `correccion_sustrato` | Corrección de calibración de la sonda del sustrato (desde el 0.28.0): el ajuste `correccion_sustrato_c` de `/api/ajustes`, que se suma a cada lectura válida de la DS18B20 antes de publicarla, y el grupo `sensores.sustrato.medido` de `GET /api/estado`, con lo medido sin corregir. La sonda sigue sin entrar en ninguna decisión. Sin ella `GET /api/ajustes` no trae ese campo, `PUT` lo rechaza como desconocido y la estación publica lo que mide la sonda, tal cual |
| `manual` | Modo manual de las cuatro salidas de siempre (desde el 0.22.0): `GET` y `PUT /api/manual`, el grupo `manual` de `GET /api/estado`, el motivo `manual` de los actuadores y el error `409 manual` de `POST /api/prueba`. Encender a mano no tiene tiempo máximo: ver «Modo manual» en las salvaguardas |
| `autoajuste_rafaga` | El ajuste `atomizadores_autoajuste` de `/api/ajustes` (de fábrica `true`) y el grupo `autoajuste` de `GET /api/estado`: la caja calcula cada ráfaga de niebla para llegar al objetivo de humedad sin pasarse y aprende cuánto sube (ver «Autoajuste de la ráfaga» en `GET /api/consignas`). Sin ella `GET /api/ajustes` no trae ese campo, `PUT` lo rechaza como desconocido y las ráfagas son siempre de `rafaga_s` (desde el 0.23.0) |
| `nvs` | El grupo `nvs` de `GET /api/placa` (entradas usadas y libres de la NVS y el último error al escribir en ella) y, en los `500 error_interno` por no poder guardar, el código del ESP-IDF en `detalles` como `{"campo": "nvs", "motivo": "ESP_ERR_…"}` (desde el 0.22.0) |
| `cambiar_clave` | `PUT /api/clave` (desde el 0.30.0): cambiar o quitar la contraseña de actualización con la actual, sin pasar por el portal. Sin ella la ruta responde `404` y la contraseña solo se cambia o se quita en el portal de configuración (botón BOOT 3 s) |
| `piezas_ausentes` | Piezas que la caja no lleva (desde el 0.31.0): `PUT /api/composicion` admite `instalada` también en las cuatro salidas de siempre y `sensores.scd40.instalado`, y `GET /api/estado` trae `sensores.scd40.instalado`. Lo no instalado no se conmuta nunca, no da fallo y deja libre su pin (ver «Piezas que la caja no lleva»). Sin ella los atomizadores, el ventilador y el SCD40 existen siempre: `PUT /api/composicion` responde `422` a esos campos y una caja sin SCD40 lleva siempre el fallo `scd40` |
| `lazos_apagables` | Lazos que se apagan desde las consignas (desde el 0.32.0): `regular` en `humedad`, `co2`, `temperatura` y `renovacion` de `/api/consignas` y de `ciclo.noche`, el motivo `sin_regular` y los rangos para plantas (ver «Lazos que se pueden apagar»). Sin ella `regular` es un campo desconocido (`422`) y los rangos son los de antes («Rangos válidos») |
| `maximos_clima` | Máximos de humedad y de temperatura que ventilan (desde el 0.33.0): `humedad.maxima_pct` y `temperatura.maxima_c` (número o `null`) en `/api/consignas` y en `ciclo.noche`, los motivos `humedad_alta` y `temperatura_alta`, y los fallos `humedad_maxima` y `temperatura_maxima` (ver «Máximos que ventilan»). Sin ella son campos desconocidos (`422`) |
| `luz_regulable` | Luz regulada por PWM y cortada por temperatura (desde el 0.34.0): `luz.brillo_pct`, `luz.rampa_min` y `luz.corte_c` en `/api/funciones`; `salidas.<id>.pide_pwm` y `salidas.<id>.calienta` en `/api/composicion`; `potencia_pct` en la luz y la recirculación de `GET /api/estado`; y en la luz los motivos `sobretemperatura` y `fallo_sensor` y el fallo `sobretemperatura` (ver «Luz» en las salvaguardas). Sin ella son campos desconocidos (`422`), la luz y la recirculación son todo o nada y ninguna temperatura apaga la luz |
| `potencia_propia` | Una potencia por cada ventilador añadido, de extracción o recirculación (desde el 0.34.0): el grupo `potencias` de `/api/funciones`. `ventilador_potencia_pct` de `/api/ajustes` queda para el ventilador de siempre. Sin ella los de extracción añadidos giran a `ventilador_potencia_pct` |
| `bh1750` | Sensor de luz BH1750 opcional, solo informativo (desde el 0.35.0): el grupo `sensores.bh1750` de `GET /api/estado`, su ficha en `GET /api/placa` y el fallo `{"sensor": "bh1750", …}`. La capacidad dice que el firmware lo conoce, no que haya uno conectado: eso lo dice el grupo, que solo sale si la placa lo ha encontrado en el bus. No cambia la decisión de ninguna salida |
| `suelo` | Hasta dos sondas capacitivas de humedad del suelo, informativas salvo la que use el riego (desde el 0.36.0): `sensores.suelo_1.pin` y `sensores.suelo_2.pin` en `/api/composicion` (`null`, la caja no la lleva), los grupos `sensores.suelo_1` y `sensores.suelo_2` de `GET /api/estado`, su ficha en `GET /api/placa`, los fallos `{"sensor": "suelo_1", …}` y la calibración en `GET`/`PUT /api/calibracion/suelo`. No son la sonda `sustrato`, que mide temperatura. Solo la capacidad `riego` las usa para decidir |
| `riego` | Riego del suelo con una bomba o una electroválvula (desde el 0.37.0): una salida de la función `riego`, el grupo `riego` de `/api/funciones` y de `GET /api/estado`, el flotador opcional de la bandeja (`sensores.bandeja` en `/api/composicion`, `GET /api/estado` y `GET /api/placa`), `POST /api/riego/desbloquear`, los motivos `regando`, `tope_diario` y `bandeja_con_agua` y los fallos `{"sensor": "riego", …}` y `{"sensor": "bandeja", …}` (ver «Riego» en las salvaguardas). Sin ella la función `riego` y `sensores.bandeja` responden `422` |
| `modelos_sensor` | Otros modelos de sensor (desde el 0.38.0): `sensores.sht45.modelo` en `/api/composicion` (SHT45, SHT31 o BME280) y el modelo de los dos sensores del bus en `GET /api/info` (`sensores`) y `GET /api/placa` (`modelo`, y `presion_hpa` con un BME280). Las claves `sht45` y `scd40` siguen siendo las mismas en toda la API, también en `fallos`: nombran el hueco, no el modelo. Sin ella el sensor de temperatura y humedad es un SHT45 y `sensores.sht45` responde `422` |
| `secado` | Deshumidificador (desde el 0.39.0): una salida de la función `secado`, el grupo `secado` de `/api/funciones`, el motivo `ventilando` y el fallo `sin_efecto` con el id de esa salida (ver «Deshumidificador» en las salvaguardas). Enciende por `humedad.maxima_pct`, así que pide además `maximos_clima`. Sin ella la función y el grupo `secado` responden `422` |
| `frio` | Aparato de frío (desde el 0.40.0): una salida de la función `frio` con su `aparato` en `/api/composicion`, el grupo `frio` de `/api/funciones`, los motivos `minimo_compresor`, `temperatura_minima` y `calentando`, y el fallo `sin_efecto` con el id de esa salida (ver «Aparato de frío» en las salvaguardas). Enciende por `temperatura.maxima_c`, así que pide además `maximos_clima`. Sin ella la función, el campo `aparato` y el grupo `frio` responden `422` |
| `co2` | CO₂ para plantas (desde el 0.41.0): una salida de la función `co2`, `co2.minimo_ppm` en las consignas (también en `ciclo.noche`), el grupo `co2` de `/api/funciones` y de `GET /api/estado`, `POST /api/co2/desbloquear`, los motivos `co2_bajo`, `sin_luz`, `lectura_dudosa` y `sin_extraccion`, y los fallos con el id de esa salida (ver «CO₂ para plantas» en las salvaguardas). Sin ella la función, el grupo y `co2.minimo_ppm` responden `422` |
| `ph_ec` | Sondas de pH y de conductividad del agua, solo informativas (desde el 0.42.0): los grupos `sensores.ph` y `sensores.ec` de `GET /api/estado` y `GET /api/placa` si la placa las encuentra, sus fallos, el ajuste `sonda_sustrato_en` de `/api/ajustes` y `/api/calibracion/agua`. No van en la composición ni hay que activarlas, y no hay ninguna salida que dosifique. Sin ella no salen, el ajuste responde `422` y la ruta, `404` |
| `luz_apagada` | Luz siempre apagada (desde el 0.43.0): `luz.apagada` en `GET` y `PUT /api/funciones`. Sin ella el campo no sale y responde `422`: lo más parecido es el tramo mínimo, de 1 min al día |
| `luz_por_canal` | Una programación por cada luz (desde el 0.44.0): el grupo `luces` de `/api/funciones`, con su horario, su brillo, su rampa y su `apagada`. Sin ella el grupo no sale y responde `422`: todas las luces siguen `luz` |
| `recuperacion_red` | Lo que hace la placa para volver a la WiFi (desde el 0.45.0): el grupo `red.recuperacion` de `GET /api/placa`, con los reintentos, los reinicios de la radio, el último error, los aparatos conectados al portal y la última caída larga, que sobrevive a un reinicio y a un corte de luz. Sin ella el grupo no sale |
| `luces_a_mano` | Encender o apagar una luz a mano un tiempo (desde el 0.46.0): `GET` y `PUT /api/luces`, el grupo `luces_a_mano` de `GET /api/estado`, el motivo `manual` en las luces y el `409 manual` al probar una luz que está a mano |
| `humedad_vpd` | Regular la humedad por VPD (desde el 0.47.0): `humedad.modo` y `humedad.vpd_objetivo_kpa` en `/api/consignas` y en `ciclo.noche` de `/api/funciones`, y el grupo `humedad_objetivo` de `GET /api/estado` (ver «Humedad por VPD») |
| `clima_2` | Segundo sensor de temperatura y humedad, opcional (desde el 0.48.0; dentro de la caja, **solo informativo**): `sensores.clima_2` en `/api/composicion` (`instalado`, `modelo` y `sitio`), su grupo en `GET /api/estado` y su ficha en `GET /api/placa` (los dos, solo si está declarado), el fallo `{"sensor": "clima_2", …}`, las columnas `clima_2_temperatura_c` y `clima_2_humedad_pct` de `GET /api/historial` y su corrección de calibración en `/api/ajustes` (`correccion_humedad_2_pct` y `correccion_temperatura_2_c`). La capacidad dice que el firmware lo conoce, no que la caja lo lleve. No entra en `control.*`, no sustituye al sensor principal y, por sí sola, no cambia la decisión de ninguna salida, esté bien, caído o diga otra cosa que el principal (con `aire_exterior`, el declarado fuera de la caja sí quita una ventilación, y con `desacuerdo_clima`, el de dentro quita encendidos a la niebla y al calor: filas siguientes). Sin ella `sensores.clima_2` responde `422` |
| `aire_exterior` | No ventilar por un máximo cuando el aire de fuera no lo bajaría (desde el 0.49.0): con `sensores.clima_2` declarado con `sitio: "exterior"` y dando lecturas, la extracción por `humedad_alta` o `temperatura_alta` no enciende si fuera el aire no es más seco (en humedad absoluta) o más fresco. El motivo `exterior_no_ayuda` en las salidas de extracción y el grupo `aire_exterior` de `GET /api/estado` (ver «Aire de fuera» en `GET /api/consignas`). **Solo quita encendidos por un máximo**: el CO₂, la renovación y todo lo demás siguen igual, y sin ese sensor, con él caído o con su lectura vieja la caja hace lo de siempre. Sin ella, el sensor de fuera solo informa |
| `desacuerdo_clima` | Con dos sensores de clima que no coinciden, nebulizar y calentar solo si los dos lo piden (desde el 0.50.0): con `sensores.clima_2` declarado con `sitio: "caja"` y dando lecturas, si la humedad (o la temperatura) de los dos discrepa de forma sostenida, los atomizadores (o los calentadores) solo encienden si el principal lo pide como siempre **y** el segundo está por debajo del objetivo. El motivo `sensores_en_desacuerdo` en esas salidas y el grupo `desacuerdo_clima` de `GET /api/estado` (ver «Sensores de clima en desacuerdo» en las salvaguardas). **Solo quita encendidos**: el segundo no enciende nada ni sustituye al principal, la ventilación, el frío, el deshumidificador, el CO₂, el riego, el modo manual y la prueba de salidas no lo miran, y sin ese sensor, con él caído o con su lectura vieja la caja hace lo de siempre. Sin ella, el segundo sensor de la caja solo informa |
| `recirculacion_continua` | Recirculación siempre encendida (desde el 0.51.0): `recirculacion.continua` en `GET` y `PUT /api/funciones` y el motivo `continua` en las salidas de esa función. Sin ella el campo no sale y responde `422`: solo va por ciclos, con el tiempo máximo y la pausa del ventilador |
| `tramos` | Más de dos tramos al día en el ciclo de las consignas (desde el 0.52.0): `ciclo.tramos` en `GET` y `PUT /api/funciones` (hasta 4 tramos de más, cada uno con su `desde_min` y sus `consignas` completas; con el día y la noche, 6 al día) y `ciclo.extra` en `GET /api/estado` (el tramo de más que rige, o `null`). Sin tramos de más, el ciclo es el de día y noche de siempre. Sin ella la caja solo distingue día y noche: la web le manda esos dos tramos del perfil y lo dice |

Reglas:

- **Cada función nueva de la API añade su cadena** a esta tabla y a
  `setops::CAPACIDADES` (`firmware/lib/setops_core/src/api.h`) en el mismo PR. Añadir una
  capacidad no sube `api`.
- **La web decide por estas cadenas qué ofrece** (botones, formularios), no por la
  versión del firmware. Las que no conozca las ignora.
- Si `capacidades` falta (firmware anterior a este campo), la web la trata como una lista
  vacía y no ofrece nada opcional.
- Las cadenas son en minúsculas, `snake_case`, sin tildes, y no se reutilizan con otro
  significado.
- El TXT de mDNS no pasa de 255 bytes: las capacidades que no caben (hoy desde
  `salidas_extra`) solo salen en `/api/info`.
- El simulador de la web (`web/simulador/`) solo anuncia las que implementa: hoy todas
  las de esta tabla. Imita también un firmware sin la composición (`--sin-composicion`),
  sin pines ni salidas añadidas (`--sin-salidas-extra`), anterior a la hora, la luz, la
  recirculación y la bomba (`--sin-hora`), con salidas añadidas al arrancar
  (`--salida-extra ID:FUNCION:PIN`) y con el flotador roto, que se lee siempre «sin agua»
  (`--flotador-roto`). Reproduce también el
  actuador sin efecto (`npm run simulador -- --sin-agua`), un firmware anterior a las
  ráfagas (`--sin-rafagas`), uno que no sabe cambiar el nombre (`--sin-nombre`), uno sin
  la ficha de la placa (`--sin-placa`), uno sin sensor de nivel (`--sin-deposito`), sin
  potencia regulable del ventilador (`--sin-ventilador-pwm`), con la polaridad fijada al
  compilar (`--sin-polaridad`), uno anterior al 0.17.0 que no deja probar fuera de
  servicio (`--sin-prueba-fuera`) y uno sin la corrección del SHT45
  (`--sin-correccion`; con `--sesgo-sht45` su sensor mide de más, para probarla). De fábrica
  imita el 0.29.0, con la ráfaga y el reposo en los ajustes (`rafagas_caja`); con
  `--sin-rafagas-caja`, uno anterior, con la ráfaga en las consignas (`rafagas`).

### `GET /api/estado`

Fotografía del momento: lecturas de los sensores, qué hace cada actuador y qué falla.

```http
GET /api/estado HTTP/1.1
Host: setops-caja1.local
```

Respuesta con todo en orden:

```json
{
  "nombre": "caja1",
  "mac": "24:6F:28:A1:B2:C3",
  "version": "0.4.0",
  "uptime_s": 86412,
  "wifi_rssi_dbm": -61,
  "sensores": {
    "sht45": {
      "ok": true,
      "temperatura_c": 21.4,
      "humedad_pct": 91.2,
      "edad_s": 2
    },
    "scd40": {
      "ok": true,
      "co2_ppm": 734,
      "temperatura_c": 21.9,
      "humedad_pct": 88.5,
      "edad_s": 3
    }
  },
  "control": {
    "temperatura_c": 21.4,
    "humedad_pct": 91.2,
    "co2_ppm": 734
  },
  "actuadores": {
    "atomizador_a": {
      "instalado": true,
      "encendido": false,
      "motivo": "en_consigna",
      "encendido_s": 0,
      "bloqueo_restante_s": 0
    },
    "atomizador_b": {
      "instalado": true,
      "encendido": false,
      "motivo": "en_consigna",
      "encendido_s": 0,
      "bloqueo_restante_s": 0
    },
    "ventilador": {
      "instalado": true,
      "encendido": true,
      "potencia_pct": 100,
      "motivo": "renovacion",
      "encendido_s": 37,
      "bloqueo_restante_s": 0
    },
    "calentador": {
      "instalado": true,
      "encendido": false,
      "motivo": "en_consigna",
      "encendido_s": 0,
      "bloqueo_restante_s": 0
    }
  },
  "fallos": []
}
```

La misma caja con el SHT45 caído y un calentador que agotó su tiempo máximo antes del
fallo:

```json
{
  "nombre": "caja1",
  "mac": "24:6F:28:A1:B2:C3",
  "version": "0.4.0",
  "uptime_s": 90121,
  "wifi_rssi_dbm": -63,
  "sensores": {
    "sht45": {
      "ok": false,
      "temperatura_c": null,
      "humedad_pct": null,
      "edad_s": 74
    },
    "scd40": {
      "ok": true,
      "co2_ppm": 812,
      "temperatura_c": 19.8,
      "humedad_pct": 86.1,
      "edad_s": 4
    }
  },
  "control": {
    "temperatura_c": null,
    "humedad_pct": null,
    "co2_ppm": 812
  },
  "actuadores": {
    "atomizador_a": {
      "instalado": true,
      "encendido": false,
      "motivo": "fallo_sensor",
      "encendido_s": 0,
      "bloqueo_restante_s": 0
    },
    "atomizador_b": {
      "instalado": true,
      "encendido": false,
      "motivo": "fallo_sensor",
      "encendido_s": 0,
      "bloqueo_restante_s": 0
    },
    "ventilador": {
      "instalado": true,
      "encendido": true,
      "potencia_pct": 100,
      "motivo": "co2_alto",
      "encendido_s": 12,
      "bloqueo_restante_s": 0
    },
    "calentador": {
      "instalado": true,
      "encendido": false,
      "motivo": "tiempo_maximo",
      "encendido_s": 0,
      "bloqueo_restante_s": 410
    }
  },
  "fallos": [
    {
      "sensor": "sht45",
      "codigo": "sin_respuesta",
      "mensaje": "El SHT45 no responde en 0x44",
      "desde_s": 90047
    }
  ]
}
```

#### Campos

| Campo | Tipo | Notas |
|---|---|---|
| `nombre`, `mac`, `version` | string | Como en `/api/info`, para no tener que cruzar llamadas. `mac` dice quién responde aunque la IP haya cambiado de dueño. Falta en los firmwares anteriores a este campo |
| `uptime_s` | entero | Segundos desde el arranque. Si baja, la estación se reinició |
| `wifi_rssi_dbm` | entero \| null | Intensidad de la señal WiFi |
| `sensores.<sensor>.ok` | booleano | `false` si el sensor está caído (3 lecturas fallidas seguidas, o `saturado` desde el primer aviso) o si su última lectura válida tiene más de 30 s. Uno o dos fallos sueltos no lo cambian: mientras tanto vale la última lectura válida, nunca más vieja de 30 s |
| `sensores.<sensor>.edad_s` | entero \| null | Segundos desde la última lectura válida; `null` si nunca la hubo |
| `sensores.sht45.temperatura_c`, `humedad_pct` | número \| null | `null` si `ok` es `false`. Con la capacidad `correccion_sht45` llevan ya sumada la corrección de calibración de `/api/ajustes` (`correccion_temperatura_c` y `correccion_humedad_pct`), con un decimal y la humedad recortada a 0–100: es el valor que se publica, el que usa el lazo (`control.*`) y el que guarda `GET /api/historial` |
| `sensores.sht45.medido` | objeto | Lo que mide el sensor **sin corregir**: `{"temperatura_c": 21.4, "humedad_pct": 91.2}`, detrás de `edad_s` (los ejemplos de arriba no lo muestran). Con la corrección a 0 coincide con lo publicado. Los dos valen `null` si `ok` es `false`: una corrección no convierte una lectura inválida en válida, y ni el fallo del sensor ni su saturación (que se decide con lo medido) dependen de ella. Solo con la capacidad `correccion_sht45` |
| `sensores.scd40.instalado` | booleano | Con `piezas_ausentes`: `false` si la caja se declaró sin SCD40 (`sensores.scd40.instalado` de `/api/composicion`). Entonces `ok` es `false`, las lecturas, `edad_s` y `control.co2_ppm` son `null`, `configurado` es `false` y **no hay fallo `scd40`**. Si falta el campo (firmware anterior), la caja lo lleva |
| `sensores.scd40.co2_ppm` | entero \| null | `null` si `ok` es `false` |
| `sensores.scd40.temperatura_c`, `humedad_pct` | número \| null | Solo de contraste: el SCD40 mide mal la HR por encima del ~90 % |
| `sensores.deposito` | objeto | Sensor opcional de nivel del depósito (interruptor de flotador), detrás de `scd40` (los ejemplos de arriba no lo muestran). Solo con la capacidad `deposito`. `instalado` es el ajuste `deposito_sensor`; `ok` es «hay agua», ya filtrado (ver «Depósito sin agua» en las salvaguardas), y `null` si la caja no lo lleva. No tiene `edad_s` ni medidas. Ejemplos: `{"instalado": true, "ok": false}`, `{"instalado": false, "ok": null}` |
| `sensores.sustrato` | objeto | Sonda opcional de temperatura del sustrato (DS18B20 en el GPIO 4), al final de `sensores` (los ejemplos de arriba no lo muestran). **Solo sale con la capacidad `sustrato` y el ajuste `sonda_sustrato` activado**: con el ajuste apagado el estado es el de antes, sin este grupo. Es solo informativa: no entra en `control.*` y ningún actuador la mira. `ok` y `edad_s` son como los de los otros sensores (se pide una medida cada 5 s; 3 lecturas malas seguidas o 30 s sin una válida la dan por caída); `temperatura_c` es la última lectura válida en °C, `null` si `ok` es `false`. Se descartan las lecturas imposibles: −127 °C (la sonda no contesta), los 85 °C con los que arranca sin haber medido y lo que quede fuera de −55 a 125 °C. Ejemplos: `{"ok": true, "temperatura_c": 24.5625, "edad_s": 2}`, `{"ok": false, "temperatura_c": null, "edad_s": null}`. Con la capacidad `correccion_sustrato`, `temperatura_c` lleva ya sumada la corrección `correccion_sustrato_c` de `/api/ajustes` (redondeada a cuatro decimales; con la corrección a 0, la lectura tal cual) |
| `sensores.sustrato.medido` | objeto | Lo que mide la sonda **sin corregir**: `{"temperatura_c": 20.0625}`, detrás de `edad_s`. Con la corrección a 0 coincide con lo publicado; vale `null` si `ok` es `false`. Solo con la capacidad `correccion_sustrato` (desde el 0.28.0). Ejemplo con `correccion_sustrato_c: 4.3`: `{"ok": true, "temperatura_c": 24.3625, "edad_s": 2, "medido": {"temperatura_c": 20.0625}}` |
| `sensores.bh1750` | objeto | Sensor opcional de luz BH1750, detrás de `sustrato` y al final de `sensores` (los ejemplos de arriba no lo muestran). No hay ajuste que lo active: la placa lo busca en 0x23 y en 0x5C al arrancar y cada minuto. **Solo sale si lo ha encontrado desde que arrancó** (capacidad `bh1750`); sin él no hay grupo ni fallo. Es solo informativo: no entra en `control.*` y ninguna salida lo mira. `ok` y `edad_s` son como los de los otros sensores (se mide cada 5 s; 3 lecturas sin respuesta seguidas o 30 s sin una válida lo dan por caído); `luz_lux` es la última lectura en lux, con un decimal, de 0 a 54612,5 (el tope del sensor: con más luz se queda ahí), y `null` si `ok` es `false`. Ejemplos: `{"ok": true, "luz_lux": 8240.8, "edad_s": 2}`, `{"ok": false, "luz_lux": null, "edad_s": 95}` |
| `sensores.clima_2` | objeto | El segundo sensor de temperatura y humedad (un SHT31 en la 0x45 o un BME280), entre `sht45` y `scd40` (los ejemplos de arriba no lo muestran). **Solo sale si la composición con la que arrancó lo declara** (`sensores.clima_2.instalado` de `/api/composicion`, capacidad `clima_2`); sin él no hay grupo ni fallo y el estado es el de antes. No entra en `control.*` y no sustituye al principal si este se cae. Dentro de la caja (`sitio: "caja"`) no enciende nada; con la capacidad `desacuerdo_clima`, si no coincide con el principal de forma sostenida, la niebla y el calor solo encienden si los dos lo piden (grupo `desacuerdo_clima`), y sin ella **solo informa**. Que se caiga o se sature no cambia ninguna decisión del lazo: la caja sigue como sin él. Fuera (`sitio: "exterior"`), con la capacidad `aire_exterior`, su lectura sirve para no ventilar por un máximo cuando no ayuda (grupo `aire_exterior`); caído, la caja ventila a ciegas como sin él. `modelo` (`sht31` o `bme280`) y `sitio` (`caja` o `exterior`) son los declarados. `ok` y `edad_s`, como en los otros sensores; se mide cada 5 s, y una humedad clavada en el 100 % durante 60 s lo da por `saturado`. `temperatura_c` y `humedad_pct` llevan ya sumada su corrección de calibración (`correccion_temperatura_2_c` y `correccion_humedad_2_pct` de `/api/ajustes`) y `medido` trae lo que mide sin corregir; todo `null` si `ok` es `false`, nunca el último valor. Ejemplos: `{"modelo": "sht31", "sitio": "caja", "ok": true, "temperatura_c": 25.7, "humedad_pct": 77.7, "edad_s": 4, "medido": {"temperatura_c": 25.4, "humedad_pct": 79.2}}`, `{"modelo": "bme280", "sitio": "exterior", "ok": false, "temperatura_c": null, "humedad_pct": null, "edad_s": null, "medido": {"temperatura_c": null, "humedad_pct": null}}`. La presión de un BME280 de segundo no se publica ni compensa el sensor de CO₂ |
| `sensores.suelo_1`, `sensores.suelo_2` | objeto | Sondas opcionales de humedad del suelo, detrás de `bh1750` y al final de `sensores` (los ejemplos de arriba no las muestran). **Cada una solo sale si la caja la lleva**, es decir, si la composición con la que arrancó le da un pin (capacidad `suelo`). No entran en `control.*`; solo el riego mira la que tenga elegida (`riego.sonda` de `/api/funciones`). `humedad_pct` va de 0 (su punto seco, al aire) a 100 (el mojado, en agua), con un decimal, y es `null` si `ok` es `false` **o si está sin calibrar** (`calibrada: false`): sin calibrar puede estar `ok`. `lectura_mv` es lo último medido en milivoltios, valga o no: sirve para calibrar y para saber qué le pasa a una que falla; `null` hasta la primera medida. `ok` y `edad_s`, como en los otros sensores: se mide cada 5 s con la mediana de 15 muestras, y 3 medidas malas seguidas (15 s) la dan por caída. Ejemplos: `{"ok": true, "humedad_pct": 43.5, "edad_s": 2, "calibrada": true, "lectura_mv": 2119}`, `{"ok": false, "humedad_pct": null, "edad_s": 95, "calibrada": true, "lectura_mv": 142}` |
| `sensores.ph`, `sensores.ec` | objeto | Sondas opcionales de pH y de conductividad (EC) del agua, detrás de `suelo_2` y al final de `sensores` (los ejemplos de arriba no las muestran). **Cada una solo sale si la placa la ha encontrado** en el bus I²C desde que arrancó (la busca al arrancar y cada 60 s); solo con la capacidad `ph_ec`. **Solo informan**: ninguna salida las mira. `ph` (dos decimales, de 0 a 14) y `ec_us_cm` (µS/cm, un decimal) son `null` si `ok` es `false`. `compensacion_c` es la temperatura del agua con la que se ha compensado la lectura, la de la DS18B20 con `sonda_sustrato_en: "deposito"`; `null`, no hay y se han usado 25 °C. `puntos_calibracion`, los que dice la sonda que tiene: `0`, sin calibrar (la lectura sale igual, pero no es de fiar); `null`, aún no lo ha dicho. Se mide cada 30 s; un fallo se reintenta a los 10 s, y 3 seguidos o 120 s sin lectura válida la dan por caída. Ejemplos: `"ph": {"ok": true, "ph": 6.02, "edad_s": 12, "puntos_calibracion": 3, "compensacion_c": 18.44}`, `"ec": {"ok": true, "ec_us_cm": 1413.3, "edad_s": 12, "puntos_calibracion": null, "compensacion_c": null}` |
| `sensores.bandeja` | objeto | Flotador opcional de la bandeja del riego, el último de `sensores`. Solo sale si la composición con la que arrancó le da un pin (capacidad `riego`). `ok` es «seca», ya filtrado; `false`, con agua o con el flotador suelto (ver «Riego» en las salvaguardas). Ejemplo: `{"instalado": true, "ok": true}` |
| `sensores.scd40.configurado` | booleano | `true` si el sensor aceptó `altitud_m` y `co2_autocalibracion` de `/api/ajustes` tal como están ahora. `false` al arrancar, durante los segundos que tarda en aplicarse un cambio y mientras el sensor no contesta: hasta entonces mide con lo que tuviera (de fábrica, altitud 0 y autocalibración activa). Solo con la capacidad `calibracion_co2`; va detrás de `edad_s` (los ejemplos de arriba no lo muestran) |
| `control.*` | número \| null | Los valores que usa el lazo de control. HR y temperatura salen del SHT45 (ya corregidas, con la capacidad `correccion_sht45`), CO₂ del SCD40. `null` = esa variable no se controla ahora |
| `actuadores` | objeto | Un actuador por salida, por su id: **las cuatro de siempre siempre y primero** (`atomizador_a`, `atomizador_b`, `ventilador`, `calentador`, con `instalado: false` si la caja no lo lleva) y, con la capacidad `salidas_extra`, detrás las añadidas en `PUT /api/composicion`, en su orden y con la misma forma. Quien lea el estado ha de aceptar ids que no conoce |
| `actuadores.<id>.funcion` | string | Qué hace: `humedad`, `extraccion`, `calor`, `luz`, `recirculacion`, `rellenado`, `riego`, `secado`, `frio` o `co2` (`/api/composicion`). Va detrás de `encendido` (o de `potencia_pct`). Solo con la capacidad `salidas_extra` |
| `actuadores.<id>.instalado` | booleano | `false` si la caja no tiene esa pieza (el calentador: `calentador_instalado` de `/api/ajustes`; con `piezas_ausentes`, cualquiera de las cuatro de siempre: `instalada` en `/api/composicion`). Sin instalar no lleva el grupo `salida`. Un actuador no instalado va siempre apagado con `motivo: "no_instalado"` |
| `actuadores.<id>.encendido` | booleano | Estado real de la salida |
| `actuadores.ventilador.potencia_pct` | entero 0–100 | `0` si está apagado. Lo tienen el ventilador y las salidas de extracción añadidas y, con `luz_regulable`, también las de recirculación y luz. Una añadida que no se regula, `100` encendida. Un ventilador añadido que se regula gira a la suya de `potencias` (`/api/funciones`; sin `potencia_propia`, a `ventilador_potencia_pct`) y una luz, al brillo de ese momento: `luz.brillo_pct` o menos durante la rampa. Con la capacidad `ventilador_pwm`, encendido vale la potencia a la que gira: el ajuste `ventilador_potencia_pct` de `/api/ajustes` (de 30 a 100), sea cual sea el motivo (también en la prueba de salidas), o `100` si la salida no se puede regular (su conmutador no es un MOSFET activo a nivel alto, ver `/api/composicion`). No cuenta el medio segundo al 100 % con el que arranca el motor en cada encendido. Sin esa capacidad es todo o nada: `0` o `100` |
| `actuadores.<id>.motivo` | string | Por qué está como está (tabla de abajo) |
| `actuadores.<id>.encendido_s` | entero | Segundos que lleva encendido en este tramo; `0` si está apagado |
| `actuadores.<id>.bloqueo_restante_s` | entero | Segundos que le quedan de pausa de seguridad o, con `motivo: "sin_efecto"`, del bloqueo largo; `0` si no está bloqueado |
| `actuadores.<id>.salida` | objeto | La salida de ese actuador en la placa, para comprobar el cableado. Solo con la capacidad `prueba`; va detrás de `bloqueo_restante_s` (los ejemplos de arriba no lo muestran). Ejemplo: `{"pin": 27, "activo_bajo": true, "nivel": "alto"}` |
| `actuadores.<id>.salida.pin` | entero | GPIO del ESP32 (en los atomizadores, el de la alimentación de la placa) |
| `actuadores.<id>.salida.activo_bajo` | booleano | `true` si la salida se activa con el pin a nivel bajo (módulos de relé sin puente H/L). Es la polaridad que usan los pines desde el último arranque: con la capacidad `polaridad`, el ajuste `salidas_activas_bajo` de `/api/ajustes` que había guardado entonces; sin ella, la del binario |
| `actuadores.<id>.salida.nivel` | string | `alto` o `bajo`: el nivel que el firmware pone ahora en el pin según `encendido` y `activo_bajo`. No es una medida: es lo que hay que leer con un polímetro entre el pin y masa |
| `fallos` | array | Fallos activos de los sensores: los que ponen `ok` a `false` (3 seguidos, `saturado` o 30 s sin lectura válida). Los sueltos no aparecen. Delante de ellos, si no contesta ninguno y las líneas del bus I²C están mal, el diagnóstico del bus (`sensor: "bus"`, ver «Diagnóstico del bus I²C» más abajo). Detrás, el depósito sin agua (`sensor: "deposito"`, solo con el sensor de nivel) y la sonda del sustrato que falla (`sensor: "sustrato"`, solo con el ajuste `sonda_sustrato`; es un aviso: no apaga ni bloquea nada) y el sensor de luz que contestaba y ha dejado de hacerlo (`sensor: "bh1750"`, también solo un aviso), el segundo sensor de clima declarado que falla (`sensor: "clima_2"`, igual: la caja sigue regulando con el principal), las sondas de humedad del suelo que fallan (`sensor: "suelo_1"` o `"suelo_2"`, igual) y las del agua que contestaban y han dejado de hacerlo (`sensor: "ph"` o `"ec"`, igual). Después, los actuadores sin efecto (código `sin_efecto`, ver las salvaguardas), los máximos que ventilar no baja (`sensor: "humedad_maxima"` o `"temperatura_maxima"`), la falta de hora con alguna luz montada o con el riego por horario (`sensor: "hora"`), la bomba de rellenado sin flotador o bloqueada (`sensor: "rellenado"`), el agua en la bandeja (`sensor: "bandeja"`), el riego que no puede regar (`sensor: "riego"`) y la composición guardada que no vale. Vacío si todo va bien. En los primeros 30 s tras el arranque un sensor puede ir con `ok: false` y sin fallo: aún no ha dado su primera lectura. Lo mismo el SCD40 justo después de una recalibración (`POST /api/calibracion/co2`) |
| `fallos[].sensor` | string | `sht45` o `scd40`. Con el código `sin_efecto`, el id del actuador: `atomizador_a`, `atomizador_b`, `calentador` o el de una salida añadida de `humedad` o `calor` (`{"sensor": "atomizador_c", "codigo": "sin_efecto", "mensaje": "El atomizador atomizador_c no sube la humedad: revisa el agua del depósito", …}`) o el del deshumidificador (`{"sensor": "deshumidificador", "codigo": "sin_efecto", "mensaje": "El deshumidificador no baja la humedad: vacía su depósito y mira que esté encendido y la caja cerrada. Se vuelve a intentar cada 30 min", …}`) o el del aparato de frío (`{"sensor": "frio", "codigo": "sin_efecto", "mensaje": "El aparato de frío no baja la temperatura: mira que esté encendido, que eche fuera su calor y la caja cerrada. Se vuelve a intentar cada 30 min", …}`), el de la válvula de CO₂ (con `co2_peligroso`, `sin_efecto`, `tope_diario`, `sin_sensor` o `lectura_dudosa`, ver «CO₂ para plantas» en las salvaguardas), o `humedad_maxima` y `temperatura_maxima` si lo que no se consigue es bajar la medida de su máximo: es de la variable, no de una salida. Con la composición guardada que no vale (`/api/composicion`), `composicion` con el código `invalida` y `desde_s: 0`. Con los códigos `bus_…`, `bus`. Con `sin_agua`, `deposito`. Con la sonda del sustrato caída, `sustrato` (códigos `sin_respuesta` o `fuera_de_rango`; p. ej. `{"sensor": "sustrato", "codigo": "sin_respuesta", "mensaje": "La sonda del sustrato no responde: revisa el cable y la resistencia de 4,7 kΩ", "desde_s": 912}`). Con el sensor de luz caído, `bh1750` (código `sin_respuesta`; `{"sensor": "bh1750", "codigo": "sin_respuesta", "mensaje": "El BH1750 no responde en 0x23", "desde_s": 912}`). Con el segundo sensor de clima caído, `clima_2` (códigos `sin_respuesta`, `crc`, `fuera_de_rango` o `saturado`; `{"sensor": "clima_2", "codigo": "sin_respuesta", "mensaje": "El segundo sensor de clima (SHT31) no responde en 0x45", "desde_s": 912}`; con un BME280, `… no responde en 0x76 ni en 0x77`); en la lista va detrás de `bh1750` y antes de las sondas del suelo. Con una sonda de humedad del suelo caída, `suelo_1` o `suelo_2`: `sin_respuesta` si no hay señal (suelta, sin alimentación o con ruido) y `fuera_de_rango` si la lectura no es posible (en corto con 3V3, o a más de un 25 % de la separación entre sus dos puntos de calibración: `{"sensor": "suelo_1", "codigo": "fuera_de_rango", "mensaje": "La sonda de humedad del suelo 1 da una lectura imposible: revisa el cable o vuelve a calibrarla", "desde_s": 912}`). Con una sonda del agua caída, `ph` o `ec` (`sin_respuesta` o `fuera_de_rango`; `{"sensor": "ph", "codigo": "sin_respuesta", "mensaje": "El sensor de pH no responde en 0x63", "desde_s": 912}`, `"El sensor de conductividad no responde en 0x64"`). Sin hora y con una luz montada o el riego por horario, `hora` con el código `sin_hora` y `desde_s: 0`. Con una luz apagada por temperatura dentro de su horario, el id de esa luz con el código `sobretemperatura`, una entrada por luz (`{"sensor": "luz_1", "codigo": "sobretemperatura", "mensaje": "La luz luz_1 está apagada por temperatura alta y vuelve sola al enfriarse la caja: revisa la ventilación, el brillo y dónde va el foco", "desde_s": 5210}`). La bomba de rellenado: `rellenado` con `sin_flotador` (montada sin el ajuste `deposito_sensor`; `desde_s: 0`) o con `sin_efecto` (bloqueada; `desde_s` es el momento del bloqueo, `0` si ya venía bloqueada del arranque anterior; el mensaje dice la causa). El riego: `riego` con `sin_efecto` (bloqueado; el mensaje dice la causa), `tope_diario` (hoy ya no cabe otra dosis) o `sin_sonda` (por humedad, sin su sonda montada o calibrada); los dos últimos, solo con el riego encendido. Con agua en la bandeja, `bandeja` con `bandeja_con_agua` |
| `fallos[].codigo` | string | `sin_respuesta`, `crc`, `fuera_de_rango`, `saturado` (el sensor de temperatura y humedad condensado: 60 s seguidos al 100 %, ver `docs/hardware.md`), `sin_efecto` (un actuador que no mueve su variable; p. ej. `{"sensor": "atomizador_a", "codigo": "sin_efecto", "mensaje": "El atomizador A no sube la humedad: revisa el agua del depósito", "desde_s": 5210}`), `sin_agua` (el flotador del depósito no detecta agua: `{"sensor": "deposito", "codigo": "sin_agua", "mensaje": "El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo", "desde_s": 7340}`), `sin_hora`, `sin_flotador`, `sin_sonda`, `tope_diario`, `bandeja_con_agua`, `co2_peligroso`, `sin_sensor` y `lectura_dudosa` (la válvula de CO₂), `sobretemperatura` (una luz), `invalida` o uno de los seis del bus I²C: `bus_sda_bajo`, `bus_scl_bajo`, `bus_bajo`, `bus_sda_sin_subida`, `bus_scl_sin_subida` o `bus_sin_subida` |
| `fallos[].mensaje` | string | Texto legible, solo para mostrar. Con `modelos_sensor` nombra el modelo que hay: `El BME280 no responde en 0x76 ni en 0x77`, `El SCD41 no responde en 0x62` |
| `fallos[].desde_s` | entero | `uptime_s` en que empezó el fallo: el primero de la racha de fallos seguidos, o el momento en que la lectura pasó de 30 s si el sensor calló sin fallar. Con `sin_efecto`, el comienzo del primer bloqueo largo. Con los códigos `bus_…`, la primera medida mala de las líneas. Con `sin_agua`, la primera lectura sin agua de la racha (5 s antes de que se apaguen los atomizadores) |
| `ota` | objeto | Igual que en `/api/info`: `habilitado`, `particion` y `confirmado`. Va al final, después de `fallos` (los ejemplos de arriba no lo muestran) |
| `diagnostico` | objeto | Salud de la placa, detrás de `ota` (los ejemplos de arriba no lo muestran). Solo con la capacidad `diagnostico`: si falta, la web no muestra nada. Ejemplo: `{"motivo_reinicio": "perro_guardian", "memoria_libre_bytes": 182340, "memoria_minima_bytes": 151208, "ciclo_maximo_ms": 262, "arranques": 12}` |
| `diagnostico.motivo_reinicio` | string | Por qué arrancó la placa la última vez, de `esp_reset_reason()`: `encendido` (al darle corriente o pulsar EN), `perro_guardian` (el firmware se colgó; también cuando el perro guardián de tareas salta por pánico), `caida_tension` (*brownout* o pico de tensión), `reinicio_pedido` (el propio firmware: tras cambiar la WiFi, el nombre o actualizar por OTA), `panico` (excepción del firmware) u `otro`. Cadenas estables en minúsculas y sin tildes; la web muestra tal cual las que no conozca |
| `diagnostico.memoria_libre_bytes` | entero | Memoria dinámica (*heap*) libre ahora |
| `diagnostico.memoria_minima_bytes` | entero | La menor memoria libre desde el arranque. Si baja día tras día, hay una fuga |
| `diagnostico.ciclo_maximo_ms` | entero \| null | Mayor tiempo entre dos ciclos del lazo de control en el último minuto (ventana de entre 60 y 65 s). Lo normal es poco más de 250 ms; el lazo comparte `loop()` con el servidor web, así que un cliente lento lo alarga. `null` justo tras arrancar, antes de la primera medida |
| `diagnostico.arranques` | entero | Cuántas veces ha arrancado la placa, este arranque incluido: el `n` del último de `GET /api/registro`. Solo con la capacidad `registro` (si falta, el campo no viene). Si sube entre dos sondeos, la placa se ha reiniciado aunque la web no viera bajar `uptime_s` |
| `pausa` | objeto | Pausa de mantenimiento (`POST /api/pausa`), detrás de `diagnostico` (los ejemplos de arriba no lo muestran). Solo con la capacidad `pausa`. Ejemplo: `{"activa": true, "restante_s": 540}` |
| `pausa.activa` | booleano | `true` mientras dura: todos los actuadores instalados van apagados con `motivo: "pausa"`, salvo las luces, que siguen su horario |
| `pausa.restante_s` | entero | Segundos que le quedan; `0` si no hay pausa |
| `prueba` | objeto | Prueba de una salida (`POST /api/prueba`), detrás de `pausa` (los ejemplos de arriba no lo muestran). Solo con la capacidad `prueba`. Ejemplo: `{"activa": true, "actuador": "ventilador", "restante_s": 4}` |
| `fuera_de_servicio` | booleano | Estado general de la caja (`PUT /api/servicio`), detrás de `prueba` (los ejemplos de arriba no lo muestran). `true` = montada pero sin usar: no regula nada, todos los actuadores instalados van apagados con `motivo: "fuera_de_servicio"` y los sensores siguen midiendo. Solo con la capacidad `fuera_de_servicio`; si falta, la caja está en servicio |
| `hora` | objeto | Hora de pared de la placa (`PUT /api/hora`), detrás de `fuera_de_servicio`. Solo con la capacidad `hora`. Ejemplos: `{"valida": true, "epoch_s": 1781520600, "desfase_min": 120, "minuto_del_dia": 750, "edad_s": 42, "cambio": {"epoch_s": 1792890000, "desfase_min": 60}, "origen": "web"}`, y sin hora `{"valida": false, "epoch_s": null, "desfase_min": null, "minuto_del_dia": null, "edad_s": null, "cambio": null, "origen": null}` |
| `hora.valida` | booleano | La placa tiene hora: se la puso la web desde el último encendido (también antes de un reinicio por software, un pánico o el perro guardián, ver `origen`). Una vez puesta no caduca: la placa la sigue contando con su reloj (deriva de unos segundos al día) |
| `hora.epoch_s` | entero \| null | Segundos UTC desde 1970 según la placa ahora |
| `hora.desfase_min` | entero \| null | Desfase de la zona que vale ahora (ya aplicado el cambio de hora si ha pasado) |
| `hora.minuto_del_dia` | entero \| null | Minuto de la hora local (0 a 1439): el que mira el horario de la luz |
| `hora.edad_s` | entero \| null | Segundos desde el último `PUT /api/hora`. La web la vuelve a poner si falta, si tiene más de 6 h o si difiere de la suya más de 30 s |
| `hora.cambio` | objeto \| null | El próximo cambio de hora que dio la web, si aún no ha llegado: `{"epoch_s", "desfase_min"}` |
| `hora.origen` | string \| null | De dónde sale: `web` (la puso la web con `PUT /api/hora` en este arranque) o `restaurada` (la placa la recuperó de su memoria RTC tras un reinicio por software, un pánico o el perro guardián, sumando lo que tardó; `edad_s` sigue contando desde el `PUT`). `null` sin hora. Desde el firmware 0.25.0: si falta, es un firmware anterior y la hora siempre es de la web |
| `rellenado` | objeto | La bomba de rellenado, detrás de `hora`. **Solo sale si la composición tiene una salida de `rellenado` montada** (capacidad `rellenado`). Ejemplo: `{"estado": "bloqueada", "causa": "sin_nivel", "llenando_s": 0, "llenados_24h": 1, "espera_s": 0}` |
| `rellenado.estado` | string | `reposo`, `llenando` o `bloqueada` (hasta que una persona la rearme, `POST /api/rellenado/rearmar`) |
| `rellenado.causa` | string \| null | Por qué está bloqueada: `sin_nivel` (agotó `rellenado.max_s` sin que el flotador dijera agua), `limite_diario` (le tocaba un llenado más de `rellenados_dia_max` en 24 h) o `reinicio` (la placa se reinició a medio llenado); `null` si no lo está |
| `rellenado.llenando_s` | entero | Segundos que lleva el llenado en curso; `0` si no llena |
| `rellenado.llenados_24h` | entero | Llenados empezados en las últimas 24 h (desde el arranque o el último rearme) |
| `rellenado.espera_s` | entero | Segundos que faltan de `rellenado.pausa_s` desde el final del último llenado; `0` si ya puede |
| `riego` | objeto | El riego, detrás de `rellenado`. **Solo sale si la composición tiene una salida de `riego` montada** (capacidad `riego`). Ejemplo: `{"estado": "reposo", "modo": "humedad", "causa": null, "regando_s": 0, "segundos_hoy": 60, "max_dia_s": 600, "tope_diario": false, "espera_s": 1240, "ultimo_hace_s": 560, "riegos_sin_subida": 0}` |
| `riego.estado` | string | `reposo`, `regando` o `bloqueado` (hasta que una persona lo quite, `POST /api/riego/desbloquear`) |
| `riego.modo` | string | El de `/api/funciones`: `apagado`, `humedad` u `horario` |
| `riego.causa` | string \| null | Por qué está bloqueado: `sin_efecto` (dos riegos seguidos sin que suba la humedad) o `ilegible` (lo guardado en la placa no se entiende y, ante la duda, no riega); `null` si no lo está |
| `riego.regando_s` | entero | Segundos que lleva el riego en curso; `0` si no riega |
| `riego.segundos_hoy` | entero | Segundos de bomba de hoy, pruebas de salida incluidas |
| `riego.max_dia_s` | entero | El tope de hoy: `riego.max_dia_s` de `/api/funciones` |
| `riego.tope_diario` | booleano | Hoy ya no cabe otra dosis: no riega hasta el día siguiente |
| `riego.espera_s` | entero | Segundos que faltan de `riego.pausa_s` desde el final del último riego; `0` si ya puede |
| `riego.ultimo_hace_s` | entero \| null | Segundos desde el final del último riego; `null` si no ha regado nunca o no se sabe cuándo fue (tras un reinicio, hasta tener hora) |
| `riego.riegos_sin_subida` | entero | Riegos seguidos que no han subido la humedad; con `2` se bloquea |
| `co2` | objeto | La válvula de CO₂, detrás de `riego`. **Solo sale si la composición tiene una salida de `co2` montada** (capacidad `co2`). Ejemplo: `{"estado": "reposo", "causa": null, "abierta_s": 0, "segundos_hoy": 42, "max_dia_s": 600, "tope_diario": false, "litros_hoy": 0.2, "espera_s": 95, "pulsos_sin_subida": 0, "peligro": false}` |
| `co2.estado` | string | `reposo`, `dosificando` o `bloqueado` (hasta que una persona lo quite, `POST /api/co2/desbloquear`) |
| `co2.causa` | string \| null | Por qué está bloqueada: `sin_efecto` (cinco pulsos seguidos sin que suba el CO₂) o `ilegible` (lo guardado en la placa no se entiende o no se puede guardar y, ante la duda, no abre); `null` si no lo está |
| `co2.abierta_s` | entero | Segundos que lleva abierta en el pulso en curso; `0` si está cerrada |
| `co2.segundos_hoy` | entero | Segundos de válvula abierta hoy, pruebas de salida incluidas |
| `co2.max_dia_s` | entero | El tope de hoy: `co2.max_dia_s` de `/api/funciones` |
| `co2.tope_diario` | booleano | Hoy ya no cabe otro pulso: no abre hasta el día siguiente |
| `co2.litros_hoy` | número \| null | Gas gastado hoy, estimado con `co2.caudal_l_h`; `null` si no se ha declarado el caudal |
| `co2.espera_s` | entero | Segundos que faltan de `co2.pausa_s` desde que se cerró; `0` si ya puede |
| `co2.pulsos_sin_subida` | entero | Pulsos seguidos que no han subido el CO₂; con `5` se bloquea |
| `co2.peligro` | booleano | La caja ha pasado de 2000 ppm y aún no ha bajado de 1900: hay que ventilar la habitación |
| `prueba.activa` | booleano | `true` mientras dura: ese actuador hace lo que diga la prueba, con `motivo: "prueba"` |
| `prueba.actuador` | string \| null | El id del actuador en prueba; `null` si no hay ninguna |
| `prueba.restante_s` | entero | Segundos que le quedan, hacia arriba; `0` si no hay prueba |
| `ciclo` | objeto | El ciclo día y noche de las consignas (grupo `ciclo` de `/api/funciones`), detrás de `hora` y de `rellenado`. Solo con la capacidad `ciclo` (desde el 0.27.0). Ejemplos: `{"activo": false, "tramo": "dia", "sin_hora": false, "extra": null}`, `{"activo": true, "tramo": "noche", "sin_hora": false, "extra": null}` |
| `ciclo.activo` | booleano | `ciclo.activo` de `/api/funciones` |
| `ciclo.tramo` | string | Con qué consignas regula el lazo ahora: `noche` (las de `ciclo.noche` de `/api/funciones`) o `dia` (las de `/api/consignas`). Siempre `dia` con el ciclo apagado o sin hora de pared. Con tramos de más (capacidad `tramos`) sigue diciendo solo `dia` o `noche`, lo que toca según las dos horas de siempre, para la web que no los conoce: con cuál se regula de verdad lo dice `ciclo.extra` |
| `ciclo.sin_hora` | booleano | El ciclo está activo pero la placa no tiene hora (`hora.valida` es `false`): regula con las de día hasta que la web se la ponga. `false` con el ciclo apagado |
| `ciclo.extra` | entero \| null | Solo con la capacidad `tramos` (desde el 0.52.0). El tramo de más con cuyas consignas regula el lazo ahora: su índice (desde 0) en `ciclo.tramos` de `/api/funciones`. `null` si regula con las de día o las de noche (las que diga `ciclo.tramo`), con el ciclo apagado o sin hora de pared |
| `humedad_objetivo` | objeto | La humedad con la que regula el lazo ahora y por qué, detrás de `ciclo`. Solo con la capacidad `humedad_vpd` (desde el 0.47.0). Ejemplos: `{"modo": "humedad", "objetivo_pct": 90, "motivo": "consigna", "vpd_objetivo_kpa": null, "temperatura_c": null}`, `{"modo": "vpd", "objetivo_pct": 69.7, "motivo": "vpd", "vpd_objetivo_kpa": 0.8, "temperatura_c": 22}` |
| `aire_exterior` | objeto | Lo que la caja ha comparado con el aire de fuera en su último ciclo, detrás de `humedad_objetivo`. **Solo sale con la capacidad `aire_exterior` (desde el 0.49.0) y con `sensores.clima_2` declarado con `sitio: "exterior"`**; sin él no hay grupo. `ok`: hay comparación (ese sensor y el principal dan lecturas válidas y recientes). `humedad_absoluta_g_m3` e `interior_humedad_absoluta_g_m3`: gramos de agua por metro cúbico de aire fuera y dentro, con un decimal, calculados con la temperatura y la humedad ya corregidas de cada sensor. `ventilar_seca` y `ventilar_enfria`: si ventilar bajaría la humedad o la temperatura de la caja (con margen e histéresis, ver «Aire de fuera»); se calculan siempre, pase o no la medida de su máximo. Sin comparación (`ok: false`) los cuatro van a `null` y la caja ventila por sus máximos como si no llevara el sensor. Las temperaturas de cada lado están en `sensores`. Ejemplos: `{"ok": true, "humedad_absoluta_g_m3": 14, "interior_humedad_absoluta_g_m3": 12, "ventilar_seca": false, "ventilar_enfria": true}`, `{"ok": false, "humedad_absoluta_g_m3": null, "interior_humedad_absoluta_g_m3": null, "ventilar_seca": null, "ventilar_enfria": null}` |
| `desacuerdo_clima` | objeto | Lo que la caja ha comparado entre sus dos sensores de clima en su último ciclo, detrás de `aire_exterior`. **Solo sale con la capacidad `desacuerdo_clima` (desde el 0.50.0) y con `sensores.clima_2` declarado con `sitio: "caja"`**; sin él no hay grupo. `ok`: hay comparación (el segundo y el principal dan lecturas válidas y recientes). `humedad` y `temperatura`, cada una con `en_desacuerdo` (llevan diez minutos seguidos sin coincidir en ella, hacia el mismo lado; ver «Sensores de clima en desacuerdo»), `diferencia_pct` o `diferencia_c` (segundo − principal, ya corregidos, con un decimal), `umbral_pct` o `umbral_c` (a partir de cuánto discrepan esos dos modelos) y `frena` (en este ciclo el principal pide niebla, o calor, y no se enciende porque el segundo no la pide). Sin comparación (`ok: false`) todo va a `null` y la caja decide solo con el principal. Las dos lecturas están en `control` y en `sensores.clima_2`. Ejemplos: `{"ok": true, "humedad": {"en_desacuerdo": true, "diferencia_pct": 8.2, "umbral_pct": 4.5, "frena": true}, "temperatura": {"en_desacuerdo": false, "diferencia_c": -0.3, "umbral_c": 1, "frena": false}}`, `{"ok": false, "humedad": {"en_desacuerdo": null, "diferencia_pct": null, "umbral_pct": null, "frena": null}, "temperatura": {"en_desacuerdo": null, "diferencia_c": null, "umbral_c": null, "frena": null}}` |
| `humedad_objetivo.modo` | string | `humedad` o `vpd`: el `humedad.modo` de las consignas en vigor (las de noche en el tramo de noche) |
| `humedad_objetivo.objetivo_pct` | número \| null | La humedad objetivo efectiva, con un decimal: la consigna en modo `humedad`, la equivalente al VPD (ya recortada) en modo `vpd`. `null` con el lazo de la humedad apagado y, en modo `vpd`, sin lectura del SHT45 |
| `humedad_objetivo.motivo` | string | Por qué es esa: `consigna` (modo `humedad`), `vpd` (la equivalente, sin recortar), `limite_minimo` o `limite_maximo` (recortada a los rangos de la humedad objetivo), `humedad_maxima` (recortada para dejar la banda muerta bajo `humedad.maxima_pct`), `fallo_sensor` (modo `vpd` sin SHT45: no hay objetivo y la niebla está apagada) o `sin_regular` (lazo apagado). La web trata uno que no conozca como `vpd` |
| `humedad_objetivo.vpd_objetivo_kpa` | número \| null | El VPD pedido; `null` en modo `humedad` |
| `humedad_objetivo.temperatura_c` | número \| null | La temperatura (suavizada) con la que se ha calculado; `null` en modo `humedad` o sin SHT45 |
| `manual` | objeto | Modo de cada una de las cuatro salidas de siempre (`PUT /api/manual`), el último grupo. Solo con la capacidad `manual`. Ejemplo: `{"atomizador_a": "auto", "atomizador_b": "auto", "ventilador": "encendido", "calentador": "apagado"}` |
| `autoajuste` | objeto | El autoajuste de la ráfaga de niebla. Solo con la capacidad `autoajuste_rafaga` (desde el 0.23.0) |
| `autoajuste.activo` | booleano | El ajuste `atomizadores_autoajuste` |
| `autoajuste.ganancia_pct_s` | número | Lo aprendido: puntos de humedad relativa que sube la caja por segundo de niebla (todos los atomizadores a la vez), con dos decimales. Antes de la primera medida, `1` (una suposición alta, para que las primeras ráfagas sean cortas). Vive en RAM: tras un reinicio vuelve a `1` y se aprende de nuevo en unas pocas ráfagas |
| `autoajuste.aprendida` | booleano | Si hay al menos una medida desde el arranque |
| `autoajuste.ciclos` | entero | Ráfagas medidas desde el arranque |
| `autoajuste.rafaga_s` | entero | Lo que duró (o dura) la última ráfaga calculada; `0` si aún ninguna |
| `luces_a_mano` | objeto | Lo pedido a mano para cada luz instalada (`PUT /api/luces`), el último grupo. Solo con la capacidad `luces_a_mano` y alguna luz en la caja. Ejemplo: `{"luz_fria": {"modo": "encendido", "restante_s": 873, "brillo_pct": 100}, "luz_roja": {"modo": "auto", "restante_s": 0, "brillo_pct": null}}` |
| `luces_a_mano.<id>.modo` | string | `auto` (sigue su horario), `encendido` o `apagado`. Es lo pedido: lo que hace de verdad, y por qué, sigue en `actuadores.<id>` |
| `luces_a_mano.<id>.restante_s` | entero | Segundos hasta que vuelva sola a su horario; `0` en `auto` |
| `luces_a_mano.<id>.brillo_pct` | entero \| null | El brillo pedido, solo en `encendido`; una luz que no se regula por PWM va al 100 % |
| `manual.<id>` | string | `auto` (decide el lazo), `encendido` o `apagado` (a mano). Es lo pedido: lo que hace de verdad la salida, y por qué, sigue en `actuadores.<id>` (un atomizador en `encendido` con el SHT45 caído va apagado con `fallo_sensor`) |

Identificadores de actuador: `atomizador_a`, `atomizador_b`, `ventilador`, `calentador`,
siempre; con la capacidad `salidas_extra`, además los de las salidas añadidas
(`[a-z][a-z0-9_]{1,15}`, ver `/api/composicion`), sin subir la versión del contrato. Una
añadida tiene los mismos motivos que la de siempre de su función; la luz, la recirculación y
la bomba de rellenado tienen además los suyos (abajo).

#### Motivos

| `motivo` | Estado | Significado |
|---|---|---|
| `en_consigna` | apagado | La variable está dentro de banda (el ventilador: CO₂ bien y fuera de la renovación; la recirculación: fuera de su ciclo y sin niebla; la bomba de rellenado: el flotador detecta agua) |
| `bajo_consigna` | encendido | Atomizadores o calentador actuando por debajo de objetivo − banda |
| `reposo` | apagado | Atomizadores entre dos ráfagas de niebla (el ajuste `atomizadores_reposo_s` mayor que 0; antes del 0.29.0, la consigna `humedad.reposo_s`): sigue faltando humedad, pero se espera a que la niebla se reparta antes de volver a medir. No es un bloqueo: `bloqueo_restante_s` va a 0. Solo con la capacidad `rafagas_caja` (o `rafagas`). En la bomba de rellenado: el flotador sigue sin agua pero no ha pasado `rellenado.pausa_s` desde el último llenado (lo que falta, en `rellenado.espera_s`) |
| `renovacion` | encendido | Ventilador en su ciclo mínimo de renovación |
| `co2_alto` | encendido | Ventilador por CO₂ por encima del máximo. Si coincide con una renovación o con un máximo, el motivo es este |
| `humedad_alta` | encendido | Ventilador porque la humedad pasa de `humedad.maxima_pct`, hasta que baje una banda (ver «Máximos que ventilan»). Va detrás de `co2_alto` y por delante de `temperatura_alta` y `renovacion`. También en la recirculación, mientras el ventilador enciende por eso y no le toca otra cosa. Solo con la capacidad `maximos_clima`. También el deshumidificador, secando por lo mismo (capacidad `secado`) |
| `temperatura_alta` | encendido | Lo mismo, por `temperatura.maxima_c`. También el aparato de frío, enfriando por lo mismo (capacidad `frio`) |
| `tiempo_maximo` | apagado | Agotó su tiempo máximo encendido; sigue bloqueado `bloqueo_restante_s` |
| `sin_efecto` | apagado | Atomizadores o calentador: agotó su tiempo máximo varias veces seguidas sin mover su variable (p. ej. depósito vacío); bloqueo largo de `bloqueo_restante_s`. Bomba de rellenado: bloqueada hasta que la rearmen (`rellenado.causa`); `bloqueo_restante_s` va a 0 porque no se acaba sola. Ventilador (capacidad `maximos_clima`): ventilar no baja la medida de su máximo y se deja de insistir `bloqueo_restante_s`; no es un bloqueo de la salida, que sigue encendiendo por el CO₂ y la renovación |
| `sin_agua` | apagado | Atomizadores: el sensor de nivel del depósito no detecta agua (ver «Depósito sin agua» en las salvaguardas). Manda sobre `tiempo_maximo`, `sin_efecto`, `prueba`, `fallo_sensor`, `reposo` y `en_consigna`; un bloqueo que hubiera se sigue viendo en `bloqueo_restante_s`. `pausa` y `fuera_de_servicio` mandan sobre él. Solo con la capacidad `deposito` y el ajuste `deposito_sensor` activado |
| `pausa` | apagado | Pausa de mantenimiento en curso (`POST /api/pausa`): todos los actuadores instalados salvo las luces, mientras `pausa.activa`. Manda sobre los demás motivos de apagado; un bloqueo que hubiera se sigue viendo en `bloqueo_restante_s` |
| `fuera_de_servicio` | apagado | Caja fuera de servicio (`PUT /api/servicio`): todos los actuadores instalados, mientras `fuera_de_servicio` sea `true`. Manda sobre todos los demás motivos salvo `no_instalado` y los tramos encendidos de una prueba de salida, también sobre `pausa` y `fallo_sensor`; un bloqueo que hubiera se sigue viendo en `bloqueo_restante_s` |
| `prueba` | encendido o apagado | Prueba de salida en curso (`POST /api/prueba`): solo el actuador de `prueba.actuador`. Encendido en los tramos de la prueba y apagado entre repeticiones. `tiempo_maximo`, `sin_efecto`, `sin_agua`, `sobretemperatura` y `pausa` mandan sobre él; con la caja fuera de servicio, entre repeticiones el motivo es `fuera_de_servicio` |
| `manual` | encendido o apagado | La salida está en modo manual (`PUT /api/manual`): encendida o apagada porque lo ha pedido una persona, no el lazo. `no_instalado` y `pausa` mandan sobre él en los dos modos; `sin_agua` (atomizadores), `fallo_sensor` (atomizadores y calentador, sin el SHT45) y `sobretemperatura` (calentador), cuando la salida está en `encendido`; él manda sobre `fuera_de_servicio`, `tiempo_maximo`, `sin_efecto` y `prueba`. Solo con la capacidad `manual`. **Luz** (capacidad `luces_a_mano`): encendida o apagada a mano un tiempo (`PUT /api/luces`), también en pausa y fuera de servicio; encendida, `tiempo_maximo`, `fallo_sensor` (si `calienta`) y `sobretemperatura` mandan sobre él |
| `sobretemperatura` | apagado | Calentador (o un calentador añadido) encendido a mano (`PUT /api/manual`) o por una prueba de salida, apagado porque el SHT45 marca más del techo de 35 °C; vuelve a encender lo pedido por debajo de 34 °C (ver «Techo de temperatura» en las salvaguardas). Manda sobre `manual` y `prueba` con la salida pedida encendida y sobre los bloqueos; `pausa`, `fallo_sensor` y, en una prueba, `fuera_de_servicio` mandan sobre él. Nunca con el lazo en automático. Desde el 0.24.0. **Luz** (capacidad `luz_regulable`): apagada dentro de su horario, o en su prueba, porque el SHT45 ha pasado de `luz.corte_c`; vuelve sola 2 °C por debajo. Manda sobre `horario` y `prueba`; `fuera_de_servicio`, `sin_hora`, `fuera_de_horario` y `fallo_sensor`, sobre él |
| `fallo_sensor` | apagado | Falta el sensor del que depende. En el ventilador, apagado entre renovaciones con el SCD40 caído (con el SCD40 declarado sin instalar, `en_consigna`) o, con algún máximo de humedad o temperatura, con el SHT45 caído. En la bomba de rellenado, la caja no tiene el flotador activado (`deposito_sensor`). En una luz declarada `calienta`, dentro de su horario con el SHT45 caído |
| `sin_regular` | apagado | Las consignas apagan su lazo (`regular: false`): atomizadores con `humedad`, calentador con `temperatura` y ventilador con `co2` y `renovacion` apagados a la vez y sin ningún máximo de humedad ni de temperatura (con uno de los dos encendido, `en_consigna`). Manda sobre `fallo_sensor`, `reposo` y `en_consigna`; los demás motivos de apagado mandan sobre él. No es un fallo. Solo con la capacidad `lazos_apagables` |
| `horario` | encendido | Luz dentro de su horario (`luz` de `/api/funciones`). Solo con la capacidad `luz` |
| `fuera_de_horario` | apagado | Luz fuera de su horario, o siempre apagada (`luz.apagada`). Solo con la capacidad `luz` |
| `sin_hora` | apagado | Luz sin hora de pared en la placa (`PUT /api/hora`): queda apagada hasta que la web se la ponga. Solo con la capacidad `luz` |
| `recirculacion` | encendido | Recirculación en su ciclo periódico (`recirculacion` de `/api/funciones`). Solo con la capacidad `recirculacion` |
| `niebla` | encendido | Recirculación mientras nebuliza algún atomizador (`con_niebla`). Si coincide con el ciclo periódico, el motivo es `recirculacion` |
| `continua` | encendido | Recirculación siempre encendida (`recirculacion.continua`). Manda sobre `recirculacion`, `niebla`, `humedad_alta` y `temperatura_alta`; `encendido_s` sigue subiendo días enteros. Solo con la capacidad `recirculacion_continua` |
| `rellenando` | encendido | Bomba de rellenado llenando el depósito. Solo con la capacidad `rellenado` |
| `exterior_no_ayuda` | apagado | Ventilador (y los añadidos de `extraccion`): la humedad o la temperatura pasan de su máximo y solo se ventilaría por eso, pero el sensor de fuera dice que ese aire no la bajaría: no es más seco en humedad absoluta, o no es más fresco (ver «Aire de fuera»; las cifras, en el grupo `aire_exterior`). Sin `bloqueo_restante_s`: vuelve a ventilar en cuanto el aire de fuera ayude. Con el CO₂ alto o en una renovación el ventilador enciende igual, con su motivo. Por detrás de `pausa`, `fuera_de_servicio`, `sin_efecto`, `tiempo_maximo` y `prueba`. Solo con la capacidad `aire_exterior` |
| `sensores_en_desacuerdo` | apagado | Atomizadores y calentador (y los añadidos de `humedad` y `calor`): el principal pide encender, pero los dos sensores de clima de la caja llevan un rato sin coincidir en esa variable y el segundo no lo pide (ver «Sensores de clima en desacuerdo»; las cifras, en el grupo `desacuerdo_clima`). Sin `bloqueo_restante_s` ni `sin_efecto`: enciende en cuanto el segundo baje del objetivo o los dos vuelvan a coincidir. Por detrás de `pausa`, `fuera_de_servicio`, `sin_agua`, `sin_efecto`, `tiempo_maximo`, `prueba`, `sin_regular` y `fallo_sensor`, y por delante de `reposo`. Solo con la capacidad `desacuerdo_clima` |
| `ventilando` | apagado | Deshumidificador: la humedad pasa de su máximo pero primero se ventila (`secado.orden: "ventilar_primero"`); secará si no baja. Lo mismo el aparato de frío con la temperatura y `frio.orden`. Solo con las capacidades `secado` o `frio`. El deshumidificador parado, usa además los de siempre: `sin_regular` (las consignas no tienen humedad máxima), `en_consigna`, `reposo` (los 3 min de descanso de su compresor), `niebla` (hay un atomizador encendido), `sobretemperatura`, `fallo_sensor`, `tiempo_maximo` y `sin_efecto` |
| `minimo_compresor` | encendido | Aparato de frío con compresor: la temperatura ya ha vuelto, pero lleva menos de 2 min encendido. Solo con la capacidad `frio`, como los dos siguientes |
| `calentando` | apagado | Aparato de frío: tendría que enfriar, pero hay un calentador encendido (a mano, en prueba o el del lazo): nunca van a la vez |
| `temperatura_minima` | apagado | Aparato de frío: la caja está a 8 °C o menos (o aún no ha pasado de 8,5 °C), el suelo fijo por debajo del que no enfría. Parado, usa además `sin_regular` (las consignas no tienen temperatura máxima), `en_consigna`, `ventilando`, `reposo` (los 3 min de descanso del compresor, o la pausa si no le cabe su mínimo encendido), `fallo_sensor`, `tiempo_maximo` y `sin_efecto` |
| `regando` | encendido | Riego dando su dosis. Solo con la capacidad `riego`. Parado, el riego usa los de siempre: `sin_regular` (modo `apagado`), `en_consigna` (la tierra está por encima del umbral), `reposo` (en la pausa entre dos riegos), `fuera_de_horario`, `sin_hora` (por horario), `sin_agua`, `fallo_sensor` (por humedad, con la sonda en fallo, sin montar o sin calibrar) y `sin_efecto` (bloqueado, `riego.causa`; `bloqueo_restante_s` va a 0 porque no se acaba solo) |
| `co2_bajo` | encendido | Válvula de CO₂ dando un pulso. Solo con la capacidad `co2`, como los tres siguientes |
| `sin_luz` | apagado | Válvula de CO₂: la luz está apagada según su horario (o ninguna de la caja está encendida) y las plantas no gastan CO₂ |
| `lectura_dudosa` | apagado | Válvula de CO₂: el SCD4x da menos de 200 ppm o tiene la autocalibración activada, que con CO₂ añadido lo hace medir de menos |
| `sin_extraccion` | apagado | Válvula de CO₂: no hay un ventilador de extracción que el lazo pueda usar (está en modo manual). Cerrada, usa además `sin_regular` (las consignas no tienen CO₂ mínimo), `en_consigna`, `co2_alto` (a 1500 ppm o más), `ventilando` (se extrae o toca renovar), `reposo` (la pausa entre dos pulsos), `tope_diario`, `sin_hora`, `fallo_sensor`, `tiempo_maximo` y `sin_efecto` (bloqueada, `co2.causa`; `bloqueo_restante_s` va a 0 porque no se acaba solo) |
| `tope_diario` | apagado | Riego: hoy no cabe otra dosis en `riego.max_dia_s`. Hasta el día siguiente |
| `bandeja_con_agua` | apagado | Riego: el flotador de la bandeja marca agua, o su cable está suelto. Hasta que se vacíe |
| `no_instalado` | apagado | La caja no tiene esa pieza |
| `sin_control` | apagado | El firmware no tiene lazo de control (solo la versión `0.1.0`; desde la `0.2.0` no aparece): todos los actuadores instalados van apagados con este motivo |

#### Diagnóstico del bus I²C

Un `sin_respuesta` en los dos sensores no distingue un cable suelto de un sensor roto.
Por eso, cuando los dos llevan 3 fallos de bus seguidos (sin respuesta o CRC: el mismo
momento en que el firmware intenta liberar el bus), la estación para el I²C 2 ms y mide
SDA y SCL en reposo, dos veces: con el pull-up interno del ESP32 y con el pull-down
interno (unos 45 kΩ los dos). Una línea que lee 0 incluso con el pull-up está **sujeta a
masa**; una que sube con el pull-up y baja con el pull-down **no tiene resistencia de
subida**, es decir, no le llega ningún sensor. Si alguna de las dos está mal, `fallos`
lleva delante una entrada con `sensor: "bus"`:

| `codigo` | Qué se midió | Qué suele ser |
|---|---|---|
| `bus_sda_bajo` | SDA lee 0 con el pull-up | SDA en corto con GND, un sensor que la retiene o un módulo sin 3V3 (sus resistencias tiran de la línea hacia abajo) |
| `bus_scl_bajo` | SCL lee 0 con el pull-up | Lo mismo, en SCL |
| `bus_bajo` | Las dos leen 0 con el pull-up | Sensores conectados pero sin 3V3, o las dos líneas en corto con GND |
| `bus_sda_sin_subida` | SDA sigue al pull-down; SCL está bien | Cable SDA suelto o en otro pin |
| `bus_scl_sin_subida` | SCL sigue al pull-down; SDA está bien | Cable SCL suelto o en otro pin |
| `bus_sin_subida` | Ninguna de las dos tiene subida | Sensores sin conectar o sin GND común, o módulos sin resistencias de subida |

```json
{
  "sensor": "bus",
  "codigo": "bus_scl_sin_subida",
  "mensaje": "El SCL (GPIO22) no tiene nada conectado (sin resistencia de subida): revisa el cable SCL y la masa común",
  "desde_s": 20
}
```

- **Va junto a los `sin_respuesta`, no en su lugar**: las entradas de `sht45` y `scd40`
  siguen detrás, porque son las que explican `sensores.<sensor>.ok` y las que ya entiende
  una web anterior. La del bus es la causa y va la primera.
- Una sola entrada para el bus. Si cada línea falla de una manera, el código es el de la
  que está sujeta a masa (es lo primero que hay que arreglar) y el `mensaje` cuenta las
  dos. El `mensaje` nombra siempre la línea y su GPIO.
- Aparece a los 20–30 s de dejar de contestar los dos sensores (lo que tardan en sumar
  3 fallos cada uno) y se vuelve a medir cada vez que suman otros 3, cada medio minuto
  más o menos: el código puede cambiar, `desde_s` no.
- **Desaparece sola, sin reiniciar**: en cuanto cualquiera de los dos sensores contesta
  con una trama íntegra (unos segundos después de volver a conectar el cable), o si una
  medida posterior encuentra bien las dos líneas. En ese segundo caso quedan solo los
  `sin_respuesta`: el cableado del bus está bien y el que no contesta es el sensor.
- No cambia nada del control: sin sensores todo lo que calienta o moja ya está apagado.
- No lleva capacidad propia: son códigos nuevos de `fallos`, y la web ya mostraba el
  `mensaje` de un código que no conociera.

#### Comportamiento ante fallos (salvaguardas)

Lo que la web verá en `/api/estado`; la lógica vive en el firmware y no se puede
desactivar desde la API:

- **Salidas añadidas** (capacidad `salidas_extra`): cada una tiene las mismas salvaguardas
  que la de siempre de su función, por separado: su propio tiempo máximo (el de su función
  en `tiempos_maximos`) y su pausa, su vigilante de `sin_efecto` (atomizadores y
  calentadores), `sin_agua`, el apagado por fallo de su sensor, la pausa de mantenimiento,
  fuera de servicio y la prueba de salidas con el máximo de su función. Lo que comparten
  es solo la decisión: la histéresis, las ráfagas, el CO₂ y la renovación.

- **Arranque**: todo apagado salvo una renovación de aire, que empieza nada más
  arrancar. Atomizadores y calentador van con `motivo: "fallo_sensor"` hasta que el
  SHT45 da su primera lectura válida.
- **SHT45 caído** (3 fallos seguidos, lectura de más de 30 s o `saturado`): atomizadores y
  calentador apagados con `motivo: "fallo_sensor"`. El calentador no usa la temperatura
  del SCD40 como respaldo. Al volver el sensor se decide de nuevo desde apagado.
- **SCD40 caído**: el ventilador sigue con el ciclo mínimo de renovación (más aire fresco
  es la opción segura) y deja de reaccionar al CO₂. Lo mismo durante una recalibración
  (`POST /api/calibracion/co2`) y hasta la primera medida posterior: la lectura de antes
  de calibrar se descarta.
- **Tiempo máximo**: un actuador que llega a su `tiempos_maximos.*` se apaga y queda
  bloqueado `tiempos_maximos.pausa_s` antes de poder volver a encenderse. Mientras dura
  el bloqueo el motivo es `tiempo_maximo`, aunque además falle su sensor. El tiempo
  encendido se acumula entre tramos y solo vuelve a cero tras `pausa_s` seguidos
  apagado: un corte breve no sirve para saltarse el máximo. `encendido_s` cuenta solo
  el tramo actual, así que un actuador puede bloquearse con `encendido_s` por debajo de
  su máximo.
- **Actuador sin efecto** (p. ej. depósito vacío, con los discos de los atomizadores en
  seco): si un atomizador o el calentador agota su tiempo máximo 3 veces seguidas sin que
  su variable haya subido, entre el inicio del primer ciclo y el final del último, al
  menos 2 puntos de HR (atomizadores) o 0,5 °C (calentador), queda bloqueado 30 minutos
  con `motivo: "sin_efecto"` y aparece en `fallos` con su id en `sensor` y el código
  `sin_efecto`. Al terminar se reintenta un solo ciclo: si tampoco tiene efecto, otros
  30 minutos. La cuenta vuelve a cero, y la entrada de `fallos` desaparece, cuando un
  ciclo termina con la subida mínima o cuando la variable llega a consigna; durante el
  ciclo de reintento la entrada sigue (el motivo es entonces `bajo_consigna`), para que
  el aviso no parpadee cada media hora. Solo añade apagado: el tiempo máximo y la pausa
  se siguen cumpliendo, y sin SHT45 no enciende. Mientras dura el bloqueo largo el
  motivo es `sin_efecto` aunque falle el sensor o la variable entre en consigna; si
  `pausa_s` es mayor de 30 minutos, al acabar sigue con `tiempo_maximo` lo que quede. Los
  umbrales son constantes del firmware (`firmware/lib/setops_core/src/control.h`), no
  consignas, y la cuenta vive en RAM: un reinicio la pone a cero. Los firmwares
  anteriores no lo hacen ni mandan ese motivo.
- **Sensores de clima en desacuerdo** (capacidad `desacuerdo_clima`, desde el 0.50.0): con el
  segundo sensor de temperatura y humedad declarado **dentro de la caja** (`sensores.clima_2` con
  `sitio: "caja"`), la caja ve que uno de los dos miente, pero no cuál. Sigue regulando con el
  principal y **deja de encender lo que moja o calienta si el segundo lo desaconseja**:
  - **Cada variable por separado.** La humedad de los dos discrepa si se llevan más que la suma de
    la exactitud de los dos modelos (SHT45 ±2, SHT31 ±2,5 y BME280 ±3 puntos; 3 puntos más con los
    dos por encima del 80 %, que es el desvío que la hoja de datos admite en humedad alta), y la
    temperatura, más que la suma de las suyas (0,2, 0,3 y 1 °C) más 0,5 °C por no estar en el mismo
    punto. Un SHT45 con un SHT31: 4,5 puntos (7,5 en la zona húmeda) y 1 °C. Las lecturas, ya con
    su corrección de calibración.
  - **Sostenido.** Hace falta que la diferencia pase del umbral, hacia el mismo lado, **10 minutos
    seguidos**: una lectura dentro del umbral, o hacia el otro lado, vuelve a empezar la cuenta, así
    que un pico (la puerta abierta, una ráfaga de niebla que le llega antes a uno) no lo activa.
    Deja de estar en desacuerdo tras **2 minutos seguidos** con la diferencia 1 punto (o 0,2 °C)
    por debajo del umbral.
  - **Mientras dure**, los atomizadores (por la humedad) o los calentadores (por la temperatura)
    solo encienden si el principal lo pide como siempre **y** el segundo está por debajo del
    objetivo, y se apagan en cuanto cualquiera de los dos llega a su punto de apagado (`objetivo +
    banda`; con el autoajuste de la ráfaga, `objetivo`). Apagados por eso, su motivo es
    `sensores_en_desacuerdo`. Un desacuerdo de humedad no frena el calentador, ni uno de
    temperatura la niebla. En modo `vpd`, el segundo se compara con la misma humedad objetivo
    efectiva (`humedad_objetivo.objetivo_pct`).
  - **Solo quita encendidos.** El segundo sensor no enciende nada, no sustituye al principal (con
    el principal caído todo se apaga con `fallo_sensor`, como siempre) y no alarga ningún tiempo:
    los tiempos máximos, sus pausas, el reposo de las ráfagas, `sin_agua` y las pausas de la persona
    siguen igual. La ventilación, el frío, el deshumidificador, el CO₂, el riego y los máximos de
    humedad y de temperatura deciden solo con el principal.
  - **No es `sin_efecto`.** Un atomizador o un calentador frenado no cuenta ciclos sin efecto ni
    se bloquea, y el ciclo de tiempo máximo al que se le ha quitado un encendido no cuenta ni a
    favor ni en contra: con los sensores en duda no demuestra nada.
  - **El modo manual y la prueba de salidas no se frenan**: los pide una persona
    (`PUT /api/manual`, `POST /api/prueba`), con sus salvaguardas de siempre.
  - **Sin segundo sensor, con él caído, saturado o con su lectura vieja (más de 30 s), sin lecturas
    del principal o con el segundo declarado fuera de la caja, no hay comparación** y la caja hace
    exactamente lo de antes; si estaba frenando, deja de frenar en ese ciclo. La cuenta vive en RAM:
    tras un reinicio hacen falta otra vez los 10 minutos.
  - Lo comparado va en el grupo `desacuerdo_clima` de `GET /api/estado`. Los umbrales y las esperas
    son constantes del firmware (`firmware/lib/setops_core/src/desacuerdo.h`), no ajustes. Sin
    probar todavía con sensores de verdad.
- **Máximo que ventilar no baja** (capacidad `maximos_clima`): el mismo vigilante, por variable.
  Si 3 ciclos de ventilación (cada uno, `tiempos_maximos.ventilador_s` de extracción encendida)
  no bajan la medida al menos 2 puntos de HR o 0,5 °C, la caja deja de ventilar por ese máximo
  30 minutos, con `motivo: "sin_efecto"` en el ventilador apagado y
  `{"sensor": "humedad_maxima", "codigo": "sin_efecto", "mensaje": "Ventilar no baja la humedad
  del máximo: puede que el aire de fuera no sea más seco. Se vuelve a intentar cada 30 min",
  "desde_s": 5210}` en `fallos` (o `temperatura_maxima`). Después prueba un solo ciclo. La
  entrada desaparece cuando un ciclo la baja o cuando la medida vuelve sola.
- **Deshumidificador** (capacidad `secado`, desde el 0.39.0): como mucho uno por caja, todo o nada
  (nunca PWM), para cuando el aire de fuera es tan húmedo que ventilar no basta.
  - **Cuándo**: por encima de `humedad.maxima_pct`, hasta `máximo − banda` (sin pasar de `objetivo`
    si la humedad regula). Sin máximo en las consignas no enciende nunca (`sin_regular`).
  - **Con quién** (`secado.orden`). `ventilar_primero`: la extracción de siempre, y solo si un ciclo
    entero (`tiempos_maximos.ventilador_s`) no baja 2 puntos, seca; mientras seca no se ventila por
    humedad, salvo que no pueda secar. Si la caja no tiene ventilador, o está en modo manual, seca
    directamente; también si el sensor de fuera dice que ventilar no la bajaría (capacidad
    `aire_exterior`), y entonces tampoco se ventila por humedad cuando no puede secar. Entrar
    directamente no cambia ninguna de sus protecciones: los mismos tiempos, el mismo reposo del
    compresor y los mismos motivos para no encender. `solo_secar`: la extracción no mira la humedad (sigue con el CO₂, la renovación y la
    temperatura) y no sale el fallo `humedad_maxima`. `a_la_vez`: los dos desde el principio.
  - **Tiempos**: 60 min seguidos de fábrica y **120 como mucho**; al agotarlos, 10 min de pausa. Y
    **siempre 3 min apagado** antes de volver a arrancar, para el compresor: tras cada apagado, tras
    el arranque de la placa y también en una prueba. Los topes son constantes del firmware
    (`firmware/lib/setops_core/src/secado.h`) y se recortan también al secar.
  - **Nunca a la vez que un atomizador**, lo encienda el lazo, el modo manual, una prueba o uno
    añadido: se apaga en el mismo ciclo (`niebla`). En automático no se pelean: entre donde para la
    niebla y la humedad máxima hay al menos 2 puntos de banda muerta, y eso se valida en las consignas.
  - **Apagado sin el SHT45** (`fallo_sensor`), en pausa de mantenimiento, fuera de servicio y si la
    temperatura pasa de `temperatura.maxima_c` o, siempre, de 35 °C (`sobretemperatura`; vuelve por
    debajo de 34 °C): secar calienta la caja. **No tiene modo manual.**
  - **Vigilante de efecto**: si agota 3 veces su tiempo máximo sin bajar 2 puntos (casi siempre, el
    depósito lleno) deja de insistir 30 min, con `sin_efecto` y su fallo, y después prueba un solo
    ciclo. El fallo sigue hasta que un ciclo la baja o la humedad vuelve sola.
- **Aparato de frío** (capacidad `frio`, desde el 0.40.0): como mucho uno por caja, todo o nada (nunca
  PWM), para cuando fuera hace tanto calor que ventilar no basta.
  - **Cuándo**: por encima de `temperatura.maxima_c`, hasta `máximo − banda` (sin pasar de `objetivo` si
    la temperatura regula). Sin máximo en las consignas no enciende nunca (`sin_regular`).
  - **Con quién** (`frio.orden`). `ventilar_primero`: la extracción de siempre, y solo si un ciclo entero
    (`tiempos_maximos.ventilador_s`) no baja 0,5 °C, enfría; mientras enfría no se ventila por temperatura,
    salvo que no pueda enfriar. Si la caja no tiene ventilador, o está en modo manual, enfría
    directamente; también si el sensor de fuera dice que fuera no hace más fresco (capacidad
    `aire_exterior`), con las mismas protecciones de siempre (tiempos, mínimos del compresor y suelo de 8 °C). `solo_enfriar`: la extracción no mira la temperatura (sigue con el CO₂, la renovación y
    la humedad) y no sale el fallo `temperatura_maxima`. `a_la_vez`: los dos desde el principio.
  - **Tiempos**: 60 min seguidos de fábrica y **120 como mucho**; al agotarlos, 10 min de pausa, nunca
    menos de 3. Los topes son constantes del firmware (`firmware/lib/setops_core/src/frio.h`) y se
    recortan también al enfriar.
  - **Con compresor** (`aparato: "compresor"` en `/api/composicion`, lo de fábrica), además, dos mínimos
    fijos. **3 min apagado** antes de volver a arrancar (`reposo`): tras cada apagado, tras el arranque de
    la placa, que no sabe cuándo se apagó, y también en una prueba. Y **2 min encendido** una vez que lo
    arranca el lazo, aunque la temperatura vuelva antes (`minimo_compresor`). Ese mínimo encendido cede
    ante todas las demás salvaguardas y ante lo que haga la persona (la pausa, el calentador a mano o en
    prueba): no mantiene encendido nada que tenga que apagarse. Si lo que queda del tiempo máximo no da
    para esos 2 min, no arranca hasta cumplir la pausa entera. Con `aparato: "otro"` (una Peltier) no hay
    ninguno de los dos.
  - **Nunca a la vez que un calentador**, lo encienda el lazo, el modo manual, una prueba o uno añadido: se
    apaga en el mismo ciclo (`calentando`). El calentador del lazo, en cambio, espera a que el compresor
    cumpla sus 2 min. En automático no se pelean: entre donde deja de calentar y la temperatura máxima hay
    al menos 1 °C de banda muerta, y eso se valida en las consignas.
  - **Suelo fijo de 8 °C**: a 8 °C o menos se apaga y no enciende, diga lo que diga la consigna y también
    en una prueba (`temperatura_minima`); vuelve a poder por encima de 8,5 °C.
  - **Apagado sin el SHT45** (`fallo_sensor`), en pausa de mantenimiento y fuera de servicio. **No tiene
    modo manual.**
  - **Vigilante de efecto**: si agota 3 veces su tiempo máximo sin bajar 0,5 °C deja de insistir 30 min,
    con `sin_efecto` y su fallo, y después prueba un solo ciclo. El fallo sigue hasta que un ciclo la baja
    o la temperatura vuelve sola.
- **CO₂ para plantas** (capacidad `co2`, desde el 0.41.0): como mucho una electroválvula, **normalmente
  cerrada**, siempre todo o nada. El CO₂ es un gas asfixiante y el SCD4x mide la caja, no la habitación: los
  topes son constantes del firmware (`firmware/lib/setops_core/src/co2.h`), se recortan también al dosificar
  y no se cambian por la API.
  - **Cuándo**: por debajo de `co2.minimo_ppm`, un pulso de `co2.pulso_s` (2 s de fábrica, **10 como mucho**)
    y la válvula cerrada `co2.pausa_s` (3 min de fábrica, **2 como poco**) para que el sensor lo note. Sin
    mínimo en las consignas no abre nunca (`sin_regular`).
  - **Techo de 1500 ppm**: a partir de ahí no abre nunca, tampoco en una prueba (`co2_alto`), y la extracción
    ventila aunque `co2.maximo_ppm` sea mayor o `co2.regular` sea `false`, hasta 100 ppm por debajo.
  - **Tope diario**: 10 min de válvula abierta de fábrica, **30 como mucho**, pruebas incluidas. Al agotarlo,
    cerrada hasta el día siguiente de la hora local, con el fallo `tope_diario`.
  - **Solo con luz**: dentro del horario de `luz` y, si la caja lleva luces, con alguna encendida (`sin_luz`);
    sin hora de pared no dosifica (`sin_hora`).
  - **Nunca mientras se ventila** (`ventilando`): con una extracción encendida, por lo que sea, o durante la
    renovación. Con el ventilador en modo manual tampoco (`sin_extraccion`): el lazo no podría ventilar.
  - **Cerrada sin una medida buena**: SCD4x caído (`fallo_sensor`) o no instalado (fallo `sin_sensor`), una
    lectura por debajo de 200 ppm o la autocalibración activada (`lectura_dudosa`).
  - **Se bloquea hasta que una persona lo quite** (`POST /api/co2/desbloquear`) tras **5 pulsos seguidos** sin
    que el CO₂ suba 50 ppm: la botella está vacía o el gas se escapa. Sale en `fallos` con `sin_efecto`. El
    pulso se guarda en la NVS **antes** de abrir y contado como malo, así que ni un reinicio quita el bloqueo
    ni una placa que se reinicia en bucle puede vaciar la botella. Si no se puede guardar, no abre.
  - **Aviso de peligro** (`co2_peligroso`): con más de 2000 ppm en la caja, hasta que baja a 1900. Sale siempre
    que la válvula está montada, también sin mínimo, bloqueada, en pausa y fuera de servicio.
  - **Cerrada** al arrancar (con la pausa entera por delante), en pausa de mantenimiento y fuera de servicio.
    **No tiene modo manual**, y su prueba dura 2 s como mucho, sin repetir.
- **Depósito sin agua** (solo con la capacidad `deposito` y el ajuste `deposito_sensor`
  activado): un interruptor de flotador entre el GPIO 32 y masa, que cierra cuando hay
  agua (`docs/hardware.md`). Si pasa **5 s seguidos** sin detectarla, los dos
  atomizadores se apagan con `motivo: "sin_agua"`, `sensores.deposito.ok` pasa a `false`
  y `fallos` lleva `{"sensor": "deposito", "codigo": "sin_agua"}`; vuelven cuando la
  detecta **30 s seguidos**. Un parpadeo más corto no cuenta y la cuenta empieza de cero.
  La primera lectura tras arrancar o tras activar el ajuste vale tal cual: sin agua no
  nebuliza ni un segundo. Un cable roto o un flotador sin conectar se leen como «sin
  agua»: falla hacia lo seguro. Solo añade apagado: nada de lo anterior se relaja. El
  tiempo máximo, su pausa y `sin_efecto` siguen igual (este último sigue detectando el
  depósito vacío en una caja sin flotador, o con el flotador pegado arriba); sin agua no
  se cuentan ciclos sin efecto, y un bloqueo en curso no se acorta. Tampoco la prueba de
  salidas enciende un atomizador sin agua (`409 sin_agua`). El riego tampoco riega sin agua. El ventilador y el
  calentador no dependen del agua. Los dos tiempos son constantes del firmware
  (`firmware/lib/setops_core/src/deposito.h`) y el filtro vive en RAM. Con el ajuste
  apagado (de fábrica) el pin no se mira y todo funciona como en un firmware anterior.
- **Ráfagas con reposo** (ajuste `atomizadores_reposo_s` mayor que 0, como de fábrica): solo
  añaden apagado. El tiempo de niebla de todas las ráfagas suma para
  `tiempos_maximos.atomizadores_s`, porque el reposo es siempre más corto que `pausa_s` (la de
  día y la de noche; el lazo lo recorta además a `pausa_s − 1` de las consignas en vigor) y no
  pone la cuenta a cero: al
  agotarlo, la pausa de seguridad entera, y después las ráfagas empiezan de nuevo. Por
  eso «sin efecto» cuenta igual que con la niebla seguida: cada vez que las ráfagas
  agotan el tiempo máximo es un ciclo. El reposo no cuenta como haber llegado a
  consigna. Sin SHT45 o en pausa de mantenimiento el reposo se olvida y mandan esos
  motivos; al volver se decide desde apagado, con una ráfaga entera.
- **Autoajuste de la ráfaga** (`atomizadores_autoajuste`): solo acorta la niebla y añade
  reposo. El tiempo máximo, la pausa de seguridad, `sin_efecto`, el SHT45 caído y el
  depósito sin agua mandan igual que sin él; lo aprendido está acotado (de 0,05 a 5 puntos
  por segundo) y vive en RAM.
- **Ventilador bloqueado**: la renovación que tocaba durante el bloqueo queda pendiente
  y se hace entera en cuanto termina.
- **Pausa de mantenimiento** (`POST /api/pausa`): solo añade apagado. Mientras dura no se
  enciende nada salvo las luces, que siguen su horario, pero los tiempos máximos, sus pausas de seguridad y el bloqueo largo de
  `sin_efecto` siguen contando como si el control no pidiera nada: un actuador bloqueado
  no vuelve antes por haber pausado, y una pausa más corta que `pausa_s` no pone a cero
  el tiempo encendido acumulado. La cuenta de ciclos sin efecto tampoco se toca (la caja
  abierta no demuestra que el actuador sirva). Al terminar, el lazo decide de nuevo desde
  apagado, como al volver un sensor, y la renovación que la pausa cortó o que tocaba
  mientras tanto se hace entera. Vive en RAM: un reinicio la termina, y dura como mucho
  30 minutos por petición, así que una caja olvidada en pausa vuelve sola a regular.
- **Fuera de servicio** (`PUT /api/servicio`): como la pausa, solo añade apagado, pero
  sin final y guardado en NVS. Mientras dura el lazo no enciende nada, ni la renovación de
  aire; solo la prueba de salidas puede encender la suya, con sus límites (capacidad
  `prueba_fuera_de_servicio`). Los sensores siguen midiendo y `GET /api/estado` los
  sigue dando. Se lee de la NVS antes del primer ciclo del lazo y antes de aplicar
  ninguna salida, así que ni un reinicio, ni un corte de luz, ni una actualización por
  WiFi (que no toca la NVS) encienden nada: la caja arranca ya fuera de servicio. Los
  tiempos máximos, sus pausas de seguridad y el bloqueo largo de `sin_efecto` siguen
  contando como si el control no pidiera nada. Al reactivarla el lazo decide de nuevo
  desde apagado con las consignas vigentes, como al volver un sensor: empieza por la
  renovación de aire pendiente, un actuador que estaba bloqueado no vuelve antes de
  tiempo y cada uno respeta su tiempo máximo desde el primer tramo. Ponerla fuera de
  servicio termina la pausa de mantenimiento y corta la prueba que hubiera.
- **Prueba de una salida** (`POST /api/prueba`): es la única forma de encender un
  actuador sin que lo decida el lazo, y lo hace **sin mirar los sensores** (sirve para
  comprobar el cableado antes de que haya sensores que lean). Por eso va acotada en el
  firmware, sin nada que se pueda cambiar desde la API: como mucho 10 s encendido el
  ventilador, la recirculación y la luz y 5 s los atomizadores, el calentador, la bomba de
  rellenado, el riego, el deshumidificador y el aparato de frío (estos dos, sin repetir), y 2 s la válvula de CO₂ (también sin repetir), sumando las repeticiones; una sola
  prueba a la vez; 60 s de espera entre el final de una y la siguiente del mismo
  actuador; siempre con la contraseña de actualización, y no se admite con el actuador
  bloqueado (`tiempo_maximo` o `sin_efecto`), no instalado, ni con la caja en pausa de
  mantenimiento, ni un atomizador con el depósito sin agua según su sensor de nivel. Con
  la caja fuera de servicio sí se admite (desde el 0.17.0, capacidad
  `prueba_fuera_de_servicio`): es cuando se comprueba el cableado. Un calentador con el
  SHT45 por encima de 35 °C se queda apagado con `sobretemperatura` («Techo de
  temperatura», desde el 0.24.0), y una luz por encima de su corte, también (desde el 0.34.0).
  Tampoco mira el desacuerdo entre los dos sensores de clima («Sensores de clima en desacuerdo»):
  la pide una persona y enciende igual.
  Una luz declarada `calienta` lleva los 5 s de lo que calienta. Las demás salvaguardas siguen mandando: el tiempo de la prueba cuenta
  para el tiempo máximo acumulado como cualquier otro tramo, y si lo agota la salida se
  apaga y se bloquea. No dice nada del efecto del actuador (puede ir sin sensor): ni
  cuenta ciclos sin efecto ni los perdona. Los demás actuadores siguen con el lazo.
  Empezar una pausa de mantenimiento la corta. Vive en RAM: un reinicio la corta, y al
  arrancar todo queda apagado.
- **Luz** (capacidad `luz`): encendida solo dentro de su horario y con hora de pared
  (`PUT /api/hora`). **Sin hora, apagada** (`sin_hora`, y el fallo `hora`): tras un encendido
  o una caída de tensión, hasta el siguiente sondeo de la web; es el estado seguro. Tras un
  reinicio por software (actualización, composición, nombre), un pánico o el perro guardián la
  hora se restaura de la memoria RTC (`hora.origen`) y la luz sigue con su horario. Con hora sigue su horario con la
  web parada, cambio de hora incluido (el que le dio la web; el siguiente, no). Ningún sensor la
  enciende; el SHT45 solo la apaga (abajo). **La pausa de mantenimiento no la apaga** (quien abre la caja necesita ver;
  ni calienta ni moja); fuera de servicio, sí. Como mucho **20 h seguidas** encendida: al
  agotarlas se apaga 1 h (`tiempo_maximo`), aunque un cambio de hora o un horario nuevo a
  medio tramo pidan más. Su prueba, 10 s (5 s si `calienta`), al brillo de día y sin rampa.
  - **Corte por temperatura** (capacidad `luz_regulable`, desde el 0.34.0): si el SHT45 marca más
    de `luz.corte_c` (20 a 35 °C, de fábrica 35) se apagan **todas** las luces, reguladas o no, con
    `sobretemperatura` y su fallo, y vuelven solas al bajar a 2 °C menos. **35 °C es un tope
    fijo**, el mismo del calentador encendido a mano: ni la API lo sube ni vale un valor guardado
    mayor. Vale también en la pausa de mantenimiento y en la prueba. Solo apaga: nunca enciende
    una luz fuera de su horario.
  - **Con el SHT45 caído** no se sabe la temperatura. Se apagan las luces declaradas `calienta` en
    `/api/composicion` (`fallo_sensor`); las demás siguen con su horario, salvo que ya estuvieran
    cortadas: entonces siguen apagadas hasta una lectura buena. Declara `calienta` en un foco o en
    una tira que caliente la caja de verdad.
  - **A mano** (capacidad `luces_a_mano`, desde el 0.46.0; decisión del usuario del 2026-12-28):
    `PUT /api/luces` enciende o apaga una luz un tiempo, para revisar el cultivo o fotografiarlo, a
    cualquier hora, sin hora de pared, en pausa de mantenimiento y fuera de servicio. **Siempre
    termina**: como mucho a las 20 h, y entonces vuelve sola a su horario. No salta nada de lo de
    arriba: ni el corte por temperatura, ni el SHT45 caído en las que `calienta`, ni las 20 h seguidas,
    que cuentan también lo que ya llevaba por su horario. Fuera de su horario no cuenta como «con luz»
    para el CO₂. Vive en RAM: un reinicio la devuelve a su horario. Pide siempre la contraseña de
    actualización.
- **Recirculación** (capacidad `recirculacion`): `duracion_s` cada `periodo_s` (la primera
  nada más arrancar) y, con `con_niebla`, mientras nebuliza algún atomizador. **No depende
  de ningún sensor**: sigue con el SHT45 y el SCD40 caídos. Apagada en pausa de mantenimiento
  y fuera de servicio; el ciclo cortado se hace entero al terminar. Lleva el tiempo máximo y
  la pausa del ventilador (`tiempos_maximos.ventilador_s` y `pausa_s`), aunque el ciclo o la
  niebla pidan más. Desde el 0.33.0 también acompaña al ventilador cuando enciende por un máximo
  de humedad o temperatura. Si se regula por PWM (capacidad `luz_regulable`), gira a su potencia
  de `potencias`. Su prueba, 10 s.
  - **Siempre encendida** (`recirculacion.continua`, desde el 0.51.0, capacidad
    `recirculacion_continua`): no para, a su potencia si se regula, con el motivo `continua`. Es la
    única función sin tiempo máximo ni pausa de seguridad en automático, y solo con este modo puesto:
    mover el aire de dentro ni calienta ni moja. La extracción y todas las demás salidas siguen con los
    suyos. Se apaga igual en pausa de mantenimiento, fuera de servicio y al actualizar el firmware, y la
    prueba de otra salida no la toca. Al arrancar la placa enciende en el primer ciclo del lazo, como
    el ciclo periódico. Al ponerla se olvida la pausa de seguridad que tuviera; al quitarla decide de
    nuevo, sin contar lo que llevaba, y empieza por un ciclo.
- **Modo manual** (`PUT /api/manual`, desde el 0.22.0, capacidad `manual`): una persona
  enciende o apaga a mano una de las cuatro salidas de siempre y la salida se queda así
  hasta que la devuelva a `auto`. **Encendida a mano no tiene tiempo máximo**: es una
  decisión del usuario del 2026-12-09, que aparta para el modo manual la regla del tiempo
  máximo de lo que calienta o moja. Lo que sí sigue mandando: los atomizadores y el
  calentador no encienden sin una lectura válida del SHT45 (`fallo_sensor`), el calentador
  se apaga por encima de 35 °C («Techo de temperatura», `sobretemperatura`, desde el
  0.24.0) y los atomizadores no encienden sin agua según el flotador (`sin_agua`); la pausa de
  mantenimiento apaga todo, también lo manual, y al terminar vuelve lo pedido. El desacuerdo
  entre los dos sensores de clima («Sensores de clima en desacuerdo») **no** frena lo que se
  enciende a mano: lo pide una persona, y el segundo sensor no cuenta para ello. El modo
  manual manda sobre `fuera_de_servicio` (es lo que la persona quiere comprobar con la caja
  sin regular) y sobre los bloqueos por `tiempo_maximo` y `sin_efecto`. Mientras una salida
  está en manual su tiempo máximo no cuenta y su vigilante de efecto no apunta nada; al
  volver a `auto` el lazo decide de nuevo desde apagado, con el tiempo encendido a cero y
  sin bloqueo. Apagar a mano es siempre posible. El ventilador encendido a mano gira a
  `ventilador_potencia_pct` y no cuenta como renovación de aire. Vive en RAM: un reinicio,
  un corte de luz o una actualización por WiFi devuelven todas las salidas a `auto`. Pide
  siempre la contraseña de actualización.
- **Techo de temperatura** (desde el 0.24.0): el calentador encendido a mano, o por una
  prueba de salida (también los calentadores añadidos), se apaga con
  `motivo: "sobretemperatura"` si el SHT45 marca **más de 35 °C**, y vuelve a encender lo
  pedido solo, sin tocar nada, cuando baja **de 34 °C** (1 °C de histéresis). Solo apaga:
  el modo manual sigue sin tiempo máximo, con contraseña y en RAM, y no cuenta ningún
  bloqueo. Está por encima del máximo de las consignas (`objetivo_c + banda_c`, 32 °C), así
  que el lazo en automático nunca llega a él y no cambia. Sin lectura del SHT45 no hay
  techo que mirar: lo manual ya está apagado por `fallo_sensor`, y la prueba (que no
  depende de los sensores) va con sus 5 s. Las constantes son del firmware
  (`TEMPERATURA_TECHO_MANUAL_C` y `HISTERESIS_TECHO_MANUAL_C` en
  `firmware/lib/setops_core/src/control.h`). Los atomizadores y el ventilador no lo tienen; la luz tiene su propio corte
  (arriba).
- **Bomba de rellenado** (capacidad `rellenado`): lo único de la estación que puede inundar,
  y el flotador roto (cable cortado, desconectado o atascado abajo) se lee «sin agua», que
  para ella es el lado peligroso. Por eso:
  - **Exige el flotador** (`deposito_sensor`): sin él no se deja montar
    (`422` en `PUT /api/composicion`) y, si se desactiva después, no enciende nunca
    (`fallo_sensor` y el fallo `sin_flotador`). Como mucho una por caja.
  - Arranca con el depósito vacío según el filtro de siempre (5 s sin agua) y **para con 2 s
    seguidos de contacto con agua** (un filtro corto propio: una salpicadura más breve no la
    para), al agotar `rellenado.max_s` (5 a 300 s, de fábrica 30) o al perder el permiso
    (pausa, fuera de servicio, una prueba, quitar el flotador). Entre el final de un llenado y
    el siguiente espera `rellenado.pausa_s`.
  - **Se bloquea hasta que una persona la rearme** (`POST /api/rellenado/rearmar`) si agota
    `max_s` sin que el flotador diga agua (`sin_nivel`: flotador roto o depósito más grande
    de lo que llena `max_s`), si le tocaría un llenado más de `rellenados_dia_max` en 24 h
    (`limite_diario`: una fuga, un flotador que bascula) o si la placa arranca y encuentra
    que se reinició a medio llenado (`reinicio`: un corte, el perro guardián, una caída de
    tensión al arrancar la bomba). Motivo `sin_efecto`, fallo `rellenado` y
    `rellenado.estado: "bloqueada"`. El bloqueo, y el «estoy llenando», **se guardan en la
    NVS** (clave `rell_bloq`) antes de llevar nada al pin: ni un reinicio ni un corte de luz
    la vuelven a intentar. Un reinicio pedido (actualización, cambio de composición) la para
    sabiendo que la para y no la bloquea. Un valor guardado que no se entiende, también
    bloqueada. Nada de esto se relaja ni se cambia desde la API.
  - Su propio GuardaTiempo con `max_s` y `pausa_s`, por el que cuenta también la prueba de
    salidas (5 s, como lo que moja): una prueba justo antes deja al llenado lo que quede, y
    agotarlo la bloquea igual. **No se admite la prueba con la bomba bloqueada**
    (`409 rellenado_bloqueado`). La cuenta de 24 h vive en RAM: un reinicio la pone a cero.
- **Riego** (capacidad `riego`, desde el 0.37.0): una bomba o una electroválvula, como mucho
  una por caja, que da siempre una dosis fija. Sus topes los aprobó el usuario el 2026-12-23 y
  son constantes del firmware (`firmware/lib/setops_core/src/riego.h`): se recortan también al
  regar, diga lo que diga lo guardado, y ningún `PUT` los pasa.
  - **Dosis**: 30 s de fábrica, **120 s como mucho**. **Pausa** entre dos riegos: 30 min de
    fábrica, **nunca menos de 10 min**. **Tope diario** de bomba: 10 min de fábrica, **20 min como
    mucho**. Una dosis que ya no cabe entera en el tope no se da, y no riega hasta el día
    siguiente de la hora local (`tope_diario`). Sin hora de pared, el día son 24 h del reloj
    interno.
  - **Por humedad** riega si la sonda elegida, montada, calibrada y sin fallo, baja de
    `umbral_pct` y ha pasado la pausa; con la sonda en fallo, nunca. **Por horario** riega a sus
    horas (hasta 4 al día), también sin sonda. Si en los 10 min siguientes a su hora no ha podido
    empezar, ese riego se salta: no se acumula. Sin hora de pared no riega (`sin_hora`).
  - **Se bloquea hasta que una persona lo quite** (`POST /api/riego/desbloquear`) tras **2 riegos
    seguidos sin que la sonda suba 3 puntos** entre el inicio del riego y el final de su pausa:
    no hay agua, el tubo está suelto o la sonda no está en esa maceta. Vale en los dos modos, pero
    **por horario y sin sonda no hay forma de saberlo y no se bloquea**. No cuentan un riego
    cortado a medias ni uno que empieza con la tierra ya empapada. Motivo `sin_efecto`, fallo
    `riego` y `riego.estado: "bloqueado"`.
  - **No riega** sin agua en el depósito según su flotador (`sin_agua`), con agua en la bandeja
    (`bandeja_con_agua`), en pausa de mantenimiento ni fuera de servicio; si pasa a medio riego,
    lo corta. **No tiene modo manual.**
  - **La bandeja** lleva un flotador opcional que **cierra a masa en seco y abre con agua**, al
    revés que el del depósito: un cable roto se lee «con agua» y no riega. 5 s seguidos abierto
    son agua; 30 s cerrado, seca. Sin él el riego funciona, pero nada nota que el agua rebosa.
  - El bloqueo, los segundos de hoy y el último riego **se guardan en la NVS** (clave `riego`)
    antes de encender la bomba, con la dosis entera ya contada: un reinicio o un corte a medio
    riego no regala agua ni quita el bloqueo. Tras un reinicio, y hasta tener hora, la pausa cuenta
    desde el arranque. Lo guardado que no se entiende deja el riego bloqueado (`ilegible`).
  - La prueba de salidas la enciende 5 s como mucho, como lo que moja, y **suma al tope
    diario**; no se admite con el riego bloqueado, sin agua, con agua en la bandeja ni si no
    cabe en lo que queda de hoy.
- **Firmware colgado**: un perro guardián reinicia la placa a los 30 s y arranca con
  todo apagado. La web lo ve como un `uptime_s` que vuelve a empezar y, con la capacidad
  `diagnostico`, con `diagnostico.motivo_reinicio: "perro_guardian"`. Con la capacidad
  `registro`, queda además en `GET /api/registro`.

### `GET /api/historial`

Las lecturas que la estación guarda por su cuenta, para que el histórico no dependa de
que la web esté encendida: **una muestra por minuto de las últimas 24 h** (1 440
muestras) en un búfer circular **en la memoria RAM** del ESP32. Lleno, cada muestra nueva
pisa la más vieja. No se escribe en la flash: **un reinicio de la estación lo vacía**
(un corte de luz, una actualización, el perro guardián), y las muestras vuelven a
empezar con `uptime_s` desde cero. Solo con la capacidad `historial`. Sin autenticación,
como los demás `GET`.

```http
GET /api/historial?desde_s=86400&limite=3 HTTP/1.1
```

| Parámetro | Tipo | Por defecto | Qué hace |
|---|---|---|---|
| `desde_s` | entero de 0 a 4294967295 | `0` | Devuelve las muestras con `uptime_s` mayor o igual. Si es anterior a la más vieja que queda, empieza por esa; si es posterior a la última, no devuelve ninguna (no es un error) |
| `limite` | entero desde 1 | `240` | Cuántas muestras como mucho. **Por encima de 240 se recorta a 240**, sin error |

Los dos son opcionales y van escritos solo con cifras: ni signo, ni decimales, ni
vacíos. Si alguno no vale, `422 historial_invalido` con el parámetro en `detalles`. Los
parámetros que la estación no conoce se ignoran.

Respuesta `200`:

```json
{
  "uptime_s": 86652,
  "periodo_s": 60,
  "campos": ["uptime_s", "temperatura_c", "humedad_pct", "co2_ppm", "atomizador_a", "atomizador_b", "ventilador", "calentador"],
  "muestras": [
    [86400, 21.4, 91.2, 734, 0.25, 0.25, 0, 0],
    [86460, 21.4, 90.8, 741, 0, 0, 1, 0.07],
    [86520, null, null, 748, 0, 0, 0.5, 0]
  ],
  "siguiente_s": 86580
}
```

| Campo | Tipo | Significado |
|---|---|---|
| `uptime_s` | entero | Segundos desde el arranque en el momento de responder. Con él se pone hora a las muestras: una muestra es de hace `uptime_s - muestra.uptime_s` segundos |
| `periodo_s` | entero | Segundos entre dos muestras: `60` |
| `campos` | lista de strings | El nombre de cada columna de las filas de `muestras`, en su orden. Siempre estas ocho primero y en este orden; con la capacidad `salidas_extra`, detrás una por cada salida añadida (su id, en el orden de la composición del arranque: `[..., "calentador", "atomizador_c", "ventilador_2"]`). Con la capacidad `clima_2` y el segundo sensor de clima declarado, al final del todo van además `clima_2_temperatura_c` y `clima_2_humedad_pct`. Si un firmware futuro añade más columnas, irán al final y aquí. Quien lee busca cada columna por su nombre e ignora las que no conozca |
| `muestras` | lista de filas | Como mucho `limite` filas, de la más vieja a la más nueva, con `uptime_s` estrictamente creciente. Cada fila es una lista con un valor por columna. Vacía si no hay ninguna |
| `siguiente_s` | entero \| null | Si quedan muestras más nuevas que no han cabido, el `uptime_s` de la primera: es el `desde_s` de la página siguiente. `null` si no quedan |

Columnas de cada fila:

| Columna | Tipo | Significado |
|---|---|---|
| `uptime_s` | entero | Segundos desde el arranque al **acabar** el minuto de la muestra: `60`, `120`, `180`… La muestra `120` resume de los 60 a los 120 s |
| `temperatura_c` | número \| null | Media de las lecturas válidas del SHT45 en ese minuto (lo que usa el lazo: `control.temperatura_c`), con un decimal. `null` si no hubo ninguna en todo el minuto |
| `humedad_pct` | número \| null | Lo mismo con la humedad (`control.humedad_pct`), con un decimal |
| `co2_ppm` | entero \| null | Media de las lecturas válidas del SCD40 en ese minuto (`control.co2_ppm`). `null` si no hubo ninguna |
| `atomizador_a`, `atomizador_b`, `ventilador`, `calentador` | número de 0 a 1 | Fracción del minuto que ese actuador estuvo encendido, con dos decimales: `0` nada, `1` todo el minuto, `0.25` quince segundos. Nunca `null`; un actuador no instalado va a `0` |
| `<id de una salida añadida>` | número de 0 a 1 | Lo mismo para cada salida añadida (capacidad `salidas_extra`). Cambiar la composición reinicia la placa, así que todas las muestras de una respuesta tienen las mismas columnas |
| `clima_2_temperatura_c`, `clima_2_humedad_pct` | número \| null | Media de las lecturas válidas del segundo sensor de clima en ese minuto, ya con su corrección, con un decimal. Las dos van juntas y al final, detrás de las salidas añadidas, **solo si la composición del arranque lo declara** (capacidad `clima_2`); `null` las dos en el minuto en que no dio ninguna lectura válida. Sus nombres no valen como id de salida (pasan de 16 caracteres), así que quien toma por salidas añadidas las columnas que no conoce las ignora. No dicen nada de lo que reguló la caja: eso son `temperatura_c` y `humedad_pct` |

Para leerlo entero se pide sin `desde_s` y se repite con `desde_s=<siguiente_s>` hasta
que `siguiente_s` sea `null`: no se repite ni se salta ninguna muestra, aunque entre dos
páginas entren muestras nuevas o se pisen las más viejas. Las 24 h completas son seis
páginas de 240.

Detalles:

- **Tamaño**: cada muestra ocupa 24 bytes en la estación (33,8 KiB las 1 440, en memoria
  estática: una fracción por cada una de las 10 salidas posibles y, desde el 0.48.0, los 4 bytes
  del segundo sensor de clima, lo lleve la caja o no; antes eran 20 bytes y 28,1 KiB) y la
  respuesta más grande, con 240 filas, 6 salidas añadidas y el segundo sensor de clima, no pasa
  de 24 KiB (cada fila, 56 + 5 · 6 + 13 caracteres como mucho; 14 KiB sin añadidas ni segundo
  sensor).
- **Lo que no lleva**: la temperatura del sustrato, la luz (`sensores.bh1750`), la humedad del
  suelo (`sensores.suelo_1` y `suelo_2`) ni el pH y la conductividad del agua (`sensores.ph` y
  `ec`), que habrían pedido otros 4 bytes por muestra cada una: 5,6 KiB más de memoria estática
  para una medida que no regula nada. El segundo sensor de clima sí los lleva (desde el
  0.48.0), porque contrastar los dos sensores pide verlos en la misma gráfica. Los minutos que la web rellene con este historial se quedan sin ella.
- **Resolución**: la estación guarda la temperatura y la humedad en décimas, el CO₂ en
  ppm (hasta 65 534) y las fracciones en centésimas.
- **Minutos sin muestra**: si el lazo de control se queda parado más de un minuto (una
  subida de firmware que se corta, por ejemplo), esos minutos no tienen fila: entre dos
  filas seguidas puede haber más de `periodo_s`.
- **Primer minuto**: la primera muestra tras arrancar es la de `uptime_s: 60`. Hasta
  entonces `muestras` va vacía.
- Otros métodos: `405` con `Allow: GET`. Mientras arranca, `503 ocupado`.

### `GET /api/registro`

Los **últimos 16 arranques** de la placa, con el motivo de cada uno y cuánto estuvo
encendida. A diferencia del historial, vive **en la NVS**: sobrevive a reinicios, cortes de
luz y actualizaciones por WiFi. Solo con la capacidad `registro`. Sin autenticación, como
los demás `GET`; no tiene parámetros.

```http
GET /api/registro HTTP/1.1
```

Respuesta `200`:

```json
{
  "arranques": 12,
  "reinicios": [
    { "n": 10, "motivo": "encendido", "duracion_s": 907200 },
    { "n": 11, "motivo": "caida_tension", "duracion_s": 3600 },
    { "n": 12, "motivo": "perro_guardian", "duracion_s": null }
  ]
}
```

| Campo | Tipo | Significado |
|---|---|---|
| `arranques` | entero | Cuántas veces ha arrancado la placa desde que tiene registro, este arranque incluido. Es el `n` del último de `reinicios` y lo mismo que `diagnostico.arranques` de `GET /api/estado`. `0` solo si la lista está vacía |
| `reinicios` | lista | Como mucho 16, **del más viejo al más nuevo**, con `n` estrictamente creciente. El último es siempre el arranque en curso |
| `reinicios[].n` | entero | Número de arranque, desde 1. Puede haber huecos al principio: los más viejos se olvidan |
| `reinicios[].motivo` | string | Por qué arrancó esa vez: las mismas cadenas que `diagnostico.motivo_reinicio` (`encendido`, `perro_guardian`, `caida_tension`, `reinicio_pedido`, `panico`, `otro`) |
| `reinicios[].duracion_s` | entero \| null | Cuánto estuvo encendida la placa en ese arranque. `null` en el arranque en curso (su tiempo es `uptime_s` de `/api/estado`) y en uno que no se pudo cerrar |

Detalles:

- **La duración es un mínimo**: la placa guarda su `uptime_s` en la NVS al arrancar (0),
  **una vez por hora** y antes de un reinicio pedido (actualización, cambio de WiFi o de
  nombre). Al arrancar, cierra el arranque anterior con el último valor guardado. Tras un
  corte de luz o un perro guardián se queda corta hasta en una hora (un arranque que
  cayó antes de su primera hora sale con `0`); tras un reinicio pedido es exacta.
- **Flash**: en marcha normal la placa escribe en la NVS una vez por hora (4 bytes) y el
  registro entero una vez por arranque.
- **Registro ilegible**: si lo guardado en la NVS no se puede leer (corrupto, de otro
  formato), el registro empieza vacío y `arranques` vuelve a contar desde 1. Quien lo lea
  ha de aceptar que `arranques` baje (por eso, o porque la placa sea otra).
- **Sin hora**: la placa no tiene reloj de pared. Quien quiera fechar los arranques ha
  de hacerlo al verlos: el en curso empezó hace `uptime_s`.
- Otros métodos: `405` con `Allow: GET`. Mientras arranca, `503 ocupado`.

### `GET /api/placa`

La **ficha de la placa**: lo que la placa sabe de sí misma y de lo que tiene conectado.
Sirve para enseñar cada placa con sus sensores y sus salidas y para dibujar su conexión
sin dar por supuestos los pines. Solo con la capacidad `placa` (firmware 0.19.0). Solo
lectura y sin autenticación, como los demás `GET`; no tiene parámetros. No cambia nada del
lazo de control ni de las salvaguardas.

```http
GET /api/placa HTTP/1.1
```

Respuesta `200`:

```json
{
  "chip": {
    "modelo": "ESP32-D0WD-V3",
    "revision": 301,
    "nucleos": 2,
    "frecuencia_mhz": 240,
    "flash_bytes": 4194304,
    "particion": "app0",
    "sdk": "v5.5.1"
  },
  "red": {
    "conectada": true,
    "ip": "192.168.1.50",
    "mdns": "setops-caja1.local",
    "ssid": "MiWifi",
    "canal": 6,
    "rssi_dbm": -58,
    "caidas": 2,
    "ultima_caida_s": 41,
    "sin_red_s": 95,
    "portales_sin_red": 1
  },
  "i2c": {
    "sda": 21,
    "scl": 22,
    "frecuencia_hz": 100000,
    "recuperaciones": 0,
    "escaneo": { "edad_s": 12, "completo": true, "direcciones": ["0x44", "0x62"] }
  },
  "sensores": {
    "sht45": { "instalado": true, "detectado": true, "conexion": "i2c", "direccion": "0x44", "serie": "0F3A9C21", "fallos": 0,
               "fallos_por_tipo": { "sin_respuesta": 0, "crc": 0, "fuera_de_rango": 0, "saturado": 0 } },
    "scd40": { "instalado": true, "detectado": true, "conexion": "i2c", "direccion": "0x62", "serie": "F8969F073BBE", "fallos": 3,
               "fallos_por_tipo": { "sin_respuesta": 1, "crc": 2, "fuera_de_rango": 0, "saturado": 0 } },
    "deposito": { "instalado": false, "detectado": null, "conexion": "digital", "pin": 32, "serie": null, "fallos": 0 },
    "sustrato": { "instalado": false, "detectado": null, "conexion": "un_hilo", "pin": 4, "serie": null, "fallos": 0,
                  "fallos_por_tipo": { "sin_respuesta": 0, "crc": 0, "fuera_de_rango": 0, "saturado": 0 } }
  },
  "salidas": {
    "atomizador_a": { "pin": 25, "instalado": true, "activo_bajo": false, "pwm": false, "canal": null, "conmutador": "sin_declarar", "funcion": "humedad" },
    "atomizador_b": { "pin": 26, "instalado": true, "activo_bajo": false, "pwm": false, "canal": null, "conmutador": "sin_declarar", "funcion": "humedad" },
    "ventilador": { "pin": 27, "instalado": true, "activo_bajo": false, "pwm": true, "canal": 0, "conmutador": "mosfet", "funcion": "extraccion" },
    "calentador": { "pin": 33, "instalado": true, "activo_bajo": false, "pwm": false, "canal": null, "conmutador": "sin_declarar", "funcion": "calor" }
  },
  "pines_reservados": [
    { "pin": 0, "uso": "boton_boot" },
    { "pin": 1, "uso": "serie_tx" },
    { "pin": 2, "uso": "led" },
    { "pin": 3, "uso": "serie_rx" },
    { "pin": 6, "uso": "flash" },
    { "pin": 7, "uso": "flash" },
    { "pin": 8, "uso": "flash" },
    { "pin": 9, "uso": "flash" },
    { "pin": 10, "uso": "flash" },
    { "pin": 11, "uso": "flash" }
  ],
  "pines": {
    "libres_salida": [13, 14, 16, 17, 18, 19, 23],
    "solo_entrada": [34, 35, 36, 39]
  },
  "nvs": {
    "entradas_usadas": 113,
    "entradas_libres": 391,
    "entradas_total": 504,
    "ultimo_error": { "codigo": "ESP_FAIL", "clave": "fuera_serv", "hace_s": 42 }
  }
}
```

(El ejemplo es de un firmware con `composicion` y sin `salidas_extra`: con ellas cada salida
lleva además `conmutador` y `funcion`, y las añadidas salen detrás.)

Todos los campos van siempre (salvo los que dependen de una capacidad); lo que no se sabe o no aplica es `null`, nunca falta. Los
pines son números de GPIO (de 0 a 39).

| Campo | Tipo | Significado |
|---|---|---|
| `chip.modelo` | string | Modelo del chip según sus eFuses, por ejemplo `ESP32-D0WD-V3` |
| `chip.revision` | entero | Revisión del silicio como la da el ESP-IDF: mayor × 100 + menor (`301` es la v3.1) |
| `chip.nucleos` | entero | Núcleos del procesador |
| `chip.frecuencia_mhz` | entero | Frecuencia del procesador |
| `chip.flash_bytes` | entero | Tamaño de la memoria flash |
| `chip.particion` | string \| null | Partición de aplicación en marcha (`app0` o `app1`): lo mismo que `ota.particion` de `/api/info` |
| `chip.sdk` | string | Versión del ESP-IDF con la que se compiló el firmware |
| `red.conectada` | booleano | Si la WiFi está conectada. Con `false` (la ficha se pide entonces por el punto de acceso del portal), `ip`, `ssid`, `canal` y `rssi_dbm` son `null` |
| `red.ip` | string \| null | Dirección IPv4 en la red de casa |
| `red.mdns` | string \| null | Nombre mDNS completo, `setops-<nombre>.local`. `null` si mDNS no ha arrancado |
| `red.ssid` | string \| null | Nombre de la red WiFi. **La contraseña no sale nunca**, ni aquí ni en ninguna otra respuesta |
| `red.canal` | entero \| null | Canal WiFi |
| `red.rssi_dbm` | entero \| null | Señal, como `wifi_rssi_dbm` de `/api/estado` |
| `red.caidas` | entero | Veces que la placa ha perdido la WiFi desde el arranque (ver «Caídas de la WiFi» más abajo). Este campo y los tres siguientes, solo con la capacidad `diagnostico_red` (desde el 0.26.0); van siempre los cuatro, también con `conectada: false` |
| `red.ultima_caida_s` | entero \| null | Segundos que duró la última caída; si la placa sigue sin WiFi, los que lleva. `null` si no ha habido ninguna |
| `red.sin_red_s` | entero | Segundos sin WiFi desde el arranque: la suma de las caídas más lo que tardó en conectar la primera vez |
| `red.portales_sin_red` | entero | Veces que el portal de configuración se abrió solo por llevar 60 s sin WiFi. No cuenta el del botón BOOT ni el de una placa sin WiFi configurada |
| `red.recuperacion.reintentos`, `red.recuperacion.reinicios_radio` | entero | Intentos de conexión y reinicios de la radio desde el arranque. Este grupo, solo con la capacidad `recuperacion_red` (desde el 0.45.0) |
| `red.recuperacion.clientes_portal` | entero | Aparatos conectados ahora a la red de configuración |
| `red.recuperacion.ultimo_error` | objeto \| null | Por qué falló o se perdió la última conexión desde el arranque: `codigo` (el `wifi_err_reason_t` del ESP-IDF; 255, la placa no pudo empezar el intento) y `clase` (`red_no_vista`, `clave_rechazada`, `senal_perdida`, `router_rechaza`, `no_empieza` u `otro`) |
| `red.recuperacion.ultima_larga` | objeto \| null | La última caída de 3 min o más, sumando los reinicios que hubiera en medio: `sin_red_s`, `reintentos`, `reinicios_radio`, `reinicios_placa`, `clientes_portal` (los que llegó a haber a la vez), `ultimo_error` y `resuelta_con`: `reintento`, `reinicio_radio`, `reinicio_placa`, `arranque` (alguien la apagó y la encendió) o `null` si sigue sin red. Tras un corte de luz puede faltarle hasta una hora |
| `i2c.sda`, `i2c.scl` | entero | Pines del bus I²C |
| `i2c.frecuencia_hz` | entero | Frecuencia del bus |
| `i2c.recuperaciones` | entero | Veces que la placa ha liberado el bus desde el arranque (ver «Recuperaciones del bus» más abajo). Solo con la capacidad `diagnostico_red` |
| `i2c.escaneo.edad_s` | entero \| null | Segundos desde el último escaneo del bus. `null` si aún no se ha hecho ninguno |
| `i2c.escaneo.completo` | booleano | `true` si el escaneo recorrió todas las direcciones. Con `false`, que una dirección no esté en la lista no quiere decir que no haya nadie |
| `i2c.escaneo.direcciones` | array de string | Direcciones de 7 bits que contestaron, como `0x44` (dos cifras hexadecimales en mayúsculas), de menor a mayor. Puede traer otras que no son de los sensores de la estación |
| `sensores.<id>` | objeto | Uno por sensor, siempre los cuatro: `sht45`, `scd40`, `deposito` (flotador de nivel) y `sustrato` (sonda DS18B20). Y, con la capacidad `bh1750` y solo si la placa lo ha encontrado desde que arrancó, detrás `bh1750` (sensor de luz): `{"instalado": true, "detectado": true, "conexion": "i2c", "direccion": "0x23", "serie": null, "fallos": 0, …}`, con la dirección en la que contestó. Con la capacidad `clima_2`, y solo si la composición del arranque lo declara, `clima_2` (el segundo sensor de temperatura y humedad), como los demás de I²C más su `modelo` (detrás de `instalado`) y su `sitio` (al final): `{"instalado": true, "modelo": "sht31", "detectado": true, "conexion": "i2c", "direccion": "0x45", "serie": null, "fallos": 0, "fallos_por_tipo": {…}, "sitio": "caja"}`. Y, con la capacidad `suelo`, las sondas de humedad del suelo que lleve la caja: `"suelo_1": {"instalado": true, "detectado": true, "conexion": "analogica", "pin": 34, "serie": null, "fallos": 0, …}`. Y, con la capacidad `ph_ec`, las sondas del agua que haya encontrado: `"ec": {"instalado": true, "modelo": "ezo", "detectado": true, "conexion": "i2c", "direccion": "0x64", "serie": null, "fallos": 0, …}`. Y, con la capacidad `riego`, `bandeja` (flotador de la bandeja del riego) si la lleva, con la misma forma que `deposito` |
| `sensores.<id>.instalado` | booleano | La caja lleva ese sensor. `sht45`, siempre `true`; `scd40`, `true` salvo que se declare sin él en `/api/composicion` (`piezas_ausentes`; `detectado` sigue diciendo si contesta en el bus); `deposito` y `sustrato`, lo que digan sus ajustes (`deposito_sensor` y `sonda_sustrato`) |
| `sensores.<id>.detectado` | booleano \| null | La placa lo ve conectado. `null` si no se puede saber (ver más abajo) |
| `sensores.sht45.modelo` | string | `sht45`, `sht31` o `bme280`: el declarado en `/api/composicion` con el que arrancó, detrás de `instalado`. Si el que hay montado es otro, `detectado` es `false`. Solo con la capacidad `modelos_sensor` (el ejemplo de arriba no la tiene) |
| `sensores.sht45.presion_hpa` | número \| null | Presión del aire, con un decimal. Solo sale con un BME280; `null` si su última medida no vale. Es con lo que se compensa el sensor de CO₂ en lugar de la altitud |
| `sensores.scd40.modelo` | string \| null | `scd40`, `scd41` o `scd43`, leído del sensor al arrancar su medida. `null` si aún no se ha leído o no se reconoce. Va al final. Solo con la capacidad `modelos_sensor` |
| `sensores.<id>.conexion` | string | `i2c`, `digital` (un contacto en un GPIO) o `un_hilo` (bus de un hilo, 1-Wire). Quien lo lea ha de aceptar cadenas nuevas |
| `sensores.<id>.direccion` | string | Solo con `conexion: "i2c"`: su dirección en el bus. La de `sht45`, donde ha contestado (0x44; el SHT31, 0x44 o 0x45; el BME280, 0x76 o 0x77) o, si aún no lo ha hecho, la primera de su modelo |
| `sensores.<id>.pin` | entero | Solo si no va por I²C: su GPIO. Se da también con `instalado: false`: ese pin está apartado para él |
| `sensores.<id>.serie` | string \| null | Número de serie que da el propio sensor, en hexadecimal y en mayúsculas: 8 cifras el SHT45, 12 el SCD40 y 16 la DS18B20 (su código ROM entero, que empieza por la familia `28`). `null` si el sensor no lo da (el flotador, un SHT31 o un BME280), si todavía no se ha leído o si el sensor ha dejado de contestar |
| `sensores.<id>.fallos` | entero | Cuenta de fallos desde el arranque (ver más abajo). Un reinicio la pone a `0` |
| `sensores.<id>.fallos_por_tipo` | objeto | `fallos` repartido por código, siempre con los cuatro: `sin_respuesta`, `crc`, `fuera_de_rango` y `saturado` (los de `fallos[].codigo` de `/api/estado`), enteros que suman `fallos`. Solo con la capacidad `diagnostico_red` y solo en `sht45`, `scd40`, `sustrato`, `bh1750`, `clima_2`, `suelo_1` y `suelo_2`; `deposito` no lo lleva |
| `salidas.<id>` | objeto | Una por actuador: siempre las cuatro de siempre y primero (`atomizador_a`, `atomizador_b`, `ventilador` y `calentador`) y, con la capacidad `salidas_extra`, detrás las añadidas, con la misma forma. Quien lo lea ha de aceptar ids que no conoce |
| `salidas.<id>.funcion` | string | `humedad`, `extraccion` o `calor` (la de `/api/composicion`). Solo con la capacidad `salidas_extra` |
| `salidas.<id>.pin` | entero | Su GPIO, el mismo de `actuadores.<id>.salida.pin` de `/api/estado`. Se da también con `instalado: false`: el firmware lo sigue manejando (apagado) |
| `salidas.<id>.instalado` | booleano | Como `actuadores.<id>.instalado` de `/api/estado` |
| `salidas.<id>.activo_bajo` | booleano | La polaridad que usan los pines (la del arranque), como `actuadores.<id>.salida.activo_bajo` |
| `salidas.<id>.pwm` | booleano | La salida se regula por PWM: solo las que lo piden (de extracción y, con `luz_regulable`, de recirculación y luz) con un MOSFET activo a nivel alto (`/api/composicion`), como mucho cuatro |
| `salidas.<id>.conmutador` | string | Qué la conmuta: `sin_declarar`, `mosfet`, `rele` o `ssr` (el del arranque). Solo con la capacidad `composicion`; sin ella falta |
| `salidas.<id>.canal` | entero \| null | Canal del periférico LEDC que usa (0 a 3; el ventilador de siempre, el 0 si se regula). `null` sin PWM |
| `pines_reservados` | lista | Los GPIO que no son de un sensor ni de una salida y tampoco están libres, ordenados por `pin`. Junto con los de `i2c`, `sensores` y `salidas` son todos los que no se pueden ofrecer para otra cosa |
| `pines_reservados[].uso` | string | `boton_boot` (botón BOOT, abre el portal; pin de arranque), `led` (LED de la placa; pin de arranque), `flash` (van a la memoria flash: nada conectado ahí), `serie_tx` y `serie_rx` (puerto serie del USB), y el contacto del botón de los atomizadores que lo llevan (`pin_pulso` de `/api/composicion`; hasta el 0.20.0, un firmware compilado con `ATOMIZADOR_POR_PULSO`): `boton_atomizador_a`, `boton_atomizador_b` o `boton_<id>` para uno añadido. Quien lo lea ha de aceptar cadenas nuevas |
| `pines` | objeto | Solo con la capacidad `composicion_pines`. Lo que la web puede ofrecer al mover o añadir una salida |
| `pines.libres_salida` | lista de enteros | GPIO que valen para una salida (o el pulso, el flotador, la sonda o el I²C) y no usa nada de la composición del arranque, de menor a mayor. Con la de fábrica, `[13, 14, 16, 17, 18, 19, 23]` |
| `pines.solo_entrada` | lista de enteros | Los GPIO de solo entrada de la placa, `[34, 35, 36, 39]`: no tienen resistencias internas y solo valen para una sonda de humedad del suelo |
| `nvs` | objeto | La memoria NVS de la placa, donde guarda consignas, ajustes, composición, nombre, WiFi y el resto de lo que sobrevive a un reinicio. Solo con la capacidad `nvs` (desde el 0.22.0) |
| `nvs.entradas_usadas`, `nvs.entradas_libres`, `nvs.entradas_total` | entero \| null | Entradas de 32 bytes de toda la partición, de todos los espacios (también los de la WiFi y la calibración de la radio), según `nvs_get_stats` del ESP-IDF. `null` si no se pudo leer. Con pocas libres (menos de unas 30) los cambios pueden empezar a fallar |
| `nvs.ultimo_error` | objeto \| null | El último fallo al escribir en la NVS desde el arranque; `null` si no ha habido ninguno. Un reinicio lo olvida |
| `nvs.ultimo_error.codigo` | string | Código del ESP-IDF, como `ESP_ERR_NVS_NOT_ENOUGH_SPACE` (llena) o `ESP_FAIL` / `ESP_ERR_FLASH_OP_FAIL` (la flash no aceptó la escritura: lo típico de una alimentación que no aguanta el pico de la escritura) |
| `nvs.ultimo_error.clave` | string | La clave que no se pudo escribir, como `fuera_serv` o `consignas` |
| `nvs.ultimo_error.hace_s` | entero | Segundos desde ese fallo |

Detalles:

- **El escaneo del bus** pregunta a cada dirección de `0x08` a `0x77` si hay alguien (una
  escritura vacía, que no cambia nada en ningún sensor). Se hace **al pedir la ficha, como
  mucho una vez por minuto**: entre medias se sirve el último, con su `edad_s`. Lo lanza el
  servidor web, **nunca el lazo de control**, y dura unos 25 ms; si se alarga más de
  250 ms o el bus da un error, se corta y sale con `completo: false`. Con el bus
  diagnosticado como averiado (un fallo `bus_*` en `/api/estado`) ni se intenta: la lista
  va vacía y `completo` es `false`.
- **`detectado`**: para `sht45` y `scd40` es `true` si su dirección contestó en el último
  escaneo o si el sensor está dando lecturas válidas (un escaneo puede pillarlo a media
  medida); `false` si no y el escaneo fue completo; `null` si no hay escaneo completo.
  Para `sustrato`, con el ajuste activado, si hay una sonda localizada en su bus; con el
  ajuste apagado el pin no se toca y es `null`. Para `deposito` y `bandeja` es siempre `null`: un
  flotador es un contacto y no se puede distinguir de un cable suelto. Para `suelo_1` y
  `suelo_2`, si la última medida es la de una sonda bien conectada.
- **`fallos`**: para `sht45`, `scd40` y `sustrato` son las **lecturas fallidas** desde el
  arranque (sin respuesta, CRC, fuera de rango o saturación), lleguen o no a dar el sensor
  por caído; con un sensor desconectado crece sin parar, una por cada intento (el SHT45 se
  intenta cada 2 s; el SCD40 y la sonda, cada pocos segundos). Para `deposito` son
  las **veces que ha dado el depósito por vacío**. Las de `sustrato` y `deposito` vuelven
  a `0` al desactivar su ajuste, y con el ajuste apagado valen `0`.
- **`fallos_por_tipo`** dice qué revisar: muchos `sin_respuesta` son un cable suelto o un
  sensor al que no le llega la alimentación; muchos `crc`, ruido eléctrico o un cable
  demasiado largo (la trama llega, pero dañada); `fuera_de_rango`, una lectura imposible
  de un sensor dañado; `saturado`, el SHT45 mojado por condensación (solo él lo da). Con
  el ajuste de la sonda apagado, los cuatro de `sustrato` valen `0`, como `fallos`.
- **Caídas de la WiFi** (`red.caidas` y los tres que la acompañan): la placa cuenta cada
  paso de conectada a sin conexión. Lo que tarda en conectar al arrancar no es una caída,
  pero sí suma en `sin_red_s` (todo el rato, si el router estaba apagado). Viven en RAM y
  **un reinicio las pone a cero**, así que sirven para distinguir los dos motivos de un
  hueco en lo que guarda la web: si `caidas` ha subido, la placa siguió regulando y solo
  faltó la red; si `uptime_s` de `/api/estado` es corto y hay un arranque nuevo en
  `/api/registro`, la placa se reinició. Solo informan: nada del lazo de control las mira.
- **Volver a la WiFi** (`red.recuperacion`, capacidad `recuperacion_red`): sin red, la placa hace esto, de
  lo que menos molesta a lo que más, y el lazo sigue regulando mientras tanto:
  1. **Reintenta** cada 30 s. Con algún aparato conectado al portal, cada 2 min (el intento lo corta un
     momento); antes del 0.45.0 un móvil conectado los paraba del todo.
  2. **Reinicia la radio** a los 3 min y después cada 5 (con un aparato en el portal, cada 10): la apaga del
     todo y la enciende, y vuelve a abrir el portal si lo estaba.
  3. **Reinicia la placa** a los 30 min; si sigue sin red, espera el doble cada vez, hasta uno al día. Solo en
     un momento seguro: sin pausa de mantenimiento, prueba, modo manual ni actualización en marcha, con
     apagado todo lo que caliente, moje, enfríe, seque o dé gas y sin ninguna pausa de seguridad
     (`bloqueo_restante_s`) pendiente, que un reinicio olvidaría. Si ese momento no llega, no se reinicia. Con
     una salida en manual no se reinicia nunca: la devolvería a `auto`.

  Con el portal abierto a mano (botón BOOT) no hace ni lo segundo ni lo tercero, ni reintenta si hay alguien
  conectado; se cierra solo a los 5 min. Una **caída larga** es la de 3 min o más: se guarda en la NVS al
  empezar, cada hora, antes de reiniciar la placa y al acabar.
- **Recuperaciones del bus** (`i2c.recuperaciones`): cuando el SHT45 y el SCD40 fallan a
  la vez tres veces seguidas (sin respuesta o CRC), la placa libera el bus con nueve
  pulsos de SCL y una parada, por si un sensor se quedó sujetando SDA, y mide las líneas
  (los fallos `bus_*` de `/api/estado`). Cada vez suma una; con el bus averiado crece
  mientras dure. Unas pocas sueltas con los sensores bien son ruido o un cable al límite.
- **Números de serie**: el del SCD40 solo se puede leer con el sensor en reposo, así que
  se lee cada vez que arranca su medida (al encender y tras reconfigurarlo o recalibrarlo);
  el del SHT45, tras su primera lectura válida. Si un sensor deja de contestar, su serie
  vuelve a `null` hasta que se lea otra vez: puede que el que vuelva sea otro.
- Otros métodos: `405` con `Allow: GET`. Mientras arranca, `503 ocupado`.

### `GET /api/consignas`

Las consignas en uso, tal como están guardadas en NVS. Con el ciclo día y noche de la placa
activo (capacidad `ciclo`, grupo `ciclo` de `/api/funciones`) son las **consignas de día**: en
el tramo de noche el lazo regula con las de `ciclo.noche`, y `ciclo.tramo` de `GET /api/estado`
dice cuáles valen ahora. `PUT /api/consignas` cambia siempre estas, las de día.

```http
GET /api/consignas HTTP/1.1
Host: setops-caja1.local
```

```json
{
  "humedad": {
    "objetivo_pct": 90,
    "banda_pct": 5,
    "maxima_pct": null,
    "vpd_objetivo_kpa": null,
    "modo": "humedad",
    "regular": true
  },
  "co2": {
    "maximo_ppm": 800,
    "minimo_ppm": null,
    "regular": true
  },
  "temperatura": {
    "objetivo_c": 21,
    "banda_c": 1.5,
    "maxima_c": null,
    "regular": true
  },
  "renovacion": {
    "periodo_s": 900,
    "duracion_s": 60,
    "regular": true
  },
  "tiempos_maximos": {
    "atomizadores_s": 120,
    "ventilador_s": 900,
    "calentador_s": 600,
    "pausa_s": 300
  }
}
```

- **Humedad**: los atomizadores (los dos a la vez) encienden por debajo de
  `objetivo_pct − banda_pct` y apagan al llegar a `objetivo_pct + banda_pct`.
- **Ráfagas** (capacidad `rafagas_caja`): la ráfaga y el reposo son los ajustes
  `atomizadores_rafaga_s` y `atomizadores_reposo_s` de `/api/ajustes` (ver allí), los mismos
  con las consignas de día y con las de noche; hasta el 0.28.0 eran las consignas
  `humedad.rafaga_s` y `humedad.reposo_s` (capacidad `rafagas`, de fábrica 120 y 0). Con
  `reposo_s` a 0 la niebla es seguida y `rafaga_s` no hace nada. Con `reposo_s` mayor que 0
  (de fábrica, 30 y 90), mientras falte
  humedad los atomizadores nebulizan `rafaga_s`, se apagan `reposo_s` (motivo `reposo`)
  y al acabar el reposo se vuelve a mirar la histéresis: otra ráfaga si la humedad sigue
  por debajo de `objetivo_pct + banda_pct`, o `en_consigna` si ya llegó. Durante el
  reposo no se decide nada con la humedad (un pico de niebla delante del sensor no
  cuenta); durante la ráfaga sí, y se corta al llegar a `objetivo_pct + banda_pct`.
  Sirve para que la niebla se reparta antes de medir, si la niebla seguida satura el
  SHT45 o se pasa de la consigna. Una ráfaga más larga que `atomizadores_s` no llega a
  terminar: la corta el tiempo máximo. Con un reposo largo para lo que nebuliza la
  ráfaga la caja puede no llegar al objetivo, y entonces acaba en `sin_efecto` como si
  faltara agua. Son de la caja, no del cultivo ni del tramo del día: por eso son ajustes, y
  los perfiles de la web no las tocan.
- **Autoajuste de la ráfaga** (capacidad `autoajuste_rafaga`, ajuste
  `atomizadores_autoajuste`, de fábrica activado): la niebla tarda en llegar al SHT45, y con
  la niebla seguida la caja se pasa de la consigna varios puntos después de apagar los
  atomizadores. Con el autoajuste:
  - cada ráfaga dura `(objetivo_pct − humedad) × 0,8 / ganancia` segundos, entre 2 y
    `atomizadores_rafaga_s`, que pasa a ser el **máximo** de una ráfaga;
  - tras cada ráfaga hay siempre reposo: `atomizadores_reposo_s`, o 60 s si es 0 (siempre por
    debajo de `pausa_s`);
  - los atomizadores dejan de pedir al llegar a `objetivo_pct` (no a `objetivo_pct +
    banda_pct`): lo que va de camino al sensor pone el resto. Siguen empezando por debajo de
    `objetivo_pct − banda_pct`;
  - al acabar el reposo, la ganancia medida (lo que subió la humedad hasta su máximo, por
    segundo de niebla) se promedia con la anterior; la primera sustituye a la inicial, y una
    medida no mueve la ganancia más del doble o la mitad. No se aprende de una ráfaga cortada
    por una pausa, el SHT45 caído, el modo manual o una prueba de salidas, ni de una de menos
    de 2 s. Tampoco (desde el 0.30.1) de un ciclo en el que haya funcionado un ventilador de
    extracción, sea por la renovación (la del arranque coincide con la primera ráfaga), por el
    CO₂, a mano o en prueba: seca la caja mientras se mide y la ganancia saldría de menos.
  
  Solo añade apagado: el tiempo máximo, la pausa de seguridad, `sin_efecto`, el SHT45 caído y
  el depósito sin agua siguen igual. Lo aprendido va en el grupo `autoajuste` de
  `GET /api/estado` y vive en RAM, sin escribir en la flash. Con `false`, todo como en un
  firmware anterior.
- **CO₂**: el ventilador se enciende si el CO₂ pasa de `maximo_ppm` y apaga cuando baja
  de `maximo_ppm − 100` (histéresis fija del firmware). Con la capacidad `co2`, `minimo_ppm` (de fábrica
  `null`: no se añade nada) es el CO₂ por debajo del que la válvula dosifica; tiene que quedar **al menos
  200 ppm por debajo** de `maximo_ppm`. Va también en `ciclo.noche`, aunque sin luz no dosifica. Se admite sin
  válvula montada, y entonces no hace nada.
- **Temperatura**: el calentador enciende por debajo de `objetivo_c − banda_c` y apaga
  al llegar a `objetivo_c + banda_c`. No hay refrigeración: por arriba solo se puede ventilar
  (`maxima_c`, abajo).
- **Renovación**: cada `periodo_s` el ventilador se enciende `duracion_s`, aunque el CO₂
  esté bien. La primera es al arrancar y el periodo se cuenta de inicio a inicio.
- **Tiempos máximos**: lo más que puede estar encendido cada actuador de forma continua.
  `atomizadores_s` vale para cada atomizador. Pasado ese tiempo se apaga y descansa
  `pausa_s` (ver las salvaguardas de `/api/estado`).

Valores de fábrica: los del ejemplo, pensados para fructificación de gírgola
(*Pleurotus*).

#### Lazos que se pueden apagar

Con la capacidad `lazos_apagables` (desde el 0.32.0) cada grupo lleva `regular`, de fábrica
`true`. Con `false` la caja **no regula** esa variable: la mide y la da en `/api/estado`, pero
ninguna salida enciende por ella.

| Grupo | Con `regular: false` |
|---|---|
| `humedad` | Los atomizadores no nebulizan (motivo `sin_regular`); no hay ráfagas ni autoajuste |
| `co2` | Sin límite de CO₂: el ventilador solo hace la renovación periódica. Con una válvula de CO₂ montada sigue ventilando a partir de 1500 ppm, y la válvula sigue dosificando por `minimo_ppm` |
| `temperatura` | El calentador no enciende (motivo `sin_regular`) |
| `renovacion` | Sin renovación periódica, tampoco la del arranque: el ventilador solo enciende por el CO₂ |

- Vale igual para las salidas añadidas de esa función, y por separado de día y de noche:
  `ciclo.noche` lleva los suyos.
- Los demás campos del grupo se conservan y se validan igual, para cuando se vuelva a encender.
  Al volver a `true` se decide de nuevo desde apagado; la renovación, si ya pasó su periodo,
  empieza en el momento.
- **Solo quita encendidos.** Los tiempos máximos, las pausas de seguridad y los bloqueos en curso
  siguen contando, y los sensores se siguen vigilando (un SHT45 caído sigue siendo un fallo). La
  prueba de salidas y el modo manual funcionan como siempre, con sus mismos límites.
- No es lo mismo que no llevar la pieza («Piezas que la caja no lleva»): aquí la salida sigue
  instalada y su pin, ocupado.

La web trata la medida de un lazo apagado como **solo informativa**: sin franja ni estado frente
a la consigna, sin alerta por estar fuera de ella y sin contar en el «tiempo en consigna».

#### Máximos que ventilan

Con la capacidad `maximos_clima` (desde el 0.33.0), `humedad.maxima_pct` y
`temperatura.maxima_c` ponen un techo a la medida. De fábrica son `null`: sin máximo, todo como
antes. Con un número:

- Por **encima** del máximo enciende la extracción (motivo `humedad_alta` o `temperatura_alta`),
  y la recirculación si la hay, hasta que la medida baja una banda: `máximo − banda`, sin pasar
  de `objetivo` si ese lazo regula. Con el CO₂ alto manda `co2_alto`.
- Con el **tiempo máximo y la pausa de siempre** del ventilador: ventilar por un máximo no añade
  ni un segundo a `tiempos_maximos.ventilador_s`.
- **Los lazos no se pelean.** El máximo va por encima de `objetivo + banda` (donde para la niebla
  o el calor) con una banda muerta de 2 puntos de humedad o 1 °C, y mientras la medida no haya
  vuelto no se nebuliza (humedad) ni se calienta (temperatura). Al revés, no se ventila por
  humedad con un atomizador encendido a mano o en prueba, ni por calor con el calentador así.
  La luz no se corta por calor.
- No dependen de `regular`, que solo apaga lo que **sube** la variable: una caja sin niebla puede
  tener máximo de humedad. Con el lazo apagado no se exige la banda muerta.
- **Ventilar solo baja la medida si el aire de fuera es más seco o más fresco**. Con un sensor
  fuera de la caja lo sabe antes de ventilar («Aire de fuera», aquí abajo). Sin él no lo mide: si
  no la baja, deja de insistir 30 minutos y lo dice en `fallos` («Máximo que ventilar no
  baja», en las salvaguardas). El CO₂ y la renovación siguen ventilando igual.
- Necesitan el SHT45: sin lectura no se ventila por un máximo.
- Van también en `ciclo.noche`, por separado de los de día.

El fallo es de la variable y no del ventilador: el deshumidificador (capacidad `secado`, en las
salvaguardas) seca por la misma `humedad.maxima_pct`, y el aparato de frío
(capacidad `frio`) enfría por la misma `temperatura.maxima_c`.

#### Aire de fuera

Con la capacidad `aire_exterior` (desde el 0.49.0) y el segundo sensor de temperatura y humedad
declarado **fuera de la caja** (`sensores.clima_2` con `sitio: "exterior"` en `/api/composicion`),
la caja mira el aire que metería antes de ventilar por un máximo:

- **Humedad**: compara la humedad **absoluta** de dentro y de fuera, en gramos de agua por metro
  cúbico de aire (presión de saturación de Tetens y gas ideal), no la relativa: un aire a 30 °C y
  55 % lleva 16,7 g/m³ y uno a 22 °C y 80 %, 15,5, así que meter el primero en la caja la moja más
  aunque su tanto por ciento sea menor. Se calcula con la temperatura y la humedad de cada sensor,
  ya con su corrección de calibración.
- **Temperatura**: compara las dos temperaturas.
- **Margen e histéresis**: ventilar ayuda si fuera hay al menos **0,5 g/m³ menos** de agua (o
  **0,5 °C menos**); en cuanto deja de cumplirse, no ayuda, y para volver a ayudar tiene que haber
  **1 g/m³ menos** (o **1 °C menos**). Son constantes del firmware
  (`firmware/lib/setops_core/src/aire_exterior.h`), no ajustes.
- Si ventilar no ayuda, **no se ventila por ese máximo**: el ventilador que solo encendería por él
  queda apagado con el motivo `exterior_no_ayuda`. Cada máximo mira lo suyo: con fuera más caliente
  pero más seco se sigue ventilando por la humedad. Esa espera no cuenta como ciclos sin efecto y
  no saca el fallo `humedad_maxima` ni `temperatura_maxima`.
- Con deshumidificador o aparato de frío y su orden en `ventilar_primero`, **pasa directamente a
  él**, sin esperar al ciclo de ventilación que no iba a servir, y con todas sus protecciones
  (tiempos máximos, pausas, reposo y mínimo del compresor, niebla, calentador, suelo de 8 °C).
- **Solo quita encendidos por un máximo.** La extracción por CO₂ alto, la renovación periódica y
  el techo de 1500 ppm del CO₂ para plantas no lo miran nunca y ventilan igual. No enciende nada,
  no alarga ningún tiempo y no toca ninguna pausa.
- **Sin sensor exterior, con él caído, saturado o con su lectura vieja (más de 30 s), o sin
  lecturas del principal, no hay comparación** y la caja hace exactamente lo de antes: ventila a
  ciegas y, si no baja, deja de insistir a los tres ciclos. Lo mismo con el segundo sensor
  declarado dentro de la caja, que no dice nada del aire de fuera.
- Lo comparado va en el grupo `aire_exterior` de `GET /api/estado`.

El sensor tiene que medir el aire que entra: fuera de la caja, a la sombra y lejos del aire que
sale de ella (`docs/hardware.md`, «Segundo sensor de temperatura y humedad»). Sin probar todavía
con sensores de verdad.

#### Humedad por VPD

Con la capacidad `humedad_vpd` (desde el 0.47.0), `humedad.modo` dice cómo se pide la humedad:
`"humedad"` (de fábrica: todo como antes) o `"vpd"`. En modo `vpd` la consigna es
`humedad.vpd_objetivo_kpa`, el déficit de presión de vapor **del aire**, y la placa la traduce en
cada ciclo a una humedad relativa con la temperatura del SHT45:

`HR = 100 × (1 − VPD / es(T))`, con `es(T) = 0,61078 × exp(17,27 × T / (T + 237,3))` kPa.

Con 0,8 kPa sale un 61,2 % a 18 °C, un 69,7 % a 22 °C y un 77,6 % a 27 °C. **El VPD es solo otra
forma de decir la humedad objetivo**: a partir de ahí el lazo es el de siempre, con esa humedad y
`humedad.banda_pct`.

- **Nunca sale de los rangos de siempre.** La equivalente se recorta a los de
  `humedad.objetivo_pct` y a las reglas con la banda: como poco `max(30, 20 + banda_pct)`, como
  mucho `min(98, 99 − banda_pct)` y, con `humedad.maxima_pct`, `maxima_pct − banda_pct − 2` (la
  banda muerta de «Máximos que ventilan»). Un VPD que pediría más del 98 % se queda en lo que
  dejan los rangos.
- **Suavizada.** Se calcula con la temperatura pasada por un filtro de primer orden de 5 minutos
  (se olvida al perder el SHT45): un salto de temperatura no mueve el objetivo de golpe ni hace
  conmutar la niebla. Un cambio de consigna vale al momento.
- **Las salvaguardas no cambian**: tiempos máximos, pausas, ráfagas, autoajuste, `sin_efecto`,
  `sin_agua`, la pausa de mantenimiento y fuera de servicio valen igual. Sin lectura del SHT45
  no hay objetivo (`fallo_sensor`) y los atomizadores se apagan, como siempre.
- `GET /api/estado` dice en `humedad_objetivo` con qué humedad regula y por qué.
- `humedad.objetivo_pct` se sigue guardando y validando en modo `vpd`: es la humedad con la que
  regula un firmware anterior (abajo). `vpd_objetivo_kpa` puede quedarse guardado en modo
  `humedad`; en modo `vpd` hace falta (`null` no vale).
- Va también en `ciclo.noche`, por separado: de noche puede ir por VPD y de día por humedad.
- El deshumidificador y la ventilación por `humedad.maxima_pct` no cambian: siguen su máximo.
- Es el VPD del aire: la hoja suele estar a otra temperatura, y su VPD es otro. Por debajo de unos
  0,3 kPa no es fiable: cerca de la saturación el error del sensor de humedad lo mueve un 30 %
  (`docs/especies-delicadas.md`, apartado 3). La API lo admite desde 0,1; la web avisa.

#### Volver a un firmware anterior al 0.32.0

Un firmware anterior no entiende `regular` ni los rangos nuevos, y unas consignas guardadas que
no valen las cambia por las de fábrica (90 % de humedad: la caja nebulizaría). Para que no pase,
el 0.32.0 guarda en la clave `consignas` de la NVS, y en `ciclo.noche` de `funciones`, unas que
**cualquier firmware anterior admite**, y las exactas aparte (claves `consig_exac` y `noche_exac`,
solo si difieren). Al volver al 0.31.0 la caja sigue con las suyas, salvo lo que ese firmware no
sabe hacer:

| Consigna en el 0.32.0 | Con la que regula el firmware anterior |
|---|---|
| Humedad objetivo por debajo del 60 % | 60 %, con la misma banda |
| Temperatura objetivo por debajo de 10 °C | 10 °C, con la misma banda |
| Renovación cada más de 7200 s | Cada 7200 s |
| `humedad.regular: false` | 60 ± 10 %: solo nebuliza por debajo del 50 % |
| `co2.regular: false` | Máximo de 5000 ppm |
| `temperatura.regular: false` | 10 ± 5 °C: solo calienta por debajo de 5 °C |
| `renovacion.regular: false` | 10 s cada 7200 s |

Es decir: **un lazo apagado se vuelve a encender**, con los valores que menos lo mueven. Si en
esa caja no puede encender ni así, declárala sin la pieza antes de volver, o desconéctala. Al
actualizar otra vez al 0.32.0 se recuperan las exactas, salvo que mientras tanto alguien cambiara
las consignas con el firmware anterior: entonces mandan esas.

Los máximos (0.33.0) van en un grupo propio de esas claves aparte: el 0.32.0 no los ve y conserva
todo lo demás, también los lazos apagados. Con un firmware anterior la caja deja de ventilar por
ellos y al volver al 0.33.0 se recuperan, con la misma salvedad. Lo mismo el CO₂ mínimo (0.41.0), en el suyo:
un firmware anterior no dosifica.

El modo `vpd` (0.47.0) va igual, en un grupo propio (`vpd`) de esas claves aparte: la clave de
siempre no lleva ni `modo` ni `vpd_objetivo_kpa`. Un firmware anterior regula con
`humedad.objetivo_pct`, la humedad relativa que quedó guardada, y al volver al 0.47.0 se recupera
el modo `vpd`, con la misma salvedad.

#### Rangos válidos

| Campo | Tipo | Mín. | Máx. | Paso |
|---|---|---|---|---|
| `humedad.objetivo_pct` | número | 30 | 98 | 0,5 |
| `humedad.banda_pct` | número | 1 | 10 | 0,5 |
| `humedad.maxima_pct` | número o `null` | 35 | 99 | 0,5 |
| `humedad.vpd_objetivo_kpa` | número o `null` | 0,1 | 3 | 0,05 |
| `humedad.modo` | `"humedad"` o `"vpd"` | | | |
| `co2.maximo_ppm` | entero | 400 | 5000 | 1 |
| `co2.minimo_ppm` | entero o `null` | 600 | 1200 | 1 |
| `temperatura.objetivo_c` | número | 5 | 30 | 0,1 |
| `temperatura.banda_c` | número | 0,5 | 5 | 0,1 |
| `temperatura.maxima_c` | número o `null` | 8 | 40 | 0,1 |
| `renovacion.periodo_s` | entero | 60 | 86400 | 1 |
| `renovacion.duracion_s` | entero | 10 | 600 | 1 |
| `tiempos_maximos.atomizadores_s` | entero | 10 | 600 | 1 |
| `tiempos_maximos.ventilador_s` | entero | 30 | 3600 | 1 |
| `tiempos_maximos.calentador_s` | entero | 60 | 1800 | 1 |
| `tiempos_maximos.pausa_s` | entero | 30 | 1800 | 1 |
| `humedad`, `co2`, `temperatura` y `renovacion`: `regular` | booleano | | | |

Sin la capacidad `lazos_apagables` (antes del 0.32.0) la humedad objetivo empieza en 60, la
temperatura objetivo en 10, el periodo de la renovación acaba en 7200, `objetivo_pct − banda_pct`
tiene que ser como mínimo 50 y no existe `regular`. Sin `maximos_clima` (antes del 0.33.0) no
existen `maxima_pct` ni `maxima_c`. Sin `humedad_vpd` (antes del 0.47.0) no existen `humedad.modo`
ni `humedad.vpd_objetivo_kpa`, y mandarlos es un error de campo desconocido.

Reglas entre campos:

- `humedad.objetivo_pct + humedad.banda_pct ≤ 99` y
  `humedad.objetivo_pct − humedad.banda_pct ≥ 20`.
- `humedad.maxima_pct ≥ objetivo_pct + banda_pct + 2` y
  `temperatura.maxima_c ≥ objetivo_c + banda_c + 1`, solo con ese lazo encendido (`regular`). El
  error va en el máximo: «debe ser como mínimo objetivo_pct + banda_pct + 2 (97)». Con un
  objetivo + banda de más de 97 % no cabe un máximo de humedad.
- Con `humedad.modo: "vpd"` hace falta `humedad.vpd_objetivo_kpa`. El error va en ese campo: «hace
  falta con modo vpd». Un `modo` que no sea `"humedad"` ni `"vpd"`: «debe ser "humedad" o "vpd"».
- `tiempos_maximos.pausa_s` mayor que el reposo de la caja (`atomizadores_reposo_s` de
  `/api/ajustes`; si no, cada reposo pondría a cero la cuenta del tiempo máximo y las ráfagas
  nunca lo agotarían). El error va en `tiempos_maximos.pausa_s`: «debe ser mayor que el reposo
  de la niebla de la caja (atomizadores_reposo_s en /api/ajustes: 90)». Antes del 0.29.0 la
  regla era `humedad.reposo_s < tiempos_maximos.pausa_s`, con el error en `humedad.reposo_s`.
- `temperatura.objetivo_c + temperatura.banda_c ≤ 32`.
- `renovacion.duracion_s < renovacion.periodo_s`.
- `renovacion.duracion_s ≤ tiempos_maximos.ventilador_s` (si no, la renovación nunca
  podría completarse).

Los límites superiores de los tiempos máximos son salvaguardas físicas del firmware: la
API no permite subirlos más allá de esta tabla. Un valor con más decimales que su paso
se redondea al paso más cercano; un entero con decimales es un error.

### `PUT /api/consignas`

Cambia las consignas. El cuerpo puede llevar **todas o solo algunas**: los grupos y
campos que no aparecen conservan su valor. La estación combina lo recibido con lo que
tiene, valida el resultado completo y lo aplica **todo o nada**: si algo no vale, no
cambia nada. Si vale, lo guarda en NVS y lo usa desde el siguiente ciclo del lazo.
Si la estación anuncia `auth: "token"`, hay que mandar `Authorization: Bearer <token>`
(ver «Autenticación»); sin él responde `401` sin mirar el cuerpo.

```http
PUT /api/consignas HTTP/1.1
Host: setops-caja1.local
Content-Type: application/json

{
  "humedad": { "objetivo_pct": 92 },
  "renovacion": { "periodo_s": 600 }
}
```

Respuesta `200`: las consignas completas que quedan en uso.

```json
{
  "humedad": {
    "objetivo_pct": 92,
    "banda_pct": 5,
    "maxima_pct": null,
    "regular": true
  },
  "co2": {
    "maximo_ppm": 800,
    "minimo_ppm": null,
    "regular": true
  },
  "temperatura": {
    "objetivo_c": 21,
    "banda_c": 1.5,
    "maxima_c": null,
    "regular": true
  },
  "renovacion": {
    "periodo_s": 600,
    "duracion_s": 60,
    "regular": true
  },
  "tiempos_maximos": {
    "atomizadores_s": 120,
    "ventilador_s": 900,
    "calentador_s": 600,
    "pausa_s": 300
  }
}
```

Petición rechazada por rangos:

```http
PUT /api/consignas HTTP/1.1
Content-Type: application/json

{
  "humedad": { "objetivo_pct": 97, "banda_pct": 4 },
  "tiempos_maximos": { "calentador_s": 3600 }
}
```

```http
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json; charset=utf-8
```

```json
{
  "error": {
    "codigo": "consigna_invalida",
    "mensaje": "Hay consignas que no valen; no se ha cambiado nada",
    "detalles": [
      {
        "campo": "humedad",
        "motivo": "objetivo_pct + banda_pct debe ser como mucho 99 (es 101)"
      },
      {
        "campo": "tiempos_maximos.calentador_s",
        "motivo": "debe estar entre 60 y 1800"
      }
    ]
  }
}
```

Un campo desconocido (p. ej. `humedad.objetivo` sin `_pct`) es un error `422` con
`motivo: "campo desconocido"`: así una errata no pasa como si se hubiera aplicado.

### `GET /api/ajustes`

Lo que describe **la instalación** y no el cultivo: si la caja lleva calentador, a qué
altitud está, si el SCD40 se autocalibra, si el depósito lleva sensor de nivel, si hay una
sonda de temperatura en el sustrato, a qué potencia gira el ventilador, cómo reparte la niebla
(ráfaga y reposo), qué corrección de
calibración lleva el SHT45 y qué salidas se activan a nivel bajo. Se cambia al montar o mover la caja, no con
cada cultivo; por eso va aparte de las consignas y los perfiles de la web no lo tocan.
Solo con la capacidad `ajustes`.

```http
GET /api/ajustes HTTP/1.1
Host: setops-caja1.local
```

```json
{
  "calentador_instalado": true,
  "altitud_m": 0,
  "co2_autocalibracion": false,
  "deposito_sensor": false,
  "sonda_sustrato": false,
  "ventilador_potencia_pct": 100,
  "atomizadores_autoajuste": true,
  "atomizadores_rafaga_s": 30,
  "atomizadores_reposo_s": 90,
  "correccion_humedad_pct": 0,
  "correccion_temperatura_c": 0,
    "correccion_sustrato_c": 0,
  "correccion_humedad_2_pct": 0,
  "correccion_temperatura_2_c": 0,
  "sonda_sustrato_en": "sustrato",
  "salidas_activas_bajo": []
}
```

| Campo | Tipo | Valores | De fábrica | Notas |
|---|---|---|---|---|
| `calentador_instalado` | booleano | `true` / `false` | `true` | Si esta caja lleva calentador. Con `false` el calentador va siempre apagado con `motivo: "no_instalado"`. El portal del firmware también lo cambia |
| `altitud_m` | entero | 0 a 3000 | `0` | Altitud de la caja sobre el nivel del mar, en metros. Sirve para compensar la presión en la medida del CO₂ |
| `co2_autocalibracion` | booleano | `true` / `false` | `false` | Autocalibración automática del SCD40. Supone que el sensor ve aire de ~400 ppm al menos una vez por semana, cosa que en una cámara de fructificación cerrada no ocurre: por eso de fábrica va apagada |
| `deposito_sensor` | booleano | `true` / `false` | `false` | El depósito lleva un interruptor de flotador en el GPIO 32 (cierra a masa cuando hay agua): con `true`, sin agua los atomizadores no encienden (motivo `sin_agua`, ver las salvaguardas de `/api/estado`). De fábrica apagado: en una caja sin flotador el pin se lee siempre «sin agua». Tiene efecto en el siguiente ciclo del lazo. Solo con la capacidad `deposito` |
| `sonda_sustrato` | booleano | `true` / `false` | `false` | Hay una sonda DS18B20 en el sustrato, con el hilo de datos en el GPIO 4 y una resistencia de 4,7 kΩ a 3,3 V: con `true`, `/api/estado` añade `sensores.sustrato` y, si la sonda falla, un fallo `sustrato`. Solo informa: no cambia lo que hace ningún actuador. De fábrica apagado: una caja sin sonda daría siempre fallo, y con `false` el pin ni se usa. La primera lectura llega unos segundos después de activarlo. Solo con la capacidad `sustrato` |
| `ventilador_potencia_pct` | entero | 30 a 100, múltiplo de 5 | `100` | Potencia a la que gira el ventilador de siempre (con `potencia_propia`, cada añadido tiene la suya en `potencias` de `/api/funciones`; sin ella, esta vale para todos) cuando el lazo lo enciende (PWM de 25 kHz en el GPIO 27). **No cambia cuándo se enciende ni cuánto**: la histéresis del CO₂, la renovación y el tiempo máximo son los mismos; solo cambia el ciclo de trabajo. En cada encendido va medio segundo al 100 % para arrancar el motor y después a este valor. Con `100` la salida no conmuta: es todo o nada, como antes. Por debajo de cierta potencia un ventilador puede no girar (se comprueba con la prueba de salidas, que usa esta potencia). Tiene efecto en el siguiente ciclo del lazo, también con el ventilador en marcha. Si el conmutador del ventilador no es un MOSFET activo a nivel alto (un relé, de cualquier polaridad, un SSR o `sin_declarar`, ver `/api/composicion`; sin esa capacidad, si es activo a nivel bajo) se guarda pero no se aplica: gira al 100 %. Fuera del rango o con otro paso, `422` (`debe estar entre 30 y 100`, `debe ser múltiplo de 5`). Solo con la capacidad `ventilador_pwm` |
| `atomizadores_autoajuste` | booleano | `true` / `false` | `true` | Autoajuste de la ráfaga de niebla: cada ráfaga se calcula para llegar al objetivo de humedad sin pasarse, aprendiendo cuánto sube la caja (ver «Autoajuste de la ráfaga» en `GET /api/consignas`). Con `false`, ráfagas fijas de `atomizadores_rafaga_s` como en un firmware anterior. Tiene efecto en el siguiente ciclo del lazo. Al actualizar desde un firmware sin la capacidad, queda en `true`. Solo con la capacidad `autoajuste_rafaga` |
| `atomizadores_rafaga_s` | entero | 5 a 600 | `30` | Segundos de niebla de cada ráfaga; con el autoajuste, el **máximo** de cada una. Vale igual con las consignas de día y con las de noche. Con `atomizadores_reposo_s` a 0 no hace nada. Una ráfaga más larga que `tiempos_maximos.atomizadores_s` la corta el tiempo máximo. Tiene efecto en el siguiente ciclo del lazo. Solo con la capacidad `rafagas_caja` (antes, la consigna `humedad.rafaga_s`) |
| `atomizadores_reposo_s` | entero | 0 a 600 | `90` | Segundos que los atomizadores esperan apagados tras cada ráfaga (motivo `reposo`) antes de volver a mirar la humedad, para que la niebla llegue al SHT45. Con `0`, niebla seguida (con el autoajuste, 60 s). Tiene que ser **menor que `tiempos_maximos.pausa_s` de las consignas de día y de las de noche** (`ciclo.noche`): si no, `422` en `atomizadores_reposo_s` («debe ser menor que tiempos_maximos.pausa_s de las consignas de noche (60)»). Solo con la capacidad `rafagas_caja` (antes, la consigna `humedad.reposo_s`) |
| `correccion_humedad_pct` | número | −10 a 10, con un decimal como mucho | `0` | Corrección de calibración del SHT45: puntos de humedad relativa que se **suman** a cada lectura válida (negativo si el sensor mide de más). El resultado, recortado a 0–100 %, es lo que publica `/api/estado`, lo que guarda `/api/historial` y **con lo que regula el lazo**; lo medido sin corregir va en `sensores.sht45.medido`. Sirve para igualar dos sensores que difieren unas décimas, no para tapar uno roto: por eso el margen es estrecho. Tiene efecto en el siguiente ciclo del lazo (250 ms), sin reiniciar. Fuera del rango, `422` (`debe estar entre -10 y 10`); con más decimales, `debe tener un decimal como mucho`. No toca el SCD40 (ni su humedad de contraste ni el CO₂, que se recalibra con `POST /api/calibracion/co2`). Solo con la capacidad `correccion_sht45` |
| `correccion_temperatura_c` | número | −3 a 3, con un decimal como mucho | `0` | Lo mismo para la temperatura del SHT45, en °C. Fuera del rango, `422` (`debe estar entre -3 y 3`). Solo con la capacidad `correccion_sht45` |
| `correccion_sustrato_c` | número | −10 a 10, con un decimal como mucho | `0` | Corrección de calibración de la sonda del sustrato: grados que se **suman** a cada lectura válida de la DS18B20 (positivo si la sonda mide de menos) antes de publicarla en `sensores.sustrato.temperatura_c`; lo medido sin corregir va en `sensores.sustrato.medido`. Hay DS18B20 no originales con un desfase fijo de varios grados, y por eso el margen es más ancho que el del SHT45. Se calibra con la sonda junto al SHT45 unos minutos: la corrección es lo que marca el SHT45 menos lo que marca la sonda. **No cambia ninguna decisión de control**: la sonda solo informa, y que esté caída se decide con lo que mide, antes de corregir. Se guarda en la NVS con los demás ajustes, también con `sonda_sustrato` apagado, y vale desde el siguiente `GET /api/estado`, sin reiniciar. Fuera del rango, `422` (`debe estar entre -10 y 10`); con más decimales, `debe tener un decimal como mucho`. Solo con la capacidad `correccion_sustrato` |
| `correccion_humedad_2_pct` | número | −10 a 10, con un decimal como mucho | `0` | Corrección de calibración del **segundo sensor de clima** (`sensores.clima_2`): puntos de humedad relativa que se **suman** a cada lectura válida suya (negativo si mide de más) antes de publicarla en `sensores.clima_2.humedad_pct` y en el historial; lo medido va en `sensores.clima_2.medido`. Es solo suya: la del principal, con la que regula la caja, es `correccion_humedad_pct`, y esta **no cambia ninguna decisión de control**. Vale desde la siguiente lectura, sin reiniciar. En la NVS solo se escribe si no es `0`, para que una caja sin segundo sensor guarde lo mismo que antes. Solo con la capacidad `clima_2` |
| `correccion_temperatura_2_c` | número | −3 a 3, con un decimal como mucho | `0` | Lo mismo para la temperatura del segundo sensor de clima, en °C. Solo con la capacidad `clima_2` |
| `sonda_sustrato_en` | string | `sustrato`, `deposito` | `sustrato` | Dónde está la sonda DS18B20 (`sonda_sustrato`). Con `deposito` está en el agua: su lectura, ya corregida, compensa por temperatura las sondas de pH y de conductividad (`sensores.ph` y `ec`, entre 0 y 60 °C). Con `sustrato`, o con la sonda quitada o caída, se compensa a 25 °C. Solo cambia esa cuenta: `sensores.sustrato` sigue igual. Con otro valor, `422` (`debe ser sustrato o deposito`). Solo con la capacidad `ph_ec` |
| `salidas_activas_bajo` | lista de strings | `atomizador_a`, `atomizador_b`, `ventilador`, `calentador`, sin repetir | `[]` | Las salidas que se activan con el pin a **nivel bajo**: módulos de relé que cierran con la entrada a masa y no traen puente H/L, con la carga en el borne **NO**. Las que no están en la lista se activan a nivel alto (MOSFET y relés activos a nivel alto, como el KY-019). La polaridad no dice si hay un relé o un MOSFET: eso es el `conmutador` de `/api/composicion`, que también cambia la polaridad. La lista sustituye entera a la anterior y se devuelve siempre en ese orden. Se guarda en la placa, aparte del binario: una actualización no la cambia. **Cambiarla pide la contraseña de actualización y reinicia la estación** (ver «Polaridad de las salidas», abajo). Otra cosa que no sea una lista de esos ids, `422` (`debe ser una lista con atomizador_a, atomizador_b, ventilador o calentador, sin repetir`). Solo con la capacidad `polaridad` |

Con la capacidad `calibracion_co2` el firmware envía `altitud_m` y
`co2_autocalibracion` al SCD40 cada vez que arranca la medida (al encender, tras un
cambio de ajustes y cuando el sensor se recupera de un fallo), y
`sensores.scd40.configurado` de `/api/estado` dice si los aceptó. El sensor solo se deja
configurar en reposo: al cambiar uno de los dos, la estación para la medida medio
segundo, lo aplica y vuelve a arrancar; el CO₂ sigue con su última lectura y hay dato
nuevo en unos 6 s. Cambiar solo `calentador_instalado`, `deposito_sensor`, `sonda_sustrato`, `ventilador_potencia_pct`, `atomizadores_autoajuste`, la corrección del SHT45, la de la sonda del sustrato o `sonda_sustrato_en` no toca el sensor. Un firmware
con `ajustes` pero sin `calibracion_co2` solo guarda y devuelve esos dos campos.

Un firmware anterior a esta API guardaba el calentador solo desde el portal: al
actualizar, la estación conserva ese valor como `calentador_instalado`. Y al actualizar
desde un firmware sin la capacidad `deposito`, sin `sustrato` o sin `ventilador_pwm`, los
ajustes guardados se conservan, `deposito_sensor` y `sonda_sustrato` quedan en `false` y
`ventilador_potencia_pct` en `100`; desde uno sin `correccion_sht45`, las dos correcciones
quedan en `0`, y desde uno sin `correccion_sustrato`, `correccion_sustrato_c` también, y desde uno sin `clima_2`, las dos del segundo sensor de clima; desde uno sin `ph_ec`,
`sonda_sustrato_en` queda en `sustrato`. Al actualizar desde uno sin `polaridad`,
`salidas_activas_bajo` queda con la polaridad de fábrica del binario que arranca primero
(ver «Polaridad de las salidas»).

**Al actualizar desde un firmware sin `rafagas_caja`** (anterior al 0.29.0), la ráfaga y el
reposo pasan de las consignas a los ajustes en el primer arranque: si las consignas de día
guardadas tenían `humedad.reposo_s` mayor que 0 (la persona había afinado las ráfagas), su
`rafaga_s` y su `reposo_s` pasan a `atomizadores_rafaga_s` y `atomizadores_reposo_s`; si no
(niebla seguida, lo de fábrica de entonces), quedan los de fábrica, 30 y 90. Las de las
consignas de noche se descartan. Si el reposo resultante no es menor que las dos pausas de
seguridad (la de día y la de noche), se recorta a la menor de ellas menos 1. Los ajustes se
guardan primero y luego las consignas, ya sin esos campos: si los ajustes no quedan escritos,
la migración se repite en el siguiente arranque.

### `PUT /api/ajustes`

Misma mecánica que `PUT /api/consignas`: el cuerpo lleva **todos o solo algunos**
campos, la estación combina, valida el resultado y lo aplica **todo o nada**. Si vale,
lo guarda en NVS y lo usa sin reiniciar: el lazo de control lee los ajustes en cada
ciclo. La excepción es `salidas_activas_bajo`, que pide la contraseña de actualización y
reinicia la estación (ver «Polaridad de las salidas», más abajo).

```http
PUT /api/ajustes HTTP/1.1
Host: setops-caja1.local
Content-Type: application/json

{ "calentador_instalado": false, "altitud_m": 620 }
```

Respuesta `200`: los ajustes completos que quedan en uso.

```json
{
  "calentador_instalado": false,
  "altitud_m": 620,
  "co2_autocalibracion": false,
  "deposito_sensor": false,
  "sonda_sustrato": false,
  "ventilador_potencia_pct": 100,
  "atomizadores_autoajuste": true,
  "atomizadores_rafaga_s": 30,
  "atomizadores_reposo_s": 90,
  "correccion_humedad_pct": 0,
  "correccion_temperatura_c": 0,
    "correccion_sustrato_c": 0,
  "correccion_humedad_2_pct": 0,
  "correccion_temperatura_2_c": 0,
  "salidas_activas_bajo": []
}
```

**Salvaguarda**: quitar el calentador (`calentador_instalado: false`) mientras está
encendido lo apaga en el siguiente ciclo del lazo (250 ms), con
`motivo: "no_instalado"`. Al volver a ponerlo, el lazo decide desde apagado y su tiempo
máximo cuenta desde cero. Desde el 0.31.0 un calentador no instalado al arrancar no tiene su
pin configurado (queda libre para otra salida): ponerlo reinicia la placa, y si su pin ya lo
usa otra cosa responde `422` en `calentador_instalado` (se instala entonces con otro pin en
`/api/composicion`).

**Corrección del SHT45 y salvaguardas**: `correccion_humedad_pct` y
`correccion_temperatura_c` solo desplazan una lectura que el sensor ya dio por buena.
Que el SHT45 esté `ok`, caído o saturado se decide con lo que mide, antes de corregir:
con el sensor en fallo, atomizadores y calentador se apagan igual (`fallo_sensor`) y
`/api/estado` da `null`, haya la corrección que haya. Los tiempos máximos tampoco
cambian. Lo que sí cambia es el punto en el que la caja regula: con `-2` en la humedad,
una caja que medía 90 % pasa a publicar 88 % y nebuliza hasta que el sensor mida 2
puntos más que antes. Quien guarda histórico verá ese escalón en la gráfica en el
momento del cambio; la web lo anota como evento de la estación.

#### Polaridad de las salidas

`salidas_activas_bajo` es el único ajuste que no se aplica en marcha y el único que pide
algo más que el token, porque una polaridad que no coincide con lo montado deja la carga
**encendida cuando el lazo la quiere apagada**, y ahí no llega ningún tiempo máximo.

- **Pide siempre la contraseña de actualización**, la misma de `POST /api/ota` y
  `POST /api/prueba`, en `Authorization: Bearer <contraseña>`, anuncie o no la estación
  `auth: "token"` (si lo anuncia, es la misma cabecera). Sin ella o con otra, `401
  no_autorizado` con `WWW-Authenticate: Bearer`. Una estación sin contraseña de
  actualización responde `403 polaridad_protegida`: la polaridad solo se cambia entonces
  en su portal de configuración. En los dos casos no se guarda nada de esa petición,
  tampoco los demás campos. La validación del cuerpo va antes: una lista que no vale es
  un `422` con o sin contraseña.
- Mandar la lista que ya está guardada no es un cambio: no pide contraseña ni reinicia.
  Quien reenvía los ajustes tal como los leyó puede seguir haciéndolo.
- **La estación se reinicia** un segundo y medio después de responder `200`: apaga todas
  las salidas con la polaridad en uso, reinicia y arranca ya con la nueva. La respuesta
  lleva los ajustes guardados; `actuadores.<id>.salida.activo_bajo` de `GET /api/estado`
  sigue diciendo la anterior hasta ese reinicio. La pausa, una prueba en marcha y el
  historial se pierden, como en cualquier reinicio.
- También se cambia en el portal de configuración (botón **BOOT** 3 s), que la pide con
  la contraseña de actualización actual si hay una guardada.

```http
PUT /api/ajustes HTTP/1.1
Host: setops-caja1.local
Content-Type: application/json
Authorization: Bearer <contraseña de actualización>

{ "salidas_activas_bajo": ["ventilador", "calentador"] }
```

Cómo se garantiza que la polaridad no cambia sola (firmware 0.16.0):

- Vive en su propia clave de la NVS, no en el binario ni junto a los demás ajustes. Es lo
  primero que lee `setup()`, antes de configurar ningún pin; hasta entonces los pines
  están en alta impedancia, como los deja el reset, y la etapa de potencia en reposo.
  Cada pin se escribe con su nivel de apagado antes de pasar a salida.
- Las macros `SETOPS_*_ACTIVO_BAJO` con las que se compiló el binario (entorno
  `esp32dev-reles`) solo se usan si la placa no tiene ninguna polaridad guardada: ese
  primer arranque la escribe. Desde entonces actualizar por WiFi o por USB con cualquier
  binario la conserva. Una placa que ya llevaba `esp32dev-reles` con un firmware anterior
  tiene que recibir **su primera actualización a 0.16.0 o posterior con el binario de
  ese mismo entorno**; las siguientes, con cualquiera (`docs/hardware.md`).
- Unos ajustes guardados que no valgan, o un firmware anterior que reescriba los suyos,
  no la tocan. Si la clave no se puede leer o guarda un valor imposible, se toma la del
  binario y se vuelve a escribir.

Petición rechazada:

```http
PUT /api/ajustes HTTP/1.1
Content-Type: application/json

{ "altitud_m": 4000, "co2_autocalibracion": 1, "altitud": 10 }
```

```http
HTTP/1.1 422 Unprocessable Entity
Content-Type: application/json; charset=utf-8
```

```json
{
  "error": {
    "codigo": "ajuste_invalido",
    "mensaje": "Hay ajustes que no valen; no se ha cambiado nada",
    "detalles": [
      { "campo": "altitud_m", "motivo": "debe estar entre 0 y 3000" },
      { "campo": "co2_autocalibracion", "motivo": "debe ser true o false" },
      { "campo": "altitud", "motivo": "campo desconocido" }
    ]
  }
}
```

Los booleanos solo admiten `true` o `false` (ni `0`/`1` ni cadenas) y `altitud_m` solo
enteros: `620.5` es un error, no se redondea. Los errores de forma (`400`, `401` si la
estación pide token, `405` con `Allow: GET, PUT`, `413`, `415`, `500`, `503`) son los
mismos que en `/api/consignas`.

### `GET /api/composicion` y `PUT /api/composicion`

La **composición** de la estación: qué salidas tiene, qué hace cada una (su función), qué la
**conmuta**, su polaridad, en qué pin va, y en qué pines van el flotador, la sonda del
sustrato y el bus I²C. Con la capacidad `composicion` (firmware 0.21.0); los pines se pueden
cambiar con `composicion_pines` y las salidas añadir y quitar con `salidas_extra`.

Hasta el 0.20.0 la placa solo sabía la polaridad y suponía que «activa a nivel bajo» era un
relé y lo demás un MOSFET; un relé activo a nivel alto (el KY-019) quedaba como MOSFET y
podía recibir el PWM de 25 kHz del ventilador. El conmutador decide si una salida se puede
regular por PWM: **solo un MOSFET activo a nivel alto, y solo en las salidas de extracción** y,
desde el 0.34.0 (`luz_regulable`), de recirculación y de luz. **Un relé no recibe PWM nunca**, lo pida
o no.

```http
GET /api/composicion HTTP/1.1
```

```json
{
  "salidas": {
    "atomizador_a": { "conmutador": "rele", "activo_bajo": false, "admite_pwm": false, "pwm": false, "pin": 25, "instalada": true, "funcion": "humedad", "fija": true, "pin_pulso": null },
    "atomizador_b": { "conmutador": "rele", "activo_bajo": false, "admite_pwm": false, "pwm": false, "pin": 26, "instalada": true, "funcion": "humedad", "fija": true, "pin_pulso": null },
    "ventilador": { "conmutador": "rele", "activo_bajo": false, "admite_pwm": false, "pwm": false, "pin": 27, "instalada": true, "funcion": "extraccion", "fija": true, "pide_pwm": true },
    "calentador": { "conmutador": "rele", "activo_bajo": false, "admite_pwm": false, "pwm": false, "pin": 33, "instalada": true, "funcion": "calor", "fija": true },
    "atomizador_c": { "conmutador": "rele", "activo_bajo": false, "admite_pwm": false, "pwm": false, "pin": 13, "instalada": true, "funcion": "humedad", "fija": false, "pin_pulso": null }
  },
  "sensores": { "deposito": { "pin": 32 }, "sustrato": { "pin": 4 }, "scd40": { "instalado": true }, "clima_2": { "instalado": false, "modelo": "sht31", "sitio": "caja" }, "suelo_1": { "pin": null }, "suelo_2": { "pin": null }, "bandeja": { "pin": null } },
  "i2c": { "sda": 21, "scl": 22 },
  "limites": { "salidas": 10, "pwm": 4 },
  "funciones": ["humedad", "extraccion", "calor", "luz", "recirculacion", "rellenado", "riego", "secado", "frio", "co2"]
}
```

| Campo | Tipo | Descripción |
|---|---|---|
| `salidas` | objeto | Una entrada por salida, por su id. **Las cuatro de siempre salen siempre y primero**, en este orden (`atomizador_a`, `atomizador_b`, `ventilador`, `calentador`); las añadidas, detrás, en el orden en que se crearon |
| `salidas.<id>.funcion` | string | Qué hace: `humedad` (atomizador), `extraccion` (ventilador), `calor` (calentador), `luz` (con horario), `recirculacion` (ventilador interior), `rellenado` (bomba del depósito), `riego` (bomba o electroválvula), `secado` (deshumidificador), `frio` (aparato de frío) o `co2` (electroválvula de CO₂). Las cuatro de siempre tienen la suya fija; la de una añadida se elige al crearla y no cambia |
| `salidas.<id>.fija` | booleano | Es una de las cuatro de siempre: no se quita, su id y su función no cambian |
| `salidas.<id>.conmutador` | string | `sin_declarar` (nadie lo ha dicho; todo o nada), `mosfet` (MOSFET de canal N de nivel lógico o un módulo con él), `rele` (módulo de relé electromecánico, de cualquier polaridad) o `ssr` (relé de estado sólido). Lo guardado: si difiere de lo de los pines, la placa ya se está reiniciando |
| `salidas.<id>.activo_bajo` | booleano | La polaridad guardada. La de las cuatro de siempre es la de `salidas_activas_bajo` en `/api/ajustes`; la de una añadida solo está aquí |
| `salidas.<id>.admite_pwm` | booleano | Con lo guardado, el conmutador admite PWM: solo `mosfet` y activa a nivel alto. Solo se usa en las de extracción, recirculación y luz |
| `salidas.<id>.pwm` | booleano | Se regula por PWM ahora mismo (lo configurado al arrancar): lo pide (`pide_pwm`), con un conmutador que lo admite, y con un canal libre (como mucho 4). Una salida recién creada, pendiente del reinicio, `false` |
| `salidas.<id>.pin` | entero | GPIO de la salida (lo guardado). El de una de las cuatro de siempre con `instalada: false` no lo usa nadie: es el que tomaría al volver a instalarla |
| `salidas.<id>.pin_pulso` | entero o `null` | Solo las de `humedad`: el GPIO del contacto en paralelo con el botón de una placa de atomizador que pide pulsarlo tras recibir alimentación (nivel alto = pulsado); `null` sin pulso (lo de fábrica). Sustituye a la constante `ATOMIZADOR_POR_PULSO` de compilación |
| `salidas.<id>.instalada` | booleano | La caja la lleva. Sin montar no se enciende nunca, ni en una prueba ni a mano, y su motivo es `no_instalado`. El calentador de siempre, según `calentador_instalado` de `/api/ajustes` (es el mismo dato); los atomizadores y el ventilador de siempre, `true` salvo con `piezas_ausentes`, que deja declararlos sin instalar; una añadida, lo que diga su `instalada` |
| `salidas.<id>.pide_pwm` | booleano | Solo en las de `extraccion`, `recirculacion` y `luz`, con `luz_regulable`: quiere uno de los cuatro canales PWM. De fábrica, `true` en las de extracción y `false` en las otras dos. Con un conmutador que no admite PWM se guarda, pero la salida va todo o nada y no gasta canal |
| `salidas.<id>.calienta` | booleano | Solo en las de `luz`, con `luz_regulable`: un foco que calienta la caja. Se apaga también con el SHT45 caído y su prueba dura 5 s como mucho. De fábrica, `false` |
| `salidas.<id>.aparato` | string | Solo en las de `frio`, con la capacidad `frio`: `compresor` (de fábrica) u `otro` (una Peltier). Con compresor, 3 min apagado antes de volver a arrancar y 2 min encendido como poco. En una salida de otra función, `422` |
| `sensores.sht45.modelo` | string | Con `modelos_sensor`: qué sensor de temperatura y humedad hay montado, `sht45` (de fábrica), `sht31` o `bme280`. Es obligatorio, así que no tiene `instalado`. Se declara y no se adivina: el SHT31 y el SHT45 comparten la dirección 0x44 (`docs/hardware.md`, «Otros modelos de sensor»). Sale entre `sustrato` y `scd40` |
| `sensores.scd40.instalado` | booleano | Con `piezas_ausentes`: la caja lleva el SCD40 (o un SCD41, que se identifica solo). No tiene pin propio (va en el bus I²C) |
| `sensores.clima_2` | objeto | Con `clima_2`: el **segundo** sensor de temperatura y humedad, opcional y solo informativo (ver `sensores.clima_2` en `GET /api/estado`). Sale siempre, entre `scd40` y `suelo_1`: `instalado` (booleano; de fábrica `false`), `modelo` (`sht31` o `bme280`) y `sitio` (`caja`: junto al principal, para contrastarlo; o `exterior`: mide el aire de fuera de la caja). Va en el mismo bus I²C, sin pin propio, y en una dirección que el principal no use: el SHT31 de segundo se busca **solo en la 0x45** (ADDR a 3V3; en la 0x44 está el principal) y el BME280, en la 0x76 y en la 0x77 (`docs/hardware.md`, «Segundo sensor de temperatura y humedad») |
| `sensores.deposito.pin` | entero | GPIO del flotador del depósito (ajuste `deposito_sensor`) |
| `sensores.sustrato.pin` | entero | GPIO de la sonda del sustrato (ajuste `sonda_sustrato`) |
| `sensores.suelo_1.pin`, `sensores.suelo_2.pin` | entero o `null` | GPIO de cada sonda de humedad del suelo, siempre del ADC1: 32, 33, 34, 35, 36 o 39 (los demás no miden con la WiFi encendida). `null`, de fábrica: la caja no la lleva. Solo con la capacidad `suelo` |
| `sensores.bandeja.pin` | entero o `null` | GPIO del flotador de la bandeja del riego, uno de los que valen para una salida (usa la resistencia interna a positivo). `null`, de fábrica: la caja no lo lleva. Solo con la capacidad `riego` |
| `i2c.sda`, `i2c.scl` | entero | GPIO del bus I²C de los sensores de temperatura y humedad y de CO₂. Se reservan siempre: el primero es obligatorio |
| `limites.salidas` | entero | Salidas como mucho, contando las cuatro de siempre: `10` |
| `limites.pwm` | entero | Salidas regulables por PWM como mucho (canales LEDC 0 a 3, todos a 25 kHz y 10 bits): `4` |
| `funciones` | lista | Las funciones con las que este firmware deja crear salidas |

#### Pines válidos (ESP32 DevKit de 38 pines)

| GPIO | Para |
|---|---|
| 4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33 | Cualquier cosa: salidas, pulso, flotador, sonda, I²C |
| 0, 2, 5, 12, 15 | Nada: pines de arranque (*strapping*) |
| 1, 3 | Nada: puerto serie del USB |
| 6 a 11 | Nada: memoria flash |
| 34, 35, 36, 39 | Nada de esto: solo de entrada y sin resistencias internas (ni salidas, ni el flotador, que necesita la resistencia a positivo, ni la sonda del sustrato, ni el I²C). Sí para una sonda de humedad del suelo |
| 20, 24, 28–31, 37, 38 | No están en la placa |

Ningún GPIO puede usarse dos veces: ni entre salidas, ni entre una salida y su pulso, el
flotador, la sonda o el bus I²C. Con la composición de fábrica quedan libres 13, 14, 16, 17,
18, 19 y 23, y además el de cada una de las cuatro de siempre que se declare sin instalar
(25, 26, 27 y 33 de fábrica). El GPIO 14 emite una señal al arrancar según la bibliografía: un relé en él
puede hacer clic al encender la placa (sin confirmar en las cajas).

#### `PUT /api/composicion`

Cambia lo que se nombra y deja lo demás como está. Es **todo o nada**. Todas las claves son
opcionales, pero tiene que venir al menos una de `salidas`, `sensores` o `i2c`:

```json
{
  "salidas": {
    "ventilador": { "conmutador": "rele", "pin": 14 },
    "calentador": { "conmutador": "rele", "activo_bajo": false },
    "atomizador_c": { "funcion": "humedad", "pin": 13, "conmutador": "rele", "pin_pulso": null },
    "ventilador_2": null
  },
  "sensores": { "deposito": { "pin": 32 }, "scd40": { "instalado": false } },
  "i2c": { "sda": 21, "scl": 22 }
}
```

- **Cambiar una salida**: su id con `conmutador`, `activo_bajo`, `pin`, `pin_pulso` (solo
  `humedad`; `null` lo quita) e `instalada` (las añadidas y, con `piezas_ausentes`, también las
  cuatro de siempre; la del calentador de siempre se guarda en `calentador_instalado` de
  `/api/ajustes`, y cambiarla aquí o allí es lo mismo).
- **Sensores**: `sensores.deposito.pin`, `sensores.sustrato.pin` y, con `piezas_ausentes`,
  `sensores.scd40.instalado`. Con `suelo`, `sensores.suelo_1.pin` y `sensores.suelo_2.pin`: un GPIO
  del ADC1 la pone y `null` la quita. Con `riego`, `sensores.bandeja.pin`, igual, en un GPIO que
  valga para una salida. Con `modelos_sensor`, `sensores.sht45.modelo`: `sht45`, `sht31` o `bme280`;
  cualquier otro valor es `422`. Con `clima_2`, `sensores.clima_2` con `instalado`, `modelo` y
  `sitio`, parcial como lo demás: lo que no se manda se queda como estaba. El `modelo` es `sht31`
  o `bme280` (un `sht45` no vale de segundo, solo tiene la 0x44: `422` en `sensores.clima_2.modelo`,
  `debe ser sht31 o bme280`) y el `sitio`, `caja` o `exterior` (`422` en `sensores.clima_2.sitio`,
  `debe ser caja o exterior`). **Se rechaza el segundo que compartiría dirección con el
  principal**, también con `422` en `sensores.clima_2.modelo`: dos SHT31 o dos BME280. Valen,
  principal + segundo, SHT45 + SHT31, SHT45 + BME280, SHT31 + BME280 y BME280 + SHT31. Como todo
  cambio de la composición, declararlo, quitarlo o cambiarlo reinicia la placa.
  Otro sensor u otro campo, `422`. `activo_bajo` de una de las cuatro de siempre
  cambia `salidas_activas_bajo`. `funcion` se puede repetir pero no cambiar.
- **Añadir una salida**: un id que no existe, con `funcion` (`humedad`, `extraccion`,
  `calor`, `luz`, `recirculacion`, `rellenado`, `riego`, `secado`, `frio` o `co2`) y `pin` obligatorios; lo demás, de fábrica (`sin_declarar`, activa a nivel alto,
  sin pulso, instalada). El id es `[a-z][a-z0-9_]{1,15}` (2 a 16 caracteres), no puede ser el
  de otra salida ni un nombre que ya usa la API (`sht45`, `scd40`, `bus`, `deposito`,
  `sustrato`, `bh1750`, `clima_2`, `suelo_1`, `suelo_2`, `bandeja`, `ph`, `ec`, `composicion`, `hora`, `rellenado`, `riego`, `uptime_s`, `temperatura_c`, `humedad_pct`,
  `co2_ppm`) y **no cambia nunca**. Se coloca detrás de las demás. Como mucho **una** de
  `rellenado`, y solo con el flotador activado (`deposito_sensor` de `/api/ajustes`): si no,
  `422` en `salidas.<id>.funcion` (una bomba ya montada no se rechaza al cambiar otra cosa).
  Como mucho **una** de `riego`; se puede montar sin sonda, sin flotador del depósito y sin bandeja.
  Como mucho **una** de `secado`, siempre todo o nada: no admite `pide_pwm`. Lo mismo la de `frio`, que
  lleva además `aparato` (`compresor`, de fábrica, u `otro`).
  Como mucho **una** de `co2`, también todo o nada, y solo con un ventilador de extracción instalado: si no,
  `422` («una salida de co2 necesita un ventilador de extracción instalado»), también al quitar el ventilador
  después.
  Los firmwares anteriores a las capacidades `luz`, `recirculacion`, `rellenado`, `riego`, `secado`, `frio` y `co2` responden
  `422` a esas funciones.
- **Quitar una salida añadida**: su id con `null`. Las cuatro de siempre no se quitan (`422`).
- **Regular por PWM** (capacidad `luz_regulable`): `pide_pwm` y, en una luz, `calienta`. `pide_pwm:
  true` en una salida de otra función, o `calienta: true` en una que no es de luz, `422`.
- **Límites**: 10 salidas en total; 4 reguladas por PWM (las que lo piden, `mosfet` y activas
  a nivel alto). La quinta es un `422` en `salidas` que nombra las que lo piden: `como mucho 4
  salidas reguladas por PWM, y lo piden 5 (ventilador, luz_1, …): pon pide_pwm a false en las que
  no haga falta regular`. Si la polaridad de `/api/ajustes` llevara a una quinta, esa va todo o nada.
- **Pines**: los de la tabla de arriba, sin repetir. El error va en el campo que repite
  (`salidas.ventilador.pin: el GPIO 25 ya lo usa salidas.atomizador_a.pin`).
- Ids, campos o valores que no valen: `422 composicion_invalida` con su `detalles`.
- **Pide siempre la contraseña de actualización** en `Authorization: Bearer <contraseña>`,
  como la polaridad (abajo): `401 no_autorizado` sin ella o con otra, y `403
  composicion_protegida` si la estación no tiene ninguna. Repetir lo que ya hay responde
  `200` sin pedirla y sin guardar nada (salvo con la composición guardada invalida, abajo,
  que se guarda).
- Responde `200` con el mismo cuerpo que `GET` y `"reinicio": true`: **la estación se
  reinicia** para aplicarlo, con todo apagado antes, igual que al cambiar la polaridad.
  Cámbialo con las cargas que calientan o mojan desconectadas y compruébalas después con
  `POST /api/prueba`.
- `500 error_interno` si no quedó guardado: sigue lo anterior.
- El cuerpo cabe de sobra en el límite de cualquier `PUT`: una composición completa (10 salidas con
  todos sus campos e ids de 16 caracteres, sensores e I²C) son unos 1,3 KiB en JSON
  compacto.

**Salidas añadidas en el lazo.** Una salida añadida comparte con las de siempre de su función
la **decisión** (la histéresis de la humedad o la temperatura, las ráfagas, el CO₂ y la
renovación de aire, que cuenta como hecha si ventila cualquiera) y lleva **sus propias
salvaguardas**, como las de siempre: su tiempo máximo y su pausa de seguridad (los de su
función en `tiempos_maximos`), `sin_efecto` (las de humedad y calor), la pausa de
mantenimiento, fuera de servicio, `sin_agua` (las de humedad) y el apagado por fallo de su
sensor. Un ventilador añadido que se regula gira a su potencia de `potencias` en
`/api/funciones` (antes del 0.34.0, a `ventilador_potencia_pct`); los demás, al
100 %. La luz, la recirculación y la bomba de rellenado no tienen sensor de clima: van con sus
parámetros de `/api/funciones` y sus salvaguardas («Comportamiento ante fallos»). La
recirculación y la luz se regulan por PWM solo si lo piden (`pide_pwm`); antes del 0.34.0 eran
siempre todo o nada.

**Primer arranque de un 0.21.0.** La placa no sabe qué hay montado, así que deduce la
composición sin cambiar ningún nivel de pin ni lo que hacía el ventilador: lo activo a nivel
bajo pasa a `rele`; el ventilador activo a nivel alto con `ventilador_potencia_pct` por
debajo de 100 (que ya recibía PWM) pasa a `mosfet`; lo demás, a `sin_declarar`, que no se
regula (al 100 % el PWM y la salida digital dejaban el mismo nivel fijo). Los pines son los
de fábrica y no hay salidas añadidas. Se guarda en su propia clave de la NVS (`compos`), no
dentro de los ajustes ni de las consignas: un firmware anterior que vuelva por una reversión
la ignora y sigue como antes, **con los pines de fábrica**: lo que se haya movido a otros
pines o añadido queda sin control. Antes de volver a un firmware anterior, deja la
composición como la de fábrica.

**Piezas que la caja no lleva** (capacidad `piezas_ausentes`, desde el 0.31.0). Un propagador
de esquejes o una bandeja de brotes puede no tener niebla, ventilador ni sensor de CO₂.
Cualquiera de las cuatro salidas de siempre se declara sin instalar con `instalada: false`, y
el SCD40 con `sensores.scd40.instalado: false`. El SHT45 es obligatorio: no se puede declarar
ausente.

- **Una salida no instalada** no se conmuta nunca: su pin no se configura al arrancar (se queda
  como lo deja el reset, en alta impedancia) y nada escribe en él. Su estado es apagado con el
  motivo `no_instalado`; no admite prueba ni modo manual (`409 no_instalado`), no cuenta
  `sin_efecto` y no sale en `fallos`. Pierde su `pin_pulso`.
- **Su pin queda libre**: sale en `pines.libres_salida` de `GET /api/placa` y otra salida puede
  tomarlo. `salidas.<id>.pin` sigue diciendo el guardado, el que tomará al volver a instalarla;
  si otra cosa lo toma, el guardado pasa solo al primer GPIO libre (abajo se explica por qué).
  Para volver a instalarla basta `instalada: true`, con `pin` si se quiere otro; si el suyo
  está ocupado, `422` en el campo que repite.
- **Sin ningún atomizador instalado** (ni de siempre ni añadido) no hay ráfagas ni autoajuste.
  **Sin ventilador de siempre**, la renovación periódica y el CO₂ siguen con los de
  `extraccion` añadidos, si los hay.
- **Sin SCD40** no se le habla por el bus, no hay fallo `scd40`, `sensores.scd40` y
  `control.co2_ppm` van a `null`, el lazo de CO₂ no actúa y el ventilador en reposo dice
  `en_consigna` (no `fallo_sensor`). La **renovación periódica sigue** igual. `POST
  /api/calibracion/co2` responde `409 no_instalado`. El bus I²C se libera cuando falla el SHT45
  solo (con SCD40, cuando fallan los dos).
- **Las salvaguardas de lo que sí está instalado no cambian**: tiempos máximos, pausas,
  `sin_efecto`, `sin_agua`, apagado sin SHT45 y techo de 35 °C.
- Se aplica **reiniciando**, como todo `PUT /api/composicion`, y pide la contraseña de
  actualización. Poner el calentador con `calentador_instalado: true` en `/api/ajustes` cuando
  no estaba al arrancar también reinicia la placa (su pin no estaba configurado), y responde
  `422` en `calentador_instalado` si su pin lo usa ya otra cosa; quitarlo sigue aplicándose en
  el ciclo siguiente, sin reiniciar.

**Volver a un firmware anterior al 0.31.0 con piezas declaradas ausentes.** Lo que falta se
guarda en la clave `compos` de la NVS como una lista aparte (`ausentes`), que un firmware
anterior no lee: **da los atomizadores, el ventilador y el SCD40 por instalados** y vuelve a
conmutar el pin guardado de cada uno. El calentador no: sigue en `calentador_instalado` de los
ajustes, que todos los firmwares obedecen. Qué pasa entonces:

- Si nadie tomó esos pines, el firmware anterior los mueve con sus salvaguardas de siempre y en
  ellos no hay nada conectado (o está lo que había, que se regula como antes de declararlo
  ausente). Es seguro. La caja vuelve a llevar el fallo `scd40` si no tiene el sensor.
- Si otra salida tomó uno de esos pines, el 0.31.0 ya apartó el guardado a un GPIO libre al
  aceptar el cambio: el firmware anterior lee una composición válida, mueve ese GPIO sin nada
  conectado y las salidas añadidas siguen funcionando en sus pines con su función.
- Solo si no quedaba ningún GPIO libre donde apartarlo, el firmware anterior ve dos salidas en
  el mismo pin y da la composición por inválida (abajo): las cuatro de siempre en sus **pines
  de fábrica** y las añadidas en alta impedancia, con el fallo `composicion`. Es el mismo caso
  de siempre al mover pines: lo que esté cableado en 25, 26, 27 o 33 lo conmutaría la salida
  de siempre de ese pin. Antes de volver a un firmware anterior con los quince GPIO ocupados,
  deja la composición como la de fábrica.

**Volver a un firmware anterior al 0.34.0.** `pide_pwm`, `calienta`, el brillo, la rampa, el corte
y las potencias van como campos nuevos de las claves `compos` y `funciones` de la NVS, que un
firmware anterior ignora: conserva la composición y las demás funciones. Con él la luz va al 100 %
y sin rampa, la recirculación al 100 %, los ventiladores de extracción añadidos a
`ventilador_potencia_pct` y **ninguna temperatura apaga la luz**: con un foco que caliente,
desconéctalo antes. Al volver al 0.34.0 se recuperan, salvo que mientras tanto se guardaran la
composición o las funciones con el anterior, que escribe solo los campos que conoce.

**Volver a un firmware anterior al 0.43.0 con la luz siempre apagada.** Ese firmware ignora `luz.apagada`
y sigue el tramo guardado: 1 min al día si la apagó un perfil de la web, o las horas de antes si se
marcó en «Luz, aire y bomba». Pon antes el tramo que quieras.

**Volver a un firmware anterior al 0.44.0 con luces programadas por separado.** Ese firmware ignora
`luces`: todas siguen `luz`, con su horario y su brillo, también las que estaban apagadas por su cuenta.

**Volver a un firmware anterior al 0.37.0 con riego.** Ese firmware no conoce la función `riego` y da
por inválida la composición que tenga una salida de ella (abajo): arranca con las cuatro de siempre
en sus **pines de fábrica** y deja **todas** las añadidas, la bomba de riego incluida, sin configurar,
con el pin en alta impedancia. Es lo seguro: sin nadie que mueva su pin la bomba se queda parada,
siempre que su puerta lleve la resistencia a masa de siempre (`docs/hardware.md`). Lo guardado no se
borra: al volver al 0.37.0 la composición, los ajustes del riego, su bloqueo y lo gastado siguen ahí.
Para seguir usando las demás añadidas con el firmware anterior, quita antes la salida de riego. Sin
esa salida no pasa nada: el grupo `riego` de las funciones y el pin de la bandeja se ignoran, y se
pierden si con el anterior se guardan las funciones o la composición.

**Volver a un firmware anterior al 0.38.0 con otro sensor de temperatura y humedad.** Ese firmware
ignora el modelo guardado y habla como a un SHT45: con un SHT31 o un BME280 montado no obtiene
lecturas, da el sensor por caído y deja la niebla y el calor apagados. Al volver al 0.38.0 el modelo
sigue ahí, salvo que mientras tanto se guardara la composición con el anterior.

**Volver a un firmware anterior al 0.39.0 con deshumidificador.** No se pierde nada de lo demás: la
salida de `secado` se guarda aparte dentro de la clave `compos` (en `extras_nuevas`), que un firmware
anterior no mira. Conserva sus pines, las otras salidas añadidas y las consignas, y deja solo el
deshumidificador sin configurar, con su pin en alta impedancia: con un relé en el borne NO, parado. Su
pin le parece libre: no se lo des a otra cosa sin desconectarlo antes. Al volver al 0.39.0 la salida y
el grupo `secado` siguen ahí, salvo que mientras tanto se guardara la composición o las funciones con el
anterior, que escribe solo lo que conoce.

**Volver a un firmware anterior al 0.40.0 con aparato de frío.** Lo mismo: su salida, con su `aparato`,
también va en `extras_nuevas`, y solo se queda sin conectar ella. Si el máximo de temperatura sigue en las
consignas, el firmware anterior ventila al pasarlo.

**Volver a un firmware anterior al 0.41.0 con válvula de CO₂.** También va en `extras_nuevas`: su pin queda en
alta impedancia y, con el cableado de `docs/hardware.md` (válvula normalmente cerrada, relé en el borne NO o
MOSFET con su resistencia a masa), cerrada. Cierra además la botella: ese firmware no la vigila ni avisa.

**Composición guardada que no vale.** Si al arrancar la de la NVS no se entiende (corrupta,
con un pin que no vale, con una salida de una función que este firmware no controla o con el
calentador activado en los ajustes y su pin dado ya a otra salida), la
placa arranca con las cuatro de siempre en sus pines de fábrica y el conmutador deducido como
en el primer arranque, deja las añadidas sin configurar (sus pines en alta impedancia) y
`GET /api/estado` lleva en `fallos` `{"sensor": "composicion", "codigo": "invalida",
"desde_s": 0}`. No la sobrescribe: se arregla con un `PUT /api/composicion`, que en ese caso
guarda aunque repita lo que hay.

### `GET /api/hora` y `PUT /api/hora`

La hora de pared de la placa (capacidad `hora`). La placa no tiene hora propia y **la red de
las estaciones no inicia conexiones** (nada de NTP): se la pone la web. La usan el horario de
la luz y el ciclo día y noche de las consignas (capacidad `ciclo`). Vive en RAM, con una copia en la memoria RTC de la placa (desde el 0.25.0):

- **Reinicio por software** (actualización por WiFi, cambio de composición, de polaridad o de
  nombre), **pánico** o **perro guardián**: la placa la restaura al arrancar con lo que avanzó
  su reloj RTC mientras tanto, y `origen` pasa a `restaurada`. La copia se renueva cada 5 s,
  tras cada `PUT` y justo antes de un reinicio pedido; lleva número mágico y CRC, y no se usa
  si no cuadra, si el reloj RTC va hacia atrás o si han pasado más de 15 min desde la copia.
- **Encendido o caída de tensión**: la memoria RTC se borra y no hay hora (la luz queda
  apagada con `sin_hora` y el ciclo día y noche regula con las consignas de día hasta el
  siguiente `PUT`), como antes del 0.25.0.

```http
PUT /api/hora HTTP/1.1
Content-Type: application/json

{ "epoch_s": 1792888200, "desfase_min": 120, "cambio": { "epoch_s": 1792890000, "desfase_min": 60 } }
```

| Campo | Tipo | Notas |
|---|---|---|
| `epoch_s` | entero | Obligatorio. Segundos UTC desde 1970, la hora de la web al mandarla. Desde 2026-01-01 (`1767225600`) hasta 2100: una anterior es un reloj sin poner |
| `desfase_min` | entero | Obligatorio. Desfase de la zona de la web ahora, en minutos (−720 a 840; Madrid: `60` en invierno, `120` en verano) |
| `cambio` | objeto \| null | Opcional. El próximo cambio de hora de la zona: a partir de `cambio.epoch_s` (UTC, posterior a `epoch_s` y a menos de 400 días) vale `cambio.desfase_min`. Así la placa sigue el horario de verano sin base de zonas aunque la web no vuelva a llamar. `null` o sin el campo: la zona no cambia de hora |

Cualquier otro campo es un error. Responde `200` con el grupo `hora` de `GET /api/estado`
(`GET /api/hora` también):

```json
{ "valida": true, "epoch_s": 1792888200, "desfase_min": 120, "minuto_del_dia": 150, "edad_s": 0, "cambio": { "epoch_s": 1792890000, "desfase_min": 60 }, "origen": "web" }
```

Pide el **token de las escrituras** como las demás (no la contraseña de actualización).
Errores: `422 hora_invalida` (con `detalles`), `400`, `401`, `413`, `415` y `503` como en las
demás escrituras; `405` con otro método (`Allow: GET, PUT`).

**La web la pone** (desde su zona, `SETOPS_TZ`) tras un sondeo si la estación anuncia `hora`
y la suya falta (`valida: false`), tiene más de 6 h (`edad_s`) o difiere de la de la web más
de 30 s.

### `GET /api/funciones` y `PUT /api/funciones`

Los parámetros de las funciones que no dependen de las consignas del cultivo: el horario de la
luz, la recirculación del aire, la bomba de rellenado, el riego, el deshumidificador, el aparato de frío y los pulsos de CO₂ (capacidades `luz`,
`recirculacion`, `rellenado`, `riego`, `secado`, `frio` y `co2`), y el ciclo día y noche de las consignas (capacidad `ciclo`, desde el 0.27.0; ver
más abajo). Son ajustes de la caja: se guardan en la placa, en su propia clave de la NVS
(`funciones`, nunca dentro de `ajustes` ni `consignas`), valen aunque la caja no tenga aún
esas salidas y se aplican **sin reinicio**, en el siguiente ciclo del lazo.

```json
{
  "luz": { "encender_min": 480, "apagar_min": 1200, "brillo_pct": 100, "rampa_min": 0, "corte_c": 35, "apagada": false },
  "recirculacion": { "periodo_s": 1800, "duracion_s": 120, "con_niebla": true, "continua": false },
  "rellenado": { "max_s": 30, "pausa_s": 1800, "rellenados_dia_max": 4 },
  "ciclo": {
    "activo": false,
    "dia_desde_min": 480,
    "noche_desde_min": 1200,
    "noche": {
      "humedad": { "objetivo_pct": 90, "banda_pct": 5 },
      "co2": { "maximo_ppm": 800 },
      "temperatura": { "objetivo_c": 21, "banda_c": 1.5 },
      "renovacion": { "periodo_s": 900, "duracion_s": 60 },
      "tiempos_maximos": { "atomizadores_s": 120, "ventilador_s": 900, "calentador_s": 600, "pausa_s": 300 }
    },
    "tramos": []
  },
  "potencias": { "extractor": 100, "aire": 60 },
  "luces": {
    "luz_azul": { "encender_min": 480, "apagar_min": 1200, "brillo_pct": 60, "rampa_min": 0, "apagada": false },
    "luz_roja": null
  },
  "riego": {
    "modo": "apagado", "sonda": "suelo_1", "umbral_pct": 30,
    "dosis_s": 30, "pausa_s": 1800, "max_dia_s": 600, "horas_min": []
  },
  "secado": { "orden": "ventilar_primero", "max_s": 3600, "pausa_s": 600 },
  "frio": { "orden": "ventilar_primero", "max_s": 3600, "pausa_s": 600 },
  "co2": { "pulso_s": 2, "pausa_s": 180, "max_dia_s": 600, "caudal_l_h": 0 }
}
```

| Campo | Rango | De fábrica | Notas |
|---|---|---|---|
| `luz.encender_min` | 0–1439 | 480 (08:00) | Minuto de la hora local en que enciende |
| `luz.apagar_min` | 0–1439 | 1200 (20:00) | Minuto en que apaga. Puede ser menor que `encender_min`: el tramo cruza la medianoche. El tramo dura de 1 min a 20 h (si no, `422` en `luz.apagar_min`) |
| `luz.brillo_pct` | 5–100 | 100 | Brillo de día, el mismo para todas las luces que se regulan por PWM (`pwm: true` en `/api/composicion`); las demás van al 100 %. Solo con `luz_regulable`, como los dos siguientes |
| `luz.rampa_min` | 0–120 | 0 | Minutos de amanecer y de atardecer, **dentro** del tramo: sube desde el 1 % al encender y baja hasta apagar. Si no caben las dos, cada una se queda en medio tramo. `0`, sin rampa. No hace nada en una luz que no se regula |
| `luz.corte_c` | 20–35 | 35 | Temperatura del SHT45, en grados enteros, por encima de la que se apagan todas las luces, reguladas o no; vuelven 2 °C por debajo. 35 es el tope fijo (ver «Luz» en las salvaguardas) |
| `luz.apagada` | booleano | `false` | Con `true` la luz está **siempre apagada**: no enciende ningún minuto, con el motivo `fuera_de_horario`. El tramo se conserva, se sigue validando y vuelve a contar con `false`; cambiar solo las horas no la enciende. La prueba de salida sí la enciende. Solo con `luz_apagada` |
| `luces.<id>` | `null` u objeto | `null` | La programación propia de cada luz de la composición en uso; cualquier otro id, `422`. `null`: sigue `luz` entera. Un objeto lleva `encender_min`, `apagar_min`, `brillo_pct`, `rampa_min` y `apagada`, con los rangos de `luz`, y es parcial: la que aún seguía la común parte de sus valores (ya con lo que cambie `luz` en la misma petición, y sin heredar `apagada`); `null` la devuelve a la común. `corte_c` es siempre el común (`422` aquí). `luz.apagada` solo vale para las que siguen la común. Solo con `luz_por_canal` |
| `recirculacion.periodo_s` | 60–86400 | 1800 | Cada cuánto empieza un ciclo |
| `recirculacion.duracion_s` | 5–3600 | 120 | Lo que dura. Menor que `periodo_s` y no mayor que `tiempos_maximos.ventilador_s` de las consignas en el momento del `PUT` (si luego se baja esa consigna, el tiempo máximo la corta igual) |
| `recirculacion.con_niebla` | booleano | `true` | También mientras nebuliza algún atomizador (motivo `niebla`) |
| `recirculacion.continua` | booleano | `false` | Con `true` la recirculación está **siempre encendida**, sin tiempo máximo ni pausa (ver «Recirculación» en las salvaguardas). Los otros tres se conservan, se siguen validando y vuelven a contar con `false`: son los que sigue un firmware anterior al 0.51.0 si se vuelve a él, que ignora este campo; lo que ese guarde lo deja en `false`. Solo con `recirculacion_continua` |
| `rellenado.max_s` | 5–300 | 30 | Lo más que dura un llenado; agotarlo sin que el flotador diga agua bloquea la bomba |
| `rellenado.pausa_s` | 60–86400 | 1800 | Espera mínima entre el final de un llenado y el siguiente |
| `rellenado.rellenados_dia_max` | 1–48 | 4 | Llenados en 24 h; el siguiente bloquea la bomba |
| `potencias.<id>` | 30–100, múltiplo de 5 | 100 | Potencia a la que gira cada ventilador añadido (`extraccion` o `recirculacion`) si se regula por PWM. Hay una entrada por cada uno de la composición en uso; cualquier otro id, `422` (el de siempre va en `ventilador_potencia_pct` de `/api/ajustes`). En el primer arranque con el 0.34.0 todos toman el `ventilador_potencia_pct` que hubiera; uno añadido después, 100. Solo con `potencia_propia` |
| `ciclo.activo` | booleano | `false` | Si la placa cambia de consignas entre el día y la noche. Solo con la capacidad `ciclo`, como los tres siguientes |
| `ciclo.dia_desde_min` | 0–1439 | 480 (08:00) | Minuto de la hora local en que empieza el día |
| `ciclo.noche_desde_min` | 0–1439 | 1200 (20:00) | Minuto en que empieza la noche. Distinto de `dia_desde_min` (si no, `422` en `ciclo.noche_desde_min`). El tramo de noche va de aquí a `dia_desde_min` y puede cruzar la medianoche |
| `ciclo.noche` | objeto | las consignas de fábrica | Las consignas de noche: los mismos grupos y campos que `/api/consignas`, con sus mismos rangos, pasos y reglas entre campos |
| `ciclo.tramos` | lista de hasta 4 | `[]` | Tramos de más del día, además del día y la noche. Solo con la capacidad `tramos` (desde el 0.52.0). Cada uno, `{"desde_min": 0–1439, "consignas": {…}}`. Ver «Más de dos tramos al día» |
| `riego.modo` | `apagado`, `humedad` u `horario` | `apagado` | Cuándo riega (ver «Riego» en las salvaguardas). Solo con la capacidad `riego`, como los demás de este grupo |
| `riego.sonda` | `suelo_1` o `suelo_2` | `suelo_1` | La sonda de la maceta que se riega. Por humedad decide; por horario solo comprueba que el riego moja la tierra, y puede faltar |
| `riego.umbral_pct` | 5–80 | 30 | Por humedad, riega por debajo de este porcentaje |
| `riego.dosis_s` | 1–120 | 30 | Segundos de bomba de cada riego. 120 es el tope fijo |
| `riego.pausa_s` | 600–86400 | 1800 | Espera mínima entre el final de un riego y el siguiente. 600 es el mínimo fijo |
| `riego.max_dia_s` | 10–1200 | 600 | Segundos de bomba al día como mucho, pruebas incluidas. 1200 es el tope fijo. No puede ser menor que `dosis_s` |
| `riego.horas_min` | lista de hasta 4 minutos del día (0–1439) | `[]` | Las horas del riego por horario; sale ordenada. Con `modo: "horario"` hace falta al menos una, y entre dos seguidas (también de la última a la primera del día siguiente) tiene que pasar `pausa_s` |
| `secado.orden` | `ventilar_primero`, `solo_secar` o `a_la_vez` | `ventilar_primero` | Quién baja la humedad por encima de su máximo (ver «Deshumidificador» en las salvaguardas). Solo con la capacidad `secado`, como los demás de este grupo |
| `secado.max_s` | 300–7200 | 3600 | Tiempo máximo secando sin parar. 7200 es el tope fijo |
| `secado.pausa_s` | 180–7200 | 600 | Pausa al agotar `max_s`. 180 es el mínimo fijo, el del compresor |
| `frio.orden` | `ventilar_primero`, `solo_enfriar` o `a_la_vez` | `ventilar_primero` | Quién baja la temperatura por encima de su máximo (ver «Aparato de frío» en las salvaguardas). Solo con la capacidad `frio`, como los demás de este grupo |
| `frio.max_s` | 300–7200 | 3600 | Tiempo máximo enfriando sin parar. 7200 es el tope fijo |
| `frio.pausa_s` | 180–7200 | 600 | Pausa al agotar `max_s`. 180 es el mínimo fijo, el de un compresor |
| `co2.pulso_s` | 1–10 | 2 | Segundos de válvula abierta en cada pulso (ver «CO₂ para plantas» en las salvaguardas). 10 es el tope fijo. Solo con la capacidad `co2`, como los demás de este grupo |
| `co2.pausa_s` | 120–3600 | 180 | Válvula cerrada entre dos pulsos. 120 es el mínimo fijo |
| `co2.max_dia_s` | 10–1800 | 600 | Válvula abierta al día, pruebas incluidas. 1800 es el tope fijo; no puede ser menor que `pulso_s` |
| `co2.caudal_l_h` | 0–3000 | 0 | Caudal del regulador en litros por hora, solo para estimar el gas gastado; 0, sin declarar |

`PUT` es **parcial y todo o nada**, como las consignas: cambia lo que se nombra, valida el
resultado completo y responde `200` con todos los parámetros. Grupos o campos desconocidos,
tipos o rangos que no valen: `422 funcion_invalida` con `detalles`; `500 error_interno` si no
quedó guardado (siguen los anteriores). Pide el **token de las escrituras**. Repetir lo que hay
no escribe en la NVS.

La web escribe `luz` desde «Luz, aire y bomba» y al aplicar un perfil que lleve horario de luz,
también en los cambios de fase. Un perfil «siempre apagada» manda `apagada: true` con el tramo mínimo
(`720`–`721`), que es lo que seguiría un firmware anterior; sin la capacidad `luz_apagada`, solo el
tramo mínimo, y la luz enciende ese minuto. Uno con horario manda `apagada: false` con sus horas. Tras
actualizar el firmware, una placa con el tramo mínimo lo sigue teniendo hasta que se le vuelva a
aplicar el perfil.

Escribe `luces` desde el mismo sitio y al aplicar un perfil que lleve el brillo de cada tipo de luz. El
tipo lo dice el id de la salida, que para la placa es un nombre más: `luz_azul`, `luz_roja`,
`luz_calida` y `luz_fria`, con `_2`, `_3`… si hay varias iguales. El CO₂ para plantas cuenta como «con luz»
si alguna está encendida dentro de su horario.

#### Ciclo día y noche de las consignas (grupo `ciclo`)

Con la capacidad `ciclo` (desde el 0.27.0) la placa puede regular con dos juegos de consignas
y cambiar sola de uno a otro, sin que nadie le escriba nada a la hora del cambio:

- **De día**, las de `/api/consignas`. **De noche**, las de `ciclo.noche`. Es de noche desde
  `noche_desde_min` hasta `dia_desde_min`, en minutos de la hora local de la placa
  (`hora.minuto_del_dia` de `GET /api/estado`); el resto es de día. El tramo en vigor se
  decide en cada ciclo del lazo, así que también sigue el cambio de hora que dio la web.
- **Sin hora de pared** (`hora.valida` a `false`: tras un encendido o un corte de luz, hasta
  que la web la ponga) **regula con las de día**, y `GET /api/estado` lo dice con
  `ciclo.sin_hora` a `true`. Con `activo` a `false` (de fábrica) también, siempre.
- `ciclo.noche` son unas **consignas completas**, con sus propios tiempos máximos, y se
  validan **enteras** con las mismas reglas que las de día («Rangos válidos»): cada
  campo en su rango, `objetivo ± banda` de la humedad y de la temperatura,
  `renovacion.duracion_s` menor que su periodo y no mayor que `tiempos_maximos.ventilador_s`
  de la noche, y `tiempos_maximos.pausa_s` mayor que el reposo de la caja
  (`atomizadores_reposo_s` de `/api/ajustes`; si no, `422` en
  `ciclo.noche.tiempos_maximos.pausa_s`). Un error lleva el campo detrás de `ciclo.noche.`
  (`ciclo.noche.temperatura.objetivo_c`, `ciclo.noche.humedad`). Se validan también con el
  ciclo apagado. La ráfaga y el reposo no van aquí (desde el 0.29.0, capacidad
  `rafagas_caja`): son ajustes de la caja y valen igual de noche; un firmware anterior los
  llevaba también en `ciclo.noche` (`humedad.rafaga_s` y `humedad.reposo_s`), y al actualizar
  se descartan.
- El `PUT` es parcial hasta dentro de `noche`: `{"ciclo": {"noche": {"temperatura":
  {"objetivo_c": 16}}}}` cambia solo ese campo de las de noche. El cuerpo más grande posible
  (todos los grupos con todos sus campos) cabe en el límite del cuerpo.
- **Las salvaguardas no cambian**: de noche el lazo es el mismo con otros números. Los
  tiempos máximos, sus pausas, `sin_efecto`, `sin_agua`, el apagado sin SHT45, la pausa de
  mantenimiento y fuera de servicio valen igual en los dos tramos, y un cambio de tramo no
  pone a cero el tiempo que lleva encendido un actuador ni acorta una pausa de seguridad.
  Los tiempos máximos de noche no pueden pasar de los rangos de siempre.
  `recirculacion.duracion_s` se sigue comparando con `tiempos_maximos.ventilador_s` de
  `/api/consignas`.
- Un firmware anterior al 0.27.0 que vuelva tras una reversión ignora el grupo guardado; uno
  anterior al 0.32.0 lee unas de noche que admite («Volver a un firmware anterior al 0.32.0»). Unas
  consignas de noche guardadas que este firmware no entienda dejan el ciclo como de fábrica,
  apagado, sin tocar los demás grupos.

##### Más de dos tramos al día (`ciclo.tramos`)

Con la capacidad `tramos` (desde el 0.52.0) el ciclo puede llevar, además del día y la noche,
**hasta 4 tramos de más**: seis momentos al día como mucho (el destete de un injerto, una niebla más
frecuente a mediodía). El día y la noche son los de siempre, con el mismo formato; quien no pone
tramos de más no nota ningún cambio.

```json
{ "ciclo": { "activo": true, "dia_desde_min": 480, "noche_desde_min": 1200,
    "tramos": [
      { "desde_min": 720, "consignas": { "humedad": { "objetivo_pct": 95, "banda_pct": 3 } } },
      { "desde_min": 900, "consignas": { "humedad": { "objetivo_pct": 85 } } } ] } }
```

- **Cuál rige.** Cada tramo empieza a su hora y dura hasta que empieza el siguiente, sea el día
  (`dia_desde_min`), la noche (`noche_desde_min`) u otro tramo: rige siempre **el que empezó el
  último**, también cruzando la medianoche. En el ejemplo: día de 08:00 a 12:00, el primer tramo de
  12:00 a 15:00, el segundo de 15:00 a 20:00 y noche de 20:00 a 08:00. Se decide en cada ciclo del
  lazo con el minuto de la hora local, así que sigue el cambio de hora sin que nadie escriba nada:
  el día que se adelanta el reloj, un tramo que empezaba en la hora que no existe no llega a regir,
  y el día que se atrasa, el de la hora repetida rige las dos.
- **Sin hora de pared**, o con el ciclo apagado, rige lo de siempre: **las consignas de día**.
- **Cada tramo dura 30 min como poco.** Con algún tramo de más, el inicio de cada tramo (también
  `dia_desde_min` y `noche_desde_min`) tiene que estar al menos a 30 min del de cualquier otro, por
  el camino corto del reloj; si no, `422` en `ciclo.tramos.<i>.desde_min` (o en
  `ciclo.noche_desde_min` si son el día y la noche los que se pisan). Sin tramos de más vale lo de
  siempre: basta con que el día y la noche empiecen a horas distintas.
- **`consignas` de cada tramo son completas** y se validan **enteras**, con los mismos rangos y
  las mismas reglas entre campos que las de día y las de noche, tiempos máximos incluidos, y con
  `tiempos_maximos.pausa_s` mayor que el reposo de la caja. **Ningún límite cambia en un tramo.**
  Un error lleva el campo detrás de `ciclo.tramos.<i>.consignas.` (`<i>`, el índice del tramo en
  la lista recibida). Se validan también con el ciclo apagado. Y al revés: `atomizadores_reposo_s`
  de `/api/ajustes` tiene que ser menor que la pausa de cada tramo.
- **El `PUT` sustituye la lista entera**: `"tramos": []` los quita todos y deja el día y la noche
  como estaban. Cada elemento lleva `desde_min` (obligatorio) y `consignas`; a estas, lo que les
  falte se toma de las de `/api/consignas` en ese momento (la web las manda completas). Cualquier
  otro campo en un tramo es un `422`. La respuesta y el `GET` los devuelven **ordenados por su
  hora**, que es el orden al que se refiere `ciclo.extra` de `GET /api/estado`. El grupo `ciclo`
  completo con sus seis consignas son unos 2,3 KiB: por eso el cuerpo admite 4 KiB desde el 0.52.0.
- **Cambiar de tramo solo cambia las consignas** con las que se regula. No pone a cero el tiempo
  que lleva encendido un actuador, no acorta una pausa de seguridad ni levanta un bloqueo
  (`sin_efecto`, el del riego, el del CO₂, el del rellenado), y todas las salvaguardas valen igual
  en cualquier tramo, como entre el día y la noche.
- **`GET /api/estado`**: `ciclo.extra` dice el tramo de más que rige (su índice) o `null`.
  `ciclo.tramo` sigue diciendo solo `dia` o `noche`.
- **En la NVS** van en su propia clave (`tramos`, unos 1,8 KiB con cuatro tramos, de los 16 KiB
  útiles de la partición), no en `funciones`, con la huella del día y la noche con los que se
  guardaron. **Volver a un firmware anterior al 0.52.0** deja un ciclo de día y noche que vale: ese
  firmware lee en `funciones` lo mismo que escribía él y no ve los tramos de más, así que regula
  con las de día desde `dia_desde_min` y con las de noche desde `noche_desde_min`. Si después se
  vuelve al 0.52.0 sin que el anterior tocara el ciclo, los tramos siguen ahí; si lo cambió (una
  hora, las de noche o lo apagó), mandan su día y su noche y los tramos guardados se descartan.

**Qué hace la web.** Con la capacidad `ciclo`, la web ya no manda `PUT /api/consignas` en cada cambio
de tramo: mantiene las consignas de día y este grupo iguales a los del perfil del cultivo que
manda en la caja (las de noche, con los tiempos máximos y las ráfagas de las de día, que no
son de ningún perfil) y lo apaga cuando el ciclo se acaba, dejando antes en `/api/consignas`
las que estaban en vigor. Lo que enseña y deja cambiar como «consignas» son las del tramo en
vigor. Sin la capacidad sigue escribiendo las consignas de cada tramo, como antes.

Con la capacidad `tramos`, los tramos de más del perfil van en el mismo `PUT` de este grupo, en
`tramos`, cada uno con sus consignas enteras (lo que el perfil no dice, de las de día), y `[]` si el
perfil no tiene ninguno; `ciclo.extra` le dice a la web cuál rige. A una caja sin esa capacidad la web
le aplica solo el día y la noche del perfil, lo avisa en su panel («Esta caja solo distingue día y
noche…») y no le manda el campo.

### `POST /api/rellenado/rearmar`

Una persona ha mirado el depósito, el flotador y la bomba, y deja que la bomba de rellenado
vuelva a llenar (capacidad `rellenado`). Sin cuerpo, o `{}`; cualquier campo es
`422 rearme_invalido`. Pide el **token de las escrituras**.

Primero se guarda en la NVS que ya no está bloqueada y solo después se rearma: si no se puede
guardar, `500 error_interno` y sigue bloqueada. Rearmar pone a cero la cuenta de llenados de
24 h; la espera `rellenado.pausa_s` sigue contando desde el bloqueo. Rearmar una que no está
bloqueada no hace nada y responde igual. Responde `200` con el grupo `rellenado` de
`GET /api/estado`:

```json
{ "estado": "reposo", "causa": null, "llenando_s": 0, "llenados_24h": 0, "espera_s": 1712 }
```

`409 sin_rellenado` si la composición en uso no tiene una bomba de rellenado montada; `405`
con otro método (`Allow: POST`).

### `POST /api/riego/desbloquear`

Una persona ha mirado la maceta, el tubo, el agua y la sonda, y deja que el riego vuelva a regar
(capacidad `riego`). Sin cuerpo, o `{}`; cualquier campo es `422 desbloqueo_invalido`.

**Pide siempre la contraseña de actualización** como `Authorization: Bearer <contraseña>`, anuncie
la estación `auth: "token"` o `"ninguna"`, y se comprueba antes de mirar el cuerpo: `403
riego_protegido` si la estación no tiene ninguna y `401 no_autorizado` (con `WWW-Authenticate:
Bearer`) si falta o no vale.

Primero se guarda en la NVS que ya no está bloqueado y solo después se quita: si no se puede
guardar, `500 error_interno` y sigue bloqueado. Pone a cero la cuenta de riegos sin subida, pero
**ni la pausa entre riegos ni lo gastado hoy**. Sobre un riego que no está bloqueado no hace nada y
responde igual. Responde `200` con el grupo `riego` de `GET /api/estado`. `409 sin_riego` si la
composición en uso no tiene riego montado; `405` con otro método (`Allow: POST`).

### `POST /api/co2/desbloquear`

Una persona ha mirado la botella, el regulador y el tubo, y deja que la válvula de CO₂ vuelva a dosificar
(capacidad `co2`). Igual que el del riego: sin cuerpo, o `{}` (cualquier campo es `422
desbloqueo_invalido`), y **pide siempre la contraseña de actualización**, que se comprueba antes de mirar el
cuerpo: `403 co2_protegido` si la estación no tiene ninguna y `401 no_autorizado` si falta o no vale.

Primero se guarda en la NVS que ya no está bloqueada y solo después se quita: si no se puede guardar, `500
error_interno` y sigue bloqueada. Pone a cero la cuenta de pulsos sin subida, pero **ni la pausa entre pulsos
ni lo gastado hoy**. Sin bloqueo no hace nada y responde igual. Responde `200` con el grupo `co2` de `GET
/api/estado`. `409 sin_co2` si la composición en uso no tiene válvula de CO₂ montada; `405` con otro método
(`Allow: POST`).

### `POST /api/calibracion/co2`

Recalibración forzada del SCD40: se le dice qué concentración de CO₂ hay **de verdad**
y el sensor corrige su medida para que coincida. Solo con la capacidad
`calibracion_co2`. Cuándo y cómo hacerla, en [hardware.md](hardware.md), «Calibrar el
CO₂». Con `auth: "token"` pide `Authorization: Bearer <token>`, como las otras
escrituras (`401` si falta o no vale).

```http
POST /api/calibracion/co2 HTTP/1.1
Host: setops-caja1.local
Content-Type: application/json

{ "referencia_ppm": 420 }
```

| Campo | Tipo | Valores | Notas |
|---|---|---|---|
| `referencia_ppm` | entero | 400 a 2000 | Obligatorio. La concentración real de CO₂ en la que está el sensor: entre 420 y 430 ppm al aire libre, o lo que marque un medidor de referencia |

Respuesta `200`, cuando el sensor la acepta:

```json
{ "referencia_ppm": 420, "correccion_ppm": -50 }
```

| Campo | Tipo | Notas |
|---|---|---|
| `referencia_ppm` | entero | La que se envió |
| `correccion_ppm` | entero | Lo que se ha movido la medida, en ppm. Negativa si el sensor medía de más: con `-50`, donde antes daba 470 ahora da 420 |

Qué pasa en la estación:

- Solo se intenta si el SCD40 lleva **al menos 3 minutos seguidos midiendo sin fallos**
  y con la configuración de `/api/ajustes` aplicada (lo pide el sensor para que la
  corrección valga). Si no, responde `409 no_preparado` sin tocar nada. La cuenta
  vuelve a empezar con cada fallo de lectura, cada cambio de `altitud_m` o
  `co2_autocalibracion` y cada recalibración.
- La estación **tarda cerca de un segundo en responder** (para la medida, 500 ms; manda
  la referencia y espera 400 ms a la corrección) y en ese tiempo no atiende otras
  peticiones ni mueve el lazo; los actuadores se quedan como estaban.
- Después el SCD40 vuelve a arrancar y da su primera medida a los ~6 s. Hasta entonces
  va con `ok: false`, `co2_ppm: null` y `edad_s: null`, sin entrada en `fallos`, y el
  ventilador hace solo la renovación mínima, como con el sensor caído.
- La corrección se guarda en el propio sensor y sobrevive a los apagones.

Errores propios (los de forma, `400`, `413`, `415` y `503`, son los de
`/api/consignas`; `405` lleva `Allow: POST`):

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 409 | `no_preparado` | El SCD40 no lleva 3 minutos midiendo sin fallos, está caído o aún no tiene aplicada la configuración. No se ha calibrado nada: reintentar más tarde |
| 409 | `no_instalado` | La caja se declaró sin SCD40 (`sensores.scd40.instalado: false` en `/api/composicion`). No se ha calibrado nada |
| 422 | `calibracion_invalida` | Falta `referencia_ppm`, no es un entero, está fuera de 400–2000 o hay un campo desconocido. `detalles` dice cuál |
| 500 | `calibracion_rechazada` | El sensor contestó que no la acepta. Sigue con la calibración que tenía |
| 500 | `error_interno` | El sensor no contestó o su respuesta llegó corrupta: no se sabe si se aplicó. Mirar `fallos` en `/api/estado` y repetir |

```http
HTTP/1.1 409 Conflict
Content-Type: application/json; charset=utf-8
```

```json
{
  "error": {
    "codigo": "no_preparado",
    "mensaje": "El SCD40 tiene que llevar al menos 3 minutos midiendo sin fallos; no se ha calibrado nada",
    "detalles": []
  }
}
```

### `GET /api/calibracion/suelo` y `PUT /api/calibracion/suelo`

Los dos puntos de cada sonda de humedad del suelo, en milivoltios. Solo con la capacidad `suelo`
(firmware 0.36.0). Una sonda capacitiva da más tensión cuanto más seco, y cada una la suya:
`seco_mv` es lo que da al aire (0 %) y `mojado_mv`, lo que da en agua (100 %).

`GET` no pide nada y responde `200` siempre con las dos; `null`, sin calibrar (de fábrica):

```json
{
  "suelo_1": { "seco_mv": 2750, "mojado_mv": 1300 },
  "suelo_2": null
}
```

`PUT` cambia las que vengan y responde lo mismo que `GET`. Pide **siempre** la contraseña de
actualización en `Authorization: Bearer <contraseña>`, haya o no token: una calibración falsa
daría por mojada una tierra seca.

```json
{ "suelo_1": { "seco_mv": 2750, "mojado_mv": 1300 } }
```

- Los dos puntos van juntos, enteros de 300 a 3000, con `seco_mv` al menos 300 mV por encima de
  `mojado_mv`. `null` borra la calibración de esa sonda. Todo o nada: si algo no vale, no cambia
  ninguna.
- Se guarda en la NVS y se usa desde la medida siguiente, sin reiniciar.
- La calibración es de la **sonda**, no del pin: se conserva al cambiarla de pin y al quitarla de
  la composición. Al poner otra sonda hay que volver a calibrar.
- Para tomar los puntos, `sensores.suelo_1.lectura_mv` de `GET /api/estado`: la sonda al aire,
  10 s, leer; la sonda en agua, 10 s, leer. Es lo que hace el asistente de la web.

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 401 | `no_autorizado` | Falta la contraseña o no es la de la estación |
| 403 | `calibracion_protegida` | La estación no tiene contraseña de actualización |
| 409 | `no_instalado` | Se calibra una sonda que la caja no lleva (borrar su calibración sí se puede) |
| 422 | `calibracion_invalida` | Un punto que falta o no vale, un campo o una sonda desconocidos; en `detalles`, cada uno |
| 500 | `error_interno` | No se pudo guardar; sigue la anterior |

### `GET /api/calibracion/agua` y `POST /api/calibracion/agua`

Calibración de las sondas de pH y de conductividad del agua. Solo con la capacidad `ph_ec`
(firmware 0.42.0). La guarda **el circuito de la sonda**, no el ESP32: se conserva al reiniciar y al
llevarlo a otra caja. Al cambiar la sonda de un circuito hay que volver a calibrar.

`GET` no pide nada y responde `200` siempre con las dos; `null`, la placa no la ha encontrado:

```json
{
  "ph": { "puntos": 1, "en_curso": false, "ultima": { "punto": "medio", "resultado": "hecha" } },
  "ec": null
}
```

`puntos` es el `puntos_calibracion` de `/api/estado`. `ultima`, la última calibración pedida desde
que arrancó (`null` si no ha habido), con `resultado` `hecha`, `rechazada` (la sonda no la admitió:
suele ser otra solución) o `sin_respuesta`.

`POST` calibra **un punto**, con la sonda ya en su solución y la lectura quieta. Pide **siempre** la
contraseña de actualización en `Authorization: Bearer <contraseña>`, haya o no token.

```json
{ "sonda": "ph", "punto": "medio", "valor": 7 }
```

| `sonda` | `punto` | `valor` |
|---|---|---|
| `ph` | `medio` | 6,5 a 7,5; sin decirlo, 7. Va **primero**: borra los otros dos |
| `ph` | `bajo` | 1 a 6; sin decirlo, 4 |
| `ph` | `alto` | 8 a 13; sin decirlo, 10. Opcional |
| `ec` | `seco` | No lleva. Con la sonda seca y al aire; va primero |
| `ec` | `patron` | 50 a 150000 µS/cm, obligatorio: el de la botella a 25 °C |
| las dos | `borrar` | No lleva. Olvida todos los puntos |

Responde **`202`** con el mismo documento que `GET` y `en_curso: true`: tarda unos 3 s. Para saber
cómo ha ido, repite el `GET` hasta que `en_curso` sea `false` y mira `ultima`.

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 401 | `no_autorizado` | Falta la contraseña o no es la de la estación |
| 403 | `calibracion_protegida` | La estación no tiene contraseña de actualización |
| 409 | `no_instalado` | La placa no ha encontrado esa sonda |
| 409 | `no_preparado` | La sonda no mide bien, o ya se está calibrando |
| 409 | `falta_punto_medio` | El punto bajo o alto del pH sin haber puesto antes el medio |
| 422 | `calibracion_invalida` | Falta un campo, sobra o no vale; en `detalles`, cada uno |

### `POST /api/pausa` y `DELETE /api/pausa`

Pausa de mantenimiento, para abrir la caja al cosechar o limpiar: durante unos minutos
los atomizadores, el ventilador y el calentador van apagados con `motivo: "pausa"`, y
después la caja vuelve sola a regular. Solo con la capacidad `pausa`. Con
`auth: "token"` las dos piden `Authorization: Bearer <token>`, como las otras
escrituras.

`POST` empieza la pausa o la alarga. El cuerpo lleva solo `duracion_s`, entero de 60 a
1800 (de 1 a 30 minutos):

```http
POST /api/pausa HTTP/1.1
Host: setops-caja1.local
Content-Type: application/json

{ "duracion_s": 600 }
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
```

```json
{ "activa": true, "restante_s": 600 }
```

La pausa queda activa `duracion_s` segundos **desde la petición**. Si ya había una que
iba a durar más, se queda como estaba (pedirla otra vez nunca la acorta) y `restante_s`
dice lo que le queda de verdad. Las salidas se apagan en la siguiente vuelta del bucle
del firmware (milisegundos): el `GET /api/estado` siguiente ya lleva `pausa.activa` y los
actuadores con `motivo: "pausa"`.

`DELETE` la termina, sin cuerpo. Sin pausa en curso responde lo mismo, no es un error:

```http
DELETE /api/pausa HTTP/1.1
Host: setops-caja1.local
```

```json
{ "activa": false, "restante_s": 0 }
```

Qué sigue contando durante la pausa y cómo se retoma el control al terminar, en
«Comportamiento ante fallos (salvaguardas)». No se guarda en NVS: un reinicio la termina.

Errores: `422 pausa_invalida` si `duracion_s` falta, no es un entero, está fuera de
rango o hay otros campos (`detalles` dice cuál; la pausa que hubiera sigue como estaba),
`409 fuera_de_servicio` en `POST` si la caja está fuera de servicio (ya está todo
apagado, y sin límite de tiempo),
`400`, `413` y `415` como en las demás escrituras, `401` sin el token cuando se exige,
`405` con cualquier otro método (`Allow: POST, DELETE`) y `503 ocupado` mientras arranca.

```json
{
  "error": {
    "codigo": "pausa_invalida",
    "mensaje": "La duración no vale; la pausa sigue como estaba",
    "detalles": [{ "campo": "duracion_s", "motivo": "debe estar entre 60 y 1800" }]
  }
}
```

### `GET /api/servicio` y `PUT /api/servicio`

Caja **en servicio** o **fuera de servicio**. Fuera de servicio es para una caja montada
pero sin usar: los atomizadores, el ventilador y el calentador van apagados con
`motivo: "fuera_de_servicio"` y el lazo no decide nada, hasta que alguien la reactive. A
diferencia de la pausa de mantenimiento no tiene final y **se guarda en NVS**: sobrevive
a reinicios, cortes de luz y actualizaciones por WiFi. Los sensores siguen midiendo. De
fábrica, en servicio. Solo con la capacidad `fuera_de_servicio`.

`GET` lo lee, sin token:

```http
GET /api/servicio HTTP/1.1
Host: setops-caja1.local
```

```json
{ "fuera_de_servicio": false }
```

`PUT` lo cambia. El cuerpo lleva solo `fuera_de_servicio`, obligatorio y booleano
(`true` o `false`; ni `1` ni `"true"`). Con `auth: "token"` pide
`Authorization: Bearer <token>`, como las otras escrituras.

```http
PUT /api/servicio HTTP/1.1
Host: setops-caja1.local
Content-Type: application/json

{ "fuera_de_servicio": true }
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
```

```json
{ "fuera_de_servicio": true }
```

Primero se guarda en NVS y solo después se aplica: lo que la caja hace y lo que hará en
el siguiente arranque nunca difieren. Las salidas cambian en la siguiente vuelta del
bucle del firmware (milisegundos): el `GET /api/estado` siguiente ya lleva
`fuera_de_servicio: true` y los actuadores instalados con `motivo: "fuera_de_servicio"`.
Pedir lo que ya hay responde lo mismo, no es un error y no escribe en la NVS. Ponerla
fuera de servicio termina la pausa de mantenimiento y corta la prueba de salida que
hubiera, y mientras dure `POST /api/pausa` responde `409 fuera_de_servicio`. La prueba
de salidas sí se admite (desde el firmware 0.17.0, capacidad `prueba_fuera_de_servicio`):
fuera de servicio es cuando se comprueba el cableado de una caja montada y sin usar. La
prueba enciende solo su salida, con sus mismos límites (segundos, una cada vez, contraseña
de actualización), con el motivo `prueba` en sus tramos encendidos (entre repeticiones
vuelve a `fuera_de_servicio`); las demás siguen con `fuera_de_servicio` y la
caja no deja de estar fuera de servicio. Un firmware anterior responde
`409 fuera_de_servicio` también a `POST /api/prueba`. Reactivarla (`false`) devuelve el control al lazo con las
consignas vigentes; qué sigue contando mientras tanto y cómo se retoma, en
«Comportamiento ante fallos (salvaguardas)».

También se cambia sin la web, en el portal de configuración de la placa (botón **BOOT**
3 s), con la casilla «Dejar la caja fuera de servicio»; allí se aplica en el reinicio
que sigue a guardar.

Errores: `422 servicio_invalido` si `fuera_de_servicio` falta, no es un booleano o hay
otros campos (`detalles` dice cuál), `500 error_interno` si no se pudo guardar en NVS,
`400`, `413` y `415` como en las demás escrituras, `401` sin el token cuando se exige,
`405` con cualquier otro método (`Allow: GET, PUT`) y `503 ocupado` mientras arranca. En
todos los casos la caja sigue como estaba.

```json
{
  "error": {
    "codigo": "servicio_invalido",
    "mensaje": "La petición no vale; la caja sigue como estaba",
    "detalles": [{ "campo": "fuera_de_servicio", "motivo": "debe ser true o false" }]
  }
}
```

### `PUT /api/nombre`

Cambia el **nombre de la estación**, el mismo que se pone en el portal de configuración:
el de `/api/info`, `/api/estado` y mDNS (`setops-<nombre>.local`, instancia y TXT
`nombre`). Solo con la capacidad `nombre`. Con `auth: "token"` pide
`Authorization: Bearer <token>`, como las otras escrituras. No hay `GET`: el nombre se lee
en `/api/info`.

Va en su propia ruta y no en `PUT /api/ajustes` porque no es un ajuste de la
instalación: vive en otra clave de la NVS, no lo usa el lazo de control sino la red, y
cambiarlo obliga a volver a anunciar mDNS, cosa que un cambio de altitud no hace. Así
`/api/ajustes` sigue con la misma forma para quien ya lo usa.

```http
PUT /api/nombre HTTP/1.1
Host: setops-estacion1.local
Content-Type: application/json

{ "nombre": "caja-norte" }
```

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
```

```json
{ "nombre": "caja-norte", "host": "setops-caja-norte.local", "reinicio": false }
```

| Campo | Tipo | Notas |
|---|---|---|
| `nombre` | string | El nombre que queda guardado y anunciado, ya normalizado |
| `host` | string | `setops-<nombre>.local`, el nombre mDNS por el que responde desde ahora |
| `reinicio` | booleano | `true` si mDNS no ha vuelto a arrancar en marcha y la estación se reinicia en 1,5 s para anunciarse con el nombre nuevo (el nombre ya está guardado). Lo normal es `false` |

Reglas, las mismas que el portal: al valor se le quitan los espacios, tabuladores y
saltos de línea de los extremos y se pasan a minúsculas las letras `A`-`Z`; lo que
queda tiene que tener de 1 a 24 caracteres `[a-z0-9-]`, sin guion al principio ni al
final. `" Caja-Norte "` vale y queda `caja-norte`; `caja_1`, `caja 1`, `caña`, `-caja` o
25 caracteres no valen.

Primero se guarda en NVS (y se relee para comprobarlo) y solo después se usa: el nombre
anunciado y el que vuelve tras un reinicio nunca difieren. Luego la estación para mDNS y
lo arranca otra vez con el nombre nuevo, **sin tocar la WiFi** ni reiniciarse: responde
en `setops-<nombre>.local` en un par de segundos y el nombre viejo deja de existir. El
nombre de host que la placa da al DHCP del router solo cambia en el siguiente arranque.
Pedir el nombre que ya tiene responde lo mismo, no es un error y no escribe en la NVS.
La MAC no cambia: la web sigue reconociendo la estación y su histórico.

Errores: `422 nombre_invalido` si `nombre` falta, no es un texto, no cumple las reglas
o hay otros campos (`detalles` dice cuál), `500 error_interno` si no se pudo guardar en
NVS, `400`, `413` y `415` como en las demás escrituras, `401` sin el token cuando se
exige y `405` con cualquier otro método (`Allow: PUT`). En todos los casos la estación
sigue con el nombre que tenía.

```json
{
  "error": {
    "codigo": "nombre_invalido",
    "mensaje": "El nombre no vale; la estación sigue con el que tenía",
    "detalles": [
      {
        "campo": "nombre",
        "motivo": "de 1 a 24 letras minúsculas, números o guiones, sin guion al principio ni al final"
      }
    ]
  }
}
```

### `POST /api/prueba`

Enciende una salida unos segundos, o la hace parpadear, y la apaga sola: para comprobar
el cableado recién hecho (¿obedece el relé?, ¿llega corriente a la carga?) sin flashear
programas de prueba. Solo con la capacidad `prueba`.

**Pide siempre la contraseña de actualización** como `Authorization: Bearer <contraseña>`,
la misma de `POST /api/ota`, anuncie la estación `auth: "token"` o `"ninguna"`. Una
estación sin contraseña de actualización (`ota.habilitado: false`) responde
`403 prueba_desactivada`: hay que ponérsela en el portal. La contraseña se comprueba
antes de mirar el cuerpo.

```http
POST /api/prueba HTTP/1.1
Authorization: Bearer <contraseña de actualización>
Content-Type: application/json

{ "actuador": "ventilador", "duracion_s": 5 }
```

| Campo | Tipo | Notas |
|---|---|---|
| `actuador` | string | Obligatorio: `atomizador_a`, `atomizador_b`, `ventilador`, `calentador` o, con la capacidad `salidas_extra`, el id de una salida añadida de la composición en uso (la del arranque: una recién creada, pendiente del reinicio, aún no) |
| `duracion_s` | entero | Obligatorio. Segundos encendido en cada repetición, según la **función** de la salida: de 1 a 10 lo de `extraccion` (el ventilador), `recirculacion` y `luz`, y de 1 a 5 lo que moja o calienta (`humedad`, `calor`, `rellenado`, `riego`, `secado` y `frio`: los atomizadores, el calentador, las bombas, el deshumidificador y el aparato de frío; y una `luz` declarada `calienta`). La válvula de `co2`, 1 o 2 |
| `repeticiones` | entero | Opcional, de 1 a 3; por defecto 1. Veces que se enciende, con 1 s apagado entre dos (parpadeo). `duracion_s × repeticiones` no puede pasar del máximo del actuador (10 o 5). El deshumidificador y el aparato de frío, solo 1: un compresor no puede parpadear. La válvula de CO₂, también solo 1 |

Cualquier otro campo es un error. «Encender 5 s» es `{"duracion_s": 5}` y «parpadear 3
veces», `{"duracion_s": 1, "repeticiones": 3}` (5 s en total: encendido, apagado,
encendido, apagado, encendido).

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{ "activa": true, "actuador": "ventilador", "restante_s": 5 }
```

Es el grupo `prueba` de `GET /api/estado`. La salida se enciende en la siguiente vuelta
del bucle del firmware (milisegundos) y cada tramo dura lo pedido con esa misma
precisión. Mientras dura la prueba, ese actuador hace lo que diga la prueba —también
apagarse entre repeticiones aunque el lazo lo quisiera encendido— con
`motivo: "prueba"`; al terminar vuelve a decidir el lazo. Si el lazo ya lo tenía
encendido, «encender» no cambia nada a la vista: usa las repeticiones. `actuadores.<id>.salida`
de `GET /api/estado` dice en qué pin está y a qué nivel lo pone el firmware.

Qué limita la prueba y qué salvaguardas siguen mandando, en «Comportamiento ante fallos
(salvaguardas)». No se guarda en NVS: un reinicio la corta.

Errores, en este orden: `405` con cualquier otro método (`Allow: POST`), `503 ocupado`
mientras arranca, `403 prueba_desactivada` sin contraseña de actualización en la
estación, `401 no_autorizado` (con `WWW-Authenticate: Bearer`) si falta o no vale,
`400`, `413` y `415` como en las demás escrituras, `422 prueba_invalida` si un campo
falta, no es del tipo, está fuera de rango o sobra (`detalles` dice cuál), y `409` si la
petición vale pero ahora no se puede:

| `codigo` (409) | Cuándo |
|---|---|
| `prueba_en_curso` | Ya hay una prueba en marcha, de ese actuador o de otro |
| `espera` | Hace menos de 60 s que terminó la última prueba de ese actuador. El mensaje dice cuánto falta |
| `no_instalado` | La caja no lleva ese actuador (`calentador_instalado: false`, o `instalada: false` en `/api/composicion`) |
| `bloqueado` | El actuador está en pausa de seguridad por `tiempo_maximo` o `sin_efecto` (`bloqueo_restante_s` mayor que 0), o el compresor del deshumidificador o del aparato de frío lleva menos de 3 min apagado, o la válvula de CO₂ está dosificando o en la pausa entre dos pulsos |
| `con_niebla` | El deshumidificador, con un atomizador encendido: nunca van a la vez |
| `con_calor` | El aparato de frío, con un calentador encendido: nunca van a la vez |
| `en_pausa` | La caja está en pausa de mantenimiento: hay alguien con ella abierta |
| `fuera_de_servicio` | Solo en firmwares anteriores al 0.17.0 (sin la capacidad `prueba_fuera_de_servicio`): la caja está fuera de servicio (`PUT /api/servicio`) y hay que ponerla en servicio antes |
| `manual` | La salida está en modo manual (`PUT /api/manual`): hay que devolverla a `auto` antes de probarla. Desde el 0.22.0. Lo mismo una luz a mano (`PUT /api/luces`), desde el 0.46.0 |
| `rellenado_bloqueado` | La bomba de rellenado está bloqueada (`rellenado.estado: "bloqueada"`): hay que revisar el depósito y rearmarla (`POST /api/rellenado/rearmar`) antes de probarla |
| `riego_bloqueado` | El riego está bloqueado (`riego.estado: "bloqueado"`): hay que quitar antes el bloqueo (`POST /api/riego/desbloquear`) |
| `bandeja_con_agua` | El riego, con agua en la bandeja (`sensores.bandeja.ok: false`) |
| `co2_bloqueado` | La válvula de CO₂ está bloqueada (`co2.estado: "bloqueado"`): hay que quitar antes el bloqueo (`POST /api/co2/desbloquear`) |
| `co2_alto` | La válvula de CO₂, con 1500 ppm o más en la caja |
| `ventilando` | La válvula de CO₂, mientras se extrae o toca renovar el aire |
| `tope_diario` | El riego o la válvula de CO₂, si la prueba no cabe en lo que queda de `riego.max_dia_s` o de `co2.max_dia_s` |
| `sin_agua` | Un atomizador (cualquier salida de `humedad`) o el riego con el sensor de nivel del depósito sin detectar agua (`sensores.deposito.ok: false`). Para probar su cableado sin agua, desactiva antes `deposito_sensor` en `/api/ajustes` |

En todos los casos no se ha encendido nada.

```json
{
  "error": {
    "codigo": "prueba_invalida",
    "mensaje": "La prueba no vale; no se ha encendido nada",
    "detalles": [{ "campo": "duracion_s", "motivo": "debe estar entre 1 y 5" }]
  }
}
```

### `GET /api/manual` y `PUT /api/manual`

Modo manual de las cuatro salidas de siempre (`atomizador_a`, `atomizador_b`, `ventilador`
y `calentador`): encenderlas o apagarlas a mano, sin límite de tiempo, hasta devolverlas al
lazo. Solo con la capacidad `manual` (desde el 0.22.0). Las salidas añadidas de la
composición no tienen modo manual; las luces, sí, el suyo: [`/api/luces`](#get-apiluces-y-put-apiluces). Qué salvaguardas siguen mandando, en «Modo manual» de
«Comportamiento ante fallos (salvaguardas)».

`GET /api/manual` responde `200` con el modo de cada una, lo mismo que el grupo `manual` de
`GET /api/estado`:

```json
{ "atomizador_a": "auto", "atomizador_b": "auto", "ventilador": "auto", "calentador": "auto" }
```

`PUT /api/manual` cambia las que lleve el cuerpo y deja las demás como estaban:

```http
PUT /api/manual HTTP/1.1
Authorization: Bearer <contraseña de actualización>
Content-Type: application/json

{ "calentador": "encendido" }
```

| Campo | Tipo | Notas |
|---|---|---|
| `atomizador_a`, `atomizador_b`, `ventilador`, `calentador` | string | Opcionales, al menos uno: `auto`, `encendido` o `apagado` |

Responde `200` con el modo de las cuatro, como `GET`. El cambio se aplica en la siguiente
vuelta del lazo (milisegundos). No se guarda en NVS: un reinicio las devuelve todas a
`auto`, y la caja arranca como estuviera (en servicio o fuera de servicio).

**Pide siempre la contraseña de actualización** como `Authorization: Bearer
<contraseña>`, la misma de `POST /api/ota`, anuncie la estación `auth: "token"` o
`"ninguna"`, y también para volver a `auto` o apagar. Se comprueba antes de mirar el
cuerpo. Errores, en este orden: `405` con cualquier otro método (`Allow: GET, PUT`), `503
ocupado` mientras arranca, `403 manual_desactivado` sin contraseña de actualización en la
estación, `401 no_autorizado` (con `WWW-Authenticate: Bearer`) si falta o no vale, `400`,
`413` y `415` como en las demás escrituras, `422 manual_invalido` si el cuerpo va vacío,
trae otro campo o un valor que no es uno de los tres (`detalles` dice cuál), y `409
no_instalado` al pedir `encendido` para el calentador en una caja sin él
(`calentador_instalado: false`). En todos los casos no se ha cambiado nada.

Con una salida en manual, `POST /api/prueba` de esa salida responde `409 manual`: primero
hay que devolverla a `auto`. Se comprueba después de `sin_agua` y `rellenado_bloqueado` y
antes de los demás `409` de la prueba.

### `GET /api/luces` y `PUT /api/luces`

Encender o apagar a mano cualquier luz de la caja el tiempo que haga falta, para revisar el cultivo o
fotografiarlo, y que vuelva sola a su horario. Solo con la capacidad `luces_a_mano` (desde el 0.46.0).
Qué salvaguardas siguen mandando, en «Luz» de «Comportamiento ante fallos (salvaguardas)».

`GET /api/luces` responde `200` con cada luz instalada, lo mismo que el grupo `luces_a_mano` de
`GET /api/estado`; en una caja sin luces, `{}`.

`PUT /api/luces` cambia las que lleve el cuerpo y deja las demás como estaban:

```http
PUT /api/luces HTTP/1.1
Authorization: Bearer <contraseña de actualización>
Content-Type: application/json

{ "luz_fria": { "modo": "encendido", "duracion_s": 900, "brillo_pct": 100 }, "luz_roja": { "modo": "apagado", "duracion_s": 900 } }
```

| Campo | Tipo | Notas |
|---|---|---|
| `<id>` | objeto | El id de una luz instalada de la composición en uso. Al menos una |
| `<id>.modo` | string | Obligatorio: `auto` (vuelve ya a su horario), `encendido` o `apagado` |
| `<id>.duracion_s` | entero | Opcional, de 10 a 72000 (20 h); sin él, 72000. No va con `auto`. Repetir la petición empieza a contar de nuevo |
| `<id>.brillo_pct` | entero | Opcional, de 1 a 100; sin él, 100. Solo con `encendido`; no hace nada en una luz que no se regula por PWM |

Responde `200` con todas las luces, como `GET`. Se aplica en la siguiente vuelta del lazo
(milisegundos), sin rampa. No se guarda en NVS.

**Pide siempre la contraseña de actualización**, como `PUT /api/manual` y con los mismos errores en el
mismo orden: `405` (`Allow: GET, PUT`), `503 ocupado`, `403 manual_desactivado`, `401 no_autorizado`,
`400`, `413`, `415` y `422 luces_invalidas` si el cuerpo va vacío, nombra algo que no es una luz
instalada, o un campo falta, sobra o está fuera de rango (`detalles` dice cuál). Todo o nada: si algo no
vale, no cambia ninguna.

### `PUT /api/clave`

Cambia o quita la **contraseña de actualización** de la estación, la de `POST /api/ota`,
`POST /api/prueba`, `PUT /api/manual`, la polaridad y la composición y, con la casilla del
portal, el token de las escrituras, sin tocar la placa: es lo que hace falta para entregar
una caja a otra persona. Solo con la capacidad `cambiar_clave` (desde el 0.30.0).

```http
PUT /api/clave HTTP/1.1
Authorization: Bearer <contraseña de actualización actual>
Content-Type: application/json

{ "nueva": "otra-clave-9876" }
```

| Campo | Tipo | Notas |
|---|---|---|
| `nueva` | string o `null` | Obligatorio. La contraseña nueva, con las reglas del portal (de 8 a 64 caracteres ASCII imprimibles, sin espacios ni tildes), o `null` para **quitarla** |

Responde `200` con lo que queda, nunca con la contraseña:

```json
{ "clave": true, "auth": "ninguna", "ota": { "habilitado": true } }
```

| Campo | Tipo | Significado |
|---|---|---|
| `clave` | booleano | Si la estación tiene contraseña de actualización después del cambio |
| `auth` | string | Lo mismo que `auth` de `/api/info`: `token` o `ninguna` |
| `ota.habilitado` | booleano | Lo mismo que `ota.habilitado` de `/api/info` |

- **Pide siempre la contraseña actual** como `Authorization: Bearer`, comparada en tiempo
  constante como en `POST /api/ota` y antes de mirar el cuerpo, anuncie la estación `auth:
  "token"` o `"ninguna"`. Sin contraseña en la estación no hay nada que cambiar por aquí
  (`403 clave_desactivada`): ponerla la primera vez, o volver a ponerla tras quitarla, es
  cosa del portal de configuración (o de `OTA_CLAVE` en `secrets.h` en una placa nueva).
- **Cambiarla**: la nueva vale desde la siguiente petición, en todo lo que pide la
  contraseña, y la anterior deja de valer. Si el token de las escrituras estaba activado
  (`auth: "token"`), el token pasa a ser la nueva. No reinicia ni toca lo que esté en marcha.
  Pedir la que ya tiene responde `200` sin escribir nada.
- **Quitarla** (`"nueva": null`): la actualización por WiFi queda desactivada
  (`ota.habilitado: false`), la protección de las escrituras se apaga (`auth: "ninguna"`,
  también en el TXT de mDNS, y la casilla del portal queda desmarcada) y la prueba de
  salidas, el modo manual y los cambios de polaridad y de composición dejan de admitirse
  (`403`), como al quitarla en el portal. Como sin contraseña ya no habría cómo devolver una
  salida a `auto`, **lo que estuviera encendido o apagado a mano vuelve al lazo** y la
  prueba en curso se corta. **No vuelve sola**: la estación guarda en la NVS una marca de
  «quitada a propósito» (clave `ota_quitada`), y con ella un binario compilado con
  `OTA_CLAVE` en `secrets.h` no la reinstala al arrancar. La marca se borra cuando el portal
  guarda otra contraseña. Un firmware anterior al 0.30.0 no conoce la marca: si se vuelve a
  uno compilado con `OTA_CLAVE`, la reinstala.
- Se guarda en la NVS antes de aplicarse: si la escritura falla, `500 error_interno` y
  sigue valiendo la que había. La contraseña no sale en ninguna respuesta ni por el puerto
  serie (el serie solo dice que se ha cambiado o quitado).
- **Los intentos fallidos se frenan**: tras 5 seguidos con la contraseña mala o sin ella,
  la ruta responde `429 demasiados_intentos` durante 60 s, con `Retry-After` en segundos, **también a quien
  traiga la buena** (no se compara nada mientras dura), y después admite otra tanda. Acertar
  pone la cuenta a cero. La cuenta va en RAM y es solo de esta ruta: las demás que piden la
  contraseña no se frenan. Quien esté en la LAN puede así retrasar un cambio de contraseña,
  pero no impedir que la caja regule ni que se actualice.

Errores, en este orden: `405` con cualquier otro método (`Allow: PUT`), `503 ocupado`
mientras arranca, `403 clave_desactivada` sin contraseña en la estación, `429
demasiados_intentos` con el freno puesto, `401 no_autorizado` (con `WWW-Authenticate:
Bearer`) si falta la actual o no vale, `400`, `413` y `415` como en las demás escrituras,
`422 clave_invalida` si falta `nueva`, no es un texto ni `null`, no cumple las reglas o el
cuerpo trae otro campo (`detalles` dice cuál; el motivo no repite el valor) y `500
error_interno` si no se pudo guardar. En todos los casos no se ha cambiado nada.

Sin TLS, la contraseña actual y la nueva viajan en claro por la LAN, como en el portal.

### `POST /api/ota`

Actualiza el firmware sin cable. La estación **recibe** el binario; nunca abre ella una
conexión para descargarlo (las estaciones viven en una red que no puede iniciar
conexiones hacia fuera). Lo normal es usar `firmware/tools/ota.sh`, que hace esta
petición.

Pide autenticación siempre, como `POST /api/prueba` y el cambio de `salidas_activas_bajo`
en `PUT /api/ajustes`. La contraseña (de 8 a 64 caracteres ASCII sin
espacios) se fija en el portal de configuración o con `OTA_CLAVE` en `secrets.h` (ver
`firmware/README.md`), se cambia o se quita también con `PUT /api/clave` y se envía como
`Authorization: Bearer`. **Sin contraseña
configurada la ruta está desactivada** y responde `403`. Sin TLS viaja en claro por la
LAN, como todo lo demás.

```http
POST /api/ota HTTP/1.1
Host: setops-caja1.local
Authorization: Bearer <contraseña>
Content-Type: application/octet-stream
Content-Length: 1134688
X-MD5: 529b3a30be200f71739d9803af33e57a
Expect: 100-continue

<firmware.bin tal cual>
```

| Cabecera | Obligatoria | Notas |
|---|---|---|
| `Authorization` | sí | `Bearer <contraseña>`. Se compara en tiempo constante |
| `Content-Type` | sí | `application/octet-stream`. No se admite `multipart/form-data` |
| `Content-Length` | sí | Tamaño exacto del firmware. No puede pasar del tamaño de la partición libre (1 966 080 bytes) |
| `X-MD5` | sí | MD5 del firmware, 32 dígitos hexadecimales |
| `Expect` | recomendada | `100-continue`. La estación no responde `100`, pero el cliente espera un momento antes de mandar el cuerpo y así recibe limpio un rechazo |

Respuesta `200`, cuando el firmware está escrito y comprobado. La estación se reinicia
`reinicio_s` segundos después de responder (hoy, `2`; antes del 0.21.1 decía `2` pero se
reiniciaba a los 1,5 s):

```json
{
  "ok": true,
  "bytes": 1134688,
  "md5": "529b3a30be200f71739d9803af33e57a",
  "reinicio_s": 2
}
```

Qué hace la estación, en orden:

1. **Comprueba las cabeceras antes de leer el cuerpo.** Si algo no vale (método,
   contraseña, tipo, tamaño, MD5) responde el error y **cierra la conexión sin leer el
   firmware**: no se toca nada y el lazo de control ni se entera. Un cliente que no
   mande `Expect: 100-continue` puede ver la conexión cortada en vez del error.
2. **Apaga todos los actuadores** y empieza a escribir en la partición de aplicación
   que no está en uso. Mientras llega el firmware (unos 15–30 s) el lazo de control
   está parado, con todo apagado; `/api/estado` no responde.
3. Al terminar comprueba el tamaño, el MD5 y que la imagen es un firmware válido para
   la placa. Solo entonces la marca para el siguiente arranque, responde `200` y se
   reinicia.
4. **Si la subida se corta o falla** (conexión caída, 5 s sin recibir datos, más de
   3 minutos en total, MD5 que no coincide, imagen que no vale), descarta lo recibido
   y **sigue con el firmware de siempre, sin reiniciar**: el lazo vuelve a decidir en
   el ciclo siguiente.
5. **Vuelta atrás**: el firmware nuevo arranca a prueba (`ota.confirmado: false`) y se
   confirma cuando el bucle principal lleva 60 s funcionando. Si antes se cuelga, entra
   en pánico o se reinicia por lo que sea, el cargador de arranque vuelve solo al
   firmware anterior. Mientras está a prueba no se admite otra actualización (`503`).

Errores propios de esta ruta (la forma es la común, ver más abajo):

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 400 | `cabecera_invalida` | Falta `Content-Length` o `X-MD5`, o no valen; o el cuerpo no mide lo que decía `Content-Length`. `detalles[].campo` es el nombre de la cabecera |
| 401 | `no_autorizado` | Falta `Authorization: Bearer` o la contraseña no es correcta. Lleva `WWW-Authenticate: Bearer` |
| 403 | `ota_desactivado` | La estación no tiene contraseña de actualización |
| 405 | `metodo_no_permitido` | Cualquier método que no sea `POST` |
| 413 | `cuerpo_demasiado_grande` | El firmware no cabe en la partición libre |
| 415 | `tipo_no_soportado` | `Content-Type` distinto de `application/octet-stream` |
| 422 | `firmware_invalido` | El archivo no es un firmware de ESP32, el MD5 no coincide o la imagen no pasa la validación. Sigue en uso el anterior |
| 500 | `error_interno` | Fallo al escribir en la flash, o la placa no tiene partición libre para actualizar. Sigue en uso el anterior |
| 503 | `ocupado` | El firmware en marcha aún está a prueba, o la estación ya se está reiniciando con uno nuevo |

## Errores

Todas las respuestas de error tienen la misma forma:

```json
{
  "error": {
    "codigo": "metodo_no_permitido",
    "mensaje": "Esta ruta solo admite GET y PUT",
    "detalles": []
  }
}
```

`codigo` es estable y es lo que debe mirar la web; `mensaje` es texto para mostrar y
puede cambiar; `detalles` es una lista (puede ir vacía) de `{ "campo", "motivo" }`.

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 400 | `json_invalido` | El cuerpo no es JSON o no es un objeto |
| 401 | `no_autorizado` | Falta `Authorization: Bearer` o no vale: en `POST /api/ota`, en `POST /api/prueba`, en `PUT /api/manual`, en `PUT /api/luces`, en `PUT /api/clave`, en `POST /api/riego/desbloquear`, en `POST /api/co2/desbloquear`, al cambiar `salidas_activas_bajo` en `PUT /api/ajustes` y al cambiar algo en `PUT /api/composicion` siempre, y en las demás escrituras si la estación anuncia `auth: "token"`. Lleva `WWW-Authenticate: Bearer` |
| 404 | `no_encontrado` | Ruta que no existe |
| 405 | `metodo_no_permitido` | Método no admitido en esa ruta. Lleva cabecera `Allow` |
| 413 | `cuerpo_demasiado_grande` | Cuerpo de más de 4 KiB (de 2 KiB hasta el 0.51.0) |
| 403 | `prueba_desactivada` | `POST /api/prueba` en una estación sin contraseña de actualización |
| 403 | `polaridad_protegida` | `PUT /api/ajustes` que cambia `salidas_activas_bajo` en una estación sin contraseña de actualización |
| 403 | `composicion_protegida` | `PUT /api/composicion` que cambia algo en una estación sin contraseña de actualización |
| 403 | `manual_desactivado` | `PUT /api/manual` o `PUT /api/luces` en una estación sin contraseña de actualización |
| 403 | `clave_desactivada` | `PUT /api/clave` en una estación sin contraseña de actualización: no hay nada que cambiar |
| 403 | `riego_protegido` | `POST /api/riego/desbloquear` en una estación sin contraseña de actualización |
| 403 | `co2_protegido` | `POST /api/co2/desbloquear` en una estación sin contraseña de actualización |
| 403 | `calibracion_protegida` | `PUT /api/calibracion/suelo` o `POST /api/calibracion/agua` en una estación sin contraseña de actualización |
| 409 | `no_preparado` | `POST /api/calibracion/co2` con el SCD40 sin 3 minutos midiendo sin fallos, o `POST /api/calibracion/agua` con la sonda en fallo o calibrándose ya |
| 409 | `falta_punto_medio` | `POST /api/calibracion/agua` con el punto bajo o alto del pH antes que el medio |
| 409 | `prueba_en_curso`, `espera`, `no_instalado`, `bloqueado`, `en_pausa`, `sin_agua`, `rellenado_bloqueado`, `riego_bloqueado`, `bandeja_con_agua`, `tope_diario`, `con_niebla`, `con_calor`, `co2_bloqueado`, `co2_alto`, `ventilando`, `manual` | `POST /api/prueba` que ahora no se puede hacer (ver su apartado) |
| 409 | `no_instalado` | `PUT /api/manual` que enciende el calentador en una caja sin él |
| 409 | `sin_rellenado` | `POST /api/rellenado/rearmar` sin bomba de rellenado montada |
| 409 | `sin_riego` | `POST /api/riego/desbloquear` sin riego montado |
| 409 | `sin_co2` | `POST /api/co2/desbloquear` sin válvula de CO₂ montada |
| 409 | `fuera_de_servicio` | `POST /api/pausa` con la caja fuera de servicio (y `POST /api/prueba` en un firmware anterior al 0.17.0) |
| 415 | `tipo_no_soportado` | `PUT` o `POST` sin `Content-Type: application/json` |
| 422 | `consigna_invalida` | JSON válido pero con campos desconocidos, de tipo incorrecto o fuera de rango |
| 422 | `ajuste_invalido` | Lo mismo en `PUT /api/ajustes` |
| 422 | `composicion_invalida` | Lo mismo en `PUT /api/composicion`, y además: un pin reservado, de solo entrada (salvo para una sonda de humedad del suelo), que no existe o repetido; una sonda de humedad del suelo fuera del ADC1; un id de salida nueva que no vale; una función que el firmware no conoce; más de una salida de `rellenado`, o una nueva sin el flotador activado; más de una de `riego`, de `secado`, de `frio` o de `co2`; una de `co2` sin extracción instalada; un `aparato` que no es `compresor` ni `otro`, o en una salida que no es de `frio`; quitar o cambiar la función de una de las cuatro de siempre; más de 10 salidas o de 4 con PWM |
| 422 | `hora_invalida` | Lo mismo en `PUT /api/hora`, y además un `epoch_s` anterior a 2026 o un `cambio` que no es posterior |
| 422 | `funcion_invalida` | Lo mismo en `PUT /api/funciones`, y además un tramo de luz de 0 min o de más de 20 h, una recirculación que no cabe en su periodo o pasa del máximo del ventilador, un riego fuera de sus topes, por horario sin horas o con dos más juntas que su pausa, un ciclo con el día y la noche a la misma hora o unas consignas de noche (`ciclo.noche`) que no valen |
| 422 | `rearme_invalido` | `POST /api/rellenado/rearmar` con algún campo en el cuerpo |
| 422 | `desbloqueo_invalido` | `POST /api/riego/desbloquear` o `POST /api/co2/desbloquear` con algún campo en el cuerpo |
| 422 | `calibracion_invalida` | Lo mismo en `POST /api/calibracion/co2`, `PUT /api/calibracion/suelo` y `POST /api/calibracion/agua` |
| 422 | `pausa_invalida` | Lo mismo en `POST /api/pausa` |
| 422 | `servicio_invalido` | Lo mismo en `PUT /api/servicio` |
| 422 | `nombre_invalido` | Lo mismo en `PUT /api/nombre` |
| 422 | `prueba_invalida` | Lo mismo en `POST /api/prueba` |
| 422 | `manual_invalido` | Lo mismo en `PUT /api/manual` |
| 422 | `luces_invalidas` | Lo mismo en `PUT /api/luces` |
| 422 | `clave_invalida` | `PUT /api/clave` sin `nueva`, con otro campo o con una contraseña nueva que no cumple las reglas |
| 429 | `demasiados_intentos` | `PUT /api/clave` tras 5 intentos seguidos con la contraseña mala: no se admite otro durante 60 s. Lleva `Retry-After` |
| 422 | `historial_invalido` | `GET /api/historial` con `desde_s` o `limite` que no son enteros válidos |
| 500 | `calibracion_rechazada` | El SCD40 no aceptó la recalibración |
| 500 | `error_interno` | Fallo al guardar en NVS u otro error del firmware. Las consignas (o los ajustes, el servicio, el nombre, los parámetros de las funciones o el bloqueo de la bomba) anteriores siguen en uso. Con la capacidad `nvs`, si fue la NVS, `detalles` lleva `{"campo": "nvs", "motivo": "<código del ESP-IDF>"}` (p. ej. `ESP_ERR_NVS_NOT_ENOUGH_SPACE` si está llena, `ESP_FAIL` o `ESP_ERR_FLASH_OP_FAIL` si la flash no acepta la escritura, lo típico de una alimentación floja) |
| 503 | `ocupado` | La estación está arrancando o atendiendo otra petición; reintentar en unos segundos |

`POST /api/ota` añade los suyos (`cabecera_invalida`, `ota_desactivado`,
`firmware_invalido`): están en su apartado.

Un sensor caído **no** es un error HTTP: `/api/estado` responde `200` y lo cuenta en
`fallos`.

## Autenticación

De fábrica la API no pide nada para leer ni para cambiar consignas: cualquiera en la LAN
puede hacerlo. Es aceptable porque los tiempos máximos tienen tope en el firmware y no
hay forma de saltarse las salvaguardas desde la API. Las excepciones son `POST /api/ota`,
que cambia el firmware entero, `POST /api/prueba`, que enciende una salida sin mirar
los sensores, y cambiar `salidas_activas_bajo` en `PUT /api/ajustes`: las tres piden
siempre la contraseña de actualización (ver sus apartados). También la piden siempre
`PUT /api/manual`, los cambios de `PUT /api/composicion`, `POST /api/riego/desbloquear`, `POST /api/co2/desbloquear` y `PUT /api/clave`, que es la que
cambia o quita esa contraseña.

### Token opcional de las escrituras

Quien quiera que tampoco se puedan cambiar las consignas sin permiso lo activa en el
portal de configuración de la estación (botón **BOOT** 3 s), con la casilla «Pedir esta
contraseña también para cambiar consignas, ajustes, calibrar el CO₂, pausar la caja,
ponerla fuera de servicio y renombrarla desde la web».
Apagado de fábrica.

- **El token es la contraseña de actualización**, la misma de `POST /api/ota`: un solo
  secreto por estación, guardado una vez en NVS y comparado con la misma función en
  tiempo constante. No hay un segundo secreto que poner, recordar y rotar. Sin
  contraseña de actualización la casilla no se puede marcar (no habría qué pedir), y al
  quitar la contraseña se apaga la protección. Cambiar la contraseña en el portal o con
  `PUT /api/clave` cambia el token.
- Con el token activo, `PUT /api/consignas`, `PUT /api/ajustes`, `PUT /api/servicio`,
  `PUT /api/nombre`, `PUT /api/hora`, `PUT /api/funciones`, `POST /api/calibracion/co2`,
  `POST /api/rellenado/rearmar` y `POST` y `DELETE /api/pausa` piden
  `Authorization: Bearer <token>`. Sin la cabecera, con
  otro esquema o con un token que no vale, la estación responde `401 no_autorizado` con
  `WWW-Authenticate: Bearer` **antes de mirar el cuerpo** y no cambia nada:

  ```http
  HTTP/1.1 401 Unauthorized
  Content-Type: application/json; charset=utf-8
  WWW-Authenticate: Bearer
  ```

  ```json
  {
    "error": {
      "codigo": "no_autorizado",
      "mensaje": "Falta el token de la estación o no es correcto; no se ha cambiado nada",
      "detalles": []
    }
  }
  ```

- **Los `GET` siguen abiertos**: `/api/info`, `/api/estado`, `/api/historial`,
  `/api/registro`, `/api/placa`, `/api/consignas`, `/api/ajustes`, `/api/servicio`,
  `/api/composicion`, `/api/hora` y `/api/funciones` no piden token, con él activo o no. Un método equivocado (`405`) o una
  ruta que no existe (`404`) tampoco.
- `/api/info` y el TXT de mDNS anuncian `auth: "token"` (si no, `"ninguna"`), para que
  la web sepa que tiene que pedirlo. La versión `api` no cambia: sin token activo todo
  funciona como antes, y un cliente que no lo conoce solo deja de poder escribir en las
  estaciones que lo activan.
- El token **no aparece en ninguna respuesta** (ni en `/api/info`, ni en los errores, ni
  en mDNS) ni se escribe por el puerto serie: el arranque solo dice si las escrituras lo
  piden.
- La web lo guarda en su SQLite (columna `token` de `estaciones`, en claro: tiene que
  poder mandarlo), lo pide en el panel de la estación que anuncia `auth: "token"` y lo
  manda solo en las escrituras. Como es la contraseña de actualización, quien pueda leer
  la base de datos de la web puede también actualizar el firmware de esa estación:
  protege el archivo como protegerías la contraseña. La subida de firmware desde el
  panel sigue pidiéndola en cada envío.

**Sin TLS el token viaja en claro por la LAN** en cada escritura (y por la red del portal
al fijarlo): protege de cambios accidentales o de otro equipo de la red, no de alguien
que esté escuchando el tráfico.
