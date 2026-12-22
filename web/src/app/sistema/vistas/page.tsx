import type { Metadata } from "next";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Ayuda, Seccion } from "@/app/componentes/compartidos";

import {
  alternarOcultoVista,
  borrarVistaGuardada,
  cambiarExplicacionesVista,
  crearVistaNueva,
  renombrarVistaGuardada,
  restablecerVistaGuardada,
} from "@/app/acciones-vistas";
import { BotonConmutador } from "@/app/componentes/boton-conmutador";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";
import { describirClave, enlaceEditarVista, LARGO_NOMBRE_VISTA, rutaDeVuelta, type VistaGuardada } from "@/lib/vistas-claves";
import { cuentaOcultos, ocultosDe } from "@/lib/vistas";
import { Boton, BotonEnlace, GrupoBotones } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { Chip } from "@/app/componentes/chip";
import { Plegable } from "@/app/componentes/plegable";
import { Tarjeta } from "@/app/componentes/tarjeta";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "vistas") };

const TIPOS: Record<VistaGuardada["tipo"], string> = {
  todo: "De fábrica: lo enseña todo y no se edita",
  defecto: "De fábrica: la de los navegadores que no han elegido otra",
  propia: "Propia",
};

/** Cambiar a la vista `id` y volver a `volver` (un GET: funciona en la demo y sin JavaScript). */
function enlaceUsar(id: number, volver: string): string {
  return `/vistas/usar?id=${id}&volver=${encodeURIComponent(volver)}`;
}

/**
 * Gestionar vistas (web/README.md, «Vistas»): las vistas de la web, cuál usa este navegador,
 * lo que oculta cada una (con «Volver a enseñar») y crear, renombrar, duplicar, restablecer y
 * borrar. Todo son formularios: funciona sin JavaScript. Lo que se oculta se elige en cada
 * página con «Editar vista».
 */
export default async function PaginaVistas({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const estado = await cargarVista();
  const parametros = await searchParams;
  const vistas = estado.vistas;
  const enUso = estado.vista;
  const cuentas = cuentaOcultos();
  const volver = typeof parametros.volver === "string" ? rutaDeVuelta(parametros.volver) : null;
  const desdePedida = typeof parametros.desde === "string" ? Number(parametros.desde) : NaN;
  const desde = vistas.find((v) => v.id === desdePedida) ?? enUso ?? vistas[0];

  return (
    <>
      <CabeceraSeccion titulo={TITULO_SISTEMA} pestanas={SUBSECCIONES_SISTEMA} actual="vistas" etiqueta="Subsecciones de Sistema" />

      <div className="reparto-vistas">
        <Seccion
          id="vistas"
          titulo="Las vistas"
          ayuda={
            <Ayuda>
              Una vista dice qué partes de la web se ven: secciones (enteras, o solo sus datos o su explicación), pestañas y
              entradas de la barra, y si las explicaciones salen abiertas o tras el «?» de cada sección. Lo que oculta se
              elige en cada página con «Editar vista». Las vistas son de la web y se ven desde cualquier dispositivo; cada
              navegador recuerda cuál usa (se cambia en la barra lateral).
            </Ayuda>
          }
        >
          <ul className="lista-vistas" data-lista-vistas>
            {vistas.map((v) => {
              const ocultos = [...ocultosDe(v)];
              const n = v.tipo === "todo" ? 0 : (cuentas.get(v.id) ?? 0);
              const objeto = `la vista «${v.nombre}»`;
              return (
                <Tarjeta
                  como="li"
                  key={v.id}
                  className="vista-fila"
                  data-vista={v.nombre}
                  data-vista-tipo={v.tipo}
                  titulo={v.nombre}
                  nivel={3}
                  junto={
                    enUso?.id === v.id ? (
                      <Chip tono="exito" data-en-uso>
                        En uso en este navegador
                      </Chip>
                    ) : null
                  }
                >
                  <p className="meta">
                    {TIPOS[v.tipo]} · {v.tipo === "todo" ? "no oculta nada" : n === 0 ? "no oculta nada todavía" : n === 1 ? "oculta 1 cosa" : `oculta ${n} cosas`}
                    {v.tipo === "todo" ? " · las explicaciones, abiertas" : null}
                  </p>
                  {v.tipo === "todo" ? null : (
                    // Cómo enseña las explicaciones de las secciones: tras su «?» o abiertas.
                    <form action={cambiarExplicacionesVista} className="fila hueco-2" data-explicaciones-de={v.nombre}>
                      <input type="hidden" name="vista" value={v.id} />
                      <span className="meta" id={`explicaciones-${v.id}`}>
                        Explicaciones de las secciones:
                      </span>
                      <GrupoBotones aria-labelledby={`explicaciones-${v.id}`}>
                        <BotonConmutador
                          name="explicaciones"
                          value="plegadas"
                          aria-pressed={v.explicaciones === "plegadas"}
                          variante="secundario"
                          tamano="pequeno"
                        >
                          Tras su «?»
                        </BotonConmutador>
                        <BotonConmutador
                          name="explicaciones"
                          value="abiertas"
                          aria-pressed={v.explicaciones === "abiertas"}
                          variante="secundario"
                          tamano="pequeno"
                        >
                          Abiertas
                        </BotonConmutador>
                      </GrupoBotones>
                    </form>
                  )}
                  <p className="fila hueco-2">
                    {enUso?.id === v.id ? null : (
                      <BotonEnlace nativo variante="secundario" tamano="pequeno" href={enlaceUsar(v.id, "/sistema/vistas")} data-usar-vista>
                        Usar en este navegador
                      </BotonEnlace>
                    )}
                    {v.tipo === "todo" ? null : (
                      <BotonEnlace nativo variante="secundario" tamano="pequeno" href={enlaceUsar(v.id, enlaceEditarVista("/", true))}>
                        Editar en el panel
                      </BotonEnlace>
                    )}
                  </p>
                  {v.tipo === "propia" ? (
                    <Plegable resumen="Renombrar">
                      <form action={renombrarVistaGuardada} className="fila">
                        <input type="hidden" name="vista" value={v.id} />
                        <label className="solo-lector" htmlFor={`nombre-${v.id}`}>
                          Nombre nuevo de {objeto}
                        </label>
                        <input id={`nombre-${v.id}`} name="nombre" defaultValue={v.nombre} required maxLength={LARGO_NOMBRE_VISTA} />
                        <Boton type="submit" tamano="pequeno">
                          Guardar el nombre
                        </Boton>
                      </form>
                    </Plegable>
                  ) : null}
                  {ocultos.length > 0 ? (
                    <Plegable className="vista-ocultos" data-ocultos-de={v.nombre} resumen="Lo que oculta">
                      <ul>
                        {ocultos.map((clave) => (
                          <li key={clave}>
                            <form action={alternarOcultoVista} className="fila">
                              <input type="hidden" name="vista" value={v.id} />
                              <span>
                                {describirClave(clave)} <code className="meta">{clave}</code>
                              </span>
                              <Boton type="submit" name="clave" value={clave} variante="secundario" tamano="pequeno">
                                Volver a enseñar
                              </Boton>
                            </form>
                          </li>
                        ))}
                      </ul>
                    </Plegable>
                  ) : null}
                  <div className="fila hueco-2">
                    {v.tipo !== "todo" && n > 0 ? (
                      <BotonConfirmar
                        accion={restablecerVistaGuardada}
                        campos={{ vista: v.id }}
                        etiqueta="Enseñarlo todo"
                        confirmar="Sí, enseñarlo todo"
                        objeto={objeto}
                        aviso={`«${v.nombre}» deja de ocultar lo que ocultaba (${n === 1 ? "1 cosa" : `${n} cosas`}). No se puede deshacer.`}
                        peligro={false}
                      />
                    ) : null}
                    {v.tipo === "propia" ? (
                      <BotonConfirmar
                        accion={borrarVistaGuardada}
                        campos={{ vista: v.id }}
                        objeto={objeto}
                        aviso="La vista se borra con lo que oculta. Los navegadores que la usaban pasan a «Por defecto». No se puede deshacer."
                      />
                    ) : null}
                  </div>
                </Tarjeta>
              );
            })}
          </ul>
        </Seccion>

        <Seccion
          id="crear"
          titulo="Crear una vista"
          ayuda={<Ayuda>Parte de otra (se copia lo que oculta) o de «Todo», para empezar con todo a la vista.</Ayuda>}
        >
          <form action={crearVistaNueva} className="formulario-vista" data-crear-vista>
            {volver ? <input type="hidden" name="volver" value={volver} /> : null}
            <Campo etiqueta="Nombre">
              <input id="vista-nombre" name="nombre" required maxLength={LARGO_NOMBRE_VISTA} placeholder="Por ejemplo, «Solo lo diario»" />
            </Campo>
            <Campo etiqueta="A partir de">
              <select id="vista-desde" name="desde" defaultValue={desde ? String(desde.id) : undefined}>
                {vistas.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            {volver ? (
              <p className="meta">Al crearla, este navegador pasa a usarla y vuelves a la página para editarla.</p>
            ) : (
              <CampoCasilla etiqueta="Usarla en este navegador">
                <input type="checkbox" name="usar" value="si" defaultChecked />
              </CampoCasilla>
            )}
            <p>
              <Boton type="submit">Crear la vista</Boton>
            </p>
          </form>
        </Seccion>
      </div>
    </>
  );
}
