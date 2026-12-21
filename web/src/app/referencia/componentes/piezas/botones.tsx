import { Boton, BotonEnlace, GrupoBotones, type VarianteBoton } from "@/app/componentes/boton";
import { BotonCopiar } from "@/app/componentes/boton-copiar";
import { BotonConmutador } from "@/app/componentes/boton-conmutador";
import { BotonImprimirInforme } from "@/app/componentes/boton-imprimir-informe";
import { CopiarOrdenes } from "@/app/componentes/copiar-ordenes";
import { BotonesTema } from "@/app/componentes/conmutador-tema";
import { IconoNav } from "@/app/componentes/icono-nav";
import { Ejemplo, Pieza, type PropsPieza } from "../pieza";
import { EjemploBarraAplicar } from "../ejemplos-cliente";
import { conRutaBase } from "@/lib/ruta-base";
import { ORDENES_INSTALAR } from "@/lib/empezar";
import { leerTema } from "@/lib/tema";

const VARIANTES: { variante: VarianteBoton; texto: string }[] = [
  { variante: "primario", texto: "Aplicar a la estación" },
  { variante: "secundario", texto: "Guardar como perfil" },
  { variante: "discreto", texto: "Descartar los cambios" },
  { variante: "peligro", texto: "Sí, borrar" },
];

/** Los estados que se fijan con `data-muestra` para verlos sin puntero ni teclado. */
const ESTADOS = [
  { muestra: undefined, nombre: "normal" },
  { muestra: "hover", nombre: "hover" },
  { muestra: "activo", nombre: "activo" },
  { muestra: "foco", nombre: "foco" },
] as const;

export function CatalogoBotones({ ruta, parametros }: PropsPieza) {
  // El conmutador de ejemplo manda un GET a esta misma página: lo pulsado queda en la dirección.
  const encendido = parametros["ejemplo-conmutador"] !== "no";
  // El de tema, igual: un GET con su propio nombre, que no cambia el tema de la página.
  const temaEjemplo = leerTema(parametros["ejemplo-tema"]);
  return (
    <Pieza
      id="botones"
      origen={
        <>
          Todo botón es <code>Boton</code> (un <code>&lt;button&gt;</code>) o <code>BotonEnlace</code> (un enlace), de{" "}
          <code>boton.tsx</code>: nunca un <code>&lt;button&gt;</code> ni una clase a mano. <code>variante</code>:{" "}
          <code>primario</code> (por defecto), <code>secundario</code>, <code>discreto</code>, <code>peligro</code> o{" "}
          <code>plano</code> (lo pinta su componente); <code>tamano</code>: <code>normal</code> o <code>pequeno</code>;{" "}
          <code>icono</code> opcional; <code>ocupado</code> mientras trabaja. Un botón y un enlace con la misma variante
          miden lo mismo.
        </>
      }
    >
      <div className="ejemplos">
        {VARIANTES.map(({ variante, texto }) => (
          <Ejemplo
            key={variante}
            nombre={
              <>
                <code>variante=&quot;{variante}&quot;</code>: normal, hover, activo y foco; pequeño; enlace
              </>
            }
          >
            <div className="fila">
              {ESTADOS.map((e) => (
                <Boton key={e.nombre} type="button" variante={variante} data-muestra={e.muestra}>
                  {e.nombre === "normal" ? texto : e.nombre}
                </Boton>
              ))}
            </div>
            <div className="fila">
              <Boton type="button" variante={variante} tamano="pequeno">
                Pequeño
              </Boton>
              <BotonEnlace href="#botones" nativo variante={variante}>
                Enlace
              </BotonEnlace>
              <BotonEnlace href="#botones" nativo variante={variante} tamano="pequeno">
                Enlace pequeño
              </BotonEnlace>
            </div>
          </Ejemplo>
        ))}
        <Ejemplo
          nombre={
            <>
              <code>disabled</code> (no disponible), <code>ocupado</code> (trabajando) y <code>BotonEnlace</code> con{" "}
              <code>deshabilitado</code>
            </>
          }
        >
          <div className="fila">
            <Boton type="button" disabled>
              Sin cambios que aplicar
            </Boton>
            <Boton type="button" variante="secundario" disabled>
              Secundario
            </Boton>
            <Boton type="button" variante="peligro" tamano="pequeno" disabled>
              Peligro
            </Boton>
            <Boton type="button" ocupado>
              Aplicando…
            </Boton>
            <BotonEnlace href="#botones" variante="secundario" deshabilitado>
              Enlace sin destino
            </BotonEnlace>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>BarraAplicar</code> (<code>barra-aplicar.tsx</code>): el final de todo formulario que cambia algo en la
              placa. Botón principal (<code>texto</code> y <code>textoOcupado</code>), «Deshacer cambios» y el estado en
              palabras, en un <code>role=&quot;status&quot;</code>. Con JavaScript, el botón se desactiva sin cambios o con{" "}
              <code>errores</code>; sin él, se envía igual (<code>bloqueado</code>, una confirmación propia, lo desactiva
              siempre). Con cambios se queda pegada abajo y salir de la página pide confirmación
            </>
          }
        >
          <EjemploBarraAplicar />
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>icono</code>: delante del texto, decorativo
            </>
          }
        >
          <div className="fila">
            <Boton type="button" icono={<IconoNav entrada="tareas" />}>
              Nueva tarea
            </Boton>
            <BotonEnlace href="#botones" nativo variante="secundario" tamano="pequeno" icono={<IconoNav entrada="graficas" />}>
              Ver las gráficas
            </BotonEnlace>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>a.enlace-panel</code> y <code>a.discreto</code>: enlaces de acción, no botones
            </>
          }
        >
          <div className="fila">
            <a href="#botones" className="enlace-panel">
              Panel e histórico →
            </a>
            <a href="#botones" className="discreto">
              Ver todas
            </a>
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>BotonConmutador</code> (<code>boton-conmutador.tsx</code>): con <code>aria-pressed</code>, y{" "}
              <code>aria-busy</code> mientras se envía; juntos, en un <code>GrupoBotones</code> (<code>boton.tsx</code>, el{" "}
              <code>ButtonGroup</code> de shadcn)
            </>
          }
        >
          <form action={conRutaBase(`${ruta}#botones`)} method="get" aria-label="Conmutador de ejemplo">
            <GrupoBotones>
              <BotonConmutador name="ejemplo-conmutador" value="si" aria-pressed={encendido} variante="secundario" tamano="pequeno">
                Encendidos
              </BotonConmutador>
              <BotonConmutador name="ejemplo-conmutador" value="no" aria-pressed={!encendido} variante="secundario" tamano="pequeno">
                Apagados
              </BotonConmutador>
            </GrupoBotones>
          </form>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>ConmutadorTema</code> (<code>conmutador-tema.tsx</code>): el tema, al pie de la barra lateral. Tres{" "}
              <code>BotonConmutador</code> solo con icono (sol, luna y pantalla, de <code>IconoNav</code>), con su nombre
              en <code>aria-label</code> y <code>title</code>, juntos en una pastilla; el elegido, relleno de acento. En
              pantallas táctiles, 44 px cada uno. Aquí, <code>BotonesTema</code> en un formulario de ejemplo
            </>
          }
        >
          <form action={conRutaBase(`${ruta}#botones`)} method="get" aria-label="Tema (ejemplo)">
            <BotonesTema tema={temaEjemplo} nombre="ejemplo-tema" />
          </form>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>BotonImprimirInforme</code> (<code>boton-imprimir-informe.tsx</code>): solo con JavaScript
            </>
          }
        >
          <div className="fila">
            <BotonImprimirInforme />
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>BotonCopiar</code> (<code>boton-copiar.tsx</code>): el único «Copiar» de la web y el único que toca el
              portapapeles. Recibe <code>texto</code> (o una función que lo da), <code>etiqueta</code>, <code>copiado</code>{" "}
              y <code>fallo</code>; dice el resultado en un <code>role=&quot;status&quot;</code> a su lado y a los pocos
              segundos lo borra. Sin JavaScript no hace nada y el texto se selecciona a mano
            </>
          }
        >
          <div className="fila">
            <BotonCopiar texto="http://setops.local:3000" />
          </div>
        </Ejemplo>
        <Ejemplo
          nombre={
            <>
              <code>CopiarOrdenes</code> (<code>copiar-ordenes.tsx</code>): órdenes de la terminal que parten de línea y
              su «Copiar» (sin JavaScript, se seleccionan a mano); en «Cómo empezar»
            </>
          }
        >
          <CopiarOrdenes etiqueta="Órdenes para instalar" ordenes={ORDENES_INSTALAR} />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
