# setops

![Logo de setops](logo.png)

Las cajas de cultivo de setas y plantas [setops](https://github.com/devenirmovimiento/setops) en
el panel de Home Assistant: cada caja en vivo (humedad, CO₂, temperatura y sus salidas), el
histórico, los cultivos con su diario, las tareas y las consignas.

Necesita al menos una caja de setops con su firmware en la misma red: cómo montarla y grabarle
el firmware, en [Cómo empezar](https://setops.devenirmovimiento.es/empezar).

Es la web de setops de siempre, local y sin cuenta, dentro de la barra lateral de Home
Assistant. Encuentra las estaciones solas en la red local y las cajas siguen funcionando
aunque la app esté parada. Con el add-on Mosquitto, cada caja y sus cultivos salen además como
dispositivos y entidades de Home Assistant (MQTT discovery). Se puede abrir también sin Home
Assistant, en un puerto propio, y empezar con la base de una instalación de Docker. Para amd64
y aarch64 (Raspberry Pi 4 o 5 de 64 bits).

Instalación y opciones: pestaña **Documentación**.
