import Link from "next/link";

// Páginas de la sección Cultivos. Aquí entrarán luego Especies y Comparar.
const PAGINAS = [
  { id: "cultivos", texto: "Cultivos", href: "/cultivos" },
  { id: "recetas", texto: "Recetas", href: "/recetas" },
] as const;

export type PaginaCultivos = (typeof PAGINAS)[number]["id"];

/** Subnavegación «Cultivos | Recetas», con la página actual marcada. */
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
