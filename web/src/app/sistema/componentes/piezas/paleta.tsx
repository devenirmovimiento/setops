import { TablaAtajos } from "@/app/componentes/atajos-teclado";
import { Resaltado } from "@/app/componentes/resaltado";
import { EjemploPaleta } from "../ejemplos-cliente";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoPaleta() {
  return (
    <Pieza
      id="paleta"
      origen={
        <>
          La paleta de <code>paleta.tsx</code>: el buscador global, que se abre con Ctrl+K (⌘K en Mac) o con «Buscar»
          en la barra lateral. Es un modal con un combobox: las flechas mueven la opción activa, Intro la abre y Escape
          cierra. <code>Resaltado</code> (<code>resaltado.tsx</code>) marca lo buscado sin mirar acentos ni mayúsculas,
          y <code>&lt;kbd className=&quot;atajo&quot;&gt;</code> pinta una tecla. Los atajos de teclado
          (<code>atajos-teclado.tsx</code>, definidos en <code>src/lib/atajos.ts</code>) salen en la hoja que abre{" "}
          <kbd className="atajo">?</kbd> y en la ayuda con <code>TablaAtajos</code>.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>DialogoPaleta</code>}>
          <EjemploPaleta />
        </Ejemplo>
        <Ejemplo nombre={<code>Resaltado</code>}>
          <p>
            <Resaltado texto="Gírgola en paja de trigo" terminos={["girgola", "trigo"]} />
          </p>
        </Ejemplo>
        <Ejemplo nombre="Atajo de teclado">
          <p>
            <kbd className="atajo">Ctrl K</kbd> <kbd className="atajo">Esc</kbd>
          </p>
        </Ejemplo>
        <Ejemplo nombre={<code>TablaAtajos</code>}>
          <TablaAtajos nivel={3} />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
