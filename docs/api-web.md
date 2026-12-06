# API de lectura de la web (`/api/v1`)

La web ofrece una API JSON de **solo lectura** para integraciones (Home Assistant, Node-RED,
un script): la lista de estaciones, el estado en vivo de cada una y su histórico, las tareas pendientes, y las métricas para
Prometheus (en texto, no en JSON). No es el
contrato entre el firmware y la web, que está en [api.md](api.md); esta API la sirve la web
y solo la web.

- **Nunca pregunta a una estación.** El estado en vivo sale de la memoria del recolector
  de la web, que ya sondea cada caja cada 10 s, y lo demás (consignas, alertas, cultivos,
  histórico) de su SQLite. Da igual cada cuánto pregunte la integración: las estaciones
  reciben la misma carga. El precio es que el dato puede tener hasta unos 10 s; cada
  respuesta dice su antigüedad en `edad_dato_s`.
- **Solo `GET`** (y `HEAD`). Cualquier otro método responde `405` con `Allow: GET, HEAD`.
  Para cambiar consignas está el panel.
- Todas las respuestas llevan `Cache-Control: no-store`.
- Nombres de campo en español y `snake_case`, con la unidad en el nombre (`_c`, `_pct`,
  `_ppm`, `_kpa`, `_s`, `_g`), como en [api.md](api.md). Las fechas van en ISO 8601 UTC
  (`2026-12-04T12:00:00.000Z`) salvo en el histórico, donde `t` son segundos Unix.

## Acceso

Depende de dos variables de entorno de la web, las dos opcionales:

| `SETOPS_CLAVE` | `SETOPS_API_TOKEN` | Quién puede leer `/api/v1` |
|---|---|---|
| no | no | Cualquiera que llegue al puerto, como el resto de la web. |
| sí | no | Solo con la sesión de la web (la cookie que da `/entrar`). |
| sí | sí | Con `Authorization: Bearer <token>` **o** con la sesión. |
| no | sí | Cualquiera, como el resto de la web; pero un `Bearer` con otro token da `401`. |

- El token se compara en tiempo constante. Un `Bearer` con un token equivocado da `401`
  aunque además haya una sesión válida, para que una integración mal configurada se note.
- El token **solo** abre estas rutas: no da acceso a las páginas, ni a `GET /api/copia`, ni
  a la exportación CSV, ni a ninguna acción. Con `SETOPS_CLAVE`, todo eso sigue pidiendo la
  sesión.
- Ni el token ni la contraseña se escriben en el registro ni aparecen en las respuestas.
- Elige un token largo y aleatorio, por ejemplo con `openssl rand -hex 32`, y no lo
  reutilices en otro sitio. Sin TLS viaja en claro por la red, como la contraseña (ver
  «Contraseña de acceso» en [web/README.md](../web/README.md)).

Sin acceso, la respuesta es:

```http
HTTP/1.1 401 Unauthorized
Cache-Control: no-store
WWW-Authenticate: Bearer realm="setops"

{"error":"no_autorizado","mensaje":"Hace falta el token de la API (Authorization: Bearer) o una sesión en la web."}
```

## `GET /api/v1/estaciones`

Todas las estaciones dadas de alta, ordenadas por nombre, con su conexión y un resumen.

```sh
curl -H "Authorization: Bearer $SETOPS_API_TOKEN" http://setops.lan:3000/api/v1/estaciones
```

```json
{
  "generado_en": "2026-12-04T12:00:00.000Z",
  "estaciones": [
    {
      "id": 1,
      "nombre": "caja1",
      "nombre_red": "caja1",
      "mac": "24:6F:28:AA:BB:01",
      "conexion": "conectada",
      "ultimo_dato": "2026-12-04T11:59:56.000Z",
      "edad_dato_s": 4,
      "resumen": {
        "temperatura_c": 20.4,
        "humedad_pct": 88.1,
        "co2_ppm": 650,
        "vpd_kpa": 0.284,
        "en_pausa": false,
        "alertas_activas": 1,
        "cultivo": { "nombre": "Ostra gris", "dia": 3 },
        "cultivos_en_curso": 1
      }
    }
  ]
}
```

| Campo | Qué es |
|---|---|
| `nombre`, `nombre_red` | `nombre` es el que se ve en la web, que puede ser uno puesto a mano («Caja 1 · Gírgola»); `nombre_red`, el de la placa, con el que se anuncia (`setops-<nombre_red>.local`). Sin nombre puesto a mano son iguales. |
| `conexion` | `conectada` (respondió hace menos de 25 s), `desconectada` o `comprobando` (la web aún no la ha sondeado desde que arrancó). |
| `ultimo_dato` | Hora de la última respuesta buena de la estación; `null` si no ha respondido nunca desde que arrancó la web. |
| `edad_dato_s` | Segundos desde `ultimo_dato`; `null` sin dato. |
| `resumen.temperatura_c`, `humedad_pct`, `co2_ppm` | Valores de control (los que usa el lazo, ver [api.md](api.md)); `null` si falta el sensor o el dato. |
| `resumen.vpd_kpa` | Déficit de presión de vapor, calculado por la web de la temperatura y la humedad. |
| `resumen.en_pausa` | La caja está en pausa de mantenimiento. |
| `resumen.alertas_activas` | Número de alertas activas de la estación. |
| `resumen.cultivo` | Cultivo en curso (`nombre` y `dia`, contando desde 0 el día que empezó, en la zona de `SETOPS_TZ`) o `null`. Si la caja tiene varios, el que manda en sus consignas. |
| `resumen.cultivos_en_curso` | Cuántos cultivos en curso hay en la caja (una caja admite varios). |

Con la estación desconectada, los valores son los del último dato que dio: mira
`conexion` y `edad_dato_s` antes de fiarte de ellos.

## `GET /api/v1/estaciones/<id>`

Estado en vivo de una estación. `404` (`{"error":"no_encontrada",…}`) si no existe.

```json
{
  "id": 1,
  "nombre": "caja1",
  "nombre_red": "caja1",
  "mac": "24:6F:28:AA:BB:01",
  "version_firmware": "0.4.0",
  "generado_en": "2026-12-04T12:00:00.000Z",
  "conexion": "conectada",
  "ultimo_dato": "2026-12-04T11:59:56.000Z",
  "edad_dato_s": 4,
  "uptime_s": 86400,
  "wifi_rssi_dbm": -61,
  "control": {
    "temperatura_c": 20.4,
    "humedad_pct": 88.1,
    "co2_ppm": 650,
    "vpd_kpa": 0.284,
    "punto_rocio_c": 18.4
  },
  "actuadores": {
    "atomizador_a": { "instalado": true, "encendido": true, "motivo": "bajo_consigna", "encendido_s": 42, "bloqueo_restante_s": 0 },
    "atomizador_b": { "instalado": true, "encendido": false, "motivo": "en_consigna", "encendido_s": 0, "bloqueo_restante_s": 0 },
    "ventilador": { "instalado": true, "encendido": false, "motivo": "en_consigna", "encendido_s": 0, "bloqueo_restante_s": 0, "potencia_pct": 0 },
    "calentador": { "instalado": true, "encendido": false, "motivo": "en_consigna", "encendido_s": 0, "bloqueo_restante_s": 0 }
  },
  "pausa": { "activa": false, "restante_s": 0 },
  "fallos": [],
  "consignas": {
    "humedad": { "objetivo_pct": 90, "banda_pct": 5 },
    "co2": { "maximo_ppm": 800 },
    "temperatura": { "objetivo_c": 21, "banda_c": 1.5 },
    "renovacion": { "periodo_s": 900, "duracion_s": 60 },
    "tiempos_maximos": { "atomizadores_s": 120, "ventilador_s": 900, "calentador_s": 600, "pausa_s": 300 }
  },
  "consignas_leidas_en": "2026-12-04T11:59:30.000Z",
  "avisos": [],
  "alertas_activas": [
    {
      "id": 7,
      "regla": "humedad",
      "clave": "",
      "gravedad": "aviso",
      "titulo": "Humedad baja",
      "mensaje": "La humedad lleva 30 min por debajo de la consigna",
      "desde": "2026-12-04T11:30:00.000Z",
      "activada_en": "2026-12-04T11:50:00.000Z"
    }
  ],
  "cultivo": {
    "id": 3,
    "nombre": "Ostra gris",
    "especie": "Pleurotus ostreatus",
    "receta": null,
    "inicio": "2026-12-01T12:00:00.000Z",
    "dia": 3,
    "cosechado_g": 0
  },
  "cultivos": [
    {
      "id": 3,
      "nombre": "Ostra gris",
      "especie": "Pleurotus ostreatus",
      "receta": null,
      "inicio": "2026-12-01T12:00:00.000Z",
      "dia": 3,
      "cosechado_g": 0,
      "manda": true
    }
  ]
}
```

| Campo | Qué es |
|---|---|
| `conexion`, `ultimo_dato`, `edad_dato_s` | Como en la lista. |
| `version_firmware` | La del último estado; si no hay, la que se guardó al darla de alta. |
| `uptime_s`, `wifi_rssi_dbm` | Como en `/api/estado` de la estación; `null` sin dato. |
| `control` | Valores de control, más `vpd_kpa` (tres decimales) y `punto_rocio_c` (dos), calculados por la web. |
| `actuadores` | Uno por actuador, con su `motivo` (los códigos de [api.md](api.md): `en_consigna`, `bajo_consigna`, `renovacion`, `co2_alto`, `tiempo_maximo`, `sin_efecto`, `pausa`, `prueba`, `fallo_sensor`, `no_instalado`…). `potencia_pct` solo en el ventilador. Vacío si la estación no ha respondido nunca. |
| `pausa` | Pausa de mantenimiento; `null` si el firmware no la tiene o no hay dato. |
| `fallos` | Sensores que fallan y actuadores sin efecto (`sensor`, `codigo`, `mensaje`). |
| `consignas` | Las de la estación, con la misma forma que `GET /api/consignas` de [api.md](api.md); se releen cada minuto. `null` si aún no se han leído. |
| `avisos` | Lo que el panel muestra como aviso (desconexión, sensor sin lectura, riesgo de condensación…): `tipo`, `mensaje` y `grave`. No son alertas: no se notifican. |
| `alertas_activas` | Alertas activas de la estación (las que se notifican por los canales configurados). |
| `cultivo` | Cultivo en curso o `null`. `dia` cuenta desde 0. Si la caja tiene varios, el que manda en sus consignas. |
| `cultivos` | Todos los cultivos en curso de la caja, primero el que manda (`manda: true`): sus cambios de fase programados son los que cambian las consignas. Vacío sin cultivos. |

## `GET /api/v1/estaciones/<id>/historico?rango=24h|7d|30d|90d|1a`

Los puntos del histórico, agregados como en las gráficas del panel. Sin `rango`, `24h`.
Un rango que no es uno de esos da `400` (`{"error":"rango_invalido",…,"rangos":[…]}`), y
una estación que no existe, `404`.

| `rango` | Cubo de cada punto |
|---|---|
| `24h` | 1 min |
| `7d` | 10 min |
| `30d` | 30 min |
| `90d` | 3 h del reloj de `SETOPS_TZ` |
| `1a` | 1 día de `SETOPS_TZ` |

```json
{
  "id": 1,
  "nombre": "caja1",
  "rango": "24h",
  "cubo_s": 60,
  "desde_s": 1796299200,
  "hasta_s": 1796385600,
  "puntos": [
    {
      "t": 1796385540,
      "temperatura_c": 20.4,
      "humedad_pct": 88.1,
      "co2_ppm": 650,
      "hr_objetivo_pct": 90,
      "hr_banda_pct": 5,
      "co2_maximo_ppm": 800,
      "t_objetivo_c": 21,
      "t_banda_c": 1.5,
      "atomizador_a_on": 0.5,
      "atomizador_b_on": 0,
      "ventilador_on": 0,
      "calentador_on": 0
    }
  ]
}
```

- `t`: inicio del cubo en segundos Unix. Los cubos sin ninguna lectura no salen: un hueco
  entre dos `t` es tiempo sin datos.
- Las medidas son la media del cubo; las consignas (`hr_objetivo_pct`…), las que estaban en
  uso; `*_on`, la fracción del tiempo (0–1) que estuvo encendido cada actuador, o `null`
  si no estaba instalado.
- Es lo mismo que exporta el panel, sin agregar, en `exportar.csv`; para las lecturas por
  minuto de un periodo concreto, usa esa exportación desde la web.

## `GET /api/v1/tareas`

Las tareas **pendientes** (sin las hechas ni las de la papelera), en el orden de `/tareas`:
primero las que tienen fecha, de la más antigua a la más lejana, y al final las que no. Cada
una con su **urgencia**, calculada con el día de hoy en la zona de la web (`SETOPS_TZ`), y un
resumen de cuántas tocan, el mismo del contador de la barra lateral.

```json
{
  "generado_en": "2026-12-01T09:00:00.000Z",
  "zona": "Europe/Madrid",
  "resumen": { "vencidas": 1, "hoy": 1, "pendientes": 3 },
  "tareas": [
    {
      "id": 12,
      "tipo": "cultivo",
      "titulo": "Revisar si hay contaminación",
      "detalle": "De la receta «Gírgola», fase «Incubación».",
      "urgencia": "vencida",
      "vence": "2026-11-30",
      "repetir_dias": null,
      "cultivo": { "id": 4, "nombre": "Gírgola 1" },
      "estacion": { "id": 1, "nombre": "caja1" },
      "origen": "receta",
      "fase": "Incubación",
      "mantenimiento": null,
      "insumo": null,
      "creada_en": "2026-11-26T09:00:00.000Z"
    },
    {
      "id": 15,
      "tipo": "mantenimiento",
      "titulo": "Cambiar el filtro HEPA",
      "detalle": "Filtro HEPA: 512 h de ventilador desde la última vez; el recordatorio es a las 500 h de ventilador.",
      "urgencia": "hoy",
      "vence": "2026-12-01",
      "repetir_dias": null,
      "cultivo": null,
      "estacion": { "id": 1, "nombre": "caja1" },
      "origen": "mantenimiento",
      "fase": null,
      "mantenimiento": "filtro",
      "insumo": null,
      "creada_en": "2026-12-01T08:30:00.000Z"
    },
    {
      "id": 9,
      "tipo": "compra",
      "titulo": "Comprar paja de trigo",
      "detalle": "",
      "urgencia": "sin_fecha",
      "vence": null,
      "repetir_dias": null,
      "cultivo": null,
      "estacion": null,
      "origen": "manual",
      "fase": null,
      "mantenimiento": null,
      "insumo": null,
      "creada_en": "2026-11-20T17:12:00.000Z"
    }
  ]
}
```

- `urgencia`: `vencida` (su día ya pasó), `hoy`, `proxima` (más adelante) o `sin_fecha`.
- `vence`: el día en que toca, `AAAA-MM-DD` en la zona de la web (`zona`); `null` sin fecha.
- `tipo`: `cultivo`, `mantenimiento`, `compra`, `preparacion` o `general`.
- `repetir_dias`: cada cuántos días se repite (al marcarla hecha se crea la siguiente), o `null`.
- `cultivo` y `estacion`: a qué va ligada (la de un cultivo es también de su caja), o `null`.
- `origen`: `receta` (la creó una fase de la receta del cultivo, que va en `fase`),
  `mantenimiento` (la creó un aviso de mantenimiento vencido, cuyo tipo va en
  `mantenimiento`: `deposito`, `filtro`, `discos`, `calibracion_co2` o `limpieza`),
  `inventario` (la tarea de compra de un insumo que bajó de su mínimo, cuyo id va en
  `insumo`; su ficha es `/inventario/<insumo>`) o `manual`.
- `resumen.pendientes` cuenta todas las pendientes; `vencidas` y `hoy`, las que tocan.

## `GET /api/v1/metricas`

Todas las estaciones en el [formato de exposición de texto de
Prometheus](https://prometheus.io/docs/instrumenting/exposition_formats/)
(`Content-Type: text/plain; version=0.0.4; charset=utf-8`), con el mismo acceso que las
demás rutas (los errores `401` y `405` son el mismo JSON).

```text
# HELP setops_humedad_pct Humedad relativa de control, en %.
# TYPE setops_humedad_pct gauge
setops_humedad_pct{estacion="caja1"} 88.1
# HELP setops_actuador_encendido El actuador está encendido (1) o apagado (0).
# TYPE setops_actuador_encendido gauge
setops_actuador_encendido{estacion="caja1",actuador="atomizador_a"} 1
setops_actuador_encendido{estacion="caja1",actuador="ventilador"} 0
```

Todas las métricas son `gauge` y llevan la etiqueta `estacion` con el nombre. Si dos
estaciones se llaman igual, las dos llevan además `id`, para no repetir series.

| Métrica | Qué es |
|---|---|
| `setops_humedad_pct`, `setops_temperatura_c`, `setops_co2_ppm` | Valores de control. |
| `setops_vpd_kpa` | Déficit de presión de vapor, calculado por la web. |
| `setops_conectada` | `1` si respondió hace menos de 25 s, `0` si no. |
| `setops_actuador_encendido{actuador="…"}` | `1` encendido, `0` apagado; uno por actuador instalado. |
| `setops_alertas_activas` | Número de alertas activas. |
| `setops_wifi_rssi_dbm` | Señal WiFi. |
| `setops_uptime_segundos` | Tiempo en marcha de la placa. |
| `setops_edad_dato_segundos` | Segundos desde la última respuesta. |

Un valor desconocido **no se emite** (nunca `0` ni `NaN`); sus líneas `# HELP` y `# TYPE`
salen siempre. A diferencia del JSON, que conserva el último dato, con la estación
desconectada solo salen `setops_conectada` (0), `setops_alertas_activas` y
`setops_edad_dato_segundos`: así la gráfica muestra un hueco en vez de una línea plana. Si
la web aún no la ha sondeado desde que arrancó, solo sale `setops_alertas_activas`.

En `prometheus.yml`, con el token (sin `Bearer`) en un archivo que solo lea Prometheus:

```yaml
scrape_configs:
  - job_name: setops
    scrape_interval: 30s
    metrics_path: /api/v1/metricas
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/setops_token
    static_configs:
      - targets: ["setops.lan:3000"]
```

Si la web va sin `SETOPS_CLAVE` ni `SETOPS_API_TOKEN`, quita `authorization`. Con
`SETOPS_CLAVE` hace falta `SETOPS_API_TOKEN`: Prometheus no puede iniciar sesión.

## Ejemplo: sensores `rest` de Home Assistant

En `configuration.yaml`, con el token en `secrets.yaml` (`setops_api: "Bearer <token>"`):

```yaml
rest:
  - resource: http://setops.lan:3000/api/v1/estaciones/1
    scan_interval: 30
    headers:
      Authorization: !secret setops_api
    sensor:
      - name: "Caja 1 humedad"
        unique_id: setops_caja1_humedad
        value_template: "{{ value_json.control.humedad_pct }}"
        unit_of_measurement: "%"
        device_class: humidity
        state_class: measurement
        availability: "{{ value_json.conexion == 'conectada' }}"
      - name: "Caja 1 temperatura"
        unique_id: setops_caja1_temperatura
        value_template: "{{ value_json.control.temperatura_c }}"
        unit_of_measurement: "°C"
        device_class: temperature
        state_class: measurement
        availability: "{{ value_json.conexion == 'conectada' }}"
      - name: "Caja 1 CO2"
        unique_id: setops_caja1_co2
        value_template: "{{ value_json.control.co2_ppm }}"
        unit_of_measurement: "ppm"
        device_class: carbon_dioxide
        state_class: measurement
        availability: "{{ value_json.conexion == 'conectada' }}"
      - name: "Caja 1 VPD"
        unique_id: setops_caja1_vpd
        value_template: "{{ value_json.control.vpd_kpa }}"
        unit_of_measurement: "kPa"
        state_class: measurement
        availability: "{{ value_json.conexion == 'conectada' }}"
      - name: "Caja 1 alertas activas"
        unique_id: setops_caja1_alertas
        value_template: "{{ value_json.alertas_activas | count }}"
    binary_sensor:
      - name: "Caja 1 conectada"
        unique_id: setops_caja1_conectada
        value_template: "{{ value_json.conexion == 'conectada' }}"
        device_class: connectivity
      - name: "Caja 1 atomizador A"
        unique_id: setops_caja1_atomizador_a
        value_template: "{{ value_json.actuadores.atomizador_a.encendido }}"
        device_class: running
```

Una sola petición cada 30 s alimenta todos los sensores de la caja. Con `availability`, los
valores se marcan como no disponibles cuando la estación no responde, en vez de quedarse
con el último dato. Si la web va sin `SETOPS_CLAVE` ni `SETOPS_API_TOKEN`, quita `headers`.

## Límites

- El estado en vivo es el que tiene en memoria el proceso que atiende la petición. Con el
  recolector desactivado (`SETOPS_RECOLECTOR=no`), o en el proceso que no sondea durante
  un despliegue rodante (ver «Dos procesos sobre la misma base» en
  [web/README.md](../web/README.md)), las páginas preguntan a la estación al abrirse, pero
  esta API no: puede no tener dato (`conexion: "comprobando"`) o tenerlo viejo
  (`edad_dato_s` alto). El histórico no se ve afectado.
- Es la versión 1: se pueden añadir campos sin cambiar de versión, así que una integración
  debe ignorar los que no conozca. Quitar o cambiar uno sería `/api/v2`.
