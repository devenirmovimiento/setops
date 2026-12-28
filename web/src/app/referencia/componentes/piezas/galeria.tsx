import { GaleriaDiario, type FotoVista } from "@/app/componentes/galeria-diario";
import { CompararFotos } from "@/app/componentes/comparar-fotos";
import { CampoEtiquetas } from "@/app/componentes/campo-etiquetas";
import { EtiquetasAnotacion } from "@/app/componentes/filtro-diario";
import { FotoRapida } from "@/app/componentes/foto-rapida";
import { AnotarUnToque } from "@/app/componentes/anotar-un-toque";
import { CampoFotos } from "@/app/componentes/campo-fotos";
import { AHORA_S } from "../datos";
import { Pieza } from "../pieza";

/** Una imagen de muestra para la galería, sin pasar por la base: un SVG con el día escrito. */
function imagenMuestra(dia: number, tono: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${tono}"/><text x="200" y="165" font-size="48" text-anchor="middle" fill="#fff" font-family="sans-serif">Día ${dia}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const FOTOS_EJEMPLO: FotoVista[] = (
  [
    [5, "Incubación", "#6b7f5a", "nota", "El micelio cubre medio bloque."],
    [12, "Fructificación", "#8a7350", "nota", "Primeros primordios en la cara norte."],
    [16, "Fructificación", "#5a6b7f", "cosecha", "Primera oleada."],
  ] as const
).map(([dia, fase, tono, tipo, texto], i) => ({
  id: 9000 + i,
  ancho: 400,
  alto: 300,
  miniAncho: 180,
  miniAlto: 135,
  mini: imagenMuestra(dia, tono),
  original: imagenMuestra(dia, tono),
  ts: AHORA_S - (20 - dia) * 86_400,
  dia,
  fase,
  fecha: `${dia} de noviembre, 10:00`,
  fechaIso: new Date((AHORA_S - (20 - dia) * 86_400) * 1000).toISOString(),
  tipo: tipo === "cosecha" ? "Cosecha" : "Nota",
  texto,
  etiquetas: dia === 12 ? ["primordios"] : [],
  clima: "88 % de humedad · 21,5 °C · 720 ppm de CO₂",
  climaAproximado: dia === 5,
  anotacion: "#galeria",
  comparar: "/referencia/componentes#galeria",
  elegida: i > 0,
  portada: i === 1 ? ("elegida" as const) : null,
}));

export function CatalogoGaleria() {
  return (
    <Pieza
      id="galeria"
      origen={
        <>
          <code>GaleriaDiario</code> y su visor (<code>galeria-diario.tsx</code>), el de una imagen suelta, <code>VisorImagen</code> (<code>visor-imagen.tsx</code>), con «Portada» en cada foto,{" "}
          <code>CompararFotos</code> (<code>comparar-fotos.tsx</code>), <code>FotoRapida</code> (
          <code>foto-rapida.tsx</code>), <code>AnotarUnToque</code> (<code>anotar-un-toque.tsx</code>, el «Anotar» de cada
          cultivo en el panel), <code>CampoFotos</code> (<code>campo-fotos.tsx</code>), <code>CampoEtiquetas</code> (<code>campo-etiquetas.tsx</code>) y{" "}
          <code>EtiquetasAnotacion</code> (<code>filtro-diario.tsx</code>): las pestañas Fotos y Diario de un cultivo,
          con los datos de <code>src/lib/diario.ts</code> y <code>src/lib/fotos.ts</code>. Aquí, con imágenes de
          muestra.
        </>
      }
    >
      <h3>Hacer una foto en un toque</h3>
      <FotoRapida cultivoId={0} id="ej-foto-rapida" />
      <h3>Anotar en un toque: foto, peso y una línea</h3>
      <div className="fila hueco-4">
        <AnotarUnToque cultivo={{ id: 0, nombre: "Bloque de muestra", tipo: "seta" }} />
      </div>
      <h3>Galería por fases, con la portada</h3>
      <GaleriaDiario
        fotos={FOTOS_EJEMPLO}
        portada={{ cultivoId: 0 }}
        tramos={[
          { fase: "Incubación", desde: 0, hasta: 1 },
          { fase: "Fructificación", desde: 1, hasta: 3 },
        ]}
      />
      <h3>Dos fotos comparadas</h3>
      <CompararFotos a={FOTOS_EJEMPLO[1]} b={FOTOS_EJEMPLO[2]} quitar="/referencia/componentes#galeria" />
      <h3>Campo de fotos de una anotación</h3>
      <CampoFotos />
      <h3>Campo de etiquetas y etiquetas de una anotación</h3>
      <CampoEtiquetas id="ej-etiquetas" usadas={["primordios", "riego", "contaminación"]} valorInicial="primordios, " />
      <EtiquetasAnotacion etiquetas={["primordios", "riego"]} />
    </Pieza>
  );
}
