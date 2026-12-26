# Vigila que el firmware quepa con margen en su partición de aplicación. Script posterior de
# PlatformIO (platformio.ini, `extra_scripts`): no se ejecuta a mano.
#
# Tras compilar imprime «firmware: N bytes de M (P %)», donde N es lo que ocupa el .bin (lo que
# se escribe por USB o por WiFi) y M la partición de aplicación más pequeña de la tabla en uso.
# Pasado el 80 % avisa; pasado el 90 %, la compilación falla y no se llega a subir a la placa.
# Qué hacer entonces: README.md, «Tamaño del firmware».

import os
import sys

Import("env")  # noqa: F821 (lo define PlatformIO)

AVISO_PCT = 80
MAXIMO_PCT = 90


def bytes_de(texto):
    """Un tamaño de la tabla de particiones: decimal, 0x..., o con sufijo K o M."""
    unidad = {"K": 1024, "M": 1024 * 1024}.get(texto[-1:].upper())
    return int(texto[:-1], 0) * unidad if unidad else int(texto, 0)


def particion_de_aplicacion(tabla):
    """Tamaño de la partición de aplicación más pequeña: con OTA tiene que caber en todas."""
    tamanos = []
    with open(tabla, encoding="utf-8") as archivo:
        for linea in archivo:
            campos = [c.strip() for c in linea.split("#")[0].split(",")]
            if len(campos) < 5 or campos[1] not in ("app", "0"):
                continue
            if campos[2] == "factory" or campos[2].startswith("ota_"):
                tamanos.append(bytes_de(campos[4]))
    return min(tamanos) if tamanos else None


def comprobar_tamano(source, target, env):
    tabla = env.subst("$PARTITIONS_TABLE_CSV")
    particion = particion_de_aplicacion(tabla) if os.path.isfile(tabla) else None
    if not particion:
        sys.stderr.write(
            "ERROR firmware: no se puede leer la partición de aplicación de la tabla «%s»\n" % tabla
        )
        return 1

    ocupado = os.path.getsize(env.subst("$BUILD_DIR/${PROGNAME}.bin"))
    porcentaje = ("%.1f" % (100 * ocupado / particion)).replace(".", ",")
    print("firmware: %d bytes de %d (%s %%)" % (ocupado, particion, porcentaje), flush=True)

    if ocupado * 100 > particion * MAXIMO_PCT:
        sys.stderr.write(
            "ERROR firmware: el binario pasa del %d %% de su partición de aplicación (%s): sobran "
            "%d bytes. Hay que recortar: firmware/README.md, «Tamaño del firmware».\n"
            % (MAXIMO_PCT, os.path.basename(tabla), ocupado - particion * MAXIMO_PCT // 100)
        )
        return 1
    if ocupado * 100 > particion * AVISO_PCT:
        sys.stderr.write(
            "AVISO firmware: el binario pasa del %d %% de su partición de aplicación; la "
            "compilación fallará al pasar del %d %% (quedan %d bytes). Ver firmware/README.md, "
            "«Tamaño del firmware».\n"
            % (AVISO_PCT, MAXIMO_PCT, particion * MAXIMO_PCT // 100 - ocupado)
        )
    return 0


# Un objetivo propio y no una acción posterior del .bin: así también se comprueba cuando no hay
# nada que recompilar.
comprobacion = env.Alias(
    "tamano_firmware",
    "$BUILD_DIR/${PROGNAME}.bin",
    env.VerboseAction(comprobar_tamano, "Comprobando el tamaño del firmware"),
)
env.AlwaysBuild(comprobacion)
env.Default(comprobacion)
env.Depends(env.Alias("upload"), comprobacion)
