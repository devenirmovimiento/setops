import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { BotonEnlace } from "@/app/componentes/boton";
import { alertasPendientes, alertasPorCaja } from "@/lib/alertas";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import { listarEstaciones } from "@/lib/estaciones";
import { cultivosEnCursoPorCaja } from "@/lib/cultivos";
import { historicoEnCache, historicos24hEnCache, ultimasLecturasGuardadas } from "@/lib/historico";
import { resumenPortada } from "@/lib/portada";
import { recolector } from "@/lib/recolector";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AbrirPlegada } from "../componentes/abrir-plegada";
import { SeccionPlegable } from "../componentes/seccion-plegable";
import { AutoRefresco } from "../componentes/auto-refresco";
import { FormularioAlta } from "../componentes/formulario-alta";
import { TarjetaPortada } from "../componentes/tarjeta-portada";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Ayuda, Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { ComparacionCajas } from "@/app/componentes/comparar-cajas";
import { ANCLA_COMPARAR_CAJAS, MAXIMO_CAJAS, PARAMETRO_CAJAS, elegirCajas } from "@/lib/comparar-cajas";
import { cargarVista } from "@/lib/vista-activa";
import { SelectorZona } from "@/app/componentes/selector-zona";
import { filtrarPorZona, leerFiltroZona, listarZonas, opcionesZona, NOMBRE_SIN_ZONA, PARAMETRO_ZONA, valorFiltroZona } from "@/lib/zonas";
import { MenuLote } from "@/app/componentes/menu-lote";
import { cookies } from "next/headers";
import { cajaQueToca, estadoGeneral } from "@/lib/estado-general";
import { DURACION_DENSIDAD_S, estadoResumen } from "@/lib/inicio";
import { COOKIE_FORMA, PARAMETRO_FORMA, leerForma } from "@/lib/lista-estaciones";
import { colaQueToca } from "@/lib/que-toca";
import { clavesTabla } from "@/lib/tabla";
import { enlaceCon } from "@/lib/vista";
import { RecordarDensidad } from "@/app/componentes/recordar-densidad";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";
import { TablaEstaciones, type FilaEstacion } from "@/app/componentes/tabla-estaciones";
import { segundosDeLecturas } from "@/lib/refresco";

// Lee la base de datos y el estado de las estaciones en cada visita: nada se genera al
// compilar. El estado viene del recolector (src/lib/recolector.ts), no de las estaciones.
export const dynamic = "force-dynamic";

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

export const metadata: Metadata = { title: "Estaciones" };

/** Todas las estaciones, en tarjetas o en tabla (src/lib/lista-estaciones.ts): cómo está ahora cada caja. */
export default async function Estaciones({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  // El filtro común `?zona=<id>` (src/lib/zonas.ts): sin zonas creadas no hay filtro ni selector
  // y la página es la de siempre. Lo que no es de la zona elegida ni se sondea ni se pinta.
  const todas = listarEstaciones();
  const zonas = listarZonas();
  const filtro = leerFiltroZona(parametros[PARAMETRO_ZONA], zonas);
  const estaciones = filtrarPorZona(todas, filtro);
  const { forma, elegida } = leerForma(parametros[PARAMETRO_FORMA], (await cookies()).get(COOKIE_FORMA)?.value, todas.length);
  const enTabla = forma === "tabla";
  const r = recolector();
  const enCurso = cultivosEnCursoPorCaja();
  const instantaneas = await Promise.all(estaciones.map(async (estacion) => ({ estacion, ...(await r.instantanea(estacion)) })));
  // Las 24 h salen de la caché del histórico (se recalculan como mucho una vez por minuto, no en
  // cada refresco de 5 s) y solo si hay algo que dibujar junto: la tabla no lleva minigráficas.
  const historicos = historicos24hEnCache(
    enTabla ? [] : instantaneas.filter((i) => i.conexion === "conectada" && i.vivo.estado).map((i) => i.estacion.id),
  );
  const lecturas = instantaneas.map((i) => {
    // Primero el que manda en la caja; los demás la comparten.
    const [cultivo = null, ...otrosCultivos] = enCurso.get(i.estacion.id) ?? [];
    return { ...i, historico: historicos.get(i.estacion.id) ?? null, cultivo, otrosCultivos };
  });
  const alertas = alertasPendientes();
  const porCaja = alertasPorCaja(alertas);
  const zona = zonaHoraria();
  const datos = horaDeLosDatos(lecturas);
  const hasta_s = Math.floor(datos / 1000);
  // Comparar cajas: de dos a cuatro lado a lado, detrás de la lista. Con pocas (hasta cuatro) van
  // todas y, como cada una ya tiene su tarjeta encima, sin repetir su columna: solo la fila
  // compacta de franjas y las gráficas. Con más, se eligen y cada una lleva su columna.
  const eleccion = elegirCajas(
    parametros[PARAMETRO_CAJAS],
    lecturas.map((l) => l.estacion.id),
  );
  // En tabla se elige con sus casillas: la comparación sale cuando se pide, sin las suyas.
  const cajas = (enTabla && parametros[PARAMETRO_CAJAS] === undefined ? [] : eleccion.ids).flatMap((id) => {
    const l = lecturas.find((x) => x.estacion.id === id);
    // La última hora sale de la misma caché de 24 h (como «Ahora» de la estación).
    return l ? [{ estacion: l.estacion, conexion: l.conexion, vivo: l.vivo, historico: historicoEnCache(id, "24h", hasta_s, zona) }] : [];
  });
  const pocas = lecturas.length <= MAXIMO_CAJAS;
  // En pantallas estrechas va plegada (sus gráficas miden más que todas las tarjetas), salvo que
  // se haya pedido comparar unas cajas.
  const comparacion =
    cajas.length > 0 ? (
      <SeccionPlegable id={ANCLA_COMPARAR_CAJAS} titulo="Comparar cajas" soloEstrecho abierta={parametros[PARAMETRO_CAJAS] !== undefined}>
        <Seccion
          id={ANCLA_COMPARAR_CAJAS}
          titulo="Comparar cajas"
          ayuda={
            <Ayuda>
              {pocas && !enTabla ? "Con" : "Lado a lado y con"} las mismas escalas: una misma cifra cae en el mismo sitio de la franja
              en todas. Debajo, la última hora de cada magnitud, una línea por caja.
            </Ayuda>
          }
        >
          <ComparacionCajas
            cajas={cajas}
            todas={lecturas.map((l) => l.estacion)}
            eleccion={eleccion}
            filtroZona={valorFiltroZona(filtro)}
            hasta_s={hasta_s}
            zona={zona}
            columnas={enTabla || !pocas}
            elegir={!enTabla}
          />
        </Seccion>
      </SeccionPlegable>
    ) : null;
  // Las alertas del resumen, las de las cajas que se ven.
  const alertasVistas = filtro.tipo === "todas" ? alertas : alertas.filter((a) => estaciones.some((e) => e.id === a.estacion_id));
  // El selector conserva cómo está la tabla (menos la página), pero no las cajas elegidas para
  // comparar: al cambiar de zona se vuelve a las primeras de esa zona.
  const sinElegir = { ...parametros, [PARAMETRO_CAJAS]: undefined, [clavesTabla().pagina]: undefined };
  const selector = <SelectorZona ruta={enlaceCon("/estaciones", sinElegir)} opciones={opcionesZona(todas, zonas)} filtro={filtro} />;
  // A las tarjetas solo les sirve la zona: lo de la tabla no se arrastra a su dirección.
  const conmutador =
    todas.length > 1 ? (
      <SelectorSegmentado
        etiqueta="Cómo se ven las estaciones"
        actual={forma}
        desplazar={false}
        data-conmutador-forma={forma}
        opciones={(["tarjetas", "tabla"] as const).map((f) => ({
          id: f,
          texto: f === "tarjetas" ? "Tarjetas" : "Tabla",
          href: enlaceCon("/estaciones", { [PARAMETRO_ZONA]: valorFiltroZona(filtro), [PARAMETRO_FORMA]: f }),
        }))}
      />
    ) : null;
  // De las que no han respondido desde que arrancó la web, la última que quedó guardada.
  const guardadas = enTabla ? ultimasLecturasGuardadas(lecturas.filter((l) => l.vivo.ultimaRespuesta === null).map((l) => l.estacion.id)) : null;
  const fila = (l: (typeof lecturas)[number]): FilaEstacion => {
    const suyas = porCaja.get(l.estacion.id) ?? [];
    const { id, nombre } = l.estacion;
    const estado = l.vivo.estado;
    // El mismo estado general que en la tarjeta y en el inicio (src/lib/estado-general.ts).
    const cola = colaQueToca({ cajas: [cajaQueToca({ id, nombre, conexion: l.conexion, estado, alertas: suyas, avisos: l.avisos })], tareas: [], inicioHoy_s: 0 });
    const general = estadoGeneral({ id, conexion: l.conexion, estado, cola });
    const suZona = zonas.findIndex((z) => z.id === l.estacion.zona_id);
    const cultivos = l.cultivo ? [l.cultivo, ...l.otrosCultivos] : [];
    return {
      id,
      nombre,
      zona: zonas[suZona]?.nombre ?? null,
      ordenZona: suZona < 0 ? null : suZona,
      conexion: l.conexion,
      general,
      resumen: estadoResumen(general, l.conexion),
      estado,
      consignas: l.vivo.consignas,
      cultivos: cultivos.map((c) => ({ id: c.id, nombre: c.nombre, fase: null, dia: null })),
      alertas: suyas.length,
      firmware: l.estacion.version_firmware,
      ultimaLectura: l.vivo.ultimaRespuesta !== null ? Math.floor(l.vivo.ultimaRespuesta / 1000) : (guardadas?.get(id) ?? null),
    };
  };
  const resumen = resumenPortada({
    estaciones: lecturas.length,
    conectadas: lecturas.filter((l) => l.conexion === "conectada").length,
    alertas: alertasVistas.length,
    cultivos: lecturas.reduce((n, l) => n + (l.cultivo ? 1 + l.otrosCultivos.length : 0), 0),
    fueraDeServicio: lecturas.filter((l) => fueraDeServicio(l.vivo.estado)).length,
  });

  return (
    <>
      <CabeceraSeccion
        titulo="Estaciones"
        junto={<AutoRefresco segundos={5} segundosLecturas={segundosDeLecturas(estaciones.length, 5)} datos={datos} zona={zona} />}
        acciones={
          todas.length > 0 ? (
            <BotonEnlace href="/sistema#estaciones" variante="secundario" data-anadir-estacion>
              Añadir una estación
            </BotonEnlace>
          ) : null
        }
      />
      <Seccion id="estaciones" titulo="Las estaciones" tituloSoloLector>
        {elegida ? <RecordarDensidad densidad={forma} cookie={COOKIE_FORMA} duracion_s={DURACION_DENSIDAD_S} /> : null}
        {selector}
        {lecturas.length > 0 ? (
          <div className="barra-estaciones">
            <p className="resumen-portada" data-resumen>
              {resumen}
            </p>
            {filtro.tipo !== "todas" ? (
              <MenuLote nombre={filtro.tipo === "zona" ? filtro.zona.nombre : NOMBRE_SIN_ZONA} ids={estaciones.map((e) => e.id)} />
            ) : null}
            {conmutador}
          </div>
        ) : null}
        {lecturas.length === 0 && todas.length > 0 ? (
          <EstadoVacio data-sin-cajas-en-zona accion={<BotonEnlace href="/estaciones">Ver todas las cajas</BotonEnlace>}>
            {filtro.tipo === "zona" ? `No hay ninguna caja en «${filtro.zona.nombre}».` : "Todas las cajas tienen zona."} La zona de cada
            caja se elige en <Link href="/sistema#zonas">Sistema › Estaciones</Link>.
          </EstadoVacio>
        ) : lecturas.length === 0 ? (
          <EstadoVacio
            data-sin-estaciones
            para="Aquí se ve cómo está cada caja ahora: sus medidas frente a sus consignas, sus actuadores y sus alertas."
            accion={
              <BotonEnlace href="#direccion" nativo>
                Dar de alta una estación
              </BotonEnlace>
            }
          >
            Todavía no hay estaciones. Se dan de alta solas cuando se anuncian por mDNS en la red; si no, escribe abajo su
            IP o su nombre <code>setops-&lt;nombre&gt;.local</code>. Luego, las altas, las alertas y la copia de seguridad
            están en <Link href="/sistema">Sistema</Link>.
          </EstadoVacio>
        ) : enTabla ? (
          <TablaEstaciones
            filas={lecturas.map(fila)}
            todas={todas.map((e) => e.id)}
            elegidas={eleccion.porDefecto ? [] : eleccion.ids}
            conZonas={zonas.length > 0}
            ruta="/estaciones"
            parametros={parametros}
            ahora_s={hasta_s}
            zonaHoraria={zona}
          />
        ) : (
          <ul className="lista-limpia rejilla rejilla-ancha rejilla-cajas" data-rejilla-cajas>
            {lecturas.map((l) => (
              <TarjetaPortada
                key={l.estacion.id}
                estacion={l.estacion}
                conexion={l.conexion}
                vivo={l.vivo}
                avisos={l.avisos}
                alertas={porCaja.get(l.estacion.id) ?? []}
                ahora={l.ahora}
                historico={l.historico}
                cultivo={l.cultivo}
                otrosCultivos={l.otrosCultivos}
                zona={zona}
                vista="diario"
              />
            ))}
          </ul>
        )}
        {lecturas.length > 0 ? (
          <p className="meta" data-mas-en-estacion>
            La dirección, la MAC, el firmware, el punto de rocío, el VPD y el diagnóstico de cada caja están en su
            «Diagnóstico»; su histórico y el CSV, en «Histórico».
          </p>
        ) : null}
      </Seccion>

      {comparacion}
      {comparacion ? <AbrirPlegada /> : null}

      {todas.length === 0 ? (
        <Seccion id="alta" titulo="Añadir una estación">
          <FormularioAlta />
        </Seccion>
      ) : null}
    </>
  );
}
