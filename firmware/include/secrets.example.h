// Copia este archivo a secrets.h (git lo ignora) y rellena lo que necesites.
// Todo es opcional: sin secrets.h el firmware compila igual y la WiFi se configura
// desde el portal (ver README.md).
#pragma once

// Red a la que conectarse en el primer arranque, antes de que haya nada guardado en
// el portal. Lo que se guarda en el portal (NVS) tiene prioridad sobre esto.
#define WIFI_SSID "mi-red"
#define WIFI_CLAVE "mi-clave"

// Contraseña del punto de acceso del portal de configuración (8 a 63 caracteres).
// Sin definir, el portal es una red abierta.
// #define PORTAL_CLAVE "cambia-esto"
