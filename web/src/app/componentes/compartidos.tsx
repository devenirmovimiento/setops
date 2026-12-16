// Piezas que se repiten en todas las pantallas: el resultado de una acción, la ayuda de una
// sección, el estado vacío, lo que no se puede usar ahora y la sección con su título (la
// insignia es `Chip`, chip.tsx; el aviso, `Aviso`, aviso.tsx). Sin hooks ni "use client": sirven igual en el servidor y dentro de un
// formulario del navegador. `Seccion` obedece a la vista de la página (src/lib/vistas-estado.ts),
// que en el navegador no hay: allí se pinta entera. Sus clases están en
// src/app/estilos/componentes/mensajes.css y se enseñan en /referencia/componentes.

import { isValidElement, type ReactNode } from "react";
import type { Vista } from "@/lib/vista";
import { visibilidad } from "@/lib/vistas-claves";
import { claveDeSeccion, editandoVista, estadoVista } from "@/lib/vistas-estado";
import { Aviso } from "./aviso";
import { Ilustracion, type ClaveIlustracion } from "./ilustracion";
import { ControlesSeccion } from "./controles-vista";
import { Plegable } from "./plegable";
import { CabeceraVacioShadcn, DibujoVacioShadcn, VacioShadcn } from "./bardioc";

/** Atributos `data-*` que se pasan tal cual al elemento (los usan los tests y el e2e). */
type AtributosData = { [k: `data-${string}`]: string | number | boolean | undefined };

/** Lo que devuelve una acción de servidor y se le enseña a la persona. */
export interface ResultadoAccion {
  ok: boolean;
  mensaje: string;
  /** Errores sueltos (p. ej. uno por campo), en lista bajo el mensaje. */
  errores?: readonly { campo?: string; mensaje: string }[];
}

/**
 * Resultado de una acción: una región `status` que está siempre en la página (vacía hasta
 * que llega algo), para que el lector de pantalla anuncie el resultado al llegar y no al
 * pintarse la página. Variante «bien» o «mal», con texto además del color, y la lista de
 * errores si la hay. Mientras se envía no se enseña el resultado anterior: si hay
 * `esperando`, se enseña eso.
 */
export function MensajeResultado({
  resultado,
  enviando = false,
  esperando,
  id,
  children,
}: {
  resultado: ResultadoAccion | null | undefined;
  enviando?: boolean;
  /** Lo que se dice mientras se envía («Enviando la prueba…»). */
  esperando?: ReactNode;
  /** `id` del párrafo del mensaje, para un `aria-describedby`. */
  id?: string;
  /** Algo más que acompaña al resultado (p. ej. un aviso del nombre repetido). */
  children?: ReactNode;
}) {
  const visible = resultado && !enviando ? resultado : null;
  return (
    <div role="status" className="region-resultado">
      {enviando && esperando ? (
        <Aviso tono="info" data-resultado="esperando">
          {esperando}
        </Aviso>
      ) : visible ? (
        <>
          <Aviso tono={visible.ok ? "exito" : "peligro"} data-resultado={visible.ok ? "bien" : "mal"}>
            <p id={id}>{visible.mensaje}</p>
            {visible.errores?.length ? (
              <ul>
                {visible.errores.map((e) => (
                  <li key={`${e.campo ?? ""}-${e.mensaje}`}>{e.mensaje}</li>
                ))}
              </ul>
            ) : null}
          </Aviso>
          {children}
        </>
      ) : null}
    </div>
  );
}

/**
 * Ayuda de una sección: qué es y para qué sirve. No es un estado: para «no hay nada» está
 * `EstadoVacio`. La `larga` no sale con `vista="diario"` (la subsección del día a día); sin
 * `vista`, sale siempre.
 */
export function Ayuda({
  children,
  larga = false,
  vista,
  ...data
}: {
  children?: ReactNode;
  larga?: boolean;
  vista?: Vista;
} & AtributosData) {
  if (larga && vista === "diario") return null;
  return (
    <p className="ayuda-seccion" data-ayuda-seccion {...data}>
      {children}
    </p>
  );
}

/**
 * Por qué está vacío: «todavía» no hay nada (lo normal al empezar) o no hay nada «con este
 * filtro» (hay datos, pero ninguno pasa lo elegido). Lo que no se puede ahora no es un estado
 * vacío: es `NoDisponible`.
 */
export type MotivoVacio = "todavia" | "filtro";

/**
 * Estado vacío: aquí no hay nada (ni datos, ni cultivos, ni eventos…). `children` dice por
 * qué; `para`, para qué sirve la pantalla o el bloque, y `accion`, la primera acción (un
 * botón o un enlace con clase `boton`): si hay algo que hacer para salir del vacío, va.
 * Sin `para`, `accion` ni `dibujo` es un párrafo (dentro de una tabla, una lista o una
 * tarjeta); con alguno, un bloque con el dibujo (`dibujo`, una escena o una especie de
 * ilustracion.tsx; por defecto «sin datos», y ninguno con `motivo="filtro"` o `dibujo={null}`)
 * y al lado los tres textos en ese orden. Lleva `data-vacio` con su `motivo`.
 *
 * Es el `Empty` de las primitivas de shadcn de @bardioc/ui (web/README.md, «Componentes de
 * Bardioc»), con su `EmptyMedia` para el dibujo y su `EmptyHeader` para los textos: todos son
 * `<div>`, así que no mete ningún título en la página (el `Empty` de Bardioc pone siempre un
 * `<h2>`). Los textos siguen siendo párrafos, no su `EmptyTitle` ni su `EmptyDescription`
 * (dos `<div>`): son frases, no un título. El aspecto (recuadro discontinuo, texto a la
 * izquierda) es el de la web: `estilos/componentes/mensajes.css` y `ayuda.css`.
 */
export function EstadoVacio({
  children,
  para,
  accion,
  dibujo,
  motivo = "todavia",
  ...data
}: {
  children?: ReactNode;
  para?: ReactNode;
  accion?: ReactNode;
  dibujo?: ClaveIlustracion | null;
  motivo?: MotivoVacio;
} & AtributosData) {
  if (!para && !accion && !dibujo) {
    return (
      <VacioShadcn className="vacio" data-vacio={motivo} {...data}>
        <p>{children}</p>
      </VacioShadcn>
    );
  }
  const escena = dibujo === undefined ? (motivo === "filtro" ? null : "sin-datos") : dibujo;
  return (
    <VacioShadcn className="vacio vacio-completo" data-vacio={motivo} {...data}>
      {escena ? (
        <DibujoVacioShadcn>
          <Ilustracion nombre={escena} tamano="grande" />
        </DibujoVacioShadcn>
      ) : null}
      <CabeceraVacioShadcn className="vacio-texto">
        {para ? <p className="vacio-para">{para}</p> : null}
        {children ? <p>{children}</p> : null}
        {accion ? <p className="fila">{accion}</p> : null}
      </CabeceraVacioShadcn>
    </VacioShadcn>
  );
}

/**
 * Lo que la sección haría y ahora no se puede (firmware sin la capacidad, estación que no
 * responde…), con el porqué. Ni ayuda ni estado vacío.
 */
export function NoDisponible({ children, ...data }: { children?: ReactNode } & AtributosData) {
  return (
    <p className="no-disponible" data-no-disponible {...data}>
      {children}
    </p>
  );
}

/** ¿Pinta algo esta ayuda? Una `Ayuda larga` en la subsección del día a día no sale. */
function hayAyuda(ayuda: ReactNode): boolean {
  if (ayuda === null || ayuda === undefined || ayuda === false || ayuda === "") return false;
  if (isValidElement<{ larga?: boolean; vista?: Vista }>(ayuda) && ayuda.type === Ayuda) {
    return !(ayuda.props.larga && ayuda.props.vista === "diario");
  }
  return true;
}

/** El título en texto, para las etiquetas de los controles de la vista. */
function textoDe(nodo: ReactNode): string {
  if (typeof nodo === "string" || typeof nodo === "number") return String(nodo);
  if (Array.isArray(nodo)) return nodo.map(textoDe).join("");
  if (isValidElement<{ children?: ReactNode }>(nodo)) return textoDe(nodo.props.children);
  return "";
}

/**
 * El «?» que pliega una explicación: un `Plegable` (forma `ayuda`) sin contenido cuyo resumen
 * abre y cierra la explicación, que va a su lado (`.ayuda-plegable`; la hoja la esconde
 * mientras el «?» esté cerrado: estilos/componentes/ayuda.css). Sin JavaScript: el navegador
 * abre y cierra el `<details>`, con el teclado también, y dice si está desplegado. Sin hoja de
 * estilos (o en un navegador sin `:has()`), la explicación se ve siempre. `texto` va a la
 * vista junto al «?»; si no, el nombre es solo para lectores de pantalla.
 */
function InterruptorAyuda({ nombre, controla, texto }: { nombre: string; controla?: string; texto?: string }) {
  return (
    <Plegable
      forma="ayuda"
      data-interruptor-ayuda=""
      propsResumen={controla ? { "aria-controls": controla } : undefined}
      resumen={
        <>
          <span className="boton-ayuda" aria-hidden="true">
            ?
          </span>
          {texto ? <span>{texto}</span> : <span className="solo-lector">{nombre}</span>}
        </>
      }
    />
  );
}

/**
 * Una explicación larga dentro de un bloque que no es una `Seccion` (un grupo de un
 * formulario, el pie de una tabla): tras un «?» con `resumen` («Cómo funciona») en las vistas
 * que pliegan las explicaciones, y abierta en las demás. Quién pliega lo dice `<html
 * data-explicaciones="plegadas">`, que pone el layout con la vista del navegador: así sirve
 * igual en el servidor y dentro de un formulario del navegador. Para una sección entera, su
 * `ayuda`; para variables de entorno y rutas, un `Plegable` «Detalles técnicos».
 */
export function Explicacion({ resumen = "Cómo funciona", children, ...data }: { resumen?: string; children?: ReactNode } & AtributosData) {
  return (
    <div className="explicacion" data-explicacion="" {...data}>
      <InterruptorAyuda nombre={resumen} texto={resumen} />
      <div className="ayuda-plegable">{children}</div>
    </div>
  );
}

/**
 * Lo que solo necesita quien instala o mantiene la web (variables de entorno, rutas de
 * archivos, la documentación del repositorio): plegado tras «Detalles técnicos» en cualquier
 * vista, para que una página de ajustes no se lea como un manual.
 */
export function DetallesTecnicos({ children, ...data }: { children?: ReactNode } & AtributosData) {
  return (
    <Plegable forma="discreto" resumen="Detalles técnicos" {...data}>
      {children}
    </Plegable>
  );
}

/**
 * Sección de una página: `<section id>` (el ancla de sus enlaces y del índice), su título,
 * las acciones a la derecha del título, la ayuda debajo y su contenido. En el panel de una
 * estación el `id` es el de su entrada en src/lib/secciones-estacion.ts.
 *
 * **Vistas** (web/README.md, «Vistas»): la sección se puede ocultar entera, o solo sus datos
 * (`children`) o su explicación (`ayuda`), con la clave `seccion:<ámbito de la página>/<id>`
 * (o la `clave` que se le dé; `clave={false}`, nunca). Lo oculto no se pinta (no es CSS); en
 * «Editar vista» salen sus casillas y lo oculto, rayado. Si la vista pliega las explicaciones
 * («Por defecto» de fábrica), la `ayuda` va tras un «?» junto al título que la despliega en su
 * sitio. Lee la vista que la página cargó con `cargarVista()`; sin ella (un test, el catálogo)
 * se pinta todo, abierto, como siempre.
 */
export function Seccion({
  id,
  clave,
  titulo,
  nivel = 2,
  acciones,
  ayuda,
  ayudaAbajo = false,
  tituloSoloLector = false,
  idTitulo,
  etiquetadaPorTitulo = false,
  cabeza: formaCabeza,
  enTarjeta = false,
  className: claseSeccion,
  children,
  ...data
}: {
  id?: string;
  /** La clave en las vistas, sin `seccion:` (`estacion/ahora/pausa`); por defecto, `<ámbito>/<id>`. `false`: no se oculta. */
  clave?: string | false;
  titulo: ReactNode;
  /** `h1` solo para la primera de la página. */
  nivel?: 1 | 2 | 3;
  acciones?: ReactNode;
  /** La explicación de cómo leer la sección (una `Ayuda`): en las vistas, «Explicación». */
  ayuda?: ReactNode;
  /** La explicación va debajo de los datos (la leyenda de unas gráficas), no bajo el título; plegada tras su «?», bajo el título. */
  ayudaAbajo?: boolean;
  /** El título solo para los lectores de pantalla (la sección «Ahora» de una estación, la introducción de una página); en «Editar vista» se ve. */
  tituloSoloLector?: boolean;
  /** `id` del título (para un `aria-labelledby`). */
  idTitulo?: string;
  /** La `<section>` lleva `aria-labelledby` con el `idTitulo` (los bloques repetidos de `Bloque`). */
  etiquetadaPorTitulo?: boolean;
  /** La fila del título con sus acciones: la de una sección o la de una tarjeta (`CabeceraTarjeta`); con `enTarjeta`, la de tarjeta. */
  cabeza?: "seccion" | "tarjeta";
  /** La sección es una tarjeta (`Tarjeta`, tarjeta.tsx): su caja y su cabecera. */
  enTarjeta?: boolean;
  className?: string;
  /** Los datos de la sección: en las vistas, «Datos». */
  children?: ReactNode;
} & AtributosData) {
  const estado = estadoVista();
  const claveVista = claveDeSeccion(id, clave, estado);
  const ve = visibilidad(estado.ocultos, claveVista);
  const className = [enTarjeta ? "tarjeta" : null, claseSeccion].filter(Boolean).join(" ") || undefined;
  const cabezaFila = (formaCabeza ?? (enTarjeta ? "tarjeta" : "seccion")) === "tarjeta" ? "tarjeta-cabecera fila" : "titulo-seccion";
  const editando = claveVista !== null && editandoVista(estado);
  const etiqueta = etiquetadaPorTitulo && idTitulo ? idTitulo : undefined;
  if (!editando && !ve.seccion) return null;
  const Titulo = `h${nivel}` as const;
  // Al editar la vista, el título se ve aunque sea solo para lectores: es lo que se marca.
  const claseTitulo = tituloSoloLector && !editando ? "solo-lector" : undefined;
  const conAyuda = hayAyuda(ayuda);
  const conDatos = children !== null && children !== undefined && children !== false;
  // La vista pliega las explicaciones (src/lib/vistas-claves.ts, `plegaExplicaciones`): la
  // ayuda va tras el «?» del título, que la despliega en su sitio. Al editar la vista, abierta.
  const plegada = !editando && conAyuda && ve.explicacion && estado.plegarExplicaciones;
  const nombre = textoDe(titulo) || id || "esta sección";
  const idAyuda = plegada && id ? `${id}-explicacion` : undefined;
  const elTitulo = (
    <Titulo className={claseTitulo} id={idTitulo}>
      {titulo}
    </Titulo>
  );
  const cabeza =
    acciones || plegada ? (
      <div className={cabezaFila}>
        {elTitulo}
        {plegada ? (
          <InterruptorAyuda
            nombre={`Explicación de «${nombre}»`}
            controla={idAyuda}
            // Sin título a la vista (el de la sección es solo para lectores), el «?» lleva texto.
            texto={tituloSoloLector ? "Cómo funciona" : undefined}
          />
        ) : null}
        {acciones}
      </div>
    ) : (
      elTitulo
    );
  if (!editando) {
    const laAyuda = !ve.explicacion ? null : plegada ? (
      <div className="ayuda-plegable" id={idAyuda} data-ayuda-plegable="">
        {ayuda}
      </div>
    ) : (
      ayuda
    );
    // Plegada, la explicación sale bajo el título aunque vaya abajo: junto al «?» que la abre.
    const abajo = ayudaAbajo && !plegada;
    return (
      <section id={id} className={className} aria-labelledby={etiqueta} {...data}>
        {cabeza}
        {!abajo ? laAyuda : null}
        {ve.datos ? children : null}
        {abajo ? laAyuda : null}
      </section>
    );
  }
  // «Editar vista»: todo se pinta, con sus casillas, y lo oculto rayado (vistas.css).
  const clases = ["vista-editable", ve.seccion ? null : "vista-oculto", className].filter(Boolean).join(" ");
  const atenuar = (visible: boolean, parte: string, nodo: ReactNode) =>
    visible ? nodo : (
      <div className="vista-oculto" data-vista-oculto={parte}>
        {nodo}
      </div>
    );
  return (
    <section id={id} className={clases} aria-labelledby={etiqueta} data-vista-clave={claveVista} data-vista-oculta={ve.seccion ? undefined : ""} {...data}>
      {cabeza}
      <ControlesSeccion
        vista={estado.vista!.id}
        clave={claveVista}
        visibilidad={ve}
        conDatos={conDatos}
        conExplicacion={conAyuda}
        nombre={nombre}
      />
      {conAyuda && !ayudaAbajo ? atenuar(ve.explicacion, "explicacion", ayuda) : null}
      {conDatos ? atenuar(ve.datos, "datos", children) : null}
      {conAyuda && ayudaAbajo ? atenuar(ve.explicacion, "explicacion", ayuda) : null}
    </section>
  );
}
