import { haceCuanto, type Alerta } from "@/lib/alertas";
import { anunciablesDeAlertas } from "@/lib/anuncios";
import { AnuncioNuevos } from "./anuncio";
import { Insignia } from "./compartidos";

/**
 * Alertas activas de una estación (src/lib/alertas.ts): lo que lleva mal más que su
 * espera; la lista no se pinta si no hay ninguna. Como los avisos, no es región viva
 * (cambia «desde hace…» en cada refresco): solo se anuncia la alerta que aparece.
 */
export function AlertasActivas({ alertas, ahora }: { alertas: Alerta[]; ahora: number }) {
  return (
    <>
      <AnuncioNuevos elementos={anunciablesDeAlertas(alertas)} />
      {alertas.length ? <ListaAlertas alertas={alertas} ahora={ahora} /> : null}
    </>
  );
}

function ListaAlertas({ alertas, ahora }: { alertas: Alerta[]; ahora: number }) {
  return (
    <ul className="alertas" aria-label="Alertas activas">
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
          <Insignia tono="neutro" className="gravedad">
            resuelta
          </Insignia>
          <span className="mensaje">
            {a.titulo}: {a.mensaje}
          </span>
        </li>
      ))}
    </ol>
  );
}
