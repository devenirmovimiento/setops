import type { Metadata } from "next";
import { Aviso } from "@/app/componentes/aviso";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { EstadoVacio, Seccion } from "@/app/componentes/compartidos";
import Link from "@/app/componentes/enlace";
import { Tabla, type ColumnaTabla } from "@/app/componentes/tabla";
import { RUTA_LOTE, esAccionLote, leerCajas, textoAccionLote, type AccionLote } from "@/lib/acciones-lote";
import { MINUTOS_DE_PAUSA } from "@/lib/api-estacion/pausa";
import { conCiclo } from "@/lib/ciclo";
import { buscarEstacion } from "@/lib/estaciones";
import { firmwareDisponible } from "@/lib/firmware-disponible";
import { despliegueEnMarcha, preverLote, type OrdenLote, type PrevisionCaja } from "@/lib/lotes";
import { buscarPerfil, listarPerfiles } from "@/lib/perfiles";
import { conRutaBase } from "@/lib/ruta-base";
import type { ParametrosPagina } from "@/lib/tabla";
import { cargarVista } from "@/lib/vista-activa";
import { BotonPaso } from "../[id]/entregar/boton-paso";
import { empezarLote } from "./acciones";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Varias cajas a la vez · Estaciones" };

function columnas(accion: AccionLote): ColumnaTabla<PrevisionCaja>[] {
  return [
    { id: "caja", titulo: "Caja", cabeceraDeFila: true, celda: (p) => <Link href={`/estaciones/${p.id}`}>{p.nombre}</Link> },
    {
      id: "cambia",
      titulo: accion === "perfil" ? "De ahora a lo nuevo" : "Qué cambia",
      celda: (p) =>
        p.omitida !== null ? (
          <>
            <strong>No se toca.</strong> {p.omitida}
          </>
        ) : (
          <>
            {p.cambios.length > 0 ? (
              <ul className="lista-limpia">
                {p.cambios.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            ) : accion === "perfil" && p.notas.length === 0 ? (
              "Ya tiene esas consignas."
            ) : null}
            {p.notas.map((n) => (
              <span key={n} className="meta">
                {n}{" "}
              </span>
            ))}
          </>
        ),
    },
    ...(accion === "firmware"
      ? [
          {
            id: "clave",
            titulo: "Contraseña de actualización",
            celda: (p: PrevisionCaja) =>
              p.omitida !== null ? (
                "—"
              ) : p.pideClave ? (
                <Campo etiqueta={<span className="solo-lector">Contraseña de actualización de {p.nombre}</span>}>
                  <input id={`clave-${p.id}`} name={`clave-${p.id}`} type="password" minLength={8} maxLength={64} autoComplete="off" />
                </Campo>
              ) : (
                "Guardada en la web"
              ),
          },
        ]
      : []),
  ];
}

/**
 * Confirmación de una acción sobre varias cajas (`?accion=…&cajas=1,2`): qué cambiará en cada
 * una, antes de hacerlo (src/lib/lotes.ts). Página y no diálogo: funciona sin JavaScript y
 * «Reintentar» vuelve aquí con las que fallaron.
 */
export default async function ConfirmarLote({ searchParams }: { searchParams: Promise<ParametrosPagina> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const { accion } = parametros;
  const ids = leerCajas(parametros.cajas);
  const estaciones = ids.flatMap((id) => buscarEstacion(id) ?? []);

  if (!esAccionLote(accion) || estaciones.length === 0) {
    return (
      <>
        <CabeceraSeccion titulo="Varias cajas a la vez" />
        <EstadoVacio data-lote-vacio accion={<BotonEnlace href="/estaciones?ver=tabla">Elegir cajas</BotonEnlace>}>
          No hay ninguna caja elegida. Se marcan en la tabla de «Estaciones».
        </EstadoVacio>
      </>
    );
  }

  const perfil = accion === "perfil" && typeof parametros.perfil === "string" ? buscarPerfil(parametros.perfil) : null;
  const disponible = accion === "firmware" ? firmwareDisponible() : null;
  const enMarcha = accion === "firmware" ? despliegueEnMarcha() : null;
  // Los minutos se eligen con el botón: la previsión no depende de ellos.
  const orden: OrdenLote | null =
    accion === "perfil" ? (perfil ? { accion, perfil } : null) : accion === "pausar" ? { accion, minutos: MINUTOS_DE_PAUSA[0] } : { accion };
  const prevision = orden ? await preverLote(orden, estaciones) : null;
  const tocan = prevision?.filter((p) => p.omitida === null) ?? [];
  const cuantas = tocan.length === 1 ? "1 caja" : `${tocan.length} cajas`;
  const perfiles = accion === "perfil" ? listarPerfiles() : [];

  return (
    <>
      <CabeceraSeccion titulo={textoAccionLote(accion)} />
      <Seccion id="confirmar-lote" titulo="Qué cambiará en cada caja" className="confirmar-lote pila hueco-5">
        {accion === "perfil" ? (
          <form method="get" action={conRutaBase(RUTA_LOTE)} className="fila elegir-perfil-lote">
            <input type="hidden" name="accion" value="perfil" />
            <input type="hidden" name="cajas" value={ids.join(",")} />
            <Campo etiqueta="Perfil de cultivo">
              <select id="perfil-lote" name="perfil" defaultValue={perfil?.id ?? ""} required>
                <option value="">Elige un perfil…</option>
                {[false, true].map((propio) => {
                  const suyos = perfiles.filter((p) => p.propio === propio);
                  return suyos.length > 0 ? (
                    <optgroup key={String(propio)} label={propio ? "Propios" : "Predefinidos"}>
                      {suyos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre}
                        </option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </Campo>
            <Boton type="submit" variante={perfil ? "secundario" : "primario"}>
              Ver los cambios
            </Boton>
          </form>
        ) : null}
        {perfil && conCiclo(perfil) ? (
          <Aviso tono="info">Se aplican las consignas de día de este perfil, como al cargarlo a mano. Su ciclo día y noche solo lo pone un cambio de fase de un cultivo.</Aviso>
        ) : null}
        {accion === "firmware" ? (
          <p>
            {disponible
              ? `Se actualizan al ${disponible.version}. Primero una caja; si arranca bien y pasa su minuto de prueba, las demás. Cada una se reinicia: sus salidas se apagan unos segundos.`
              : "La web no tiene ningún firmware que ofrecer: la carpeta del firmware está vacía o no se ha definido al desplegar."}
          </p>
        ) : null}
        {accion === "pausar" ? <p>Con la pausa se apagan atomizadores, ventilador y calentador, y cada caja vuelve sola a regular al acabar.</p> : null}
        {enMarcha ? (
          <Aviso tono="aviso">
            Ya hay una actualización de varias cajas en marcha. <Link href={`${RUTA_LOTE}/${enMarcha.id}`}>Ver cómo va</Link>
          </Aviso>
        ) : null}
        {prevision ? (
          <form action={empezarLote} className="pila hueco-5" data-confirmar-lote={accion}>
            <input type="hidden" name="accion" value={accion} />
            {perfil ? <input type="hidden" name="perfil" value={perfil.id} /> : null}
            {ids.map((id) => (
              <input key={id} type="hidden" name="cajas" value={id} />
            ))}
            <Tabla
              titulo="Qué cambiará en cada caja"
              columnas={columnas(accion)}
              clave={(p) => p.id}
              fila={(p) => ({ "data-prevision": p.nombre, "data-omitida": p.omitida !== null ? "si" : undefined })}
              pagina={{ filas: prevision, total: prevision.length, sinFiltrar: prevision.length, pagina: 1, paginas: 1, porPagina: 0 }}
            />
            {tocan.some((p) => p.pideClave) ? (
              <CampoCasilla etiqueta="Recordar en la web las contraseñas que valgan" ayuda="Una caja sin contraseña no se actualiza; las demás, sí.">
                <input type="checkbox" name="recordar" value="si" defaultChecked />
              </CampoCasilla>
            ) : null}
            <div className="fila">
              {tocan.length === 0 ? (
                <p>No hay nada que hacer en estas cajas.</p>
              ) : enMarcha ? null : accion === "pausar" ? (
                MINUTOS_DE_PAUSA.map((m) => (
                  <Boton key={m} type="submit" name="minutos" value={m} variante={m === MINUTOS_DE_PAUSA[0] ? "primario" : "secundario"}>
                    {`Pausar ${cuantas} ${m} min`}
                  </Boton>
                ))
              ) : (
                <BotonPaso data-empezar-lote="">
                  {accion === "perfil" ? `Aplicar a ${cuantas}` : accion === "reanudar" ? `Quitar la pausa a ${cuantas}` : `Actualizar ${cuantas}`}
                </BotonPaso>
              )}
              <BotonEnlace href="/estaciones" variante="discreto">
                Cancelar
              </BotonEnlace>
            </div>
          </form>
        ) : null}
      </Seccion>
    </>
  );
}
