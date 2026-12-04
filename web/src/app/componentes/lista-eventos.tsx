import type { Evento, GravedadEvento } from "@/lib/eventos";
import { Insignia, type TonoInsignia } from "./compartidos";

const TEXTO_GRAVEDAD: Record<GravedadEvento, string> = {
  info: "info",
  aviso: "aviso",
  grave: "grave",
};

const TONO_GRAVEDAD: Record<GravedadEvento, TonoInsignia> = {
  info: "neutro",
  aviso: "aviso",
  grave: "grave",
};

/** Insignia con la gravedad de un evento. */
export function InsigniaGravedad({ gravedad }: { gravedad: GravedadEvento }) {
  return (
    <Insignia tono={TONO_GRAVEDAD[gravedad] ?? "neutro"} className="gravedad">
      {TEXTO_GRAVEDAD[gravedad] ?? gravedad}
    </Insignia>
  );
}

/** Registro de eventos de una estación, del más nuevo al más viejo. */
export function ListaEventos({ eventos, zona }: { eventos: Evento[]; zona: string }) {
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "medium" });
  return (
    <ol className="eventos">
      {eventos.map((e) => (
        <li key={e.id} className={`evento evento-${e.gravedad}`} data-tipo={e.tipo}>
          <time dateTime={new Date(e.ts * 1000).toISOString()}>{fecha.format(new Date(e.ts * 1000))}</time>
          <InsigniaGravedad gravedad={e.gravedad} />
          <span className="mensaje">{e.mensaje}</span>
        </li>
      ))}
    </ol>
  );
}
