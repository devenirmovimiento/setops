import type { CSSProperties, ReactNode } from "react";
import { Ejemplo, Pieza } from "../pieza";

// Los tokens de src/app/estilos/variables.css, en grupos. `tests/catalogo.test.ts` comprueba
// que aquí están todos los de :root: uno nuevo en la hoja se añade también aquí.

type Grupo = { titulo: string; tokens: readonly (readonly [string, string])[] };

/**
 * La paleta (src/lib/paleta.ts), por grupos, con para qué sirve cada color. Los tonos crudos
 * (los dos primeros grupos) solo los usa variables.css; las hojas usan la capa semántica.
 */
export const GRUPOS_COLOR: readonly Grupo[] = [
  {
    titulo: "Paleta: superficies y texto",
    tokens: [
      ["fondo", "fondo de la página (crema tostado; de noche, «invernadero»)"],
      ["papel", "tarjetas, secciones y campos"],
      ["hundido", "lo hundido dentro de una tarjeta"],
      ["elevado", "lo que flota encima (diálogos, menús)"],
      ["tinta", "texto principal"],
      ["suave", "texto secundario"],
      ["borde", "bordes finos"],
      ["borde-campo", "borde de campos y botones (3:1)"],
    ],
  },
  {
    titulo: "Paleta: acento y estados",
    tokens: [
      ["primario", "acción, lo elegido y «en consigna» (el azul de Home Assistant)"],
      ["primario-claro", "fondo de lo elegido"],
      ["sobre-primario", "texto sobre primario"],
      ["vinculo", "enlaces y anillo de foco"],
      ["verde", "lo que va bien"],
      ["verde-claro", "fondo de lo que va bien"],
      ["ambar", "aviso"],
      ["ambar-claro", "fondo de un aviso"],
      ["rojo", "grave y peligro"],
      ["rojo-claro", "fondo de lo grave"],
      ["azul", "información"],
      ["azul-claro", "fondo de una información"],
      ["icono-fondo", "fondo del icono de setops"],
      ["icono-sombrero", "sombrero de la seta del icono"],
      ["icono-pie", "pie de la seta del icono"],
    ],
  },
  {
    titulo: "Un color por magnitud (tesela, gráfica, línea de vida, icono)",
    tokens: [
      ["serie-hr", "humedad relativa"],
      ["serie-co2", "CO₂"],
      ["serie-temp", "temperatura"],
      ["serie-vpd", "VPD"],
    ],
  },
  {
    titulo: "Un color por tipo de luz (esquema de la caja, lista de salidas, uso)",
    tokens: [
      ["luz-azul", "luz azul"],
      ["luz-roja", "luz roja"],
      ["luz-calida", "luz blanca cálida"],
      ["luz-fria", "luz blanca fría"],
    ],
  },
  {
    titulo: "Categorías (una caja, un cultivo, una especie, un tipo de evento)",
    tokens: [
      ["categoria-1", "la primera"],
      ["categoria-2", "la segunda"],
      ["categoria-3", "la tercera"],
      ["categoria-4", "la cuarta"],
    ],
  },
  {
    titulo: "Mapa de calor",
    tokens: [
      ["calor-1", "paso 1, el más bajo"],
      ["calor-2", "paso 2"],
      ["calor-3", "paso 3"],
      ["calor-4", "paso 4"],
      ["calor-5", "paso 5, el más alto"],
    ],
  },
  {
    titulo: "Cables de los esquemas",
    tokens: [
      ["cable-rojo", "positivo"],
      ["cable-negro", "masa"],
      ["cable-naranja", "cable naranja"],
      ["cable-azul", "cable azul"],
      ["cable-amarillo", "cable amarillo"],
      ["cable-verde", "cable verde"],
      ["cable-violeta", "cable violeta"],
      ["cable-gris", "cable gris"],
      ["cable-marron", "cable marrón"],
    ],
  },
  {
    titulo: "Etiquetas con QR (iguales en los dos temas)",
    tokens: [
      ["etiqueta-papel", "papel de la etiqueta"],
      ["etiqueta-tinta", "tinta de la etiqueta"],
    ],
  },
];

/** La capa semántica de colores: lo que usan las hojas, cada uno un alias de la paleta. */
export const GRUPOS_SEMANTICOS: readonly Grupo[] = [
  {
    titulo: "Acento",
    tokens: [
      ["acento", "acción (botón principal), lo elegido o activo"],
      ["acento-fondo", "fondo de lo elegido"],
      ["sobre-acento", "texto sobre el acento"],
      ["acento-hover", "botón principal con el puntero encima"],
      ["enlace", "enlaces"],
      ["foco", "anillo de foco"],
      ["consigna", "«en consigna»: objetivo de las gráficas"],
      ["consigna-fondo", "banda de consigna de las gráficas"],
    ],
  },
  {
    titulo: "Estados",
    tokens: [
      ["exito", "bien, encendido, hecho"],
      ["exito-fondo", "fondo de lo que va bien"],
      ["exito-borde", "borde de lo que va bien"],
      ["aviso", "aviso"],
      ["aviso-fondo", "fondo de un aviso"],
      ["aviso-borde", "borde de un aviso"],
      ["peligro", "grave, error, peligro"],
      ["peligro-fondo", "fondo de lo grave"],
      ["peligro-borde", "borde de lo grave"],
      ["peligro-hover", "botón de peligro con el puntero encima"],
      ["info", "información"],
      ["info-fondo", "fondo de una información"],
      ["info-borde", "borde de una información"],
    ],
  },
  {
    titulo: "Superficies",
    tokens: [
      ["superficie-fondo", "la página"],
      ["superficie-papel", "tarjetas, campos, gráficas"],
      ["superficie-hundida", "lo hundido dentro de una tarjeta"],
      ["superficie-elevada", "diálogos, menús, avisos temporales"],
      ["superficie-invertida", "la franja de la demo"],
      ["velo", "detrás de un diálogo"],
      ["velo-ligero", "detrás del panel derecho"],
    ],
  },
  {
    titulo: "Texto y bordes",
    tokens: [
      ["texto", "texto principal"],
      ["texto-secundario", "meta, ayudas, ejes"],
      ["texto-tenue", "lo desactivado"],
      ["texto-invertido", "sobre un color oscuro o saturado"],
      ["borde-sutil", "tarjetas y separadores"],
      ["borde-control", "campos y botones (3:1)"],
    ],
  },
];

/** Sombras: de elevación, de menos a más, y los anillos y marcas que se dibujan con sombra. */
export const SOMBRAS: readonly (readonly [string, string])[] = [
  ["sombra-1", "lo que se arrastra y el aviso temporal"],
  ["sombra-2", "la ayuda desplegada de un «?»"],
  ["sombra-3", "el menú «⋯» de la cabecera de sección, en el móvil"],
  ["sombra-anillo", "anillo fino (una etiqueta, una celda sin dato)"],
  ["sombra-anillo-control", "anillo del color de los controles"],
  ["sombra-anillo-acento", "anillo de lo elegido"],
  ["sombra-seleccion", "anillo ancho de lo elegido (una foto)"],
  ["sombra-foco-relleno", "línea interior del foco sobre un botón relleno"],
  ["sombra-marca-lateral", "raya a la izquierda (el cultivo en curso)"],
  ["sombra-marca-encima", "raya encima (dónde se suelta)"],
];

/** Capas (z-index) con nombre, de abajo arriba. */
export const CAPAS: readonly (readonly [string, string])[] = [
  ["capa-base", "dentro de un componente: lo de debajo"],
  ["capa-resalte", "dentro de un componente: lo resaltado"],
  ["capa-linea", "dentro de un componente: la línea de hoy"],
  ["capa-rotulo", "dentro de un componente: el rótulo fijo"],
  ["capa-esquina", "dentro de un componente: lo fijo en dos sentidos, encima del rótulo"],
  ["capa-saltar", "«Saltar al contenido»"],
  ["capa-cabecera", "la cabecera de sección pegada arriba"],
  ["capa-barra-aplicar", "«Aplicar a la estación» pegada abajo con cambios sin aplicar"],
  ["capa-nav-inferior", "la navegación de abajo del móvil"],
  ["capa-cabecera-menu", "la cabecera con el menú del móvil abierto"],
  ["capa-avisos", "los avisos temporales"],
  ["capa-demo", "la leyenda de la demo"],
  ["capa-demo-guarda", "la guarda de la demo"],
  ["capa-velo", "el velo del panel derecho"],
  ["capa-panel", "el panel derecho"],
];

/** Familias de letra. */
export const FUENTES: readonly (readonly [string, string])[] = [
  ["fuente-texto", "el texto (Roboto, la de Home Assistant)"],
  ["fuente-titulos", "los títulos (Roboto)"],
  ["fuente-datos", "las cifras y los datos (Roboto, con cifras tabulares)"],
  ["fuente-mono", "código y nombres de red (IBM Plex Mono)"],
];

export const PESOS = ["peso-normal", "peso-medio", "peso-fuerte"] as const;

export const INTERLINEAS = [
  "interlinea-nula",
  "interlinea-justa",
  "interlinea-titulo",
  "interlinea-compacta",
  "interlinea-media",
  "interlinea-lectura",
  "interlinea-texto",
  "interlinea-holgada",
] as const;

export const GROSORES = ["grosor-fino", "grosor-medio", "grosor-grueso", "grosor-marca"] as const;

/** Escala de letra: la de siempre y la de la vista de pared, que crece con la ventana. */
export const LETRAS = [
  "letra-minima",
  "letra-pequena",
  "letra-base",
  "letra-titulo",
  "letra-grande",
  "letra-cifra",
  "letra-pared-texto",
  "letra-pared-titulo",
  "letra-pared-mosaico",
  "letra-pared-cifra",
] as const;

export const ESPACIOS = ["espacio-1", "espacio-2", "espacio-3", "espacio-4", "espacio-5", "espacio-6", "espacio-7", "espacio-8", "espacio-9"] as const;

export const RADIOS = ["radio-pequeno", "radio", "radio-pildora"] as const;

/** Medidas sueltas y movimiento: se enseñan con su nombre y para qué sirven. */
export const OTROS_TOKENS: readonly (readonly [string, string])[] = [
  ["toque-min", "zona táctil mínima"],
  ["espaciado-rotulo", "espaciado de los rótulos en versalitas (HUMEDAD, CO₂)"],
  ["ancho-lectura", "ancho de página de lectura (unos 70 caracteres) y tope de un párrafo, un aviso o un formulario"],
  ["ancho-datos", "ancho de página de datos: todo el ancho útil (a 2560 px llega al borde); el tope solo se nota en ventanas aún más anchas"],
  ["ancho-sin-barra", "tope del ancho de datos en una página sin la barra lateral (la portada de promoción)"],
  ["ancho-max-grafica", "ancho máximo de una gráfica"],
  ["ancho-max-esquema", "ancho máximo de un esquema de conexión"],
  ["alto-nav-inferior", "alto de la navegación de abajo del móvil"],
  ["alto-contador", "alto del contador de la barra"],
  ["alto-contador-plegado", "alto del contador con la barra plegada"],
  ["alto-muestra-calor", "alto de la muestra de la leyenda del mapa de calor"],
  ["mov-rapido", "duración corta (un botón, un resaltado, marcar una tarea)"],
  ["mov", "duración normal (algo que entra o sale: el panel, una pestaña, una tarjeta que se pliega)"],
  ["mov-destello", "lo que tarda en apagarse el destello de una lectura en vivo que cambia"],
  ["mov-pulso", "un latido del punto de «conectada»"],
  ["mov-retenido", "la espera de un cambio que no debe ocurrir mientras se pulsa; se cancela al soltar"],
  ["curva", "curva de entrada de todas las transiciones (frena al llegar)"],
  ["curva-salida", "curva de lo que se va (acelera al irse)"],
];

/** Un estilo en línea que solo apunta a un token: `--muestra: var(--acento)`. */
const muestra = (token: string) => ({ "--muestra": `var(--${token})` }) as CSSProperties;

/** Lo mismo en los dos temas, uno al lado del otro, sea cual sea el de la página. */
function DosTemas({ children }: { children: (tema: "claro" | "oscuro") => ReactNode }) {
  return (
    <div className="dos-temas">
      {(["claro", "oscuro"] as const).map((tema) => (
        <div key={tema} className="tema-muestra" data-tema-muestra={tema}>
          <p className="meta ejemplo-nombre">Tema {tema}</p>
          {children(tema)}
        </div>
      ))}
    </div>
  );
}

export function CatalogoFundamentos() {
  return (
    <Pieza
      id="fundamentos"
      origen={
        <>
          Los tokens de <code>estilos/variables.css</code>, en dos capas. La paleta (<code>src/lib/paleta.ts</code>,
          cada color con su par claro y oscuro, por <code>light-dark()</code>) y, encima, la capa semántica que usan
          las hojas: colores por función, sombras, capas, letra, grosores y medidas. Fuera de esa hoja no se escriben
          colores, sombras, capas, pesos ni interlineados (<code>tests/paleta.test.ts</code>) ni medidas de letra,
          espacio y radio (<code>tests/escalas.test.ts</code>). Las muestras de cada tema se pintan con su{" "}
          <code>color-scheme</code>, así que se ven las dos sea cual sea el tema de la página.
        </>
      }
    >
      {[...GRUPOS_SEMANTICOS, ...GRUPOS_COLOR].map((g) => (
        <Ejemplo key={g.titulo} nombre={g.titulo}>
          <DosTemas>
            {(tema) => (
              <ul className="muestras-color lista-limpia pila">
                {g.tokens.map(([token, uso]) => (
                  <li key={token} data-token={token} data-tema-token={tema}>
                    <span className="muestra-color" style={muestra(token)} aria-hidden="true" />
                    <code>--{token}</code>
                    <span className="meta">{uso}</span>
                  </li>
                ))}
              </ul>
            )}
          </DosTemas>
        </Ejemplo>
      ))}

      <div className="ejemplos">
        <Ejemplo nombre="Escala de letra">
          <ul className="muestras-escala lista-limpia pila">
            {LETRAS.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-letra" data-paso={token}>
                  Humedad 92 %
                </span>
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Espacios">
          <ul className="muestras-escala lista-limpia pila">
            {ESPACIOS.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-espacio" style={muestra(token)} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Radios">
          <ul className="muestras-escala lista-limpia pila">
            {RADIOS.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-radio" data-paso={token} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Sombras">
          <DosTemas>
            {() => (
              <ul className="lista-limpia pila">
                {SOMBRAS.map(([token, uso]) => (
                  <li key={token} className="muestra-sombra" data-token={token} style={muestra(token)}>
                    <code>--{token}</code>
                    <span className="meta">{uso}</span>
                  </li>
                ))}
              </ul>
            )}
          </DosTemas>
        </Ejemplo>
        <Ejemplo nombre="Familias, pesos e interlineados">
          <ul className="muestras-escala lista-limpia pila">
            {FUENTES.map(([token, uso]) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-fuente" style={muestra(token)}>
                  Humedad 92 %
                </span>
                <span className="meta">{uso}</span>
              </li>
            ))}
            {PESOS.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-peso" style={muestra(token)}>
                  Humedad 92 %
                </span>
              </li>
            ))}
            {INTERLINEAS.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-interlinea" style={muestra(token)}>
                  Humedad 92 %
                </span>
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Grosores de borde">
          <ul className="muestras-escala lista-limpia pila">
            {GROSORES.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-grosor" style={muestra(token)} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Capas">
          <dl className="muestras-otros pila">
            {CAPAS.map(([token, uso]) => (
              <div key={token} data-token={token}>
                <dt>
                  <code>--{token}</code>
                </dt>
                <dd className="meta">{uso}</dd>
              </div>
            ))}
          </dl>
        </Ejemplo>
        <Ejemplo nombre="Medidas y movimiento">
          <dl className="muestras-otros pila">
            {OTROS_TOKENS.map(([token, uso]) => (
              <div key={token} data-token={token}>
                <dt>
                  <code>--{token}</code>
                </dt>
                <dd className="meta">{uso}</dd>
              </div>
            ))}
          </dl>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
