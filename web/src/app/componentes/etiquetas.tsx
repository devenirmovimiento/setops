// Etiquetas imprimibles con QR (src/lib/etiquetas.ts) y el propio QR (src/lib/qr.ts).
// Sin estado ni JavaScript en el navegador: el QR es un SVG que se pinta en el servidor.

import type { CSSProperties, ReactNode } from "react";
import { BotonImprimir } from "./formularios-inventario";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { MARGEN_QR, generarQr, trazadoQr } from "@/lib/qr";
import { porHoja, type DatosEtiqueta, type FormatoEtiqueta } from "@/lib/etiquetas";

/**
 * Un código QR como SVG: módulos oscuros sobre claro, con su margen, también en el tema
 * oscuro (un QR invertido no lo leen todos los móviles). `etiqueta` es su texto alternativo.
 */
export function CodigoQr({ texto, etiqueta, className }: { texto: string; etiqueta: string; className?: string }) {
  const qr = generarQr(texto);
  const lado = qr.tamano + 2 * MARGEN_QR;
  return (
    <svg
      className={className ? `codigo-qr ${className}` : "codigo-qr"}
      viewBox={`0 0 ${lado} ${lado}`}
      role="img"
      aria-label={etiqueta}
      shapeRendering="crispEdges"
      data-qr={texto}
      data-qr-version={qr.version}
    >
      <rect className="fondo-qr" width={lado} height={lado} />
      <path className="modulos-qr" d={trazadoQr(qr)} />
    </svg>
  );
}

/** Una etiqueta: el QR a la izquierda y, a su lado, el nombre y sus datos. */
export function Etiqueta({ datos }: { datos: DatosEtiqueta }) {
  return (
    <article className="etiqueta" data-etiqueta={datos.clave}>
      <CodigoQr texto={datos.url} etiqueta={`Código QR que abre «${datos.titulo}»`} />
      <div className="etiqueta-texto">
        <strong className="etiqueta-titulo">{datos.titulo}</strong>
        {datos.lineas.map((l, i) => (
          <span key={i} className="etiqueta-linea">
            {l}
          </span>
        ))}
      </div>
    </article>
  );
}

/**
 * Las etiquetas repartidas en hojas A4 del formato elegido, en su tamaño real (en mm): en
 * pantalla, como vista previa; al imprimir, cada hoja en su página y nada más de la web.
 */
export function HojasEtiquetas({ etiquetas, formato }: { etiquetas: readonly DatosEtiqueta[]; formato: FormatoEtiqueta }) {
  const n = porHoja(formato);
  const hojas: DatosEtiqueta[][] = [];
  for (let i = 0; i < etiquetas.length; i += n) hojas.push(etiquetas.slice(i, i + n));
  // Solo números en línea (en mm y en etiquetas); las unidades las pone la hoja de estilos.
  const medidas = {
    "--ancho": formato.ancho_mm,
    "--alto": formato.alto_mm,
    "--columnas": formato.columnas,
    "--filas": formato.filas,
  } as CSSProperties;
  return (
    <div
      className="hojas-etiquetas"
      data-formato={formato.id}
      data-hojas={hojas.length}
      // En pantallas estrechas la hoja A4 en tamaño real se desplaza de lado: tiene que poder
      // alcanzarse con el teclado.
      tabIndex={0}
      role="region"
      aria-label={hojas.length === 1 ? "Vista previa de la hoja de etiquetas" : `Vista previa de las ${hojas.length} hojas de etiquetas`}
    >
      {hojas.map((hoja, i) => (
        <div
          key={i}
          className={formato.recortable ? "hoja-etiquetas recortable" : "hoja-etiquetas"}
          style={medidas}
          role="group"
          aria-label={`Hoja ${i + 1} de ${hojas.length}: ${hoja.length} ${hoja.length === 1 ? "etiqueta" : "etiquetas"}`}
        >
          {hoja.map((e, j) => (
            <Etiqueta key={`${e.clave}-${j}`} datos={e} />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Formato de las hojas (y copias, si se dan) y el botón de imprimir. Es un formulario GET a
 * la propia página: funciona sin JavaScript; `ocultos` conserva lo demás de la dirección.
 */
export function OpcionesImpresion({
  accion,
  formato,
  formatos,
  copias,
  ocultos = {},
  children,
}: {
  accion: string;
  formato: FormatoEtiqueta;
  formatos: readonly FormatoEtiqueta[];
  /** Copias de la etiqueta; sin él no sale el campo (la hoja de varias). */
  copias?: number;
  ocultos?: Record<string, string>;
  children?: ReactNode;
}) {
  return (
    <form method="get" action={accion} className="opciones-etiquetas" data-opciones-etiquetas>
      {Object.entries(ocultos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      <div className="campos">
        <Campo etiqueta="Formato" ayuda={formato.descripcion}>
          <select id="formato-etiqueta" name="formato" defaultValue={formato.id}>
            {formatos.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nombre}
              </option>
            ))}
          </select>
        </Campo>
        {copias !== undefined ? (
          <Campo etiqueta="Copias" ayuda={`Hasta ${porHoja(formato)}, una hoja.`}>
            <input
              id="copias-etiqueta"
              name="copias"
              type="number"
              min={1}
              max={porHoja(formato)}
              defaultValue={copias}
              className="corto"
            />
          </Campo>
        ) : null}
      </div>
      <div className="fila">
        <Boton type="submit" variante="secundario">
          Ver la hoja
        </Boton>
        <BotonImprimir />
      </div>
    </form>
  );
}
