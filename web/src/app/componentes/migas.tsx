import Link from "next/link";

export interface Miga {
  texto: string;
  /** Sin enlace, el nivel es la página actual (el último). */
  href?: string;
}

/**
 * Migas de pan con todos los niveles, de la sección a la página actual:
 * «Cultivos › Gírgola otoño». El último nivel no enlaza y lleva `aria-current="page"`.
 */
export function Migas({ niveles }: { niveles: Miga[] }) {
  if (niveles.length === 0) return null;
  return (
    <nav className="migas" aria-label="Migas de pan">
      <ol>
        {niveles.map((n, i) => {
          const ultimo = i === niveles.length - 1;
          return (
            <li key={i}>
              {ultimo || !n.href ? (
                <span aria-current={ultimo ? "page" : undefined}>{n.texto}</span>
              ) : (
                <Link href={n.href}>{n.texto}</Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
