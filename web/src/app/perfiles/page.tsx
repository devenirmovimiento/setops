import type { Metadata } from "next";
import { AbrirPlegada } from "@/app/componentes/abrir-plegada";
import { Aviso } from "@/app/componentes/aviso";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { CampoCasilla } from "@/app/componentes/campo";
import { textoConsignas } from "@/app/componentes/ciclo-dia-noche";
import { Chip } from "@/app/componentes/chip";
import { EstadoVacio, Seccion } from "@/app/componentes/compartidos";
import Link from "@/app/componentes/enlace";
import { EnlacePanel, PanelDerecho, panelPedido } from "@/app/componentes/panel-derecho";
import { Plegable } from "@/app/componentes/plegable";
import { SeccionPlegable } from "@/app/componentes/seccion-plegable";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { TramosDia } from "@/app/componentes/tramos-dia";
import { Convivencia } from "@/app/componentes/convivencia";
import { proponerConsignas, textosDePropuesta } from "@/lib/companeros";
import { baseDeCaja, companeroDeCultivo, companeroNuevo, companerosPorCaja, convivenciaCon } from "@/lib/companeros-caja";
import { ahoraSegundos } from "@/lib/cultivos";
import { modoDemo } from "@/lib/demo";
import { buscarEstacion, listarEstaciones } from "@/lib/estaciones";
import { textoBrilloLuz } from "@/lib/brillo-luz";
import { CAJAS_SIN_LUZ_APAGADA, NOTA_LUZ_APAGADA, textoHorarioLuz } from "@/lib/horario-luz";
import { catalogoEspecies } from "@/lib/especies-propias";
import { avisosDePerfil } from "@/lib/limites-especie";
import { hayCajaSinLuzApagada } from "@/lib/luz-caja";
import { textoFranjaAgua } from "@/lib/franja-agua";
import { textoLucesPerfil } from "@/lib/luces-perfil";
import { hayLucesDeColores } from "@/lib/luces-instaladas";
import { textoUmbralRiego } from "@/lib/umbral-riego";
import { PERFILES_DELICADAS, PERFILES_VEGETALES, buscarPerfil, idPropioDe, listarPerfiles, nombreDeCopiaPerfil, etiquetaConNoche, textoHora, type Perfil } from "@/lib/perfiles";
import { conTramosDeMas, idDeExtra } from "@/lib/tramos";
import {
  NOMBRE_ARCHIVO_PERFILES,
  RUTA_ARCHIVO_PERFILES,
  TAMANO_MAXIMO_ARCHIVO_PERFILES,
  rutaDescargaPerfiles,
} from "@/lib/perfiles-archivo";
import { enUso, usosDePerfiles, type UsosPerfil } from "@/lib/perfiles-usos";
import { conRutaBase } from "@/lib/ruta-base";
import { anclaReceta } from "@/lib/recetas";
import { SUBSECCIONES_CULTIVOS, TITULO_CULTIVOS, tituloSubseccion } from "@/lib/secciones-web";
import { consignasPuestas, recolector } from "@/lib/recolector";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { leerTipoCultivo } from "@/lib/tipo-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";
import { enlaceCon } from "@/lib/vista";
import { cargarVista } from "@/lib/vista-activa";
import { borrarPerfilDePagina } from "./acciones";
import { PANEL_EXPORTAR_PERFILES, PANEL_IMPORTAR_PERFILES, anclaPerfil } from "./ancla";
import { FormularioPerfil } from "./formulario-perfil";
import { ImportarPerfiles } from "./importar-perfiles";
import { valoresDeFabrica, valoresDePerfil } from "./valores";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "perfiles") };

type Parametros = Record<string, string | string[] | undefined>;

/** El panel derecho con el alta (`?panel=nuevo-perfil`, y `&desde=<id>` para duplicar uno). */
const PANEL_NUEVO = "nuevo-perfil";
/** El panel derecho con la edición de un propio (`?panel=editar-perfil&perfil=<número>`). */
const PANEL_EDITAR = "editar-perfil";
const RUTA = "/perfiles";
const TITULO_DE_PLANTAS = "Predefinidos de plantas";
const TITULO_DE_DELICADAS = "Predefinidos de clima delicado";

const SIN_USOS: UsosPerfil = { recetas: [], cultivos: [] };

/** «De noche desde las 20:00 hasta las 8:00: HR…», o lo que haya si no se usa. */
function Noche({ perfil }: { perfil: Perfil }) {
  const n = perfil.noche;
  if (!n) return <p className="meta">Sin variante de noche: los mismos valores todo el día.</p>;
  const horas = `de noche desde las ${textoHora(n.noche_desde_min)} hasta las ${textoHora(n.dia_desde_min)}`;
  return n.activa ? (
    <>
      <p className="meta" data-con-noche>
        <strong>{etiquetaConNoche(n)}</strong>, {horas}: {textoConsignas(n.consignas)}.
      </p>
      {/* Con tramos de más, el día entero a la vista: qué rige a cada hora y con qué consignas. */}
      {conTramosDeMas(n) ? (
        <TramosDia
          horas={n}
          detalle={(id) => textoConsignas(id === "dia" ? perfil.consignas : id === "noche" ? n.consignas : (n.tramos?.find((t) => idDeExtra(t.desde_min) === id)?.consignas ?? n.consignas))}
        />
      ) : null}
    </>
  ) : (
    <p className="meta" data-noche-desactivada>
      {perfil.propio
        ? "Variante de noche guardada pero desactivada"
        : "Trae una noche prudente, desactivada: se usa duplicándolo y activándola"}{" "}
      ({horas}).
    </p>
  );
}

/** Hasta cuántos usos se enseñan a la vista; con más, la lista va plegada tras su cuenta. */
const USOS_A_LA_VISTA = 4;
/** Hasta cuántos perfiles propios van en una columna al lado de los predefinidos en un monitor ancho. */
const POCOS_PROPIOS = 2;

/** «3 recetas y 1 cultivo en curso». */
function cuentaUsos(usos: UsosPerfil): string {
  const r = usos.recetas.length;
  const c = usos.cultivos.length;
  return [
    r ? `${r} ${r === 1 ? "receta" : "recetas"}` : "",
    c ? `${c} ${c === 1 ? "cultivo en curso" : "cultivos en curso"}` : "",
  ]
    .filter(Boolean)
    .join(" y ");
}

/** En qué recetas y cultivos en curso se usa, con enlaces. */
function Usos({ usos }: { usos: UsosPerfil }) {
  if (!enUso(usos))
    return (
      <p className="meta" data-usos="0">
        No lo usa ninguna receta ni ningún cultivo en curso.
      </p>
    );
  const total = usos.recetas.length + usos.cultivos.length;
  const lista = (
    <ul>
      {usos.recetas.map((r) => (
        <li key={r.id} data-uso-receta={r.nombre}>
          Receta <Link href={`/recetas#${anclaReceta(r.id)}`}>{r.nombre}</Link>
          <span className="meta">
            {" "}
            ({r.fases.length === 1 ? "fase" : "fases"} {r.fases.map((f) => `«${f}»`).join(", ")})
          </span>
        </li>
      ))}
      {usos.cultivos.map((c) => (
        <li key={c.id} data-uso-cultivo={c.nombre}>
          Cultivo <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link>
          <span className="meta">
            {" "}
            (en {c.estacion}
            {c.ahora ? ", fase actual" : ""}
            {c.programado ? ", cambio de fase programado" : ""})
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="usos-perfil" data-usos={total}>
      {total > USOS_A_LA_VISTA ? (
        <Plegable forma="titulo" resumen={`Se usa en ${cuentaUsos(usos)}`}>
          {lista}
        </Plegable>
      ) : (
        <>
          <p className="meta">Se usa en:</p>
          {lista}
        </>
      )}
    </div>
  );
}

function FichaPerfil({ perfil, usos, notaLuzApagada, deColores }: { perfil: Perfil; usos: UsosPerfil; notaLuzApagada: boolean; deColores: boolean }) {
  const id = idPropioDe(perfil.id);
  return (
    <Tarjeta
      como="li"
      id={anclaPerfil(perfil.id)}
      titulo={perfil.nombre}
      nivel={3}
      junto={perfil.noche?.activa ? <Chip tono="neutro">{etiquetaConNoche(perfil.noche)}</Chip> : null}
      data-perfil={perfil.nombre}
      data-propio={perfil.propio ? "" : undefined}
    >
      <p className="meta">
        {perfil.propio ? "Propio" : "Predefinido"}
        {perfil.descripcion ? ` · ${perfil.descripcion}` : ""}
      </p>
      <p data-valores>{textoConsignas(perfil.consignas)}</p>
      {perfil.luz ? (
        <p className="meta" data-con-luz>
          <strong>Con {textoHorarioLuz(perfil.luz)}</strong>
          {perfil.luz === "apagada" && notaLuzApagada ? ` (en ${CAJAS_SIN_LUZ_APAGADA}, ${NOTA_LUZ_APAGADA})` : ""}.
        </p>
      ) : null}
      {perfil.luz_brillo_pct != null ? (
        <p className="meta" data-con-brillo>
          <strong>Con la {textoBrilloLuz(perfil.luz_brillo_pct)}</strong>, en una caja que la regule.
        </p>
      ) : null}
      {perfil.luces && (perfil.propio || deColores) ? (
        <p className="meta" data-con-luces>
          En una caja con luces de esos colores: <strong>{textoLucesPerfil(perfil.luces)}</strong>.
        </p>
      ) : null}
      {perfil.riego_umbral_pct != null ? (
        <p className="meta" data-con-riego>
          <strong>Con {textoUmbralRiego(perfil.riego_umbral_pct)}</strong>, en una caja que riegue por la humedad del suelo.
        </p>
      ) : null}
      {perfil.agua ? (
        <p className="meta" data-con-agua>
          Avisa si se sale de su franja, en una caja con esas sondas: <strong>{textoFranjaAgua(perfil.agua)}</strong>.
        </p>
      ) : null}
      <Noche perfil={perfil} />
      <Usos usos={usos} />
      <div className="fila acciones-perfil">
        {id !== null ? (
          <BotonEnlace
            href={enlaceCon(RUTA, { panel: PANEL_EDITAR, perfil: String(id) })}
            tamano="pequeno"
            scroll={false}
            data-editar-perfil={id}
          >
            Editar
          </BotonEnlace>
        ) : null}
        <BotonEnlace
          href={enlaceCon(RUTA, { panel: PANEL_NUEVO, desde: perfil.id })}
          variante="secundario"
          tamano="pequeno"
          scroll={false}
          data-duplicar-perfil={perfil.id}
          aria-label={`Duplicar el perfil «${perfil.nombre}»`}
        >
          Duplicar
        </BotonEnlace>
        {id !== null ? (
          <BotonEnlace
            nativo
            href={rutaDescargaPerfiles([id])}
            download={NOMBRE_ARCHIVO_PERFILES}
            variante="secundario"
            tamano="pequeno"
            data-exportar-perfil={id}
            aria-label={`Exportar el perfil «${perfil.nombre}» como archivo`}
          >
            Exportar
          </BotonEnlace>
        ) : null}
        {id === null ? null : enUso(usos) ? (
          <span className="meta" data-no-se-borra>
            No se puede borrar mientras lo use una receta o un cultivo en curso.
          </span>
        ) : (
          <BotonConfirmar
            accion={borrarPerfilDePagina}
            campos={{ id }}
            objeto={`el perfil «${perfil.nombre}»`}
            aviso="Se borra el perfil. Las cajas siguen con las consignas que tienen puestas, y los cambios de fase ya hechos con él no cambian. No se puede deshacer."
          />
        )}
      </div>
    </Tarjeta>
  );
}

/**
 * Las consignas propuestas para que convivan los cultivos de una caja (`?convivencia=<caja>`) y, si lo
 * dice la dirección (`rutaPropuesta`, src/lib/companeros-caja.ts), uno más: el cultivo `con` o uno que
 * aún no existe (`con_nombre`, `con_tipo`, `con_especie`, `con_fase`, `con_perfil`). Se calcula al
 * pintar y no se guarda nada. `null` si no hay caja o no comparten.
 */
function propuestaPedida(uno: (k: string) => string | null) {
  const caja = /^\d{1,9}$/.test(uno("convivencia") ?? "") ? buscarEstacion(Number(uno("convivencia"))) : null;
  if (!caja) return null;
  const [ahora_s, zona] = [ahoraSegundos(), zonaHoraria()];
  const dentro = companerosPorCaja(ahora_s, zona).get(caja.id);
  const con = /^\d{1,9}$/.test(uno("con") ?? "") ? Number(uno("con")) : null;
  const especie = uno("con_especie");
  const mas =
    con !== null
      ? dentro?.has(con)
        ? null
        : companeroDeCultivo(con, ahora_s, zona)
      : especie !== null
        ? companeroNuevo(
            { nombre: (uno("con_nombre") ?? "El cultivo nuevo").slice(0, 80), especie, tipo: leerTipoCultivo(uno("con_tipo")) },
            uno("con_fase") ? { nombre: uno("con_fase")!, perfil: uno("con_perfil") ?? "" } : null,
          )
        : null;
  const juntos = convivenciaCon(dentro, mas);
  if (!juntos) return null;
  const base = baseDeCaja(caja.id, ahora_s, consignasPuestas(recolector().vivo(caja.id)));
  const propuesta = proponerConsignas(juntos, base);
  const { nombre, descripcion } = textosDePropuesta(juntos, caja.nombre);
  return { caja, juntos, base, propuesta, nombre, perfil: propuesta.ok ? { ...base, ...propuesta, descripcion } : null };
}

/**
 * Perfiles, una subsección de Cultivos: los juegos de consignas (humedad, CO₂, temperatura,
 * renovación y la variante de noche) que usan las recetas y los cambios de fase. Los propios,
 * primero, con lo que se puede hacer con ellos (editar por su id, duplicar y borrar si nada los
 * usa); después los predefinidos, que solo se duplican. Cada uno dice dónde se usa. El alta y la
 * edición son el panel derecho (`?panel=nuevo-perfil`, `&desde=<id>` para duplicar, y
 * `?panel=editar-perfil&perfil=<número>`), así que todo funciona sin JavaScript. Los propios se
 * llevan a otra instalación en un archivo (src/lib/perfiles-archivo.ts): «Exportar» de cada uno,
 * o el panel `?panel=exportar-perfiles` para elegir varios, e «Importar»
 * (`?panel=importar-perfiles`), que enseña qué pasará con cada uno antes de guardar.
 */
export default async function Perfiles({ searchParams }: { searchParams?: Promise<Parametros> } = {}) {
  await cargarVista();
  const parametros: Parametros = (await searchParams) ?? {};
  const uno = (k: string) => (typeof parametros[k] === "string" ? (parametros[k] as string) : null);
  const perfiles = listarPerfiles();
  const usos = usosDePerfiles();
  const usosDe = (p: Perfil) => usos.get(p.id) ?? SIN_USOS;
  const propios = perfiles.filter((p) => p.propio);
  const predefinidos = perfiles.filter((p) => !p.propio);
  const dePlantas = new Set(PERFILES_VEGETALES.map((p) => p.id));
  const deDelicadas = new Set(PERFILES_DELICADAS.map((p) => p.id));
  const notaLuzApagada = hayCajaSinLuzApagada(listarEstaciones());
  const deColores = hayLucesDeColores();
  const panel = panelPedido(parametros);

  // El panel pedido: alta (en blanco o copia de otro) o edición de un propio.
  const origen = panel === PANEL_NUEVO && uno("desde") ? buscarPerfil(uno("desde")!) : null;
  const convivencia = panel === PANEL_NUEVO && !origen ? propuestaPedida(uno) : null;
  const ocupados = new Set(perfiles.map((p) => p.nombre));
  const editado = panel === PANEL_EDITAR && /^\d+$/.test(uno("perfil") ?? "") ? buscarPerfil(`propio:${uno("perfil")}`) : null;
  const usadoAhora = editado ? usosDe(editado).cultivos.filter((c) => c.ahora) : [];
  // Las especies que lo sugieren en una fase cuyo límite crítico queda dentro de su consigna ± banda.
  const fueraDeLimite = editado ? avisosDePerfil(editado, catalogoEspecies()) : [];

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_CULTIVOS}
        acciones={
          <span className="botones-panel">
            {propios.length > 0 ? (
              <EnlacePanel ruta={RUTA} parametros={{}} panel={PANEL_EXPORTAR_PERFILES}>
                Exportar
              </EnlacePanel>
            ) : null}
            <EnlacePanel ruta={RUTA} parametros={{}} panel={PANEL_IMPORTAR_PERFILES}>
              Importar
            </EnlacePanel>
            <EnlacePanel ruta={RUTA} parametros={{}} panel={PANEL_NUEVO} variante="primario">
              Nuevo perfil
            </EnlacePanel>
          </span>
        }
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="perfiles"
        etiqueta="Subsecciones de Cultivos"
      />

      {/* Con pocos perfiles propios (o ninguno), en un monitor ancho van al lado de los
          predefinidos en vez de dejar su fila casi vacía (estilos/paginas/perfiles.css). */}
      <div className="reparto-perfiles pila" data-pocos-propios={propios.length <= POCOS_PROPIOS ? "" : undefined}>
        <Seccion
          id="propios"
          titulo="Tus perfiles"
          ayuda={
            <p className="ayuda-seccion" data-ayuda-seccion>
              Un perfil es un juego de consignas para una fase del cultivo: humedad, CO₂, temperatura, renovación y, si quieres,
              otras para la noche y un horario de luz. Lo usan las <Link href="/recetas">recetas</Link> en cada fase y se aplica a la caja en cada
              cambio de fase; también se carga a mano desde las consignas de una caja. Los tiempos máximos y la ráfaga y el reposo
              de la niebla no van en un perfil: son de cada caja.
            </p>
          }
        >
          {propios.length === 0 ? (
            <EstadoVacio
              para="Un perfil propio guarda tus ajustes de consignas para usarlos en tus recetas y en cualquier caja."
              accion={
                <EnlacePanel ruta={RUTA} parametros={{}} panel={PANEL_NUEVO} tamano="normal">
                  Crear un perfil
                </EnlacePanel>
              }
            >
              Todavía no tienes ninguno: créalo desde cero, duplica uno predefinido o{" "}
              <Link href={enlaceCon(RUTA, { panel: PANEL_IMPORTAR_PERFILES })} scroll={false}>
                importa los de otra instalación
              </Link>
              .
            </EstadoVacio>
          ) : (
            <ul className="lista-limpia rejilla rejilla-ancha" aria-label="Tus perfiles">
              {propios.map((p) => (
                <FichaPerfil key={p.id} perfil={p} usos={usosDe(p)} notaLuzApagada={notaLuzApagada} deColores={deColores} />
              ))}
            </ul>
          )}
        </Seccion>

        <Seccion
          id="predefinidos"
          titulo="Predefinidos de setas"
          ayuda={
            <p className="ayuda-seccion" data-ayuda-seccion>
              Valores de partida de la bibliografía de cultivo: no se cambian. Para ajustar uno, «Duplicar» y edita la copia. Los de
              fructificación traen una noche prudente desactivada.
            </p>
          }
        >
          <ul className="lista-limpia rejilla rejilla-ancha" aria-label="Perfiles predefinidos de setas">
            {predefinidos
              .filter((p) => !dePlantas.has(p.id) && !deDelicadas.has(p.id))
              .map((p) => (
                <FichaPerfil key={p.id} perfil={p} usos={usosDe(p)} notaLuzApagada={notaLuzApagada} deColores={deColores} />
              ))}
          </ul>
        </Seccion>
      </div>

      {/* En el móvil, plegados: con los de setas, la página se haría interminable. */}
      <AbrirPlegada />
      <SeccionPlegable id="predefinidos-plantas" titulo={TITULO_DE_PLANTAS} resumen={`${dePlantas.size} perfiles`} soloEstrecho>
        <Seccion
          id="predefinidos-plantas"
          titulo={TITULO_DE_PLANTAS}
          ayuda={
            <p className="ayuda-seccion" data-ayuda-seccion>
              <AyudaTermino clave="vpd-plantas" /> De brotes, plantas y propagación: también valores de partida que no se cambian, con su horario de luz. Los de crecimiento traen una noche prudente
              desactivada.
            </p>
          }
        >
          <ul className="lista-limpia rejilla rejilla-ancha" aria-label={TITULO_DE_PLANTAS}>
            {predefinidos
              .filter((p) => dePlantas.has(p.id))
              .map((p) => (
                <FichaPerfil key={p.id} perfil={p} usos={usosDe(p)} notaLuzApagada={notaLuzApagada} deColores={deColores} />
              ))}
          </ul>
        </Seccion>
      </SeccionPlegable>

      <SeccionPlegable id="predefinidos-delicadas" titulo={TITULO_DE_DELICADAS} resumen={`${deDelicadas.size} perfiles`} soloEstrecho>
        <Seccion
          id="predefinidos-delicadas"
          titulo={TITULO_DE_DELICADAS}
          ayuda={
            <p className="ayuda-seccion" data-ayuda-seccion>
              De orquídeas, carnívoras, un helecho, cactus de semilla, planta que sale del frasco y Cordyceps: cada cifra, con su fuente en la ficha de la
              especie. La noche es la de la fuente y viene activada; lo que no tiene cifra no se regula. La caja no enfría: una noche fresca pide una
              habitación que la dé o un aparato de frío.
            </p>
          }
        >
          <ul className="lista-limpia rejilla rejilla-ancha" aria-label={TITULO_DE_DELICADAS}>
            {predefinidos
              .filter((p) => deDelicadas.has(p.id))
              .map((p) => (
                <FichaPerfil key={p.id} perfil={p} usos={usosDe(p)} notaLuzApagada={notaLuzApagada} deColores={deColores} />
              ))}
          </ul>
        </Seccion>
      </SeccionPlegable>

      {panel === PANEL_NUEVO ? (
        <PanelDerecho
          id={PANEL_NUEVO}
          titulo={origen ? `Duplicar «${origen.nombre}»` : convivencia?.perfil ? `Consignas para convivir en «${convivencia.caja.nombre}»` : "Nuevo perfil"}
          subtitulo={origen ? "Una copia propia que puedes cambiar" : convivencia?.perfil ? "Una propuesta para revisar: aún no se ha guardado" : "Arranca con los valores de fábrica de la estación"}
          ruta={RUTA}
          parametros={parametros}
        >
          {convivencia ? (
            <Aviso tono={convivencia.perfil ? "info" : "aviso"} titulo={convivencia.perfil ? "Dentro de lo que aguantan todos" : "Sin propuesta"} data-propuesta-convivencia={convivencia.perfil ? "si" : "no"}>
              <Convivencia c={convivencia.juntos} />
              {convivencia.propuesta.ok ? (
                <p>
                  Los campos de abajo parten de {convivencia.base.origen}, con la temperatura, la humedad y el CO₂ llevados a
                  donde coinciden. Al guardar se crea un perfil propio y <strong>la caja no cambia</strong>: para ponerlo, cárgalo y
                  aplícalo en <Link href={rutaSeccion(convivencia.caja.id, "consignas")}>las consignas de la caja</Link>. El siguiente
                  cambio de fase del que manda volverá a poner el perfil de su receta.
                </p>
              ) : (
                <p>{convivencia.propuesta.motivo} El formulario trae los valores de fábrica.</p>
              )}
            </Aviso>
          ) : null}
          <FormularioPerfil
            key={convivencia ? `convivencia-${convivencia.caja.id}` : (origen?.id ?? "nuevo")}
            notaLuzApagada={notaLuzApagada}
            inicial={
              origen
                ? valoresDePerfil(
                    origen,
                    nombreDeCopiaPerfil(
                      origen.nombre,
                      perfiles.map((p) => p.nombre),
                    ),
                  )
                : convivencia?.perfil
                  ? valoresDePerfil(convivencia.perfil, ocupados.has(convivencia.nombre) ? nombreDeCopiaPerfil(convivencia.nombre, [...ocupados]) : convivencia.nombre)
                  : valoresDeFabrica()
            }
          />
        </PanelDerecho>
      ) : null}
      {panel === PANEL_EXPORTAR_PERFILES ? (
        <PanelDerecho
          id={PANEL_EXPORTAR_PERFILES}
          titulo="Exportar perfiles"
          subtitulo="Un archivo para llevarlos a otra instalación"
          ruta={RUTA}
          parametros={parametros}
        >
          {propios.length === 0 ? (
            <EstadoVacio para="Solo se exportan los perfiles propios: los predefinidos ya están en todas las instalaciones.">
              Todavía no tienes ningún perfil propio que exportar.
            </EstadoVacio>
          ) : (
            <form method="get" action={conRutaBase(RUTA_ARCHIVO_PERFILES)} className="pila" data-exportar-perfiles>
              <input type="hidden" name="marcados" value="1" />
              <p className="meta">
                Descarga un {NOMBRE_ARCHIVO_PERFILES} con los perfiles marcados (nombre, descripción, consignas, variante de
                noche y horario de luz). En la otra instalación se trae con «Importar» de esta misma página; llévalo antes de importar una receta
                que use alguno. Los predefinidos no van: ya están en todas.
              </p>
              {uno("ninguno") ? (
                <Aviso tono="peligro" como="p" data-ninguno-marcado>
                  Marca al menos un perfil para exportar.
                </Aviso>
              ) : null}
              <fieldset className="perfiles-a-exportar">
                <legend>Perfiles que van en el archivo</legend>
                {propios.map((p) => (
                  <CampoCasilla key={p.id} etiqueta={p.nombre} ayuda={textoConsignas(p.consignas)}>
                    <input type="checkbox" name="perfil" value={idPropioDe(p.id)!} defaultChecked={!uno("ninguno")} />
                  </CampoCasilla>
                ))}
              </fieldset>
              <div className="fila">
                <Boton type="submit">Descargar {NOMBRE_ARCHIVO_PERFILES}</Boton>
                <BotonEnlace nativo href={rutaDescargaPerfiles()} download={NOMBRE_ARCHIVO_PERFILES} variante="secundario" data-exportar-todos>
                  Descargar todos
                </BotonEnlace>
              </div>
            </form>
          )}
        </PanelDerecho>
      ) : null}
      {panel === PANEL_IMPORTAR_PERFILES ? (
        <PanelDerecho
          id={PANEL_IMPORTAR_PERFILES}
          titulo="Importar perfiles"
          subtitulo="Desde el archivo que da «Exportar»"
          ruta={RUTA}
          parametros={parametros}
        >
          <ImportarPerfiles maximoBytes={TAMANO_MAXIMO_ARCHIVO_PERFILES} demo={modoDemo()} />
        </PanelDerecho>
      ) : null}
      {panel === PANEL_EDITAR ? (
        <PanelDerecho
          id={PANEL_EDITAR}
          titulo={editado ? `Editar «${editado.nombre}»` : "Editar un perfil"}
          ruta={RUTA}
          parametros={parametros}
        >
          {editado ? (
            <>
              {usadoAhora.length > 0 ? (
                <Aviso tono="info" como="p" data-aviso-uso-actual>
                  Lo tiene en su fase actual {usadoAhora.map((c) => `«${c.nombre}» (${c.estacion})`).join(", ")}. Al guardar, la
                  caja no cambia todavía: recibe los valores nuevos en su siguiente cambio de fase o, si el perfil tiene noche, en
                  el siguiente cambio de día a noche (el horario de luz, solo en un cambio de fase). Para ponerlos ya, cárgalo y aplícalo desde las consignas de la caja.
                </Aviso>
              ) : null}
              {fueraDeLimite.length > 0 ? (
                <Aviso tono="aviso" titulo="Sale del límite crítico de una especie" data-aviso-limite-especie>
                  <p>
                    Tal como está guardado, este perfil deja pasar del límite crítico de una especie que lo sugiere. Puedes
                    guardarlo igual: es un aviso, y ni la caja ni el perfil cambian por él.
                  </p>
                  <ul>
                    {fueraDeLimite.map((a) => (
                      <li key={a.texto}>{a.texto}</li>
                    ))}
                  </ul>
                </Aviso>
              ) : null}
              <FormularioPerfil id={idPropioDe(editado.id)!} inicial={valoresDePerfil(editado, editado.nombre)} notaLuzApagada={notaLuzApagada} />
            </>
          ) : (
            <EstadoVacio para="Solo se editan los perfiles propios.">
              Ese perfil no existe o es predefinido: los predefinidos no se cambian, se duplican.{" "}
              <Link href={RUTA}>Volver a los perfiles</Link>
            </EstadoVacio>
          )}
        </PanelDerecho>
      ) : null}
    </>
  );
}
