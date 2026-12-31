// Las piezas del archivo de una especie completa (src/lib/especie-completa.ts) en una lista, para
// «Compartir» (compartir-especie.tsx) y para la confirmación de «Importar especies», que con cada
// una dice qué pasará y, si choca con algo de aquí, deja elegir. Sin hooks: sirve en el servidor
// y en el navegador, y todo es un formulario normal que funciona sin JavaScript.

import type { ReactNode } from "react";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { GrupoOpciones, Opcion } from "@/app/componentes/campo";
import { Chip } from "@/app/componentes/chip";
import { Tarjeta } from "@/app/componentes/tarjeta";
import type { PiezaResumida, ResumenCompleta } from "@/app/especies/resumen-completa";

const ETIQUETA: Record<PiezaResumida["situacion"], { texto: string; tono: "exito" | "neutro" | "aviso" }> = {
  nuevo: { texto: "Se crea", tono: "exito" },
  igual: { texto: "Ya está igual: no se toca", tono: "neutro" },
  choque: { texto: "Ya hay otra con ese nombre", tono: "aviso" },
};

/** Qué pasa con lo demás si uno se queda con lo suyo. */
const AL_OMITIR = {
  especie: "Al omitirla, las recetas del archivo pasan a ser de la tuya.",
  perfil: "Al omitirlo, las recetas del archivo usan el tuyo, con sus valores.",
  receta: "Al omitirla, la del archivo no se guarda.",
} as const;

function UnaPieza({ pieza, que, campo }: { pieza: PiezaResumida; que: keyof typeof AL_OMITIR; campo?: string }) {
  const etiqueta = ETIQUETA[pieza.situacion];
  return (
    <Tarjeta como="li" titulo={pieza.nombre} nivel={4} junto={campo ? <Chip tono={etiqueta.tono}>{etiqueta.texto}</Chip> : undefined} data-pieza={pieza.nombre} data-situacion={campo ? pieza.situacion : undefined}>
      {pieza.lineas.map((l, i) => (
        <p key={i} className="meta">
          {l}
        </p>
      ))}
      {campo && pieza.situacion === "igual" && pieza.existente !== pieza.nombre ? <p className="meta">Aquí se llama «{pieza.existente}».</p> : null}
      {campo && pieza.situacion === "choque" ? (
        <GrupoOpciones radios leyenda={`Ya tienes «${pieza.existente}», con otros datos`} ayuda={pieza.omitible ? AL_OMITIR[que] : "La tuya es de otro tipo de cultivo: esta solo puede entrar con otro nombre."} claseOpciones="pila">
          <Opcion etiqueta={`Renombrar: guardar la del archivo como «${pieza.final}»`}>
            <input type="radio" name={campo} value="renombrar" defaultChecked />
          </Opcion>
          {pieza.omitible ? (
            <Opcion etiqueta={`Omitir: quedarme con «${pieza.existente}»`}>
              <input type="radio" name={campo} value="omitir" />
            </Opcion>
          ) : null}
        </GrupoOpciones>
      ) : null}
    </Tarjeta>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="pila">
      <h3>{titulo}</h3>
      <ul className="lista-limpia pila" aria-label={titulo}>
        {children}
      </ul>
    </div>
  );
}

/** Todo lo que trae el archivo. Con `revisando`, además, qué pasará con cada pieza al importarla. */
export function PiezasDeEspecie({ resumen, revisando = false }: { resumen: ResumenCompleta; revisando?: boolean }) {
  const campo = (nombre: string) => (revisando ? nombre : undefined);
  return (
    <>
      <Grupo titulo="Especie">
        <UnaPieza pieza={resumen.especie} que="especie" campo={campo("especie")} />
      </Grupo>
      {resumen.recetas.length > 0 ? (
        <Grupo titulo={`Recetas (${resumen.recetas.length})`}>
          {resumen.recetas.map((r, i) => (
            <UnaPieza key={r.nombre} pieza={r} que="receta" campo={campo(`receta_${i}`)} />
          ))}
        </Grupo>
      ) : null}
      {resumen.perfiles.length > 0 ? (
        <Grupo titulo={`Perfiles (${resumen.perfiles.length})`}>
          {resumen.perfiles.map((p, i) => (
            <UnaPieza key={p.nombre} pieza={p} que="perfil" campo={campo(`perfil_${i}`)} />
          ))}
        </Grupo>
      ) : null}
    </>
  );
}

/** El contenido del formulario de confirmar: `contenido` es el archivo ya leído, que vuelve en un campo oculto. */
export function RevisionDeEspecie({ contenido, resumen, enviando, volver }: { contenido: string; resumen: ResumenCompleta; enviando: boolean; volver: string }) {
  const nuevas = [resumen.especie, ...resumen.recetas, ...resumen.perfiles].filter((p) => p.situacion !== "igual").length;
  return (
    <>
      <input type="hidden" name="paso" value="importar" />
      <input type="hidden" name="contenido" value={contenido} />
      <p>
        {nuevas === 0
          ? "Ya lo tienes todo, igual: no hay nada que importar."
          : "Todavía no se ha guardado nada: esto es lo que trae el archivo y lo que pasará con cada cosa."}
      </p>
      {resumen.fuentes ? (
        <Tarjeta titulo="Fuentes o notas de quien lo comparte" nivel={3} data-fuentes>
          <p>{resumen.fuentes}</p>
          <p className="meta">No se guardan aquí: si quieres conservarlas, cópialas en las notas de la especie.</p>
        </Tarjeta>
      ) : null}
      <PiezasDeEspecie resumen={resumen} revisando />
      <div className="fila">
        {nuevas > 0 ? (
          <Boton type="submit" ocupado={enviando}>
            {enviando ? "Importando…" : "Importar la especie"}
          </Boton>
        ) : null}
        <BotonEnlace nativo href={volver} variante="secundario">
          {nuevas > 0 ? "Cancelar y elegir otro archivo" : "Elegir otro archivo"}
        </BotonEnlace>
      </div>
    </>
  );
}
