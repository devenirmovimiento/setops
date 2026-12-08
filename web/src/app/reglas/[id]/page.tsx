import { Boton, BotonEnlace } from "@/app/componentes/boton";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { fechaHora } from "@/lib/grafica";
import { ambitoDe, buscarRegla, describirAccion, describirCondicion, disparosDe, ensayarRegla, textoMinutos, valorAmbito } from "@/lib/reglas";
import { valoresDeRegla } from "@/lib/reglas-formulario";
import { zonaHoraria } from "@/lib/zona-horaria";
import { BotonConfirmar } from "../../componentes/boton-confirmar";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { Ayuda, Seccion } from "../../componentes/compartidos";

import { activar, borrar, duplicar } from "../acciones";
import { EditorRegla } from "../editor";
import { ResultadoEnsayoVista, TablaDisparos } from "../piezas";
import { cargarVista } from "@/lib/vista-activa";
import { Chip } from "@/app/componentes/chip";

export const dynamic = "force-dynamic";

type Parametros = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function reglaPedida(id: string) {
  return /^\d+$/.test(id) ? buscarRegla(Number(id)) : null;
}

export async function generateMetadata({ params }: Pick<Parametros, "params">): Promise<Metadata> {
  const regla = reglaPedida((await params).id);
  return { title: regla ? `${regla.nombre} · Reglas` : "Regla no encontrada" };
}

/** Una regla: qué hace, pausarla, duplicarla, probarla, editarla, borrarla y su registro de disparos. */
export default async function FichaRegla({ params, searchParams }: Parametros) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const regla = reglaPedida((await params).id);
  if (!regla) notFound();
  const parametros = await searchParams;
  const zona = zonaHoraria();
  const ensayo = parametros.probar === "1" ? ensayarRegla(regla, ahoraSegundos()) : null;
  const disparos = disparosDe(regla.id, 100);
  return (
    <>
      <CabeceraSeccion
        titulo={regla.nombre}
        data-regla={String(regla.id)}
        junto={<Chip tono={regla.activa ? "exito" : "neutro"}>{regla.activa ? "Activa" : "En pausa"}</Chip>}
      />

      <Seccion id="resumen" className="panel" titulo="Qué hace" tituloSoloLector>
        <dl className="datos-cultivo">
          <div>
            <dt>Cuando</dt>
            <dd>{describirCondicion(regla.condicion)}</dd>
          </div>
          <div>
            <dt>Dónde</dt>
            <dd>{ambitoDe(regla)}</dd>
          </div>
          <div>
            <dt>Hace</dt>
            <dd>
              <ul className="acciones-regla pila hueco-2">
                {regla.acciones.map((a) => (
                  <li key={a.tipo}>{describirAccion(a)}</li>
                ))}
              </ul>
            </dd>
          </div>
          <div>
            <dt>Entre disparos</dt>
            <dd>{regla.espera_min === 0 ? "Sin tiempo mínimo" : `Al menos ${textoMinutos(regla.espera_min)}`}</dd>
          </div>
          <div>
            <dt>Cuenta desde</dt>
            <dd>{fechaHora(regla.vigente_desde, zona)}</dd>
          </div>
        </dl>
        <div className="fila">
          <form action={activar}>
            <input type="hidden" name="id" value={regla.id} />
            <input type="hidden" name="activa" value={regla.activa ? "0" : "1"} />
            <Boton type="submit" variante="secundario">
              {regla.activa ? "Pausar" : "Reanudar"}
            </Boton>
          </form>
          <form action={duplicar}>
            <input type="hidden" name="id" value={regla.id} />
            <Boton type="submit" variante="secundario">
              Duplicar
            </Boton>
          </form>
          <BotonEnlace variante="secundario" href={`/reglas/${regla.id}?probar=1#probar`}>
            Probar con los últimos 7 días
          </BotonEnlace>
          <BotonConfirmar
            accion={borrar}
            campos={{ id: regla.id }}
            objeto={`la regla «${regla.nombre}»`}
            aviso="Se borra la regla con su registro de disparos. Las tareas y anotaciones que ya creó se quedan. No se puede deshacer."
          />
        </div>
      </Seccion>

      {ensayo ? (
        <Seccion id="probar" titulo="Prueba con los últimos 7 días">
          <ResultadoEnsayoVista ensayo={ensayo} zona={zona} />
        </Seccion>
      ) : null}

      <Seccion
        id="registro"
        titulo="Registro de disparos"
        ayuda={<Ayuda>Cada vez que se ha disparado: cuándo, en qué caja o cultivo, con qué valor y qué hizo cada acción.</Ayuda>}
      >
        <TablaDisparos disparos={disparos} zona={zona} />
      </Seccion>

      <Seccion
        id="editar"
        titulo="Editar"
        ayuda={<Ayuda>Al guardar, la regla vuelve a empezar: lo que pasó antes no la dispara.</Ayuda>}
      >
        <EditorRegla
          id={regla.id}
          inicial={valoresDeRegla({ ...regla, ambito: valorAmbito(regla) })}
          cajas={listarEstaciones().map((e) => ({ id: e.id, nombre: e.nombre }))}
          cultivos={listarCultivos()
            .filter((c) => c.fin === null || c.id === regla.cultivo_id)
            .map((c) => ({ id: c.id, nombre: c.nombre }))}
          zona={zona}
        />
      </Seccion>
    </>
  );
}
