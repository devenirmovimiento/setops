import { EsqueletoShadcn } from "./bardioc";

export const TEXTO_CARGANDO = "Cargando la página…";

/** Las teselas de medida de cada tarjeta del esqueleto: las tres de una caja (HR, CO₂, temperatura). */
const TESELAS = 3;

/**
 * Esqueleto de una página que está por llegar, con la forma de lo que suele traer: el título,
 * la fila de pestañas y dos tarjetas con sus teselas de medida (como las de una caja en el
 * panel de inicio). Cada pieza gris es el `Skeleton` de shadcn de @bardioc/ui, sin su
 * parpadeo: entra apagado y se queda quieto (componentes/esqueleto.css). Los dibujos no dicen
 * nada a un lector de pantalla; el texto lo anuncia `EsperaNavegacion`.
 */
export function Esqueleto() {
  return (
    <div className="esqueleto" aria-hidden="true">
      <EsqueletoShadcn className="esqueleto-titulo" data-esqueleto="titulo" />
      <div className="esqueleto-pestanas" data-esqueleto="pestanas">
        <EsqueletoShadcn className="esqueleto-pestana" />
        <EsqueletoShadcn className="esqueleto-pestana" />
        <EsqueletoShadcn className="esqueleto-pestana" />
      </div>
      <div className="esqueleto-tarjetas">
        {[0, 1].map((i) => (
          <div key={i} className="esqueleto-tarjeta" data-esqueleto="tarjeta">
            <EsqueletoShadcn className="esqueleto-linea" />
            <div className="esqueleto-teselas">
              {Array.from({ length: TESELAS }, (_, j) => (
                <EsqueletoShadcn key={j} className="esqueleto-tesela" data-esqueleto="tesela" />
              ))}
            </div>
            <EsqueletoShadcn className="esqueleto-linea corta" />
          </div>
        ))}
      </div>
    </div>
  );
}
