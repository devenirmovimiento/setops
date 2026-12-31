// «Cómo va» (Resumen de un cultivo): el clima de su caja ahora, con las 24 h de las
// minigráficas, sus alertas, su fase, cuánto del último día ha estado en consigna (en las
// cajas por las que pasó), la actividad del micelio y lo último anotado.

import { Aviso } from "@/app/componentes/aviso";
import { textoFuera } from "@/lib/grafo-receta";
import Link from "@/app/componentes/enlace";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { Aclimatacion } from "@/app/componentes/aclimatacion";
import { CicloDiaNoche } from "@/app/componentes/ciclo-dia-noche";
import { CabeceraTarjeta, Tarjeta } from "@/app/componentes/tarjeta";
import { alertasPendientes } from "@/lib/alertas";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { conCo2, estacionConCo2 } from "@/lib/co2-historico";
import { textoMedida } from "@/lib/cosecha";
import { TIPOS_ANOTACION, paginaAnotaciones } from "@/lib/cultivos";
import { buscarEstacion, tieneCapacidad } from "@/lib/estaciones";
import { aguaDeLaFase } from "@/lib/agua-especie";
import { catalogoEspecies } from "@/lib/especies-propias";
import { faseEnCursoDeCultivo } from "@/lib/limites-caja";
import { pideAgua } from "@/lib/limites-especie";
import { ultimasMedidas } from "@/lib/medidas-cultivo-datos";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enSuCajaDesde, resumenDli } from "@/lib/dli-datos";
import { estadisticasCultivo } from "@/lib/estadisticas";
import { historicoEnCache } from "@/lib/historico";
import { resumenMicelio } from "@/lib/micelio-datos";
import { aplicaModulo, seCosecha, vocabulario } from "@/lib/tipo-cultivo";
import { progresoFase } from "@/lib/panel-cultivos";
import { piezasDeEstacion } from "@/lib/piezas-estacion";
import { recolector } from "@/lib/recolector";
import { perfilActual } from "@/lib/asistente-cultivo";
import { textoHorarioLuz } from "@/lib/horario-luz";
import { textoLuzDeCaja, tieneLuz } from "@/lib/luz-caja";
import { buscarPerfil } from "@/lib/perfiles";
import { rutaPlaca } from "@/lib/secciones-estacion";
import { rutaInformeCultivo, rutaPaginaCultivo, tituloPaginaCultivo } from "@/lib/secciones-cultivo";
import { AlertasActivas } from "../../../componentes/alertas";
import { AutoRefresco } from "../../../componentes/auto-refresco";
import { Avisos, EstadoConexion } from "../../../componentes/avisos";
import { AguaDeLaFase } from "../../../componentes/agua-de-la-fase";
import { BloqueDli } from "../../../componentes/bloque-dli";
import { BarraProgreso } from "../../../componentes/barra-progreso";
import { NoDisponible, Seccion } from "../../../componentes/compartidos";
import { porcentaje } from "../../../componentes/lista-cultivos";
import { ResumenActividadMicelio } from "../../../componentes/micelio";
import { TarjetaEstado } from "../../../componentes/tarjeta-estado";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";
import { Dato, ListaDatos } from "@/app/componentes/lista-datos";

type Instantanea = Awaited<ReturnType<ReturnType<typeof recolector>["instantanea"]>>;

export function SeccionComoVa({ ctx, vivoCaja }: { ctx: ContextoCultivo; vivoCaja: Instantanea | null }) {
  const { cultivo, enCurso, ahora_s, zona, linea, fechaHora, cicloCaja, aclimatacionCaja, companeros } = ctx;
  // Lo último anotado: solo las tres más recientes, no todo el diario.
  const anotaciones = paginaAnotaciones(cultivo.id, { limite: 3 }).anotaciones;
  const caja = vivoCaja !== null;
  const estacion = cicloCaja || aclimatacionCaja ? buscarEstacion(cultivo.estacion_id) : null;
  const conVpd = estacion !== null && tieneCapacidad(estacion, CAPACIDADES.humedad_vpd);
  const historicoCaja = caja && vivoCaja?.conexion === "conectada" && vivoCaja.vivo.estado ? historicoEnCache(cultivo.estacion_id, "24h") : null;
  const alertasCaja = caja ? alertasPendientes(cultivo.estacion_id).filter((a) => a.regla !== "mantenimiento") : [];
  const ultimoDia = enCurso ? estadisticasCultivo(cultivo, Math.max(cultivo.inicio, ahora_s - 86_400), ahora_s) : null;
  const progreso = linea?.actual ? progresoFase(linea.actual.dia, linea.actual.de) : null;
  // La tendencia del micelio de su caja en los últimos días.
  // Solo en setas: a los demás tipos ese módulo no les aplica y no se enseña.
  const micelioCaja =
    caja && aplicaModulo(cultivo.tipo, "micelio") ? resumenMicelio(cultivo.estacion_id, ahora_s, zona, cultivo.inicio) : null;
  // Sale del CO₂: en una caja sin ese sensor (ni datos de cuando lo llevara) no se enseña.
  const tendenciaMicelio = micelioCaja && estacionConCo2(cultivo.estacion_id, micelioCaja.dias.some((d) => d.v !== null)) ? micelioCaja : null;
  // La luz: la que tiene su caja y cuánto falta para el cambio; si su fase pide un horario y la
  // caja no lleva luz, se dice.
  const estadoCaja = vivoCaja?.conexion === "conectada" ? vivoCaja.vivo.estado : null;
  const idPerfil = estadoCaja && cultivo.manda === 1 && !tieneLuz(estadoCaja) ? perfilActual(cultivo.id, ahora_s) : null;
  const luzPedida = idPerfil ? (buscarPerfil(idPerfil)?.luz ?? null) : null;
  const luz = luzPedida
    ? `Su fase pide ${textoHorarioLuz(luzPedida)}, pero la caja no tiene salida de luz`
    : textoLuzDeCaja(estadoCaja, vivoCaja?.vivo.funciones, ahora_s, zona);
  // La luz diaria estimada (DLI) de su caja, en los días que lleva en ella.
  const dli = caja && cultivo.fuera_desde === null
    ? resumenDli(cultivo.estacion_id, { estado: estadoCaja, funciones: vivoCaja?.vivo.funciones, ahora_s, zona, cultivoId: cultivo.id, desde_s: enSuCajaDesde(cultivo) })
    : null;
  // El agua que pide su fase (pH y conductividad), frente a la sonda de su caja o a lo apuntado a mano.
  const faseEspecie = caja && cultivo.fuera_desde === null && cultivo.especie ? faseEnCursoDeCultivo(cultivo, ahora_s, catalogoEspecies()) : null;
  const agua = faseEspecie && pideAgua(faseEspecie) ? aguaDeLaFase(faseEspecie, estadoCaja, ultimasMedidas(cultivo.id)) : [];
  return (
    <Seccion
      id="estado"
      data-como-va
      titulo="Cómo va"
      acciones={
        <>
          {enCurso ? (
            <AutoRefresco
              segundos={5}
              datos={ahora_s * 1000}
              zona={zona}
              ambito={{ estaciones: [cultivo.estacion_id], cultivos: [cultivo.id] }}
            />
          ) : null}
        </>
      }
    >
      {!enCurso ? (
        <p className="meta">
          Cultivo cerrado. Su clima por fases{seCosecha(cultivo.tipo) ? ` y lo cosechado por ${vocabulario(cultivo.tipo).tanda.singular} están` : " está"} en{" "}
          <Link href={rutaPaginaCultivo(cultivo.id, "rendimiento")}>{tituloPaginaCultivo("rendimiento", cultivo.tipo)}</Link>{" "}
          y, todo junto, en su <Link href={rutaInformeCultivo(cultivo.id)}>informe de cierre</Link>.
        </p>
      ) : (
        <>
          {cultivo.fuera_desde !== null ? (
            <Aviso tono="info" titulo="Fuera de la caja" data-fuera-de-la-caja>
              {linea?.actual ? `Está en «${linea.actual.nombre}», ${textoFuera(linea.actual)}. ` : "Está fuera de la caja. "}
              Mientras tanto no se le aplica ningún perfil ni manda en {cultivo.estacion_nombre}, y lo que se ve aquí debajo es el
              clima de la caja, no el suyo. La web avisa con una tarea el día de volver a meterlo.
            </Aviso>
          ) : null}
        <div className="como-va-rejilla">
          <Tarjeta className="como-va-bloque" data-bloque="caja">
            <CabeceraTarjeta
              nivel={3}
              titulo={
                <>
                  Ahora en <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
                </>
              }
              junto={vivoCaja ? <EstadoConexion conexion={vivoCaja.conexion} /> : null}
            />
            <AlertasActivas alertas={alertasCaja} ahora={vivoCaja?.ahora ?? ahora_s * 1000} marcar />
            {vivoCaja ? <Avisos avisos={vivoCaja.avisos} /> : null}
            {vivoCaja?.conexion === "conectada" && vivoCaja.vivo.estado ? (
              <TarjetaEstado
                estado={vivoCaja.vivo.estado}
                consignas={vivoCaja.vivo.consignas}
                historico={historicoCaja ? { puntos: historicoCaja, desde_s: ahora_s - 86_400, hasta_s: ahora_s } : undefined}
                vista="diario"
              />
            ) : (
              <NoDisponible>La estación no responde: no hay datos de ahora.</NoDisponible>
            )}
            {aclimatacionCaja ? <Aclimatacion aclimatacion={aclimatacionCaja} zona={zona} ahora_s={ahora_s} conCultivo={aclimatacionCaja.cultivo_id !== cultivo.id} conVpd={conVpd} /> : null}
            {cicloCaja ? <CicloDiaNoche ciclo={cicloCaja} zona={zona} ahora_s={ahora_s} conPerfil={cicloCaja.cultivo_id !== cultivo.id} piezas={piezasDeEstacion(cultivo.estacion_id)} conVpd={conVpd} /> : null}
          </Tarjeta>
          <Tarjeta className="como-va-bloque" data-bloque="evaluacion">
            <h3>Fase</h3>
            {linea?.actual ? (
              <div data-fase={linea.actual.nombre}>
                <p>
                  <strong>{linea.actual.nombre}</strong>, día {linea.actual.dia}
                  {linea.actual.de !== null ? ` de ${linea.actual.de}` : ""}
                  {linea.actual.fuera ? `, ${textoFuera(linea.actual)}` : ""}
                </p>
                {progreso !== null ? (
                  <BarraProgreso porcentaje={progreso} etiqueta="Avance de la fase" sinTexto />
                ) : null}
                {linea.siguiente ? (
                  <p className="meta">
                    Siguiente: <strong>{linea.siguiente.nombre}</strong>, el {fechaHora.format(new Date(linea.siguiente.cuando * 1000))}
                  </p>
                ) : (
                  <p className="meta">Es la última fase de la receta.</p>
                )}
              </div>
            ) : (
              <p className="meta">
                Sin receta en marcha. <Link href={rutaPaginaCultivo(cultivo.id, "fases")}>Ver sus fases</Link>
              </p>
            )}
            {luz ? (
              <p className="meta" data-luz-cultivo>
                {luz[0].toUpperCase() + luz.slice(1)}.
              </p>
            ) : null}
            <BloqueDli resumen={dli} zona={zona} enlace={`${rutaPlaca(cultivo.estacion_id)}#lamparas`} />
            <AguaDeLaFase
              agua={agua}
              fase={faseEspecie?.nombre ?? ""}
              zona={zona}
              mantenimiento={`${rutaSeccion(cultivo.estacion_id, "mantenimiento")}#mantenimiento`}
              anotar={(m) => `${rutaPaginaCultivo(cultivo.id, "resumen")}?${new URLSearchParams({ panel: "anotar", anotar: "medida", medida: m })}`}
            />
            <h3>Últimas 24 horas</h3>
            {ultimoDia && ultimoDia.minutos_con_dato > 0 ? (
              <ListaDatos data-ultimo-dia>
                {(
                  [
                    ["Humedad en consigna", ultimoDia.humedad],
                    ["Temperatura en consigna", ultimoDia.temperatura],
                    ...(conCo2(ultimoDia) ? ([["CO₂ en consigna", ultimoDia.co2]] as const) : []),
                  ] as const
                ).map(([etiqueta, e]) => (
                  <Dato termino={etiqueta} key={etiqueta}>{e.en_consigna_pct === null ? "sin datos" : (porcentaje(e.en_consigna_pct) ?? "sin datos")}</Dato>
                ))}
                <Dato termino="Lecturas guardadas">{ultimoDia.cobertura_pct === null ? "sin datos" : (porcentaje(ultimoDia.cobertura_pct) ?? "sin datos")}</Dato>
              </ListaDatos>
            ) : (
              <p className="meta">Todavía no hay lecturas de las últimas 24 horas.</p>
            )}
            {tendenciaMicelio ? (
              <>
                <h3>
                  Actividad del micelio
                  <AyudaTermino clave="actividad-micelio" />
                </h3>
                <ResumenActividadMicelio
                  resumen={tendenciaMicelio}
                  companeros={companeros.map((c) => ({ id: c.id, nombre: c.nombre, estacion_nombre: cultivo.estacion_nombre }))}
                  href={`${rutaPaginaCultivo(cultivo.id, "rendimiento")}#micelio`}
                />
              </>
            ) : null}
            <h3>Lo último anotado</h3>
            {anotaciones.length === 0 ? (
              <p className="meta">Nada todavía.</p>
            ) : (
              <ul className="lista-limpia pila" data-ultimas-anotaciones>
                {anotaciones.map((a) => (
                  <li key={a.id}>
                    <span className="meta">
                      {fechaHora.format(new Date(a.ts * 1000))} · {TIPOS_ANOTACION[a.tipo]}
                      {textoMedida(a) ? ` · ${textoMedida(a)}` : ""}
                    </span>{" "}
                    {a.texto.length > 140 ? `${a.texto.slice(0, 139)}…` : a.texto}
                  </li>
                ))}
              </ul>
            )}
            <p className="meta">
              <Link href={rutaPaginaCultivo(cultivo.id, "diario")} className="enlace-panel">Ver el diario</Link>
            </p>
          </Tarjeta>
        </div>
        </>
      )}
    </Seccion>
  );
}

export const PINTORES_COMO_VA: PintoresCultivo<"estado"> = {
  // La caja solo se pregunta (al recolector, sin ir a la placa) con el cultivo en curso.
  estado: async (ctx) => {
    const caja = ctx.enCurso ? buscarEstacion(ctx.cultivo.estacion_id) : null;
    const vivoCaja = caja ? await recolector().instantanea(caja) : null;
    return <SeccionComoVa ctx={ctx} vivoCaja={vivoCaja} />;
  },
};
