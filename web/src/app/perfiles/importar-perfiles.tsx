"use client";

// «Importar perfiles»: sube el `perfiles.json` que da «Exportar» en otra instalación (o en
// esta) y, antes de guardar nada, enseña qué perfiles trae y qué pasará con cada uno
// (src/lib/perfiles-archivo.ts). Son dos formularios con la misma acción de servidor
// (`importarPaquete`, campo `paso`): el del archivo y el de confirmar, que lleva el paquete ya
// leído en un campo oculto. Funciona sin JavaScript: la página se vuelve a pintar con la
// respuesta de la acción; con él, avisa antes de enviar un archivo que pasa del tamaño máximo.

import { useState } from "react";
import { Aviso } from "@/app/componentes/aviso";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Campo, GrupoOpciones, Opcion } from "@/app/componentes/campo";
import { Chip } from "@/app/componentes/chip";
import { MensajeResultado } from "@/app/componentes/compartidos";
import { useAccionFormulario } from "@/app/componentes/usar-accion-formulario";
import { TEXTO_SOLO_LECTURA } from "@/lib/demo";
import { importarPaquete, type EstadoPaquete, type PerfilRevisado } from "./acciones";
import { RUTA_IMPORTAR_PERFILES } from "./ancla";

const ETIQUETA: Record<PerfilRevisado["situacion"], { texto: string; tono: "exito" | "neutro" | "aviso" }> = {
  nuevo: { texto: "Nuevo", tono: "exito" },
  igual: { texto: "Ya lo tienes: se omite", tono: "neutro" },
  choque: { texto: "Mismo nombre, otros valores", tono: "aviso" },
  predefinido: { texto: "Entra como copia", tono: "aviso" },
};

function Revisado({ perfil, posicion }: { perfil: PerfilRevisado; posicion: number }) {
  const etiqueta = ETIQUETA[perfil.situacion];
  return (
    <li className="perfil-revisado" data-perfil-revisado={perfil.nombre} data-situacion={perfil.situacion}>
      <p>
        <strong>{perfil.nombre}</strong> <Chip tono={etiqueta.tono}>{etiqueta.texto}</Chip>
      </p>
      <p className="meta">
        {perfil.descripcion ? `${perfil.descripcion} · ` : ""}
        {perfil.valores}
        {perfil.extras ? ` · ${perfil.extras}` : ""}
        {perfil.noche ? `. ${perfil.noche}` : ". Sin variante de noche"}.
      </p>
      {perfil.situacion === "nuevo" ? <p className="meta">Se crea con ese nombre.</p> : null}
      {perfil.situacion === "igual" ? (
        <p className="meta">
          {perfil.existente && perfil.existente.toLocaleLowerCase("es") !== perfil.nombre.toLocaleLowerCase("es")
            ? `Ya está aquí, con los mismos valores, como «${perfil.existente}».`
            : "Aquí ya hay uno con ese nombre y los mismos valores."}
        </p>
      ) : null}
      {perfil.situacion === "predefinido" ? (
        <p className="meta">
          Se llama como un perfil predefinido, que no se cambia: se guarda como «{perfil.nombreCopia}».
        </p>
      ) : null}
      {perfil.situacion === "choque" ? (
        <GrupoOpciones
          radios
          leyenda={`Ya tienes «${perfil.existente}» con otros valores`}
          ayuda="Al sustituir, las recetas y los cultivos que usan el tuyo pasan a usar los valores del archivo."
          claseOpciones="pila"
        >
          <Opcion etiqueta={`Guardarlo como «${perfil.nombreCopia}»`}>
            <input type="radio" name={`decision_${posicion}`} value="copia" defaultChecked />
          </Opcion>
          <Opcion etiqueta={`Sustituir «${perfil.existente}»`}>
            <input type="radio" name={`decision_${posicion}`} value="sustituir" />
          </Opcion>
        </GrupoOpciones>
      ) : null}
    </li>
  );
}

export function ImportarPerfiles({ maximoBytes, demo }: { maximoBytes: number; demo: boolean }) {
  const [estado, accion, enviando] = useAccionFormulario<EstadoPaquete>(importarPaquete);
  const [problema, setProblema] = useState<string | null>(null);
  const revision = estado?.ok ? estado.revision : undefined;

  if (revision) {
    const aGuardar = revision.perfiles.filter((p) => p.situacion !== "igual").length;
    return (
      <form {...accion} className="pila" data-confirmar-perfiles>
        <input type="hidden" name="paso" value="importar" />
        <input type="hidden" name="contenido" value={revision.contenido} />
        <p>
          {revision.perfiles.length === 1 ? "El archivo trae 1 perfil." : `El archivo trae ${revision.perfiles.length} perfiles.`}{" "}
          {aGuardar === 0
            ? "Ya los tienes todos con los mismos valores: no hay nada que importar."
            : "Todavía no se ha guardado nada: esto es lo que pasará con cada uno."}
        </p>
        <ul className="lista-limpia perfiles-revisados" aria-label="Perfiles del archivo">
          {revision.perfiles.map((p, i) => (
            <Revisado key={p.nombre} perfil={p} posicion={i} />
          ))}
        </ul>
        <div className="fila">
          {aGuardar > 0 ? (
            <Boton type="submit" ocupado={enviando}>
              {enviando ? "Importando…" : aGuardar === 1 ? "Importar 1 perfil" : `Importar ${aGuardar} perfiles`}
            </Boton>
          ) : null}
          <BotonEnlace nativo href={RUTA_IMPORTAR_PERFILES} variante="secundario">
            {aGuardar > 0 ? "Cancelar y elegir otro archivo" : "Elegir otro archivo"}
          </BotonEnlace>
        </div>
      </form>
    );
  }

  return (
    <form {...accion} className="pila" data-importar-perfiles>
      <input type="hidden" name="paso" value="revisar" />
      <p className="meta">
        El archivo perfiles.json que da «Exportar» en Perfiles, de esta web o de otra. Antes de guardar verás qué trae y qué
        pasará con cada perfil; si alguno no vale, no se guarda ninguno.
      </p>
      {demo ? (
        <Aviso tono="info" como="p" data-importar-en-demo>
          {TEXTO_SOLO_LECTURA} Aquí no se importan perfiles; exportarlos sí se puede.
        </Aviso>
      ) : null}
      <Campo etiqueta="Archivo de perfiles (.json)" error={problema ? <span role="alert">{problema}</span> : undefined}>
        <input
          id="importar-perfiles-archivo"
          name="archivo"
          type="file"
          accept=".json,application/json"
          required
          disabled={enviando}
          onChange={(e) => {
            const archivo = e.currentTarget.files?.[0];
            setProblema(
              archivo && archivo.size > maximoBytes
                ? `El archivo es demasiado grande: un paquete de perfiles ocupa como mucho ${maximoBytes / 1024} KB.`
                : null,
            );
          }}
        />
      </Campo>
      <div className="fila">
        <Boton type="submit" ocupado={enviando} disabled={problema !== null}>
          {enviando ? "Leyendo el archivo…" : "Ver qué trae"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado && !estado.ok ? estado : null} enviando={enviando} />
    </form>
  );
}
