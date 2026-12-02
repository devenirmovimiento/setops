# setops

Estaciones automatizadas de cultivo de setas: dos cajas de fructificación con un ESP32
que controla la humedad, el aire fresco y la temperatura, y una web en Next.js que se
ejecuta en local para monitorizarlas, ajustarlas y explicar cómo construir una.

## Piezas del sistema

```
 caja 1 ─ ESP32 ─┐                       ┌─ panel en tiempo real
                 ├─ WiFi (LAN, HTTP) ──► web Next.js local ─┼─ histórico (SQLite)
 caja 2 ─ ESP32 ─┘                       ├─ consignas por caja
                                         └─ guía de construcción
```

- **`firmware/`**: PlatformIO + framework Arduino para ESP32 DevKit de 38 pines.
  Cada estación funciona sola aunque la web esté apagada: el lazo de control corre en
  el ESP32 y las consignas quedan en su memoria (NVS). Expone una API HTTP JSON en la LAN
  y se anuncia por mDNS (`setops-<nombre>.local`, servicio `_setops._tcp`). El contrato
  de esa API está en [docs/api.md](docs/api.md).
- **`web/`**: Next.js (App Router, TypeScript). Se ejecuta en local con `npm run dev` o
  `npm start`, o en un servidor como contenedor Docker (`web/Dockerfile`). Descubre o da de alta estaciones por IP o mDNS, guarda el histórico en
  SQLite y permite cambiar las consignas. Incluye la guía de construcción y un simulador
  de estación para desarrollar sin hardware. Instalación: [web/README.md](web/README.md).
- **`docs/`**: hardware, cableado, la API entre firmware y web y decisiones de diseño.
- **CI** (`.github/workflows/ci.yml`): en cada PR y en cada push a `main`, GitHub Actions
  compila el firmware (`pio run -e esp32dev`) y pasa sus tests nativos (`pio test -e
  native`), y en la web pasa `npm run typecheck`, `lint`, `test` y `build` y construye la
  imagen Docker sin publicarla.

## Control

| Actuador | Controla | Regla inicial |
|---|---|---|
| Atomizadores ultrasónicos | Humedad relativa (SHT45) | Histéresis: encender por debajo de la consigna − banda |
| Ventilador de extracción + entrada con filtro HEPA | CO₂ (SCD40) | Ciclo mínimo de renovación + extra si CO₂ > consigna |
| Ventilador interior | Mezcla del aire | Ciclo de servicio fijo |
| Calentador de tela | Temperatura | Histéresis, con tiempo máximo encendido de seguridad |

Valores de partida para fructificación (gírgola u ostra, *Pleurotus*): HR 85–95 %,
CO₂ < 800 ppm, 18–24 °C. Cada caja tiene su propio perfil.

Hardware y lista de materiales: [docs/hardware.md](docs/hardware.md).
