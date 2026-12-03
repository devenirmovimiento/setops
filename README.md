# setops

Estaciones automatizadas de cultivo de setas: dos cajas de fructificación con un ESP32
que controla la humedad, el aire fresco y la temperatura, y una web en Next.js que se
ejecuta en local para monitorizarlas y ajustarlas.

## Piezas del sistema

```
 caja 1 ─ ESP32 ─┐                       ┌─ panel en tiempo real
                 ├─ WiFi (LAN, HTTP) ─── web Next.js local ─┼─ histórico (SQLite)
 caja 2 ─ ESP32 ─┘                       └─ consignas por caja
```

- **`firmware/`**: PlatformIO + framework Arduino para ESP32 DevKit de 38 pines.
  Cada estación funciona sola aunque la web esté apagada: el lazo de control corre en
  el ESP32 y las consignas quedan en su memoria (NVS). Expone una API HTTP JSON en la LAN
  y se anuncia por mDNS (`setops-<nombre>.local`, servicio `_setops._tcp`). El contrato
  de esa API está en [docs/api.md](docs/api.md).
- **`web/`**: Next.js (App Router, TypeScript). Se ejecuta en local con `npm run dev` o
  `npm start`, o en un servidor como contenedor Docker (`web/Dockerfile`). Descubre o da de alta estaciones por IP o mDNS, guarda el histórico en
  SQLite y permite cambiar las consignas. Incluye un simulador de estación para desarrollar
  sin hardware. La guía de construcción dentro de la web está **pendiente**. Instalación:
  [web/README.md](web/README.md).
- **`docs/`**: [materiales y pines](docs/hardware.md), la
  [API entre firmware y web](docs/api.md) y la [hoja de ruta](docs/roadmap.md).
- **CI**: el proyecto no usa GitHub Actions. Un verificador propio, fuera del repo,
  comprueba cada PR y cada push a `main` y publica el resultado como estado de commit
  `ci/propio`: compila el firmware (`pio run -e esp32dev`) y pasa sus tests nativos
  (`pio test -e native`), y en la web pasa `npm run typecheck`, `lint`, `test` y `build`.
  Son los mismos comandos de [AGENTS.md](AGENTS.md): ejecútalos en local antes de abrir
  un PR.

**Red**: la web tiene que poder llegar a las estaciones (HTTP, puerto 80); las estaciones
no necesitan llegar a la web, porque la conexión nunca la inician ellas.

## Estado y hoja de ruta

El firmware y la web tienen tests, y la web se prueba con un simulador de estación. El firmware se ha flasheado en
una placa real, todavía sin sensores ni actuadores cableados: el control no está probado
con hardware. Lo que falta y lo que se ha descartado está en
[docs/roadmap.md](docs/roadmap.md).

## Control

| Actuador | Controla | Regla inicial |
|---|---|---|
| Atomizadores ultrasónicos | Humedad relativa (SHT45) | Histéresis: encender por debajo de la consigna − banda |
| Ventilador de extracción + entrada con filtro HEPA | CO₂ (SCD40) | Ciclo mínimo de renovación + extra si CO₂ > consigna |
| Calentador de tela | Temperatura | Histéresis, con tiempo máximo encendido de seguridad |

Valores de partida para fructificación (gírgola u ostra, *Pleurotus*): HR 85–95 %,
CO₂ < 800 ppm, 18–24 °C. Cada caja tiene su propio perfil.

Hardware y lista de materiales: [docs/hardware.md](docs/hardware.md).
