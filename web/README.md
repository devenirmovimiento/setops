# setops — web

Web local para ver y gestionar las estaciones de setops: lista las estaciones de la red,
muestra su estado en tiempo real y guarda los datos en un SQLite del propio equipo. No
usa servicios en la nube ni cuentas. Next.js (App Router) y TypeScript.

Las estaciones funcionan sin la web: si la apagas, las cajas siguen controlando la
humedad, el CO₂ y la temperatura. La web habla con ellas por la API de
[`docs/api.md`](../docs/api.md).

## Requisitos

- **Node.js 22.13 o posterior** (22 LTS o 24 LTS). La base de datos usa el módulo
  `node:sqlite` que trae Node, así que no hay nada nativo que compilar.
- Las estaciones y el equipo que ejecuta la web, en la misma red local.

Al arrancar, Node avisa de que `SQLite is an experimental feature`: es normal en Node 22 y
no afecta al funcionamiento.

### Linux

Con el gestor de paquetes de la distribución o con [nvm](https://github.com/nvm-sh/nvm):

```sh
nvm install 22
```

Para que el equipo resuelva nombres `setops-caja1.local` hace falta Avahi con
`nss-mdns` (en Debian/Ubuntu: `sudo apt install avahi-daemon libnss-mdns`; en Fedora ya
viene). Si el cortafuegos filtra mDNS, ábrelo: `sudo firewall-cmd --add-service=mdns
--permanent && sudo firewall-cmd --reload` (Fedora) o `sudo ufw allow 5353/udp` (Ubuntu).

### macOS

Con [Homebrew](https://brew.sh): `brew install node@22`, o el instalador de
[nodejs.org](https://nodejs.org). mDNS (Bonjour) viene de serie. La primera vez que
arranques la web, macOS puede preguntar si permites conexiones entrantes a `node`:
acepta, o el descubrimiento automático no verá las estaciones.

### Windows

Instala Node 22 LTS desde [nodejs.org](https://nodejs.org) o con
`winget install OpenJS.NodeJS.LTS`. Los comandos de abajo valen igual en PowerShell. Al
arrancar, el Firewall de Windows preguntará si `node.exe` puede usar la red: permite
**redes privadas**, o no llegarán los anuncios mDNS. Windows 10 y 11 resuelven nombres
`.local`; si alguno no resuelve, da de alta la estación por IP.

## Instalar y arrancar

```sh
cd web
npm install
npm run build
npm start          # http://localhost:3000
```

Para desarrollar, con recarga en caliente: `npm run dev`.

Para otro puerto: `npm start -- -p 8080`. Para verla desde otros equipos de la LAN, abre
`http://<ip-de-este-equipo>:3000` (Next escucha en todas las interfaces).

### Base de datos y migraciones

No hay que preparar nada: al arrancar (`npm start` o `npm run dev`) la web crea
`web/datos/setops.db` si no existe y aplica las migraciones pendientes. Para guardarla en
otro sitio, define `SETOPS_DB` con la ruta del archivo:

```sh
SETOPS_DB=/var/lib/setops/setops.db npm start          # Linux y macOS
$env:SETOPS_DB="C:\setops\setops.db"; npm start       # Windows (PowerShell)
```

Las migraciones están en `src/lib/db/migraciones.ts`. Para cambiar el esquema se añade
una al final con el siguiente número; las ya publicadas no se tocan. Copia de seguridad:
basta con copiar `setops.db` con la web parada.

## Dar de alta estaciones

- **Automático**: mientras la web está en marcha escucha los anuncios mDNS
  `_setops._tcp` de la red y da de alta sola cada estación que aparece (o le actualiza la
  IP si cambió). El botón **Buscar en la red** hace lo mismo en el momento.
- **A mano**: escribe la IP (`192.168.1.40`) o el nombre (`setops-caja1.local`) y pulsa
  **Dar de alta**. La web lo comprueba con `GET /api/info` antes de guardarla.

Cada estación se identifica por su MAC: darla de alta dos veces no la duplica. Para
desactivar el descubrimiento automático (por ejemplo en un servidor sin mDNS):
`SETOPS_MDNS=no`.

## Simulador de estación

Para trabajar sin hardware, `npm run simulador` levanta estaciones falsas que sirven la
misma API que el firmware, con un lazo de control y unas salvaguardas que imitan las
reales, y se anuncian por mDNS:

```sh
npm run simulador                          # caja1 en el puerto 8081
npm run simulador -- --estaciones 2        # caja1 (8081) y caja2 (8082, sin calentador)
npm run simulador -- --fallo sht45         # con el SHT45 caído desde el arranque
npm run simulador -- --sin-mdns            # sin anunciarse: alta a mano con 127.0.0.1:8081
npm run simulador -- --ayuda
```

Con el simulador en marcha, arranca la web en otra terminal; en unos segundos aparecerán
las estaciones. Mientras corre, escribe `f sht45` o `f scd40` (y Enter) para hacer fallar
un sensor y `r sht45` / `r scd40` para recuperarlo.

## Comprobaciones

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

## Estructura

| Ruta | Qué hay |
|---|---|
| `src/app/` | Páginas y acciones de servidor |
| `src/lib/api-estacion/` | Cliente tipado de la API de la estación, tipos del contrato y validación de consignas |
| `src/lib/db/` | Conexión SQLite y migraciones |
| `src/lib/estaciones.ts` | Alta, listado y baja de estaciones |
| `src/lib/descubrimiento.ts` | Descubrimiento por mDNS |
| `src/instrumentation.ts` | Arranque: migraciones y descubrimiento |
| `simulador/` | Estación simulada (`npm run simulador`) |
| `tests/` | Tests con Vitest |

Las llamadas a las estaciones salen siempre del servidor de Next, nunca del navegador:
la estación no envía cabeceras CORS.
