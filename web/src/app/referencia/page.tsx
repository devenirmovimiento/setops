import { redirect } from "next/navigation";

/** Referencia no tiene portada propia: su primera pestaña es la ayuda. */
export default function Referencia(): never {
  redirect("/referencia/ayuda");
}
