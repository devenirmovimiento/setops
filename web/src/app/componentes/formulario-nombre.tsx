"use client";

import { useActionState, useState } from "react";
import { avisoNombreRepetido, normalizarNombre, validarNombre } from "@/lib/api-estacion/nombre";
import { cambiarNombre, type EstadoAccionNombre } from "../estaciones/[id]/acciones";

/**
 * Campo para cambiar el nombre de la estación (`PUT /api/nombre`). Valida mientras se
 * escribe con el mismo criterio que la estación y su portal, y avisa si otra estación
 * dada de alta ya se llama así (`otrosNombres`), que se permite pero confunde.
 */
export function FormularioNombre({
  estacionId,
  nombre,
  otrosNombres,
}: {
  estacionId: number;
  nombre: string;
  /** Nombres de las demás estaciones dadas de alta. */
  otrosNombres: string[];
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionNombre | null, FormData>(cambiarNombre, null);
  const [valor, setValor] = useState(nombre);
  const [tocado, setTocado] = useState(false);

  // Si el nombre cambia por otro lado (o tras guardarlo) y no hay nada a medio escribir,
  // el campo se pone al día.
  const [nombreVisto, setNombreVisto] = useState(nombre);
  if (nombre !== nombreVisto) {
    setNombreVisto(nombre);
    if (!tocado || normalizarNombre(valor) === nombre) {
      setValor(nombre);
      setTocado(false);
    }
  }

  const validacion = validarNombre(valor);
  const sinCambios = validacion.ok && validacion.nombre === nombre;
  const repetidos = validacion.ok ? otrosNombres.filter((n) => n === validacion.nombre).length : 0;
  const avisoRepetido = validacion.ok && !sinCambios ? avisoNombreRepetido(validacion.nombre, repetidos) : undefined;
  const mostrarError = tocado && !validacion.ok;

  return (
    <form
      action={(datos) => {
        setTocado(false);
        accion(datos);
      }}
      className="formulario-nombre"
      noValidate
    >
      <input type="hidden" name="estacion_id" value={estacionId} />
      <div className={`campo${mostrarError ? " invalido" : ""}`}>
        <label htmlFor="nombre-estacion">Nombre</label>
        <input
          id="nombre-estacion"
          name="nombre"
          value={valor}
          onChange={(e) => {
            setValor(e.target.value);
            setTocado(true);
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={mostrarError || undefined}
          aria-describedby="nombre-estacion-ayuda"
        />
        <small id="nombre-estacion-ayuda" className={mostrarError ? "error" : "ayuda"}>
          {mostrarError && !validacion.ok
            ? validacion.mensaje
            : validacion.ok && !sinCambios
              ? `Se anunciará en la red como setops-${validacion.nombre}.local.`
              : "De 1 a 24 letras minúsculas, números o guiones, sin guion al principio ni al final."}
        </small>
      </div>
      {avisoRepetido ? (
        <p className="aviso-nombre" data-nombre-repetido>
          {avisoRepetido}
        </p>
      ) : null}
      <div className="fila">
        <button type="submit" disabled={enviando || !validacion.ok || sinCambios}>
          {enviando ? "Cambiando…" : "Cambiar nombre"}
        </button>
        <button
          type="button"
          className="secundario"
          onClick={() => {
            setValor(nombre);
            setTocado(false);
          }}
          disabled={enviando || valor === nombre}
        >
          Deshacer
        </button>
      </div>
      {/* Región estable: el resultado se anuncia al llegar. */}
      <div role="status">
        {resultado && !enviando ? (
          <>
            <p className={`resultado ${resultado.ok ? "ok" : "mal"}`}>{resultado.mensaje}</p>
            {resultado.aviso ? <p className="aviso-nombre">{resultado.aviso}</p> : null}
          </>
        ) : null}
      </div>
    </form>
  );
}
