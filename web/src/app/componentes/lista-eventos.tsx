import type { Evento, GravedadEvento } from "@/lib/eventos";

const TEXTO_GRAVEDAD: Record<GravedadEvento, string> = {
  info: "info",
  aviso: "aviso",
  grave: "grave",
};

/** Registro de eventos de una estación, del más nuevo al más viejo. */
export function ListaEventos({ eventos, zona }: { eventos: Evento[]; zona: string }) {
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "medium" });
  return (
    <ol className="eventos">
      {eventos.map((e) => (
        <li key={e.id} className={`evento evento-${e.gravedad}`} data-tipo={e.tipo}>
          <time dateTime={new Date(e.ts * 1000).toISOString()}>{fecha.format(new Date(e.ts * 1000))}</time>
          <span className="gravedad">{TEXTO_GRAVEDAD[e.gravedad] ?? e.gravedad}</span>
          <span className="mensaje">{e.mensaje}</span>
        </li>
      ))}
    </ol>
  );
}
