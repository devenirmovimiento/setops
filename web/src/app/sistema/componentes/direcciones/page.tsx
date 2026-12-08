import type { Metadata } from "next";
import { SUBSECCIONES_SISTEMA } from "@/lib/secciones-web";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Ayuda, Seccion } from "@/app/componentes/compartidos";
import Link from "@/app/componentes/enlace";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { EstadoConexion } from "@/app/componentes/avisos";
import { Grafica } from "@/app/componentes/grafica";
import { SeccionConsignas } from "@/app/componentes/seccion-consignas";
import { TablaDatos } from "@/app/componentes/tabla";
import { ListaTareas } from "@/app/componentes/tareas";
import { LineaDeVidaCultivo } from "@/app/componentes/linea-de-vida";
import { cargarVista } from "@/lib/vista-activa";
import { DIRECCIONES, cssDirecciones, leerDireccion } from "@/lib/direcciones";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import { AHORA_S, CUBO_S, DIA_S, PUNTOS, RUTA_CATALOGO, ZONA } from "../datos";
import { CONSIGNAS, ESTADO, HISTORICO } from "../piezas/estado-estacion";
import { ESTACION, CONSIGNAS as CONSIGNAS_FORMULARIO } from "../piezas/seccion-consignas";
import { COLUMNAS_LOTES, LOTES } from "../piezas/tabla-datos";
import { TAREAS } from "../piezas/tareas";
import { VIDA } from "../piezas/linea-de-vida";
import { AplicarDireccion } from "./aplicar-direccion";
import { CuadroDeMandos } from "./cuadro-mandos";

export const metadata: Metadata = { title: "Direcciones visuales · Catálogo de componentes" };

const RUTA_DIRECCIONES = `${RUTA_CATALOGO}/direcciones`;

type Parametros = Record<string, string | string[] | undefined>;

/**
 * Direcciones visuales (roadmap de la interfaz, paso 2.1): las tres identidades de prueba de
 * src/lib/direcciones.ts aplicadas a la maqueta de un cuadro de mandos y a seis pantallas de
 * muestra hechas con los componentes de verdad. `?direccion=<id>` elige una; sin él, la web
 * tal cual, para comparar. La dirección se aplica con `data-direccion` en <html> (lo pone
 * `AplicarDireccion` y lo quita al salir) y en el contenedor de la muestra, así que el resto de
 * la web no cambia. Capturas y comparación en docs/interfaz/direcciones/.
 */
export default async function Direcciones({ searchParams }: { searchParams: Promise<Parametros> }) {
  await cargarVista();
  const parametros = await searchParams;
  const id = leerDireccion(parametros.direccion);
  const direccion = DIRECCIONES.find((d) => d.id === id) ?? null;

  return (
    <>
      {/* Los tokens de las tres direcciones: solo valen bajo su `data-direccion`. */}
      <style>{cssDirecciones()}</style>
      <AplicarDireccion direccion={id} />

      <CabeceraSeccion
        titulo="Direcciones visuales"
        pestanas={SUBSECCIONES_SISTEMA}
        actual="componentes"
        etiqueta="Subsecciones de Sistema"
      />

      <section className="direcciones-eleccion" aria-labelledby="direcciones-eleccion">
        <h2 id="direcciones-eleccion" className="solo-lector">
          Elegir una dirección
        </h2>
        <p className="ayuda-seccion" data-ayuda-seccion>
          Tres identidades posibles para la web, para elegir una. Cada una cambia solo los tokens (letra, colores en claro
          y en oscuro, escala, radios, sombras y densidad); las pantallas de abajo son los componentes de siempre. El
          tema claro u oscuro se cambia como en el resto de la web. <Link href={RUTA_CATALOGO}>← Todo el catálogo</Link>
        </p>
        <nav className="rangos direcciones-selector" aria-label="Dirección visual">
          <Link href={RUTA_DIRECCIONES} aria-current={id === null ? "page" : undefined} scroll={false}>
            La de hoy
          </Link>
          {DIRECCIONES.map((d) => (
            <Link key={d.id} href={`${RUTA_DIRECCIONES}?direccion=${d.id}`} aria-current={id === d.id ? "page" : undefined} scroll={false}>
              {d.nombre}
            </Link>
          ))}
        </nav>
      </section>

      <div className="muestra-direccion" data-muestra="direccion" data-direccion={id ?? undefined}>
        <section className="direccion-ficha" aria-labelledby="direccion-ficha-titulo">
          <h2 id="direccion-ficha-titulo">{direccion?.nombre ?? "La de hoy"}</h2>
          <p className="direccion-lema">
            {direccion?.lema ?? "Letra del sistema, crema, tinta parda y un musgo que hace de todo: el punto de partida."}
          </p>
          {direccion ? (
            <p className="meta">
              Letra:{" "}
              {direccion.fuentes.map((f, i) => (
                <span key={f.familia}>
                  {i > 0 ? " y " : ""}
                  {f.nombre} (<a href={`/${f.licencia.archivo}`}>{f.licencia.nombre}</a>)
                </span>
              ))}
              , servidas desde la propia web.
            </p>
          ) : null}
        </section>

        <Seccion
          id="cuadro-de-mandos"
          clave={false}
          titulo="Maqueta: el panel de inicio como cuadro de mandos"
          ayuda={<Ayuda>Estática y con datos fijos: para juzgar el carácter, no el panel de verdad.</Ayuda>}
        >
          <CuadroDeMandos />
        </Seccion>

        <Seccion id="muestra-inicio" clave={false} titulo="Panel de inicio">
          <div className="muestra-inicio">
            <div inert>
              <ListaTareas tareas={TAREAS.slice(0, 3)} ahora_s={AHORA_S} zona={ZONA} compacta />
            </div>
            <div className="tarjeta">
              <div className="tarjeta-cabecera">
                <h3>caja1</h3>
                <EstadoConexion conexion="conectada" />
              </div>
              <TarjetaEstado estado={ESTADO} consignas={CONSIGNAS} historico={HISTORICO} vista="diario" />
            </div>
          </div>
        </Seccion>

        <Seccion id="muestra-ahora" clave={false} titulo="«Ahora» de una estación">
          <div className="tarjeta">
            <div className="tarjeta-cabecera">
              <h3>caja1 · ahora</h3>
              <EstadoConexion conexion="conectada" />
            </div>
            <TarjetaEstado estado={ESTADO} consignas={CONSIGNAS} vista="profundo" />
          </div>
        </Seccion>

        <Seccion id="muestra-cultivo" clave={false} titulo="Resumen de un cultivo">
          <div className="tarjeta muestra-cultivo">
            <p className="meta">Gírgola de ejemplo · en caja2 desde hace 15 días · receta «Gírgola de ejemplo»</p>
            <dl className="muestra-cifras">
              <div>
                <dt>Día</dt>
                <dd>24</dd>
              </div>
              <div>
                <dt>Fase</dt>
                <dd>Fructificación</dd>
              </div>
              <div>
                <dt>Cosechado</dt>
                <dd>600 g</dd>
              </div>
            </dl>
            <LineaDeVidaCultivo linea={VIDA} zona={ZONA} compacta />
          </div>
        </Seccion>

        <Seccion id="muestra-grafica" clave={false} titulo="Una gráfica">
          <div className="graficas">
            <Grafica
              titulo="Humedad relativa"
              unidad="%"
              decimales={1}
              minimoRango={10}
              campo="humedad_pct"
              consigna={{ tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" }}
              tono="hr"
              puntos={PUNTOS}
              desde_s={AHORA_S - DIA_S}
              hasta_s={AHORA_S}
              cubo_s={CUBO_S}
              zona={ZONA}
            />
            <Grafica
              titulo="CO₂"
              unidad="ppm"
              decimales={0}
              minimoRango={200}
              campo="co2_ppm"
              consigna={{ tipo: "maximo", maximo: "co2_maximo_ppm" }}
              tono="co2"
              puntos={PUNTOS}
              desde_s={AHORA_S - DIA_S}
              hasta_s={AHORA_S}
              cubo_s={CUBO_S}
              zona={ZONA}
            />
          </div>
        </Seccion>

        <Seccion id="muestra-formulario" clave={false} titulo="Un formulario">
          <div inert>
            <SeccionConsignas
              id="direcciones-consignas"
              estacion={ESTACION}
              consignas={CONSIGNAS_FORMULARIO}
              perfiles={PERFILES_PREDEFINIDOS}
            />
          </div>
        </Seccion>

        <Seccion id="muestra-tabla" clave={false} titulo="Una tabla">
          <div id="direcciones-tabla">
            <TablaDatos
              titulo="Lotes de ejemplo"
              columnas={COLUMNAS_LOTES}
              filas={LOTES}
              clave={(l) => l.id}
              url={{ ruta: RUTA_DIRECCIONES, parametros, ancla: "direcciones-tabla" }}
              opciones={{ prefijo: "lotes", porPagina: 6, tamanos: [6, 12] }}
              buscar="Buscar un lote"
            />
          </div>
        </Seccion>
      </div>
    </>
  );
}
