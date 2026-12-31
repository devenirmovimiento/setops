"use client";

// Alta y edición de una especie propia: nombre, científico, tipo, sus fases (las que haga falta,
// con rangos orientativos y perfil sugerido) y notas; e «Importar especies» desde un archivo,
// que con el de una especie completa pide confirmar antes de guardar (especie-completa.tsx).
// Funcionan sin JavaScript: son formularios con una acción de servidor, el de la especie trae unas
// filas de fase en blanco (con JavaScript se añaden más) y tras un error vuelve con lo escrito y
// con el error junto a su campo. Los límites de cada fase (ideal de noche, VPD, CO₂, luz diaria, agua y críticos:
// src/lib/limites-especie.ts) van plegados: son opcionales.

import { useActionState, useState } from "react";
import { Aviso } from "@/app/componentes/aviso";
import { Boton } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { MensajeResultado } from "@/app/componentes/compartidos";
import { useAccionFormulario } from "@/app/componentes/usar-accion-formulario";
import { guardar, importar, type EstadoEspecie } from "@/app/especies/acciones";
import { conLimitesEscritos, type FaseEspecieEscrita, type ValoresEspecie } from "@/app/especies/valores";
import { Plegable } from "@/app/componentes/plegable";
import { TEXTO_SOLO_LECTURA } from "@/lib/demo";
import { DIFICULTADES, LONGITUD_ESPECIE, MAXIMO_FASES_ESPECIE, RANGOS_ESPECIE } from "@/lib/especies";
import {
  AGUANTE_MAXIMO_MIN,
  COLUMNAS_LIMITES,
  IDEALES_DE_LIMITES,
  LONGITUD_FUENTE,
  MAGNITUDES_AGUA,
  MAGNITUDES_LIMITE,
  columnaCritico,
  esMagnitudAgua,
  topesDe,
  topesDeIdeal,
} from "@/lib/limites-especie";
import { definicion } from "@/lib/magnitudes";
import { conRutaBase } from "@/lib/ruta-base";
import { NOMBRES_TIPO, TIPOS_CULTIVO } from "@/lib/tipo-cultivo";
import { RevisionDeEspecie } from "./especie-completa";

/** Filas de fase en blanco que se ofrecen tras las escritas. */
const FILAS_DE_MAS = 3;

const RANGOS = [
  { min: "dias_min", max: "dias_max", nombre: "Días", unidad: "días", limites: RANGOS_ESPECIE.dias },
  { min: "t_min", max: "t_max", nombre: "Temperatura", unidad: "°C", limites: RANGOS_ESPECIE.temperatura },
  { min: "hr_min", max: "hr_max", nombre: "Humedad", unidad: "%", limites: RANGOS_ESPECIE.humedad },
] as const;

export function FormularioEspecie({
  id,
  valores,
  perfiles,
}: {
  /** Número de la especie que se edita; sin él, es un alta. */
  id?: number;
  valores: ValoresEspecie;
  perfiles: { id: string; nombre: string }[];
}) {
  const [estado, accion, enviando] = useActionState<EstadoEspecie | null, FormData>(guardar, null);
  // Tras un error se pinta lo escrito; tras guardar, lo guardado (o vacío, en un alta).
  const v = estado?.valores ?? valores;
  const [anadidas, setAnadidas] = useState(0);
  const filas = Math.min(MAXIMO_FASES_ESPECIE, v.fases.length + FILAS_DE_MAS + anadidas);
  const campo = (nombre: string) => `especie-${id ?? "alta"}-${nombre}`;
  return (
    <form action={accion} key={estado?.marca ?? 0} className="formulario-cultivo pila hueco-4" data-formulario-especie={id ?? "alta"}>
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <div className="campos">
        <Campo etiqueta="Nombre">
          <input id={campo("nombre")} name="nombre" defaultValue={v.nombre} required maxLength={LONGITUD_ESPECIE.nombre} autoComplete="off" />
        </Campo>
        <Campo etiqueta="Nombre científico" ayuda="Opcional.">
          <input id={campo("cientifico")} name="cientifico" defaultValue={v.cientifico} maxLength={LONGITUD_ESPECIE.cientifico} autoComplete="off" />
        </Campo>
        <Campo etiqueta="Tipo de cultivo">
          <select id={campo("tipo")} name="tipo" defaultValue={v.tipo}>
            {TIPOS_CULTIVO.map((t) => (
              <option key={t} value={t}>
                {NOMBRES_TIPO[t].nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Dificultad">
          <select id={campo("dificultad")} name="dificultad" defaultValue={v.dificultad}>
            <option value="">Sin indicar</option>
            {DIFICULTADES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <p className="ayuda">
        Las fases, en orden y con el nombre que quieras. Todo menos el nombre es opcional y orientativo: no cambia ninguna
        caja. Las filas en blanco no cuentan.
      </p>
      {Array.from({ length: filas }, (_, i) => (
        <Fase key={i} fila={i} valores={v.fases[i]} perfiles={perfiles} campo={campo} error={(c) => (estado?.campo === `fase_${i}_${c}` ? estado.error : undefined)} />
      ))}
      {filas < MAXIMO_FASES_ESPECIE ? (
        <div>
          <Boton type="button" variante="secundario" tamano="pequeno" onClick={() => setAnadidas(anadidas + 1)} data-anadir-fase>
            Añadir otra fase
          </Boton>
        </div>
      ) : null}
      <Campo etiqueta="Con CO₂ alto" ayuda="Cómo se nota que le falta aire fresco.">
        <textarea id={campo("co2")} name="co2_alto" defaultValue={v.co2_alto} maxLength={LONGITUD_ESPECIE.nota} rows={2} />
      </Campo>
      <Campo etiqueta="Luz">
        <textarea id={campo("luz")} name="luz" defaultValue={v.luz} maxLength={LONGITUD_ESPECIE.nota} rows={2} />
      </Campo>
      <Campo etiqueta="Notas">
        <textarea id={campo("notas")} name="notas" defaultValue={v.notas} maxLength={LONGITUD_ESPECIE.nota} rows={3} />
      </Campo>
      <CampoCasilla
        etiqueta="Pide agua de pocas sales (destilada, de ósmosis o de lluvia)"
        ayuda="La niebla deja en las hojas las sales del agua. Al poner un cultivo suyo en una caja que no declara esa agua se avisa, sin impedirlo."
      >
        <input id={campo("agua")} type="checkbox" name="agua_pocas_sales" value="1" defaultChecked={v.agua_pocas_sales} />
      </CampoCasilla>
      <div className="fila">
        <Boton type="submit" ocupado={enviando}>
          {enviando ? "Guardando…" : id === undefined ? "Guardar la especie" : "Guardar cambios"}
        </Boton>
      </div>
      <MensajeResultado resultado={estado} enviando={enviando}>
        {estado?.ok && estado.ancla && !enviando ? (
          <p>
            <a href={conRutaBase(`/recetas#${estado.ancla}`)}>Ver la especie</a>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}

function Fase({
  fila,
  valores,
  perfiles,
  campo,
  error,
}: {
  fila: number;
  valores: FaseEspecieEscrita | undefined;
  perfiles: { id: string; nombre: string }[];
  campo: (nombre: string) => string;
  /** El error del campo de esta fila con ese nombre, si lo tiene. */
  error: (campo: string) => string | undefined;
}) {
  const nombre = (c: string) => `fase_${fila}_${c}`;
  const id = (c: string) => campo(`fase-${fila}-${c}`);
  /** Un número de los límites: `c` es su columna. */
  const cifra = (c: string, etiqueta: string, unidad: string, limites: { min: number; max: number; entero?: boolean }) => (
    <Campo key={c} etiqueta={etiqueta} unidad={unidad || undefined} error={error(c)}>
      <input
        id={id(c)}
        name={nombre(c)}
        type="number"
        min={limites.min}
        max={limites.max}
        step={limites.entero ? 1 : "any"}
        defaultValue={valores?.[c]}
        inputMode={limites.min < 0 ? "text" : "decimal"}
        autoComplete="off"
      />
    </Campo>
  );
  const errorEnLimites = [...COLUMNAS_LIMITES, "fuente"].some((c) => error(c) !== undefined);
  return (
    <fieldset data-fase-especie={fila}>
      <legend>Fase {fila + 1}</legend>
      <div className="campos">
        <Campo etiqueta="Nombre" error={error("nombre")}>
          <input id={id("nombre")} name={nombre("nombre")} defaultValue={valores?.nombre} maxLength={LONGITUD_ESPECIE.fase} autoComplete="off" />
        </Campo>
        <Campo etiqueta="Perfil sugerido" error={error("perfil")}>
          <select id={id("perfil")} name={nombre("perfil")} defaultValue={valores?.perfil}>
            <option value="">Ninguno</option>
            {perfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </Campo>
        {RANGOS.flatMap((r) =>
          (["min", "max"] as const).map((extremo) => (
            <Campo key={r[extremo]} etiqueta={`${r.nombre}, ${extremo === "min" ? "de" : "a"}`} unidad={r.unidad} error={error(r[extremo])}>
              <input
                id={id(r[extremo])}
                name={nombre(r[extremo])}
                type="number"
                min={r.limites.min}
                max={r.limites.max}
                step={r.limites.entero ? 1 : 0.5}
                defaultValue={valores?.[r[extremo]]}
                inputMode="decimal"
                autoComplete="off"
              />
            </Campo>
          )),
        )}
      </div>
      <Plegable
        forma="titulo"
        resumen="Rango ideal y límites críticos (opcional)"
        abierto={conLimitesEscritos(valores) || errorEnLimites}
        data-limites-fase={fila}
      >
        <div className="pila hueco-3">
          <p className="ayuda">
            La temperatura y la humedad de arriba son lo que la especie prefiere: su rango ideal. Aquí va lo demás que se sepa
            de ella, y lo que la daña (el límite crítico), que no es lo mismo que la consigna del perfil. Deja vacío lo que no
            sepas. El crítico no puede quedar dentro del ideal. Si un cultivo en curso pasa de él el tiempo que aguanta, salta
            una alerta grave. La luz diaria (DLI) y las horas de luz solo tienen rango ideal: si la DLI estimada queda fuera tres
            días seguidos, salta un aviso.
          </p>
          <div className="campos">
            {IDEALES_DE_LIMITES.filter((i) => !esMagnitudAgua(i.campo)).flatMap((i) => {
              const { unidad, ...limites } = topesDeIdeal(i);
              const que = i.campo === "vpd" || i.campo === "co2" ? `${i.nombre} ideal` : i.nombre;
              return (["min", "max"] as const).map((extremo) => cifra(`${i.columna}_${extremo}`, `${que}, ${extremo === "min" ? "de" : "a"}`, unidad, limites));
            })}
          </div>
          {MAGNITUDES_LIMITE.map((m) => {
            const { corto, unidad } = definicion(m);
            const de = corto === "VPD" || corto === "CO₂" ? corto : corto.toLowerCase();
            const limites = topesDe(m);
            return (
              <div className="campos" key={m} data-critico={m}>
                {cifra(columnaCritico(m, "min"), `Crítico mínimo de ${de}`, unidad, limites)}
                {cifra(columnaCritico(m, "max"), `Crítico máximo de ${de}`, unidad, limites)}
                {cifra(columnaCritico(m, "aguante_min"), `Aguanta fuera del crítico de ${de}`, "min", { min: 1, max: AGUANTE_MAXIMO_MIN, entero: true })}
              </div>
            );
          })}
          <p className="ayuda" data-ayuda-agua>
            El agua con la que se riega o en la que vive: su pH y su conductividad (EC, en µS/cm; 1 mS/cm son 1000). La caja no
            la corrige. Si lleva sonda de pH o de conductividad, calibrada, y el agua pasa del crítico el tiempo que aguanta,
            salta un aviso, no una alerta grave: la sonda mide el depósito, no la maceta, y el agua cambia despacio.
          </p>
          {MAGNITUDES_AGUA.map((m) => {
            const { unidad } = definicion(m);
            const limites = topesDe(m);
            const del = m === "ph" ? "del pH" : "de la conductividad";
            return (
              <div className="campos" key={m} data-critico={m}>
                {cifra(`${m}_min`, `${m === "ph" ? "pH del agua ideal" : "Conductividad ideal"}, de`, unidad, limites)}
                {cifra(`${m}_max`, `${m === "ph" ? "pH del agua ideal" : "Conductividad ideal"}, a`, unidad, limites)}
                {cifra(columnaCritico(m, "min"), `Crítico mínimo ${del}`, unidad, limites)}
                {cifra(columnaCritico(m, "max"), `Crítico máximo ${del}`, unidad, limites)}
                {cifra(columnaCritico(m, "aguante_min"), `Aguanta fuera del crítico ${del}`, "min", { min: 1, max: AGUANTE_MAXIMO_MIN, entero: true })}
              </div>
            );
          })}
          <Campo etiqueta="Fuente" ayuda="De dónde salen estas cifras: una guía, un libro, tu experiencia." error={error("fuente")}>
            <input id={id("fuente")} name={nombre("fuente")} defaultValue={valores?.fuente} maxLength={LONGITUD_FUENTE} autoComplete="off" />
          </Campo>
        </div>
      </Plegable>
    </fieldset>
  );
}

export function ImportarEspecies({ maximoBytes, demo, volver }: { maximoBytes: number; demo: boolean; volver: string }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoEspecie>(importar);
  const [problema, setProblema] = useState<string | null>(null);
  if (resultado?.ok && resultado.revision) {
    return (
      <form {...accion} className="pila" data-confirmar-especie>
        <RevisionDeEspecie {...resultado.revision} enviando={enviando} volver={volver} />
      </form>
    );
  }
  return (
    <form {...accion} className="pila" data-importar-especies>
      <p className="meta">
        El archivo que da «Compartir» en una especie propia, de esta web o de otra: trae la especie, sus recetas y sus perfiles, y
        antes de guardar verás qué pasará con cada cosa. También vale el especies.json que da «Descargar», solo con las especies: se
        guardan como tuyas y, si ya hay una con ese nombre y otros datos, como copia.
      </p>
      {demo ? (
        <Aviso tono="info" como="p" data-importar-en-demo>
          {TEXTO_SOLO_LECTURA} Aquí no se importan especies; compartirlas sí se puede.
        </Aviso>
      ) : null}
      <Campo etiqueta="Archivo de especies (.json)" error={problema ? <span role="alert">{problema}</span> : undefined}>
        <input
          id="importar-especies-archivo"
          name="archivo"
          type="file"
          accept=".json,application/json"
          required
          disabled={enviando}
          onChange={(e) => {
            const archivo = e.currentTarget.files?.[0];
            setProblema(archivo && archivo.size > maximoBytes ? `El archivo es demasiado grande: como mucho, ${maximoBytes / 1024} KB.` : null);
          }}
        />
      </Campo>
      <div className="fila">
        <Boton type="submit" ocupado={enviando} disabled={problema !== null}>
          {enviando ? "Leyendo el archivo…" : "Importar"}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando}>
        {resultado?.ok && resultado.ancla && !enviando ? (
          <p>
            <a href={conRutaBase(`/recetas#${resultado.ancla}`)}>Verlas en el catálogo</a>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}
