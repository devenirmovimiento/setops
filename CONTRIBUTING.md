# Cómo contribuir

setops es un proyecto en español: la interfaz, los comentarios del código, los mensajes
de commit y la documentación van en español. Las reglas del proyecto, para personas y
para agentes, están en [AGENTS.md](AGENTS.md). Un fallo de seguridad no se avisa en un
issue: mira [SECURITY.md](SECURITY.md).

## Montar el entorno

No hace falta hardware: la lógica del firmware se prueba en el PC y la web, con un
simulador de estación.

**Firmware** (`firmware/`): [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/)
(`pio`). Los tests nativos necesitan además un compilador de C++ del sistema (GCC o
Clang). La primera compilación descarga la cadena de herramientas del ESP32. Cómo
flashear una placa, en [firmware/README.md](firmware/README.md).

**Web** (`web/`): Node.js 22.13 o posterior. Detalles en [web/README.md](web/README.md).

```sh
cd web
npm install
npm run simulador     # estaciones falsas
npm run dev           # en otra terminal: http://localhost:3000
```

## Comprobaciones antes de abrir un PR

El proyecto no usa GitHub Actions: un verificador propio, fuera del repositorio, pasa en cada
PR y en cada push a `main` los comandos de abajo y publica el resultado como estado de commit
`ci/propio`. Ejecútalos antes en tu equipo.

```sh
# en firmware/
pio run -e esp32dev          # compila
pio test -e native           # tests de la lógica de control

# en web/
npm run typecheck
npm run lint
npm test
npm run build

# en la raíz
node scripts/comprobar-version.mjs
node scripts/comprobar-version.mjs --base origin/main   # si tocas el firmware
```

Si tocas el comportamiento de la web de cara a una estación, pasa también
`npm run test:e2e` en `web/`. Sin Chromium (`npx playwright install chromium`) sus pruebas con
navegador se saltan y lo dicen al final; con `SETOPS_E2E_NAVEGADOR=obligatorio npm run test:e2e`
fallan en vez de saltarse, que es como hay que correrlas para darlas por buenas. `npm test` fija
la zona horaria a `Europe/Madrid`: tus tests no deben depender de la de tu máquina (detalle en
«Comprobaciones» de [web/README.md](web/README.md)).

## Publicar una versión

Las versiones del firmware y de la web las publica a mano quien mantiene el proyecto, con
`scripts/publicar.sh`: qué archivos llevan la versión, cómo se comprueban y los pasos, en
[docs/publicar.md](docs/publicar.md).

## Reglas

- **El contrato entre firmware y web es [docs/api.md](docs/api.md).** Si cambias uno de
  los dos lados, actualiza ese documento y el otro lado en el mismo PR.
- **La estación funciona sin la web**: el control vive en el ESP32; la web solo lee,
  guarda histórico y cambia consignas.
- **Seguridad física**: todo actuador que caliente o moje lleva un tiempo máximo
  encendido y se apaga si fallan los sensores. No quites esas salvaguardas.
- **La web es local**: sin servicios en la nube obligatorios. La base de datos es SQLite
  y las migraciones se aplican solas al arrancar.
- Un cambio en `firmware/src`, `firmware/lib` o `firmware/include` sube la versión del
  firmware en el mismo PR (parche si no cambia nada más: `0.4.0` → `0.4.1`).
- Si cambias hardware, pines o materiales, actualiza [docs/hardware.md](docs/hardware.md).
- Lo que cambie para quien usa el firmware o la web se anota en «Sin publicar» de
  [CHANGELOG.md](CHANGELOG.md), y lo que cierre un punto de la
  [hoja de ruta](docs/roadmap.md) marca su casilla.
- No subas secretos ni datos de tu red (contraseñas, tokens, SSID, `secrets.h`, bases de
  datos).

## Estilo

- Español claro y directo, con tildes en textos y comentarios. Los campos de la API van
  en `snake_case` y sin tildes ([docs/api.md](docs/api.md), «Convenciones»).
- Sigue el estilo del código que haya alrededor y haz cambios pequeños y enfocados.
- La lógica nueva lleva tests: la del firmware, en `firmware/lib/setops_core` (sin
  Arduino) con sus tests nativos; la de la web, en `web/tests/`.
- Mensajes de commit en español, diciendo qué parte tocan, p. ej.
  `Web: exportar el histórico a CSV` o `Firmware y web: ...`.

## Licencia de las contribuciones

Al enviar una contribución aceptas que se publique con la licencia de la parte que
modifica: [MIT](LICENSE) para el código y [CC BY-SA 4.0](docs/LICENSE) para la
documentación (ver «Licencia» en el [README](README.md)).
