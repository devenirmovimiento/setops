import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "@/app/componentes/enlace";
import { CAPACIDADES, fueraDeServicio, nombreSalida } from "@/lib/api-estacion/tipos";
import {
  COOKIE_RAPIDO,
  accionRapida,
  accionesDisponibles,
  elegir,
  enlaceRapido,
  esAccionRapida,
  leerId,
  leerUltimos,
  mantenimientosRapidos,
  type Contexto,
  type IdAccionRapida,
} from "@/lib/acciones-rapidas";
import { ahoraSegundos, listarCultivos, ultimaOleada } from "@/lib/cultivos";
import { avisoIncompatible, listarEstaciones, tieneCapacidad } from "@/lib/estaciones";
import { articuloCompra, listaDeCompra } from "@/lib/inventario";
import { estacionesConDeposito, tareaOfreceRelleno } from "@/lib/mantenimiento";
import { estacionesConLuz, piezasDeEstaciones } from "@/lib/piezas-estacion";
import { nombreMedida } from "@/lib/medidas-cultivo";
import { medidasPropias, ultimasMedidas } from "@/lib/medidas-cultivo-datos";
import { recolector } from "@/lib/recolector";
import { tareasQueTocan, textoVence, urgencia } from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AnotarRapido, LucesRapidas, MantenimientoRapido, RecordarEleccion, TareasRapidas } from "../componentes/acciones-rapidas";
import { NoDisponible, EstadoVacio } from "../componentes/compartidos";
import { ListaCompra } from "../componentes/lista-compra";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { seCosecha } from "@/lib/tipo-cultivo";
import { SeccionPausa } from "../componentes/seccion-pausa";
import { BotonEnlace } from "@/app/componentes/boton";

export const dynamic = "force-dynamic";

/** El título de la pestaña dice la acción abierta («Anotar · Acciones rápidas»): la página no lleva migas. */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const p = await searchParams;
  const pedida = Array.isArray(p.accion) ? p.accion[0] : p.accion;
  return { title: esAccionRapida(pedida) ? `${accionRapida(pedida).titulo} · Acciones rápidas` : "Acciones rápidas" };
}

/** Botones de lo que ya se mide en un cultivo, como mucho; lo demás, en «Cambiar qué se mide». */
const MAXIMO_ATAJOS_MEDIDA = 8;

interface Opcion {
  id: number;
  nombre: string;
  detalle?: string;
}

/** Los botones grandes para elegir el cultivo o la caja: enlaces a la misma acción con él elegido. */
function Elegir({ accion, sobre, opciones }: { accion: IdAccionRapida; sobre: "cultivo" | "estacion"; opciones: Opcion[] }) {
  return (
    <>
      <p className="pregunta-rapida">{sobre === "cultivo" ? "¿En qué cultivo?" : "¿Qué caja?"}</p>
      <ul className="lista-limpia pila" data-elegir={sobre}>
        {opciones.map((o) => (
          <li key={o.id}>
            <Link href={enlaceRapido(accion, { [sobre]: o.id })} className="opcion-grande" data-opcion={o.id}>
              <span className="titulo-opcion" data-titulo-opcion>{o.nombre}</span>
              {o.detalle ? <span className="meta">{o.detalle}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Acciones rápidas para el móvil, delante de las cajas: anotar, hacer una foto, apuntar una
 * cosecha o una medida, marcar una tarea, la lista de la compra, encender la luz, pausar la caja y apuntar el depósito. Sin
 * `?accion=` es la lista (lo mismo que la hoja del «+» de abajo, y lo que abre ese botón sin
 * JavaScript); con ella, esa acción en una sola pantalla, preguntando antes sobre qué cultivo
 * o caja si hay más de uno.
 */
export default async function Rapido({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await searchParams;
  const pedida = Array.isArray(p.accion) ? p.accion[0] : p.accion;
  const contexto: Contexto = { cultivo: leerId(p.cultivo), estacion: leerId(p.estacion) };
  const ultimos = leerUltimos((await cookies()).get(COOKIE_RAPIDO)?.value);
  const estaciones = listarEstaciones();
  const conDeposito = estacionesConDeposito();
  const conLuz = estacionesConLuz(estaciones.map((e) => e.id));
  const disponibles = accionesDisponibles(conDeposito.size > 0, conLuz.size > 0);
  const nombreCaja = (id: number) => estaciones.find((e) => e.id === id)?.nombre ?? `caja ${id}`;
  const enCurso = listarCultivos().filter((c) => c.fin === null);

  const accion = esAccionRapida(pedida) && disponibles.some((a) => a.id === pedida) ? accionRapida(pedida) : null;
  if (!accion) {
    return (
      <>
        <header className="cabecera-panel">
          <h1>Acciones rápidas</h1>
          <p className="resumen-portada">Lo que se hace delante de las cajas, cada cosa en una sola pantalla.</p>
        </header>
        <ul className="lista-limpia rejilla-opciones" data-acciones-rapidas>
          {disponibles.map((a) => (
            <li key={a.id}>
              <Link href={enlaceRapido(a.id, contexto)} className="opcion-grande" data-accion={a.id}>
                <span className="titulo-opcion">{a.titulo}</span>
                <span className="meta">{a.detalle}</span>
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  }

  // El cultivo del que se viene manda; si se viene de una caja, sus cultivos van primero.
  const cultivoDelContexto = contexto.cultivo !== undefined ? enCurso.find((c) => c.id === contexto.cultivo) : undefined;
  const estacionPedida = contexto.estacion ?? cultivoDelContexto?.estacion_id;

  let cuerpo: React.ReactNode;
  let recordar: Contexto | null = null;
  if (accion.sobre === "cultivo") {
    // Una cosecha solo se apunta en los que se cosechan: una planta de colección no sale entre ellos.
    const anotables = accion.id === "cosecha" ? enCurso.filter((c) => seCosecha(c.tipo)) : enCurso;
    const deLaCaja = contexto.estacion !== undefined ? anotables.filter((c) => c.estacion_id === contexto.estacion).map((c) => c.id) : [];
    // Desde una caja con un solo cultivo, ese: no se pregunta.
    const pedido = contexto.cultivo ?? (deLaCaja.length === 1 ? deLaCaja[0] : undefined);
    const eleccion = elegir(anotables, pedido, [ultimos.cultivo, ...deLaCaja]);
    if (eleccion.tipo === "ninguno") {
      cuerpo = (
        <EstadoVacio
          accion={
            <BotonEnlace href="/cultivos/nuevo">
              Empezar un cultivo
            </BotonEnlace>
          }
        >
          {accion.id === "cosecha" && enCurso.length > 0 ? "No hay ningún cultivo en curso que se coseche." : "No hay ningún cultivo en curso al que anotar."}
        </EstadoVacio>
      );
    } else if (eleccion.tipo === "elegir") {
      cuerpo = (
        <Elegir
          accion={accion.id}
          sobre="cultivo"
          opciones={eleccion.opciones.map((c) => ({ id: c.id, nombre: c.nombre, detalle: nombreCaja(c.estacion_id) }))}
        />
      );
    } else {
      const c = eleccion.opcion;
      recordar = { cultivo: c.id };
      const medidas = accion.id === "medida" ? ultimasMedidas(c.id) : [];
      const como = medidas.find((m) => m.id === leerId(p.como)) ?? medidas[0];
      cuerpo = (
        <>
          <p className="sobre-que" data-sobre-cultivo={c.id}>
            En <strong>{c.nombre}</strong> <span className="meta">({nombreCaja(c.estacion_id)})</span>
            {anotables.length > 1 ? (
              <>
                {" · "}
                <Link href={enlaceRapido(accion.id)}>Otro cultivo</Link>
              </>
            ) : null}
          </p>
          {/* Lo demás que ya se mide en él, a un toque: enlaces, para que valga también sin JavaScript. */}
          {medidas.length > 1 ? (
            <nav className="fila hueco-3" aria-label="Otras medidas de este cultivo" data-medidas-anteriores>
              {medidas.filter((m) => m !== como).slice(0, MAXIMO_ATAJOS_MEDIDA).map((m) => (
                <BotonEnlace
                  key={m.id}
                  href={`${enlaceRapido("medida", { cultivo: c.id })}&como=${m.id}`}
                  variante="secundario"
                >
                  {nombreMedida(m.medida)}
                  {m.ejemplar ? ` · ${m.ejemplar}` : ""}
                </BotonEnlace>
              ))}
            </nav>
          ) : null}
          <AnotarRapido
            accion={accion.id as "anotar" | "foto" | "cosecha" | "medida"}
            cultivo={{ id: c.id, nombre: c.nombre, tipo: c.tipo }}
            ultimaOleada={accion.id === "cosecha" ? ultimaOleada(c.id) : null}
            medidas={medidas}
            propias={accion.id === "medida" ? medidasPropias() : []}
            como={como?.id}
          />
        </>
      );
    }
  } else if (accion.sobre === "estacion") {
    // Para la luz se elige entre las que llevan; la pedida se respeta aunque no lleve, y se dice: jamás la de otra.
    const candidatas = accion.id === "luz" ? estaciones.filter((e) => conLuz.has(e.id) || e.id === estacionPedida) : estaciones;
    const eleccion = elegir(candidatas, estacionPedida, [ultimos.estacion]);
    if (eleccion.tipo === "ninguno") {
      cuerpo = (
        <EstadoVacio
          accion={
            <BotonEnlace href="/estaciones">
              Dar de alta una estación
            </BotonEnlace>
          }
        >
          No hay ninguna estación dada de alta.
        </EstadoVacio>
      );
    } else if (eleccion.tipo === "elegir") {
      const conCultivo = (id: number) => enCurso.filter((c) => c.estacion_id === id).map((c) => c.nombre).join(", ");
      cuerpo = (
        <Elegir
          accion={accion.id}
          sobre="estacion"
          opciones={eleccion.opciones.map((e) => ({ id: e.id, nombre: e.nombre, detalle: conCultivo(e.id) || undefined }))}
        />
      );
    } else {
      const e = eleccion.opcion;
      recordar = { estacion: e.id };
      const otra =
        candidatas.length > 1 ? (
          <>
            {" · "}
            <Link href={enlaceRapido(accion.id)}>Otra caja</Link>
          </>
        ) : null;
      if (accion.id === "pausa") {
        const { vivo, conexion } = await recolector().instantanea(e);
        cuerpo = (
          <>
            <p className="sobre-que" data-sobre-estacion={e.id}>
              <strong>{e.nombre}</strong>
              {otra}
            </p>
            {tieneCapacidad(e, CAPACIDADES.pausa) ? (
              <SeccionPausa estacion={e} pausa={vivo.estado?.pausa} conexion={conexion} fuera={fueraDeServicio(vivo.estado)} vista="diario" />
            ) : (
              <NoDisponible>
                El firmware de esta estación no admite la pausa de mantenimiento: actualízalo en su{" "}
                <Link href={enlaceCon(rutaSeccion(e.id, "firmware"), {}, "firmware")}>«Firmware»</Link>.
              </NoDisponible>
            )}
          </>
        );
      } else if (accion.id === "luz") {
        const { vivo, conexion } = await recolector().instantanea(e);
        const estado = vivo.estado;
        const luces = Object.entries(estado?.luces_a_mano ?? {});
        const incompatible = avisoIncompatible(e);
        cuerpo = (
          <>
            <p className="sobre-que" data-sobre-estacion={e.id}>
              <strong>{e.nombre}</strong>
              {otra}
            </p>
            {!conLuz.has(e.id) ? (
              <NoDisponible>Esta caja no lleva ninguna luz.</NoDisponible>
            ) : incompatible ? (
              <NoDisponible>No se puede encender la luz de esta estación desde la web: {incompatible}.</NoDisponible>
            ) : !tieneCapacidad(e, CAPACIDADES.luces_a_mano) ? (
              <NoDisponible>
                Para encender la luz desde aquí hace falta el firmware 0.46.1 o posterior: actualízalo en su{" "}
                <Link href={enlaceCon(rutaSeccion(e.id, "firmware"), {}, "firmware")}>«Firmware»</Link>.
              </NoDisponible>
            ) : conexion === "desconectada" || luces.length === 0 ? (
              <NoDisponible>La estación no responde: no se puede encender la luz desde aquí.</NoDisponible>
            ) : (
              <LucesRapidas
                estacionId={e.id}
                luces={luces.map(([id, l]) => ({
                  id,
                  nombre: nombreSalida(id),
                  modo: l.modo,
                  restante_s: l.restante_s,
                  frenada: l.modo === "encendido" && estado?.actuadores[id]?.encendido === false,
                }))}
                conFoto={enCurso.some((c) => c.estacion_id === e.id)}
              />
            )}
          </>
        );
      } else {
        cuerpo = (
          <>
            <p className="sobre-que" data-sobre-estacion={e.id}>
              <strong>{e.nombre}</strong>
              {otra}
            </p>
            <MantenimientoRapido
              estacion={{ id: e.id, nombre: e.nombre }}
              tipos={mantenimientosRapidos({
                conDeposito: conDeposito.has(e.id),
                conAtomizadores: piezasDeEstaciones([e.id]).get(e.id)!.atomizadores,
              })}
            />
          </>
        );
      }
    }
  } else if (accion.id === "compra") {
    const compra = listaDeCompra();
    cuerpo =
      compra.length === 0 ? (
        <EstadoVacio accion={<BotonEnlace href="/inventario">Ver el inventario</BotonEnlace>}>No falta nada.</EstadoVacio>
      ) : (
        <>
          <ListaCompra articulos={compra.map(articuloCompra)} conTareas={false} />
          <p className="meta">
            <Link href="/inventario#compra" className="enlace-panel">La lista en el inventario</Link>
          </p>
        </>
      );
  } else {
    const zona = zonaHoraria();
    const ahora_s = ahoraSegundos();
    cuerpo = (
      <TareasRapidas
        tareas={tareasQueTocan(ahora_s, zona).map((t) => ({
          id: t.id,
          titulo: t.titulo,
          cuando: textoVence(t, ahora_s, zona),
          vencida: urgencia(t, ahora_s, zona) === "vencida",
          deQue: t.cultivo_nombre ?? t.estacion_nombre,
          mantenimiento: t.mantenimiento !== null && t.estacion_id !== null,
          conRelleno: tareaOfreceRelleno(t),
        }))}
      />
    );
  }

  return (
    <>
      <header className="cabecera-panel" data-ancho-pagina="lectura">
        <h1>{accion.titulo}</h1>
      </header>
      <div className="pantalla-rapida" data-pantalla-rapida={accion.id}>
        {cuerpo}
      </div>
      {recordar ? <RecordarEleccion {...recordar} /> : null}
    </>
  );
}
