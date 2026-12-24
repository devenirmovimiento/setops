// Bloque «Nombre de la estación» del panel. Una estación tiene dos nombres: el que se ve en
// la web, que es libre y se pone aquí sin tocar la placa, y el de la red, que es el de la
// placa (`setops-<nombre>.local`) y se cambia con `PUT /api/nombre` si el firmware anuncia
// la capacidad `nombre`; si no, se dice cómo hacerlo en el portal de la placa.

import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { LONGITUD_NOMBRE_WEB, avisoIncompatible, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import type { Conexion } from "@/lib/recolector";
import { FormularioNombre } from "./formulario-nombre";
import { FormularioNombreWeb } from "./formulario-nombre-web";
import { Ayuda, Explicacion, NoDisponible, Seccion } from "./compartidos";
import { FormularioZona } from "./formulario-zona";
import type { Zona } from "@/lib/zonas";

/** Cómo se cambia el nombre en el portal de configuración de la placa. */
export function ComoCambiarEnElPortal({ nombre }: { nombre: string }) {
  return (
    <>
      mantén pulsado el botón <strong>BOOT</strong> de la placa 3 s, conéctate desde el móvil a la red WiFi{" "}
      <code>{`setops-${nombre}`}</code> que abre y cambia «Nombre de la estación» en la página que aparece. Al guardar, la
      placa se reinicia.
    </>
  );
}

export function SeccionNombre({
  estacion,
  otrosNombres,
  conexion,
  zonas = [],
}: {
  estacion: Pick<Estacion, "id" | "nombre" | "nombre_red" | "nombre_propio" | "capacidades" | "version_api"> & Partial<Pick<Estacion, "zona_id">>;
  /** Nombres de red de las demás estaciones dadas de alta, para avisar si se repite. */
  otrosNombres: string[];
  conexion: Conexion;
  /** Las zonas creadas (src/lib/zonas.ts): con alguna, aquí se elige la de la caja; sin ninguna, no sale nada. */
  zonas?: readonly Zona[];
}) {
  const incompatible = avisoIncompatible(estacion);
  return (
    <Seccion
      id="nombre"
      titulo="Nombre de la estación"
      ayuda={
        <Ayuda>
          Tiene dos: el que se ve en la web, que es libre, y el de la red, que es el de la placa. Ninguno toca la WiFi,
          las consignas ni el histórico, que la web guarda por la MAC de la placa.
        </Ayuda>
      }
    >
      <FormularioNombreWeb
        estacionId={estacion.id}
        nombre={estacion.nombre}
        propio={estacion.nombre_propio}
        nombreRed={estacion.nombre_red}
        maximo={LONGITUD_NOMBRE_WEB}
      />
      <h3 className="titulo-nombre-red">Nombre en la red</h3>
      <p className="ayuda-seccion" data-ayuda-seccion>
        La placa se anuncia como <code>{`setops-${estacion.nombre_red}.local`}</code>.
      </p>
      <Explicacion>
        <p className="ayuda">
          Solo letras minúsculas, cifras y guiones. Si la diste de alta por ese nombre, al cambiarlo la web apunta también
          la dirección nueva.
        </p>
      </Explicacion>
      {/* `capacidades` null = aún sin leer (alta anterior): no se sabe si se puede cambiar desde aquí. */}
      {estacion.capacidades === null ? null : !tieneCapacidad(estacion, CAPACIDADES.nombre) ? (
        <NoDisponible data-sin-capacidad="nombre">
          El firmware de esta estación no admite cambiar el nombre desde la web (capacidad <code>nombre</code>, desde la
          versión 0.11.0). Se cambia en el portal de la placa: <ComoCambiarEnElPortal nombre={estacion.nombre_red} /> O
          actualiza el firmware en «Firmware» para cambiarlo aquí.
        </NoDisponible>
      ) : incompatible ? (
        <NoDisponible>No se puede cambiar el nombre de esta estación desde la web: {incompatible}.</NoDisponible>
      ) : conexion === "desconectada" ? (
        <NoDisponible>
          La estación no responde: no se le puede cambiar el nombre desde aquí hasta que vuelva. También se puede
          cambiar en el portal de la placa: <ComoCambiarEnElPortal nombre={estacion.nombre_red} />
        </NoDisponible>
      ) : (
        <FormularioNombre estacionId={estacion.id} nombre={estacion.nombre_red} otrosNombres={otrosNombres} />
      )}
      {zonas.length > 0 ? (
        <>
          <h3 className="titulo-zonas" id="zona">
            Zona
          </h3>
          <FormularioZona estacionId={estacion.id} zonaId={estacion.zona_id ?? null} zonas={zonas} />
        </>
      ) : null}
    </Seccion>
  );
}
