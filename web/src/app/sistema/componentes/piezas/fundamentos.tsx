import type { CSSProperties, ReactNode } from "react";
import { Ejemplo, Pieza } from "../pieza";

// Los tokens de src/app/estilos/variables.css, en grupos. `tests/catalogo.test.ts` comprueba
// que aquí están todos los de :root: uno nuevo en la hoja se añade también aquí.

/** Colores, por grupos, con para qué sirve cada uno. */
export const GRUPOS_COLOR: readonly { titulo: string; tokens: readonly (readonly [string, string])[] }[] = [
  {
    titulo: "Superficies y texto",
    tokens: [
      ["fondo", "fondo de la página"],
      ["papel", "tarjetas, secciones y campos"],
      ["tinta", "texto principal"],
      ["suave", "texto secundario"],
      ["borde", "bordes finos"],
      ["borde-campo", "borde de campos y botones (3:1)"],
    ],
  },
  {
    titulo: "Acento y estados",
    tokens: [
      ["musgo", "acento, botón principal y «bien»"],
      ["musgo-claro", "fondo de lo que va bien"],
      ["sobre-musgo", "texto sobre musgo"],
      ["ambar", "aviso"],
      ["ambar-claro", "fondo de un aviso"],
      ["rojo", "grave y peligro"],
      ["rojo-claro", "fondo de lo grave"],
    ],
  },
  {
    titulo: "Series de las gráficas",
    tokens: [
      ["serie-hr", "humedad relativa"],
      ["serie-co2", "CO₂"],
      ["serie-temp", "temperatura"],
      ["serie-vpd", "VPD"],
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

/** Escala de letra: la de siempre y la de la vista de pared, que crece con la ventana. */
export const LETRAS = [
  "letra-minima",
  "letra-pequena",
  "letra-base",
  "letra-titulo",
  "letra-grande",
  "letra-pared-texto",
  "letra-pared-titulo",
  "letra-pared-cifra",
] as const;

export const ESPACIOS = ["espacio-1", "espacio-2", "espacio-3", "espacio-4", "espacio-5", "espacio-6", "espacio-7"] as const;

export const RADIOS = ["radio-pequeno", "radio", "radio-pildora"] as const;

/** Medidas sueltas y movimiento: se enseñan con su nombre y para qué sirven. */
export const OTROS_TOKENS: readonly (readonly [string, string])[] = [
  ["alto-nav-inferior", "alto de la navegación de abajo del móvil"],
  ["ancho-max-grafica", "ancho máximo de una gráfica"],
  ["ancho-max-esquema", "ancho máximo de un esquema de conexión"],
  ["mov-rapido", "duración corta (un botón, un resaltado)"],
  ["mov", "duración normal (algo que entra o sale)"],
  ["curva", "curva de todas las transiciones"],
];

/** Las sombras que usa la web: todavía sin token propio, cada una escrita en su hoja. */
const SOMBRAS: readonly (readonly [string, string])[] = [
  ["baja", "el aviso temporal y lo que se puede arrastrar (14 %)"],
  ["media", "la ayuda desplegada de un «?» (18 %)"],
  ["alta", "el botón de acción del móvil (24 %)"],
];

/** Un estilo en línea que solo apunta a un token: `--muestra: var(--musgo)`. */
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
          Los tokens de <code>estilos/variables.css</code>: los colores (cada uno con su par claro y oscuro, por{" "}
          <code>light-dark()</code>) y las escalas de letra, espacio y radio. Fuera de esa hoja no se escriben colores
          ni medidas de esas tres cosas a mano (<code>tests/escalas.test.ts</code>). Las muestras de cada tema se pintan
          con su <code>color-scheme</code>, así que se ven las dos sea cual sea el tema de la página.
        </>
      }
    >
      {GRUPOS_COLOR.map((g) => (
        <Ejemplo key={g.titulo} nombre={g.titulo}>
          <DosTemas>
            {(tema) => (
              <ul className="muestras-color">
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
          <ul className="muestras-escala">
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
          <ul className="muestras-escala">
            {ESPACIOS.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-espacio" style={muestra(token)} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Radios">
          <ul className="muestras-escala">
            {RADIOS.map((token) => (
              <li key={token} data-token={token}>
                <code>--{token}</code>
                <span className="muestra-radio" data-paso={token} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </Ejemplo>
        <Ejemplo nombre="Sombras (sin token todavía)">
          <DosTemas>
            {() => (
              <ul className="muestras-sombra">
                {SOMBRAS.map(([paso, uso]) => (
                  <li key={paso} className="muestra-sombra" data-paso={paso}>
                    <strong>{paso}</strong>
                    <span className="meta">{uso}</span>
                  </li>
                ))}
              </ul>
            )}
          </DosTemas>
        </Ejemplo>
        <Ejemplo nombre="Medidas y movimiento">
          <dl className="muestras-otros">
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
