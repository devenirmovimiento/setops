import { anunciablesDeAvisos } from "@/lib/anuncios";
import type { Aviso, Conexion } from "@/lib/recolector";
import { AnuncioNuevos } from "./anuncio";
import { Aviso as CajaAviso, ListaAvisos } from "./aviso";
import { Chip } from "./chip";
import type { TonoChip } from "./tono";

const TEXTO_CONEXION: Record<Conexion, string> = {
  conectada: "conectada",
  desconectada: "desconectada",
  comprobando: "comprobando…",
};

const TONO_CONEXION: Record<Conexion, TonoChip> = {
  conectada: "exito",
  desconectada: "peligro",
  comprobando: "neutro",
};

/** Insignia con el estado de la conexión: color y texto. */
export function EstadoConexion({ conexion }: { conexion: Conexion }) {
  return (
    <Chip tono={TONO_CONEXION[conexion]} className="conexion" data-conexion={conexion}>
      {TEXTO_CONEXION[conexion]}
    </Chip>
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
        <ListaAvisos etiqueta="Avisos">
          {avisos.map((a) => (
            <CajaAviso key={a.clave ?? a.mensaje} como="li" tono={a.grave ? "peligro" : "aviso"}>
              {a.mensaje}
            </CajaAviso>
          ))}
        </ListaAvisos>
      ) : null}
    </>
  );
}
