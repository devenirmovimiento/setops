# Firmware de la estación

PlatformIO + framework Arduino para un ESP32 DevKit de 38 pines (`esp32dev`). Lee el
SHT45 y el SCD40 por I²C, controla atomizadores, ventilador y calentador, guarda las
consignas en NVS, se anuncia por mDNS y sirve la API HTTP de [docs/api.md](../docs/api.md). Cableado y pines: [docs/hardware.md](../docs/hardware.md).

> **Estado (0.27.0)**: el lazo de control está en marcha y no necesita ni la web ni la
> WiFi; tiene salvaguarda de actuador sin efecto, ajustes y calibración del CO₂ por API,
> pausa de mantenimiento, modo fuera de servicio, nebulización por ráfagas con reposo, ciclo día y noche de las consignas en la placa, sensor opcional de nivel del depósito, riego opcional por humedad del suelo o por horario, deshumidificador opcional, aparato de frío opcional, válvula opcional de CO₂ para plantas, sonda opcional de temperatura del sustrato sensor opcional de luz BH1750, segundo sensor opcional de temperatura y humedad para contrastar el principal, hasta dos sondas opcionales de humedad del suelo y sondas opcionales de pH y de conductividad del agua (solo informativos), prueba de salidas para comprobar el cableado, historial de las últimas 24 h en memoria, registro de los últimos arranques en la NVS, ficha de la placa (`GET /api/placa`, con las caídas de la WiFi, los fallos de cada sensor por tipo y las recuperaciones del bus I²C), corrección de calibración del SHT45, token opcional para las escrituras y actualización por WiFi. Se ha flasheado en una placa real,
> todavía sin sensores ni actuadores cableados: la lectura de los sensores y el control
> de las cargas no están probados con hardware.
>
> **Si la placa lleva un firmware anterior al 0.3.0, hay que flashearla una vez más por
> USB**: ha cambiado la tabla de particiones (ver «Actualizar por WiFi»). No pierde la
> WiFi ni las consignas.

## Requisitos

- [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/) (`pio`).
  La primera compilación descarga la cadena de herramientas del ESP32 y ArduinoJson.
- Cable USB de datos. La placa lleva un CP2102: en Linux aparece como `/dev/ttyUSB0`
  (tu usuario debe estar en el grupo `dialout`); en Windows y macOS hace falta el
  controlador de Silicon Labs.

### Versiones fijadas

| Qué | Versión | Dónde se fija |
|---|---|---|
| Plataforma `platformio/espressif32` | **9.0.0** (exacta) | `platformio.ini`, `[env:esp32dev]` |
| Núcleo Arduino para ESP32 | **4.0.0**, sobre ESP-IDF 6.1.1 | Lo trae la plataforma |
| ArduinoJson | **7.4.x** (`~7.4.3`) | `platformio.ini` y `lib/setops_core/library.json` |
| OneWire (`paulstoffregen/OneWire`) | **2.3.8** (exacta) | `platformio.ini`, `[env:esp32dev]` |
| DallasTemperature (`milesburton/DallasTemperature`) | **4.0.6** (exacta) | `platformio.ini`, `[env:esp32dev]` |

OneWire y DallasTemperature son para la sonda del sustrato (DS18B20) y solo se enlazan en
la placa: los tests nativos no las usan. La primera compilación las descarga del registro
de PlatformIO.

La plataforma no flota porque el firmware depende de la API de ESP-IDF (p. ej. la del
perro guardián en `src/main.cpp`), que cambia entre versiones mayores. Para actualizar:

1. Cambia el número en `platformio.ini`; en ArduinoJson, también en
   `lib/setops_core/library.json`.
2. `pio run -e esp32dev` (descarga lo nuevo) sin errores ni avisos nuevos, y
   `pio test -e native`.
3. `pio pkg list -e esp32dev` dice lo que ha quedado instalado. Actualiza esta tabla con
   ello; las versiones del núcleo y de ESP-IDF están en el `versions.txt` del paquete
   `framework-arduinoespressif32-esp32-libs` (en `~/.platformio/packages/`).
4. Antes de actualizar las cajas, pruébalo en una placa: compilar no demuestra que el
   perro guardián, la WiFi, los sensores o la actualización por WiFi sigan funcionando.

## Compilar, flashear y probar

Desde `firmware/`:

```sh
pio run -e esp32dev              # compila
pio run -e esp32dev -t upload    # compila y flashea por USB
pio device monitor               # puerto serie a 115200 baudios
pio test -e native               # tests de la lógica, en el PC y sin placa
```

Si la subida se queda en `Connecting...`, mantén pulsado **BOOT** hasta que empiece a
escribir. Para elegir el puerto a mano: `pio run -e esp32dev -t upload --upload-port /dev/ttyUSB0`.

Al arrancar, el puerto serie dice el nombre de la estación, su MAC y, cuando se
conecta, su IP:

```
[setops] Firmware 0.27.0
[setops] Estación «b2c3», MAC 24:6F:28:A1:B2:C3
[red] Conectada: http://192.168.1.57/api/info (setops-b2c3.local)
```

### Pila

`loop()` y las peticiones HTTP van en la misma tarea, con 16 KB de pila (`SET_LOOP_TASK_STACK_SIZE` en
`src/main.cpp`; Arduino trae 8). Al compilar, `tools/pila_firmware.py` falla si una función nuestra reserva
más de 5120 bytes, o `setops::atender()`, que la pagan todas las peticiones, más de 2048. Si falla:
una `Instantanea` ocupa más de 2 KB, así que la función que la lleve va con `SIN_INCRUSTAR` (`api.cpp`) para
que el compilador no la meta dentro de `atender()`. Los tests nativos no detectan un desbordamiento: el
0.46.0 los pasaba y la placa se reiniciaba con la primera consulta.

### Tamaño del firmware

Toda compilación para la placa termina diciendo cuánto ocupa el binario y de cuánto es su
partición de aplicación (`tools/tamano_firmware.py`):

```
firmware: 1318512 bytes de 1966080 (67,1 %)
```

La partición se lee de la tabla en uso (`board_build.partitions`); con OTA hay dos y cuenta
la menor. Pasado el **80 %** la compilación avisa; pasado el **90 %** falla, también en el CI
y antes de `-t upload`. El 10 % que queda es el margen para arreglar y actualizar por WiFi
una caja ya instalada sin descubrir ese día que el firmware no cabe.

El 0.33.0 ocupa **1 318 512 bytes (67,1 %)**: quedan 254 352 hasta el aviso y 450 960 hasta
el fallo. El tamaño de cada versión se anota en [CHANGELOG.md](../CHANGELOG.md).

Al acercarse al límite:

1. Mirar qué ha crecido. Compara con el tamaño anotado en las versiones anteriores y lista
   los símbolos mayores con el `nm` de la cadena de herramientas:
   `~/.platformio/packages/toolchain-xtensa-esp-elf/bin/xtensa-esp32-elf-nm -CS --size-sort .pio/build/esp32dev/firmware.elf`.
2. Recortar lo propio: textos repetidos o largos (páginas del portal en `src/servidor.cpp`,
   mensajes de error y diagnóstico de `lib/setops_core`), código de serialización JSON
   duplicado y ayudas que ya no use nadie.
3. Recortar dependencias: una biblioteca nueva para un sensor puede pesar más que un lector
   propio de las pocas tramas que hacen falta.
4. Solo si no basta, cambiar la tabla de particiones. **No se puede hacer por WiFi**: cada
   caja necesita un flasheo por USB. Con 4 MB de flash y dos aplicaciones para OTA queda
   poco que ganar: quitando `spiffs` y `coredump`, unos 64 KiB por aplicación sobre
   `min_spiffs.csv`.

No se arregla subiendo el porcentaje de `tools/tamano_firmware.py`.

### Desde una versión publicada

Cada versión del firmware (etiqueta `firmware-vX.Y.Z`) tiene una GitHub Release con estos
archivos; cómo se publica, en [docs/publicar.md](../docs/publicar.md):

| Archivo | Para qué | Se escribe en |
|---|---|---|
| `setops-firmware-X.Y.Z.bin` | Actualizar una placa que ya lleva setops 0.3.0 o posterior: por WiFi con `tools/ota.sh`, o por USB | `0x10000` |
| `setops-firmware-X.Y.Z-completo.bin` | Flashear una placa nueva o recuperar una que no arranca | `0x0` |
| `LICENSE` | La licencia de setops (MIT) | — |
| `AVISOS-DE-TERCEROS.txt` | Qué software de terceros lleva el binario (núcleo Arduino-ESP32, ESP-IDF, ArduinoJson…), sus licencias y cómo volver a enlazarlo con otro núcleo | — |
| `fuente-arduino-esp32-<versión>.tar.gz` | La fuente del núcleo Arduino-ESP32 con la que se compiló: lo pide su licencia LGPL-2.1, porque va enlazado de forma estática | — |
| `SHA256SUMS` | Comprobar que la descarga está entera | — |

```sh
gh release download firmware-v0.3.0 -R devenirmovimiento/setops   # o desde la web de GitHub
sha256sum -c SHA256SUMS                                              # shasum -a 256 -c en macOS
```

**Placa nueva**, con la imagen completa (borra lo que haya en la flash, también la WiFi y
las consignas guardadas). Sin PlatformIO ni descargas, desde el navegador, con el
**[instalador web](https://devenirmovimiento.github.io/setops/instalar/)** (`docs/instalar/`, ESP Web Tools): en Chrome o Edge de
escritorio, «Conectar e instalar» escribe la imagen completa de la última versión publicada y
la página explica los requisitos, qué hacer si no conecta y el portal de después. Con esptool:

```sh
pio pkg exec -p platformio/tool-esptool -- esptool --chip esp32 --port /dev/ttyUSB0 \
  write-flash 0x0 setops-firmware-0.3.0-completo.bin
```

Sin PlatformIO vale el `esptool` de pip (`pipx install esptool`) o el
[flasheador web de Espressif](https://espressif.github.io/esptool-js/), con desplazamiento
`0x0`. Después, configura la WiFi con el portal.

**Placa que ya lleva setops 0.3.0 o posterior**: sube solo la aplicación, que conserva la
WiFi, el nombre y las consignas: por WiFi con `tools/ota.sh <estación>
setops-firmware-X.Y.Z.bin`, o por USB con `esptool --chip esp32 write-flash 0x10000
setops-firmware-X.Y.Z.bin`. Una placa con un firmware anterior al 0.3.0 necesita la
imagen completa o `pio run -t upload` (ver «Una vez: el último flasheo por USB»).

### Imagen completa

`tools/imagen-completa.sh [salida.bin]` compila y junta en un archivo lo que
`pio run -t upload` escribe por separado. Toma los desplazamientos y las rutas de
`pio project metadata` y los combina con el `esptool merge-bin` de PlatformIO, con los
parámetros de flash de la subida (`dio`, 40 MHz, 4 MB). `scripts/publicar.sh` usa este
mismo script. Con el firmware 0.3.0 queda así:

| Desplazamiento | Pieza | Tamaño |
|---|---|---|
| `0x0000` | Relleno (`0xFF`) | 4 KiB |
| `0x1000` | Cargador (`bootloader.bin`) | 23 584 bytes |
| `0x8000` | Tabla de particiones (`partitions.bin`, `min_spiffs.csv`) | 3 072 bytes |
| `0x9000` | Relleno (`0xFF`) donde va la **NVS**: por eso borra la WiFi y las consignas | 20 KiB |
| `0xe000` | `boot_app0.bin` (otadata: arranca en `app0`) | 8 192 bytes |
| `0x10000` | Aplicación (`firmware.bin`) | 1 136 128 bytes |
| | **Total** (`firmware-completo.bin`) | **1 201 664 bytes** |

El tamaño de la aplicación, y por tanto el total, cambia con cada versión; los
desplazamientos solo si cambia la tabla de particiones.

## Configurar la WiFi

Hay dos formas. Lo que se guarda en el portal tiene prioridad sobre `secrets.h`.

### Con el portal (lo normal)

1. Enchufa la estación. Si no tiene WiFi configurada, o lleva **un minuto** sin
   conseguir conectarse, crea una red WiFi llamada `setops-<nombre>` (de fábrica,
   `setops-` y los 4 últimos dígitos de su MAC, p. ej. `setops-b2c3`).
2. Conéctate a esa red con el móvil o el portátil. Debería abrirse sola la página de
   configuración; si no, abre `http://192.168.4.1/`.
3. Rellena la red WiFi y su contraseña, el **nombre de la estación** (de 1 a 24
   caracteres `a-z`, `0-9` o guion; p. ej. `caja1`) y marca si esa caja lleva el
   calentador (también se cambia sin reiniciar con `PUT /api/ajustes`, ver
   [docs/api.md](../docs/api.md)). Las casillas «Salidas que se activan a nivel bajo»
   van sin marcar salvo que esa salida lleve un módulo de relé que cierra con la entrada
   a masa (ver [docs/hardware.md](../docs/hardware.md), «Relés en vez de MOSFET, y su
   polaridad»). Si quieres poder actualizar el firmware sin cable, escribe también la
   **contraseña de actualización** (ver «Actualizar por WiFi»), y marca la casilla de
   debajo si quieres que esa contraseña se pida también para cambiar consignas y ajustes
   (ver «Proteger los cambios con la contraseña»). Pulsa «Guardar y reiniciar».
4. La estación se reinicia, se conecta y responde en `http://setops-<nombre>.local/api/info`.

Para **cambiar** la WiFi o el nombre más adelante, mantén pulsado el botón **BOOT**
3 segundos: el portal se abre durante 5 minutos aunque la estación esté conectada.
Desde el firmware 0.11.0 el nombre también se cambia desde la web, en el panel de la
estación (`PUT /api/nombre` en [docs/api.md](../docs/api.md)): se guarda en la NVS con
las mismas reglas que el portal y la estación vuelve a anunciarse por mDNS con el nombre
nuevo sin reiniciarse ni perder la WiFi.

Mientras el portal está abierto la estación sigue midiendo y reintenta la red guardada
cada 30 s (cada 2 min si hay alguien conectado al portal); en cuanto vuelve la WiFi, el portal
se cierra solo. Un corte del router no desconfigura nada. Si no vuelve, reinicia la radio a los
3 min y, como último recurso y solo en un momento seguro, la placa a los 30 min («Volver a la
WiFi» en [docs/api.md](../docs/api.md); la decisión, en `lib/setops_core/src/recuperacion_red.h`).

**Comprobarlo en una placa** (no se puede en el simulador): 1) enciéndela con el router apagado y
enciende después el router; 2) lo mismo con un móvil conectado a la red `setops-…`; 3) apaga y
enciende el router con la placa en marcha. En los tres casos tiene que volver sola, y la ficha de la
placa decir cómo.

### Con `secrets.h` (opcional, para el primer arranque)

```sh
cp include/secrets.example.h include/secrets.h
```

Edita `WIFI_SSID` y `WIFI_CLAVE` y flashea. Git ignora `secrets.h`; sin él el firmware
compila igual. Solo se usa si en el portal no se ha guardado ninguna red. El mismo
archivo permite poner contraseña a la red del portal (`PORTAL_CLAVE`), que si no es
abierta. El portal se abre solo tras un minuto sin WiFi, así que quien esté cerca
mientras está abierto puede cambiar la WiFi, el nombre de la estación y si lleva
calentador, pero no las salvaguardas. Si aún no hay contraseña de actualización guardada
en el portal, también puede poner una y, con ella, subir su propio firmware por WiFi:
ponla al configurar la estación. Una vez guardada, cambiarla, quitarla o tocar la
casilla del token pide la actual (ver «Poner la contraseña»).

## Actualizar por WiFi

Desde la versión 0.3.0 el firmware se sube a la estación por HTTP (`POST /api/ota`, en
[docs/api.md](../docs/api.md)), sin cable USB. Es la estación la que recibe: no abre
ninguna conexión hacia el PC, así que funciona aunque su red no pueda salir.

### Una vez: el último flasheo por USB

El firmware ya no cabía dos veces en la flash con la tabla de particiones de fábrica
(`default.csv`, 1,25 MB por aplicación). Ahora se usa `min_spiffs.csv`: dos particiones
de aplicación de 1,9 MB y casi nada para un sistema de archivos que no se usa. La tabla
de particiones no se puede cambiar por WiFi, así que **toda placa con un firmware
anterior al 0.3.0 necesita un flasheo por USB más**:

```sh
pio run -e esp32dev -t upload
```

La NVS está en el mismo sitio en las dos tablas (`0x9000`, 20 KiB) y el flasheo no la
borra: la placa conserva la WiFi, el nombre y las consignas. No uses `-t erase`, que
sí lo borra todo.

### Poner la contraseña

Sin contraseña la actualización por WiFi está **desactivada** (`POST /api/ota` responde
`403`). Se fija en el portal de configuración (botón **BOOT** 3 segundos), en el campo
«Contraseña para actualizar el firmware por WiFi»: de 8 a 64 caracteres, sin espacios
ni tildes. En el mismo portal se puede quitar. También vale `OTA_CLAVE` en `secrets.h` (desde el 0.18.0 se guarda en la placa en el
primer arranque si no tiene ninguna, y a partir de ahí vale cualquier binario),
que solo se usa si en el portal no hay ninguna.

Desde el 0.30.0 también se cambia o se quita **sin tocar la placa**, con `PUT /api/clave`
(capacidad `cambiar_clave`) y la contraseña actual; es lo que hace falta para entregar la
caja a otra persona. Lo que no hace esa ruta es ponerla cuando no hay ninguna: eso sigue
siendo cosa del portal. Tras 5 intentos seguidos con una contraseña que no es, deja de
admitir intentos durante 60 s.

```sh
# Cambiarla
curl -X PUT http://setops-caja1.local/api/clave \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $SETOPS_OTA_CLAVE" \
  -d '{"nueva":"otra-clave-9876"}'
# Quitarla
curl -X PUT http://setops-caja1.local/api/clave \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $SETOPS_OTA_CLAVE" \
  -d '{"nueva":null}'
```

**Quitada, no vuelve sola.** Al quitarla (en el portal o con `PUT /api/clave`) la placa
guarda en la NVS una marca de «quitada a propósito» (`ota_quitada`): aunque el binario
traiga `OTA_CLAVE` en `secrets.h`, no la reinstala en el siguiente arranque. La
actualización por WiFi queda desactivada, la protección de los cambios se apaga, la prueba
de salidas y el modo manual dejan de funcionar y, si se quita por la API (que no
reinicia), lo que estuviera encendido a mano vuelve al control automático. Para volver a
tener contraseña, escribe una en el portal: la marca se borra. Un firmware anterior al
0.30.0 no conoce la marca y, si lleva `OTA_CLAVE`, la reinstala.

Con una contraseña ya guardada en el portal, o con la de `secrets.h` como única, el
formulario muestra el campo
«Contraseña de actualización actual». Hay que escribirla para cambiar la contraseña,
quitarla o marcar o desmarcar la casilla del token («Proteger los cambios con la
contraseña»); se compara igual que en `POST /api/ota`. Si falta o no coincide, el
portal lo dice y **no guarda nada** de esa petición, tampoco la WiFi ni el nombre.
También para cambiar la polaridad de una salida. Cambiar solo la WiFi, el nombre o el
calentador no la pide. Desde el 0.27.1 la de `secrets.h` también cuenta: mientras sea la
única, guardar otra en el portal (que mandaría sobre ella) pide escribirla. Desde el
0.30.0 también se puede quitar desde el portal, escribiéndola: la casilla «Quitar la
contraseña y desactivar la actualización por WiFi» sale también con la de `secrets.h`.

**Si se olvida la contraseña**, no hay forma de recuperarla desde la red ni desde el
portal: hay que flashear por USB la **imagen completa** (`setops-firmware-X.Y.Z-completo.bin`
en `0x0`, ver «Desde una versión publicada», o la de `tools/imagen-completa.sh`), que
borra la NVS. Después se configura la estación desde cero en el portal: WiFi, nombre,
calentador, contraseña nueva y consignas (las de fábrica hasta que la web o la API las
cambien). `pio run -t upload` y la imagen de la aplicación en `0x10000` no sirven:
conservan la NVS y, con ella, la contraseña.

De fábrica la contraseña solo protege la actualización; el resto de la API sigue sin
autenticación. Viaja sin cifrar por la red local (y por la red del portal al fijarla,
que conviene proteger con `PORTAL_CLAVE`). `curl http://setops-caja1.local/api/info`
dice si está puesta (`ota.habilitado`), nunca cuál es.

### Proteger los cambios con la contraseña

Opcional y apagado de fábrica. En el portal, bajo la contraseña de actualización, la
casilla «Pedir esta contraseña también para cambiar consignas, ajustes, calibrar el
CO₂, pausar la caja, ponerla fuera de servicio y renombrarla desde la web» hace que
`PUT /api/consignas`, `PUT /api/ajustes`, `PUT /api/servicio`, `PUT /api/nombre`,
`POST /api/calibracion/co2` y `POST` y `DELETE /api/pausa` pidan
`Authorization: Bearer <contraseña>` y respondan `401` sin ella. Es la misma
contraseña de la actualización (el «token» de [docs/api.md](../docs/api.md),
«Autenticación»): no hay un segundo secreto. Leer (`GET`) sigue abierto y el control de
la caja no cambia.

- Hace falta una contraseña de actualización: sin ella el portal no deja marcar la
  casilla, y al quitarla se apaga la protección. Cambiar la contraseña (en el portal o
  con `PUT /api/clave`) cambia también la que piden estos cambios.
- `POST /api/prueba` (probar una salida) y `PUT /api/manual` (encender o apagar a mano) no
  dependen de esta casilla: piden la contraseña siempre, y sin contraseña de actualización
  no funcionan.
- La estación anuncia `auth: "token"` en `/api/info` y en mDNS; la web pide entonces el
  token en el panel de esa estación y lo guarda para mandarlo con cada cambio.
- La contraseña no sale en ninguna respuesta ni en el puerto serie (el arranque solo
  dice «Las escrituras piden el token»). Viaja en claro por la red local en cada cambio:
  evita cambios por descuido o desde otro equipo, no a quien escuche el tráfico.
- Para quitarla, abre el portal (botón **BOOT** 3 segundos, con acceso físico a la
  caja), desmarca la casilla y escribe la contraseña de actualización actual.

```sh
curl -X PUT http://setops-caja1.local/api/consignas \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $SETOPS_OTA_CLAVE" \
  -d '{"humedad":{"objetivo_pct":88}}'
```

### Subir un firmware

```sh
export SETOPS_OTA_CLAVE='la-contraseña'    # o deja que el script la pida
tools/ota.sh setops-caja1.local            # compila y sube
tools/ota.sh 192.168.1.57 firmware.bin     # sube un binario ya compilado
```

El script lee la contraseña de `SETOPS_OTA_CLAVE` (si no está, la pide sin mostrarla),
no la escribe en disco y no la pasa como argumento a ningún programa. Necesita `curl`
7.76 o posterior y `md5sum` (o `md5` en macOS).

Qué pasa en la estación:

- **Antes de escribir apaga todos los actuadores** y el lazo de control queda parado
  mientras llega el firmware (unos 15–30 s). El perro guardián sigue activo.
- Comprueba el tamaño, el MD5 y que la imagen es válida. Si algo falla, o la subida se
  corta, **sigue con el firmware anterior sin reiniciar** y el lazo continúa.
- Si todo va bien se reinicia con el firmware nuevo, que queda **a prueba 60 s**
  (`ota.confirmado: false` en `/api/info`). Si en ese tiempo se cuelga o se reinicia,
  la placa **vuelve sola al firmware anterior**. No guardes cambios en el portal ni
  la desenchufes durante ese minuto: contaría como un arranque fallido.
- `ota.particion` (`app0` o `app1`) cambia con cada actualización.

## Comprobar que funciona

```sh
avahi-browse -rt _setops._tcp                 # descubrimiento por mDNS (Linux)
curl http://setops-caja1.local/api/info
curl http://setops-caja1.local/api/estado
curl 'http://setops-caja1.local/api/historial?limite=5'   # las primeras muestras por minuto que guarda
curl http://setops-caja1.local/api/registro              # los últimos arranques y su motivo
curl -X PUT -H 'Content-Type: application/json' \
     -d '{"humedad":{"objetivo_pct":92}}' http://setops-caja1.local/api/consignas
```

Con un sensor desenchufado, `/api/estado` sigue respondiendo `200`: ese sensor sale con
`ok: false`, sus valores en `null` y una entrada en `fallos`. Nunca devuelve ceros.

## Qué hace con los sensores

- **SHT45** (0x44): una medida cada 2 s. Es la temperatura y la humedad de control. Si
  pasa 60 s seguidos al 100 % se da por condensado (`saturado`): deja de valer y el
  firmware enciende su calentador interno 1 s por minuto hasta que se recupera,
  descartando las lecturas de los 20 s siguientes a cada pulso. A cada lectura válida se
  le suma la corrección de calibración de `/api/ajustes` (`correccion_humedad_pct`, de −10
  a 10 %, y `correccion_temperatura_c`, de −3 a 3 °C; de fábrica 0): el lazo regula con
  ese valor y `/api/estado` lo publica, con lo medido aparte en `sensores.sht45.medido`.
  La corrección va después de decidir si la lectura vale y si el sensor está saturado
  (`corregir_sht45()` en `lib/setops_core/src/sensores.h`), así que no tapa un fallo.
- **SHT31 o BME280 en lugar del SHT45** (capacidad `modelos_sensor`, 0.38.0; `lib/setops_core/src/clima.*`):
  el modelo se declara en la composición y `LectorClima` le habla a cada uno por un bus abstracto
  (`BusI2c`), con los mismos códigos de fallo. Todo lo demás (fallos seguidos, saturación,
  corrección, lazo) no sabe qué modelo hay. Antes de medir comprueba que es el declarado: el
  registro de estado con su CRC en el SHT31 y el identificador 0x60 en el BME280. El BME280 mide en
  modo forzado y, como no lleva CRC, se lee dos veces. El calentador contra la condensación solo se
  usa con el SHT45. Tests en `test_clima`, con los tres chips simulados y las salvaguardas de cada
  uno.
- **SCD40** (0x62): medida periódica, un dato cada 5 s. Si deja de dar datos (p. ej.
  porque perdió la alimentación un momento) se vuelve a arrancar solo. Antes de cada
  arranque de la medida, con el sensor en reposo, se le envían la altitud y el estado de
  la autocalibración de `/api/ajustes` (viven en la RAM del sensor, por eso se repiten);
  si un ajuste cambia, se para, se configura y se vuelve a arrancar.
  `POST /api/calibracion/co2` hace la recalibración forzada: exige 3 minutos midiendo
  sin fallos, bloquea el bucle cerca de un segundo y deja el SCD40 sin lectura hasta su
  siguiente medida. Al arrancar, en reposo, se lee su variante (SCD40, SCD41 o SCD43), que solo se
  enseña. Con un BME280 en la caja se le manda además la presión (`set_ambient_pressure`) cuando
  cambia 1 hPa o más, y manda sobre la altitud. Comandos y tiempos, con la sección de la hoja de datos de Sensirion,
  en `lib/setops_core/src/sensores.h` (`setops::scd40`).
- Todas las tramas llevan CRC y se comprueba. Una lectura con más de 30 s no vale.
- Un fallo suelto (un CRC, un sensor que no contesta una vez) no tumba el sensor: hacen
  falta 3 seguidos sin una lectura válida entre medias (`FALLOS_SEGUIDOS_PARA_CAIDO` en
  `lib/setops_core/src/sensores.h`). Mientras tanto el lazo sigue con la última lectura
  válida, que nunca vale si tiene más de 30 s: el plazo de la salvaguarda no se alarga.
  La saturación del SHT45 no espera a la cuenta.
- Si los dos sensores fallan 3 veces seguidas en el bus (sin respuesta o CRC), el
  firmware libera el I²C: suelta Wire, da 9 pulsos de reloj en SCL con SDA suelta para
  que un sensor colgado a medio byte la libere, genera una parada y vuelve a arrancar
  Wire con los mismos pines y velocidad.
- Justo antes de volver a arrancar Wire mide SDA y SCL en reposo, con el pull-up y con
  el pull-down internos (2 ms): una línea que no sube ni con el pull-up está sujeta a
  masa, y una que baja con el pull-down no tiene resistencia de subida (cable suelto,
  sensor sin alimentar). Si alguna está mal, `fallos` de `/api/estado` lleva delante una
  entrada `bus` que nombra la línea y su GPIO, y el puerto serie la misma frase. Se
  repite cada medio minuto mientras no conteste nadie y se borra en cuanto un sensor
  contesta. La clasificación y los mensajes están en `lib/setops_core/src/bus.h`, con
  tests nativos (`test_bus`); qué revisar, en `docs/hardware.md` («Los sensores no
  aparecen»).

## Qué hace con los actuadores

El lazo decide cuatro veces por segundo con las consignas guardadas (las reglas y los
motivos, en [docs/api.md](../docs/api.md)):

- **Lazos apagados** (`regular: false` en las consignas, capacidad `lazos_apagables`, 0.32.0): su
  salida no enciende por ese lazo (motivo `sin_regular`); guardas, vigilante, prueba y modo manual
  siguen igual. Tests en `test_control` y `test_consignas`.
- **Humedad por VPD** (`humedad.modo: "vpd"` y `humedad.vpd_objetivo_kpa`, capacidad `humedad_vpd`,
  0.47.0): `vpd.h` traduce el VPD pedido a una humedad relativa con la temperatura del SHT45
  (suavizada 5 min, `VPD_SUAVIZADO_S`) y la recorta a los rangos de siempre y a la banda muerta
  bajo `humedad.maxima_pct`; `LazoControl::actualizar()` regula con ella como con cualquier otra
  consigna, así que guardas, ráfagas, autoajuste y vigilantes no cambian. Sin SHT45 no hay objetivo
  y la niebla se apaga. Lo que regula y por qué va en `humedad_objetivo` de `/api/estado`. Tests en
  `test_vpd`.
- **Máximos que ventilan** (`humedad.maxima_pct` y `temperatura.maxima_c`, capacidad
  `maximos_clima`, 0.33.0): por encima, la extracción y la recirculación encienden hasta bajar una
  banda (motivos `humedad_alta` y `temperatura_alta`), con las guardas de siempre. Mientras, ni
  niebla (humedad) ni calor (temperatura). `VigilanteMaximo` (`control.h`) mira por variable si la
  medida baja y, si no, deja de insistir 30 min: no sabe quién la baja. El deshumidificador
  y el aparato de frío (abajo) actúan por los mismos máximos. Tests en `test_control` (que los lazos no se pelean y el vigilante)
  y en `test_consignas` (la regla entre campos y la vuelta al 0.32.0).
- **Atomizadores**: histéresis sobre la HR del SHT45. Los dos a la vez.
- **Ventilador**: una renovación de aire por periodo (la primera, al arrancar) y extra
  mientras el CO₂ del SCD40 pase del máximo. Cuándo se enciende sigue siendo todo o nada
  (histéresis, sin PID); a qué potencia gira lo dice el ajuste `ventilador_potencia_pct`
  de `/api/ajustes` (de 30 a 100 % en pasos de 5; de fábrica 100). La salida es un PWM
  de 25 kHz y 10 bits con el periférico LEDC (`ledcAttach` y `ledcWrite` del núcleo 3.x
  de Arduino; `VENTILADOR_PWM_HZ` y `VENTILADOR_PWM_BITS` en `include/config.h`): al
  encender va medio segundo al 100 % para arrancar el motor y después a la potencia del
  ajuste, y con 0 o 100 % queda fija, como una salida digital. El ciclo de trabajo sale
  de `lib/setops_core/src/ventilador.h` (`ciclo_ventilador_pct`, `ArranqueVentilador` y
  `cuentas_pwm`, con tests nativos en `test_ventilador`). Los tiempos máximos y la
  renovación no cambian, y `actuadores.ventilador.potencia_pct` de `/api/estado` dice
  la potencia real. Solo hay PWM si el conmutador de la salida es un MOSFET activo a
  nivel alto (composición, más abajo); con un relé, un SSR o sin declarar es una salida
  digital y gira al 100 %. Desde el 0.34.0 ese ajuste es solo el del ventilador de siempre:
  cada ventilador añadido tiene su potencia en `potencias` de `/api/funciones`
  (`ajustar_potencias()` les copia la que había en el primer arranque).
- **Polaridad de las salidas**: qué salidas se activan con el pin a nivel bajo es el
  ajuste `salidas_activas_bajo`, guardado en su propia clave de la NVS (`sal_bajo`).
  `setup()` lo lee antes que nada y configura cada pin ya apagado con su nivel
  (`almacen::leer_polaridad()` y `salidas::iniciar()`); las macros
  `SETOPS_*_ACTIVO_BAJO` de `include/config.h` (entorno `esp32dev-reles`) son solo el
  valor de fábrica, que se guarda la primera vez que arranca un firmware con el ajuste.
  Cambiarlo (portal o `PUT /api/ajustes`, con la contraseña de actualización) reinicia la
  placa: los pines no cambian de polaridad en marcha. La lógica está en
  `lib/setops_core/src/polaridad.h`, con tests nativos en `test_polaridad`.
- **Calentador**: histéresis sobre la temperatura del SHT45, solo si la caja lo lleva.

**Pausa de mantenimiento**, para abrir la caja al cosechar o limpiar sin que nebulice ni
ventile: `POST /api/pausa` con `{"duracion_s": N}` (entero de 60 a 1800) apaga
atomizadores, ventilador y calentador con el motivo `pausa` durante ese tiempo, y
`DELETE /api/pausa` la termina antes. Pedirla otra vez la alarga (nunca la acorta). Se
aplica en la siguiente vuelta del bucle, sin esperar al ciclo del lazo:

```sh
curl -X POST -H 'Content-Type: application/json' -d '{"duracion_s": 600}' http://setops-caja1.local/api/pausa
curl -X DELETE http://setops-caja1.local/api/pausa
```

Vive en RAM: un reinicio la termina y la caja vuelve a regular. Al acabar, el lazo decide
de nuevo desde apagado y la renovación de aire que cortó, o que tocaba mientras tanto, se
hace entera. Solo añade apagado: los tiempos máximos, sus pausas de seguridad y el
bloqueo `sin_efecto` siguen contando igual, así que un actuador bloqueado no vuelve
antes por haber pausado (`PausaMantenimiento` y `EntradasControl::en_pausa` en
`lib/setops_core/src/control.h`).

**Fuera de servicio**, para una caja montada pero sin usar: `PUT /api/servicio` con
`{"fuera_de_servicio": true}` apaga atomizadores, ventilador y calentador con el motivo
`fuera_de_servicio` y la caja deja de regular hasta que se reactive con `false`. Los
sensores siguen midiendo y `/api/estado` los sigue dando, con `fuera_de_servicio: true`.
También se cambia en el portal de configuración, con la casilla «Dejar la caja fuera de
servicio» (allí se aplica en el reinicio que sigue a guardar):

```sh
curl -X PUT -H 'Content-Type: application/json' -d '{"fuera_de_servicio": true}' http://setops-caja1.local/api/servicio
curl http://setops-caja1.local/api/servicio
```

A diferencia de la pausa, no tiene final y **se guarda en NVS** (clave `fuera_serv`):
sobrevive a reinicios, cortes de luz y actualizaciones por WiFi, que no tocan la NVS.
`setup()` la lee antes del primer ciclo del lazo y antes de aplicar ninguna salida, así
que una caja fuera de servicio arranca con todo apagado, sin la renovación de aire del
arranque. El cambio se guarda primero y se aplica después: si la NVS falla, responde
`500` y la caja sigue como estaba. Como la pausa, solo añade apagado (tiempos máximos,
pausas de seguridad y `sin_efecto` siguen contando) y al reactivarla el lazo decide
desde apagado con las consignas del momento, empezando por la renovación pendiente.
Ponerla fuera de servicio termina la pausa y corta la prueba que hubiera, y mientras
dure no se admite la pausa (`409 fuera_de_servicio`). La prueba de salidas sí (0.17.0,
capacidad `prueba_fuera_de_servicio`): enciende solo su salida esos segundos, con sus
mismos límites, y la caja sigue fuera de servicio (`mando_de` en `control.cpp`).
`EntradasControl::fuera_de_servicio` en `lib/setops_core/src/control.h`.

**Prueba de una salida**, para comprobar el cableado sin flashear programas de prueba:
`POST /api/prueba` enciende un actuador unos segundos y lo apaga solo; con
`repeticiones` lo hace parpadear (1 s apagado entre dos). Pide siempre la contraseña de
actualización, así que la estación tiene que tener una:

```sh
curl -X POST -H 'Authorization: Bearer <contraseña>' -H 'Content-Type: application/json' \
  -d '{"actuador": "ventilador", "duracion_s": 5}' http://setops-caja1.local/api/prueba
curl -X POST -H 'Authorization: Bearer <contraseña>' -H 'Content-Type: application/json' \
  -d '{"actuador": "calentador", "duracion_s": 1, "repeticiones": 3}' http://setops-caja1.local/api/prueba
```

Es lo único que enciende algo sin que lo decida el lazo y **sin mirar los sensores**, y
por eso va acotado en `lib/setops_core/src/prueba.h`: como mucho 10 s encendido el
ventilador y 5 s los atomizadores y el calentador (sumando repeticiones), una prueba a
la vez, 60 s de espera para repetir la del mismo actuador, y no se admite con el
actuador bloqueado, no instalado o con la caja en pausa de mantenimiento. Quien enciende
sigue siendo el lazo (`EntradasControl::prueba`), con su tiempo máximo de siempre: el
tiempo de la prueba cuenta para él. Vive en RAM: un reinicio la corta. `GET /api/estado`
dice en `actuadores.<id>.salida` el GPIO de cada salida, si se activa a nivel bajo y el
nivel que el firmware pone ahora en el pin, para compararlo con el LED del relé o con un
polímetro. Cómo usarla al cablear: «Comprobar cada salida recién cableada» en
[docs/hardware.md](../docs/hardware.md).

**Luces a mano** (0.46.0, capacidad `luces_a_mano`): `PUT /api/luces` enciende o apaga cualquier luz un
tiempo (20 h como mucho) y después vuelve sola a su horario; en RAM y sin saltarse sus cortes
(`lib/setops_core/src/luces_a_mano.h` y `decidir_luces()` en `control.cpp`).

**Modo manual** (0.22.0, capacidad `manual`): `PUT /api/manual` pone cualquiera de las
cuatro salidas de siempre en `encendido` o `apagado` hasta devolverla a `auto`, con la misma
contraseña:

```sh
curl -X PUT -H 'Authorization: Bearer <contraseña>' -H 'Content-Type: application/json' \
  -d '{"calentador": "encendido"}' http://setops-caja1.local/api/manual
curl -X PUT -H 'Authorization: Bearer <contraseña>' -H 'Content-Type: application/json' \
  -d '{"calentador": "auto"}' http://setops-caja1.local/api/manual
```

A diferencia de la prueba, **no tiene tiempo máximo** (decisión del usuario del
2026-12-09): una salida encendida a mano sigue así hasta que alguien la cambie o la placa se
reinicie (vive en RAM). Sigue mandando lo que protege la caja: sin lectura del SHT45 no
encienden ni los atomizadores ni el calentador, sin agua no encienden los atomizadores, el
calentador se apaga por encima de 35 °C y vuelve solo por debajo de 34 °C (`sobretemperatura`,
`TEMPERATURA_TECHO_MANUAL_C` en `control.h`, desde el 0.24.0; también en la prueba) y la
pausa de mantenimiento lo apaga todo. Gana a «fuera de servicio» y a los bloqueos por
tiempo máximo y `sin_efecto`; al volver a `auto` la salida empieza desde apagado con su
tiempo máximo entero (`GuardaTiempo::manual` y `mando_de` en `control.cpp`).

**Errores de la NVS** (0.22.0, capacidad `nvs`): las escrituras van por la API de la NVS del
ESP-IDF (`src/almacen.cpp`), que da el código del fallo. El último sale en el grupo `nvs` de
`GET /api/placa`, con las entradas usadas y libres de la partición, y en `detalles` de los
`500 error_interno` de la API. `ESP_FAIL` o `ESP_ERR_FLASH_OP_FAIL` al guardar suelen ser
la alimentación: la escritura en la flash pide un pico de corriente que un cargador o un
cable flojos no dan.

Salvaguardas, que no se pueden desactivar desde la API:

- Al arrancar todas las salidas quedan apagadas y solo se pone en marcha la renovación.
- Sin SHT45 (caído, saturado o con lecturas viejas) no hay ni niebla ni calor. Sin
  SCD40 el ventilador se queda en la renovación mínima.
- Cada actuador tiene un tiempo máximo encendido y después descansa la pausa. El tiempo
  se acumula aunque haya cortes breves.
- Si los atomizadores agotan su tiempo máximo 3 veces seguidas sin subir la humedad al
  menos 2 puntos (depósito vacío: los discos trabajan en seco y se dañan), descansan
  30 minutos con el motivo `sin_efecto` y la estación lo cuenta en `fallos`. Después
  prueban un solo ciclo y, si sigue sin subir, otros 30 minutos. Lo mismo el calentador
  si no sube 0,5 °C en 3 ciclos. Los umbrales son constantes de
  `lib/setops_core/src/control.h` (`CICLOS_SIN_EFECTO`, `BLOQUEO_SIN_EFECTO_S`,
  `SUBIDA_MINIMA_HUMEDAD_PCT`, `SUBIDA_MINIMA_TEMPERATURA_C`), no consignas. La cuenta no
  sobrevive a un reinicio: tras reiniciar hacen falta otros 3 ciclos.
- Con el sensor opcional de nivel del depósito (un interruptor de flotador entre
  `PIN_NIVEL_DEPOSITO`, el GPIO 32, y masa, que cierra cuando hay agua; ajuste
  `deposito_sensor` de `/api/ajustes`, de fábrica apagado) el depósito vacío no espera a
  esos tres ciclos: a los 5 s seguidos sin agua los atomizadores se apagan con el motivo
  `sin_agua` y `fallos` lleva `deposito`/`sin_agua`; vuelven a los 30 s seguidos con
  agua. La entrada usa la resistencia interna a positivo, así que un cable roto se lee
  «sin agua». Solo añade apagado (también a la prueba de salidas, que responde
  `409 sin_agua`): máximos, pausas y `sin_efecto` siguen igual. El antirrebote es
  `NivelDeposito` (`lib/setops_core/src/deposito.h`, con `DEPOSITO_SIN_AGUA_S` y
  `DEPOSITO_CON_AGUA_S`) y tiene sus tests nativos (`test_deposito`). Cableado y sentido
  del contacto: `docs/hardware.md`, «Sensor de nivel del depósito».
- La sonda opcional de temperatura del sustrato (una DS18B20 en `PIN_SONDA_SUSTRATO`, el
  GPIO 4, con 4,7 kΩ a 3,3 V; ajuste `sonda_sustrato` de `/api/ajustes`, de fábrica
  apagado) **solo informa**: no entra en las entradas del lazo, así que ni su valor ni su
  fallo cambian la decisión de ningún actuador (lo comprueba `test_sustrato`). Se pide
  una medida cada 5 s y se recoge 800 ms después, en otra vuelta de `loop()`, sin
  esperar la conversión. `interpretar_sustrato` (`lib/setops_core/src/sustrato.h`)
  descarta −127 °C (no contesta), los 85 °C de arranque y lo que quede fuera de −55 a
  125 °C; con tres lecturas malas seguidas, o 30 s sin una válida, `sensores.sustrato.ok`
  pasa a `false` y `fallos` lleva `sustrato`. A cada lectura válida se le suma la
  corrección de calibración `correccion_sustrato_c` de `/api/ajustes` (de −10 a 10 °C; de
  fábrica 0) al publicarla, con lo medido aparte en `sensores.sustrato.medido`
  (`corregir_sustrato()` en `sustrato.h`). Con el ajuste apagado el pin no se toca y
  `/api/estado` es el de antes. Cableado: `docs/hardware.md`, «Sonda de temperatura del
  sustrato».
- El sensor opcional de luz BH1750 (0x23 o 0x5C, en el bus de los otros dos) también **solo
  informa**: no está en `EntradasControl`. No tiene ajuste: `SensorBh1750`
  (`lib/setops_core/src/bh1750.h`) lo busca al arrancar y cada minuto, y una vez encontrado
  queda instalado hasta el reinicio. Se pide una medida suelta cada 5 s («One Time
  H-Resolution») y se recoge 200 ms después, en otra vuelta de `loop()`. Sus fallos no cuentan
  para liberar el bus I²C, y con el bus averiado no se toca. Tests nativos: `test_bh1750`.
  Cableado y sitio: `docs/hardware.md`, «Sensor de luz BH1750».
- El segundo sensor opcional de temperatura y humedad (`sensores.clima_2` de la composición: un
  SHT31 en la 0x45 o un BME280, en el bus de los otros) no sustituye al principal si este se cae
  y, dentro de la caja, **nunca enciende nada**: sirve para ver que el principal miente (la web
  compara los dos) y, desde el 0.50.0, para frenar. Su lectura corregida, válida y reciente
  (`SensorClima2::aire_de_la_caja()`) llega a `EntradasControl` (`segundo_ok` y lo que mide, con
  el modelo de cada sensor), y el lazo la compara con la del principal
  (`lib/setops_core/src/desacuerdo.h`): si la diferencia pasa del umbral (la suma de la exactitud
  de los dos modelos, más 3 puntos con los dos por encima del 80 %, o más 0,5 °C) durante 10 min
  seguidos y hacia el mismo lado, esa variable queda en desacuerdo hasta que vuelvan a coincidir
  2 min seguidos, con histéresis. Mientras dure, los atomizadores (humedad) y el calentador
  (temperatura) solo encienden si el principal lo pide como siempre **y** el segundo está por
  debajo del objetivo, y se apagan en cuanto cualquiera de los dos llega a su punto de apagado
  (motivo `sensores_en_desacuerdo`, grupo `desacuerdo_clima` del estado). Solo quita encendidos:
  no alarga ningún tiempo, el ciclo frenado no cuenta como `sin_efecto`, y ventilación, frío,
  deshumidificador, CO₂, riego, máximos, prueba y modo manual no lo miran; caído, con la lectura
  vieja o fuera de la caja, todo es como sin él. Está en RAM: un reinicio vuelve a contar la
  espera. Tests nativos: `test_desacuerdo`. Con `sitio: "exterior"` mide el aire de fuera, y es lo único suyo que llega a
  `EntradasControl` (`exterior_ok` y su lectura corregida, desde el 0.49.0): con lectura válida
  y reciente, el lazo no ventila por un máximo que ese aire no bajaría
  (`lib/setops_core/src/aire_exterior.h`: humedad absoluta para `humedad_alta`, temperatura para
  `temperatura_alta`, con margen e histéresis; motivo `exterior_no_ayuda`) y, con el orden
  `ventilar_primero`, pasa directamente al deshumidificador o al frío. Solo quita esa extracción:
  el CO₂ y la renovación no lo miran, y caído o con la lectura vieja todo es como sin él. Tests
  nativos: `test_aire_exterior`. `SensorClima2` (`lib/setops_core/src/clima_2.h`) lo mide cada 5 s con
  el mismo `LectorClima` del principal, en las direcciones que este no usa
  (`direcciones_clima_2()`; la composición rechaza el par que chocaría, `comparten_direccion()`).
  Publica lo corregido con sus propios ajustes (`correccion_humedad_2_pct` y
  `correccion_temperatura_2_c`) y, en `medido`, lo leído. Sus fallos no cuentan para liberar el
  bus I²C, con el bus averiado no se toca, y la presión de un BME280 de segundo no compensa el
  sensor de CO₂. Sin declarar no se le habla nunca. Tests nativos: `test_clima` (y
  `test_composicion`, `test_ajustes`, `test_api`, `test_placa`, `test_historial`). Cableado y
  sitio: `docs/hardware.md`, «Segundo sensor de temperatura y humedad».
- Las sondas opcionales de humedad del suelo (`suelo_1` y `suelo_2`, capacitivas, en pines del
  ADC1) también **solo informan**: no están en `EntradasControl`. Las lleva la caja si la
  composición les da un pin; no tienen ajuste. `SondaSuelo` (`lib/setops_core/src/suelo.h`) toma
  cada 5 s una ráfaga de 15 muestras, una por vuelta de `loop()` y separadas 5 ms, y se queda con
  la **mediana**. Es fallo una mediana por debajo de 300 mV o una ráfaga con más de 300 mV de
  dispersión (`sin_respuesta`), o por encima de 3000 mV o a más de un 25 % fuera de su calibración
  (`fuera_de_rango`); tres seguidas la dan por caída, y desde ahí no hay porcentaje. Los dos puntos
  de cada una van en la clave `suelo_cal` de la NVS (`PUT /api/calibracion/suelo`). El ADC lo lee
  `src/sondas_suelo.cpp`, con la corrección de fábrica del chip (`analogReadMilliVolts`). Tests
  nativos: `test_suelo`. Cableado: `docs/hardware.md`, «Sondas de humedad del suelo».
- Las sondas opcionales de pH y de conductividad del agua (circuitos EZO, I²C `0x63` y `0x64`) también
  **solo informan**: no están en `EntradasControl` y no hay ninguna función que dosifique. La placa las busca al
  arrancar y cada 60 s. `SondaAgua` (`lib/setops_core/src/agua.h`) mide cada 30 s sin bloquear: manda
  la temperatura del agua (la de la DS18B20 si `sonda_sustrato_en` es `deposito`; si no, 25 °C), pide la
  lectura y la recoge en una vuelta posterior de `loop()`. Tres fallos seguidos, o 120 s sin lectura,
  la dan por caída. La calibración (`POST /api/calibracion/agua`) va por la misma cola y la guarda el
  propio circuito, no la NVS. Cómo se habla con el EZO está aparte, en `ezo.*`: otro modelo es
  otro `ProtocoloAgua`. Tests nativos: `test_agua`. Cableado: `docs/hardware.md`, «Sondas de pH y de
  conductividad».
- Si el bucle principal se cuelga, el perro guardián reinicia la placa a los 30 s
  (`PERRO_GUARDIAN_MS`).

Si la placa de un atomizador no nebuliza al recibir alimentación y pide pulsar su botón,
dale un `pin_pulso` en la composición (`PUT /api/composicion`): tras alimentarla, el firmware
le da un pulso por ese pin. `ATOMIZADOR_POR_PULSO_DE_FABRICA` de `include/config.h` solo
decide si los atomizadores A y B salen de fábrica con el pulso en 18 y 19. Cableado en
[docs/hardware.md](../docs/hardware.md).

## Composición: pines y salidas añadidas

Qué salidas tiene la estación, qué conmuta cada una (MOSFET, relé, SSR o sin declarar), en
qué pin va, y en qué pines van el flotador, la sonda del sustrato y el bus I²C es la
**composición**, guardada en la placa en su propia clave de la NVS (`compos`; nunca dentro de
`ajustes` ni `consignas`) y servida en `GET`/`PUT /api/composicion`
([docs/api.md](../docs/api.md)). Los pines de `include/config.h` son **los de fábrica**.

- **Las cuatro de siempre** (`atomizador_a`, `atomizador_b`, `ventilador`, `calentador`)
  existen siempre, en las posiciones 0 a 3, con su función fija; su polaridad sigue en
  `sal_bajo` y si hay calentador, en los ajustes. **Se pueden añadir** hasta seis más
  (`MAX_SALIDAS = 10`) de las funciones `humedad`, `extraccion`, `calor`, `luz`,
  `recirculacion`, `rellenado` (una sola bomba, y solo con el flotador activado) `riego` (una sola), `secado` (una sola), `frio` (una sola) y `co2` (una sola, y solo con extracción instalada), con un id
  `[a-z][a-z0-9_]{1,15}` que no cambia.
- **Pines**: `lib/setops_core/src/pines.*` tiene la tabla de la DevKit de 38 pines. Nada
  en los reservados (0, 1, 2, 3, 5, 6–11, 12, 15) ni en los de solo entrada (34–39, sin
  resistencias internas; solo admiten una sonda de humedad del suelo, que va siempre en el ADC1:
  32 a 36 y 39), y ningún pin dos veces. Como mucho cuatro salidas regulables por
  PWM (`MAX_PWM`, canales LEDC 0 a 3): las de extracción, recirculación o luz que lo piden
  (`pide_pwm`; de fábrica, solo las de extracción) con un MOSFET activo a nivel alto. Una quinta se
  rechaza con `422`; un relé nunca recibe PWM.
- **Lazo**: cada salida añadida comparte la decisión de su función con las de siempre
  (histéresis, ráfagas, CO₂ y renovación; la renovación cuenta si ventila cualquiera) y
  lleva sus propias salvaguardas: su `GuardaTiempo`, su `VigilanteEfecto` (las que mojan o
  calientan), las pausas, la prueba de salidas con el máximo de su función, `sin_agua` y el
  apagado por fallo de su sensor (`LazoControl::configurar_extras`, tests en
  `test_salidas_extra`). `SalidasControl` conserva los cuatro campos con nombre y añade
  `extras[]`: `test_control` no cambia.
- **Arranque**: `setup()` lee la polaridad, los ajustes y la composición y configura todas
  las salidas apagadas antes que nada, en orden (los pines de las salidas, los de pulso y al
  final el PWM): con la de fábrica es la misma secuencia que antes. Si la composición
  guardada no se entiende, van las cuatro de siempre en sus pines de fábrica, las añadidas
  quedan sin configurar (pines en alta impedancia) y `/api/estado` lleva el fallo
  `{"sensor":"composicion","codigo":"invalida"}`; lo guardado no se sobrescribe.
- **Luz, recirculación y bomba de rellenado** no dependen de las consignas: sus parámetros
  (`lib/setops_core/src/funciones.*`) se guardan en su propia clave de la NVS (`funciones`) y
  se cambian sin reiniciar con `GET`/`PUT /api/funciones`. La luz sigue un horario con la
  hora de pared que pone la web (`PUT /api/hora`, `hora.*`; sin NTP, en RAM con una copia
  `RTC_NOINIT_ATTR` que la restaura tras un reinicio por software, un pánico o el perro
  guardián, `HoraGuardada` en `hora.h`): sin hora, apagada; en pausa de mantenimiento, encendida; como mucho 20 h seguidas. Con un MOSFET
  va a `brillo_pct`, con rampa de amanecer y atardecer (`brillo_luz_pct()`), y **toda luz se apaga
  por encima de `corte_c`** (35 °C de tope fijo) hasta bajar 2 °C; una declarada `calienta`, también
  con el SHT45 caído (0.34.0). La recirculación
  va por ciclos y con la niebla, sin sensores, o siempre encendida con `recirculacion.continua` (0.51.0):
  solo entonces, y solo esa función, va sin tiempo máximo ni pausa. La bomba (`rellenado.*`) para con 2 s de agua
  en el flotador (`NivelDeposito::agua_confirmada()`) o al agotar su máximo, y se **bloquea**
  (guardado en la NVS, clave `rell_bloq`) si agota el máximo sin agua, si pasa del límite
  diario o si la placa se reinicia a medio llenado, hasta `POST /api/rellenado/rearmar`.
  Tests en `test_hora`, `test_funciones` y `test_rellenado`.
- **Riego** (capacidad `riego`, 0.37.0; `lib/setops_core/src/riego.*`): `BombaRiego` da una dosis fija al
  bajar la sonda elegida de su umbral o a sus horas. Los topes aprobados el 2026-12-23 son constantes
  de `riego.h` (120 s por dosis, 10 min de pausa como poco, 20 min de bomba al día) y se recortan también
  al regar, valga lo que valga lo guardado. La acota además su `GuardaTiempo` en `control.cpp`. Se
  bloquea si dos riegos seguidos no suben 3 puntos la humedad, hasta `POST /api/riego/desbloquear`. El
  bloqueo, los segundos del día y el último riego van en la clave `riego` de la NVS, escrita antes
  de encender y con la dosis entera contada. El flotador de la bandeja usa el filtro de
  `NivelDeposito` con el contacto al revés: abierto es agua. Una salida de `riego` invalida la composición
  en un firmware anterior, que deja todas las añadidas en alta impedancia. Tests en `test_riego`
  (cada salvaguarda), `test_funciones`, `test_composicion` y `test_api`. Cableado: `docs/hardware.md`,
  «Riego con una bomba».
- **Deshumidificador** (capacidad `secado`, 0.39.0; `lib/setops_core/src/secado.*` y `decidir_secado()` en
  `control.cpp`): seca por encima de `humedad.maxima_pct`; `repartir_humedad()` decide si le toca a la
  extracción, a él o a los dos según `secado.orden`. Los topes son constantes de `secado.h` (120 min
  seguidos, 3 min de reposo del compresor tras cada apagado y tras arrancar la placa) y se recortan
  también al secar. Se decide detrás de todos los atomizadores, también los manuales y los de prueba, y se
  apaga en el mismo ciclo si hay alguno encendido. Lleva su `GuardaTiempo` y su `VigilanteEfecto`, con la
  humedad cambiada de signo. En la NVS la salida va en `extras_nuevas` de `compos`, que un firmware
  anterior no mira: conserva el resto de la composición. Tests en `test_secado` (cada salvaguarda),
  `test_funciones`, `test_composicion` y `test_api`. Cableado: `docs/hardware.md`, «Deshumidificador».
- **Aparato de frío** (capacidad `frio`, 0.40.0; `lib/setops_core/src/frio.*` y `decidir_frio()` en
  `control.cpp`): enfría por encima de `temperatura.maxima_c`; `repartir_temperatura()` decide si le toca a
  la extracción, a él o a los dos según `frio.orden`. Los topes son constantes de `frio.h`: 120 min
  seguidos, suelo de 8 °C y, con compresor (`aparato` de la composición), 3 min de reposo tras cada apagado y
  tras arrancar la placa y 2 min encendido como poco. Ese mínimo encendido solo alarga lo que arranca el
  lazo y cede ante todo lo demás; mientras dura, el calentador del lazo espera (`frio_en_minimo()`), y si no
  cabe antes del tiempo máximo no se arranca. Se decide detrás de todos los calentadores, también los
  manuales y los de prueba, y se apaga en el mismo ciclo si hay alguno encendido. Lleva su `GuardaTiempo` y
  su `VigilanteEfecto`, con la temperatura cambiada de signo. En la NVS va en `extras_nuevas`, como el
  deshumidificador. Tests en `test_frio` (cada salvaguarda), `test_funciones`, `test_composicion` y
  `test_api`. Cableado: `docs/hardware.md`, «Aparato de frío».
- **CO₂ para plantas** (capacidad `co2`, 0.41.0; `lib/setops_core/src/co2.*`): por debajo de
  `co2.minimo_ppm`, `DosificadorCo2` da pulsos a una electroválvula normalmente cerrada y espera a que el
  sensor lo note. Los límites (aprobados por el usuario, `AGENTS.md`) son constantes de `co2.h` y se recortan
  también al dosificar. Se decide detrás de toda la extracción, también la manual y la de prueba, y con la
  válvula montada `control.cpp` ventila a partir de 1500 ppm diga lo que diga la consigna. Lo gastado hoy, los
  pulsos sin subida y el bloqueo van en la clave `co2` de la NVS y se escriben **antes** de abrir, con el pulso
  dado por malo hasta ver subir el CO₂: reiniciar no quita nada, y si no se puede escribir no se abre. La
  salida, en `extras_nuevas`. Tests en `test_co2` (cada corte), `test_consignas`, `test_funciones`,
  `test_composicion` y `test_api`. Cableado: `docs/hardware.md`, «CO₂ para plantas».
- **Ciclo día y noche de las consignas** (capacidad `ciclo`, 0.27.0): el grupo `ciclo` de
  `/api/funciones` (`CicloDiaNoche` en `funciones.h`) guarda si está activo, a qué minuto
  empiezan el día y la noche y unas consignas de noche completas, validadas enteras con las
  reglas de `consignas.cpp`. `LazoControl::actualizar()` recibe las consignas de día (las de
  `/api/consignas`) y regula con `consignas_en_vigor()`: las de noche solo con el ciclo
  activo, hora de pared y el minuto dentro del tramo; **sin hora, las de día**. Nada más
  cambia en el lazo: las salvaguardas son las mismas con los números del tramo.
  `/api/estado` dice el tramo en vigor (`ciclo`). Tests en `test_funciones` (grupo, validación,
  NVS, tamaño del cuerpo y estado) y `test_control` (cambio de tramo, medianoche, sin hora y
  salvaguardas).
- **Más de dos tramos al día** (0.52.0, capacidad `tramos`): `CicloDiaNoche` lleva además hasta
  4 `TramoExtra` (`ciclo.tramos`: hora de inicio y consignas completas), con 30 min como poco por
  tramo. `tramo_extra_en_vigor()` dice cuál rige (el que empezó el último, o ninguno: día o noche) y
  `consignas_en_vigor()` da sus consignas al lazo, que no cambia: ni tiempos máximos, ni pausas, ni
  bloqueos miran el tramo. Cuánto ocupa: `Funciones` pasa de 688 a 1136 bytes (una copia global y
  otra en las entradas del lazo; en la pila, `controlar()` sube a 1,8 KiB y el `PUT /api/funciones`
  entero queda por debajo de lo que ya gasta una calibración). En la NVS van en su propia clave,
  `tramos` (1,8 KiB como mucho, 59 entradas de 504), con la huella del día y la noche: `funciones`
  no crece y un firmware anterior lee en ella un día y noche que vale. El cuerpo de una petición
  pasa de 2 a 4 KiB (`CUERPO_MAXIMO`) para que quepa el grupo `ciclo` con sus seis consignas.
  Tests en `test_funciones` (orden, 30 min, validación entera, NVS, vuelta al firmware anterior,
  cuerpo y estado) y `test_control` (cuatro tramos, medianoche, cambios de hora, sin hora, y que
  cambiar de tramo no reinicia tiempos máximos, pausas ni bloqueos).
- **Cambiarla** pide siempre la contraseña de actualización y reinicia la placa.
- **Volver a un firmware anterior** tras mover un pin o añadir salidas deja lo conectado en
  los pines nuevos sin control y usa otra vez los de fábrica: antes de una reversión, deja
  la composición como la de fábrica.

## Historial de las últimas 24 h

Para que el histórico no dependa de que la web esté encendida, la estación guarda **una
muestra por minuto de las últimas 24 h** y la sirve en `GET /api/historial` (formato y
paginación en [docs/api.md](../docs/api.md)). Cada muestra lleva el `uptime_s` del final
de su minuto, la media de las lecturas válidas de temperatura, humedad (SHT45) y CO₂
(SCD40) —nulo lo que no se pudo medir en todo el minuto— y la fracción del minuto que
estuvo encendido cada actuador.

- **No lleva ni la temperatura del sustrato, ni la luz, ni la humedad del suelo, ni el pH y la conductividad del agua.** Cada una pediría otros
  4 bytes por muestra (se alinea a 4): 5 760 bytes más de memoria estática para una medida
  que no regula nada, o cuatro horas menos de historial en la misma memoria.
- **Sí lleva el segundo sensor de clima** (desde el 0.48.0), en dos columnas al final,
  `clima_2_temperatura_c` y `clima_2_humedad_pct`, que solo salen si la composición lo declara
  (`entorno.historial_clima_2`) y valen `null` en el minuto sin lecturas válidas: contrastar los
  dos sensores pide verlos en la misma gráfica. Sus 4 bytes los paga toda caja, lo lleve o no.
- Vive **en RAM, no en la flash**: un búfer circular de 1 440 muestras de 24 bytes
  (33,8 KiB; una fracción por cada una de las diez salidas posibles y los 4 bytes del segundo
  sensor de clima; hasta el 0.47.0 eran 20 bytes y 28,1 KiB) en memoria estática, sin reservas dinámicas. **Un reinicio lo vacía**; no
  gasta ciclos de escritura de la flash.
- `src/main.cpp` le pasa en cada ciclo del lazo lo que el lazo ha visto y decidido
  (`MinutoHistorial`) y guarda la muestra al acabar cada minuto (`Historial`); las dos
  clases están en `lib/setops_core/src/historial.h`, con tests nativos.
- La respuesta lleva como mucho 240 muestras (menos de 14 KiB) y se escribe a mano, sin
  `JsonDocument`; el servidor la envía sin copiarla.
- Pendiente de comprobar en una placa: la memoria libre con el búfer en uso
  (`diagnostico.memoria_minima_bytes` de `/api/estado`).

## Registro de arranques

A diferencia del historial, **el registro de los últimos arranques sí vive en la NVS** y
sobrevive a reinicios, cortes de luz y actualizaciones por WiFi. Lo sirve `GET
/api/registro` ([docs/api.md](../docs/api.md)) y `/api/estado` dice cuántos arranques
lleva en `diagnostico.arranques`.

- Clave `arranques`: el contador de arranques y un anillo con **los últimos 16**, cada uno
  con su número, el motivo (`encendido`, `perro_guardian`, `caida_tension`,
  `reinicio_pedido`, `panico` u `otro`) y cuánto estuvo encendida la placa. Es texto
  (`1;<contador>;<n>,<motivo>,<duración o ->;…`, menos de 1 KiB). Si no se puede leer
  —corrupto o de otro formato— el registro empieza vacío y el contador desde cero.
- Clave `uptime_s`: el último `uptime_s` guardado del arranque en curso. **Se escribe al
  arrancar (0, si no lo era ya), una vez por hora en marcha normal y antes de un reinicio
  pedido** (actualización por WiFi, cambio de configuración en el portal); nada más, para no gastar
  la flash: unas 8 800 escrituras de 4 bytes al año, repartidas por la NVS.
- Al arrancar, la placa cierra el arranque anterior con ese último `uptime_s` y escribe el
  registro una vez. Por eso la duración es **un mínimo**: un corte de luz o un perro
  guardián la dejan corta hasta en una hora (un arranque que cae antes de su primera hora
  sale con 0 s); un reinicio pedido la deja exacta.
- La lógica (anillo, texto de la NVS y JSON) es la clase `RegistroArranques` de
  `lib/setops_core/src/arranques.h`, con tests nativos (`test_arranques`).

## Ficha de la placa

`GET /api/placa` ([docs/api.md](../docs/api.md)) es la placa descrita por ella misma: el
chip, la red, el bus I²C con las direcciones que contestan, cada sensor (si se detecta, su
número de serie y sus fallos desde el arranque), cada salida y los pines que no están
libres. Solo informa: nada del lazo de control la mira.

- **El escaneo del bus** se hace al pedir la ficha y como mucho una vez por minuto (clase
  `EscaneoI2c` de `lib/setops_core/src/bus.h`). Lo lanza el servidor web desde `loop()`,
  después del ciclo del lazo, nunca dentro; son unos 25 ms y se corta a los 250 ms o al
  primer error del bus. Con el bus diagnosticado como averiado no se intenta.
- **Números de serie**: el del SHT45 se pide tras su primera lectura válida (comando
  `0x89`) y el del SCD40 al arrancar su medida, en reposo (`get_serial_number`, `0x3682`:
  midiendo no lo da). Si no se pueden leer no pasa nada: no cuentan como fallo del sensor.
  El de la DS18B20 es su código ROM.
- **Fallos**: `SeguimientoSensor::fallos_totales()` cuenta las lecturas fallidas desde el
  arranque; es aparte de la cuenta de fallos seguidos que da un sensor por caído, que no
  cambia. `fallos_de(codigo)` da la misma cuenta por código (sin respuesta, CRC, fuera de
  rango y saturado; suman el total): sale como `fallos_por_tipo`.
- **Caídas de la WiFi** (capacidad `diagnostico_red`, 0.26.0): `SeguimientoRed`
  (`lib/setops_core/src/placa.h`) cuenta en RAM, desde el arranque, las veces que se pierde
  la WiFi, lo que duró la última, el tiempo total sin red y las veces que el portal se
  abrió solo por falta de red; `red::atender()` la llama en cada vuelta. Sirve para saber
  si un hueco en el histórico de la web fue de la red o de la placa.
- **Recuperaciones del bus**: `DiagnosticoBus::recuperaciones()` cuenta las veces que
  `recuperar_bus()` ha liberado el I²C (`i2c.recuperaciones`).
- El JSON es `lib/setops_core/src/placa.*`, con tests nativos (`test_placa`); `src/main.cpp`
  lo rellena con los datos del ESP32 y los pines de la composición del arranque.

## Organización del código

| Ruta | Qué hay |
|---|---|
| `lib/setops_core/` | Lógica pura, sin Arduino: consignas y su validación, ajustes de la instalación (`ajustes.*`), tramas de los sensores, lector del sensor de temperatura y humedad en sus tres modelos (`clima.*`), segundo sensor de clima, solo informativo (`clima_2.*`), lazo de control (`control.*`), antirrebote del sensor de nivel del depósito (`deposito.*`), filtro y ritmo de la sonda del sustrato (`sustrato.*`), conversión y ritmo del sensor de luz (`bh1750.*`), filtro, calibración y fallos de las sondas de humedad del suelo (`suelo.*`), sondas de pH y de conductividad del agua (`agua.*`) y su protocolo (`ezo.*`), ciclo de trabajo del ventilador (`ventilador.*`), prueba de salidas (`prueba.*`), composición de la estación y tabla de pines (`composicion.*`, `funcion.*`, `pines.*`), riego (`riego.*`), historial de lecturas (`historial.*`), registro de arranques (`arranques.*`), ficha de la placa (`placa.*`) y escaneo del bus I²C (`bus.*`), secuencia del atomizador, estado, diagnóstico (motivo del reinicio y retraso del lazo, `diagnostico.*`), la API, las reglas de la actualización por WiFi (`ota.*`) y las del formulario del portal (`portal.*`). Es lo que cubren los tests nativos |
| `src/main.cpp` | Arranque y bucle principal; mide el tiempo entre ciclos del lazo, alimenta el historial, apunta cada arranque y guarda el uptime una vez por hora |
| `lib/setops_core/src/clima.*` | El sensor de temperatura y humedad en sus tres modelos (SHT45, SHT31, BME280): comandos, identidad, conversión y presión, sobre un bus abstracto |
| `src/bus_sensores.*` | Lectura por I²C, configuración del SCD40 y su recalibración, números de serie de los sensores y escaneo del bus para la ficha de la placa |
| `src/salidas.*` | Pines de los actuadores según la composición, con la polaridad de cada salida, el pulso de los atomizadores y el PWM de los ventiladores (LEDC) |
| `src/sonda_sustrato.*` | Bus de un hilo de la sonda del sustrato (OneWire y DallasTemperature): pide la conversión y la recoge sin bloquear |
| `src/red.*` | WiFi, mDNS y punto de acceso del portal |
| `src/servidor.*` | Servidor HTTP: API y páginas del portal |
| `src/almacen.*` | NVS: consignas (en `consignas`, unas que admite un firmware anterior al 0.32.0; las exactas, si difieren, en `consig_exac` y `noche_exac`, con los máximos en su propio grupo `maximos` para que el 0.32.0 no pierda las demás), ajustes de la instalación (calentador, altitud, autocalibración del CO₂, sensor de nivel del depósito, sonda del sustrato, potencia del ventilador; migra la clave antigua `calentador`), la polaridad de las salidas en su propia clave, nombre, WiFi, la contraseña de actualización, si protege también las escrituras de la API, el registro de arranques y el último uptime guardado |
| `src/actualizador.*` | Actualización por WiFi: escritura en la partición libre y confirmación del firmware nuevo |
| `tools/ota.sh` | Sube un firmware a una estación por WiFi |
| `tools/imagen-completa.sh` | Genera la imagen completa para flashear desde cero en `0x0` |
| `tools/pila_firmware.py` | Al compilar, falla si una función reserva demasiada pila (ver «Pila») |
| `tools/tamano_firmware.py` | Al compilar, imprime el tamaño del binario y falla si pasa del 90 % de su partición (ver «Tamaño del firmware») |
| `tools/avisos-terceros.mjs`, `licencias/` | Genera los avisos de licencias de terceros y la fuente del núcleo que van en cada Release, a partir de los paquetes con los que compila PlatformIO |
| `include/config.h` | Versión (`SETOPS_VERSION`, igual que en `lib/setops_core/library.json`) y pines |
| `test/` | Tests nativos (Unity): `test_consignas`, `test_sensores`, `test_clima`, `test_control`, `test_atomizador`, `test_api`, `test_ota`, `test_diagnostico`, `test_ajustes`, `test_polaridad`, `test_portal`, `test_bus`, `test_historial`, `test_arranques`, `test_deposito`, `test_sustrato`, `test_bh1750`, `test_suelo`, `test_agua`, `test_riego`, `test_secado`, `test_frio`, `test_co2`, `test_placa`, `test_composicion`, `test_pines`, `test_salidas_extra`, `test_desacuerdo` |
