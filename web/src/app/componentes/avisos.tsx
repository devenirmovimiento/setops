import type { Aviso, Conexion } from "@/lib/recolector";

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

/** Avisos de identidad, compatibilidad, desconexión y sensores. Nada si todo va bien. */
export function Avisos({ avisos }: { avisos: Aviso[] }) {
  if (avisos.length === 0) return null;
  return (
    <ul className="avisos" role="alert">
      {avisos.map((a) => (
        <li key={a.mensaje} className={a.grave ? "grave" : undefined}>
          {a.mensaje}
        </li>
      ))}
    </ul>
  );
}
