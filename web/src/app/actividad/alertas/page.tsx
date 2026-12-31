import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { AutoRefresco } from "@/app/componentes/auto-refresco";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { CampoCasilla } from "@/app/componentes/campo";
import { Chip } from "@/app/componentes/chip";
import { Ayuda, EstadoVacio, Seccion } from "@/app/componentes/compartidos";
import { Fecha } from "@/app/componentes/fecha";
import { BarraFiltroCajas } from "@/app/componentes/filtro-cajas";
import { Plegable } from "@/app/componentes/plegable";
import { TablaDatos, type ColumnaTabla } from "@/app/componentes/tabla";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { crearTareaMantenimiento } from "@/app/estaciones/[id]/acciones-mantenimiento";
import { haceCuanto, motorAlertas, type GravedadAlerta } from "@/lib/alertas";
import { detalleAlerta, tituloAlerta } from "@/lib/titulo-alerta";
import { esReglaCallable, nombreReglaCallada } from "@/lib/alertas-calladas";
import {
  HORA_VUELTA,
  NOMBRE_ESTADO_ALERTA,
  POSPONER_MAXIMO_DIAS,
  alertasPorCaja,
  centroAlertas,
  duracionAlerta,
  estadoAlerta,
  varianteTarjetaAlerta,
  historialAlertas,
  mantenimientoDeAlerta,
  sePuedePosponer,
  textoGrupoAlertas,
  textoResumenCentro,
  type AlertaDelCentro,
  type GrupoAlertas,
} from "@/lib/centro-alertas";
import { ahoraSegundos } from "@/lib/cultivos";
import { duracion } from "@/lib/duracion";
import { listarEstaciones } from "@/lib/estaciones";
import { duracionDeposito, ofreceRelleno } from "@/lib/mantenimiento";
import { PARAMETROS_FILTRO_CAJAS, hayFiltroCajas, leerFiltroCajas, pasaFiltroCajas, sinParametros } from "@/lib/filtro-cajas";
import { SUBSECCIONES_ACTIVIDAD, tituloSubseccion } from "@/lib/secciones-web";
import type { OpcionesTabla } from "@/lib/tabla";
import { tareaDeMantenimiento } from "@/lib/tareas";
import { cargarVista } from "@/lib/vista-activa";
import { enlaceCon } from "@/lib/vista";
import { partesLocales, zonaHoraria } from "@/lib/zona-horaria";
import { listarZonas } from "@/lib/zonas";
import { apuntarMantenimiento, marcarVista, marcarVistas, marcarVistasCaja, noAvisarMas, posponer, reanudar } from "./acciones";
import { GRUPOS_ALERTAS_ABIERTOS } from "@/lib/umbrales-cajas";

// Las alertas cambian con cada vuelta del recolector y con la hora (una pospuesta vuelve sola).
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: tituloSubseccion("Actividad", SUBSECCIONES_ACTIVIDAD, "alertas") };

/** Cuántas resueltas lee el historial, de la última hacia atrás. */
const HISTORIAL = 200;

const OPCIONES_HISTORIAL: OpcionesTabla = {
  prefijo: "resueltas",
  ordenInicial: { columna: "resuelta", sentido: "desc" },
  porPagina: 10,
  tamanos: [10, 25, 50],
};

const GRAVEDADES: readonly { valor: GravedadAlerta; texto: string }[] = [
  { valor: "grave", texto: "Grave" },
  { valor: "aviso", texto: "Aviso" },
];

function ChipGravedad({ gravedad }: { gravedad: GravedadAlerta }) {
  return <Chip tono={gravedad === "grave" ? "peligro" : "aviso"}>{gravedad === "grave" ? "Grave" : "Aviso"}</Chip>;
}

/** `AAAA-MM-DD` del día `dias` después de hoy en la zona de la web: los límites del campo de fecha. */
function diaLocal(ahora_s: number, dias: number, zona: string): string {
  const p = partesLocales(ahora_s + dias * 86_400, zona);
  return `${p.anio}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}

/** «Posponer»: tres plazos en un formulario plegado. Cada botón envía su `plazo`; sin JavaScript, igual. */
function Posponer({ alerta, ahora_s, zona, hayCanales }: { alerta: AlertaDelCentro; ahora_s: number; zona: string; hayCanales: boolean }) {
  return (
    <Plegable resumen="Posponer" propsResumen={{ "aria-label": `Posponer la alerta «${tituloAlerta(alerta.titulo)}» de ${alerta.estacion_nombre}` }} data-posponer={alerta.id}>
      <form action={posponer} className="formulario-posponer">
        <input type="hidden" name="id" value={alerta.id} />
        <div className="fila">
          <Boton variante="secundario" tamano="pequeno" name="plazo" value="1h">
            1 hora
          </Boton>
          <Boton variante="secundario" tamano="pequeno" name="plazo" value="manana">
            Hasta mañana
          </Boton>
        </div>
        <div className="fila">
          <label htmlFor={`posponer-fecha-${alerta.id}`}>Hasta el día</label>
          <input
            id={`posponer-fecha-${alerta.id}`}
            type="date"
            name="fecha"
            min={diaLocal(ahora_s, 1, zona)}
            max={diaLocal(ahora_s, POSPONER_MAXIMO_DIAS, zona)}
          />
          <Boton variante="secundario" tamano="pequeno" name="plazo" value="fecha">
            Posponer hasta ese día
          </Boton>
        </div>
        {alerta.gravedad === "grave" && hayCanales ? (
          <CampoCasilla etiqueta="Silenciar también los recordatorios por el canal de aviso (es grave: si no, se sigue recordando)">
            <input type="checkbox" name="silenciar" value="1" />
          </CampoCasilla>
        ) : null}
        <p className="meta">«Hasta mañana» y «hasta el día» vuelven a las {HORA_VUELTA}:00. Si se arregla antes, se resuelve sola.</p>
      </form>
    </Plegable>
  );
}

/** «Apuntarlo» y «Crear tarea» de una alerta de mantenimiento. */
function AccionesMantenimiento({ alerta }: { alerta: AlertaDelCentro }) {
  const tipo = mantenimientoDeAlerta(alerta);
  if (!tipo) return null;
  const tarea = tareaDeMantenimiento(alerta.estacion_id, tipo);
  return (
    <>
      <form action={apuntarMantenimiento}>
        <input type="hidden" name="estacion_id" value={alerta.estacion_id} />
        <input type="hidden" name="tipo" value={tipo} />
        <Boton tamano="pequeno" aria-label={`Apuntarlo: ${tituloAlerta(alerta.titulo)} en ${alerta.estacion_nombre}, hecho hoy`} data-apuntar={alerta.id}>
          Apuntarlo
        </Boton>
        {ofreceRelleno(tipo, tipo === "limpieza_deposito" ? duracionDeposito(alerta.estacion_id) : null) ? (
          <Boton
            variante="secundario"
            tamano="pequeno"
            name="con_relleno"
            value="1"
            aria-label={`Apuntarlo, y también el relleno del depósito, en ${alerta.estacion_nombre}, hechos hoy`}
            data-apuntar-con-relleno={alerta.id}
          >
            Apuntarlo, y rellenado
          </Boton>
        ) : null}
      </form>
      {tarea ? (
        <Link href="/tareas" className="meta" data-tarea-de-alerta={tarea.id}>
          Ya tiene su tarea
        </Link>
      ) : (
        <form action={crearTareaMantenimiento}>
          <input type="hidden" name="estacion_id" value={alerta.estacion_id} />
          <input type="hidden" name="tipo" value={tipo} />
          <Boton variante="secundario" tamano="pequeno" aria-label={`Crear tarea: ${tituloAlerta(alerta.titulo)} en ${alerta.estacion_nombre}`} data-crear-tarea={alerta.id}>
            Crear tarea
          </Boton>
        </form>
      )}
    </>
  );
}

/**
 * «No avisar más de esto en caja1»: calla la regla de la alerta en su caja (src/lib/alertas-calladas.ts).
 * Solo en las reglas que se pueden callar: nunca en una grave ni en las de mantenimiento.
 */
function NoAvisarMas({ alerta }: { alerta: AlertaDelCentro }) {
  if (!esReglaCallable(alerta.regla)) return null;
  return (
    <span data-no-avisar={alerta.id}>
      <BotonConfirmar
        accion={noAvisarMas}
        campos={{ id: alerta.id }}
        etiqueta={`No avisar más de esto en ${alerta.estacion_nombre}`}
        objeto={`(«${tituloAlerta(alerta.titulo)}»)`}
        confirmar="Sí, no avisar más"
        peligro={false}
        aviso={
          <>
            {alerta.estacion_nombre} dejará de avisar de «{nombreReglaCallada(alerta.regla)}»: esta alerta se resuelve sola
            en un momento y no vuelve a saltar en esa caja, aunque siga pasando. En las demás cajas no cambia nada. Se
            vuelve a activar en «Configuración» de la estación, «Alertas de esta caja».
          </>
        }
      />
    </span>
  );
}

interface DatosTarjetas {
  ahora_s: number;
  zona: string;
  hayCanales: boolean;
}

/** Las alertas activas de una caja: un plegable con cuántas son, y dentro sus tarjetas. */
function GrupoDeCaja({ grupo, nombreZona, abierto, ...datos }: { grupo: GrupoAlertas; nombreZona: string | null; abierto: boolean } & DatosTarjetas) {
  return (
    <Plegable
      className="grupo-alertas"
      abierto={abierto}
      data-grupo-alertas={grupo.estacion_id}
      resumen={
        <>
          <h3>{grupo.estacion_nombre}</h3>{" "}
          <span className="meta" data-resumen-grupo>
            {nombreZona ? `${nombreZona} · ` : ""}
            {textoGrupoAlertas(grupo)}
          </span>
        </>
      }
    >
      <div className="pila hueco-4">
        {/* Con una sola sin ver, basta el «Marcar vista» de su tarjeta. */}
        {grupo.nuevas.length > 1 ? (
          <form action={marcarVistasCaja}>
            <input type="hidden" name="estacion_id" value={grupo.estacion_id} />
            {grupo.nuevas.map((a) => (
              <input key={a.id} type="hidden" name="ids" value={a.id} />
            ))}
            <Boton variante="secundario" tamano="pequeno" data-marcar-vistas-caja={grupo.estacion_id}>
              Marcar vistas las de esta caja<span className="solo-lector"> ({grupo.estacion_nombre})</span>
            </Boton>
          </form>
        ) : null}
        <ul className="lista-limpia lista-alertas-centro">
          {grupo.alertas.map((a) => (
            <TarjetaAlerta key={a.id} alerta={a} nivel={4} {...datos} />
          ))}
        </ul>
      </div>
    </Plegable>
  );
}

function TarjetaAlerta({ alerta, ahora_s, zona, hayCanales, nivel = 3 }: { alerta: AlertaDelCentro; nivel?: 3 | 4 } & DatosTarjetas) {
  const estado = estadoAlerta(alerta, ahora_s);
  const pospuesta = estado === "pospuesta";
  const de = `la alerta «${tituloAlerta(alerta.titulo)}» de ${alerta.estacion_nombre}`;
  // El tono de su gravedad (`tarjeta-peligro`, `tarjeta-aviso`); pospuesta, ninguno. `data-tono` lo dice sin la clase.
  const variante = varianteTarjetaAlerta(estado, alerta.gravedad);
  return (
    <Tarjeta
      como="li"
      nivel={nivel}
      className="alerta-centro"
      variante={variante}
      titulo={tituloAlerta(alerta.titulo)}
      junto={
        <>
          <ChipGravedad gravedad={alerta.gravedad} />
          <Chip tono={estado === "activa" ? "info" : "neutro"} data-estado-chip>
            {NOMBRE_ESTADO_ALERTA[estado]}
          </Chip>
        </>
      }
      data-alerta={alerta.id}
      data-regla={alerta.regla}
      data-estado={estado}
      data-tono={variante === "normal" ? undefined : variante}
      pie={
        <div className="fila acciones-alerta">
          {pospuesta ? (
            <form action={reanudar}>
              <input type="hidden" name="id" value={alerta.id} />
              <Boton variante="secundario" tamano="pequeno" aria-label={`Reanudar ${de}`} data-reanudar={alerta.id}>
                Reanudar
              </Boton>
            </form>
          ) : (
            <>
              <AccionesMantenimiento alerta={alerta} />
              {estado === "activa" ? (
                <form action={marcarVista}>
                  <input type="hidden" name="id" value={alerta.id} />
                  <Boton variante="secundario" tamano="pequeno" aria-label={`Marcar vista ${de}`} data-marcar-vista={alerta.id}>
                    Marcar vista
                  </Boton>
                </form>
              ) : null}
              {sePuedePosponer(alerta) ? <Posponer alerta={alerta} ahora_s={ahora_s} zona={zona} hayCanales={hayCanales} /> : null}
            </>
          )}
          <NoAvisarMas alerta={alerta} />
        </div>
      }
    >
      <p className="mensaje-alerta-centro">{detalleAlerta(alerta.titulo, alerta.mensaje)}</p>
      <p className="meta">
        <Link href={`/estaciones/${alerta.estacion_id}`}>{alerta.estacion_nombre}</Link> · desde hace{" "}
        {haceCuanto(alerta.desde, ahora_s * 1000)}
        {pospuesta ? (
          <>
            {" "}
            · pospuesta hasta el <Fecha t={alerta.pospuesta_hasta!} estilo="diaSemanaHora" zona={zona} />
            {alerta.gravedad === "grave" && alerta.silenciada !== 1 && hayCanales ? " (es grave: se sigue recordando por el canal de aviso)" : ""}
          </>
        ) : null}
      </p>
    </Tarjeta>
  );
}

function columnasHistorial(zona: string): ColumnaTabla<AlertaDelCentro>[] {
  return [
    {
      id: "alerta",
      titulo: "Alerta",
      cabeceraDeFila: true,
      orden: (a) => a.titulo,
      texto: (a) => `${tituloAlerta(a.titulo)} ${a.mensaje} ${a.estacion_nombre}`,
      celda: (a) => (
        <>
          {tituloAlerta(a.titulo)}
          <span className="meta mensaje-alerta">{detalleAlerta(a.titulo, a.mensaje)}</span>
        </>
      ),
    },
    {
      id: "caja",
      titulo: "Caja",
      orden: (a) => a.estacion_nombre,
      celda: (a) => <Link href={`/estaciones/${a.estacion_id}`}>{a.estacion_nombre}</Link>,
    },
    {
      id: "gravedad",
      titulo: "Gravedad",
      primero: "desc",
      orden: (a) => (a.gravedad === "grave" ? 1 : 0),
      filtro: { valor: (a) => a.gravedad, opciones: GRAVEDADES, todos: "Todas" },
      celda: (a) => <ChipGravedad gravedad={a.gravedad} />,
    },
    {
      id: "resuelta",
      titulo: "Resuelta",
      primero: "desc",
      orden: (a) => a.resuelta_en,
      celda: (a) => (a.resuelta_en === null ? "?" : <Fecha t={a.resuelta_en} estilo="fechaHora" zona={zona} />),
    },
    {
      id: "duracion",
      titulo: "Duró",
      numerica: true,
      primero: "desc",
      orden: (a) => duracionAlerta(a),
      celda: (a) => {
        const s = duracionAlerta(a);
        return s === null ? "?" : duracion(s);
      },
    },
  ];
}

type Parametros = Record<string, string | string[] | undefined>;

/**
 * Centro de alertas: todas las alertas de todas las cajas en un sitio, con su estado (nueva,
 * vista, pospuesta, resuelta) y lo que se puede hacer con cada una (src/lib/centro-alertas.ts).
 * Arriba las que cuentan, en un grupo plegable por caja y con filtro por caja, zona y texto
 * (src/lib/filtro-cajas.ts; alcanza también a las pospuestas), después las pospuestas y al final el historial de las resueltas con
 * lo que duró cada una. La insignia de la barra lleva aquí.
 */
export default async function Alertas({ searchParams }: { searchParams: Promise<Parametros> }) {
  await cargarVista();
  const parametros = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const centro = centroAlertas(ahora_s);
  const estaciones = listarEstaciones();
  const zonas = listarZonas();
  const filtro = leerFiltroCajas(parametros, estaciones, zonas);
  const filtrado = hayFiltroCajas(filtro);
  const pasa = (a: AlertaDelCentro) => pasaFiltroCajas(filtro, a.estacion_id, [tituloAlerta(a.titulo), a.mensaje, a.estacion_nombre]);
  const pendientes = centro.pendientes.filter(pasa);
  const pospuestas = centro.pospuestas.filter(pasa);
  const cuantas = (vistas: readonly unknown[], todas: readonly unknown[]) => (filtrado ? `${vistas.length} de ${todas.length}` : todas.length);
  const grupos = alertasPorCaja(pendientes);
  const zonaDe = new Map(estaciones.map((e) => [e.id, zonas.find((z) => z.id === e.zona_id)?.nombre ?? null]));
  const resueltas = historialAlertas(HISTORIAL);
  const hayCanales = motorAlertas().canales().length > 0;

  return (
    <>
      <CabeceraSeccion
        titulo="Actividad"
        pestanas={SUBSECCIONES_ACTIVIDAD}
        actual="alertas"
        etiqueta="Subsecciones de Actividad"
        junto={<AutoRefresco segundos={10} datos={ahora_s * 1000} zona={zona} />}
        debajo={
          <p className="resumen-portada" data-resumen-alertas>
            {textoResumenCentro(centro)}.
          </p>
        }
      />

      <Seccion
        id="activas"
        className="centro-alertas"
        titulo={<>Activas ({cuantas(pendientes, centro.pendientes)})</>}
        data-alertas-pendientes={pendientes.length}
        acciones={
          // Marca todas las de la web: con un filtro puesto alcanzaría a las que no se ven.
          centro.nuevas > 0 && !filtrado ? (
            <form action={marcarVistas}>
              <Boton variante="secundario" tamano="pequeno" data-marcar-vistas>
                Marcar todas vistas
              </Boton>
            </form>
          ) : undefined
        }
        ayuda={
          <Ayuda>
            Lo que lleva mal más que su espera, por cajas y lo grave primero. «Marcar vista» solo dice que ya lo sabes:
            la alerta sigue contando. «Posponer» la saca de la insignia de la barra y de «Qué toca ahora» hasta la hora
            que elijas; al llegar vuelve sola, y si lo que la causaba desaparece antes, pasa a resuelta. Posponer aquí
            calla los recordatorios por el canal de aviso de las alertas de gravedad «aviso»; una grave se sigue
            recordando salvo que lo pidas al posponerla. «No avisar más de esto en…» apaga ese aviso solo en esa
            caja, para siempre (las graves no lo llevan): se vuelve a encender en su «Configuración».
          </Ayuda>
        }
      >
        {centro.pendientes.length > 0 || centro.pospuestas.length > 0 ? (
          <BarraFiltroCajas
            ruta="/actividad/alertas"
            parametros={parametros}
            etiqueta="Filtrar las alertas activas"
            idBase="alertas"
            estaciones={estaciones}
            zonas={zonas}
            filtro={filtro}
            ejemplo="humedad, caja 1…"
          />
        ) : null}
        {pendientes.length === 0 && centro.pendientes.length > 0 ? (
          <EstadoVacio
            motivo="filtro"
            accion={
              <BotonEnlace href={enlaceCon("/actividad/alertas", sinParametros(parametros, PARAMETROS_FILTRO_CAJAS))} variante="secundario">
                Quitar los filtros
              </BotonEnlace>
            }
          >
            Ninguna alerta activa pasa el filtro.
          </EstadoVacio>
        ) : centro.pendientes.length === 0 ? (
          <EstadoVacio data-sin-alertas>
            Ninguna alerta activa{centro.pospuestas.length > 0 ? " sin posponer" : ""}: las cajas van bien.
          </EstadoVacio>
        ) : (
          <div className="pila hueco-4">
            {grupos.map((g) => (
              <GrupoDeCaja
                key={g.estacion_id}
                grupo={g}
                nombreZona={zonaDe.get(g.estacion_id) ?? null}
                abierto={g.graves > 0 || grupos.length <= GRUPOS_ALERTAS_ABIERTOS}
                ahora_s={ahora_s}
                zona={zona}
                hayCanales={hayCanales}
              />
            ))}
          </div>
        )}
      </Seccion>

      {pospuestas.length > 0 ? (
        <Seccion
          id="pospuestas"
          className="centro-alertas"
          titulo={<>Pospuestas ({cuantas(pospuestas, centro.pospuestas)})</>}
          data-alertas-pospuestas={pospuestas.length}
        >
          <ul className="lista-limpia lista-alertas-centro">
            {pospuestas.map((a) => (
              <TarjetaAlerta key={a.id} alerta={a} ahora_s={ahora_s} zona={zona} hayCanales={hayCanales} />
            ))}
          </ul>
        </Seccion>
      ) : null}

      <Seccion id="resueltas" className="centro-alertas" titulo="Resueltas">
        <TablaDatos
          titulo="Alertas resueltas de todas las cajas"
          className="alertas-resueltas"
          columnas={columnasHistorial(zona)}
          filas={resueltas}
          clave={(a) => a.id}
          fila={(a) => ({ "data-regla": a.regla, "data-alerta": a.id })}
          url={{ ruta: "/actividad/alertas", parametros, ancla: "resueltas" }}
          opciones={OPCIONES_HISTORIAL}
          buscar="Buscar en las alertas resueltas"
          vacio="Ninguna alerta resuelta todavía."
        />
      </Seccion>
    </>
  );
}
