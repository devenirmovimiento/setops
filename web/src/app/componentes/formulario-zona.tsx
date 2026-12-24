// La zona de una caja (src/lib/zonas.ts), en «Nombre» de su «Configuración»: un desplegable con
// «Sin zona» y las zonas creadas. Solo se pinta si hay alguna zona; se crean, se renombran y se
// ordenan en «Sistema › Estaciones». Un formulario normal: funciona sin JavaScript y el
// resultado sale en el aviso de la página.

import { cambiarZonaDeEstacion } from "@/app/acciones-zonas";
import { NOMBRE_SIN_ZONA, type Zona } from "@/lib/zonas";
import { Boton } from "./boton";
import { Campo } from "./campo";
import Link from "./enlace";

export function FormularioZona({ estacionId, zonaId, zonas }: { estacionId: number; zonaId: number | null; zonas: readonly Zona[] }) {
  return (
    <form action={cambiarZonaDeEstacion} className="formulario-zona" data-formulario="zona">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Campo
        etiqueta="Zona de la caja"
        ayuda={
          <>
            La sala o la estantería donde está, para agruparla con las demás. Las zonas se crean en{" "}
            <Link href="/sistema#zonas">Sistema › Estaciones</Link>.
          </>
        }
      >
        <select id="zona-estacion" name="zona" defaultValue={zonaId ?? ""}>
          <option value="">{NOMBRE_SIN_ZONA}</option>
          {zonas.map((z) => (
            <option key={z.id} value={z.id}>
              {z.nombre}
            </option>
          ))}
        </select>
      </Campo>
      <Boton type="submit" variante="secundario">
        Guardar la zona
      </Boton>
    </form>
  );
}
