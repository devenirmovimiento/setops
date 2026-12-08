export const TEXTO_CARGANDO = "Cargando la página…";

/**
 * Esqueleto de una página que está por llegar: un título y unos bloques, sin animación. Los
 * dibujos no dicen nada a un lector de pantalla; el texto lo anuncia `EsperaNavegacion`.
 */
export function Esqueleto() {
  return (
    <div className="esqueleto" aria-hidden="true">
      <div className="esqueleto-titulo" data-esqueleto="titulo" />
      <div className="esqueleto-bloque" data-esqueleto="bloque" />
      <div className="esqueleto-bloque" data-esqueleto="bloque" />
      <div className="esqueleto-bloque" data-esqueleto="bloque" />
    </div>
  );
}
