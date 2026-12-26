import { Boton } from "@/app/componentes/boton";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { CATEGORIAS_INSUMO, buscarInsumo, listarMovimientos, textoCantidad, textoCoste } from "@/lib/inventario";
import { rutaPagina } from "@/lib/secciones-estacion";
import { enlaceTarea } from "@/lib/tareas-formato";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { Ayuda, Seccion } from "../../componentes/compartidos";

import { FormularioInsumo, FormularioMovimiento } from "../../componentes/formularios-inventario";
import { retirar } from "../acciones";
import { Existencias, TablaMovimientos } from "../piezas";
import { cargarVista } from "@/lib/vista-activa";
import { Chip } from "@/app/componentes/chip";
import { Plegable } from "@/app/componentes/plegable";
import { Dato, ListaDatos } from "@/app/componentes/lista-datos";

export const dynamic = "force-dynamic";

type Parametros = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function insumoPedido(id: string) {
  return /^\d+$/.test(id) ? buscarInsumo(Number(id)) : null;
}

export async function generateMetadata({ params }: Pick<Parametros, "params">): Promise<Metadata> {
  const insumo = insumoPedido((await params).id);
  return { title: insumo ? `${insumo.nombre} · Inventario` : "Insumo no encontrado" };
}

/** Ficha de un insumo: sus datos, apuntar un movimiento, editarlo, retirarlo y todos sus movimientos. */
export default async function FichaInsumo({ params, searchParams }: Parametros) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const insumo = insumoPedido((await params).id);
  if (!insumo) notFound();
  const parametros = await searchParams;
  const zona = zonaHoraria();
  const movimientos = listarMovimientos({ insumoId: insumo.id }, 5000);
  const porUnidad = insumo.unidad === "unidades" ? "unidad" : insumo.unidad;
  // Equipo de las cajas (src/lib/equipo.ts): lo montado se calcula; las existencias son los repuestos.
  const enUso = insumo.en_uso;
  return (
    <>
      <CabeceraSeccion
        titulo={insumo.nombre}
        data-insumo={String(insumo.id)}
        junto={
          insumo.retirado_en !== null ? (
            <Chip tono="neutro">Retirado</Chip>
          ) : insumo.falta ? (
            <Chip tono="aviso">Por debajo del mínimo</Chip>
          ) : null
        }
      />

      <Seccion id="datos" className="panel" titulo="Datos" tituloSoloLector>
        <ListaDatos>
          {enUso ? (
            <Dato termino="En uso" data-en-uso={enUso.total}>
              {enUso.total === 0
                ? "ninguna caja lo lleva ahora"
                : enUso.cajas.map((c, n) => (
                    <span key={c.id}>
                      {n > 0 ? ", " : `${enUso.total}: `}
                      <Link href={rutaPagina(c.id, "composicion")}>{c.nombre}</Link>
                      {c.cantidad > 1 ? ` (×${c.cantidad})` : ""}
                    </span>
                  ))}
            </Dato>
          ) : null}
          <Dato termino={enUso ? "Repuestos" : "Hay"}>
            <Existencias insumo={insumo} />
          </Dato>
          <Dato termino="Mínimo">{textoCantidad(insumo.minimo, insumo.unidad)}</Dato>
          <Dato termino="Categoría">{CATEGORIAS_INSUMO[insumo.categoria]}</Dato>
          <Dato termino="Precio">{insumo.precio === null ? "sin precio" : `${textoCoste(insumo.precio)} por ${porUnidad}`}</Dato>
        </ListaDatos>
        {insumo.notas ? <p className="notas-cultivo">{insumo.notas}</p> : null}
        {insumo.equipo ? (
          <p className="meta" data-equipo-auto>
            Lo lleva la web: sale de lo que monta cada caja y lo montado se pone al día solo al cambiar su composición.
            Aquí se apuntan los repuestos (con un mínimo, entran en la lista de la compra).
          </p>
        ) : null}
        {insumo.tarea_id !== null ? (
          <p className="meta">
            En la lista de la compra: <Link href={enlaceTarea(insumo.tarea_id)}>su tarea</Link>.
          </p>
        ) : null}
      </Seccion>

      {/* En un monitor ancho, apuntar, los movimientos y lo de editar van lado a lado (utilidades.css). */}
      <div className="rejilla-secciones" data-reparto-insumo>
        {insumo.retirado_en === null ? (
          <Seccion
            id="apuntar"
            titulo="Apuntar un movimiento"
            ayuda={<Ayuda>Una entrada al comprar, una salida al gastar y un ajuste para dejar lo que hay de verdad tras un recuento.</Ayuda>}
          >
            <FormularioMovimiento insumos={[{ id: insumo.id, nombre: insumo.nombre, unidad: insumo.unidad, existencias: insumo.existencias }]} />
          </Seccion>
        ) : null}

        <Seccion id="movimientos" titulo={`Movimientos (${movimientos.length})`}>
          <TablaMovimientos
            movimientos={movimientos}
            zona={zona}
            conInsumo={false}
            url={{ ruta: `/inventario/${insumo.id}`, parametros, ancla: "movimientos" }}
          />
        </Seccion>

        <Plegable id="editar" className="inventario-nuevo" resumen="Editar el insumo">
          <FormularioInsumo
            valores={{
              id: insumo.id,
              nombre: insumo.nombre,
              categoria: insumo.categoria,
              unidad: insumo.unidad,
              minimo: insumo.minimo,
              precio: insumo.precio,
              notas: insumo.notas,
            }}
          />
          <p className="meta">Las existencias no se editan aquí: se corrigen con un ajuste, que queda en los movimientos.</p>
        </Plegable>

        {enUso && enUso.total > 0 ? null : (
        <Seccion
          id="retirar"
          titulo={insumo.retirado_en === null ? "Retirar" : "Volver a usar"}
          ayuda={
            <Ayuda>
              {insumo.retirado_en === null
                ? "Si ya no lo usas: sale de la lista y del alta de los cultivos, y su tarea de compra va a la papelera. Se conservan sus movimientos y se puede volver a usar."
                : "Vuelve a la lista y, si está por debajo de su mínimo, a la lista de la compra."}
            </Ayuda>
          }
        >
          <form action={retirar}>
            <input type="hidden" name="id" value={insumo.id} />
            {insumo.retirado_en !== null ? <input type="hidden" name="volver" value="1" /> : null}
            <Boton type="submit" variante="secundario">
              {insumo.retirado_en === null ? "Retirar el insumo" : "Volver a usarlo"}
            </Boton>
          </form>
        </Seccion>
        )}
      </div>
    </>
  );
}
