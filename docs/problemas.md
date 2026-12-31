# Solución de problemas y mantenimiento

Cada entrada va como **síntoma → causa probable → qué mirar → qué hacer** y acaba con el
documento del que sale, donde está el detalle: la [API](api.md), el
[hardware](hardware.md), el [firmware](../firmware/README.md) o la
[web](../web/README.md).

El control vive en el ESP32: que la web falle no para las cajas
([web](../web/README.md)). Para ver qué dice una estación sin pasar por la web (cambia
`caja1` por su nombre, o usa su IP):

```sh
curl http://setops-caja1.local/api/info
curl http://setops-caja1.local/api/estado
```

## Índice

- [La estación no aparece o sale desconectada](#la-estación-no-aparece-o-sale-desconectada)
- [En esta dirección responde otra estación](#en-esta-dirección-responde-otra-estación)
- [No aparece la red del portal](#no-aparece-la-red-del-portal)
- [Un sensor sale en fallo](#un-sensor-sale-en-fallo)
- [El SHT45 sale como saturado](#el-sht45-sale-como-saturado)
- [El segundo sensor de clima no responde](#el-segundo-sensor-de-clima-no-responde)
- [Los dos sensores no coinciden](#los-dos-sensores-no-coinciden)
- [La caja no ventila aunque pasa de su máximo](#la-caja-no-ventila-aunque-pasa-de-su-máximo)
- [Los atomizadores llegan a tiempo máximo una y otra vez](#los-atomizadores-llegan-a-tiempo-máximo-una-y-otra-vez)
- [Un actuador sale como sin efecto](#un-actuador-sale-como-sin-efecto)
- [El deshumidificador no baja la humedad](#el-deshumidificador-no-baja-la-humedad)
- [El aparato de frío no baja la temperatura](#el-aparato-de-frío-no-baja-la-temperatura)
- [La válvula de dióxido de carbono está bloqueada o no dosifica](#la-válvula-de-dióxido-de-carbono-está-bloqueada-o-no-dosifica)
- [El riego está bloqueado o no riega](#el-riego-está-bloqueado-o-no-riega)
- [El sensor de dióxido de carbono marca valores raros](#el-sensor-de-dióxido-de-carbono-marca-valores-raros)
- [El pH o la conductividad del agua saltan o no cuadran](#el-ph-o-la-conductividad-del-agua-saltan-o-no-cuadran)
- [La estación se reinicia sola](#la-estación-se-reinicia-sola)
- [La actualización por WiFi falla](#la-actualización-por-wifi-falla)
- [La web pide un token o una contraseña](#la-web-pide-un-token-o-una-contraseña)
- [Huecos en las gráficas](#huecos-en-las-gráficas)
- [Mantenimiento periódico](#mantenimiento-periódico)

## La estación no aparece o sale desconectada

**Síntoma.** La estación no sale en la lista de la web, o sale como **desconectada** (no
ha respondido en los últimos 25 s), con el último error.

**Causa probable.**

- La estación no tiene corriente o no está en la WiFi.
- La web no recibe los anuncios mDNS: corre en Docker (donde el descubrimiento viene
  apagado, `SETOPS_MDNS=no`), en otra subred o VPN, o un cortafuegos los filtra.
- La IP de la caja ha cambiado y la web sigue llamando a la anterior.
- El servidor de la web no llega a la caja por HTTP (puerto 80).

**Qué mirar.**

- Desde el equipo donde corre la web: `curl http://<ip>/api/info`.
- La IP que escribe el puerto serie al conectarse (`pio device monitor`, 115200 baudios).
- El descubrimiento desde Linux: `avahi-browse -rt _setops._tcp`.
- El registro de la web: avisa si el mDNS falla.

**Qué hacer.**

- Si la caja no está en la WiFi, ver [No aparece la red del portal](#no-aparece-la-red-del-portal).
- Da de alta la estación a mano con su IP. Se identifica por la MAC, así que no se
  duplica.
- Fija la IP de cada caja con una reserva DHCP en el router.
- Con Docker en la misma LAN que las cajas puedes probar `network_mode: host` y
  `SETOPS_MDNS=si`. Si la web está en otra red, enrútala por la VPN.
- Sin Docker: en Linux hace falta Avahi con `nss-mdns` y el cortafuegos abierto para
  mDNS; en Windows y macOS, permitir a Node la red privada o las conexiones entrantes
  (los comandos, en [web/README.md](../web/README.md#requisitos)).

Origen: [web/README.md](../web/README.md) («Requisitos», «Ejecutar en un servidor», «Dar
de alta estaciones», «Panel e histórico»), [api.md](api.md) («Descubrimiento por mDNS») y
[firmware/README.md](../firmware/README.md) («Compilar, flashear y probar»).

## En esta dirección responde otra estación

**Síntoma.** Aviso grave «En esta dirección responde otra estación (nombre, MAC)».

**Causa probable.** La IP ha cambiado de dueño con el DHCP: donde estaba una caja ahora
responde otra.

**Qué mirar.** La MAC del aviso frente a la de la estación que esperabas, y la IP actual
de cada caja (puerto serie o router).

**Qué hacer.** Da de alta de nuevo la estación con su IP actual y fija las IP con una
reserva DHCP. Mientras dure el aviso la web **no guarda** esas lecturas.

Origen: [web/README.md](../web/README.md) («Dar de alta estaciones»).

## No aparece la red del portal

**Síntoma.** No se ve la red WiFi `setops-<nombre>` (de fábrica, `setops-` y los 4
últimos dígitos de la MAC).

**Causa probable.**

- El portal solo se abre si la estación no tiene WiFi configurada o lleva **un minuto**
  sin conseguir conectarse. Si está conectada, no se abre solo.
- Se ha cerrado porque la WiFi ha vuelto.
- La red tiene otro nombre porque se cambió el de la estación.

**Qué mirar.** El puerto serie (115200 baudios): al arrancar dice el nombre de la
estación y su MAC y, cuando se conecta, su IP.

**Qué hacer.**

1. Mantén pulsado el botón **BOOT** 3 segundos: el portal se abre 5 minutos aunque la
   estación esté conectada.
2. Conéctate a la red `setops-<nombre>`. Si no se abre sola la página, entra en
   `http://192.168.4.1/`.
3. Si pide contraseña y la pusiste en `secrets.h`, es `PORTAL_CLAVE`.

Origen: [firmware/README.md](../firmware/README.md) («Configurar la WiFi»).

## Un sensor sale en fallo

**Síntoma.** Aviso de fallo de sensor; en `/api/estado`, `ok: false`, valores en `null` y
una entrada en `fallos` con el código `sin_respuesta`, `crc` o `fuera_de_rango`.

**Qué hace la caja mientras tanto.** Sin SHT45, atomizadores y calentador apagados
(`fallo_sensor`). Sin SCD40, el ventilador sigue solo con la renovación mínima.

**Causa probable.** El sensor lleva 3 lecturas fallidas seguidas o más de 30 s sin una
válida. El código orienta: `sin_respuesta` suele ser un cable suelto o un sensor al que
no le llega la alimentación; `crc`, ruido eléctrico o un cable demasiado largo (la lectura
llega, pero dañada); `fuera_de_rango`, un sensor dañado.

**Qué mirar.**

- El campo `mensaje` y qué sensor es: SHT45 (0x44) o SCD40 (0x62). Con otro modelo, el mensaje lo
  nombra con sus direcciones: SHT31 (0x44 o 0x45), BME280 (0x76 o 0x77), SCD41 (0x62). Las sondas del agua
  son pH (0x63) y conductividad (0x64).
- Que el sensor de temperatura y humedad montado sea el declarado en «Placa y composición»,
  «Modelo de los sensores»: con otro sale `sin_respuesta` aunque el cableado esté bien y su
  dirección conteste en el bus. Un BMP280 no vale como BME280: no mide la humedad.
- Alimentación a **3,3 V** desde el pin `3V3` (nunca 5 V ni un GPIO).
- SDA en el GPIO 21 y SCL en el 22.
- Resistencias de polarización a 3,3 V en SDA y SCL (si ninguna placa de sensor las trae,
  4,7 kΩ en cada línea).
- Cable corto (orientativamente menos de 50 cm) y lejos de los cables de las cargas.
- En la web, la ficha de su placa (`/placas/<id>#sensores`): si el sensor se ha detectado,
  qué direcciones I²C contestan y sus fallos; y su esquema (`/placas/<id>#esquema`), por
  dónde va cada cable en esa caja y si lo configurado y lo detectado no cuadran.
- Con el firmware 0.26.0, en «Diagnóstico» de la estación («Chip, red y diagnóstico»),
  «Fallos de los sensores»: **los de cada sensor por tipo** desde el último arranque y las veces que la placa
  ha liberado el bus I²C: dicen de qué clase son también los fallos sueltos, los que no
  llegan a tumbar el sensor ni a dar aviso.

**Si fallan los dos a la vez.** Medio minuto después aparece delante un aviso «Bus I²C»
(códigos `bus_…`) que dice qué línea está mal y en qué GPIO: «no tiene nada conectado»
es un cable suelto o la masa en un pin equivocado, y «sujeto a masa», un corto o un
sensor sin 3V3. Qué revisar en cada caso, y los tres errores típicos con la placa de 38
pines, en [hardware.md](hardware.md) («Los sensores no aparecen»). Si no aparece, las
líneas están bien y lo que falla es el sensor.

**Qué hacer.** Corrige el cableado: el aviso se va solo, sin reiniciar. Un fallo suelto
no tumba el sensor, y si los dos
fallan 3 veces seguidas el firmware intenta liberar el bus I²C por su cuenta. En los
primeros 30 s tras arrancar es normal `ok: false` sin entrada en `fallos`, igual que en
el SCD40 justo después de calibrarlo.

Origen: [api.md](api.md) («`GET /api/estado`» y «Diagnóstico del bus I²C»),
[hardware.md](hardware.md) («Sensores» y «Los sensores no aparecen») y
[firmware/README.md](../firmware/README.md) («Qué hace con los sensores»).

## El SHT45 sale como saturado

**Síntoma.** Fallo `saturado` en el SHT45 (o en el SHT31 o el BME280 que lleve la caja); sin niebla ni calor.

**Causa probable.** El sensor se ha condensado: 60 s seguidos al 100 % de humedad.

**Qué mirar.** Dónde está el sensor respecto a la niebla, y el aviso «Riesgo de
condensación» de la web.

**Qué hacer.** El firmware enciende solo el calentador interno del sensor 1 s por minuto
hasta que se recupera. Solo con el SHT45: un SHT31 o un BME280 se secan solos y tardan más; sácalo
al aire si no baja. Si se repite, coloca el SHT45 lejos de la niebla y protegido.

Origen: [firmware/README.md](../firmware/README.md) («Qué hace con los sensores»),
[hardware.md](hardware.md) («Lo que falta o hay que comprobar») y
[web/README.md](../web/README.md) («Panel e histórico»).

## Los sensores de clima están en desacuerdo

**Síntoma.** Alerta grave «sensores en desacuerdo en la humedad» (o «en la temperatura»), con las
dos lecturas; en
«Ahora», los atomizadores o el calentador apagados con el motivo «sensores en desacuerdo»; en
`/api/estado`, `desacuerdo_clima.humedad.en_desacuerdo` o `desacuerdo_clima.temperatura.en_desacuerdo`
a `true` (firmware 0.50.0 o posterior, con el segundo sensor declarado dentro de la caja).

**Qué hace la caja mientras tanto.** Sigue regulando con el principal, pero la niebla (si discrepa
la humedad) o el calor (si discrepa la temperatura) solo encienden cuando los dos sensores lo
piden, y se apagan en cuanto uno de los dos da por alcanzado el objetivo. Si el segundo lee más que
el principal, la caja nebuliza o calienta menos de lo que pediría el principal solo; si lee menos,
no cambia nada. Ventilación, frío, deshumidificador, CO₂ y riego van como siempre. No se bloquea
nada ni hay que rearmar nada: en cuanto vuelven a coincidir un par de minutos, sigue como antes.

**Qué hacer.** Uno de los dos miente y la caja no sabe cuál. Mira si alguno tiene gotas o le da la
niebla de lleno y sécalo; comprueba que están juntos y a la misma altura; y contrasta los dos con
la prueba de la sal (`docs/hardware.md`, «Contrastar el sensor de humedad»): el que se aparte se
corrige en **Placa y composición** o se cambia. Si el que miente es el segundo y no lo vas a
arreglar ya, quítalo de la composición: la caja vuelve a regular solo con el principal. La prueba
de una salida y el modo manual no se frenan.

## El segundo sensor de clima no responde

**Síntoma.** Aviso de fallo del segundo sensor de temperatura y humedad; en `/api/estado`,
`sensores.clima_2` con `ok: false` y una entrada en `fallos` con `sensor: "clima_2"` («El segundo
sensor de clima (SHT31) no responde en 0x45»).

**Qué hace la caja mientras tanto.** Lo mismo que antes: la caja sigue regulando con el principal y
no se apaga nada. Dentro de la caja lo único que se pierde es la comparación entre los dos. Fuera de
la caja, deja de saber cómo está el aire de la habitación y vuelve a ventilar por sus máximos a
ciegas, como una caja sin ese sensor.

**Qué mirar.**

- Que el modelo declarado en «Placa y composición», «Modelo de los sensores», «Segundo sensor de
  temperatura y humedad», sea el montado.
- **Con un SHT31: su pin ADDR, unido a 3V3.** De segundo solo se busca en la 0x45. Con ADDR al
  aire o a masa contesta en la 0x44, encima del principal: entonces suele fallar también el
  principal, con `crc`.
- Con un BME280: que sea un BME280 y no un BMP280, que no mide la humedad.
- En la ficha de la placa (`/placas/<id>#sensores`), qué direcciones I²C contestan.
- El cableado y las resistencias, como en [Un sensor sale en fallo](#un-sensor-sale-en-fallo).
  Si los fallos `crc` han empezado al añadirlo, el bus tiene demasiado cable o demasiadas
  resistencias de polarización juntas.
- Con el código `saturado`: lleva 60 s al 100 %. No tiene calentador que lo seque; protégelo de
  las gotas como al principal.

**Qué hacer.** Corrige el cableado: el aviso se va solo. Si lo has quitado de la caja, quítalo
también de la composición (pide la contraseña y reinicia la placa).

Origen: [hardware.md](hardware.md) («Segundo sensor de temperatura y humedad») y
[api.md](api.md) («`GET /api/estado`»).

## Los dos sensores no coinciden

**Síntoma.** La web avisa de que el sensor principal y el segundo, los dos dentro de la caja,
llevan un tiempo diciendo cosas distintas.

**Qué hace la caja mientras tanto.** Sigue regulando con el principal, como siempre. El aviso
no cambia nada en la placa: si el que miente es el principal, la caja está regulando mal y no
lo sabe.

**Causa probable.** Por orden: los sensores no están juntos (en una caja húmeda, dos esquinas
no miden lo mismo); a uno le llega la niebla o le ha caído una gota; el principal se ha
desviado tras semanas por encima del 80 % (lee de más, hasta +3 %); el segundo es un BME280,
que por encima del 80 % no es de fiar; una corrección de calibración mal puesta en uno de los dos.

**Qué mirar.**

- La gráfica de los dos en el histórico: una diferencia fija apunta a la calibración o al
  sitio; una que crece con los días, al desvío por humedad alta; una que salta con la niebla, a
  las gotas.
- Que estén a pocos centímetros uno del otro, a la misma altura y con la misma protección.
- Las correcciones de los dos en los ajustes.

**Qué hacer.** El aviso dice que no coinciden, no cuál miente. Para saberlo, la prueba de la sal
con cada uno ([hardware.md](hardware.md), «Contrastar el sensor de humedad») y, con lo que salga,
su corrección de calibración. Mientras tanto, con un cultivo delicado, fíate del que marque
**menos** humedad: el error habitual de estos sensores es leer de más.

Origen: [hardware.md](hardware.md) («Segundo sensor de temperatura y humedad» y «Contrastar el
sensor de humedad») y [especies-delicadas.md](especies-delicadas.md) («La precisión que se puede
alcanzar»).

## La caja no ventila aunque pasa de su máximo

**Síntoma.** La humedad o la temperatura pasan de su máximo y el ventilador está parado con «el
aire de fuera no ayuda» (`motivo: "exterior_no_ayuda"` en `/api/estado`).

**Qué hace la caja mientras tanto.** Solo deja de ventilar por ese máximo. La renovación del aire y
la extracción por CO₂ siguen a su hora, y si lleva deshumidificador o aparato de frío con «ventilar
primero», pasa directamente a él. En cuanto el aire de fuera sea más seco o más fresco, ventila.

**Causa probable.** Lo que dice: el sensor de fuera mide un aire que no bajaría la medida. En la
humedad se compara el agua que lleva el aire (gramos por metro cúbico), no el tanto por ciento: un
aire caliente al 55 % puede llevar más agua que el de la caja al 80 %. Si no cuadra con la
habitación, el sensor está mal puesto: le da el sol o un foco, o le llega el aire que sale de la
caja y mide el de dentro.

**Qué mirar.**

- En «Ahora», la humedad y la temperatura de fuera, y debajo el agua de cada lado: tienen que
  parecerse a las de la habitación.
- Dónde está el sensor: a la sombra, junto a la entrada de aire y lejos de la salida.
- Su corrección de calibración en los ajustes.

**Qué hacer.** Si el aire de fuera de verdad no ayuda, ventilar no lo iba a arreglar: hace falta
un deshumidificador o un aparato de frío, o bajar la humedad o el calor de la habitación. Si el
sensor está mal puesto, muévelo. Para que la caja vuelva a ventilar a ciegas, decláralo dentro de
la caja o quítalo de la composición.

Origen: [api.md](api.md) («Aire de fuera») y [hardware.md](hardware.md) («Segundo sensor de
temperatura y humedad»).

## Los atomizadores llegan a tiempo máximo una y otra vez

**Síntoma.** Motivo `tiempo_maximo` repetido, o la alerta «Actuador en tiempo máximo» (3
veces en una hora).

**Causa probable.** Los atomizadores agotan `tiempos_maximos.atomizadores_s` antes de que
la humedad llegue a objetivo + banda, que es cuando se apagan.

**Qué mirar.**

- La gráfica de humedad y las franjas de actividad: ¿sube la humedad mientras nebulizan?
- El agua del depósito.
- Las consignas: objetivo y banda de humedad, tiempo máximo y pausa.
- Cuánto ventila la caja (renovación y CO₂ máximo): el ventilador mete aire fresco por el
  HEPA y el de dentro sale por la salida pasiva.

**Qué hacer.** Rellena el depósito si falta agua y revisa que los dos atomizadores
nebulizan. El tiempo máximo es una salvaguarda: tras agotarlo, el actuador descansa
`pausa_s` y no se puede saltar. Si cambias las consignas, hazlo dentro de los
[rangos válidos](api.md#rangos-válidos). Si además no sube la humedad, acabará en
[sin efecto](#un-actuador-sale-como-sin-efecto).

Origen: [api.md](api.md) («`GET /api/consignas`», «Comportamiento ante fallos») y
[web/README.md](../web/README.md) («Alertas y notificaciones»).

## Un actuador sale como sin efecto

**Síntoma.** Motivo y fallo `sin_efecto`, con bloqueo de 30 minutos. En los atomizadores:
«El atomizador A no sube la humedad: revisa el agua del depósito».

**Causa probable.** Agotó su tiempo máximo 3 veces seguidas sin subir su variable al
menos 2 puntos de humedad (atomizadores) o 0,5 °C (calentador). Lo típico en los
atomizadores es el **depósito vacío**, con los discos trabajando en seco, que los daña.

**Qué mirar.**

- Agua en el depósito y estado de los discos. Con el sensor de nivel activado
  (`deposito_sensor`) el depósito vacío sale antes y con otro motivo: `sin_agua`, con el
  aviso «Depósito: El flotador no detecta agua…». Si sale con agua en el depósito, mira
  el flotador: cable suelto (se lee «sin agua»), boya atascada o montada al revés
  ([hardware.md](hardware.md), «Sensor de nivel del depósito»).
- La placa del atomizador: si pide pulsar un botón para arrancar, hace falta
  `ATOMIZADOR_POR_PULSO`.
- El cableado de la salida (MOSFET o relé, carga y fuente de 5 V): su pin y su esquema en
  la ficha de la placa (`/placas/<id>#salidas` y `/placas/<id>#esquema`).

**Qué hacer.**

- Rellena el depósito. Al acabar el bloqueo la caja prueba un solo ciclo; si tampoco
  sube, otros 30 minutos. El aviso desaparece cuando un ciclo logra la subida mínima o la
  variable llega a consigna.
- Para comprobar el cableado, prueba cada salida desde su menú (toca su nombre en la web; pasos y tabla de diagnóstico en
  [Comprobar cada salida recién cableada](hardware.md#comprobar-cada-salida-recién-cableada)).
  No se puede probar una salida mientras está bloqueada, y los atomizadores se prueban
  siempre con agua.

**Si dice «Ventilar no baja la humedad» o «la temperatura».** No es una avería: la medida pasa del
máximo de las consignas y tres ciclos de ventilador no la han bajado 2 puntos o 0,5 °C. Lo normal es
que el aire de la habitación esté igual de húmedo o de caliente que ese máximo. La caja lo vuelve
a intentar cada 30 minutos y sigue renovando el aire y vigilando el CO₂. Compara con la
habitación: si está mejor que la caja, falta caudal (filtro sucio, salida estrecha:
[hardware.md](hardware.md), «Ventilar por humedad o por calor»); si no, sube el máximo o mejora
el aire de la habitación.

Origen: [api.md](api.md) («Comportamiento ante fallos»), [hardware.md](hardware.md) y
[firmware/README.md](../firmware/README.md) («Qué hace con los actuadores»).

## El deshumidificador no baja la humedad

**Síntoma.** La alerta «no consigue bajar la humedad», o la humedad pasa de su máximo y el aparato no
arranca. «Ahora» dice el motivo en su fila.

| Qué dice | Causa probable | Qué hacer |
|---|---|---|
| No consigue bajar la humedad | El depósito lleno (se para solo), el aparato apagado en su botón, la caja abierta, o es pequeño para esa caja | Vacíalo y mira que arranca al darle corriente. La caja lo reintenta sola cada 30 min |
| Las consignas no ponen humedad máxima | Sin ella no enciende nunca | Ponla en «Consignas» |
| Primero se ventila | Es lo normal: seca si un ciclo de ventilador no la baja | Para que no espere, «Solo secar» o «Las dos cosas a la vez», en «Luz, aire y bomba» |
| Su compresor descansa | Hace menos de 3 min que se apagó, o que arrancó la placa | Espera |
| La temperatura pasa de su máximo | Secar calienta la caja | Sácalo fuera con tubos o ventila más |
| Mientras nebuliza un atomizador | Nunca van a la vez | Si pasa mucho, separa la humedad máxima del objetivo |

**La caja dice que seca y el aparato está parado.** Suele ser un aparato de botón electrónico, que no
arranca al volver la corriente: hace falta uno de interruptor mecánico.

Origen: [api.md](api.md) («Deshumidificador», en «Comportamiento ante fallos») y
[hardware.md](hardware.md) («Deshumidificador»).

## El aparato de frío no baja la temperatura

**Síntoma.** La alerta «no consigue bajar la temperatura», o la temperatura pasa de su máximo y el aparato
no arranca. «Ahora» dice el motivo en su fila.

| Qué dice | Causa probable | Qué hacer |
|---|---|---|
| No consigue bajar la temperatura | El aparato apagado en su botón o por su propio termostato, su calor se queda dentro o en la misma habitación, la caja abierta, o es pequeño para esa caja | Pon su termostato al mínimo, mira que arranca al darle corriente y saca fuera su calor. La caja lo reintenta sola cada 30 min |
| Las consignas no ponen temperatura máxima | Sin ella no enciende nunca | Ponla en «Consignas» |
| Primero se ventila | Es lo normal: enfría si un ciclo de ventilador no la baja | Si fuera hace más calor que dentro, elige «Solo enfriar» en «Luz, aire y bomba» |
| Su compresor descansa | Hace menos de 3 min que se apagó, o que arrancó la placa. Si le quedaba poco para su tiempo máximo, espera la pausa entera | Espera |
| Ya no hace falta, pero su compresor gira al menos 2 min | Es su mínimo encendido | Nada: para solo |
| Mientras calienta un calentador | Nunca van a la vez | Si pasa mucho, separa la temperatura máxima del objetivo |
| Está en su suelo | La caja está a 8 °C o menos | Nada: no enfría más, diga lo que diga la consigna |

**Enciende y apaga cada pocos minutos.** El aparato es grande para la caja: enfría una banda entera en el
mínimo del compresor. Sube la banda de temperatura.

**Gotea.** Enfriar condensa el agua del aire. Ponle desagüe y aleja la electrónica; la web avisa cuando la
caja está a menos de 2 °C de su punto de rocío.

Origen: [api.md](api.md) («Aparato de frío», en «Comportamiento ante fallos») y
[hardware.md](hardware.md) («Aparato de frío»).

## La válvula de dióxido de carbono está bloqueada o no dosifica

**Síntoma.** La alerta «válvula de CO₂ bloqueada», «demasiado CO₂: ventila la habitación», o el CO₂ pasa por
debajo de su mínimo y la válvula no abre. «Ahora» dice el motivo en su fila.

**Con la alerta de demasiado CO₂, primero la habitación**: ábrela, sal si te mareas y, ya ventilada, cierra la
botella. La caja ha pasado de 2000 ppm: o el regulador da demasiado caudal, o la electroválvula no cierra. La
alerta se va sola al bajar de 1900 ppm.

| Qué dice | Causa probable | Qué hacer |
|---|---|---|
| Bloqueada: cinco pulsos sin que suba el CO₂ | La botella vacía o cerrada, la aguja muy cerrada, el tubo suelto o una fuga hacia la habitación | Ventila, cierra la botella y busca la fuga con agua jabonosa. Después, «Quitar el bloqueo» en «Mantenimiento», con la contraseña de actualización |
| Bloqueada: la placa no puede leer o guardar lo dosificado | Su memoria está dañada o se quedó a medias | Quita el bloqueo; si vuelve, no uses la válvula con esa placa |
| Tope del día alcanzado | La caja pierde el gas o el caudal es corto | Mira que cierre bien. Vuelve sola al día siguiente |
| Las consignas no ponen CO₂ mínimo | Sin él no abre nunca | Ponlo en «Consignas», aceptando el aviso |
| La luz está apagada | Sin luz las plantas no gastan CO₂ | Es lo normal; si no, revisa el horario |
| La placa no tiene hora | No sabe si toca luz ni qué día es | La pone la web en unos segundos |
| Mientras se ventila | El gas se iría fuera | Espera; si ventila siempre, baja la renovación o sube el CO₂ máximo |
| Falta la extracción | El ventilador está en modo manual | Devuélvelo a automático |
| La lectura no es de fiar | La autocalibración está activada, o el sensor da menos de 200 ppm | Apágala en «Ajustes de la instalación» y calibra el sensor |

Origen: [api.md](api.md) («CO₂ para plantas», en «Comportamiento ante fallos») y
[hardware.md](hardware.md) («CO₂ para plantas»).

## El riego está bloqueado o no riega

**Síntoma.** La alerta «Riego bloqueado», o la tierra sigue seca y la bomba no enciende. «Ahora» dice el
motivo en la fila «Riego».

| Qué dice | Causa probable | Qué hacer |
|---|---|---|
| Bloqueado: ha regado dos veces sin que suba la humedad | No hay agua, el tubo está suelto, atascado o fuera de la maceta, o la sonda no está en ella | Arréglalo, prueba la bomba desde su menú tras quitar el bloqueo en **«Mantenimiento»** → «Riego», con la contraseña de actualización |
| Bloqueado: lo guardado no se entiende | La memoria de la placa quedó a medias | Mira que la maceta no esté empapada y quita el bloqueo |
| Tope de hoy | Ya no cabe otra dosis en el máximo de bomba del día | Vuelve solo mañana. Si pasa a menudo, la dosis es corta, la maceta drena de más o se riega fuera |
| Agua en la bandeja | Ha rebosado, o el flotador está suelto o montado al revés (cierra **en seco**) | Vacíala; si está seca, mira el flotador con el polímetro |
| Sin sensor | Riego por humedad con la sonda suelta, sin montar o sin calibrar | [Un sensor sale en fallo](#un-sensor-sale-en-fallo); calíbrala en «Mantenimiento» |
| Sin hora | Riego por horario y la placa se ha reiniciado sin la web en marcha | Enciende la web: le pone la hora sola |

**Sigue saliendo agua con la bomba parada.** Es un sifón, no la placa: el depósito está más alto que la
salida del tubo. Bájalo o pon un corte de sifón.

Origen: [api.md](api.md) («Riego», en «Comportamiento ante fallos») y [hardware.md](hardware.md)
(«Riego con una bomba»).

## El sensor de dióxido de carbono marca valores raros

**Síntoma.** Al aire libre marca claramente otra cosa que 400–450 ppm, las dos cajas
abiertas y juntas se llevan más de 100 ppm, o las lecturas bajan semana a semana.

**Causa probable.**

- `altitud_m` sin poner o mal: sin ella el sensor da de menos (del orden de un 1 % por
  cada 100 m).
- Autocalibración activada en una cámara que no se ventila a fondo cada semana: el sensor
  va bajando sus lecturas.
- Deriva normal sin recalibrar.

**Qué mirar.** `altitud_m` y `co2_autocalibracion` (panel, «Ajustes de la instalación», o
`GET /api/ajustes`) y que `sensores.scd40.configurado` de `/api/estado` sea `true`.

**Qué hacer.**

1. Pon la altitud correcta.
2. Deja la autocalibración apagada, salvo que la caja se abra y ventile varios minutos al
   menos una vez por semana.
3. Calibra **al aire libre**, siguiendo
   «Altitud y calibración del CO₂» de [hardware.md](hardware.md). Nunca
   dentro de la cámara en marcha ni en una habitación cerrada con gente.

Si la calibración falla: `no_preparado` quiere decir que el sensor no lleva 3 minutos
midiendo sin fallos (espera y repite); `calibracion_rechazada`, que sigue con la que
tenía; `error_interno`, que no se sabe si se aplicó (mira `fallos` y repite).

Origen: [hardware.md](hardware.md) («Altitud y calibración del CO₂») y [api.md](api.md)
(«`POST /api/calibracion/co2`»).

## El pH o la conductividad del agua saltan o no cuadran

**Síntoma.** La lectura baila sin que nadie toque el agua, cambia al encender una bomba, o no
coincide con un medidor de mano. Nada se enciende ni se apaga por ella: solo informa.

| Qué se ve | Causa probable | Qué hacer |
|---|---|---|
| Salta, o cambia al encender algo o al meter la otra sonda | Corriente que se fuga al agua: los circuitos no están aislados | Mete la sonda sola en un vaso con la misma agua: si ahí está quieta, es eso. Pon un aislador en cada una ([hardware.md](hardware.md#sondas-de-ph-y-de-conductividad-opcionales)) |
| «Sin calibrar» en el panel | La sonda no tiene ningún punto guardado | «Mantenimiento» → «pH y conductividad del agua» |
| Se desvía poco a poco, o tarda en quedarse quieta | Sonda sucia, seca o vieja; toca calibrar | Límpiala y calibra. Si no lo arregla, cambia la sonda |
| El pH sale fuera de rango o clavado | Cable BNC flojo o mojado, o ampolla rota | Seca y aprieta el conector y mira la ampolla |
| La conductividad marca casi cero | Sonda fuera del agua o con burbujas | Sumérgela entera y muévela |
| No sale en el panel | El circuito sigue en modo serie (LED verde) o no le llega corriente | Pásalo a I²C (LED azul) y espera un minuto |


## La estación se reinicia sola

**Síntoma.** Eventos de reinicio (`uptime_s` vuelve a empezar), o alerta de reinicio con
`diagnostico.motivo_reinicio` en `perro_guardian` o `caida_tension`.

**Causa probable.**

- `caida_tension`: caída o pico de tensión. Lo primero que hay que sospechar es una
  fuente insuficiente o que los arranques de las cargas hunden la tensión de la placa.
- `perro_guardian`: el firmware se colgó (o entró en pánico el perro guardián de tareas).
  La placa arranca con todo apagado.

**Qué mirar.**

- `diagnostico` en `/api/estado`: `motivo_reinicio`, `memoria_minima_bytes` (si baja día
  tras día, hay una fuga) y `ciclo_maximo_ms` (lo normal, poco más de 250).
- Fuente de las cargas: **al menos 3 A por caja**, mejor 4 A.
- ESP32 por su USB, con su propio cargador, y masa común con la fuente de las cargas.
- El condensador de 470–1000 µF junto a las borneras de 5 V.

**Qué hacer.** Para `caida_tension`, separa las dos alimentaciones o usa una fuente de
4 A, añade el condensador y mide el consumo
([Presupuesto de corriente](hardware.md#presupuesto-de-corriente)). No conectes a la vez
el USB y el pin `5V`/`VIN` sin comprobar que la placa lleva un diodo entre los dos. Para
`perro_guardian`, mira qué versión de firmware lleva y el puerto serie.
La etapa de potencia de [hardware.md](hardware.md#etapa-de-potencia-y-alimentación) es
una propuesta sin probar: confírmala con tus piezas.

Origen: [api.md](api.md) («`GET /api/estado`»), [hardware.md](hardware.md) («Etapa de
potencia y alimentación») y [web/README.md](../web/README.md) («Alertas y
notificaciones»).

## La actualización por WiFi falla

**Síntoma.** El panel o `tools/ota.sh` no actualizan la estación.

| Error | Causa probable | Qué hacer |
|---|---|---|
| `403 ota_desactivado` | La estación no tiene contraseña de actualización | Ponla en el portal (botón **BOOT** 3 s) o con `OTA_CLAVE` en `secrets.h` |
| `401 no_autorizado` | La contraseña falta o no es correcta | Escríbela bien. Si se ha olvidado, solo queda flashear por USB la **imagen completa**, que borra WiFi, consignas y contraseña ([Poner la contraseña](../firmware/README.md#poner-la-contraseña)) |
| `503 ocupado` | El firmware en marcha aún está a prueba (60 s) o la estación se está reiniciando | Espera a que pase el minuto de prueba y repite |
| `413` o `422 firmware_invalido` | El archivo no cabe, no es un firmware de ESP32 o no coincide el MD5 | Sube la aplicación (`firmware.bin`), no la imagen `-completo.bin`. Sigue en uso el anterior |

**Qué mirar.** `curl http://<estación>/api/info`: `ota.habilitado`, `ota.confirmado` y
`version`. En la web, los eventos de la estación guardan el resultado.

**Otros casos.**

- Un firmware anterior al 0.3.0 no se puede actualizar por WiFi: flashéalo una vez por
  USB con `pio run -e esp32dev -t upload`.
- La subida se corta: la estación sigue con el firmware anterior sin reiniciar.
- Vuelve con la versión de antes: la web dice cuál de los dos casos es. Si el archivo era la
  misma versión, no ha cambiado nada. Si «no ha arrancado bien», el firmware nuevo se reinició
  durante la prueba y la placa volvió sola al anterior, con el que regula con normalidad; entre
  paréntesis va el motivo que la placa guardó en su registro de arranques (sin la capacidad
  `registro` no se sabe):
  - Error interno o se ha quedado colgado: es un fallo de esa versión. Pulsa «Preparar el
    registro de errores» para enviarlo y espera a la siguiente.
  - Caída de tensión: revisa el cargador, el cable y las conexiones de 5 V, y luego
    «Intentarlo otra vez».
  - Se quedó sin corriente: no la desenchufes ni guardes en el portal en ese minuto.
- La web ya no ofrece una versión («falló en esta caja; se ofrecerá la siguiente versión»): es
  la que no arrancó. No se pone sola ni con «Actualizar las N cajas»; se puede repetir en
  «Firmware» de la estación, con «Intentarlo otra vez».

Origen: [api.md](api.md) («`POST /api/ota`»), [firmware/README.md](../firmware/README.md)
(«Actualizar por WiFi») y [web/README.md](../web/README.md) («Actualizar el firmware»).

## La web pide un token o una contraseña

**Síntoma.** El panel muestra «Token de la estación», cambiar consignas o ajustes falla
diciendo que la estación pide un token, o la API responde `401 no_autorizado`.

**Causa probable.** En el portal de esa estación está marcada la casilla que protege los
cambios (anuncia `auth: "token"`). Si antes funcionaba, la contraseña ha cambiado.

**Qué mirar.** `auth` en `/api/info`.

**Qué hacer.** Escribe en el panel la **contraseña de actualización** de la caja: ese es
el token. Para dejar de pedirlo, abre el portal (botón **BOOT** 3 s), desmarca la casilla
y escribe la contraseña actual.

Es otra cosa distinta:

- La página `/entrar` pide `SETOPS_CLAVE`, la contraseña de acceso a la web.
- La prueba y el modo manual de cada salida (su menú) y «Actualizar el firmware» usan la contraseña de actualización, haya
  token o no: la web la pide solo si no la tiene guardada.

Origen: [api.md](api.md) («Autenticación»), [firmware/README.md](../firmware/README.md)
(«Proteger los cambios con la contraseña») y [web/README.md](../web/README.md)
(«Contraseña de acceso», «Panel e histórico»).

## Huecos en las gráficas

**Síntoma.** Tramos sin línea en el histórico.

**Causa probable.**

- La estación o la web estaban apagadas, o la estación desconectada (también durante una
  actualización del firmware).
- En su dirección respondía otra estación: esas lecturas no se guardan.
- La web no pudo escribir en el SQLite (sale como aviso grave).
- `SETOPS_RECOLECTOR=no`: el histórico solo crece con alguna página abierta.
- Retención (`SETOPS_RETENCION_DIAS`) menor que el rango: las gráficas de 24 h, 7 y 30
  días empiezan donde empieza lo que queda.
- Justo tras actualizar la web, 90 días y 1 año pueden salir incompletos mientras se
  calculan los resúmenes por hora.

**Qué mirar.** Los eventos de la estación (desconexión, reconexión, reinicio, otra
estación), los avisos del panel, `GET /api/salud` de la web (`ultimaLectura` y
`recolector`) y su registro.

Para saber si la placa **perdió la WiFi o se colgó** (firmware 0.26.0), abre «Diagnóstico»
de la estación y mira «Caídas de la WiFi» en «Chip, red y diagnóstico»: la placa cuenta desde su último arranque las veces que se quedó sin WiFi,
lo que duró la última, el tiempo total sin red y las veces que abrió sola su red de
configuración. Si hay caídas, la placa siguió regulando y solo faltó la red: acerca el
router o la antena y mira la señal. Si no hay ninguna y «Encendida» dice que lleva poco,
la placa se reinició: el motivo está en «Último reinicio» y en los arranques del
registro (`perro_guardian` o `panico` es que se colgó; `caida_tension`, la alimentación).
Esas cuentas viven en la memoria de la placa y un reinicio las pone a cero.

**Qué hacer.** Arregla la causa. Para no perder datos, deja la web en un equipo o servidor
siempre encendido. Los huecos ya producidos se quedan; la caja siguió controlando sola si
tenía corriente.

Origen: [web/README.md](../web/README.md) («Ejecutar en un servidor», «Panel e
histórico») y [api.md](api.md) («`GET /api/placa`», «Caídas de la WiFi»).

## Mantenimiento periódico

| Tarea | Cuándo | Cómo |
|---|---|---|
| Rellenar el depósito de agua | Sin plazo fijado en los documentos; siempre que salga `sin_efecto` | Con la caja en pausa (**«Pausar la caja»**) |
| Vaciar y limpiar el depósito de la niebla | Cada **3 días** como recordatorio de fábrica: es el plazo de limpieza que la EPA da para un humidificador doméstico (que pide además vaciarlo a diario; los CDC, vaciarlo y limpiarlo a diario) | Con la caja en pausa. Vaciarlo del todo, frotar con un cepillo lo que toca el agua, el producto que diga el fabricante de los atomizadores (si no dice nada, agua oxigenada al 3 %), aclarar con varios cambios de agua del grifo y rellenar con agua limpia. Reduce el riesgo de respirar lo que crece en el agua, no lo quita. El porqué y los pasos, en «Mantenimiento» → «Limpieza del depósito» → «Por qué y cómo» |
| Limpiar los discos de los atomizadores | Sin plazo fijado en los documentos | Con la caja en pausa. No los hagas funcionar en seco: se dañan |
| Cambiar el filtro HEPA | Sin plazo fijado en los documentos | Hay un filtro de repuesto en la [lista de materiales](hardware.md#lista-de-materiales-para-dos-cajas) |
| Calibrar el CO₂ | Unas **dos veces al año** o entre cultivos; además, al estrenar el sensor o la caja, al cambiar la altitud y si marca raro | Al aire libre (pasos en [hardware.md](hardware.md), «Calibrar») |
| Contrastar el sensor de humedad | Cada **6 meses** o entre cultivos; además, si el segundo sensor y el principal dejan de coincidir | La prueba de la sal, una noche en un recipiente hermético (pasos en [hardware.md](hardware.md), «Contrastar el sensor de humedad») |
| Calibrar las sondas de pH y de conductividad | Cada **60 días** como punto de partida; además, al estrenarlas y si no cuadran | «Mantenimiento» → «pH y conductividad del agua», con soluciones nuevas (pasos en [hardware.md](hardware.md#sondas-de-ph-y-de-conductividad-opcionales)) |

La web lleva la cuenta de cada tarea en la subsección **«Mantenimiento»** de la
estación: pulsa **«Hecho hoy»** al hacerla y avisa cuando vuelve a tocar,
por horas de atomizador o de ventilador o por días. Sus recordatorios por defecto (filtro
500 h de ventilador, discos 3 000 h de atomizador, calibración del CO₂ 180 días, sondas del
agua 60 días, limpieza de la caja 30 días y del depósito 3 días) son un punto de partida, no una cifra medida; el del depósito lo pones tú con lo
que aguanta el de tu caja ([web/README.md](../web/README.md), «Mantenimiento»).

La pausa apaga atomizadores, ventilador y calentador de 1 a 30 minutos y la caja vuelve
sola a regular ([api.md](api.md), «`POST /api/pausa`»; en la web, 10, 20 o 30 minutos).

Origen: [hardware.md](hardware.md), [api.md](api.md),
[firmware/README.md](../firmware/README.md) («Qué hace con los actuadores») y
[web/README.md](../web/README.md) («Pausar la caja»).
