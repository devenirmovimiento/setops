// El agua que pide la fase en curso de un cultivo (pH y conductividad, src/lib/agua-especie.ts), en
// «Cómo va»: lo que la especie prefiere y lo que la daña, y al lado lo que mide la sonda de su caja
// si la lleva y está calibrada. Si está sin calibrar, lo dice y lleva a calibrarla, sin compararla; si
// la caja no lleva sonda, enseña lo que pide y ofrece apuntar una medida hecha a mano en el diario.
// Solo enseña: la caja no corrige el agua. Sin JavaScript.

import { MEDIDA_A_MANO, type AguaDeMagnitud, type DondeAgua } from "@/lib/agua-especie";
import { nombreSondaAgua } from "@/lib/api-estacion/agua";
import { formatearFecha } from "@/lib/fechas";
import { REGISTRO_MAGNITUDES, sufijoUnidad } from "@/lib/magnitudes";
import { valorConUnidad } from "@/lib/medidas-cultivo";
import Link from "./enlace";
import { Dato, ListaDatos } from "./lista-datos";

const TEXTO_DONDE: Record<NonNullable<DondeAgua>, string> = {
  ideal: "dentro del ideal",
  fuera_del_ideal: "fuera del ideal, sin llegar al crítico",
  critico: "fuera del límite crítico",
  dentro: "dentro del límite crítico",
};

function cifra(valor: number, m: AguaDeMagnitud["magnitud"]): string {
  const { unidad, decimales } = REGISTRO_MAGNITUDES[m];
  return `${valor.toLocaleString("es-ES", { maximumFractionDigits: decimales, useGrouping: false })}${sufijoUnidad(unidad)}`;
}

function Pide({ a }: { a: AguaDeMagnitud }) {
  const { ideal, critico, aguante } = a.pide;
  return (
    <>
      {ideal ? `ideal ${ideal}` : "sin ideal"}
      {critico ? `; la daña ${critico}${aguante ? ` más de ${aguante}` : ""}` : ""}
    </>
  );
}

export function AguaDeLaFase({
  agua,
  fase,
  zona,
  mantenimiento,
  anotar,
}: {
  /** Lo de `aguaDeLaFase`; vacío, no se pinta nada. */
  agua: readonly AguaDeMagnitud[];
  fase: string;
  zona: string;
  /** Dónde se calibra la sonda de esa caja. */
  mantenimiento: string;
  /** El enlace que abre el diario con esa medida elegida; sin él, no se ofrece apuntarla (cultivo cerrado). */
  anotar?: (m: AguaDeMagnitud["magnitud"]) => string;
}) {
  if (agua.length === 0) return null;
  return (
    <div className="pila" data-agua-fase>
      <h3>Agua que pide la fase</h3>
      <ListaDatos>
        {agua.map((a) => {
          const sonda = nombreSondaAgua(a.magnitud).replace("Sonda", "sonda");
          return (
            <Dato termino={a.pide.nombre} key={a.magnitud} data-agua={a.magnitud} data-sonda={a.sonda} data-donde={a.donde ?? undefined}>
              <Pide a={a} />
              <br />
              <span className="meta">
                {a.sonda === "mide" && a.valor !== null ? (
                  <>
                    La {sonda} mide <strong>{cifra(a.valor, a.magnitud)}</strong>
                    {a.donde ? `: ${TEXTO_DONDE[a.donde]}` : ""}.
                  </>
                ) : a.sonda === "sin_calibrar" ? (
                  <>
                    La {sonda} está sin calibrar: lo que mide no vale y no se compara con estos límites.{" "}
                    <Link href={mantenimiento}>Calibrarla</Link>.
                  </>
                ) : a.sonda === "fallo" ? (
                  <>La {sonda} no responde: no hay medida con la que compararlo.</>
                ) : a.sonda === "sin_saber" || a.sonda === "mide" ? (
                  <>La {sonda} aún no ha dicho si está calibrada.</>
                ) : a.sonda === "sin_caja" ? (
                  <>La caja no responde: no se sabe si lleva {sonda}.</>
                ) : (
                  <>La caja no lleva {sonda}: {a.magnitud === "ph" ? "mídelo" : "mídela"} a mano.</>
                )}
                {a.aMano ? (
                  <>
                    {" "}
                    Última medida a mano: {valorConUnidad(a.aMano.valor, a.aMano.unidad_medida)}, el {formatearFecha(a.aMano.ts, "fecha", zona)}
                    {a.aMano.donde ? ` (${TEXTO_DONDE[a.aMano.donde]})` : ""}.
                  </>
                ) : null}
                {anotar && a.sonda !== "mide" ? (
                  <>
                    {" "}
                    <Link href={anotar(a.magnitud)} data-apuntar-agua={a.magnitud}>
                      Apuntar una medida a mano
                    </Link>{" "}
                    (va al diario como «{MEDIDA_A_MANO[a.magnitud].medida}»).
                  </>
                ) : null}
              </span>
            </Dato>
          );
        })}
      </ListaDatos>
      <p className="meta">
        Es lo que pide su especie en «{fase}». La caja no corrige el agua, y la sonda mide la del depósito, no la que hay en la
        maceta: por eso pasar del crítico da un aviso y no una alerta grave.
      </p>
    </div>
  );
}
