"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Vuelve a pedir la página al servidor cada `segundos` para mostrar el estado al día.
 * docs/api.md pide no consultar /api/estado más de una vez cada 5 s por estación.
 */
export function AutoRefresco({ segundos }: { segundos: number }) {
  const router = useRouter();
  const [actualizado, setActualizado] = useState<string | null>(null);

  useEffect(() => {
    const marcar = () => setActualizado(new Date().toLocaleTimeString("es-ES"));
    marcar();
    const t = setInterval(() => {
      router.refresh();
      marcar();
    }, Math.max(5, segundos) * 1000);
    return () => clearInterval(t);
  }, [router, segundos]);

  return (
    <span className="refresco" aria-live="polite">
      {actualizado ? `Se actualiza cada ${segundos} s · ${actualizado}` : null}
    </span>
  );
}
