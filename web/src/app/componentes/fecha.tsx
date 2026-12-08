// Una fecha en pantalla: el texto en uno de los estilos de `lib/fechas.ts` dentro de un
// `<time>` con el instante completo en `datetime` y, si el texto lo abrevia, la fecha y hora
// enteras al pasar por encima (`title`). Sin estado ni efectos: sirve igual en el servidor y
// en el cliente, y sin JavaScript.

import { ESTILOS_FECHA, fechaIso, fechaRelativa, formatearFecha, type EstiloFecha, type Instante } from "@/lib/fechas";

export function Fecha({
  t,
  estilo = "fecha",
  zona,
  ahora,
  className,
}: {
  /** El instante: segundos Unix o un `Date`. */
  t: Instante;
  /** Uno de los estilos de `lib/fechas.ts`; se ignora con `ahora`. */
  estilo?: EstiloFecha;
  zona?: string;
  /** Con él (segundos Unix), la fecha sale relativa si es cercana: «hace 3 h». */
  ahora?: number;
  className?: string;
}) {
  const s = typeof t === "number" ? t : t.getTime() / 1000;
  const texto = ahora !== undefined ? fechaRelativa(s, ahora, zona) : formatearFecha(t, estilo, zona);
  // Lo completo: con hora si el estilo la lleva (o es relativa), y si no, solo el día.
  const completo: EstiloFecha =
    estilo === "fechaHoraSegundos" || estilo === "horaSegundos" ? "fechaHoraSegundos" : ahora !== undefined || "hour" in ESTILOS_FECHA[estilo] ? "fechaHora" : "fecha";
  const completa = formatearFecha(t, completo, zona);
  return (
    <time dateTime={fechaIso(t)} title={completa !== texto ? completa : undefined} className={className}>
      {texto}
    </time>
  );
}
