import { anunciablesDeAvisos } from "@/lib/anuncios";
import type { Aviso, Conexion } from "@/lib/recolector";
import { AnuncioNuevos } from "./anuncio";
import { Insignia, type TonoInsignia } from "./compartidos";

const TEXTO_CONEXION: Record<Conexion, string> = {
  conectada: "conectada",
  desconectada: "desconectada",
  comprobando: "comprobando…",
};

const TONO_CONEXION: Record<Conexion, TonoInsignia> = {
  conectada: "bien",
  desconectada: "grave",
  comprobando: "neutro",
};

/** Insignia con el estado de la conexión: color y texto. */
export function EstadoConexion({ conexion }: { conexion: Conexion }) {
  return (
    <Insignia tono={TONO_CONEXION[conexion]} className="conexion" data-conexion={conexion}>
      {TEXTO_CONEXION[conexion]}
    </Insignia>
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
