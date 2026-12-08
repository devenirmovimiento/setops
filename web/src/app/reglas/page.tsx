import { Boton, BotonEnlace } from "@/app/componentes/boton";
import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { fechaHora } from "@/lib/grafica";
import { PLANTILLAS_REGLA, describirAccion, describirCondicion, listarReglas } from "@/lib/reglas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Ayuda, Seccion, EstadoVacio } from "../componentes/compartidos";

import { activar } from "./acciones";
import { cargarVista } from "@/lib/vista-activa";
import { Chip } from "@/app/componentes/chip";
import { Tarjeta } from "../componentes/tarjeta";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reglas" };

/**
 * Reglas: «cuando pase esto, haz esto». La lista, con su estado y su último disparo, y las
 * plantillas para empezar. Las reglas crean tareas, mandan avisos y anotan en el diario;
 * nunca encienden, apagan ni cambian consignas.
 */
export default async function Reglas() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const reglas = listarReglas();
  const zona = zonaHoraria();
  return (
    <>
      <CabeceraSeccion
        titulo="Reglas"
        debajo={
          <p className="resumen-portada">
            Cuando pase algo en una caja o en un cultivo, crea una tarea, manda un aviso o anota en el diario. Una regla
            nunca enciende ni apaga nada ni cambia consignas: el control vive en la caja y funciona sin la web.
          </p>
        }
      />

      <Seccion
        id="lista"
        titulo={`Tus reglas (${reglas.length})`}
        acciones={
          <BotonEnlace href="/reglas/nueva">
            Nueva regla
          </BotonEnlace>
        }
      >
        {reglas.length === 0 ? (
          <EstadoVacio
            data-reglas="0"
            dibujo="en-orden"
            para="Una regla hace algo sola cuando pasa algo: crear una tarea, avisar o anotar en el diario."
            accion={
              <>
                {PLANTILLAS_REGLA.map((p) => (
                  <BotonEnlace key={p.id} href={`/reglas/nueva?plantilla=${p.id}`} variante="secundario" data-plantilla-vacio={p.id}>
                    {p.titulo}
                  </BotonEnlace>
                ))}
                <BotonEnlace href="/reglas/nueva" variante="discreto">
                  Crear una desde cero
                </BotonEnlace>
              </>
            }
          >
            Todavía no hay ninguna regla. Empieza por una plantilla: abre el editor ya relleno.
          </EstadoVacio>
        ) : (
          <ul className="lista-reglas" data-reglas={reglas.length}>
            {reglas.map((r) => (
              <Tarjeta
                como="li"
                key={r.id}
                className="tarjeta-regla"
                data-regla={r.id}
                data-activa={r.activa ? "1" : "0"}
                nivel={3}
                titulo={<Link href={`/reglas/${r.id}`}>{r.nombre}</Link>}
                junto={<Chip tono={r.activa ? "exito" : "neutro"}>{r.activa ? "Activa" : "En pausa"}</Chip>}
              >
                <p>
                  <strong>Cuando</strong> {describirCondicion(r.condicion)} <span className="suave">· {r.ambito}</span>
                </p>
                <ul className="acciones-regla pila hueco-2">
                  {r.acciones.map((a) => (
                    <li key={a.tipo}>{describirAccion(a)}</li>
                  ))}
                </ul>
                <p className="suave">
                  {r.ultimo_disparo === null
                    ? "Aún no se ha disparado."
                    : `${r.disparos === 1 ? "1 disparo" : `${r.disparos} disparos`}; el último, el ${fechaHora(r.ultimo_disparo, zona)}.`}
                </p>
                <form action={activar} className="fila">
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="activa" value={r.activa ? "0" : "1"} />
                  <Boton type="submit" variante="secundario" aria-label={`${r.activa ? "Pausar" : "Reanudar"} «${r.nombre}»`}>
                    {r.activa ? "Pausar" : "Reanudar"}
                  </Boton>
                  <BotonEnlace href={`/reglas/${r.id}`} variante="secundario" aria-label={`Ver, editar y probar «${r.nombre}»`}>
                    Ver y editar
                  </BotonEnlace>
                </form>
              </Tarjeta>
            ))}
          </ul>
        )}
      </Seccion>

      <Seccion
        id="plantillas"
        titulo="Plantillas para empezar"
        ayuda={<Ayuda>Abren el editor ya relleno: cambia lo que haga falta, pruébala con los últimos 7 días y guárdala.</Ayuda>}
      >
        <ul className="plantillas-regla">
          {PLANTILLAS_REGLA.map((p) => (
            <li key={p.id} data-plantilla={p.id}>
              <Link href={`/reglas/nueva?plantilla=${p.id}`}>{p.titulo}</Link>
            </li>
          ))}
        </ul>
      </Seccion>
    </>
  );
}
