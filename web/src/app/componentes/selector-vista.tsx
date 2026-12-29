"use client";

// El desplegable de la vista, al pie de la barra lateral (web/README.md, «Vistas»): qué vista usa
// este navegador y el enlace a «Gestionar vistas». Es un formulario GET a /vistas/usar, que
// deja la cookie y vuelve a la página: funciona sin JavaScript (con el botón «Usar») y en la
// demo. Con JavaScript cambia al elegir y el botón no hace falta. La página de vuelta se lee
// aquí y no en el layout, que no se vuelve a pintar al cambiar de página. Sin nada que elegir
// (`soloEnlace`, `hayVistasQueElegir` en src/lib/vistas-claves.ts) queda solo el enlace.

import { usePathname, useSearchParams } from "next/navigation";
import { useId, useSyncExternalStore } from "react";
import type { VistaGuardada } from "@/lib/vistas-claves";
import Link from "./enlace";
import { Boton } from "./boton";
import { conRutaBase } from "@/lib/ruta-base";

const nada = () => () => {};

export function SelectorVista({
  vistas,
  actual,
  volverInicial,
  soloEnlace = false,
}: {
  vistas: readonly Pick<VistaGuardada, "id" | "nombre">[];
  actual: number;
  volverInicial: string;
  soloEnlace?: boolean;
}) {
  const ruta = usePathname();
  const busqueda = useSearchParams();
  const id = useId();
  // En el servidor (y sin JavaScript), `false`: sale el botón «Usar»; ya en el navegador, cambia al elegir.
  const conJs = useSyncExternalStore(
    nada,
    () => true,
    () => false,
  );
  const q = busqueda?.toString() ?? "";
  const volver = ruta ? `${ruta}${q ? `?${q}` : ""}` : volverInicial;
  const gestionar = (
    <Link href="/sistema/vistas" className="selector-vista-gestionar" data-gestionar-vistas>
      Gestionar vistas
    </Link>
  );
  if (soloEnlace) return <div className="selector-vista">{gestionar}</div>;
  return (
    <form method="get" action={conRutaBase("/vistas/usar")} className="selector-vista" data-selector-vista>
      <label htmlFor={id} className="selector-vista-etiqueta">
        Vista
      </label>
      <div className="selector-vista-fila fila fila-continua hueco-2">
        <select
          id={id}
          name="id"
          defaultValue={String(actual)}
          key={actual}
          onChange={(e) => (conJs ? e.currentTarget.form?.requestSubmit() : undefined)}
        >
          {vistas.map((v) => (
            <option key={v.id} value={v.id}>
              {v.nombre}
            </option>
          ))}
        </select>
        <input type="hidden" name="volver" value={volver} />
        {conJs ? null : (
          <Boton type="submit" variante="secundario" tamano="pequeno">
            Usar
          </Boton>
        )}
      </div>
      {gestionar}
    </form>
  );
}
