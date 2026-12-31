# setops

Cajas de cultivo de setas y plantas que se cuidan solas. Cada caja lleva un ESP32 que mantiene
la humedad, el aire fresco (CO₂), la temperatura y, si la tiene, la luz, y una web local y sin
cuenta las sigue y las ajusta: clima en vivo, histórico, cultivos con su diario, recetas y
alertas. Tantas cajas como quieras, todo en tu red y libre, con licencia MIT.

| Qué cultivas | La caja | Qué hace sola |
|---|---|---|
| **Setas** (gírgola, shiitake, melena de león…) | Con niebla, ventilador con HEPA y calentador: la más completa | De la incubación a la última oleada: humedad, CO₂ y temperatura de cada fase |
| **Esquejes y plantel** | Propagador con cúpula | Calor, horas de luz y paso a paso hasta endurecer |
| **Microgreens y brotes** | Bandejas bajo una tira LED | Aire contra el moho, luz por fase y aviso de siega |
| **Plantas** (aromáticas, hoja, fruto) | Armario con luz y extracción | Fotoperiodo, máximos de calor y humedad, y riego opcional |
| **Plantas de clima delicado** (orquídeas, carnívoras, helechos, cactus de semilla, planta que sale de in vitro) | El armario, con niebla si piden humedad y un aparato de frío si piden noches frescas | Día y noche distintos, fases por época del año, destete poco a poco y aviso de lo que las daña |

Para las de clima delicado hay fichas de serie con sus fuentes, y también lo que la caja **no**
alcanza: no enfría por debajo de 8 °C (el reposo invernal de una carnívora se pasa fuera de la caja,
y el enoki no cabe), sin aparato de frío no baja de la temperatura de la habitación, y por encima
del 95 % de humedad el sensor ya no distingue (helechos membranosos, injertos). El detalle, en
[docs/especies-delicadas.md](docs/especies-delicadas.md).

Cada caja lleva las piezas que haga falta y nada más: listas y esquemas de las cuatro, en la
[guía de construcción](https://setops.devenirmovimiento.es/construir).

**Demo**: [setops.devenirmovimiento.es](https://setops.devenirmovimiento.es), con datos de
ejemplo y estaciones simuladas, de solo lectura.

## Cómo empezar

El recorrido entero, paso a paso, está en la propia web: **[Cómo
empezar](https://setops.devenirmovimiento.es/empezar)** (en una instalación, `/empezar`). En corto:

1. **La caja.** Elige una y móntala con la [guía de construcción](https://setops.devenirmovimiento.es/construir),
   graba el firmware desde el navegador con el
   [instalador](https://devenirmovimiento.github.io/setops/instalar/) y ponle la WiFi: sin ella,
   la placa abre su propia red, `setops-` y cuatro letras, con su portal en `http://192.168.4.1/`.
   Desde ahí la caja se regula sola.
2. **Dónde ves y manejas tus cajas.** La web de setops corre en un equipo de tu red:
   - **En tu servidor, con Docker** (un mini PC, una Raspberry Pi, un NAS): baja `instalar.sh`,
     **léelo** y ejecútalo. Pregunta lo justo, baja la última versión publicada y la arranca con
     Docker Compose; luego la web avisa de las versiones nuevas y, con el actualizador, se
     actualiza con un botón. Detalle en «Instalar desde lo publicado» de
     [web/README.md](web/README.md).

     ```sh
     curl -fsSLO https://raw.githubusercontent.com/devenirmovimiento/setops/main/instalar.sh
     less instalar.sh
     sh instalar.sh
     ```

   - **En Home Assistant, como app** (HA OS o Supervised, amd64 o aarch64): la misma web en la
     barra lateral y, con el add-on Mosquitto, las cajas y sus cultivos como entidades. En
     **Ajustes › Apps › Instalar app › ⋮ › Repositorios**, añade
     `https://github.com/devenirmovimiento/setops` (o
     [ábrelo en tu Home Assistant](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fdevenirmovimiento%2Fsetops)),
     instala **setops** y ábrelo desde la barra. Detalle en
     [docs/home-assistant.md](docs/home-assistant.md).
   - **Solo la caja (próximamente).** Hoy la caja ya se regula sola sin la web, pero ajustarla
     (composición, calibración del CO₂, consignas, actualizaciones) necesita la web. Una versión
     futura del firmware traerá esas pantallas en la propia placa.

   Las dos primeras no se excluyen: con Home Assistant Container o Core, o en otro equipo,
   instala la web con Docker y dile a `instalar.sh` la dirección de tu broker MQTT; las cajas
   salen igual como entidades.
3. **Después de instalar.** Da de alta la estación en **Sistema › Estaciones** (en la app de
   Home Assistant aparece sola por mDNS; con Docker, por su IP), sigue los «Primeros pasos» del
   panel y acaba la puesta en marcha de la guía: composición, prueba de salidas, altitud y
   calibración del CO₂ y una prueba de 48 horas.

**¿Te han dado una caja ya montada, o vas a entregar una tuya?** Viene con su composición,
sus ajustes y sus consignas: basta con ponerle tu WiFi, darla de alta y fijar tu contraseña de
actualización. Los pasos de quien entrega y de quien recibe, en [docs/traspaso.md](docs/traspaso.md).

Sin Docker ni Home Assistant, desde un clon del repositorio: `scripts/actualizar.sh` y
[web/README.md](web/README.md).

## Piezas del sistema

```
 caja 1 ─ ESP32 ─┐                          ┌─ clima en vivo y consignas
 caja 2 ─ ESP32 ─┼─ WiFi (LAN, HTTP) ─ web ─┼─ histórico (SQLite)
   …             │   (Docker o app de HA)   ├─ cultivos, recetas y alertas
 caja N ─ ESP32 ─┘                          └─ entidades de Home Assistant (MQTT, opcional)
```

- **`firmware/`**: PlatformIO + framework Arduino para ESP32 DevKit de 38 pines.
  Cada estación funciona sola aunque la web esté apagada: el lazo de control corre en
  el ESP32 y las consignas quedan en su memoria (NVS). El ciclo día y noche de consignas lo
  lleva la placa desde el firmware 0.27.0 (sigue cambiando de tramo con la web parada). Lo que
  sí depende de la web son los cambios de fase programados (y, con un firmware anterior, ese
  ciclo): con la web parada, la caja se queda con las últimas consignas que recibió. Expone una
  API HTTP JSON en la LAN y se anuncia por mDNS (`setops-<nombre>.local`, servicio
  `_setops._tcp`). El contrato de esa API está en [docs/api.md](docs/api.md). Cómo flashear y
  actualizar una placa: [firmware/README.md](firmware/README.md).
- **`web/`**: Next.js (App Router, TypeScript), con la base en SQLite. Descubre o da de alta
  estaciones por IP o mDNS, guarda el histórico, cambia las consignas y lleva los cultivos.
  Corre con Docker, como app de Home Assistant o con Node (`npm start`), e incluye un
  simulador de estación para desarrollar sin hardware. La guía de construcción, de la caja
  vacía a la caja en marcha, está en la propia web (`/construir`). Detalle:
  [web/README.md](web/README.md).
- **`especies/`**: especies compartidas, cada una con sus recetas y sus perfiles en un archivo que
  se importa en la web, y [cómo proponer la tuya](especies/README.md).
- **`home-assistant/`**: la app de Home Assistant ([docs/home-assistant.md](docs/home-assistant.md)).
- **`docs/`**: [materiales, pines y esquemas de conexión](docs/hardware.md), la
  [API entre firmware y web](docs/api.md), la [API de lectura de la web](docs/api-web.md)
  para integraciones, la [solución de problemas y el mantenimiento](docs/problemas.md) y la
  [hoja de ruta](docs/roadmap.md). Lo que cambia en cada versión, en [CHANGELOG.md](CHANGELOG.md).

**Red**: la web tiene que poder llegar a las estaciones (HTTP, puerto 80); las estaciones
no necesitan llegar a la web, porque la conexión nunca la inician ellas.

## Estado y hoja de ruta

El firmware y la web se publican por separado, cada uno con sus
[versiones](https://github.com/devenirmovimiento/setops/releases) y lo que cambia en
[CHANGELOG.md](CHANGELOG.md). Los dos tienen tests, y la web se prueba además con un
simulador de estación. Lo que falta por probar con hardware de verdad (el lazo de control y
las salvaguardas en banco, la primera caja montada durante 48 horas…), lo que falta por hacer
y lo que se ha descartado está en la [hoja de ruta](docs/roadmap.md).

## Contribuir y seguridad

Cómo montar el entorno y qué comprobar antes de un PR: [CONTRIBUTING.md](CONTRIBUTING.md).
Cómo se publica una versión: [docs/publicar.md](docs/publicar.md). Qué protege el sistema, qué
no y cómo avisar de un fallo: [SECURITY.md](SECURITY.md).

## Licencia

- **Código** (`firmware/`, `web/`, `scripts/`): [MIT](LICENSE).
- **Documentación** (`docs/`, los README, la guía de construcción, esquemas e imágenes):
  [CC BY-SA 4.0](docs/LICENSE).

Las dependencias de terceros conservan sus propias licencias. Lo que se publica las lleva
consigo: cada Release del firmware incluye `LICENSE`, `AVISOS-DE-TERCEROS.txt` (lo genera
`firmware/tools/avisos-terceros.mjs`) y la fuente del núcleo Arduino-ESP32, que es
LGPL-2.1 y va enlazado de forma estática; la imagen de la web lleva en `/app` el
`LICENSE` y los avisos de sus paquetes de npm (`web/scripts/avisos-terceros.mjs`). Como
la imagen se construye con `web/` de contexto, `web/LICENSE` es una copia de la de la
raíz; un test comprueba que no se separan.

## Control

| Actuador | Controla | Regla inicial |
|---|---|---|
| Atomizadores ultrasónicos | Humedad relativa (SHT45) | Histéresis: encender por debajo de la consigna − banda |
| Ventilador que mete aire por el filtro HEPA (sobrepresión), con salida pasiva enfrente | CO₂ (SCD40) | Ciclo mínimo de renovación + extra si CO₂ > consigna |
| Calentador de tela | Temperatura | Histéresis, con tiempo máximo encendido de seguridad |
| Luz (opcional) | Fotoperiodo | Horario en la placa, con brillo por PWM; se apaga si la caja se calienta de más |
| Extracción por un máximo (opcional) | Humedad y temperatura altas | El mismo ventilador, al pasar el máximo de las consignas |
| Deshumidificador (opcional) | Humedad alta | Al pasar el máximo, si ventilar no basta; nunca a la vez que la niebla |
| Aparato de frío (opcional) | Temperatura alta | Al pasar el máximo, si ventilar no basta; nunca a la vez que el calentador ni a 8 °C o menos |
| Válvula de CO₂ (opcional, plantas) | CO₂ bajo | Pulsos cortos por debajo del mínimo, solo con luz y sin ventilar; nunca por encima de 1500 ppm |
| Bomba de riego (opcional) | Humedad del suelo | Dosis fija al secarse la tierra o a unas horas, con topes fijos |

Valores de partida para fructificación (gírgola u ostra, *Pleurotus*): HR 85–95 %,
CO₂ < 800 ppm, 18–24 °C. Para plantas, según la especie: la albahaca, por ejemplo, 24 °C, HR 60 %
y 16 h de luz. La web trae perfiles y recetas de los dos mundos, y cada caja tiene el suyo.

Hardware y lista de materiales: [docs/hardware.md](docs/hardware.md).
