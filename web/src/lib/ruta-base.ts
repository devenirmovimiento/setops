// La ruta base de la web: el prefijo de todas sus direcciones cuando no se sirve en la raíz
// del dominio. Como app de Home Assistant (home-assistant/setops/, docs/home-assistant.md) la
// web va dentro del panel de Home Assistant por ingress, bajo
// `/api/hassio_ingress/<token>/setops`; en cualquier otra instalación, vacía.
//
// Next.js la fija al compilar (`basePath` en next.config.ts, de `SETOPS_RUTA_BASE`) y la pone
// él solo en lo que pasa por sus piezas: `Link`/`Enlace`, `router.push`, `redirect()`, los
// estáticos de `/_next/` y los iconos y el manifiesto que declara. Lo que no pasa por ellas
// (un `<a>`, un `<form action>` o un `<img>` nativos, `fetch`, `EventSource`, el service
// worker) lleva la ruta base con `conRutaBase()`: si no, en Home Assistant apuntaría a la raíz
// de Home Assistant y fallaría. `tests/ruta-base.test.ts` lo comprueba en todo src/.
//
// La imagen de la app de Home Assistant compila con una ruta marcadora y la cambia por la de
// verdad al arrancar (web/docker/ha/ruta-base.mjs): por eso el valor sale de
// `process.env.SETOPS_RUTA_BASE`, que Next copia tal cual en el código compilado (`env` de
// next.config.ts), y no se calcula de otra forma.

/** La ruta base, sin barra final («/api/hassio_ingress/abc/setops»), o «» en la raíz. */
export const RUTA_BASE: string = process.env.SETOPS_RUTA_BASE ?? "";

/**
 * La dirección `ruta` con la ruta base delante, si es una ruta de esta web (empieza por una
 * sola `/`). Lo demás pasa tal cual: un ancla (`#paso-3`), una dirección de fuera
 * (`https://…`, `//host/…`), un `blob:` o `data:`, una ruta relativa o la cadena vacía. Así
 * vale para envolver cualquier `href` o `src` sin mirar de dónde viene.
 */
export function conRutaBase(ruta: string, base: string = RUTA_BASE): string {
  if (!base || !ruta.startsWith("/") || ruta.startsWith("//")) return ruta;
  return base + ruta;
}

/** `conRutaBase` en cada dirección de un `srcset` («/a.png 320w, /b.png 640w»); sin él, nada. */
export function conRutaBaseSrcset<T extends string | undefined>(srcset: T, base: string = RUTA_BASE): T {
  if (!base || srcset === undefined) return srcset;
  return srcset
    .split(",")
    .map((parte) => {
      const limpia = parte.trim();
      const espacio = limpia.search(/\s/);
      const url = espacio < 0 ? limpia : limpia.slice(0, espacio);
      const resto = espacio < 0 ? "" : limpia.slice(espacio);
      return conRutaBase(url, base) + resto;
    })
    .join(", ") as T;
}

/**
 * Quita la ruta base de una ruta que la lleva (la de una dirección que ha visto el navegador,
 * como el `Referer`); la que no la lleva, tal cual. La raíz de la web es «/».
 */
export function sinRutaBase(ruta: string, base: string = RUTA_BASE): string {
  if (!base) return ruta;
  if (ruta === base) return "/";
  if (ruta.startsWith(`${base}/`) || ruta.startsWith(`${base}?`) || ruta.startsWith(`${base}#`)) {
    const resto = ruta.slice(base.length);
    return resto.startsWith("/") ? resto : `/${resto}`;
  }
  return ruta;
}
