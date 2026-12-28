import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { Aviso } from "@/app/componentes/aviso";
import { Boton } from "@/app/componentes/boton";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { Seccion } from "@/app/componentes/compartidos";
import { textoBytes } from "@/lib/placas";
import { PARTES, copiasRestablecer, partesConIncluidas, textoCuentas } from "@/lib/restablecer";
import { conRutaBase } from "@/lib/ruta-base";
import { SUBSECCIONES_SISTEMA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";
import { borrarCopiaPrevia, restablecerInstalacion } from "./acciones";
import { PALABRA_RESTABLECER } from "./palabra";

// Cuenta lo que hay guardado en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Restablecer · Sistema" };

/**
 * Restablecer la instalación, en dos pasos y sin JavaScript: elegir qué borrar (un GET) y
 * confirmarlo escribiendo una palabra. Se llega desde Sistema › Ajustes.
 */
export default async function Restablecer({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const q = (await searchParams) ?? {};
  const pedidas = [q.partes ?? []].flat();
  const confirmando = q.paso === "confirmar";
  const elegidas = confirmando ? partesConIncluidas(pedidas) : [];
  const quedan = PARTES.filter((p) => !elegidas.includes(p));
  const copias = copiasRestablecer();
  const sinCajas = elegidas.some((p) => p.id === "estaciones");

  return (
    <>
      <CabeceraSeccion ancho="lectura" titulo="Restablecer la instalación" pestanas={SUBSECCIONES_SISTEMA} actual="sistema" etiqueta="Subsecciones de Sistema" />

      {q.hecho ? (
        <Aviso tono="exito" titulo="Instalación restablecida" data-restablecida>
          <p>
            Se ha borrado lo que elegiste.{" "}
            {q.hecho === "copia" ? "Lo de antes está en la copia de abajo: cuando no la necesites, bórrala." : "No se ha guardado ninguna copia."}{" "}
            <Link href="/">Ir al panel</Link>
          </p>
        </Aviso>
      ) : null}

      {q.hecho ? null : elegidas.length === 0 ? (
        <Seccion
          id="elegir"
          titulo="Qué borrar"
          ayuda={
            <p className="ayuda-seccion" data-ayuda-seccion>
              Para empezar de nuevo, por ejemplo al acabar las pruebas. Está marcado lo habitual para seguir con las mismas cajas. Las
              cajas no se tocan: siguen encendidas y con sus consignas.
            </p>
          }
        >
          {confirmando ? (
            <Aviso tono="aviso" como="p">
              Marca al menos una parte.
            </Aviso>
          ) : null}
          <form action={conRutaBase("/sistema/restablecer")} className="pila hueco-4" data-elegir-partes>
            <input type="hidden" name="paso" value="confirmar" />
            {PARTES.map((p) => (
              <CampoCasilla
                key={p.id}
                etiqueta={p.titulo}
                data-parte={p.id}
                ayuda={
                  <>
                    {p.detalle}
                    {p.incluye ? ` Borra también: ${p.incluye.map((i) => PARTES.find((x) => x.id === i)!.titulo.toLowerCase()).join(", ")}.` : ""} Ahora:{" "}
                    <strong>{textoCuentas(p)}</strong>.
                  </>
                }
              >
                <input type="checkbox" name="partes" value={p.id} defaultChecked={p.marcada} />
              </CampoCasilla>
            ))}
            <div>
              <Boton type="submit" variante="secundario">
                Seguir
              </Boton>
            </div>
            <p className="meta">Todavía no se borra nada: en el paso siguiente lo confirmas.</p>
          </form>
        </Seccion>
      ) : (
        <Seccion id="confirmar" titulo="Confirmar">
          <div className="pila hueco-4">
          {q.error ? (
            <Aviso tono="peligro" como="p" data-error-restablecer>
              {q.error === "palabra"
                ? `No se ha borrado nada: escribe ${PALABRA_RESTABLECER} para confirmar.`
                : "No se ha borrado nada: ha fallado la copia o el borrado. El motivo está en el registro de errores."}
            </Aviso>
          ) : null}
          <p>Se va a borrar:</p>
          <ul className="lista-marcada" data-se-borra>
            {elegidas.map((p) => (
              <li key={p.id}>
                <strong>{p.titulo}</strong>: {textoCuentas(p)}
              </li>
            ))}
          </ul>
          {quedan.length > 0 ? <p data-se-queda>Se queda: {quedan.map((p) => p.titulo.toLowerCase()).join(", ")}.</p> : null}
          {sinCajas ? (
            <Aviso tono="aviso" como="p">
              Para volver a ver una caja tendrás que darla de alta en Sistema › Ajustes › Estaciones, y escribir otra vez su contraseña.
            </Aviso>
          ) : null}
          <Aviso tono="peligro" como="p">
            No se puede deshacer desde la web.
          </Aviso>
          <form action={restablecerInstalacion} className="pila hueco-4" data-confirmar-restablecer>
            {elegidas.map((p) => (
              <input key={p.id} type="hidden" name="partes" value={p.id} />
            ))}
            <CampoCasilla
              etiqueta="Guardar antes una copia de la base"
              ayuda="Se queda junto a la base y se descarga desde esta página. Si la copia falla, no se borra nada."
            >
              <input type="checkbox" name="copia" value="si" defaultChecked />
            </CampoCasilla>
            <Campo etiqueta={`Escribe ${PALABRA_RESTABLECER} para confirmar`} obligatorio>
              <input type="text" name="palabra" autoComplete="off" autoCapitalize="characters" />
            </Campo>
            <div className="fila">
              <Boton type="submit" variante="peligro">
                Restablecer la instalación
              </Boton>
              <Link href="/sistema/restablecer" className="enlace-panel">
                Volver a elegir
              </Link>
            </div>
          </form>
          </div>
        </Seccion>
      )}

      {copias.length > 0 ? (
        <Seccion id="copias" titulo="Copias de antes de restablecer">
          <ul className="lista-limpia pila">
            {copias.map((c) => (
              <li key={c.nombre} className="fila" data-copia-previa={c.nombre}>
                <a href={conRutaBase(`/api/copia/${c.nombre}`)} download>
                  {c.nombre}
                </a>
                <span className="meta">{textoBytes(c.tamano)}</span>
                <BotonConfirmar
                  accion={borrarCopiaPrevia}
                  campos={{ nombre: c.nombre }}
                  objeto={`la copia ${c.nombre}`}
                  aviso="Es lo único que queda de lo que borraste. No se puede deshacer."
                />
              </li>
            ))}
          </ul>
        </Seccion>
      ) : null}
    </>
  );
}
