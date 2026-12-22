# Entregar una caja montada a otra persona

Una caja ya montada, configurada y probada puede pasar a otra instalación sin rehacerla:
quien la recibe solo le pone su WiFi, la da de alta en su web y fija su propia contraseña
de actualización. Esta guía tiene dos partes: lo que hace **quien entrega** antes de
soltarla y lo que hace **quien la recibe**.

## Qué viaja con la caja y qué no

La placa guarda en su memoria (la NVS del ESP32) todo lo que hace falta para regular, y lo
conserva tras reinicios, cortes de luz y actualizaciones por WiFi:

| Viaja con la caja | Dónde se cambia |
|---|---|
| La **composición**: qué salidas tiene, qué conmuta cada una (MOSFET, relé…), sus pines y los de los sensores (flotador, sonda del sustrato, I²C) | Web: estación › Placa y composición |
| La **polaridad** de cada salida | Portal o web (pide la contraseña de actualización) |
| Los **ajustes de la instalación**: calentador, altitud, autocalibración del CO₂, sensor del depósito, sonda del sustrato, potencia del ventilador, correcciones del SHT45 | Web: estación › Configuración › Instalación («Ajustes de la instalación», plegada) |
| Las **consignas**, con el ciclo de día y noche | Web: estación › Configuración › Consignas |
| El **nombre** de red (`setops-<nombre>.local`) | Portal o web |
| La **WiFi** | Portal |
| Si está **fuera de servicio** | Web |
| La **contraseña de actualización** y si protege también los cambios | Portal; cambiarla o quitarla, también en la web (estación › Configuración › Contraseña de la caja, con el firmware 0.30.0) |
| Las **últimas 24 h** de historial de la propia placa | — (la web nueva las recupera al darla de alta) |

**No viaja**, porque vive en la web de quien entrega: el histórico completo, los cultivos y
su diario, las alertas y los mantenimientos. El **modo manual** tampoco: vive en RAM y
vuelve a `auto` en cada arranque.

## Quien entrega

Este repaso se hace desde la web: estación › Configuración › «Zona de peligro» › **Preparar
para entregar** (`/estaciones/<id>/entregar`). La página lo comprueba en vivo contra la placa
y dice, paso a paso, qué está hecho y qué falta, con el botón que lo arregla cuando se puede:
el firmware publicado en las dos particiones (lleva las dos pasadas), la caja en servicio,
todas las salidas en automático y los sensores sin fallos. La contraseña de actualización no
la puede leer ni cambiar: explica cómo hacerlo en el portal y la marcas tú a mano. Saca la
ficha de entrega para imprimir (nombre de red, MAC, firmware, composición, ajustes, consignas
y el enlace a esta guía) y termina con el CSV y «Quitar esta estación». Los pasos, por si
prefieres hacerlos a mano o la web no llega a la placa:

1. **Actualiza la caja a la última versión publicada** (web: estación › Mantenimiento ›
   Firmware, o `firmware/tools/ota.sh` con el `.bin` de la
   [versión publicada](https://github.com/devenirmovimiento/setops/releases)). Hazlo
   **dos veces seguidas**, dejando que la primera se confirme (un minuto): el ESP32 tiene
   dos particiones de aplicación y así ninguna conserva un firmware anterior.

   > [!important] Si compilaste el firmware con tu `secrets.h`
   > Un binario compilado con `OTA_CLAVE` (o `WIFI_CLAVE`) en `secrets.h` lleva esa
   > contraseña dentro, legible por cualquiera que vuelque la flash por USB. Los binarios
   > publicados no llevan ninguna. Las dos pasadas con el publicado la quitan de las dos
   > particiones.

2. **Cambia la contraseña de actualización** por una nueva, para quien la recibe, o
   **quítala**: botón **BOOT** 3 segundos, conéctate a la red `setops-<nombre>` y, en
   `http://192.168.4.1/`, escribe la actual y la nueva (o marca «Quitar la contraseña y desactivar la actualización por WiFi»).
   Con el firmware 0.30.0 se hace también sin tocar la placa, desde la web: estación ›
   Configuración › «Contraseña de la caja» («Cambiar la contraseña» o «Quitar la contraseña»).
   No entregues la de tu instalación: es la que usan tus otras cajas. Si la quitas, quien
   la recibe pone la suya en el mismo portal, sin necesitar ninguna.

   La contraseña vieja puede quedar en sectores ya invalidados de la NVS hasta que la
   placa los recicle. Si te preocupa, la única forma de borrarla del todo es grabar por USB
   la **imagen completa** (`setops-firmware-X.Y.Z-completo.bin` en `0x0`), que deja la
   placa de fábrica: entonces la composición, los ajustes y las consignas también se
   pierden, y quien la recibe los rehace (apunta antes `GET /api/composicion`,
   `GET /api/ajustes` y `GET /api/consignas`).

3. **Déjala en servicio y en automático.** Quítale «Fuera de servicio» si lo tiene. Si
   alguna salida está en manual, devuélvela a `auto` (o reinicia la placa).

4. **Revisa los sensores** en el panel: SHT45, SCD40 y, si los lleva, flotador y sonda del
   sustrato, sin fallos. Si una sonda lee con un desfase conocido (pasa con algunas DS18B20
   no originales), apúntalo para quien la recibe.

5. **Exporta lo que quieras conservar** (estación › Histórico › «CSV de 30 días») y **quita la estación
   de tu web**: estación › Configuración › «Zona de peligro» › Quitar esta estación. Borra
   su histórico, eventos, alertas y cultivos de tu base; a la placa no le hace nada. Si
   sigue enchufada en tu red, la app de Home Assistant la volvería a encontrar por mDNS:
   quítala cuando ya esté desenchufada.

6. **Entrega** con la caja: la contraseña de actualización nueva (si pusiste una), su nombre
   de red y esta guía.

## Quien la recibe

1. **Instala la web** si aún no la tienes: con Docker o como app de Home Assistant, ver
   «Cómo empezar» en el [README](../README.md) o `/empezar` en cualquier instalación.
2. **Ponle tu WiFi.** Enchufa la caja: al minuto de no encontrar su red de antes abre la
   suya, `setops-<nombre>`. Conéctate con el móvil y, en `http://192.168.4.1/`, escribe tu
   WiFi y su contraseña. Puedes cambiarle el nombre. Si no te dieron contraseña de
   actualización, ponle una aquí (de 8 a 64 caracteres): sin ella no se le puede actualizar
   el firmware por WiFi. No toques la polaridad ni las salidas: ya vienen bien.
   «Guardar y reiniciar».
3. **Dala de alta** en Sistema › Estaciones: en la app de Home Assistant aparece sola por
   mDNS; con Docker, añádela por `setops-<nombre>.local` o por su IP. Al darla de alta la web
   recupera las últimas 24 h que guarda la placa.
4. **Guarda la contraseña de actualización en la web** (estación › Mantenimiento ›
   Firmware) para actualizarla desde ahí y, si quieres, con «Actualizar sola».
5. **Comprueba lo que trae**: la composición (estación › Placa y composición) y los «Ajustes
   de la instalación» (estación › Configuración › Instalación) ya vienen hechos. Ajusta la **altitud** a la
   de tu casa (el sensor de CO₂ la usa) y las **consignas** a lo que vayas a cultivar.
6. **Prueba las salidas** (estación › Placa y composición › Salidas, con la contraseña de
   actualización) y deja la caja
   unas horas mirando la gráfica antes de meter un cultivo.

Si algo no responde, [docs/problemas.md](problemas.md).
