// La pestaña «Versión» de Sistema (/sistema/version): la versión instalada, lo que dijo la última
// comprobación de versiones (src/lib/version-disponible.ts) con sus novedades, el firmware de
// la release y, en las instalaciones con actualizador (src/lib/actualizacion-web.ts), el
// botón de actualizar y la vuelta a la anterior. Sin búsqueda ni actualizador (la instancia
// que sigue `main`) solo informa: no pregunta a nadie.

import { haceCuanto } from "@/lib/alertas";
import { instalacionDocker, type EstadoActualizador, type UltimaOperacion } from "@/lib/actualizacion-web";
import { firmwareParaTodas } from "@/lib/actualizar-todas";
import { fechaHoraFormulario } from "@/lib/cultivos";
import { carpetaFirmware, compararVersiones, firmwareDisponible } from "@/lib/firmware-disponible";
import { despliegueEnMarcha } from "@/lib/lotes";
import { VERSION_WEB } from "@/lib/novedades";
import { busquedaActivada, cambiosDeNotas, leerVersionDisponible, repositorio, webMasNueva } from "@/lib/version-disponible";
import { zonaHoraria } from "@/lib/zona-horaria";
import Link from "@/app/componentes/enlace";
import { ActualizarTodas } from "@/app/componentes/actualizar-todas";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { EnLinea } from "@/app/componentes/en-linea";
import { FormularioVersion } from "@/app/componentes/version-web";
import { actualizarWeb, comprobarVersionesAhora, descargarFirmwareDeRelease, volverAVersionAnterior } from "./acciones-version";
import { DetallesTecnicos, Seccion } from "@/app/componentes/compartidos";
import { Plegable } from "@/app/componentes/plegable";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { conRutaBase } from "@/lib/ruta-base";

const cuando = (t_s: number) => `${fechaHoraFormulario(t_s, zonaHoraria()).replace("T", " ")} (hace ${haceCuanto(t_s, Date.now())})`;

function UltimaOperacionTexto({ u }: { u: UltimaOperacion }) {
  const registro = u.registro?.trim() ? (
    <Plegable className="registro-actualizacion" resumen="Últimas líneas del registro">
      <pre>{u.registro}</pre>
    </Plegable>
  ) : null;
  switch (u.estado) {
    case "en_curso":
      return <p data-ultima-operacion="en_curso">Hay una operación en marcha: {u.operacion === "volver" ? "volviendo" : "actualizando"} a la versión {u.version}.</p>;
    case "actualizada":
      return <p data-ultima-operacion="actualizada">La web se ha actualizado de la versión {u.desde ?? "?"} a la {u.version}.</p>;
    case "vuelta":
      return (
        <p data-ultima-operacion="vuelta">
          Se volvió a la versión {u.version}
          {u.restaurada ? ", con los datos de antes de actualizar" : ""}.
        </p>
      );
    case "revertida":
      return (
        <div data-ultima-operacion="revertida">
          <p className="error">
            La versión {u.version} no arrancó y se volvió sola a la {u.desde ?? "anterior"}
            {u.restaurada ? " con la copia de antes de actualizar" : ""}: {u.motivo ?? "sin motivo"}.
          </p>
          {registro}
        </div>
      );
    default:
      return (
        <div data-ultima-operacion="fallo">
          <p className="error">
            {u.operacion === "volver" ? "No se pudo volver" : "No se pudo actualizar"} a la versión {u.version}: {u.motivo ?? "sin motivo"}.
          </p>
          {registro}
        </div>
      );
  }
}

function BloqueActualizador({ estado }: { estado: EstadoActualizador }) {
  if (!estado.configurado) return null;
  if (!estado.ok) {
    return (
      <p className="error" data-actualizador="error">
        Esta instalación tiene actualizador (<code>SETOPS_ACTUALIZADOR_URL</code>), pero {estado.error}.
      </p>
    );
  }
  return (
    <div data-actualizador="ok">
      {estado.ultima ? <UltimaOperacionTexto u={estado.ultima} /> : null}
      {estado.anterior && !estado.en_curso ? (
        <div className="fila" data-volver={estado.anterior}>
          <BotonConfirmar
            accion={volverAVersionAnterior}
            campos={{ restaurar: "no" }}
            objeto={`a la versión ${estado.anterior}`}
            etiqueta="Volver"
            confirmar="Sí, volver"
            peligro={false}
            aviso={
              <>
                La web se reinicia con la versión {estado.anterior} y <strong>conserva los datos</strong> de ahora. Si la
                versión nueva cambió la base, la anterior puede no entenderla del todo.
              </>
            }
          />
          <BotonConfirmar
            accion={volverAVersionAnterior}
            campos={{ restaurar: "si" }}
            objeto={`a la versión ${estado.anterior} con los datos de antes de actualizar`}
            etiqueta="Volver y restaurar"
            confirmar="Sí, volver y restaurar"
            aviso={
              <>
                La web se reinicia con la versión {estado.anterior} y la base vuelve a la copia de antes de actualizar:{" "}
                <strong>se pierde lo registrado desde entonces</strong>. Esto no se puede deshacer.
              </>
            }
          />
        </div>
      ) : null}
    </div>
  );
}

/** La sección. `actualizador`: lo que dice `estadoActualizador()` (no pregunta nada sin actualizador). */
export function SeccionVersion({ actualizador }: { actualizador: EstadoActualizador }) {
  const activa = busquedaActivada();
  const v = leerVersionDisponible();
  const nueva = activa ? webMasNueva(v, VERSION_WEB) : null;
  const carpeta = carpetaFirmware();
  const firmwareLocal = carpeta ? firmwareDisponible(carpeta) : null;
  const firmwareNuevo =
    activa && carpeta && v.firmware && (!firmwareLocal || (compararVersiones(v.firmware.version, firmwareLocal.version) ?? 0) > 0)
      ? v.firmware
      : null;
  const todas = despliegueEnMarcha() ? null : firmwareParaTodas();
  const releases = `https://github.com/${repositorio()}/releases`;
  const cambios = nueva ? cambiosDeNotas(nueva.notas) : [];

  return (
    <Seccion id="version" data-seccion-sistema="version" titulo="Versión" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
        Esta es la versión <strong data-version-instalada>{VERSION_WEB}</strong> de la web. Lo que trae, en{" "}
        <Link href="/referencia/novedades">novedades</Link>.
      </p>}>
      {!activa ? (
        <>
          <p className="meta" data-busqueda-versiones="apagada">
            La web no busca versiones nuevas. Las publicadas están en <a href={conRutaBase(releases)}>GitHub</a>.
          </p>
          <DetallesTecnicos>
            <p className="meta">
              La comprobación está apagada con <code>SETOPS_BUSCAR_VERSIONES=no</code>: la web no pregunta a nadie.
            </p>
          </DetallesTecnicos>
        </>
      ) : (
        <>
          <p className="meta" data-busqueda-versiones="encendida">
            Una vez al día esta web pregunta a GitHub si hay una versión nueva, sin enviar ningún dato tuyo.{" "}
            {v.comprobado_en !== null ? `Última comprobación: ${cuando(v.comprobado_en)}.` : "Todavía no se ha comprobado."}
          </p>
          <DetallesTecnicos>
            <p className="meta">
              Se apaga con <code>SETOPS_BUSCAR_VERSIONES=no</code>.
            </p>
          </DetallesTecnicos>
          {v.error ? (
            <p className="error" data-error-versiones>
              La última comprobación falló: {v.error}
            </p>
          ) : null}
          <FormularioVersion accion={comprobarVersionesAhora} etiqueta="Comprobar ahora" esperando="Preguntando a GitHub…" nombre="comprobar" />
          {nueva ? (
            <Tarjeta className="version-nueva" data-version-nueva={nueva.version}>
              <h3>Versión {nueva.version} disponible</h3>
              {cambios.length > 0 ? (
                <ul>
                  {cambios.map((c, i) => (
                    <li key={i}>
                      <EnLinea texto={c} />
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="meta">
                <a href={conRutaBase(nueva.url)} className="enlace-panel">Notas completas de la versión {nueva.version}</a>
              </p>
              {actualizador.configurado && actualizador.ok && !actualizador.en_curso ? (
                <>
                  <p className="ayuda-seccion" data-ayuda-seccion>
                    Al actualizar se hace una copia de seguridad de la base, se baja la versión nueva y la web se reinicia;
                    si no arranca, vuelve sola a la {VERSION_WEB} con sus datos.
                  </p>
                  <FormularioVersion
                    accion={actualizarWeb}
                    etiqueta={`Actualizar a ${nueva.version}`}
                    esperando="Haciendo la copia y avisando al actualizador…"
                    nombre="actualizar"
                  />
                </>
              ) : !actualizador.configurado ? (
                <p className="ayuda-seccion" data-ayuda-seccion data-instrucciones-actualizar={instalacionDocker() ? "docker" : "codigo"}>
                  {instalacionDocker() ? (
                    <>
                      Para actualizar: descarga antes una copia (en «Ajustes», «Copia de seguridad»); en la carpeta de la instalación
                      pon <code>SETOPS_WEB_VERSION={nueva.version}</code> en el <code>.env</code> y ejecuta{" "}
                      <code>docker compose pull &amp;&amp; docker compose up -d</code>. Con el actualizador instalado (
                      <code>instalar.sh</code>) basta un botón.
                    </>
                  ) : (
                    <>
                      Para actualizar una instalación desde el código: <code>scripts/actualizar.sh</code> en el repositorio
                      (hace la copia, cambia a la etiqueta <code>web-v{nueva.version}</code> y compila).
                    </>
                  )}
                </p>
              ) : null}
            </Tarjeta>
          ) : v.web ? (
            <p className="meta" data-al-dia>
              Estás en la última versión publicada ({v.web.version}).
            </p>
          ) : null}
          {todas ? <ActualizarTodas nuevo={todas} /> : null}
          {firmwareNuevo ? (
            <div data-firmware-release={firmwareNuevo.version}>
              <p className="ayuda-seccion" data-ayuda-seccion>
                Hay un firmware publicado más nuevo para las estaciones: <strong>{firmwareNuevo.version}</strong>. Se baja
                comprobando su suma; las estaciones con la actualización automática se actualizarán solas.
              </p>
              <FormularioVersion
                accion={descargarFirmwareDeRelease}
                etiqueta={todas ? `Solo descargar el firmware ${firmwareNuevo.version}` : `Descargar el firmware ${firmwareNuevo.version}`}
                esperando="Descargando y comprobando…"
                nombre="firmware"
              />
              <DetallesTecnicos>
                <p className="meta">
                  Se guarda en la carpeta de <code>SETOPS_FIRMWARE_DIR</code>.
                </p>
              </DetallesTecnicos>
            </div>
          ) : null}
        </>
      )}
      <BloqueActualizador estado={actualizador} />
    </Seccion>
  );
}
