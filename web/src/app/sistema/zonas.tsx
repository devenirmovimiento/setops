// Las zonas en «Sistema › Estaciones» (src/lib/zonas.ts; web/README.md, «Zonas»): crear,
// renombrar, ordenar y borrar zonas, y decir en cuál está cada caja. Todo son formularios:
// funciona sin JavaScript. Sin zonas creadas solo sale el campo para crear la primera.

import { asignarZonas, borrarZonaGuardada, crearZonaNueva, moverZonaGuardada, renombrarZonaGuardada } from "@/app/acciones-zonas";
import { Boton } from "@/app/componentes/boton";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { Campo } from "@/app/componentes/campo";
import { Explicacion } from "@/app/componentes/compartidos";
import Link from "@/app/componentes/enlace";
import { Plegable } from "@/app/componentes/plegable";
import type { Estacion } from "@/lib/estaciones";
import { LARGO_NOMBRE_ZONA, NOMBRE_SIN_ZONA, PARAMETRO_ZONA, type Zona } from "@/lib/zonas";

/** El desplegable con la zona de una caja: «Sin zona» y las zonas en su orden. */
export function OpcionesDeZona({ zonas }: { zonas: readonly Zona[] }) {
  return (
    <>
      <option value="">{NOMBRE_SIN_ZONA}</option>
      {zonas.map((z) => (
        <option key={z.id} value={z.id}>
          {z.nombre}
        </option>
      ))}
    </>
  );
}

export function GestionZonas({
  zonas,
  estaciones,
  cajas,
}: {
  zonas: readonly Zona[];
  estaciones: readonly Pick<Estacion, "id" | "nombre" | "zona_id">[];
  /** Cuántas cajas tiene cada zona (`cajasPorZona`). */
  cajas: ReadonlyMap<number, number>;
}) {
  return (
    <div className="pila hueco-4" data-zonas={zonas.length}>
      <h3 className="titulo-zonas" id="zonas">
        Zonas
      </h3>
      <p className="ayuda-seccion" data-ayuda-seccion>
        Una zona es la sala o la estantería donde están unas cajas: sirve para agruparlas y filtrarlas cuando son muchas.
        {zonas.length === 0 ? " Con pocas cajas no hace falta ninguna: sin zonas, la web no cambia." : null}
      </p>
      {zonas.length > 0 ? (
        <ul className="lista-limpia lista-zonas" data-lista-zonas>
          {zonas.map((z, i) => {
            const n = cajas.get(z.id) ?? 0;
            const objeto = `la zona «${z.nombre}»`;
            return (
              <li key={z.id} className="fila" data-zona={z.nombre}>
                <span className="zona-fila-nombre">
                  <strong>{z.nombre}</strong>{" "}
                  <span className="meta" data-cajas-zona={n}>
                    {n === 0 ? (
                      "sin cajas"
                    ) : (
                      <Link href={`/estaciones?${PARAMETRO_ZONA}=${z.id}`}>{n === 1 ? "1 caja" : `${n} cajas`}</Link>
                    )}
                  </span>
                </span>
                <form action={moverZonaGuardada} className="fila hueco-1">
                  <input type="hidden" name="zona" value={z.id} />
                  <Boton
                    type="submit"
                    name="sentido"
                    value="subir"
                    variante="secundario"
                    tamano="pequeno"
                    disabled={i === 0}
                    aria-label={`Subir ${objeto}`}
                    title="Subir"
                  >
                    <span aria-hidden="true">↑</span>
                  </Boton>
                  <Boton
                    type="submit"
                    name="sentido"
                    value="bajar"
                    variante="secundario"
                    tamano="pequeno"
                    disabled={i === zonas.length - 1}
                    aria-label={`Bajar ${objeto}`}
                    title="Bajar"
                  >
                    <span aria-hidden="true">↓</span>
                  </Boton>
                </form>
                <Plegable resumen="Renombrar">
                  <form action={renombrarZonaGuardada} className="fila">
                    <input type="hidden" name="zona" value={z.id} />
                    <label className="solo-lector" htmlFor={`nombre-zona-${z.id}`}>
                      Nombre nuevo de {objeto}
                    </label>
                    <input id={`nombre-zona-${z.id}`} name="nombre" defaultValue={z.nombre} required maxLength={LARGO_NOMBRE_ZONA} autoComplete="off" />
                    <Boton type="submit" tamano="pequeno">
                      Guardar el nombre
                    </Boton>
                  </form>
                </Plegable>
                <BotonConfirmar
                  accion={borrarZonaGuardada}
                  campos={{ zona: z.id }}
                  objeto={objeto}
                  aviso={
                    n === 0
                      ? "La zona se borra. No tiene cajas. No se puede deshacer."
                      : `La zona se borra y ${n === 1 ? "su caja queda" : `sus ${n} cajas quedan`} sin zona; de las cajas no se borra nada. No se puede deshacer.`
                  }
                />
              </li>
            );
          })}
        </ul>
      ) : null}
      <form action={crearZonaNueva} className="formulario-zona" data-crear-zona>
        <Campo etiqueta={zonas.length === 0 ? "Crear la primera zona" : "Crear otra zona"} ayuda="Por ejemplo, «Sala de incubación» o «Estantería 2».">
          <input id="zona-nueva" name="nombre" type="text" required maxLength={LARGO_NOMBRE_ZONA} autoComplete="off" />
        </Campo>
        <Boton type="submit" variante="secundario">
          Crear la zona
        </Boton>
      </form>
      {zonas.length > 0 && estaciones.length > 0 ? (
        <form action={asignarZonas} className="pila hueco-4" data-asignar-zonas>
          <h3 className="titulo-zonas">La zona de cada caja</h3>
          <Explicacion>
            <p className="ayuda">
              También se cambia en la «Configuración» de cada caja, en «Nombre». Una caja sin zona es válida: sale al
              final, en «{NOMBRE_SIN_ZONA}».
            </p>
          </Explicacion>
          <div className="zonas-de-cajas">
            {estaciones.map((e) => (
              <Campo key={e.id} etiqueta={e.nombre}>
                <select id={`zona-de-${e.id}`} name={`zona-${e.id}`} defaultValue={e.zona_id ?? ""}>
                  <OpcionesDeZona zonas={zonas} />
                </select>
              </Campo>
            ))}
          </div>
          <p>
            <Boton type="submit">Guardar las zonas de las cajas</Boton>
          </p>
        </form>
      ) : null}
    </div>
  );
}
