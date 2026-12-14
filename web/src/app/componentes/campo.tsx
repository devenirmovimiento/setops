import { cloneElement, createElement, isValidElement, useId, type AriaAttributes, type ReactElement, type ReactNode } from "react";
import { AreaTextoShadcn, EntradaBardioc } from "./bardioc";

/**
 * Campos de formulario de toda la web. Un campo no se escribe a mano (`className="campo"`): se
 * usa `Campo` (input, select o textarea), `CampoCasilla` (una casilla con su texto al lado) o
 * `GrupoOpciones` con `Opcion` (radios o casillas bajo una leyenda). Lo comprueba
 * `tests/primitivas-boton-campo.test.ts`.
 *
 * El control se pasa como hijo, tal cual (`<input name=… defaultValue=… />`), y el campo le
 * pone lo que lo enlaza con su etiqueta y sus textos: `id` (el suyo, el de la prop `id` o uno
 * nuevo), `aria-describedby` (la ayuda, el error y los que ya trajera), `aria-invalid` si hay
 * error y `required` si es obligatorio. Todo es HTML: funciona sin JavaScript.
 *
 * En `Campo`, un `<input>` de texto (número, fecha, búsqueda…) se pinta con el `Input` de
 * @bardioc/ui y un `<textarea>` con el de sus primitivas de shadcn (web/README.md, «Componentes
 * de Bardioc»): siguen siendo el mismo elemento HTML, con sus atributos. El `<select>`, las
 * casillas, los radios y los archivos se quedan nativos: los de Bardioc son de Radix y sin
 * JavaScript no funcionan.
 */

type PropsControl = Pick<AriaAttributes, "aria-describedby" | "aria-labelledby" | "aria-invalid"> & {
  id?: string;
  required?: boolean;
};

/** El control: un elemento cuyas props acepten las de `PropsControl`. */
type ControlConProps = ReactElement;

/** Lo que comparten los tres: ayuda, error y el estado del campo. */
type PropsComunes = {
  /** Lo que se lee debajo: rango, formato, para qué sirve. */
  ayuda?: ReactNode;
  /** El error de este campo. Lo marca `aria-invalid` y se lee con él. */
  error?: ReactNode;
  /** `cambiado`: tiene un valor que aún no se ha enviado. */
  estado?: "cambiado";
  className?: string;
  /** Lo que va al final del campo, tras la ayuda y el error (un aviso en vivo, un botón). */
  extra?: ReactNode;
};

function unirIds(...ids: (string | false | null | undefined)[]): string | undefined {
  const lista = ids.flatMap((i) => (i ? i.split(/\s+/) : [])).filter(Boolean);
  return lista.length ? [...new Set(lista)].join(" ") : undefined;
}

function clases(base: string, { estado, error, className }: PropsComunes): string {
  return [base, estado, hayError(error) ? "invalido" : null, className].filter(Boolean).join(" ");
}

function hayError(error: ReactNode): boolean {
  return error !== undefined && error !== null && error !== false && error !== "";
}

/** El id del control y de sus textos, y el control con sus atributos puestos. */
function useControl(
  control: ControlConProps,
  { id, ayuda, error, obligatorio, etiquetadoPor }: { id?: string; ayuda?: ReactNode; error?: ReactNode; obligatorio?: boolean; etiquetadoPor?: string },
) {
  const generado = useId();
  if (!isValidElement(control)) throw new Error("Un campo lleva un solo control como hijo.");
  const props = control.props as PropsControl;
  const idControl = id ?? props.id ?? `campo${generado.replace(/[^\w-]/g, "")}`;
  const idAyuda = ayuda ? `${idControl}-ayuda` : undefined;
  const idError = hayError(error) ? `${idControl}-error` : undefined;
  const conProps = cloneElement(control as ReactElement<PropsControl>, {
    id: idControl,
    "aria-describedby": unirIds(props["aria-describedby"], idError, idAyuda),
    "aria-labelledby": unirIds(props["aria-labelledby"], etiquetadoPor),
    "aria-invalid": idError ? true : props["aria-invalid"],
    required: obligatorio || props.required,
  });
  return { idControl, idAyuda, idError, conProps };
}

/** Los `<input>` que no son de texto: se quedan nativos (`Opcion`, `CampoCasilla`, archivos…). */
const INPUTS_NATIVOS = new Set(["checkbox", "radio", "hidden", "file", "range", "color", "submit", "button", "reset", "image"]);

/** El control de texto, con el componente de Bardioc que le toca; lo demás, tal cual. */
function conBardioc(control: ReactElement): ReactElement {
  const props = control.props as Record<string, unknown>;
  if (control.type === "textarea") return createElement(AreaTextoShadcn, { ...props, key: control.key });
  if (control.type === "input" && !INPUTS_NATIVOS.has(String(props.type ?? "text"))) {
    return createElement(EntradaBardioc, { ...props, key: control.key });
  }
  return control;
}

function Textos({ ayuda, error, idAyuda, idError }: { ayuda?: ReactNode; error?: ReactNode; idAyuda?: string; idError?: string }) {
  return (
    <>
      {idError ? (
        <small id={idError} className="error">
          {error}
        </small>
      ) : null}
      {idAyuda ? (
        <small id={idAyuda} className="ayuda">
          {ayuda}
        </small>
      ) : null}
    </>
  );
}

function MarcaObligatorio({ obligatorio }: { obligatorio?: boolean }) {
  // El asterisco es para la vista: el lector de pantalla ya oye «obligatorio» por `required`.
  return obligatorio ? (
    <span className="campo-obligatorio" aria-hidden="true">
      {" *"}
    </span>
  ) : null;
}

/**
 * Etiqueta, control (input, select o textarea), unidad, ayuda y error, en columna.
 *
 * `etiquetaComo="texto"` es para un control que no es un elemento etiquetable (un componente
 * con varios dentro): la etiqueta sale como texto con id, y el control la recibe en
 * `aria-labelledby`.
 */
export function Campo({
  etiqueta,
  children,
  id,
  ayuda,
  error,
  unidad,
  obligatorio,
  estado,
  className,
  extra,
  etiquetaComo = "label",
  accion,
  trasEtiqueta,
}: PropsComunes & {
  etiqueta: ReactNode;
  children: ControlConProps;
  /** El id del control, si hace falta conocerlo fuera (un enlace, un test). */
  id?: string;
  /** La unidad, a la derecha del control (`%`, `ppm`, `°C`). */
  unidad?: ReactNode;
  obligatorio?: boolean;
  etiquetaComo?: "label" | "texto";
  /** Un botón en la misma línea que el control («Guardar» de un ajuste suelto). */
  accion?: ReactNode;
  /** Lo que va entre la etiqueta y el control, fuera de la etiqueta (la «?» de un término). */
  trasEtiqueta?: ReactNode;
}) {
  const idEtiqueta = `${useId().replace(/[^\w-]/g, "")}-etiqueta`;
  const { idControl, idAyuda, idError, conProps } = useControl(children, {
    id,
    ayuda,
    error,
    obligatorio,
    etiquetadoPor: etiquetaComo === "texto" ? `campo${idEtiqueta}` : undefined,
  });
  const deBardioc = conBardioc(conProps);
  const control =
    unidad !== undefined ? (
      <div className="con-unidad fila fila-continua">
        {deBardioc}
        <span className="unidad">{unidad}</span>
      </div>
    ) : (
      deBardioc
    );
  return (
    <div className={clases("campo", { estado, error, className })}>
      {etiquetaComo === "texto" ? (
        <span id={`campo${idEtiqueta}`} className="campo-etiqueta">
          {etiqueta}
          <MarcaObligatorio obligatorio={obligatorio} />
        </span>
      ) : (
        <label htmlFor={idControl}>
          {etiqueta}
          <MarcaObligatorio obligatorio={obligatorio} />
        </label>
      )}
      {trasEtiqueta}
      {accion ? (
        <div className="fila">
          {control}
          {accion}
        </div>
      ) : (
        control
      )}
      <Textos ayuda={ayuda} error={error} idAyuda={idAyuda} idError={idError} />
      {extra}
    </div>
  );
}

/** Una casilla (`<input type="checkbox">`) a la izquierda y, a su lado, la etiqueta con su ayuda. */
export function CampoCasilla({
  etiqueta,
  children,
  id,
  ayuda,
  error,
  estado,
  className,
  extra,
}: PropsComunes & { etiqueta: ReactNode; children: ControlConProps; id?: string }) {
  const { idControl, idAyuda, idError, conProps } = useControl(children, { id, ayuda, error });
  return (
    <div className={clases("casilla", { estado, error, className })}>
      {conProps}
      <div>
        <label htmlFor={idControl}>{etiqueta}</label>
        <Textos ayuda={ayuda} error={error} idAyuda={idAyuda} idError={idError} />
        {extra}
      </div>
    </div>
  );
}

/**
 * Un grupo de opciones (radios o casillas) bajo su leyenda: un `<fieldset>` con la ayuda y el
 * error enlazados. Las opciones van dentro, cada una con `Opcion`. Con `radios`, el grupo es
 * un `radiogroup` y el error lo marca también con `aria-invalid`.
 */
export function GrupoOpciones({
  leyenda,
  children,
  ayuda,
  error,
  estado,
  className,
  extra,
  radios,
  obligatorio,
  claseOpciones = "opciones",
}: PropsComunes & {
  leyenda: ReactNode;
  children: ReactNode;
  radios?: boolean;
  obligatorio?: boolean;
  /** La clase de la caja de las opciones (en fila por defecto). */
  claseOpciones?: string;
}) {
  const base = `grupo${useId().replace(/[^\w-]/g, "")}`;
  const idAyuda = ayuda ? `${base}-ayuda` : undefined;
  const idError = hayError(error) ? `${base}-error` : undefined;
  return (
    <fieldset
      className={clases("grupo-opciones", { estado, error, className })}
      role={radios ? "radiogroup" : undefined}
      aria-describedby={unirIds(idError, idAyuda)}
      aria-invalid={radios && idError ? true : undefined}
      aria-required={radios && obligatorio ? true : undefined}
    >
      <legend>
        {leyenda}
        <MarcaObligatorio obligatorio={obligatorio} />
      </legend>
      <div className={claseOpciones}>{children}</div>
      <Textos ayuda={ayuda} error={error} idAyuda={idAyuda} idError={idError} />
      {extra}
    </fieldset>
  );
}

/** Una opción de un grupo: el control (radio o casilla) dentro de su etiqueta, con el texto al lado. */
export function Opcion({ children, etiqueta, className }: { children: ReactElement; etiqueta: ReactNode; className?: string }) {
  return (
    <label className={["casilla", className].filter(Boolean).join(" ")}>
      {children}
      <span>{etiqueta}</span>
    </label>
  );
}
