import Link from "next/link";
import type { ComponentProps } from "react";
import { SenalNavegacion } from "./espera-navegacion";

/**
 * El `<Link>` de toda la web: el de Next más la señal de que está navegando. Se usa este y no
 * el de `next/link` (lo comprueba `tests/espera.test.ts`).
 */
export default function Enlace({ children, ...resto }: ComponentProps<typeof Link>) {
  return (
    <Link {...resto}>
      {children}
      <SenalNavegacion />
    </Link>
  );
}
