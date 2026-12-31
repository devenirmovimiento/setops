# API de lectura de la web (`/api/v1`)

La web ofrece una API JSON de **solo lectura** para integraciones (Home Assistant, Node-RED,
un script): la lista de estaciones, el estado en vivo de cada una y su histórico, los cultivos
en curso con su fase, lo medido en cada uno, las alertas activas, las tareas pendientes, un resumen para un panel, y las métricas para
Prometheus (en texto, no en JSON). También el calendario en iCalendar, para suscribirse
desde otra aplicación de calendario. No es el
contrato entre el firmware y la web, que está en [api.md](api.md); esta API la sirve la web
y solo la web.

- **Nunca pregunta a una estación.** El estado en vivo sale de la memoria del recolector
  de la web, que ya sondea cada caja cada 10 s, y lo demás (consignas, alertas, cultivos,
  histórico) de su SQLite. Da igual cada cuánto pregunte la integración: las estaciones
  reciben la misma carga. El precio es que el dato puede tener hasta unos 10 s; cada
  respuesta dice su antigüedad en `edad_dato_s`.
- **Solo `GET`** (y `HEAD`, que Next responde con el mismo `GET`). `POST`, `PUT`, `PATCH`,
  `DELETE` y `OPTIONS` responden `405` (`{"error":"metodo_no_permitido",…}`) con
  `Allow: GET, HEAD`, si la petición tiene acceso; sin él, antes da `401`. No hay CORS: un
  `OPTIONS` de comprobación previa también es `405`. Para cambiar consignas está el panel.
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

El calendario (`GET /api/v1/calendario.ics`) tiene un acceso propio, más estricto: ver
su apartado.

Sin acceso, la respuesta es:

```http
HTTP/1.1 401 Unauthorized
Cache-Control: no-store
WWW-Authenticate: Bearer realm="setops"

{"error":"no_autorizado","mensaje":"Hace falta el token de la API (Authorization: Bearer) o una sesión en la web."}
```

Con `SETOPS_CLAVE`, una petición sin `Bearer` ni sesión (o al calendario sin `?token=`) la
corta antes el proxy de la web, con la misma respuesta (en el calendario, con su mensaje).
Aun así, una integración debe mirar el código y `error`, no el mensaje.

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
      "zona": { "id": 2, "nombre": "Sala de incubación", "orden": 1 },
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
        "alertas_pospuestas": 0,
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
| `zona` | La zona de la caja (la sala o la estantería, que se pone en «Sistema › Estaciones» de la web): su `id`, su `nombre` y su `orden` en las listas (de menor a mayor). `null` si la caja no tiene zona, que es lo normal con pocas cajas. La lista sigue ordenada por nombre: para agrupar, ordena por `zona.orden`. |
| `conexion` | `conectada` (respondió hace menos de 25 s), `desconectada` o `comprobando` (la web aún no la ha sondeado desde que arrancó). |
| `ultimo_dato` | Hora de la última respuesta buena de la estación; `null` si no ha respondido nunca desde que arrancó la web. |
| `edad_dato_s` | Segundos desde `ultimo_dato`; `null` sin dato. |
| `resumen.temperatura_c`, `humedad_pct`, `co2_ppm` | Valores de control (los que usa el lazo, ver [api.md](api.md)); `null` si falta el sensor o el dato. |
| `resumen.vpd_kpa` | Déficit de presión de vapor, calculado por la web de la temperatura y la humedad. |
| `resumen.en_pausa` | La caja está en pausa de mantenimiento. |
| `resumen.alertas_activas` | Número de alertas activas de la estación, también las pospuestas. |
| `resumen.alertas_pospuestas` | Cuántas de esas activas están pospuestas en el centro de alertas de la web (`pospuesta_hasta` en el futuro). Ya cuentan en `alertas_activas`: para ver el mismo número que la insignia de la web, réstalas. |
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
  "zona": { "id": 2, "nombre": "Sala de incubación", "orden": 1 },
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
    "humedad": { "objetivo_pct": 90, "banda_pct": 5, "maxima_pct": null, "regular": true },
    "co2": { "maximo_ppm": 800, "regular": true },
    "temperatura": { "objetivo_c": 21, "banda_c": 1.5, "maxima_c": null, "regular": true },
    "renovacion": { "periodo_s": 900, "duracion_s": 60, "regular": true },
    "tiempos_maximos": { "atomizadores_s": 120, "ventilador_s": 900, "calentador_s": 600, "pausa_s": 300 }
  },
  "consignas_leidas_en": "2026-12-04T11:59:30.000Z",
  "avisos": [],
  "sustrato": null,
  "deposito": { "ok": true, "sin_agua": false },
  "luz": null,
  "clima_2": null,
  "suelo_1": null,
  "suelo_2": null,
  "ph": null,
  "ec": null,
  "riego": null,
  "bandeja": null,
  "secado": null,
  "frio": null,
  "valvula_co2": null,
  "alertas_activas": [
    {
      "id": 7,
      "regla": "humedad",
      "clave": "",
      "gravedad": "aviso",
      "titulo": "Humedad baja",
      "mensaje": "La humedad lleva 30 min por debajo de la consigna",
      "desde": "2026-12-04T11:30:00.000Z",
      "activada_en": "2026-12-04T11:50:00.000Z",
      "pospuesta_hasta": null
    }
  ],
  "cultivo": {
    "id": 3,
    "nombre": "Ostra gris",
    "tipo": "seta",
    "especie": "Pleurotus ostreatus",
    "receta": null,
    "inicio": "2026-12-01T12:00:00.000Z",
    "dia": 3,
    "cosechado_g": 0,
    "cosechado_por_unidad": [],
    "ejemplares": null,
    "fase": { "nombre": "Incubación", "dia": 3, "de": 14 },
    "siguiente_fase": { "nombre": "Fructificación", "cuando": "2026-12-12T08:00:00.000Z", "aplica": true }
  },
  "cultivos": [
    {
      "id": 3,
      "nombre": "Ostra gris",
      "tipo": "seta",
      "especie": "Pleurotus ostreatus",
      "receta": null,
      "inicio": "2026-12-01T12:00:00.000Z",
      "dia": 3,
      "cosechado_g": 0,
      "cosechado_por_unidad": [],
      "ejemplares": null,
      "manda": true,
      "fase": { "nombre": "Incubación", "dia": 3, "de": 14 },
      "siguiente_fase": { "nombre": "Fructificación", "cuando": "2026-12-12T08:00:00.000Z", "aplica": true }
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
| `actuadores` | Uno por actuador, con su `motivo` (los códigos de [api.md](api.md): `en_consigna`, `bajo_consigna`, `renovacion`, `co2_alto`, `humedad_alta`, `temperatura_alta`, `tiempo_maximo`, `sin_efecto`, `pausa`, `prueba`, `fallo_sensor`, `no_instalado`…). `potencia_pct` solo en los ventiladores y, desde el firmware 0.34.0, en la recirculación y la luz. Vacío si la estación no ha respondido nunca. |
| `pausa` | Pausa de mantenimiento; `null` si el firmware no la tiene o no hay dato. |
| `fallos` | Sensores que fallan, actuadores sin efecto y máximos que ventilar no baja (`sensor`, `codigo`, `mensaje`). |
| `consignas` | Las de la estación, con la misma forma que `GET /api/consignas` de [api.md](api.md); se releen cada minuto. `regular`, solo con un firmware 0.32.0 o posterior: `false` si esa variable no se regula. `maxima_pct` y `maxima_c`, solo con un 0.33.0 o posterior: el máximo por encima del que ventila, o `null` si no tiene. `humedad.modo` y `humedad.vpd_objetivo_kpa`, solo con un 0.47.0 o posterior: en modo `vpd`, `humedad.objetivo_pct` es la humedad guardada de reserva, no la que regula. `null` si aún no se han leído. |
| `avisos` | Lo que el panel muestra como aviso (desconexión, sensor sin lectura, riesgo de condensación…): `tipo`, `mensaje` y `grave`. No son alertas: no se notifican. |
| `sustrato` | Sonda de temperatura del sustrato: `ok` y `temperatura_c` (`null` si la sonda no está bien: nunca su último valor). `null` si la caja no la lleva o el firmware no la conoce. |
| `deposito` | Sensor de nivel del depósito: `ok` (`null` sin lectura) y `sin_agua` (`true` si el flotador no detecta agua). `null` si la caja no lo lleva instalado. |
| `luz` | Sensor de luz BH1750: `ok` y `luz_lux` (lux, sin decimales; `null` si el sensor no está bien). `null` si la caja no lo lleva o el firmware no lo conoce. |
| `clima_2` | Segundo sensor de temperatura y humedad (firmware 0.48.0): `ok`, `modelo` (`sht31` o `bme280`), `sitio` (`caja` o `exterior`), `temperatura_c` y `humedad_pct` (ya con su corrección; `null` si el sensor no está bien). Solo informa: la caja regula con el principal. `null` si la caja no lo lleva o el firmware no lo conoce. |
| `suelo_1`, `suelo_2` | Cada sonda de humedad del suelo: `ok`, `calibrada` y `humedad_pct` (de 0 a 100, con un decimal; `null` si la sonda falla o está sin calibrar). `null` si la caja no la lleva o el firmware no la conoce. |
| `ph`, `ec` | Sondas de pH y de conductividad del agua: `ok`, `puntos_calibracion` (`0`, sin calibrar; `null`, no se sabe), `compensacion_c` (temperatura del agua usada para compensar; `null`, 25 °C) y la lectura, `ph` o `ec_us_cm` (`null` si la sonda no está bien). `null` si la caja no la lleva o el firmware no la conoce. |
| `riego` | El riego por bomba: `estado` (`reposo`, `regando` o `bloqueado`), `modo` (`apagado`, `humedad` u `horario`), `bloqueado`, `causa` del bloqueo (`sin_efecto` o `ilegible`; `null` sin él), `segundos_hoy` de bomba, `max_dia_s`, `tope_diario` (hoy no riega más) y `ultimo_hace_s` (`null` si no se sabe). `null` si la caja no lleva bomba de riego o el firmware no la conoce. |
| `bandeja` | Flotador de la bandeja del riego: `ok` (seca) y `con_agua`. `null` si la caja no lo lleva. |
| `secado` | El deshumidificador: `encendido`, `motivo` (el de la placa, `docs/api.md`) y `sin_efecto` (seca y no consigue bajar la humedad: depósito lleno, apagado o caja abierta). `null` si la caja no lo lleva o el firmware no lo conoce. |
| `frio` | El aparato de frío: `encendido`, `motivo` (el de la placa, `docs/api.md`) y `sin_efecto` (enfría y no consigue bajar la temperatura). `null` si la caja no lo lleva o el firmware no lo conoce. |
| `valvula_co2` | La válvula de CO₂: `estado` (`reposo`, `dosificando` o `bloqueado`), `bloqueada`, `causa` del bloqueo (`sin_efecto` o `ilegible`; `null` sin él), `segundos_hoy` de válvula abierta, `max_dia_s`, `tope_diario` (hoy no dosifica más), `litros_hoy` (gas gastado, estimado; `null` sin el caudal del regulador) y `peligro` (la caja ha pasado de 2000 ppm: ventila la habitación). `null` si la caja no la lleva o el firmware no la conoce. |
| `alertas_activas` | Alertas activas de la estación (las que se notifican por los canales configurados). |
| `cultivo` | Cultivo en curso o `null`. `dia` cuenta desde 0. Si la caja tiene varios, el que manda en sus consignas. `fase` y `siguiente_fase`, como en `GET /api/v1/cultivos`. |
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
      "sustrato_c": null,
      "luz_lux": null,
      "suelo_1_pct": null,
      "suelo_2_pct": null,
      "ph": null,
      "ec_us_cm": null,
      "hr_objetivo_pct": 90,
      "hr_banda_pct": 5,
      "co2_maximo_ppm": 800,
      "t_objetivo_c": 21,
      "t_banda_c": 1.5,
      "hr_maxima_pct": null,
      "t_maxima_c": null,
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
- Las medidas son la media del cubo (`sustrato_c`, la sonda del sustrato, `luz_lux`, el sensor
  de luz, `suelo_1_pct` y `suelo_2_pct`, las sondas de humedad del suelo, y `ph` y `ec_us_cm`, las del agua: `null` si la caja no lo lleva o no estaba bien); las consignas (`hr_objetivo_pct`…), las que estaban en
  uso; `*_on`, la fracción del tiempo (0–1) que estuvo encendido cada actuador, o `null`
  si no estaba instalado.
- `hr_maxima_pct` y `t_maxima_c` son los máximos de humedad y de temperatura que ventilan:
  `null` si la caja no tiene máximo. Se guardan también con el lazo apagado, porque siguen
  actuando; las demás consignas de un lazo apagado van a `null`.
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
  `mantenimiento`: `deposito`, `limpieza_deposito`, `filtro`, `discos`, `calibracion_co2`, `calibracion_ph`, `calibracion_ec`, `contraste_humedad` o `limpieza`),
  `inventario` (la tarea de compra de un insumo que bajó de su mínimo, cuyo id va en
  `insumo`; su ficha es `/inventario/<insumo>`) o `manual`.
- `resumen.pendientes` cuenta todas las pendientes; `vencidas` y `hoy`, las que tocan.

## `GET /api/v1/cultivos`

Los cultivos **en curso** de todas las cajas (sin los cerrados), por caja en el orden de la
lista de estaciones y, dentro de cada una, primero el que manda. Vacío sin cultivos.

```json
{
  "generado_en": "2026-12-04T12:00:00.000Z",
  "zona": "Europe/Madrid",
  "cultivos": [
    {
      "id": 3,
      "nombre": "Ostra gris",
      "tipo": "seta",
      "especie": "Pleurotus ostreatus",
      "receta": "Ostra en paja",
      "inicio": "2026-12-01T12:00:00.000Z",
      "dia": 3,
      "cosechado_g": 350,
      "cosechado_por_unidad": [],
      "ejemplares": null,
      "manda": true,
      "fase": { "nombre": "Incubación", "dia": 3, "de": 14 },
      "siguiente_fase": { "nombre": "Fructificación", "cuando": "2026-12-12T08:00:00.000Z", "aplica": true },
      "estacion": { "id": 1, "nombre": "caja1" }
    }
  ]
}
```

| Campo | Qué es |
|---|---|
| `tipo` | Tipo de cultivo: `seta`, `planta`, `brotes`, `propagacion` o `coleccion` (plantas que se mantienen años y no se cosechan: sus campos de cosecha van siempre a cero). Los cultivos anteriores a que hubiera tipos son `seta`. |
| `dia` | Día del cultivo, contando desde 0 el día que empezó, en la zona de la web (`zona`). |
| `cosechado_g` | Suma de las cosechas pesadas, en gramos. |
| `cosechado_por_unidad` | Lo cosechado que se contó en vez de (o además de) pesarse, una entrada por unidad: `[{ "unidad": "manojos", "cantidad": 3 }]`. `unidad` es `unidades`, `manojos` o `bandejas`; no se suman entre sí ni con los gramos. `[]` si no se contó nada. |
| `ejemplares` | Cuántas plantas o bandejas son, o `null` si no se anotó (siempre en setas). |
| `manda` | Es el que manda en las consignas de su caja: sus cambios de fase las cambian. |
| `fase` | La fase en la que está, la misma que enseña su tarjeta: `nombre` (con la vuelta si no es la primera: «Fructificación, 2.ª vuelta»), `dia` (de la fase, desde 1; `null` en «Inicio», antes del primer cambio) y `de` (días que dura según la receta, o `null`). Sin receta, la del último cambio de fase anotado en el diario; sin ninguno, «Inicio». |
| `siguiente_fase` | El próximo cambio de fase programado (pendiente, sin los de la papelera): `nombre` (la fase de la receta, o el perfil si se programó a mano), `cuando` y `aplica` (si cambiará las consignas: solo en el que manda; en los demás, solo se anota). `null` si no hay ninguno. |
| `estacion` | La caja en la que está (`id` y `nombre`). |

## `GET /api/v1/cultivos/<id>/medidas`

Lo que alguien ha medido en la planta o en el bloque de un cultivo (las anotaciones «Medida» de
su diario), de la más antigua a la más reciente, sin las de la papelera. Sirve para cualquier
cultivo, también cerrado; con un `id` que no existe, `404`.

```json
{
  "generado_en": "2026-12-04T12:00:00.000Z",
  "zona": "Europe/Madrid",
  "cultivo": { "id": 3, "nombre": "Albahaca del balcón", "especie": "Ocimum basilicum", "inicio": "2026-11-01T09:00:00.000Z", "fin": null },
  "medidas": [
    { "id": 41, "cuando": "2026-11-20T18:00:00.000Z", "dia": 19, "medida": "altura", "nombre": "Altura", "valor": 12.5, "unidad": "cm", "ejemplar": "Planta 2" },
    { "id": 42, "cuando": "2026-11-20T18:01:00.000Z", "dia": 19, "medida": "hojas", "nombre": "Número de hojas", "valor": 8, "unidad": null, "ejemplar": "Planta 2" }
  ]
}
```

| Campo | Qué es |
|---|---|
| `medida` | `altura`, `hojas`, `diametro` o `peso` (de la maceta o del bloque); en una con nombre propio, ese nombre. |
| `nombre` | El mismo, como lo enseña la web. |
| `valor`, `unidad` | Lo apuntado, tal cual: `cm`, `mm` o `m` la altura, `cm` o `mm` el diámetro, `g` o `kg` el peso, `null` las hojas y la que se escribiera en una propia (`null` sin unidad). No se convierte: una misma medida puede venir en `g` y en `kg`. |
| `ejemplar` | De qué planta o bloque, o `null` si no se dijo. |
| `dia` | Día del cultivo en que se midió, contando desde 0 (en `zona`). |

## `GET /api/v1/alertas`

Las alertas **activas** de todas las cajas, las graves primero y, dentro de cada gravedad, la
más reciente primero. Cada una, con los campos de `alertas_activas` del detalle de una
estación y su `estacion` (`id` y `nombre`).

```json
{
  "generado_en": "2026-12-04T12:00:00.000Z",
  "resumen": { "activas": 1, "graves": 0, "pospuestas": 0 },
  "alertas": [
    {
      "id": 7,
      "regla": "humedad",
      "clave": "",
      "gravedad": "aviso",
      "titulo": "Humedad baja",
      "mensaje": "La humedad lleva 30 min por debajo de la consigna",
      "desde": "2026-12-04T11:30:00.000Z",
      "activada_en": "2026-12-04T11:50:00.000Z",
      "pospuesta_hasta": null,
      "estacion": { "id": 1, "nombre": "caja1" }
    }
  ]
}
```

- `gravedad`: `aviso` o `grave`. `resumen.graves` cuenta las graves y `resumen.pospuestas`,
  las pospuestas (contadas también en `activas`).
- `desde`: desde cuándo se cumple la condición; `activada_en`: cuándo pasó la espera y se dio
  la alerta.
- `pospuesta_hasta`: si alguien la pospuso en el centro de alertas de la web, hasta cuándo;
  `null` si no. Una alerta pospuesta sigue activa y sigue saliendo aquí, en `alertas_activas`,
  en `resumen` y en las métricas: lo que deja de contarla hasta esa hora es la insignia de la
  web y «Qué toca ahora». Pasada la hora vuelve a ser `null`. Para que un panel vea el mismo
  número que la insignia, resta las pospuestas: `resumen.pospuestas` aquí y en
  `GET /api/v1/resumen`, `resumen.alertas_pospuestas` en `GET /api/v1/estaciones` y
  `setops_alertas_pospuestas` en las métricas.

## `GET /api/v1/resumen`

Un objeto pequeño pensado para un panel (una tarjeta de Home Assistant, una pantalla fija):
una sola petición dice si todo va bien.

```json
{
  "generado_en": "2026-12-04T12:00:00.000Z",
  "zona": "Europe/Madrid",
  "estaciones": { "total": 2, "conectadas": 2, "desconectadas": 0 },
  "alertas": { "activas": 1, "graves": 0, "pospuestas": 0 },
  "tareas": { "vencidas": 1, "hoy": 1, "pendientes": 3 },
  "cultivos_en_curso": 2,
  "proximo_cambio_fase": {
    "cuando": "2026-12-05T08:00:00.000Z",
    "fase": "Fructificación",
    "aplica": true,
    "cultivo": { "id": 3, "nombre": "Ostra gris" },
    "estacion": { "id": 1, "nombre": "caja1" }
  }
}
```

| Campo | Qué es |
|---|---|
| `estaciones` | Dadas de alta, `conectadas` (respondieron hace menos de 25 s) y `desconectadas`. Las que faltan hasta `total` están «comprobando» (la web aún no las ha sondeado desde que arrancó). |
| `alertas` | Activas y, de ellas, graves y pospuestas (como en `GET /api/v1/alertas`). |
| `tareas` | Lo mismo que `resumen` en `GET /api/v1/tareas`. |
| `cultivos_en_curso` | Cultivos sin cerrar, en todas las cajas. |
| `proximo_cambio_fase` | El cambio de fase pendiente más cercano de todos los cultivos en curso, como `siguiente_fase` en `GET /api/v1/cultivos` con su cultivo y su caja; `null` si no hay ninguno. |

## `GET /api/v1/calendario.ics`

El calendario de `/calendario` en [iCalendar (RFC 5545)](https://www.rfc-editor.org/rfc/rfc5545),
para suscribirse desde el calendario del móvil, Thunderbird, Google Calendar…
(`Content-Type: text/calendar; charset=utf-8`, `Content-Disposition: inline;
filename="setops.ics"`). Lleva del día 90 antes de hoy al 366 después: cambios de fase
programados (sin los cancelados ni los de la papelera) y los tramos de cada fase, tareas con
fecha, pendientes y hechas (y las próximas repeticiones previstas), cosechas y la próxima oleada estimada, mantenimiento
previsto e inicio y cierre de cultivos.

**Acceso.** Solo con el token de `SETOPS_API_TOKEN`, en `Authorization: Bearer <token>` o
en la URL, `?token=<token>`, porque las aplicaciones de calendario se suscriben a una
dirección y no ponen cabeceras. Sin token configurado, sin token en la petición o con otro
token, `401` (el mismo JSON de arriba, con un `mensaje` que dice qué falta), aunque la web
vaya sin `SETOPS_CLAVE` o haya una sesión. Si llegan los dos, manda el `Bearer`. El token en
la URL solo vale en esta ruta. La
dirección con el token, para copiarla, está en `/sistema#calendario`, oculta hasta pedirla;
quien la tenga puede leer toda la API, así que trátala como el token.

```http
GET /api/v1/calendario.ics?token=<token>&tipo=tarea&tipo=mantenimiento&caja=1
```

Admite los filtros de la página: `tipo` (repetible o separado por comas: `fase`, `tarea`,
`cosecha`, `mantenimiento`, `cultivo`), `caja` (id de estación), `zona` (id
de zona; `0`, las cajas sin zona) y `cultivo` (id).

```text
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//SetOps//Calendario//ES
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:SetOps
X-WR-TIMEZONE:Europe/Madrid
BEGIN:VEVENT
UID:tarea-12@setops
DTSTAMP:20261201T090000Z
DTSTART;VALUE=DATE:20261203
DTEND;VALUE=DATE:20261204
SUMMARY:Tarea: Revisar si hay contaminación
DESCRIPTION:Cultivo · Gírgola 1
CATEGORIES:Tarea
URL:http://setops.local:3000/tareas?tarea=12#tarea-12
TRANSP:TRANSPARENT
END:VEVENT
BEGIN:VEVENT
UID:fase-7@setops
DTSTAMP:20261201T090000Z
DTSTART:20261205T080000Z
DTEND:20261205T083000Z
SUMMARY:Fase: Fase «Fructificación»: Gírgola 1 (previsto)
DESCRIPTION:Cambio de fase programado\, con el perfil «Fructificación».
CATEGORIES:Fase
URL:http://setops.local:3000/cultivos/4/fases
TRANSP:TRANSPARENT
STATUS:TENTATIVE
END:VEVENT
END:VCALENDAR
```

- Los eventos de día entero llevan `DTSTART;VALUE=DATE` con el día de la zona de la web
  (`SETOPS_TZ`, que va en `X-WR-TIMEZONE`): no cambian de día aunque el calendario que se
  suscribe esté en otra zona. Los que tienen hora (los cambios de fase) van en UTC (`…Z`).
- `UID` es estable (`tarea-<id>`, `repeticion-<id>-<n>`, `fase-<id>`, `tramo-fase-<id>`,
  `cosecha-<id>`, `oleada-<cultivo>-<n>`, `mantenimiento-<caja>-<tipo>`, `inicio-<id>`,
  `cierre-<id>`, todos con `@setops`): al refrescar, el calendario actualiza el mismo
  evento (una tarea movida cambia de día) en vez de duplicarlo.
- Lo previsto (repeticiones, cambios de fase y tramos de fase futuros, oleada estimada,
  mantenimiento que aún no toca) va con `STATUS:TENTATIVE` y «(previsto)» en el título; las
  tareas vencidas y el mantenimiento que ya toca, con «(vencida)»; las tareas hechas, con
  «(hecha)». Nada ocupa la agenda (`TRANSP:TRANSPARENT`) salvo los cambios de fase que ya
  no son previsión (aplicados, fallidos o pendientes con la hora ya pasada).
- Texto escapado según el RFC (`\\`, `\;`, `\,`, `\n`) y líneas plegadas a 75 octetos, con CRLF.
- `URL` usa el origen con el que llegó la petición; detrás de un proxy puede ser el interno.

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
| `setops_luz_lux` | Luz medida por el BH1750, en lux; solo en las cajas que lo llevan. |
| `setops_suelo_1_humedad_pct`, `setops_suelo_2_humedad_pct` | Humedad del suelo de cada sonda, en % de su calibración; solo en las cajas que la llevan calibrada y sin fallo. |
| `setops_ph`, `setops_ec_us_cm` | pH y conductividad del agua (µS/cm); solo en las cajas que llevan la sonda y sin fallo. |
| `setops_conectada` | `1` si respondió hace menos de 25 s, `0` si no. |
| `setops_actuador_encendido{actuador="…"}` | `1` encendido, `0` apagado; uno por actuador instalado. |
| `setops_alertas_activas` | Número de alertas activas, también las pospuestas. |
| `setops_alertas_pospuestas` | Cuántas de esas activas están pospuestas en el centro de alertas de la web; `setops_alertas_activas - setops_alertas_pospuestas` es el número de la insignia. |
| `setops_wifi_rssi_dbm` | Señal WiFi. |
| `setops_uptime_segundos` | Tiempo en marcha de la placa. |
| `setops_edad_dato_segundos` | Segundos desde la última respuesta. |

Un valor desconocido **no se emite** (nunca `0` ni `NaN`); sus líneas `# HELP` y `# TYPE`
salen siempre. A diferencia del JSON, que conserva el último dato, con la estación
desconectada solo salen `setops_conectada` (0), `setops_alertas_activas`, `setops_alertas_pospuestas` y, si alguna vez
respondió, `setops_edad_dato_segundos`: así la gráfica muestra un hueco en vez de una línea plana. Si
la web aún no la ha sondeado desde que arrancó, solo salen `setops_alertas_activas` y `setops_alertas_pospuestas`.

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

## Home Assistant por MQTT

Con `SETOPS_MQTT_URL` (y `SETOPS_MQTT_USUARIO`, `SETOPS_MQTT_CLAVE`, `SETOPS_MQTT_PREFIJO`, por
defecto `homeassistant`), la web publica en un broker MQTT de la LAN las mismas entidades que el
paquete `rest` de abajo, por [MQTT discovery](https://www.home-assistant.io/integrations/mqtt/):
aparecen solas en Home Assistant, sin copiar nada. En la [app de Home Assistant](home-assistant.md)
el broker (el del add-on Mosquitto) se configura solo. Lo publica solo el proceso que sondea
las estaciones, al acabar cada vuelta del recolector (cada 10 s), con el mismo JSON que dan estas
rutas: no hace ninguna petición más. Todo va retenido.

| Tema | Qué lleva |
|---|---|
| `<prefijo>/sensor/setops/<unique_id>/config`, `<prefijo>/binary_sensor/setops/<unique_id>/config` | La configuración de cada entidad. Se manda solo si cambia; carga vacía para quitarla |
| `setops/estaciones/<id estable>` | El JSON de `GET /api/v1/estaciones/<id>` de esa caja (`<id estable>`: `setops_` y su MAC sin separadores) |
| `setops/general/resumen`, `setops/general/alertas`, `setops/general/tareas` | El JSON de `GET /api/v1/resumen`, `/alertas` y `/tareas` |
| `setops/disponible` | `online` al conectar; `offline` como última voluntad (LWT) si la web se para o se cae, si el recolector lleva 90 s sin acabar una vuelta, y si deja de sondear sin que lo haga otro proceso |

Un estado se vuelve a mandar si cambia algo más que `generado_en` y `edad_dato_s`, o cada 5 min.
Al arrancar Home Assistant (`<prefijo>/status` = `online`) se manda todo otra vez.

- **Dispositivos.** Uno por caja (identificador: su id estable; nombre: el de la web; con su MAC
  como número de serie) y uno general, **SetOps**, con lo que no es de una caja. Las cajas
  cuelgan de él (`via_device`). Si la caja tiene zona en la web, su nombre va como área sugerida
  (`suggested_area`): Home Assistant la propone al descubrir el dispositivo y no cambia la que
  ya tuviera.
- **Entidades.** Salen de la misma lista que el paquete `rest` (`gruposDeEntidades` en
  `web/src/lib/home-assistant.ts`): mismo nombre (el de la entidad, sin el del dispositivo, que
  Home Assistant pone delante), mismo `unique_id` (son de plataformas distintas, `rest` y `mqtt`,
  así que no chocan) y el mismo `entity_id`, que va en `default_entity_id`
  (`sensor.estacion_1_temperatura`, `binary_sensor.estacion_1_conectada`…; `object_id`, que
  hacía lo mismo antes, no se usa). Un panel hecho con el paquete sigue valiendo. Cada una lee su tema de
  estado con la misma plantilla que en el paquete; la condición de disponibilidad va como
  segunda disponibilidad sobre ese tema (con `availability_mode: all`, junto a
  `setops/disponible`), y en la plantilla del valor (`'None'`, desconocido, si no se cumple).
  Los binarios usan `payload_on: "True"` y `payload_off: "False"`, que es lo que da la plantilla.
- **Si setops se para.** Además de `setops/disponible`, cada entidad lleva `expire_after: 900`: sin
  mensajes de estado en 15 min (se repiten cada 5) pasa a no disponible. Cubre un broker que se cae a
  la vez que la web y vuelve con su `online` retenido. «Integraciones» genera una automatización de
  ejemplo (`setops_parado.yaml`) que avisa a los 10 min de no estar disponible
  `sensor.setops_cajas_conectadas`.
- **Quitar.** Al quitar una caja (o cambiar su MAC), se borran su configuración y su estado.
  La web se suscribe a sus propios temas de configuración para saber qué hay retenido: lo
  borra aunque la caja se quitara con la web parada. Una caja que no ha respondido desde que
  arrancó la web conserva lo que tenía (no se le quitan las salidas ni los sensores
  opcionales que no se saben aún). Renombrar una caja no cambia sus `unique_id`: el
  dispositivo cambia de nombre y sus `entity_id` se quedan.
- **Fallos.** Sin broker, o si se cae, reintenta cada 15 s; los fallos se registran una vez y
  se ven en `/sistema/integraciones`. Nunca para la web ni el recolector.

Si se usaba el paquete `rest`, hay que quitarlo y borrar en Home Assistant sus entidades
huérfanas antes de que lleguen las de MQTT: si no, sus `entity_id` están cogidos y las nuevas
salen con `_2` (los pasos, en [DOCS.md de la app](../home-assistant/setops/DOCS.md)). Una
sola web con MQTT por broker: dos publicarían las mismas entidades.

## Ejemplo: sensores `rest` de Home Assistant

La página **Integraciones** de la web (`/sistema/integraciones`) genera el paquete entero
para las estaciones dadas de alta, listo para copiar o descargar como `packages/setops.yaml`:
por cada estación, sus medidas (con `device_class` y unidad, y la temperatura del sustrato, la luz,
la humedad del suelo y el pH y la conductividad del agua si lleva su sensor), cada salida instalada como sensor binario, la conexión, el depósito sin agua si
lleva sensor de nivel, el riego si lleva su bomba (estado, segundos de hoy, bloqueado y tope diario) y la bandeja con agua si
lleva su flotador, el deshumidificador y el aparato de frío sin efecto si los lleva, la válvula de CO₂ si la lleva (estado, segundos abierta y gas de hoy, bloqueada, tope diario y demasiado CO₂), el cultivo, su fase, su día y el próximo cambio; y en general, cajas
conectadas, tareas vencidas, para hoy y pendientes (con la lista como atributo), alertas
activas (también con la lista) y si hay alguna grave. Los `unique_id` salen de la MAC de la
estación (`setops_<mac>_<medida>`), no de su nombre, y el token va como `!secret setops_api`.
El comentario de cada estación dice su zona, si la tiene (el paquete `rest` no crea
dispositivos, así que no hay área que sugerir: la zona está en el JSON, en `zona`).
Genera también el `scrape_config` de Prometheus y una tarjeta de Lovelace de ejemplo. Lo de
abajo es un ejemplo a mano, más corto.

Con MQTT no hace falta: es para quien no tenga broker, con una web de setops en otra máquina
(Docker o Node). La [app de Home Assistant](home-assistant.md) solo sirve esta API hacia fuera
con el puerto directo (`puerto_web`): su panel solo se abre con una sesión de Home Assistant en
el navegador, y un sensor `rest` no la tiene.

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

## Otras rutas de la web

No son parte de esta API ni la versión 1 las cubre: son de uso de la propia web y pueden
cambiar. Con `SETOPS_CLAVE` piden la sesión (el token no las abre; sin ella, `401` en JSON o,
en `esquema.svg`, la redirección a `/entrar`), salvo `GET /api/salud`, libre. Detalle en
[web/README.md](../web/README.md).

| Ruta | Qué da |
|---|---|
| `GET /api/salud` | JSON para el `HEALTHCHECK`: `ok`, `version` (la de la web), `migraciones`, `estaciones`, `ultimaLectura`, `recolector`, `copia` (`configuradas`, `ultima`, `ok`). `200`, o `503` si faltan migraciones o falla la base. El texto de los errores (`copia.error` y, con la base caída, `error`) solo va con sesión: sin ella, solo `ok: false`. |
| `GET /api/copia` | Copia de la base SQLite (`application/vnd.sqlite3`, adjunto). |
| `GET /api/copia/<nombre>` | Una de las copias automáticas de `SETOPS_COPIAS_DIR` (`application/vnd.sqlite3`, adjunto), las que lista `/sistema#copia`. Solo nombres `setops-copia-AAAA-MM-DD-HHMM.db`; otro nombre, o una copia que ya no está, `404`. En la demo, `403`. |
| `GET /api/buscar?q=…` | Búsqueda de la paleta (Ctrl+K), en JSON. |
| `GET /api/eventos` | Flujo SSE (`text/event-stream`) de la actualización en vivo: `event: hola`, un `data:` por cambio y `event: latido`. `429` con demasiadas pestañas. |
| `GET /estaciones/<id>/exportar.csv`, `/graficas/exportar.csv`, `/cultivos/cultivos.csv`, `/cultivos/anotaciones.csv`, `/rendimiento/rendimiento.csv`, `/inventario/insumos.csv`, `/inventario/movimientos.csv` | Exportaciones CSV (`text/csv; charset=utf-8`, adjunto). |
| `GET /recetas/<id>/receta.json` | Una receta como archivo JSON para importarla en otra web (`application/json`, adjunto); el id con guion: `propia-3`, `predefinida-girgola`. Lleva `version: 5`, el `tipo` de cultivo de la receta, la `clase` de cada fase (`arranque`, `crecimiento`, `produccion`, `reposo` o `final`), `fuera: true` en las fases que pasan fuera de la caja y, en las transiciones por fecha (`condicion: "fecha"`), `fecha: {"dia": 1, "mes": 3}`; al importar se leen también las versiones 1 a 4 (la 1, como `seta`; en la 1 y la 2 la clase se deduce del nombre de la fase). `404` si no existe. |
| `GET /perfiles/perfiles.json` | Los perfiles propios como paquete JSON (`formato: "setops-perfiles"`, `version: 1`) para importarlos en otra web (`application/json`, adjunto `perfiles.json`); con `?perfil=<número>` (repetible), solo esos. `404` si alguno no existe o no hay propios. El formato, en [web/README.md](../web/README.md), «Página «Perfiles»». |
| `GET /especies/especie.json?especie=<número>` | Una especie propia con sus recetas, sus tareas y los perfiles propios que usan, en un solo archivo (`formato: "setops-especie"`, `version: 1`; `application/json`, adjunto `setops-especie-<nombre>.json`). `fuentes`, opcional, es un texto que va dentro. `404` si no existe o es de serie; `422`, con el motivo en `mensaje`, si algo suyo no se podría importar. El formato, en [especies/](../especies/README.md). |
| `GET /cultivos/fotos/<id>` | Una foto del diario (JPEG, PNG o WebP). `?tam=miniatura` (360 px) o `?tam=media` (960 px), en ese tamaño, generado en el servidor; `?miniatura=1` es lo mismo que `?tam=miniatura`. |
| `GET /cultivos/capturas/<id>` | Una foto automática de la cámara de una caja (JPEG). `?tam=miniatura`, reducida. |
| `GET /cultivos/timelapses/<id>` | El vídeo de un timelapse (MP4), también por trozos (`Range`). `?descargar=1`, como adjunto. |
| `GET /estaciones/<id>/camara` | Lo que ve ahora la cámara de la estación, tal como la da; `?tam=vista`, reducida a 1600 px. `404` si no tiene cámara y `502`, con el motivo en `mensaje`, si no responde. |
| `GET /placas/<id>/esquema.svg` | Esquema de conexión en SVG (`?descargar=1`, como adjunto). |

## Límites

- El estado en vivo es el que tiene en memoria el proceso que atiende la petición. Con el
  recolector desactivado (`SETOPS_RECOLECTOR=no`), o en el proceso que no sondea durante
  un despliegue rodante (ver «Dos procesos sobre la misma base» en
  [web/README.md](../web/README.md)), las páginas preguntan a la estación al abrirse, pero
  esta API no: puede no tener dato (`conexion: "comprobando"`) o tenerlo viejo
  (`edad_dato_s` alto). El histórico no se ve afectado.
- Es la versión 1: se pueden añadir campos sin cambiar de versión, así que una integración
  debe ignorar los que no conozca. Quitar o cambiar uno sería `/api/v2`.
