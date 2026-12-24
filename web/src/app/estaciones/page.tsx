import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { BotonEnlace } from "@/app/componentes/boton";
import { alertasPendientes } from "@/lib/alertas";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import { listarEstaciones } from "@/lib/estaciones";
import { cultivosEnCurso } from "@/lib/cultivos";
import { historicoEnCache } from "@/lib/historico";
import { resumenPortada } from "@/lib/portada";
import { recolector } from "@/lib/recolector";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "../componentes/auto-refresco";
import { FormularioAlta } from "../componentes/formulario-alta";
import { TarjetaPortada } from "../componentes/tarjeta-portada";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Ayuda, Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { ComparacionCajas } from "@/app/componentes/comparar-cajas";
import { ANCLA_COMPARAR_CAJAS, MAXIMO_CAJAS, PARAMETRO_CAJAS, elegirCajas } from "@/lib/comparar-cajas";
import { cargarVista } from "@/lib/vista-activa";
import { SelectorZona } from "@/app/componentes/selector-zona";
import { filtrarPorZona, hrefConZona, leerFiltroZona, listarZonas, opcionesZona, PARAMETRO_ZONA, valorFiltroZona } from "@/lib/zonas";

// Lee la base de datos y el estado de las estaciones en cada visita: nada se genera al
// compilar. El estado viene del recolector (src/lib/recolector.ts), no de las estaciones.
export const dynamic = "force-dynamic";

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

export const metadata: Metadata = { title: "Estaciones" };

/** Todas las estaciones, una tarjeta por cada una: cómo está ahora cada caja. */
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
  const r = recolector();
  const lecturas = await Promise.all(
    estaciones.map(async (estacion) => {
      const instantanea = await r.instantanea(estacion);
      // Las 24 h salen de la caché del histórico (se recalculan como mucho una vez por
      // minuto, no en cada refresco de 5 s) y solo si hay algo que dibujar junto.
      const historico =
        instantanea.conexion === "conectada" && instantanea.vivo.estado ? historicoEnCache(estacion.id, "24h") : null;
      // Primero el que manda en la caja; los demás la comparten.
      const [cultivo = null, ...otrosCultivos] = cultivosEnCurso(estacion.id);
      return { estacion, ...instantanea, historico, cultivo, otrosCultivos };
    }),
  );
  const alertas = alertasPendientes();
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
  const cajas = eleccion.ids.flatMap((id) => {
    const l = lecturas.find((x) => x.estacion.id === id);
    // La última hora sale de la misma caché de 24 h (como «Ahora» de la estación).
    return l ? [{ estacion: l.estacion, conexion: l.conexion, vivo: l.vivo, historico: historicoEnCache(id, "24h", hasta_s, zona) }] : [];
  });
  const pocas = lecturas.length <= MAXIMO_CAJAS;
  const comparacion =
    cajas.length > 0 ? (
      <Seccion
        id={ANCLA_COMPARAR_CAJAS}
        titulo="Comparar cajas"
        ayuda={
          <Ayuda>
            {pocas ? "Con" : "Lado a lado y con"} las mismas escalas: una misma cifra cae en el mismo sitio de la franja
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
          columnas={!pocas}
        />
      </Seccion>
    ) : null;
  // Las alertas del resumen, las de las cajas que se ven.
  const alertasVistas = filtro.tipo === "todas" ? alertas : alertas.filter((a) => estaciones.some((e) => e.id === a.estacion_id));
  // El selector conserva las cajas elegidas para comparar solo si siguen a la vista: al cambiar
  // de zona se vuelve a las primeras de esa zona.
  const selector = <SelectorZona ruta={hrefConZona("/estaciones", null)} opciones={opcionesZona(todas, zonas)} filtro={filtro} />;
  const resumen = resumenPortada({
    estaciones: lecturas.length,
    conectadas: lecturas.filter((l) => l.conexion === "conectada").length,
    alertas: alertasVistas.length,
    cultivos: lecturas.reduce((n, l) => n + (l.cultivo ? 1 + l.otrosCultivos.length : 0), 0),
    fueraDeServicio: lecturas.filter((l) => fueraDeServicio(l.vivo.estado)).length,
  });

  return (
    <>
      <CabeceraSeccion titulo="Estaciones" junto={<AutoRefresco segundos={5} datos={datos} zona={zona} />} />
      <Seccion id="estaciones" titulo="Las estaciones" tituloSoloLector>
        {selector}
        {lecturas.length > 0 ? (
          <p className="resumen-portada" data-resumen>
            {resumen}
          </p>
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
        ) : (
          <ul className="lista-limpia rejilla rejilla-ancha rejilla-cajas" data-rejilla-cajas>
            {lecturas.map((l) => (
              <TarjetaPortada
                key={l.estacion.id}
                estacion={l.estacion}
                conexion={l.conexion}
                vivo={l.vivo}
                avisos={l.avisos}
                alertas={alertas.filter((a) => a.estacion_id === l.estacion.id)}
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

      {todas.length === 0 ? (
        <Seccion id="alta" titulo="Añadir una estación">
          <FormularioAlta />
        </Seccion>
      ) : null}
    </>
  );
}
