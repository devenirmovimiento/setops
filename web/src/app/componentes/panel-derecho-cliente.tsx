"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Con JavaScript, Escape cierra el panel derecho (sin él queda el botón «Cerrar»). */
export function CerrarConEscape({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => {
      // Dentro de un campo, Escape es del campo (cerrar un desplegable, deshacer).
      const en = e.target as HTMLElement | null;
      if (e.key !== "Escape" || (en && /^(INPUT|TEXTAREA|SELECT)$/.test(en.tagName))) return;
      router.push(href, { scroll: false });
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [href, router]);
  return null;
}
