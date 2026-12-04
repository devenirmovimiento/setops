import Link from "next/link";

// Páginas de la sección Cultivos. Aquí entrará luego Especies.
const PAGINAS = [
  { id: "cultivos", texto: "Cultivos", href: "/cultivos" },
  { id: "recetas", texto: "Recetas", href: "/recetas" },
  { id: "comparar", texto: "Comparar", href: "/cultivos/comparar" },
] as const;

export type PaginaCultivos = (typeof PAGINAS)[number]["id"];

/** Subnavegación «Cultivos | Recetas | Comparar», con la página actual marcada. */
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
