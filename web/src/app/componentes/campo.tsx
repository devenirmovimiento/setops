import { cloneElement, createElement, isValidElement, useId, type AriaAttributes, type ReactElement, type ReactNode } from "react";
import { AnadidoGrupoBardioc, AreaTextoShadcn, EntradaBardioc, EntradaDeGrupoBardioc, GrupoEntradaBardioc, TextoGrupoBardioc } from "./bardioc";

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
 *
 * Un campo con `unidad` (y `ConUnidad`, la unidad de un control suelto) es el `InputGroup` de
 * @bardioc/ui: la unidad va dentro del borde del campo, a la derecha, como en Home Assistant, y
 * el control la lleva en `aria-describedby`, así que el lector la lee con él.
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
  {
    id,
    ayuda,
    error,
    obligatorio,
    etiquetadoPor,
    conUnidad,
  }: { id?: string; ayuda?: ReactNode; error?: ReactNode; obligatorio?: boolean; etiquetadoPor?: string; conUnidad?: boolean },
) {
  const generado = useId();
  if (!isValidElement(control)) throw new Error("Un campo lleva un solo control como hijo.");
  const props = control.props as PropsControl;
  const idControl = id ?? props.id ?? `campo${generado.replace(/[^\w-]/g, "")}`;
  const idAyuda = ayuda ? `${idControl}-ayuda` : undefined;
  const idError = hayError(error) ? `${idControl}-error` : undefined;
  const idUnidad = conUnidad ? `${idControl}-unidad` : undefined;
  const conProps = cloneElement(control as ReactElement<PropsControl>, {
    id: idControl,
    "aria-describedby": unirIds(props["aria-describedby"], idUnidad, idError, idAyuda),
    "aria-labelledby": unirIds(props["aria-labelledby"], etiquetadoPor),
    "aria-invalid": idError ? true : props["aria-invalid"],
    required: obligatorio || props.required,
  });
  return { idControl, idAyuda, idError, idUnidad, conProps };
}

/** Los `<input>` que no son de texto: se quedan nativos (`Opcion`, `CampoCasilla`, archivos…). */
const INPUTS_NATIVOS = new Set(["checkbox", "radio", "hidden", "file", "range", "color", "submit", "button", "reset", "image"]);

/** ¿Es un `<input>` de texto (número, fecha, búsqueda…)? Esos son el `Input` de Bardioc. */
function esEntradaDeTexto(control: ReactElement): boolean {
  return control.type === "input" && !INPUTS_NATIVOS.has(String((control.props as { type?: unknown }).type ?? "text"));
}

/** El control de texto, con el componente de Bardioc que le toca; lo demás, tal cual. */
function conBardioc(control: ReactElement): ReactElement {
  const props = control.props as Record<string, unknown>;
  if (control.type === "textarea") return createElement(AreaTextoShadcn, { ...props, key: control.key });
  if (esEntradaDeTexto(control)) return createElement(EntradaBardioc, { ...props, key: control.key });
  return control;
}

/** Un texto (o una cifra) que puede ir dentro del borde del campo; un control, no. */
function esTextoSuelto(nodo: ReactNode): nodo is string | number {
  return typeof nodo === "string" || typeof nodo === "number";
}

/**
 * Un control de texto con su unidad dentro del borde (el `InputGroup` de Bardioc), y `antes`,
 * lo que va delante («cada» 7 «días»). Cada texto lleva su id y el control los suma a su
 * `aria-describedby`. Si el control no es un `<input>` de texto (un `<select>`) o la unidad no
 * es un texto (un desplegable de unidades), van uno al lado del otro, fuera del borde
 * (`.con-unidad` sin `data-slot`): un desplegable dentro del grupo se quedaría sin poder
 * abrirse, porque el grupo lleva el foco a su `<input>`.
 */
function GrupoConUnidad({
  control,
  unidad,
  antes,
  idUnidad,
  idAntes,
}: {
  control: ReactElement;
  unidad: ReactNode;
  antes?: ReactNode;
  idUnidad: string;
  idAntes?: string;
}) {
  const enGrupo = esEntradaDeTexto(control) && esTextoSuelto(unidad) && (antes === undefined || esTextoSuelto(antes));
  if (!enGrupo) {
    return (
      <div className="con-unidad fila fila-continua">
        {antes !== undefined ? (
          <span id={idAntes} className="unidad">
            {antes}
          </span>
        ) : null}
        {conBardioc(control)}
        <span id={idUnidad} className="unidad">
          {unidad}
        </span>
      </div>
    );
  }
  return (
    <GrupoEntradaBardioc className="con-unidad">
      {createElement(EntradaDeGrupoBardioc, { ...(control.props as Record<string, unknown>), key: control.key })}
      {antes !== undefined ? (
        <AnadidoGrupoBardioc align="inline-start">
          <TextoGrupoBardioc id={idAntes} className="unidad">
            {antes}
          </TextoGrupoBardioc>
        </AnadidoGrupoBardioc>
      ) : null}
      <AnadidoGrupoBardioc align="inline-end">
        <TextoGrupoBardioc id={idUnidad} className="unidad">
          {unidad}
        </TextoGrupoBardioc>
      </AnadidoGrupoBardioc>
    </GrupoEntradaBardioc>
  );
}

/**
 * Un control suelto (fuera de un `Campo`: una celda de tabla, el «cada 7 días» de una tarea)
 * con su unidad dentro del borde. El control lleva su nombre accesible (`aria-label`) y la
 * unidad, y lo de `antes`, en su `aria-describedby`.
 */
export function ConUnidad({ unidad, antes, children }: { unidad: ReactNode; antes?: ReactNode; children: ReactElement }) {
  const base = `unidad${useId().replace(/[^\w-]/g, "")}`;
  if (!isValidElement(children)) throw new Error("Una unidad acompaña a un solo control.");
  const idAntes = antes !== undefined ? `${base}-antes` : undefined;
  const idUnidad = `${base}-despues`;
  const props = children.props as PropsControl;
  const control = cloneElement(children as ReactElement<PropsControl>, {
    "aria-describedby": unirIds(idAntes, idUnidad, props["aria-describedby"]),
  });
  return <GrupoConUnidad control={control} unidad={unidad} antes={antes} idUnidad={idUnidad} idAntes={idAntes} />;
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
  /** La unidad, dentro del borde del control, a la derecha (`%`, `ppm`, `°C`). */
  unidad?: ReactNode;
  obligatorio?: boolean;
  etiquetaComo?: "label" | "texto";
  /** Un botón en la misma línea que el control («Guardar» de un ajuste suelto). */
  accion?: ReactNode;
  /** Lo que va junto a la etiqueta, en su línea y fuera de ella (la «?» de un término). */
  trasEtiqueta?: ReactNode;
}) {
  const idEtiqueta = `${useId().replace(/[^\w-]/g, "")}-etiqueta`;
  const { idControl, idAyuda, idError, idUnidad, conProps } = useControl(children, {
    id,
    ayuda,
    error,
    obligatorio,
    etiquetadoPor: etiquetaComo === "texto" ? `campo${idEtiqueta}` : undefined,
    conUnidad: unidad !== undefined,
  });
  const control =
    unidad !== undefined && idUnidad ? <GrupoConUnidad control={conProps} unidad={unidad} idUnidad={idUnidad} /> : conBardioc(conProps);
  const rotulo =
    etiquetaComo === "texto" ? (
      <span id={`campo${idEtiqueta}`} className="campo-etiqueta">
        {etiqueta}
        <MarcaObligatorio obligatorio={obligatorio} />
      </span>
    ) : (
      <label htmlFor={idControl}>
        {etiqueta}
        <MarcaObligatorio obligatorio={obligatorio} />
      </label>
    );
  return (
    <div className={clases("campo", { estado, error, className })}>
      {trasEtiqueta ? (
        <div className="campo-cabecera">
          {rotulo}
          {trasEtiqueta}
        </div>
      ) : (
        rotulo
      )}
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

/**
 * Una casilla (`<input type="checkbox">`, o un radio suelto) a la izquierda y, a su lado, la
 * etiqueta con su ayuda. Con `Opcion` (la casilla dentro de su etiqueta, en un grupo), es lo
 * único que escribe la clase `casilla`: lo comprueba `tests/a-mano.test.ts`. Los `data-*` van
 * a la caja (`div.casilla`).
 */
export function CampoCasilla({
  etiqueta,
  children,
  id,
  ayuda,
  error,
  estado,
  className,
  extra,
  trasEtiqueta,
  ...datos
}: PropsComunes & {
  etiqueta: ReactNode;
  children: ControlConProps;
  id?: string;
  /** Lo que va junto a la etiqueta, en su línea y fuera de ella (la «?» de un término). */
  trasEtiqueta?: ReactNode;
} & { [dato: `data-${string}`]: string | number | boolean | undefined }) {
  const { idControl, idAyuda, idError, conProps } = useControl(children, { id, ayuda, error });
  return (
    <div className={clases("casilla", { estado, error, className })} {...datos}>
      {conProps}
      <div>
        <label htmlFor={idControl}>{etiqueta}</label>
        {trasEtiqueta}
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
