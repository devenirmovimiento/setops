import Link from "./enlace";

// Páginas de la sección Cultivos.
const PAGINAS = [
  { id: "cultivos", texto: "Cultivos", href: "/cultivos" },
  { id: "diario", texto: "Diario", href: "/cultivos/diario" },
  { id: "recetas", texto: "Recetas", href: "/recetas" },
  { id: "especies", texto: "Especies", href: "/especies" },
  { id: "comparar", texto: "Comparar", href: "/cultivos/comparar" },
  { id: "etiquetas", texto: "Etiquetas", href: "/cultivos/etiquetas" },
] as const;

export type PaginaCultivos = (typeof PAGINAS)[number]["id"];

/** Subnavegación «Cultivos | Diario | Recetas | Especies | Comparar | Etiquetas», con la página actual marcada. */
export function SubnavegacionCultivos({ actual }: { actual: PaginaCultivos }) {
  return (
    <nav className="subnavegacion" aria-label="Páginas de Cultivos">
      {PAGINAS.map((p) => (
        <Link key={p.id} href={p.href} aria-current={p.id === actual ? "page" : undefined}>
          {p.texto}
        </Link>
      ))}
    </nav>
  );
}
