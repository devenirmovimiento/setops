// Página de promoción: la portada (`/`) en modo demo (src/lib/demo.ts). Lo primero que ve
// quien entra a la demo pública: el titular, la primera caja simulada en vivo a tamaño grande
// (sus medidas y su humedad de las últimas 24 h), capturas reales de la web (en el tema de
// quien mira; las regenera `npm run capturas-portada`, src/lib/capturas-portada.ts), cuatro
// mensajes con las ilustraciones de la web, cómo empezar en tres pasos, con las instrucciones
// de la caja y de cada forma de instalar la web (las mismas piezas que /referencia/empezar,
// componentes/como-empezar.tsx; la página añade lo de después de instalar) y el botón «Ver la
// demo», que lleva al panel (`/inicio`). Se pinta sin la barra lateral
// (src/app/layout.tsx); estilos en src/app/estilos/paginas/promocion.css.
//
// «Ver la demo» y los enlaces a la web son `<a>` normales: el layout decide si hay barra y
// solo se vuelve a pintar con una carga completa.

/* eslint-disable @next/next/no-img-element -- capturas WebP ya optimizadas por el script y el icono SVG: se sirven tal cual. */

import { cookies } from "next/headers";
import { CAPTURAS_PORTADA, rutaCaptura, type CapturaPortada } from "@/lib/capturas-portada";
import { RUTA_PANEL_DEMO, URL_RELEASES, URL_REPOSITORIO } from "@/lib/demo";
import { PASOS_EMPEZAR, RUTA_EMPEZAR } from "@/lib/empezar";
import { listarEstaciones } from "@/lib/estaciones";
import { RANGOS_HISTORICO, historicoEnCache, leerHistoricoEntre } from "@/lib/historico";
import { VERSION_WEB } from "@/lib/novedades";
import { recolector } from "@/lib/recolector";
import { COOKIE_TEMA, leerTema, type Tema } from "@/lib/tema";
import { zonaHoraria } from "@/lib/zona-horaria";
import { EstadoConexion } from "./avisos";
import { MetodosInstalacion, PasosCaja } from "./como-empezar";
import { NoDisponible } from "./compartidos";
import { Grafica } from "./grafica";
import { Ilustracion, type ClaveIlustracion } from "./ilustracion";
import { MedidasPrincipales } from "./tarjeta-estado";
import { BotonEnlace } from "./boton";
import { Tarjeta } from "./tarjeta";
import { conRutaBase, conRutaBaseSrcset } from "@/lib/ruta-base";

/** Lo que hace setops, en cuatro mensajes, cada uno con su dibujo. */
const MENSAJES: readonly { titulo: string; texto: string; ruta: string; dibujo: ClaveIlustracion }[] = [
  {
    titulo: "Cada caja se regula sola",
    texto:
      "Un ESP32 con sus sensores mantiene la humedad, el aire, la temperatura y las horas de luz aunque la web esté apagada, con un tiempo máximo para todo lo que calienta o moja. Se actualiza por WiFi.",
    ruta: "/estaciones",
    dibujo: "caja",
  },
  {
    titulo: "Todo a la vista y guardado",
    texto:
      "Una lectura por minuto de cada caja, gráficas de días, semanas o meses, y avisos por ntfy, Telegram o webhook cuando algo se sale de rango.",
    ruta: "/graficas",
    dibujo: "albahaca",
  },
  {
    titulo: "Cultivos con su diario",
    texto:
      "Setas, brotes, plantas, esquejes o plantas de colección, cada uno con sus fases, fotos y cosechas; recetas que cambian solas las consignas de la caja, tareas, calendario e inventario.",
    ruta: "/cultivos",
    dibujo: "shiitake",
  },
  {
    titulo: "En tu red, sin cuenta",
    texto:
      "Corre en tu servidor con Docker o como app de Home Assistant: sin nube, sin suscripción y libre, con licencia MIT.",
    ruta: "#instalar",
    dibujo: "melena",
  },
];

/**
 * La vista en vivo, grande: la primera caja de la demo, sus tres medidas al momento (con la
 * minigráfica de 24 h) y su humedad de las últimas 24 h frente a la consigna.
 */
async function VistaEnVivo() {
  const estacion = listarEstaciones()[0];
  if (!estacion) return <NoDisponible>Las estaciones simuladas aún no están listas: vuelve en un momento.</NoDisponible>;
  const { vivo, conexion, ahora } = await recolector().instantanea(estacion);
  const hasta_s = Math.floor(ahora / 1000);
  const zona = zonaHoraria();
  const puntos24h = historicoEnCache(estacion.id, "24h", hasta_s, zona);
  // Las mismas 24 h en tramos de 10 min: se ve el ritmo de la caja sin el ruido de cada
  // minuto, y la página pesa poco (144 puntos en vez de 1440).
  const segundos = RANGOS_HISTORICO["24h"].segundos;
  const cubo_s = 600;
  const puntos = leerHistoricoEntre(estacion.id, hasta_s - segundos, hasta_s, cubo_s, false, undefined, zona);
  const conDatos = conexion === "conectada" && vivo.estado;
  return (
    <Tarjeta
      como="section"
      idTitulo="titulo-promocion-vivo"
      data-promocion-vivo={estacion.nombre}
      titulo={
        <>
          <a href={conRutaBase(`/estaciones/${estacion.id}`)}>{estacion.nombre}</a>, ahora mismo
        </>
      }
      junto={<EstadoConexion conexion={conexion} />}
    >
      {conDatos && vivo.estado ? (
        <div className="promocion-vivo-datos">
          <MedidasPrincipales
            estado={vivo.estado}
            consignas={vivo.consignas}
            historico={{ puntos: puntos24h, desde_s: hasta_s - 86_400, hasta_s }}
          />
          <Grafica
            titulo="Humedad relativa, últimas 24 h"
            unidad="%"
            decimales={1}
            minimoRango={10}
            campo="humedad_pct"
            consigna={{ tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" }}
            tono="hr"
            actuadores={[
              { campo: "atomizador_a_on", nombre: "Atomizador A", verbo: "ha nebulizado" },
              { campo: "atomizador_b_on", nombre: "Atomizador B", verbo: "ha nebulizado" },
            ]}
            puntos={puntos}
            desde_s={hasta_s - segundos}
            hasta_s={hasta_s}
            cubo_s={cubo_s}
            zona={zona}
          />
        </div>
      ) : (
        <NoDisponible>La caja simulada está arrancando: en unos segundos se ven sus datos.</NoDisponible>
      )}
      <p className="meta">
        Una estación simulada dentro de esta demo, con el mismo contrato que el firmware de verdad: la franja es la
        consigna y las barras de abajo, cuánto nebulizó cada atomizador.
      </p>
    </Tarjeta>
  );
}

/**
 * Una captura real en el tema de quien mira: con el tema fijado, la suya; en automático, la
 * clara y, si el sistema pide oscuro, la oscura (`<picture>`). Diferida salvo la primera.
 */
function Captura({ captura, tema, primera }: { captura: CapturaPortada; tema: Tema; primera: boolean }) {
  const claro = rutaCaptura(captura.id, "claro");
  const oscuro = rutaCaptura(captura.id, "oscuro");
  const img = (
    <img
      src={conRutaBase(tema === "oscuro" ? oscuro : claro)}
      width={captura.ancho}
      height={captura.alto}
      alt={captura.alt}
      loading={primera ? "eager" : "lazy"}
      decoding="async"
    />
  );
  return (
    <figure
      className={captura.movil ? "promocion-captura promocion-captura-movil" : "promocion-captura"}
      data-captura={captura.id}
    >
      {tema === "auto" ? (
        <picture>
          <source srcSet={conRutaBaseSrcset(oscuro)} media="(prefers-color-scheme: dark)" />
          {img}
        </picture>
      ) : (
        img
      )}
      <figcaption>{captura.pie}</figcaption>
    </figure>
  );
}

/** La portada de la demo. */
export async function Promocion() {
  const tema = leerTema((await cookies()).get(COOKIE_TEMA)?.value);
  return (
    <div className="promocion" data-promocion>
      <header className="promocion-cabecera">
        <p className="promocion-marca">
          <img src={conRutaBase("/icon.svg")} alt="" width={40} height={40} />
          setops
        </p>
        <h1>Cajas de cultivo de setas y plantas que se cuidan solas</h1>
        <p className="promocion-lema">
          Firmware para cajas con el clima controlado por un ESP32 y una web para seguirlas, en tu red y sin cuenta. De la
          fructificación de una gírgola a una bandeja de brotes, unos esquejes, un armario de albahaca o plantas de clima
          delicado, como una orquídea o una carnívora con su reposo: clima en vivo, histórico, cultivos, recetas y alertas.
          Libre, con licencia MIT.
        </p>
        <p className="fila hueco-2">
          <BotonEnlace nativo href={RUTA_PANEL_DEMO} data-ver-demo>
            Ver la demo
          </BotonEnlace>
          <BotonEnlace nativo href="#instalar" variante="secundario">
            Cómo empezar
          </BotonEnlace>
        </p>
      </header>

      <VistaEnVivo />

      <section aria-labelledby="titulo-capturas">
        <h2 id="titulo-capturas">Así es la web</h2>
        <div className="promocion-capturas-rejilla">
          {CAPTURAS_PORTADA.map((c, i) => (
            <Captura key={c.id} captura={c} tema={tema} primera={i === 0} />
          ))}
        </div>
      </section>

      <section aria-labelledby="titulo-que-hace">
        <h2 id="titulo-que-hace">Qué hace</h2>
        <ul className="promocion-mensajes">
          {MENSAJES.map((m) => (
            <li key={m.titulo}>
              <Ilustracion nombre={m.dibujo} />
              <div>
                <h3>
                  {/* Un <a> y no el enlace de la web: al salir de la portada el layout tiene que pintar la barra. */}
                  <a href={conRutaBase(m.ruta)}>{m.titulo}</a>
                </h3>
                <p>{m.texto}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section id="instalar" className="promocion-instalar" aria-labelledby="titulo-instalar" data-instalar>
        <h2 id="titulo-instalar">Cómo empezar</h2>
        <p className="promocion-instalar-intro">
          Hacen falta dos cosas: al menos una caja con su placa y su firmware, y un sitio de tu red en el que corra la web
          para verla y ajustarla. Sin cuenta ni nube: todo se queda en tu casa.
        </p>
        <ol className="promocion-pasos">
          {PASOS_EMPEZAR.map((p) => (
            <li key={p.id} data-paso-empezar={p.id}>
              <h3>{p.titulo}</h3>
              {p.id === "caja" ? (
                <PasosCaja nativo />
              ) : p.id === "donde" ? (
                <>
                  <p>{p.resumen}</p>
                  <MetodosInstalacion nativo nivel={4} />
                </>
              ) : (
                <p>{p.resumen}</p>
              )}
            </li>
          ))}
        </ol>
        <p>
          {/* Un <a> y no el enlace de la web: al salir de la portada el layout tiene que pintar la barra. */}
          <BotonEnlace nativo href={RUTA_EMPEZAR} data-ver-empezar>
            Cómo empezar, paso a paso
          </BotonEnlace>
        </p>
        <p className="meta">
          Esta demo es la versión <strong data-version-web>{VERSION_WEB}</strong> de la web. Código, documentación y
          cableado en <a href={URL_REPOSITORIO}>github.com/devenirmovimiento/setops</a>; cada versión, con el firmware,
          en las <a href={URL_RELEASES}>versiones publicadas</a>.
        </p>
      </section>

      <p className="promocion-pie">
        <BotonEnlace nativo href={RUTA_PANEL_DEMO}>
          Ver la demo
        </BotonEnlace>
      </p>
    </div>
  );
}
