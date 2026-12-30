// «Compartir» una especie propia (`/recetas?panel=compartir-especie&especie=<clave>`): enseña todo
// lo que va en el archivo (src/lib/especie-completa.ts) antes de descargarlo. Es un formulario GET
// a `/especies/especie.json`: funciona sin JavaScript y en la demo.

import { Aviso } from "@/app/componentes/aviso";
import { Boton } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { EstadoVacio } from "@/app/componentes/compartidos";
import { Plegable } from "@/app/componentes/plegable";
import { resumenDeCompleta, type ResumenCompleta } from "@/app/especies/resumen-completa";
import { LONGITUD_FUENTES, PaqueteInvalido, RUTA_ESPECIE_COMPLETA, paqueteDeEspecie, revisarEspecieCompleta, textoDePaquete } from "@/lib/especie-completa";
import { idDeEspecie } from "@/lib/especies-propias";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import { conRutaBase } from "@/lib/ruta-base";
import { PiezasDeEspecie } from "./especie-completa";

export function CompartirEspecie({ clave }: { clave: string }) {
  const paquete = paqueteDeEspecie(clave);
  if (!paquete) {
    return <EstadoVacio para="Solo se comparten las especies propias: las de serie ya están en todas las webs.">Esa especie no existe o no es tuya.</EstadoVacio>;
  }
  const texto = textoDePaquete(paquete);
  let resumen: ResumenCompleta;
  try {
    resumen = resumenDeCompleta(revisarEspecieCompleta(texto), PERFILES_PREDEFINIDOS);
  } catch (e) {
    if (!(e instanceof PaqueteInvalido)) throw e;
    return (
      <Aviso tono="peligro" como="p" data-no-se-comparte>
        Así no se puede compartir: nadie podría importarla. {e.message}
      </Aviso>
    );
  }
  return (
    <form method="get" action={conRutaBase(RUTA_ESPECIE_COMPLETA)} className="pila" data-compartir-especie={clave}>
      <input type="hidden" name="especie" value={idDeEspecie(clave)!} />
      <p className="meta">
        Un solo archivo con la especie, sus recetas con sus tareas y los perfiles tuyos que usan. Quien lo reciba lo trae con «Importar
        especies». Esto es todo lo que lleva:
      </p>
      <PiezasDeEspecie resumen={resumen} />
      <Aviso tono="info" data-no-va>
        No van tus cajas, tus cultivos, tu inventario, tu red ni tus fotos. Los nombres, las notas y las tareas van tal como los escribiste:
        mira que no digan nada que no quieras compartir.
      </Aviso>
      <Campo etiqueta="Fuentes o notas" ayuda="Opcional: de dónde salen los valores, con qué variedad y en qué caja te ha ido bien. Van en el archivo; aquí no se guardan.">
        <textarea id="compartir-fuentes" name="fuentes" rows={4} maxLength={LONGITUD_FUENTES} />
      </Campo>
      <Plegable forma="titulo" resumen="Ver el archivo entero">
        <textarea aria-label="El archivo, sin tus fuentes o notas" readOnly rows={16} defaultValue={texto} />
      </Plegable>
      <div className="fila">
        <Boton type="submit">Descargar el archivo</Boton>
      </div>
    </form>
  );
}
