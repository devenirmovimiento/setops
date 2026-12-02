# Firmware de la estación

PlatformIO + framework Arduino para un ESP32 DevKit de 38 pines (`esp32dev`). Lee el
SHT45 y el SCD40 por I²C, controla atomizadores, ventilador y calentador, guarda las
consignas en NVS, se anuncia por mDNS y sirve la API HTTP de [docs/api.md](../docs/api.md). Cableado y pines: [docs/hardware.md](../docs/hardware.md).

> **Estado (0.2.0)**: el lazo de control está en marcha y no necesita ni la web ni la
> WiFi. Todavía no se ha probado en una placa real con actuadores conectados.

## Requisitos

- [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/) (`pio`).
  La primera compilación descarga la cadena de herramientas del ESP32 y ArduinoJson.
- Cable USB de datos. La placa lleva un CP2102: en Linux aparece como `/dev/ttyUSB0`
  (tu usuario debe estar en el grupo `dialout`); en Windows y macOS hace falta el
  controlador de Silicon Labs.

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
[setops] Firmware 0.2.0
[setops] Estación «b2c3», MAC 24:6F:28:A1:B2:C3
[red] Conectada: http://192.168.1.57/api/info (setops-b2c3.local)
```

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
   calentador. Pulsa «Guardar y reiniciar».
4. La estación se reinicia, se conecta y responde en `http://setops-<nombre>.local/api/info`.

Para **cambiar** la WiFi o el nombre más adelante, mantén pulsado el botón **BOOT**
3 segundos: el portal se abre durante 5 minutos aunque la estación esté conectada.

Mientras el portal está abierto la estación sigue midiendo y reintenta la red guardada
cada 30 s (si nadie está conectado al portal); en cuanto vuelve la WiFi, el portal se
cierra solo. Un corte del router no desconfigura nada.

### Con `secrets.h` (opcional, para el primer arranque)

```sh
cp include/secrets.example.h include/secrets.h
```

Edita `WIFI_SSID` y `WIFI_CLAVE` y flashea. Git ignora `secrets.h`; sin él el firmware
compila igual. Solo se usa si en el portal no se ha guardado ninguna red. El mismo
archivo permite poner contraseña a la red del portal (`PORTAL_CLAVE`), que si no es
abierta: quien esté cerca mientras el portal está abierto puede cambiar la WiFi y el
nombre de la estación, pero no las salvaguardas.

## Comprobar que funciona

```sh
avahi-browse -rt _setops._tcp                 # descubrimiento por mDNS (Linux)
curl http://setops-caja1.local/api/info
curl http://setops-caja1.local/api/estado
curl -X PUT -H 'Content-Type: application/json' \
     -d '{"humedad":{"objetivo_pct":92}}' http://setops-caja1.local/api/consignas
```

Con un sensor desenchufado, `/api/estado` sigue respondiendo `200`: ese sensor sale con
`ok: false`, sus valores en `null` y una entrada en `fallos`. Nunca devuelve ceros.

## Qué hace con los sensores

- **SHT45** (0x44): una medida cada 2 s. Es la temperatura y la humedad de control. Si
  pasa 60 s seguidos al 100 % se da por condensado (`saturado`): deja de valer y el
  firmware enciende su calentador interno 1 s por minuto hasta que se recupera,
  descartando las lecturas de los 20 s siguientes a cada pulso.
- **SCD40** (0x62): medida periódica, un dato cada 5 s. Si deja de dar datos (p. ej.
  porque perdió la alimentación un momento) se vuelve a arrancar solo.
- Todas las tramas llevan CRC y se comprueba. Una lectura con más de 30 s no vale.

## Qué hace con los actuadores

El lazo decide cuatro veces por segundo con las consignas guardadas (las reglas y los
motivos, en [docs/api.md](../docs/api.md)):

- **Atomizadores**: histéresis sobre la HR del SHT45. Los dos a la vez.
- **Ventilador**: una renovación de aire por periodo (la primera, al arrancar) y extra
  mientras el CO₂ del SCD40 pase del máximo. Todo o nada, sin PWM.
- **Calentador**: histéresis sobre la temperatura del SHT45, solo si la caja lo lleva.

Salvaguardas, que no se pueden desactivar desde la API:

- Al arrancar todas las salidas quedan apagadas y solo se pone en marcha la renovación.
- Sin SHT45 (caído, saturado o con lecturas viejas) no hay ni niebla ni calor. Sin
  SCD40 el ventilador se queda en la renovación mínima.
- Cada actuador tiene un tiempo máximo encendido y después descansa la pausa. El tiempo
  se acumula aunque haya cortes breves.
- Si el bucle principal se cuelga, el perro guardián reinicia la placa a los 30 s
  (`PERRO_GUARDIAN_MS`).

Si la placa de los atomizadores no nebuliza al recibir alimentación y pide pulsar su
botón, pon `ATOMIZADOR_POR_PULSO = true` en `include/config.h`: tras alimentarla, el
firmware le da un pulso por un segundo pin. Cableado en [docs/hardware.md](../docs/hardware.md).

## Organización del código

| Ruta | Qué hay |
|---|---|
| `lib/setops_core/` | Lógica pura, sin Arduino: consignas y su validación, tramas de los sensores, lazo de control (`control.*`), secuencia del atomizador, estado y la API. Es lo que cubren los tests nativos |
| `src/main.cpp` | Arranque y bucle principal |
| `src/bus_sensores.*` | Lectura por I²C |
| `src/salidas.*` | Pines de los actuadores |
| `src/red.*` | WiFi, mDNS y punto de acceso del portal |
| `src/servidor.*` | Servidor HTTP: API y páginas del portal |
| `src/almacen.*` | NVS: consignas, nombre, WiFi y si hay calentador |
| `include/config.h` | Versión y pines |
| `test/` | Tests nativos (Unity): `test_consignas`, `test_sensores`, `test_control`, `test_atomizador`, `test_api` |
