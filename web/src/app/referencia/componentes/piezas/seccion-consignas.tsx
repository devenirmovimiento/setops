import { SeccionConsignas } from "@/app/componentes/seccion-consignas";
import { CAPACIDADES, VERSION_API, type Consignas } from "@/lib/api-estacion/tipos";
import type { Estacion } from "@/lib/estaciones";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import { Ejemplo, Pieza } from "../pieza";

/** Una estación de ejemplo que entiende las consignas: id negativo, no coincide con ninguna real. */
export const ESTACION: Estacion = {
  id: -1,
  mac: "AA:BB:CC:DD:EE:01",
  nombre: "caja1",
  nombre_red: "caja1",
  nombre_propio: false,
  direccion: "setops-caja1.local",
  origen: "manual",
  version_firmware: "0.4.0",
  version_api: VERSION_API,
  hardware: null,
  capacidades: [CAPACIDADES.consignas],
  auth: "ninguna",
  tiene_token: false,
  tiene_clave_ota: false,
  ota_auto: false,
  plazas: 2,
  zona_id: null,
  creada_en: "2026-01-01 00:00:00",
  actualizada_en: "2026-01-01 00:00:00",
  vista_en: null,
};

export const CONSIGNAS: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 3 },
  co2: { maximo_ppm: 800 },
  temperatura: { objetivo_c: 20, banda_c: 1 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  tiempos_maximos: { atomizadores_s: 600, ventilador_s: 600, calentador_s: 600, pausa_s: 60 },
};

export function CatalogoSeccionConsignas() {
  return (
    <Pieza
      id="seccion-consignas"
      origen={
        <>
          <code>SeccionConsignas</code> (<code>seccion-consignas.tsx</code>): «Cambiar consignas» de una estación, en
          su configuración y en el panel derecho. Con las consignas leídas, el formulario (
          <code>FormularioConsignas</code>); si no, por qué no se puede. Aquí, con los perfiles predefinidos (no lee
          los propios de la base) y el formulario inerte: no envía nada a ninguna caja.
        </>
      }
    >
      <Ejemplo nombre="Con las consignas leídas">
        <div inert>
          <SeccionConsignas id="ejemplo-consignas" estacion={ESTACION} consignas={CONSIGNAS} perfiles={PERFILES_PREDEFINIDOS} />
        </div>
      </Ejemplo>
      <div className="ejemplos">
        <Ejemplo nombre="Todavía sin leer">
          <SeccionConsignas id="ejemplo-consignas-sin-leer" estacion={ESTACION} consignas={null} />
        </Ejemplo>
        <Ejemplo nombre="Firmware sin la capacidad consignas">
          <SeccionConsignas id="ejemplo-consignas-sin-capacidad" estacion={{ ...ESTACION, capacidades: [] }} consignas={CONSIGNAS} />
        </Ejemplo>
        <Ejemplo nombre="API incompatible">
          <SeccionConsignas id="ejemplo-consignas-incompatible" estacion={{ ...ESTACION, version_api: VERSION_API + 1 }} consignas={CONSIGNAS} />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
