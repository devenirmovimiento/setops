import { CodigoQr, HojasEtiquetas, OpcionesImpresion } from "@/app/componentes/etiquetas";
import { FORMATOS_ETIQUETA, etiquetaCultivo, etiquetaEstacion } from "@/lib/etiquetas";
import { AHORA_S, ZONA } from "../datos";
import { Ejemplo, Pieza, type PropsPieza } from "../pieza";

const FORMATO = FORMATOS_ETIQUETA.find((f) => f.id === "adhesiva-105x57")!;

export function CatalogoEtiquetas({ ruta }: PropsPieza) {
  return (
    <Pieza
      id="etiquetas"
      origen={
        <>
          <code>CodigoQr</code>, <code>Etiqueta</code>, <code>HojasEtiquetas</code> y <code>OpcionesImpresion</code> (
          <code>etiquetas.tsx</code>): el QR se genera en la web (<code>src/lib/qr.ts</code>, sin servicios externos) y
          sale oscuro sobre claro en los dos temas. Las hojas van a tamaño real, en mm, y al imprimir sale solo la hoja.
        </>
      }
    >
      <div className="fila">
        <CodigoQr texto="http://setops.local:3000/cultivos/3?desde=qr" etiqueta="QR de ejemplo" className="qr-catalogo" />
      </div>
      <Ejemplo
        nombre={
          <>
            <code>OpcionesImpresion</code>, con <code>copias</code>: un formulario GET a la propia página
          </>
        }
      >
        <OpcionesImpresion accion={`${ruta}#etiquetas`} formato={FORMATO} formatos={FORMATOS_ETIQUETA} copias={2} />
      </Ejemplo>
      <h3>Hoja adhesiva de 105 × 57 mm, con una etiqueta de cultivo y otra de estación</h3>
      <HojasEtiquetas
        formato={FORMATO}
        etiquetas={[
          etiquetaCultivo(
            { id: 3, nombre: "Gírgola lote 3", especie: "Pleurotus ostreatus", inicio: AHORA_S - 10 * 86_400, origen_cultivo_id: 2, origen_relacion: "inoculo" },
            { antepasados: [{ id: 2, nombre: "Grano madre G2", especie: "", inicio: AHORA_S - 40 * 86_400, fin: null, estacion_nombre: "caja1", relacion: null }], lote: null },
            "http://setops.local:3000",
            ZONA,
          ),
          etiquetaEstacion({ id: 1, nombre: "caja1", plazas: 2 }, "http://setops.local:3000"),
        ]}
      />
    </Pieza>
  );
}
