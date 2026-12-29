import { FocoCultivo, ProgresoFase } from "@/app/componentes/foco-cultivo";
import { Ejemplo, Pieza } from "../pieza";

/** Una foto de muestra, sin pasar por la base: un SVG liso. */
const FOTO_EJEMPLO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#6b7f5a"/><circle cx="200" cy="170" r="70" fill="#d9c8a6"/></svg>',
)}`;

export function CatalogoFocoCultivo() {
  return (
    <Pieza
      id="foco-cultivo"
      origen={
        <>
          <code>FocoCultivo</code> (<code>foco-cultivo.tsx</code>): la cabecera del resumen de un cultivo, con la
          ilustración de su especie, la fase con su anillo de avance, lo siguiente que toca y su última foto (o, sin
          fotos, el enlace para anotar una). <code>ProgresoFase</code> es ese avance: en anillo en la cabecera y en barra
          (<code>BarraProgreso</code>) bajo la fase en las listas de cultivos. Una fase sin duración no lo lleva; con la
          duración orientativa (sale por un hito o a mano), los días van con «~».
        </>
      }
    >
      {/* La cabecera ocupa todo el ancho de su página: cada ejemplo, en su renglón. */}
      <div className="pila">
        <Ejemplo nombre={<code>FocoCultivo</code>}>
          <FocoCultivo
            especie="Pleurotus ostreatus"
            donde={<>En caja1 · paja (3 kg) · receta «Gírgola»</>}
            fase={{ nombre: "Fructificación", dia: 3, de: 7, aproximado: true, aviso: null }}
            siguiente={
              <>
                Pasa a <strong>Descanso</strong> al anotar una cosecha.
              </>
            }
            foto={{ src: FOTO_EJEMPLO, href: "#foco-cultivo", cuando: "12 may, 9:40", fechaIso: "2026-05-12T07:40:00.000Z", texto: "Primordios" }}
            anotar={null}
          />
        </Ejemplo>
        <Ejemplo nombre={<code>FocoCultivo</code>}>
          <FocoCultivo
            especie=""
            donde={<>En caja2</>}
            fase={{ nombre: "Inicio", dia: null, de: null, aproximado: false, aviso: null }}
            siguiente={null}
            foto={null}
            anotar="#foco-cultivo"
          />
        </Ejemplo>
      </div>
      <div className="ejemplos">
        <Ejemplo nombre={<code>ProgresoFase forma=&quot;barra&quot;</code>}>
          <ProgresoFase dia={4} de={14} fase="Incubación" />
        </Ejemplo>
        <Ejemplo nombre={<code>ProgresoFase forma=&quot;anillo&quot;</code>}>
          <ProgresoFase dia={4} de={14} fase="Incubación" forma="anillo" />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
