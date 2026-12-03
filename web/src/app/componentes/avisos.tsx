import { anunciablesDeAvisos } from "@/lib/anuncios";
import type { Aviso, Conexion } from "@/lib/recolector";
import { AnuncioNuevos } from "./anuncio";

const TEXTO_CONEXION: Record<Conexion, string> = {
  conectada: "conectada",
  desconectada: "desconectada",
  comprobando: "comprobando…",
};

/** Punto de color y texto con el estado de la conexión. */
export function EstadoConexion({ conexion }: { conexion: Conexion }) {
  const clase = conexion === "conectada" ? "ok" : conexion === "desconectada" ? "caido" : "pendiente";
  return (
    <>
      <span className={`punto ${clase}`} aria-hidden />
      <span className="conexion" data-conexion={conexion}>
        {TEXTO_CONEXION[conexion]}
      </span>
    </>
  );
}

/**
 * Avisos de identidad, compatibilidad, desconexión y sensores; la lista no se pinta si
 * todo va bien. No es región viva: se repinta en cada refresco y el texto lleva
 * «desde hace…». A los lectores de pantalla se les anuncia solo el aviso que aparece.
 */
export function Avisos({ avisos }: { avisos: Aviso[] }) {
  return (
    <>
      <AnuncioNuevos elementos={anunciablesDeAvisos(avisos)} />
      {avisos.length ? (
        <ul className="avisos" aria-label="Avisos">
          {avisos.map((a) => (
            <li key={a.clave ?? a.mensaje} className={a.grave ? "grave" : undefined}>
              {a.mensaje}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
