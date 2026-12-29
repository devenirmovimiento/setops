import { anunciablesDeAvisos } from "@/lib/anuncios";
import { avisoBreve } from "@/lib/titulo-alerta";
import type { Aviso, Conexion } from "@/lib/recolector";
import { AnuncioNuevos } from "./anuncio";
import { Aviso as CajaAviso, ListaAvisos } from "./aviso";
import { Chip } from "./chip";
import { PuntoEstado } from "./etiqueta-estado";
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

/**
 * Insignia con el estado de la conexión: color y texto, y delante, un `PuntoEstado` (el
 * `StatusDot` de Bardioc) lleno que late mientras está conectada, como un piloto encendido, o
 * hueco mientras se comprueba. Desconectada no lleva punto: lo dice en rojo.
 */
export function EstadoConexion({ conexion }: { conexion: Conexion }) {
  return (
    <Chip tono={TONO_CONEXION[conexion]} className="conexion" data-conexion={conexion}>
      {conexion === "desconectada" ? null : <PuntoEstado vivo={conexion === "conectada"} />}
      {TEXTO_CONEXION[conexion]}
    </Chip>
  );
}

/**
 * Avisos de identidad, compatibilidad, desconexión y sensores; la lista no se pinta si
 * todo va bien. No es región viva: se repinta en cada refresco y el texto lleva
 * «desde hace…». A los lectores de pantalla se les anuncia solo el aviso que aparece.
 * Con `compactos` (la tarjeta de `/estaciones`), en un hueco estrecho cada uno se queda en un
 * renglón: qué pasa y desde cuándo; entero, en la página de la caja.
 */
export function Avisos({ avisos, compactos = false }: { avisos: Aviso[]; compactos?: boolean }) {
  return (
    <>
      <AnuncioNuevos elementos={anunciablesDeAvisos(avisos)} />
      {avisos.length ? (
        <ListaAvisos etiqueta="Avisos" className={compactos ? "avisos-compactos" : undefined}>
          {avisos.map((a) => (
            <CajaAviso key={a.clave ?? a.mensaje} como="li" tono={a.grave ? "peligro" : "aviso"}>
              {compactos ? <AvisoEnDosFormas mensaje={a.mensaje} /> : a.mensaje}
            </CajaAviso>
          ))}
        </ListaAvisos>
      ) : null}
    </>
  );
}

/** El mensaje entero y su forma breve: el CSS enseña una según el hueco (componentes/mensajes.css). */
function AvisoEnDosFormas({ mensaje }: { mensaje: string }) {
  const { titulo, desde } = avisoBreve(mensaje);
  return (
    <>
      <span className="aviso-detalle">{mensaje}</span>
      <span className="aviso-breve" data-aviso-breve>
        <span className="aviso-breve-titulo">{titulo}</span>
        {desde ? <span className="aviso-desde">{desde}</span> : null}
      </span>
    </>
  );
}
