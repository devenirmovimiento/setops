import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { MetodosInstalacion, PasosCaja } from "@/app/componentes/como-empezar";
import { Seccion } from "@/app/componentes/compartidos";
import { PASOS_EMPEZAR, type IdPasoEmpezar } from "@/lib/empezar";
import { URL_PROBLEMAS } from "@/lib/glosario";
import { SUBSECCIONES_REFERENCIA, tituloSubseccion, TITULO_REFERENCIA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "empezar") };

const titulo = (id: IdPasoEmpezar) => {
  const i = PASOS_EMPEZAR.findIndex((p) => p.id === id);
  return `${i + 1}. ${PASOS_EMPEZAR[i].titulo}`;
};

/**
 * «Cómo empezar» (`/referencia/empezar`; `/empezar` redirige aquí): el recorrido entero de quien
 * llega a setops, en tres pasos. La caja (montarla, el firmware y la WiFi, con la guía de
 * construcción para el detalle), dónde se ven y se manejan las cajas (Docker, Home Assistant o,
 * más adelante, solo la caja) y lo de después de instalar. La portada de la demo lo cuenta en
 * corto con los mismos textos (src/lib/empezar.ts) y las mismas piezas (componentes/como-empezar.tsx). Estilos en estilos/paginas/empezar.css.
 */
export default async function Empezar() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  return (
    <>
      <CabeceraSeccion titulo={TITULO_REFERENCIA} pestanas={SUBSECCIONES_REFERENCIA} actual="empezar" etiqueta="Subsecciones de Referencia" />
      <div className="empezar" data-empezar>
        <Seccion id="intro" titulo="Cómo empezar" tituloSoloLector className="empezar-texto">
          <p>
            setops cuida cajas de cultivo con el clima controlado, de setas y de plantas, también las de clima delicado (orquídeas, carnívoras, helechos). Para usarlo hacen falta dos cosas: al menos una caja con su placa y su firmware, y un sitio de tu red en el
            que corra la web para verla y ajustarla. Sin cuenta ni nube: todo se queda en tu casa.
          </p>
          <nav aria-label="Pasos para empezar">
            <ol className="empezar-indice">
              {PASOS_EMPEZAR.map((p) => (
                <li key={p.id}>
                  <a href={`#${p.id}`}>{p.titulo}</a>
                </li>
              ))}
            </ol>
          </nav>
        </Seccion>

        <Seccion id="caja" titulo={titulo("caja")} className="empezar-texto" data-paso-empezar="caja">
          <PasosCaja />
          <p className="meta">
            Desde aquí la caja se regula sola, con la web apagada o encendida: el control vive en su placa.
          </p>
        </Seccion>

        <Seccion id="donde" titulo={titulo("donde")} data-paso-empezar="donde">
          <p className="empezar-texto">
            La web de setops sigue tus cajas por la WiFi: el clima en vivo, el histórico, los cultivos, las consignas y las
            alertas. Corre en un equipo de tu red, en uno de estos sitios:
          </p>
          <MetodosInstalacion />
        </Seccion>

        <Seccion id="despues" titulo={titulo("despues")} className="empezar-texto" data-paso-empezar="despues">
          <ol className="empezar-pasos">
            <li>
              <strong>Da de alta la estación.</strong> En Home Assistant, o con la web fuera de Docker, aparece sola si
              está en la misma red: se anuncia por mDNS. Con Docker ese anuncio no llega dentro del contenedor: dala de
              alta en <Link href="/sistema#estaciones">Sistema › Estaciones</Link> con su IP (la que le da tu router) o con{" "}
              <code>setops-caja1.local</code> si tu red resuelve esos nombres.
            </li>
            <li>
              <strong>Sigue los primeros pasos del panel.</strong> El panel de inicio enseña la lista mientras quede algo
              por hacer: comprobar los sensores, calibrar el CO₂, empezar un cultivo, los avisos, las copias de seguridad y
              la contraseña.
            </li>
            <li>
              <strong>Acaba la puesta en marcha.</strong> En la estación: declara su composición, prueba las salidas una a
              una, pon la altitud, calibra el CO₂ al aire libre y déjala 48 horas sin cultivo para ver que se queda en su
              consigna. Paso a paso, en la{" "}
              <Link href="/referencia/construir#puesta-en-marcha">puesta en marcha de la guía</Link>.
            </li>
          </ol>
          <p>
            <strong>¿Otra caja?</strong> Repite el paso 1: la misma web la verá en cuanto esté en la red.
          </p>
          <p className="meta">
            Si algo no va, la <a href={URL_PROBLEMAS}>guía de problemas</a> recoge los fallos conocidos con su causa y qué
            hacer, y la <Link href="/referencia/ayuda">ayuda</Link> explica cada término de la web.
          </p>
        </Seccion>
      </div>
    </>
  );
}
