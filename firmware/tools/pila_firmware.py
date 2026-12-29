# Vigila la pila que reserva cada función del firmware. Script posterior de PlatformIO
# (platformio.ini, `extra_scripts`): no se ejecuta a mano.
#
# loop() atiende las peticiones HTTP en su misma tarea. Con setops::atender() paga cada una de ellas, así
# que lleva un tope propio: el 0.46.0 lo dobló sin tocarla (el compilador le incrustó otra función)
# y la placa se reiniciaba con la primera consulta. Los tests nativos no lo ven: el PC tiene pila de sobra.
# Lee los .su que deja `-fstack-usage`. Qué hacer si falla: README.md, «Pila».

import os
import sys

Import("env")  # noqa: F821 (lo define PlatformIO)

MAXIMO = 5120
MAXIMO_ATENDER = 2048
FUENTES = ("lib/setops_core/src/", "src/")


def comprobar_pila(source, target, env):
    funciones = []
    for carpeta, _, archivos in os.walk(env.subst("$BUILD_DIR")):
        for nombre in archivos:
            if not nombre.endswith(".su"):
                continue
            with open(os.path.join(carpeta, nombre), encoding="utf-8") as archivo:
                for linea in archivo:
                    campos = linea.rstrip("\n").split("\t")
                    if len(campos) >= 2 and campos[0].startswith(FUENTES):
                        funciones.append((int(campos[1]), campos[0]))
    atender = [b for b, f in funciones if "setops::atender(const" in f]
    if not atender:
        sys.stderr.write("ERROR firmware: no se encuentra la pila de setops::atender() en los .su\n")
        return 1
    mayor = max(funciones)
    print("pila: atender() %d bytes de %d; la mayor, %d de %d" % (max(atender), MAXIMO_ATENDER, mayor[0], MAXIMO), flush=True)
    malas = [(b, f) for b, f in funciones if b > MAXIMO]
    malas += [(b, "setops::atender()") for b in atender if b > MAXIMO_ATENDER]
    for bytes_, funcion in malas:
        sys.stderr.write("ERROR firmware: %s reserva %d bytes de pila: firmware/README.md, «Pila».\n" % (funcion, bytes_))
    return 1 if malas else 0


comprobacion = env.Alias(
    "pila_firmware",
    "$BUILD_DIR/${PROGNAME}.bin",
    env.VerboseAction(comprobar_pila, "Comprobando la pila del firmware"),
)
env.AlwaysBuild(comprobacion)
env.Default(comprobacion)
env.Depends(env.Alias("upload"), comprobacion)
