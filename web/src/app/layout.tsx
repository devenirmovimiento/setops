import type { Metadata, Viewport } from "next";
import { ViewTransition } from "react";
import { cookies, headers } from "next/headers";
import Link from "@/app/componentes/enlace";
import { AvisoDeLaAccion } from "./componentes/aviso-de-la-accion";
import { AvisoNovedades } from "./componentes/aviso-novedades";
import { AvisoFirmware } from "./componentes/actualizar-todas";
import { AvisoVersion } from "./componentes/aviso-version";
import { BotonSalir } from "./componentes/boton-salir";
import { GuardaDemo } from "./componentes/guarda-demo";
import { LeyendaDemo } from "./componentes/leyenda-demo";
import { ConmutadorTema } from "./componentes/conmutador-tema";
import { CerrarAyudas } from "./componentes/cerrar-ayudas";
import { ContadorAlertas } from "./componentes/contador-alertas";
import { EsperaNavegacion } from "./componentes/espera-navegacion";
import { TIPO_PESTANA } from "./componentes/transiciones-vista";
import { Navegacion } from "./componentes/navegacion";
import { SelectorVista } from "./componentes/selector-vista";
import { leerVista } from "@/lib/vista-activa";
import { hayVistasQueElegir } from "@/lib/vistas-claves";
import { editandoVista } from "@/lib/vistas-estado";
import { NavegacionInferior } from "./componentes/navegacion-inferior";
import { AtajosTeclado } from "./componentes/atajos-teclado";
import { RegistroServiceWorker } from "./componentes/registro-service-worker";
import { RUTA_LOTE } from "@/lib/acciones-lote";
import { COOKIE_ATAJOS, atajosActivos } from "@/lib/atajos";
import { ahoraSegundos, cultivosEnCursoBarra } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { estacionesConDeposito } from "@/lib/mantenimiento";
import { estacionesConLuz } from "@/lib/piezas-estacion";
import { leerVisto, novedadesActividad } from "@/lib/centro-actividad";
import { COOKIE_ACTIVIDAD, COOKIE_BARRA, COOKIE_CAJAS_NAV, COOKIE_ORDEN_NAV, entradasNav, insigniaActividad, insigniaEstacion, insigniaTareas, leerBarra, leerCajasNav, leerOrdenNav, ordenarNav, titulosPestana } from "@/lib/navegacion";
import { listarZonas } from "@/lib/zonas";
import { alertasPendientes, alertasPorCaja } from "@/lib/alertas";
import { TEXTO_SOLO_VER, rutaDeAdministrador, soloVer } from "@/lib/acceso";
import { CABECERA_RUTA, rutaSinBarra } from "@/lib/pared";
import { modoDemo, rutaInicio } from "@/lib/demo";
import { resumenTareas } from "@/lib/tareas";
import { cambiarBarra } from "./acciones";
import { BotonConmutador } from "./componentes/boton-conmutador";
import { claveConfigurada } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";
import { valorEn } from "@/lib/paleta";
import { COOKIE_TEMA, atributoTema, leerTema } from "@/lib/tema";
import { zonaHoraria } from "@/lib/zona-horaria";
import "./globals.css";
import { conRutaBase } from "@/lib/ruta-base";

export async function generateMetadata(): Promise<Metadata> {
  // Con sesión (o en una web sin contraseña) y alertas pendientes, «(N)» al principio del
  // título: se ve con la pestaña en segundo plano. Las mismas que cuenta `ContadorAlertas`;
  // en /entrar nada, y la vista de pared y la portada de la demo quedan como están. El
  // refresco en vivo (`router.refresh()`) y las acciones de servidor vuelven a calcularlo sin
  // recargar (tests/e2e/titulo-pestana.e2e.ts, con JavaScript).
  const ruta = (await headers()).get(CABECERA_RUTA);
  const conPestana = !rutaSinBarra(ruta) && !(modoDemo() && ruta === "/");
  const dentro = !claveConfigurada() || (await haySesion());
  const pendientes = conPestana && dentro ? alertasPendientes().length : 0;
  return {
    // Cada página pone el suyo («Cultivos», el nombre de un cultivo…) y sale «Cultivos · setops».
    title: titulosPestana(pendientes),
    description: "Cajas de cultivo de setas y plantas con el clima controlado",
    // Web de una red privada: que ningún buscador la indexe si alguna vez queda a la vista.
    robots: { index: false, follow: false },
  };
}

// Los --fondo de la paleta (claro y oscuro, src/lib/paleta.ts): barra del navegador del móvil.
export const viewport: Viewport = {
  colorScheme: "light dark",
  // Con el teclado en pantalla abierto, la página se encoge en vez de quedar debajo: el botón
  // de enviar de un formulario se puede llevar a la vista (Chrome en Android; Safari ya lo hace).
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: valorEn("fondo", "claro") },
    { media: "(prefers-color-scheme: dark)", color: valorEn("fondo", "oscuro") },
  ],
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  const almacen = await cookies();
  // La vista de pared (/pared) se pinta sin barra ni cabecera: solo su contenido. La ruta la
  // pasa el proxy en una cabecera (src/proxy.ts); se entra en ella con una carga completa
  // (el enlace del panel es un <a> normal), porque al navegar dentro de la web el layout no
  // se vuelve a pintar.
  const ruta = (await headers()).get(CABECERA_RUTA);
  // Modo demo (src/lib/demo.ts): `data-demo` en <html>, la leyenda fija arriba en las dos
  // ramas, la guarda de los botones que escriben y la portada (la promoción) sin barra.
  const demo = modoDemo();
  // Un usuario de Home Assistant que solo puede ver (src/lib/acceso.ts): la misma guarda, un aviso
  // en la barra, y sin «Sistema» ni los avisos de actualizar, que no puede atender.
  const mirando = !demo && soloVer(await headers());
  const atributosDemo = demo ? { "data-demo": "" } : mirando ? { "data-solo-ver": "" } : {};
  if (rutaSinBarra(ruta) || (demo && ruta === "/")) {
    const temaPared = leerTema(almacen.get(COOKIE_TEMA)?.value);
    return (
      <html lang="es" data-tema={atributoTema(temaPared)} {...atributosDemo}>
        <body>
          {demo ? <LeyendaDemo /> : null}
          {demo || mirando ? <GuardaDemo soloVer={mirando} /> : null}
          <main id="contenido" tabIndex={-1}>
            {children}
          </main>
          <RegistroServiceWorker />
        </body>
      </html>
    );
  }
  const tema = leerTema(almacen.get(COOKIE_TEMA)?.value);
  const barra = leerBarra(almacen.get(COOKIE_BARRA)?.value);
  // Sin sesión en una web con contraseña (/entrar) no hay barra: no se dice ni qué cajas hay.
  const dentro = !claveConfigurada() || (await haySesion());
  const estaciones = dentro ? listarEstaciones() : [];
  // Las zonas (src/lib/zonas.ts): con alguna, las cajas de la barra van agrupadas por zona.
  const zonas = dentro ? listarZonas().map((z) => ({ id: z.id, nombre: z.nombre })) : [];
  const entradas = dentro
    ? entradasNav(
        estaciones.map((e) => ({ id: e.id, nombre: e.nombre, zona_id: e.zona_id })),
        // Los cultivos en curso: si son pocos, cada uno tiene su entrada en la barra.
        cultivosEnCursoBarra(),
        zonas,
      ).filter((e) => !mirando || !rutaDeAdministrador(e.href))
    : [];
  // Junto a «Tareas», cuántas hay vencidas o para hoy (como el contador de alertas).
  const insignia = dentro ? insigniaTareas(resumenTareas(ahoraSegundos(), zonaHoraria())) : undefined;
  const tareas = entradas.find((e) => e.id === "tareas");
  if (tareas && insignia) tareas.insignia = insignia;
  // Junto a cada estación, cuántas alertas pendientes tiene: el contador de arriba dice cuántas
  // hay, esto dice de qué caja.
  if (dentro) {
    const porCaja = alertasPorCaja(alertasPendientes());
    const porId = new Map(entradas.map((e) => [e.id, e]));
    for (const [id, suyas] of porCaja) {
      const entrada = porId.get(`estacion-${id}`);
      if (entrada) entrada.insignia = insigniaEstacion(suyas);
    }
  }
  // Junto a «Actividad», lo importante nuevo desde la última visita (cookie del dispositivo).
  // No es el contador de alertas activas de la cabecera: cuenta otra cosa.
  const actividad = entradas.find((e) => e.id === "actividad");
  if (actividad) {
    actividad.insignia = insigniaActividad(novedadesActividad(leerVisto(almacen.get(COOKIE_ACTIVIDAD)?.value), ahoraSegundos()));
  }
  // El orden de la barra que eligió este dispositivo arrastrando (cookie), o el de fábrica.
  let orden = null;
  try {
    orden = leerOrdenNav(decodeURIComponent(almacen.get(COOKIE_ORDEN_NAV)?.value ?? ""));
  } catch {
    // Una cookie mal codificada: el orden de fábrica.
  }
  const grupos = ordenarNav(entradas, orden);
  // Las cajas que este dispositivo ha fijado en la barra y las zonas que tiene plegadas (cookie).
  let cajasNav = leerCajasNav("");
  try {
    cajasNav = leerCajasNav(decodeURIComponent(almacen.get(COOKIE_CAJAS_NAV)?.value ?? ""));
  } catch {
    // Una cookie mal codificada: nada fijado ni plegado.
  }
  // La vista de este navegador (src/lib/vista-activa.ts): el desplegable y lo que oculta de la barra.
  const vista = dentro ? await leerVista() : null;
  return (
    <html
      lang="es"
      data-tema={atributoTema(tema)}
      // La vista pliega las explicaciones de los bloques (`Explicacion`, compartidos.tsx); al editarla, abiertas.
      data-explicaciones={vista?.plegarExplicaciones && !editandoVista(vista) ? "plegadas" : undefined}
      {...atributosDemo}
    >
      <body className={dentro ? (barra === "plegada" ? "con-barra barra-plegada" : "con-barra") : undefined}>
        <a className="saltar" href="#contenido">
          Saltar al contenido
        </a>
        {demo ? <LeyendaDemo /> : null}
        {/* La barra lateral: a la izquierda en pantallas anchas; arriba, plegada tras «Menú», en el móvil. */}
        <header className="cabecera" data-barra-lateral>
          <div className="cabecera-marca fila fila-extremos">
            <Link href={rutaInicio()} className="marca">
              {/* El icono de la web, un SVG de 1 kB: sin optimizar a propósito. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={conRutaBase("/icon.svg")} alt="" width={28} height={28} className="marca-icono" />
              setops
            </Link>
            <ContadorAlertas />
            {dentro ? (
              // Plegar o desplegar la barra: un formulario, como el tema (funciona sin JavaScript).
              <form action={cambiarBarra} className="plegar-barra">
                <BotonConmutador
                  name="barra"
                  value={barra === "plegada" ? "abierta" : "plegada"}
                  variante="secundario"
          tamano="pequeno"
                  aria-label={barra === "plegada" ? "Desplegar la barra lateral" : "Plegar la barra lateral"}
                  aria-pressed={barra === "plegada"}
                  title={barra === "plegada" ? "Desplegar la barra" : "Plegar la barra"}
                >
                  {barra === "plegada" ? "»" : "«"}
                </BotonConmutador>
              </form>
            ) : null}
          </div>
          {dentro ? (
            <Navegacion
              entradas={entradas}
              grupos={grupos}
              ocultas={[...(vista?.ocultos ?? [])].filter((c) => c.startsWith("nav:"))}
              vistaEditable={vista?.editable && vista.vista ? vista.vista.id : null}
              zonas={zonas}
              cajas={cajasNav}
            />
          ) : null}
          {mirando ? (
            <p className="meta" data-solo-ver-aviso>
              {TEXTO_SOLO_VER}
            </p>
          ) : null}
          <div className="cabecera-pie fila hueco-4">
            {vista?.vista ? (
              <SelectorVista
                vistas={vista.vistas}
                actual={vista.vista.id}
                volverInicial={vista.url}
                soloEnlace={!hayVistasQueElegir(vista.vistas, vista.vista, vista.ocultos.size)}
              />
            ) : null}
            <ConmutadorTema tema={tema} />
            <div className="fila fila-continua hueco-4">
              <BotonSalir />
            </div>
            <span className="lema">estaciones de cultivo</span>
          </div>
        </header>
        <main id="contenido" tabIndex={-1}>
          <EsperaNavegacion />
          {/* Tras una actualización de la web, una línea con sus novedades (src/lib/novedades.ts). */}
          {dentro && !demo && !mirando && ruta !== "/referencia/novedades" ? <AvisoNovedades /> : null}
          {/* Una versión nueva publicada (src/lib/version-disponible.ts); nunca con la comprobación apagada. */}
          {dentro && !demo && !mirando && ruta !== "/sistema" ? <AvisoVersion /> : null}
          {/* Un firmware nuevo para las cajas y el botón que las actualiza todas (src/lib/actualizar-todas.ts);
              no en las páginas que ya lo llevan. */}
          {dentro && !demo && !mirando && !ruta?.startsWith("/sistema") && !ruta?.startsWith(RUTA_LOTE) ? <AvisoFirmware /> : null}
          {/* Al pasar de una pestaña a otra (enlaces con `transitionTypes={["pestana"]}`), la
              página se funde con la siguiente; cualquier otro cambio (otra sección, el refresco
              en vivo, abrir el panel) es de golpe. Ver «Movimiento» en web/README.md. */}
          <ViewTransition default="none" update={{ [TIPO_PESTANA]: "pestana", default: "none" }}>
            {children}
          </ViewTransition>
        </main>
        {/* En el móvil: la navegación de abajo, con el botón de las acciones rápidas. */}
        {dentro ? (
          <NavegacionInferior
            insigniaTareas={insignia}
            hayDeposito={estacionesConDeposito().size > 0}
            hayLuces={estacionesConLuz(estaciones.map((e) => e.id)).size > 0}
          />
        ) : null}
        {/* Atajos de teclado y su hoja (`?`), salvo que se hayan apagado en /sistema. */}
        {dentro && atajosActivos(almacen.get(COOKIE_ATAJOS)?.value) ? <AtajosTeclado /> : null}
        {/* Lo que dejó dicho la última acción («Tarea borrada. Deshacer»); solo con sesión. */}
        {dentro ? <AvisoDeLaAccion /> : null}
        {demo || mirando ? <GuardaDemo soloVer={mirando} /> : null}
        {/* Tocar fuera cierra la explicación abierta tras un «?». */}
        <CerrarAyudas />
        {/* Con HTTPS o en localhost, la página propia cuando no se llega a la web (src/lib/aplicacion.ts). */}
        <RegistroServiceWorker />
      </body>
    </html>
  );
}
