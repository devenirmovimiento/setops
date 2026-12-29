import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { haceCuanto } from "@/lib/alertas";
import { textoMedida } from "@/lib/cosecha";
import { TIPOS_ANOTACION, ahoraSegundos } from "@/lib/cultivos";
import { DIAS_PAPELERA, TITULOS_PAPELERA, diasQueQuedan, listarPapelera, type TipoPapelera } from "@/lib/papelera";
import { TIPOS_TAREA } from "@/lib/tareas";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { nombreTipo } from "@/lib/tipo-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";
import { borrarDefinitivamente, recuperar } from "./acciones";
import { cargarVista } from "@/lib/vista-activa";
import { Boton } from "@/app/componentes/boton";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { formatoFecha } from "@/lib/fechas";

// Lo que hay en la papelera cambia con cada borrado.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "papelera") };

/** Una fila de la papelera: qué es, cuándo se borró y sus dos botones. */
function Fila({
  tipo,
  id,
  titulo,
  detalle,
  objeto,
  pierde,
  borrada_en,
  ahora_s,
  noRecuperable,
}: {
  tipo: TipoPapelera;
  id: number;
  titulo: ReactNode;
  detalle: ReactNode;
  /** Para el nombre accesible de los botones: «la tarea “Regar”». */
  objeto: string;
  /** Lo que se pierde al borrarla del todo. */
  pierde: string;
  borrada_en: number;
  ahora_s: number;
  /** Por qué no se puede recuperar, si no se puede. */
  noRecuperable?: string;
}) {
  const quedan = diasQueQuedan(borrada_en, ahora_s);
  return (
    <Tarjeta como="li" className="papelera-fila" data-papelera={`${tipo}-${id}`}>
      <div className="papelera-cuerpo pila hueco-1">
        <p className="papelera-titulo">{titulo}</p>
        <p className="meta">{detalle}</p>
        <p className="meta" data-papelera-plazo>
          Borrada hace {haceCuanto(borrada_en, ahora_s * 1000)} · se borra del todo en {quedan === 1 ? "1 día" : `${quedan} días`}
          {noRecuperable ? ` · ${noRecuperable}` : ""}
        </p>
      </div>
      <div className="papelera-acciones">
        {noRecuperable ? null : (
          <form action={recuperar}>
            <input type="hidden" name="tipo" value={tipo} />
            <input type="hidden" name="id" value={id} />
            <Boton type="submit" variante="secundario" tamano="pequeno" aria-label={`Recuperar ${objeto}`}>
              Recuperar
            </Boton>
          </form>
        )}
        <BotonConfirmar
          accion={borrarDefinitivamente}
          campos={{ tipo, id }}
          etiqueta="Borrar del todo"
          confirmar="Sí, borrar del todo"
          objeto={objeto}
          aviso={`${pierde} No se puede deshacer.`}
        />
      </div>
    </Tarjeta>
  );
}

function Grupo({ tipo, cuantas, children }: { tipo: TipoPapelera; cuantas: number; children: ReactNode }) {
  if (cuantas === 0) return null;
  return (
    <Seccion id={tipo} data-papelera-grupo={tipo} titulo={<>{TITULOS_PAPELERA[tipo]} <span className="meta">({cuantas})</span></>}>
      <ul className="lista-limpia pila">{children}</ul>
    </Seccion>
  );
}

/**
 * Papelera: lo borrado en los últimos 30 días (tareas, anotaciones del diario con sus fotos,
 * cambios de fase cancelados y especies propias), para recuperarlo o borrarlo del todo. Funciona sin
 * JavaScript: cada botón es un formulario.
 */
export default async function PaginaPapelera() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const ahora_s = ahoraSegundos();
  const zona = zonaHoraria();
  const fechaHora = formatoFecha("fechaHora", zona);
  const fecha = formatoFecha("fecha", zona);
  const cuando = (t_s: number) => fechaHora.format(new Date(t_s * 1000));
  const papelera = listarPapelera(ahora_s);

  const cabecera = ayudaDePagina({
    titulo: "Papelera",
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Lo que se borra sin preguntar (tareas, anotaciones del diario con sus fotos, cambios de fase cancelados y
        especies propias) se queda aquí {DIAS_PAPELERA} días por si hace falta recuperarlo; después se borra solo. Lo que se borra con
        su cultivo o con su estación no pasa por aquí.
      </p>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        titulo={TITULO_SISTEMA}
        pestanas={SUBSECCIONES_SISTEMA}
        actual="papelera"
        etiqueta="Subsecciones de Sistema"
      />

      <Seccion id="intro" titulo="Sobre la papelera" tituloSoloLector ayuda={cabecera.ayuda}>
        {papelera.total === 0 ? <EstadoVacio>La papelera está vacía.</EstadoVacio> : null}
      </Seccion>

      <Grupo tipo="tarea" cuantas={papelera.tareas.length}>
        {papelera.tareas.map((t) => (
          <Fila
            key={t.id}
            tipo="tarea"
            id={t.id}
            titulo={t.titulo}
            detalle={[
              TIPOS_TAREA[t.tipo],
              t.hecha_en === null ? "pendiente" : "hecha",
              t.vence === null ? null : `para el ${fecha.format(new Date(t.vence * 1000))}`,
              t.cultivo_nombre ?? t.estacion_nombre,
            ]
              .filter(Boolean)
              .join(" · ")}
            objeto={`la tarea «${t.titulo}»`}
            pierde="La tarea se borra de verdad."
            borrada_en={t.borrada_en}
            ahora_s={ahora_s}
          />
        ))}
      </Grupo>

      <Grupo tipo="anotacion" cuantas={papelera.anotaciones.length}>
        {papelera.anotaciones.map((a) => {
          const fotos = a.fotos === 0 ? "" : a.fotos === 1 ? "1 foto" : `${a.fotos} fotos`;
          return (
            <Fila
              key={a.id}
              tipo="anotacion"
              id={a.id}
              titulo={[textoMedida(a), a.texto].filter(Boolean).join(" · ") || TIPOS_ANOTACION[a.tipo]}
              detalle={
                <>
                  {TIPOS_ANOTACION[a.tipo]} del {cuando(a.ts)} · <Link href={`/cultivos/${a.cultivo_id}/diario`}>{a.cultivo_nombre}</Link>
                  {fotos ? ` · con ${fotos}` : ""}
                </>
              }
              objeto={`la anotación del ${cuando(a.ts)} de «${a.cultivo_nombre}»`}
              pierde={`La anotación se borra de verdad${
                a.fotos === 0 ? "" : a.fotos === 1 ? ", con su foto" : `, con sus ${a.fotos} fotos`
              }.`}
              borrada_en={a.borrada_en}
              ahora_s={ahora_s}
            />
          );
        })}
      </Grupo>

      <Grupo tipo="fase" cuantas={papelera.fases.length}>
        {papelera.fases.map((p) => (
          <Fila
            key={p.id}
            tipo="fase"
            id={p.id}
            titulo={`${p.fase ? `${p.fase}: ` : ""}${p.perfil_nombre}`}
            detalle={
              <>
                Programado para el {cuando(p.cuando)} · <Link href={`/cultivos/${p.cultivo_id}/fases`}>{p.cultivo_nombre}</Link>
              </>
            }
            objeto={`el cambio de fase «${p.perfil_nombre}» del ${cuando(p.cuando)} de «${p.cultivo_nombre}»`}
            pierde="El cambio de fase cancelado se borra de verdad."
            borrada_en={p.borrada_en}
            ahora_s={ahora_s}
            noRecuperable={
              p.cultivo_cerrado
                ? "no se puede recuperar: el cultivo está cerrado"
                : ahora_s - p.cuando > 24 * 3600
                  ? "no se puede recuperar: su hora pasó hace más de 24 h"
                  : undefined
            }
          />
        ))}
      </Grupo>

      <Grupo tipo="especie" cuantas={papelera.especies.length}>
        {papelera.especies.map((e) => {
          const recetas = e.recetas === 0 ? "" : e.recetas === 1 ? "1 receta" : `${e.recetas} recetas`;
          return (
            <Fila
              key={e.id}
              tipo="especie"
              id={e.id}
              titulo={e.nombre}
              detalle={[nombreTipo(e.tipo), e.cientifico, recetas && `con ${recetas}`].filter(Boolean).join(" · ")}
              objeto={`la especie «${e.nombre}»`}
              pierde={`La especie se borra de verdad${recetas ? ` y ${e.recetas === 1 ? "su receta se queda" : "sus recetas se quedan"} sin especie` : ""}.`}
              borrada_en={e.borrada_en}
              ahora_s={ahora_s}
            />
          );
        })}
      </Grupo>
    </>
  );
}
