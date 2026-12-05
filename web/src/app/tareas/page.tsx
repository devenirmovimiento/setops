import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import {
  TIPOS_TAREA,
  esTipoTarea,
  resumenTareas,
  tareasHechas,
  tareasPendientes,
  textoResumenTareas,
  urgencia,
  type TipoTarea,
  type Urgencia,
} from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { Vacio } from "../componentes/compartidos";
import { FormularioTarea } from "../componentes/formulario-tarea";
import { ListaTareas } from "../componentes/tareas";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tareas" };

const GRUPOS: { id: Urgencia; titulo: string }[] = [
  { id: "vencida", titulo: "Vencidas" },
  { id: "hoy", titulo: "Hoy" },
  { id: "proxima", titulo: "Próximas" },
  { id: "sin_fecha", titulo: "Sin fecha" },
];

/** Lo que hay que hacer: en los cultivos, el mantenimiento, las compras y lo demás. */
export default async function Tareas({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const pedido = (await searchParams).tipo;
  const tipo: TipoTarea | undefined = esTipoTarea(pedido) ? pedido : undefined;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const pendientes = tareasPendientes({ tipo });
  const hechas = tareasHechas({ tipo }, 20);
  const todas = tipo ? tareasPendientes() : pendientes;
  const cuenta = (t: TipoTarea) => todas.filter((x) => x.tipo === t).length;
  return (
    <>
      <header className="cabecera-panel">
        <h1>Tareas</h1>
        <p className="resumen-portada" data-resumen-tareas>
        {textoResumenTareas(resumenTareas(ahora_s, zona))}. Lo que hay que hacer en los cultivos, el mantenimiento de las
        cajas, las compras y la preparación de sustrato.
        </p>
      </header>
      <nav className="filtros-tareas" aria-label="Tipo de tarea">
        <Link href="/tareas" aria-current={tipo === undefined ? "page" : undefined}>
          {`Todas (${todas.length})`}
        </Link>
        {(Object.keys(TIPOS_TAREA) as TipoTarea[]).map((t) => (
          <Link key={t} href={`/tareas?tipo=${t}`} aria-current={tipo === t ? "page" : undefined} data-filtro={t}>
            {`${TIPOS_TAREA[t]} (${cuenta(t)})`}
          </Link>
        ))}
      </nav>
      <div className="tareas-rejilla">
        <div className="tareas-pendientes">
          {pendientes.length === 0 ? (
            <Vacio>{tipo ? `No hay tareas pendientes de tipo «${TIPOS_TAREA[tipo]}».` : "No hay tareas pendientes."}</Vacio>
          ) : (
            GRUPOS.map((g) => {
              const suyas = pendientes.filter((t) => urgencia(t, ahora_s, zona) === g.id);
              if (suyas.length === 0) return null;
              return (
                <section key={g.id} data-grupo-tareas={g.id}>
                  <h2>
                    {`${g.titulo} (${suyas.length})`}
                  </h2>
                  <ListaTareas tareas={suyas} ahora_s={ahora_s} zona={zona} />
                </section>
              );
            })
          )}
          {hechas.length > 0 ? (
            <details className="tareas-hechas">
              <summary>{`Hechas hace poco (${hechas.length})`}</summary>
              <ListaTareas tareas={hechas} ahora_s={ahora_s} zona={zona} />
            </details>
          ) : null}
        </div>
        <section id="nueva" className="tareas-nueva">
          <h2>Apuntar una tarea</h2>
          {/* key: al cambiar de filtro, el tipo propuesto es el del filtro. */}
          <FormularioTarea
            key={tipo ?? "todas"}
            tipo={tipo ?? "general"}
            cultivos={listarCultivos()
              .filter((c) => c.fin === null)
              .map((c) => ({ id: c.id, nombre: c.nombre }))}
            estaciones={listarEstaciones().map((e) => ({ id: e.id, nombre: e.nombre }))}
          />
        </section>
      </div>
    </>
  );
}
