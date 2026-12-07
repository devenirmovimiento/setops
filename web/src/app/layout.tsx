import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import Link from "@/app/componentes/enlace";
import { AvisoDeLaAccion } from "./componentes/aviso-de-la-accion";
import { AvisoNovedades } from "./componentes/aviso-novedades";
import { BotonSalir } from "./componentes/boton-salir";
import { ConmutadorTema } from "./componentes/conmutador-tema";
import { ConmutadorVista } from "./componentes/conmutador-vista";
import { ContadorAlertas } from "./componentes/contador-alertas";
import { EsperaNavegacion } from "./componentes/espera-navegacion";
import { Navegacion } from "./componentes/navegacion";
import { NavegacionInferior } from "./componentes/navegacion-inferior";
import { BotonAccionRapida } from "./componentes/boton-accion-rapida";
import { AtajosTeclado } from "./componentes/atajos-teclado";
import { COOKIE_ATAJOS, atajosActivos } from "@/lib/atajos";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { duracionDeposito } from "@/lib/mantenimiento";
import { leerVisto, novedadesActividad } from "@/lib/centro-actividad";
import { COOKIE_ACTIVIDAD, COOKIE_BARRA, entradasNav, insigniaActividad, insigniaTareas, leerBarra } from "@/lib/navegacion";
import { CABECERA_RUTA, rutaSinBarra } from "@/lib/pared";
import { resumenTareas } from "@/lib/tareas";
import { cambiarBarra } from "./acciones";
import { BotonConmutador } from "./componentes/boton-conmutador";
import { claveConfigurada } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";
import { COOKIE_TEMA, atributoTema, leerTema } from "@/lib/tema";
import { COOKIE_VISTA, leerVista } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import "./globals.css";

export const metadata: Metadata = {
  // Cada página pone el suyo («Cultivos», el nombre de un cultivo…) y sale «Cultivos · setops».
  title: { default: "setops", template: "%s · setops" },
  description: "Estaciones automatizadas de cultivo de setas",
  // Web de una red privada: que ningún buscador la indexe si alguna vez queda a la vista.
  robots: { index: false, follow: false },
};

// Mismos colores que --fondo en globals.css (claro y oscuro): barra del navegador del móvil.
export const viewport: Viewport = {
  colorScheme: "light dark",
  // Con el teclado en pantalla abierto, la página se encoge en vez de quedar debajo: el botón
  // de enviar de un formulario se puede llevar a la vista (Chrome en Android; Safari ya lo hace).
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f1ea" },
    { media: "(prefers-color-scheme: dark)", color: "#171613" },
  ],
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  const almacen = await cookies();
  // La vista de pared (/pared) se pinta sin barra ni cabecera: solo su contenido. La ruta la
  // pasa el proxy en una cabecera (src/proxy.ts); se entra en ella con una carga completa
  // (el enlace del panel es un <a> normal), porque al navegar dentro de la web el layout no
  // se vuelve a pintar.
  const ruta = (await headers()).get(CABECERA_RUTA);
  if (rutaSinBarra(ruta)) {
    const temaPared = leerTema(almacen.get(COOKIE_TEMA)?.value);
    return (
      <html lang="es" data-tema={atributoTema(temaPared)}>
        <body className="sin-barra">
          <main id="contenido" tabIndex={-1}>
            {children}
          </main>
        </body>
      </html>
    );
  }
  const tema = leerTema(almacen.get(COOKIE_TEMA)?.value);
  // La preferencia del dispositivo (src/lib/vista.ts). El layout no ve el `?vista=` de la
  // página: si lo contradice, la propia página lo dice con su franja.
  const vista = leerVista(undefined, almacen.get(COOKIE_VISTA)?.value);
  const barra = leerBarra(almacen.get(COOKIE_BARRA)?.value);
  // Sin sesión en una web con contraseña (/entrar) no hay barra: no se dice ni qué cajas hay.
  const dentro = !claveConfigurada() || (await haySesion());
  const estaciones = dentro ? listarEstaciones() : [];
  const entradas = dentro
    ? entradasNav(
        estaciones.map((e) => ({ id: e.id, nombre: e.nombre })),
        // Los cultivos en curso: si son pocos, cada uno tiene su entrada en la barra.
        listarCultivos()
          .filter((c) => c.fin === null)
          .map((c) => ({ id: c.id, nombre: c.nombre })),
      )
    : [];
  // Junto a «Tareas», cuántas hay vencidas o para hoy (como el contador de alertas).
  const insignia = dentro ? insigniaTareas(resumenTareas(ahoraSegundos(), zonaHoraria())) : undefined;
  const tareas = entradas.find((e) => e.id === "tareas");
  if (tareas && insignia) tareas.insignia = insignia;
  // Junto a «Actividad», lo importante nuevo desde la última visita (cookie del dispositivo).
  // No es el contador de alertas activas de la cabecera: cuenta otra cosa.
  const actividad = entradas.find((e) => e.id === "actividad");
  if (actividad) {
    actividad.insignia = insigniaActividad(novedadesActividad(leerVisto(almacen.get(COOKIE_ACTIVIDAD)?.value), ahoraSegundos()));
  }
  return (
    <html lang="es" data-tema={atributoTema(tema)} data-vista={vista}>
      <body className={dentro ? (barra === "plegada" ? "con-barra barra-plegada" : "con-barra") : undefined}>
        <a className="saltar" href="#contenido">
          Saltar al contenido
        </a>
        {/* La barra lateral: a la izquierda en pantallas anchas; arriba, plegada tras «Menú», en el móvil. */}
        <header className="cabecera">
          <div className="cabecera-marca">
            <Link href="/" className="marca">
              setops
            </Link>
            <ContadorAlertas />
            {dentro ? (
              // Plegar o desplegar la barra: un formulario, como el tema (funciona sin JavaScript).
              <form action={cambiarBarra} className="plegar-barra">
                <BotonConmutador
                  name="barra"
                  value={barra === "plegada" ? "abierta" : "plegada"}
                  className="secundario pequeno"
                  aria-label={barra === "plegada" ? "Desplegar la barra lateral" : "Plegar la barra lateral"}
                  aria-pressed={barra === "plegada"}
                  title={barra === "plegada" ? "Desplegar la barra" : "Plegar la barra"}
                >
                  {barra === "plegada" ? "»" : "«"}
                </BotonConmutador>
              </form>
            ) : null}
          </div>
          {dentro ? <Navegacion entradas={entradas} /> : null}
          <div className="cabecera-pie">
            <ConmutadorVista vista={vista} />
            <ConmutadorTema tema={tema} />
            <div className="acciones-cabecera">
              <BotonSalir />
            </div>
            <span className="lema">estaciones de fructificación</span>
          </div>
        </header>
        <main id="contenido" tabIndex={-1}>
          <EsperaNavegacion />
          {/* Tras una actualización de la web, una línea con sus novedades (src/lib/novedades.ts). */}
          {dentro && ruta !== "/sistema/novedades" ? <AvisoNovedades /> : null}
          {children}
        </main>
        {/* En el móvil: la navegación de abajo y el botón de las acciones rápidas (movil.css). */}
        {dentro ? (
          <>
            <BotonAccionRapida hayDeposito={estaciones.some((e) => duracionDeposito(e.id) !== null)} />
            <NavegacionInferior insigniaTareas={insignia} />
          </>
        ) : null}
        {/* Atajos de teclado y su hoja (`?`), salvo que se hayan apagado en /sistema. */}
        {dentro && atajosActivos(almacen.get(COOKIE_ATAJOS)?.value) ? <AtajosTeclado /> : null}
        {/* Lo que dejó dicho la última acción («Tarea borrada. Deshacer»); solo con sesión. */}
        {dentro ? <AvisoDeLaAccion /> : null}
      </body>
    </html>
  );
}
