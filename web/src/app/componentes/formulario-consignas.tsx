"use client";

import { useActionState, useState } from "react";
import type { Consignas } from "@/lib/api-estacion/tipos";
import {
  CAMPOS,
  GRUPOS,
  GRUPOS_PERFIL,
  camposDe,
  mensajeDeDetalle,
  textoRango,
  validarFormulario,
  valoresDesde,
  type ConsignasPerfil,
  type ValoresFormulario,
} from "@/lib/consignas-formulario";
import {
  borrarPerfilPropio,
  cambiarConsignas,
  guardarPerfilPropio,
  type EstadoAccionConsignas,
} from "../estaciones/[id]/acciones";
import { BotonConfirmar } from "./boton-confirmar";

/** Lo que necesita el navegador de un perfil (sin nada del servidor). */
export interface PerfilFormulario {
  id: string;
  nombre: string;
  descripcion: string;
  propio: boolean;
  consignas: ConsignasPerfil;
}

function iguales(a: ValoresFormulario, b: ValoresFormulario): boolean {
  return CAMPOS.every((c) => (a[c.ruta] ?? "").trim() === (b[c.ruta] ?? "").trim());
}

export function FormularioConsignas({
  estacionId,
  consignas,
  perfiles,
}: {
  estacionId: number;
  consignas: Consignas;
  perfiles: PerfilFormulario[];
}) {
  const [base, setBase] = useState<Consignas>(consignas);
  const [valores, setValores] = useState<ValoresFormulario>(() => valoresDesde(consignas));
  const [perfilElegido, setPerfilElegido] = useState("");
  const [nota, setNota] = useState<string | null>(null);

  const [cambio, accionCambiar, cambiando] = useActionState<EstadoAccionConsignas | null, FormData>(
    cambiarConsignas,
    null,
  );
  const [guardado, accionGuardar, guardando] = useActionState<EstadoAccionConsignas | null, FormData>(
    guardarPerfilPropio,
    null,
  );

  const valoresBase = valoresDesde(base);
  // Los campos de la caja que el firmware de esta estación no trae (ráfaga y reposo en
  // uno anterior) no se muestran, y así tampoco se envían.
  const campos = camposDe(base);
  const modificado = !iguales(valores, valoresBase);

  // Ajustes de estado al cambiar lo que llega del servidor (patrón de React para derivar
  // estado de props sin efectos):
  // - tras aplicar un cambio, lo confirmado por la estación pasa a ser la base;
  // - si las consignas de la estación cambian por otro lado y no hay nada a medio
  //   editar, el formulario se pone al día.
  const [marcaVista, setMarcaVista] = useState<number | null>(null);
  const [consignasVistas, setConsignasVistas] = useState(JSON.stringify(consignas));
  if (cambio && cambio.marca !== marcaVista) {
    setMarcaVista(cambio.marca);
    if (cambio.ok && cambio.consignas) {
      setBase(cambio.consignas);
      setValores(valoresDesde(cambio.consignas));
      setNota(null);
    }
  }
  const jsonConsignas = JSON.stringify(consignas);
  if (jsonConsignas !== consignasVistas) {
    setConsignasVistas(jsonConsignas);
    if (!modificado && jsonConsignas !== JSON.stringify(base)) {
      setBase(consignas);
      setValores(valoresDesde(consignas));
    }
  }

  const validacion = validarFormulario(base, valores);
  const erroresPorCampo = new Map<string, string[]>();
  if (!validacion.ok) {
    for (const d of validacion.detalles) {
      const lista = erroresPorCampo.get(d.campo) ?? [];
      lista.push(mensajeDeDetalle(d));
      erroresPorCampo.set(d.campo, lista);
    }
  }

  function cambiarValor(ruta: string, texto: string) {
    setValores((v) => ({ ...v, [ruta]: texto }));
  }

  function cargarPerfil(id: string) {
    setPerfilElegido(id);
    const perfil = perfiles.find((p) => p.id === id);
    if (!perfil) return;
    setValores((v) => ({ ...v, ...valoresDesde(perfil.consignas) }));
    setNota(`Perfil «${perfil.nombre}» cargado en el formulario. Revísalo y pulsa «Aplicar a la estación».`);
  }

  function deshacer() {
    setValores(valoresBase);
    setPerfilElegido("");
    setNota(null);
  }

  const predefinidos = perfiles.filter((p) => !p.propio);
  const propios = perfiles.filter((p) => p.propio);
  const perfilActual = perfiles.find((p) => p.id === perfilElegido);
  const resultado = [cambio, guardado]
    .filter((r): r is EstadoAccionConsignas => r !== null)
    .sort((a, b) => b.marca - a.marca)[0];

  return (
    <div className="consignas">
      <div className="fila perfiles">
        <label htmlFor="perfil">Perfil de cultivo</label>
        <select id="perfil" value={perfilElegido} onChange={(e) => cargarPerfil(e.target.value)}>
          <option value="">Elige un perfil para rellenar las consignas…</option>
          <optgroup label="Predefinidos">
            {predefinidos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </optgroup>
          {propios.length > 0 ? (
            <optgroup label="Propios">
              {propios.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </div>
      {perfilActual ? <p className="ayuda">{perfilActual.descripcion}</p> : null}
      {nota ? <p className="aviso">{nota}</p> : null}

      <form action={accionCambiar} className="formulario-consignas" noValidate>
        <input type="hidden" name="estacion_id" value={estacionId} />
        <input type="hidden" name="original" value={JSON.stringify(base)} />

        {GRUPOS.map((g) => {
          const erroresGrupo = erroresPorCampo.get(g.grupo) ?? [];
          return (
            <fieldset key={g.grupo} data-grupo={g.grupo}>
              <legend>
                {g.titulo}
                {(GRUPOS_PERFIL as readonly string[]).includes(g.grupo) ? null : (
                  <span className="ayuda"> · no lo cambian los perfiles</span>
                )}
              </legend>
              <p className="ayuda">
                {g.ayuda}
                {g.ayudaRafagas && campos.some((c) => c.grupo === g.grupo && c.deLaCaja) ? ` ${g.ayudaRafagas}` : null}
              </p>
              <div className="campos">
                {campos
                  .filter((c) => c.grupo === g.grupo)
                  .map((c) => {
                  const errs = erroresPorCampo.get(c.ruta) ?? [];
                  const idInput = `consigna-${c.ruta.replace(".", "-")}`;
                  const cambiado = (valores[c.ruta] ?? "").trim() !== (valoresBase[c.ruta] ?? "").trim();
                  return (
                    <div key={c.ruta} className={`campo${cambiado ? " cambiado" : ""}${errs.length ? " invalido" : ""}`}>
                      <label htmlFor={idInput}>{c.etiqueta}</label>
                      <div className="con-unidad">
                        <input
                          id={idInput}
                          name={c.ruta}
                          inputMode="decimal"
                          autoComplete="off"
                          value={valores[c.ruta] ?? ""}
                          onChange={(e) => cambiarValor(c.ruta, e.target.value)}
                          aria-invalid={errs.length > 0 || undefined}
                          aria-describedby={`${idInput}-ayuda`}
                        />
                        <span className="unidad">{c.unidad}</span>
                      </div>
                      <small id={`${idInput}-ayuda`} className={errs.length ? "error" : "ayuda"}>
                        {errs.length ? errs.join(" · ") : c.ayuda ? `${textoRango(c.ruta)}. ${c.ayuda}` : textoRango(c.ruta)}
                      </small>
                    </div>
                  );
                })}
              </div>
              {erroresGrupo.length ? (
                <p className="error" role="alert">
                  {erroresGrupo.join(" · ")}
                </p>
              ) : null}
            </fieldset>
          );
        })}

        <div className="fila acciones-consignas">
          <button type="submit" disabled={cambiando || guardando}>
            {cambiando ? "Aplicando…" : "Aplicar a la estación"}
          </button>
          <button type="button" className="secundario" onClick={deshacer} disabled={!modificado}>
            Deshacer cambios
          </button>
          <span className="ayuda">
            {modificado ? "Hay cambios sin aplicar." : "El formulario muestra las consignas en uso."}
          </span>
        </div>

        <div className="fila guardar-perfil">
          <label htmlFor="nombre_perfil">Guardar como perfil propio</label>
          <input id="nombre_perfil" name="nombre_perfil" placeholder="Nombre, p. ej. Gírgola rosa invierno" maxLength={60} />
          <button type="submit" className="secundario" formAction={accionGuardar} disabled={cambiando || guardando}>
            {guardando ? "Guardando…" : "Guardar perfil"}
          </button>
        </div>
        <p className="ayuda">
          El perfil guarda humedad, CO₂, temperatura y renovación tal como están en el formulario; los tiempos
          máximos y la ráfaga y el reposo de la niebla son de cada caja y no entran.
        </p>

        {resultado ? (
          <div className={resultado.ok ? "resultado ok" : "resultado mal"} role={resultado.ok ? "status" : "alert"}>
            <p className={resultado.ok ? "aviso" : "error"}>{resultado.mensaje}</p>
            {resultado.errores.length ? (
              <ul>
                {resultado.errores.map((e) => (
                  <li key={`${e.campo}-${e.mensaje}`}>{e.mensaje}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </form>

      {propios.length > 0 ? (
        <details className="perfiles-propios">
          <summary>Perfiles propios ({propios.length})</summary>
          <ul>
            {propios.map((p) => (
              <li key={p.id}>
                <span>
                  {p.nombre}: HR {String(p.consignas.humedad.objetivo_pct).replace(".", ",")} ±{" "}
                  {String(p.consignas.humedad.banda_pct).replace(".", ",")} % · CO₂ máx. {p.consignas.co2.maximo_ppm}{" "}
                  ppm · {String(p.consignas.temperatura.objetivo_c).replace(".", ",")} ±{" "}
                  {String(p.consignas.temperatura.banda_c).replace(".", ",")} °C
                </span>
                <BotonConfirmar
                  accion={borrarPerfilPropio}
                  campos={{ perfil_id: p.id.replace("propio:", "") }}
                  objeto={`el perfil «${p.nombre}»`}
                  aviso="Se borra el perfil de la lista. Las estaciones siguen con las consignas que tienen puestas. No se puede deshacer."
                />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
