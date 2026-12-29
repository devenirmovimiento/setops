// `ResumenSalidas`: las salidas de una caja en una línea que se lee, para un hueco estrecho (la
// tesela de una caja en el panel de inicio y el resumen plegado de su tarjeta en `/estaciones`):
// primero lo parado por una salvaguarda, lo que va a mano y lo que está en prueba, con su motivo
// breve; después lo encendido, por su nombre, y lo demás contado («Encendido: calentador, luz ·
// 6 apagadas»). Sin hooks: sirve en el servidor. Estilos en estilos/componentes/actuadores.css.

import { nombreSalida, type Consignas, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { contextoDe, explicarActuador, motivoBreve, ordenarSalidas } from "@/lib/explicacion";
import { EstadoActuador } from "./estado-actuador";

/** Las salidas que lleva la caja, en el orden de siempre (por función). */
export function salidasInstaladas(estado: EstadoEstacion) {
  return ordenarSalidas(estado.actuadores).filter(([, a]) => a.instalado);
}

/** El nombre de una salida dentro de una frase: «calentador», «atomizador 1». */
const enFrase = (id: string) => {
  const n = nombreSalida(id);
  return n.charAt(0).toLowerCase() + n.slice(1);
};

export function ResumenSalidas({ estado, consignas }: { estado: EstadoEstacion; consignas?: Consignas | null }) {
  const contexto = contextoDe(estado, consignas);
  const instaladas = salidasInstaladas(estado);
  if (instaladas.length === 0) return null;
  const destacadas = instaladas.filter(([id, a]) => a.motivo === "manual" || a.motivo === "prueba" || explicarActuador(id, a, contexto).tono === "alerta");
  const resto = instaladas.filter((s) => !destacadas.includes(s));
  const encendidas = resto.filter(([, a]) => a.encendido);
  const apagadas = resto.length - encendidas.length;
  const punto = ([id, a]: (typeof instaladas)[number]) => <EstadoActuador id={id} actuador={a} contexto={contexto} forma="punto" nombre={enFrase(id)} />;
  const separados = (salidas: typeof instaladas, conMotivo: boolean) =>
    salidas.map((s, i) => (
      <span key={s[0]}>
        {i > 0 ? ", " : null}
        {punto(s)}
        {conMotivo ? ` (${motivoBreve(s[0], s[1], contexto)})` : null}
      </span>
    ));
  return (
    <>
      {destacadas.length > 0 ? (
        <>
          <span data-salidas-destacadas={destacadas.length}>{separados(destacadas, true)}</span>
          {" · "}
        </>
      ) : null}
      <span data-salidas-encendidas={encendidas.length}>
        {encendidas.length > 0 ? (
          <>
            <span className="resumen-salidas-rotulo">Encendido:</span> {separados(encendidas, false)}
          </>
        ) : destacadas.length > 0 ? (
          "nada más encendido"
        ) : (
          "Nada encendido"
        )}
      </span>
      {apagadas > 0 ? <span data-salidas-apagadas={apagadas}>{` · ${apagadas} ${apagadas === 1 ? "apagada" : "apagadas"}`}</span> : null}
    </>
  );
}
