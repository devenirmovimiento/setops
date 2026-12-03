import { haceCuanto, type Alerta } from "@/lib/alertas";

/**
 * Alertas activas de una estación (src/lib/alertas.ts): lo que lleva mal más que su
 * espera. Nada si no hay ninguna.
 */
export function AlertasActivas({ alertas, ahora }: { alertas: Alerta[]; ahora: number }) {
  if (alertas.length === 0) return null;
  return (
    <ul className="alertas" role="alert" aria-label="Alertas activas">
      {alertas.map((a) => (
        <li key={a.id} className={a.gravedad === "grave" ? "grave" : undefined} data-regla={a.regla}>
          <strong>Alerta: {a.titulo}</strong>
          <span>
            {a.mensaje} · desde hace {haceCuanto(a.desde, ahora)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Historial corto de alertas ya resueltas, de la más nueva a la más vieja. */
export function AlertasResueltas({ alertas, zona }: { alertas: Alerta[]; zona: string }) {
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });
  const hora = (s: number) => fecha.format(new Date(s * 1000));
  return (
    <ol className="eventos alertas-resueltas">
      {alertas.map((a) => (
        <li key={a.id} className="evento evento-info" data-regla={a.regla}>
          <time dateTime={new Date(a.activada_en * 1000).toISOString()}>
            {hora(a.activada_en)} – {a.resuelta_en === null ? "?" : hora(a.resuelta_en)}
          </time>
          <span className="gravedad">resuelta</span>
          <span className="mensaje">
            {a.titulo}: {a.mensaje}
          </span>
        </li>
      ))}
    </ol>
  );
}
