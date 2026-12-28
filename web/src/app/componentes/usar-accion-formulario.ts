"use client";

// Enviar un formulario a una acción de servidor sin perder lo escrito si esta lo rechaza.
//
// Con `<form action={accion}>` y `useActionState`, React 19 vacía los campos no controlados
// al terminar la acción, también cuando devuelve `{ ok: false }`: un peso mal escrito se
// llevaba por delante el comentario, la fecha y las fotos. Este gancho es `useActionState`
// con otro envío: `onSubmit` manda `new FormData(form)` dentro de una transición (así React
// no toca el formulario) y hace `form.reset()` solo cuando la respuesta trae `ok`, que es
// lo que pasaba antes tras un envío bueno. Sin JavaScript, o antes de hidratar, el formulario
// se envía con su `action` de siempre.
//
//   const [estado, formulario, enviando] = useAccionFormulario(anotarEnDiario);
//   <form {...formulario} className="…">
//
// Un segundo botón con otra acción (`formAction`, p. ej. «Probar» en una regla) usa
// `useAccionBoton`: envía el mismo formulario a su acción y no lo vacía nunca.

import {
  startTransition,
  useActionState,
  useLayoutEffect,
  useRef,
  type FormEvent,
  type MouseEvent,
} from "react";

/** Lo mínimo que devuelve una acción para saber si el envío salió bien. */
interface Respuesta {
  ok: boolean;
}

type Accion<E> = (previo: E | null, datos: FormData) => E | null | Promise<E | null>;

const NINGUNO: readonly string[] = [];

/** Lo que se pone en el `<form>` (`{...formulario}`). */
export interface PropsFormulario {
  action: (datos: FormData) => void;
  onSubmit: (evento: FormEvent<HTMLFormElement>) => void;
}

/** Lo que se pone en el botón de una segunda acción (`{...boton}`). */
export interface PropsBotonAccion {
  formAction: (datos: FormData) => void;
  onClick: (evento: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * `useActionState` para un formulario: lo escrito se queda si la acción responde con
 * `ok: false` (o falla) y el formulario se vacía, como siempre, cuando responde con `ok`.
 * Devuelve el estado, las propiedades del `<form>` y si se está enviando.
 *
 * `casillasControladas`, en los formularios cuyas casillas llevan `checked` y `onChange`: al
 * vaciarse, el navegador las devuelve a como se cargó la página y React no lo corrige, así que se
 * verían sin el cambio recién aplicado y el siguiente envío lo desharía. Con ella se quedan como
 * dice su estado.
 *
 * `conservar`, los nombres de los campos que no se vacían aunque salga bien, si lo normal es enviar
 * otra vez con lo mismo (el tiempo y el brillo de «Luces a mano»).
 */
export function useAccionFormulario<E extends Respuesta>(
  accion: Accion<E>,
  { casillasControladas = false, conservar = NINGUNO }: { casillasControladas?: boolean; conservar?: readonly string[] } = {},
): [E | null, PropsFormulario, boolean] {
  const [estado, despachar, enviando] = useActionState<E | null, FormData>(accion, null);
  // El formulario del último envío hecho desde aquí, hasta que llega su respuesta.
  const enviado = useRef<HTMLFormElement | null>(null);

  // Tras pintar la respuesta (los `defaultValue` nuevos ya están puestos), y antes de que se
  // vea: si salió bien, el formulario vuelve a sus valores de partida.
  useLayoutEffect(() => {
    const formulario = enviado.current;
    if (!formulario || !estado) return;
    enviado.current = null;
    if (!estado.ok || !formulario.isConnected) return;
    const casillas = casillasControladas
      ? [...formulario.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map((c) => [c, c.checked] as const)
      : [];
    const campos = conservar.flatMap((nombre) => {
      const campo = formulario.elements.namedItem(nombre);
      return campo instanceof HTMLInputElement || campo instanceof HTMLSelectElement ? [[campo, campo.value] as const] : [];
    });
    formulario.reset();
    for (const [campo, valor] of campos) campo.value = valor;
    for (const [casilla, marcada] of casillas) casilla.checked = marcada;
  }, [estado, casillasControladas, conservar]);

  const onSubmit = (evento: FormEvent<HTMLFormElement>) => {
    // Otro manejador ya lo paró, o lo envía un botón con su propia acción (`formAction`).
    if (evento.defaultPrevented) return;
    const boton = (evento.nativeEvent as SubmitEvent).submitter;
    if (boton?.hasAttribute("formaction")) return;
    evento.preventDefault();
    const formulario = evento.currentTarget;
    // Con el botón: su `name` y su `value` van en el envío, como en uno normal.
    const datos = new FormData(formulario, boton);
    enviado.current = formulario;
    startTransition(() => despachar(datos));
  };

  return [estado, { action: despachar, onSubmit }, enviando];
}

/**
 * Una segunda acción del mismo formulario, en un botón (`<Boton type="submit" {...boton}>`):
 * envía todos sus campos a esa acción y no vacía nada, responda lo que responda. Valida antes
 * como el navegador, salvo que el botón lleve `formNoValidate`. Sin JavaScript es un
 * `formAction` normal.
 */
export function useAccionBoton<E extends Respuesta>(accion: Accion<E>): [E | null, PropsBotonAccion, boolean] {
  const [estado, despachar, enviando] = useActionState<E | null, FormData>(accion, null);

  const onClick = (evento: MouseEvent<HTMLButtonElement>) => {
    const boton = evento.currentTarget;
    const formulario = boton.form;
    if (evento.defaultPrevented || !formulario) return;
    // Sin el envío del navegador: sería el que vacía el formulario al terminar.
    evento.preventDefault();
    if (!boton.formNoValidate && !formulario.noValidate && !formulario.reportValidity()) return;
    const datos = new FormData(formulario, boton);
    startTransition(() => despachar(datos));
  };

  return [estado, { formAction: despachar, onClick }, enviando];
}
