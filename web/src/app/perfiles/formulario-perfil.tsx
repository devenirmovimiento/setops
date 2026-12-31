"use client";

// Alta y edición de un perfil propio en la página «Perfiles»: nombre, descripción, las
// consignas que lleva un perfil (humedad, CO₂, temperatura y renovación, con los mismos campos
// y rangos que el formulario de consignas de una estación) y la variante de noche, con sus tramos
// de más (hasta cuatro huecos, siempre pintados y vacíos los que no se usan). Funciona sin
// JavaScript: es un formulario con una acción de servidor y, tras un error, vuelve con lo que se
// había escrito y cada error junto a su campo.

import { useActionState } from "react";
import type { Lazo } from "@/lib/api-estacion/consignas";
import {
  AVISO_LIMITE_CICLO,
  CAMPOS,
  CONMUTADORES,
  CONMUTADOR_VPD,
  GRUPOS,
  GRUPOS_PERFIL,
  RUTA_POR_VPD,
  campoTramo,
  esDePerfil,
  rutaNoRegular,
  textoRango,
} from "@/lib/consignas-formulario";
import { AYUDAS_FUNCIONES } from "@/lib/funciones-formulario";
import { AYUDA_FRANJA_AGUA, CAMPOS_FRANJA } from "@/lib/franja-agua";
import { CAJAS_SIN_LUZ_APAGADA, MODOS_LUZ, NOTA_LUZ_APAGADA } from "@/lib/horario-luz";
import { AYUDA_BRILLO_LUZ, CAMPO_BRILLO_LUZ } from "@/lib/brillo-luz";
import { AYUDA_LUCES_PERFIL, CAMPOS_LUCES, campoLuz } from "@/lib/luces-perfil";
import { DATOS_TIPO_LUZ, TIPOS_LUZ } from "@/lib/tipos-luz";
import { LONGITUD_MAXIMA_DESCRIPCION, LONGITUD_MAXIMA_NOMBRE } from "@/lib/perfiles-limites";
import { MAX_TRAMOS_EXTRA, TRAMO_MINIMO_MIN } from "@/lib/tramos";
import { AYUDA_UMBRAL_RIEGO, CAMPO_UMBRAL_RIEGO } from "@/lib/umbral-riego";
import { AyudaTermino } from "../componentes/ayuda-termino";
import { BotonAyudaBloque, TextoAyudaBloque } from "../componentes/ayuda-bloque";
import { Aviso } from "../componentes/aviso";
import { Boton } from "../componentes/boton";
import { Campo, CampoCasilla } from "../componentes/campo";
import { MensajeResultado } from "../componentes/compartidos";
import { Plegable } from "../componentes/plegable";
import { guardarPerfilDePagina, type EstadoPerfil, type ValoresPerfil } from "./acciones";

const GRUPOS_DEL_PERFIL = GRUPOS.filter((g) => (GRUPOS_PERFIL as readonly string[]).includes(g.grupo));
const LAZOS_DEL_PERFIL: readonly Lazo[] = GRUPOS_PERFIL;
const CAMPOS_DEL_PERFIL = CAMPOS.filter(esDePerfil);
/** Los huecos del formulario para los tramos de más: siempre los cuatro, vacíos los que no se usan. */
const RANURAS_TRAMOS = Array.from({ length: MAX_TRAMOS_EXTRA }, (_, n) => n);

const CAMPOS_AGUA: { campo: string; etiqueta: string; unidad?: string }[] = [
  { campo: CAMPOS_FRANJA.ph.minimo, etiqueta: "pH mínimo" },
  { campo: CAMPOS_FRANJA.ph.maximo, etiqueta: "pH máximo" },
  { campo: CAMPOS_FRANJA.ec.minimo, etiqueta: "Conductividad mínima", unidad: "µS/cm" },
  { campo: CAMPOS_FRANJA.ec.maximo, etiqueta: "Conductividad máxima", unidad: "µS/cm" },
];

export function FormularioPerfil({
  id,
  inicial,
  notaLuzApagada = false,
}: {
  /** Número del perfil propio que se edita; sin él, es un alta. */ id?: number;
  inicial: ValoresPerfil;
  /** Alguna caja no deja la luz apagada del todo (`hayCajaSinLuzApagada`): se dice qué hace. */
  notaLuzApagada?: boolean;
}) {
  const [estado, accion, enviando] = useActionState<EstadoPerfil | null, FormData>(guardarPerfilDePagina, null);
  // Tras un error se pinta lo escrito (el formulario se vuelve a montar con `key`).
  const v = estado?.valores ?? inicial;
  const errores = new Map<string, string[]>();
  for (const e of estado?.errores ?? []) errores.set(e.campo, [...(errores.get(e.campo) ?? []), e.mensaje]);
  const error = (campo: string) => errores.get(campo)?.join(" · ");
  const sufijo = id === undefined ? "nuevo" : `perfil-${id}`;
  const conNoche = v.noche_activa === "si";
  const errorDeNoche = [...errores.keys()].some((c) => c.startsWith("noche."));

  /** Los huecos de «Más tramos al día» que traen hora, y si alguno tiene un error. */
  const tramosPuestos = RANURAS_TRAMOS.filter((n) => (v[campoTramo(n, "desde")] ?? "") !== "").length;
  const errorDeTramos = [...errores.keys()].some((c) => c.startsWith("noche.tramos"));
  /** « de noche» o « del tramo 2»: lo que se añade a la etiqueta para quien no ve dónde está el campo. */
  const deQue = (prefijo: string) => {
    const m = /^noche\.tramos\.(\d+)\.$/.exec(prefijo);
    return m ? ` del tramo ${Number(m[1]) + 1}` : " de noche";
  };

  const camposDe = (grupo: string, prefijo: string) =>
    CAMPOS_DEL_PERFIL.filter((c) => c.grupo === grupo).map((c) => (
      <Campo
        key={c.ruta}
        etiqueta={
          prefijo ? (
            <>
              {c.etiqueta}
              <span className="solo-lector">{deQue(prefijo)}</span>
            </>
          ) : (
            c.etiqueta
          )
        }
        unidad={c.unidad}
        error={error(`${prefijo}${c.ruta}`)}
        ayuda={c.ayuda ? `${textoRango(c.ruta)}. ${c.ayuda}` : textoRango(c.ruta)}
      >
        <input
          id={`${sufijo}-${prefijo.replaceAll(".", "-")}${c.ruta.replace(".", "-")}`}
          name={`${prefijo}${c.ruta}`}
          inputMode="decimal"
          autoComplete="off"
          defaultValue={v[`${prefijo}${c.ruta}`] ?? ""}
        />
      </Campo>
    ));

  /** La casilla «no regular» de un lazo, de día o de noche. */
  const casillaDe = (lazo: Lazo, prefijo: string) => {
    const ruta = `${prefijo}${rutaNoRegular(lazo)}`;
    return (
      <CampoCasilla
        key={ruta}
        etiqueta={
          prefijo ? (
            <>
              {CONMUTADORES[lazo].etiqueta}
              <span className="solo-lector">{deQue(prefijo)}</span>
            </>
          ) : (
            CONMUTADORES[lazo].etiqueta
          )
        }
        ayuda={prefijo ? undefined : CONMUTADORES[lazo].ayuda}
        error={error(`${prefijo}${lazo}.regular`)}
      >
        <input
          id={`${sufijo}-${ruta.replaceAll(".", "-")}`}
          type="checkbox"
          name={ruta}
          value="si"
          defaultChecked={v[ruta] === "si"}
        />
      </CampoCasilla>
    );
  };

  /** La casilla «Regular por VPD», de día o de noche. */
  const casillaVpd = (prefijo: string) => {
    const ruta = `${prefijo}${RUTA_POR_VPD}`;
    return (
      <CampoCasilla
        key={ruta}
        etiqueta={
          prefijo ? (
            <>
              {CONMUTADOR_VPD.etiqueta}
              <span className="solo-lector">{deQue(prefijo)}</span>
            </>
          ) : (
            CONMUTADOR_VPD.etiqueta
          )
        }
        ayuda={
          prefijo
            ? undefined
            : `${CONMUTADOR_VPD.ayuda} Necesita el «VPD objetivo». En una caja cuyo firmware no regula por VPD, el perfil pone su HR objetivo, y la web lo dice al aplicarlo.`
        }
        error={error(`${prefijo}humedad.modo`)}
      >
        <input id={`${sufijo}-${ruta.replaceAll(".", "-")}`} type="checkbox" name={ruta} value="si" defaultChecked={v[ruta] === "si"} />
      </CampoCasilla>
    );
  };

  return (
    <form
      action={accion}
      className="formulario-consignas"
      key={estado?.marca ?? 0}
      data-formulario-perfil={id ?? "nuevo"}
      noValidate
    >
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <div className="campos">
        <Campo etiqueta="Nombre" error={error("nombre")} obligatorio>
          <input
            id={`${sufijo}-nombre`}
            name="nombre"
            defaultValue={v.nombre ?? ""}
            maxLength={LONGITUD_MAXIMA_NOMBRE}
            placeholder="Gírgola de invierno, albahaca de verano…"
            autoComplete="off"
          />
        </Campo>
        <Campo etiqueta="Descripción" ayuda="Para qué es y en qué se diferencia. Opcional." error={error("descripcion")}>
          <textarea
            id={`${sufijo}-descripcion`}
            name="descripcion"
            defaultValue={v.descripcion ?? ""}
            maxLength={LONGITUD_MAXIMA_DESCRIPCION}
            rows={2}
          />
        </Campo>
      </div>

      {/* Las cifras, como en el formulario de consignas: en el panel y en el móvil, cada campo en
            una fila con la cifra a la derecha (campos.css). El nombre y la descripción, no. */}
      <div className="consignas campos-en-fila">
        {GRUPOS_DEL_PERFIL.map((g) => (
          <fieldset key={g.grupo} data-grupo={g.grupo}>
            <legend>
              {g.titulo}
              <BotonAyudaBloque id={`${sufijo}-ayuda-${g.grupo}`} nombre={`Cómo regula: ${g.titulo}`} />
            </legend>
            <TextoAyudaBloque
              id={`${sufijo}-ayuda-${g.grupo}`}
              titulo={g.titulo}
              terminos={
                g.grupo === "renovacion"
                  ? [{ clave: "renovacion", sinBreve: true }]
                  : g.grupo === "co2"
                    ? []
                    : [{ clave: "banda" }]
              }
            >
              <p>{g.ayuda}</p>
            </TextoAyudaBloque>
            {casillaDe(g.grupo as Lazo, "")}
            {g.grupo === "humedad" ? casillaVpd("") : null}
            <div className="campos">{camposDe(g.grupo, "")}</div>
            {error(g.grupo) ? (
              <p className="error" role="alert">
                {error(g.grupo)}
              </p>
            ) : null}
          </fieldset>
        ))}

        <fieldset data-grupo="luz">
          <legend>Luz</legend>
          <p className="ayuda">
            <AyudaTermino clave="fotoperiodo" /> Se pone en la caja con las consignas, si tiene salida de luz.
            {notaLuzApagada ? ` «Siempre apagada» no llega a serlo del todo en ${CAJAS_SIN_LUZ_APAGADA}: ${NOTA_LUZ_APAGADA}.` : ""}
          </p>
          <div className="campos">
            <Campo etiqueta="Qué hace con la luz" error={error("luz")}>
              <select id={`${sufijo}-luz-modo`} name="luz_modo" defaultValue={v.luz_modo ?? ""}>
                {MODOS_LUZ.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.texto}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Enciende a las" ayuda="Solo cuenta con un horario." error={error("luz.encender_min")}>
              <input id={`${sufijo}-luz-encender`} name="luz.encender_min" type="time" step={60} defaultValue={v["luz.encender_min"] ?? ""} />
            </Campo>
            <Campo etiqueta="Apaga a las" ayuda={AYUDAS_FUNCIONES.luz} error={error("luz.apagar_min")}>
              <input id={`${sufijo}-luz-apagar`} name="luz.apagar_min" type="time" step={60} defaultValue={v["luz.apagar_min"] ?? ""} />
            </Campo>
            <Campo etiqueta="Brillo" unidad="%" ayuda={AYUDA_BRILLO_LUZ} error={error(CAMPO_BRILLO_LUZ)}>
              <input id={`${sufijo}-luz-brillo`} name={CAMPO_BRILLO_LUZ} inputMode="numeric" autoComplete="off" defaultValue={v[CAMPO_BRILLO_LUZ] ?? ""} />
            </Campo>
          </div>
        </fieldset>

        <fieldset data-grupo="luces">
          <legend>Brillo de cada luz de color</legend>
          <p className="ayuda">{AYUDA_LUCES_PERFIL}</p>
          <div className="campos">
            {TIPOS_LUZ.map((t) => (
              <Campo key={t} etiqueta={DATOS_TIPO_LUZ[t].nombre} unidad="%" ayuda={DATOS_TIPO_LUZ[t].emite} error={error(campoLuz(t))}>
                <input id={`${sufijo}-luces-${t}`} name={campoLuz(t)} inputMode="numeric" autoComplete="off" defaultValue={v[campoLuz(t)] ?? ""} />
              </Campo>
            ))}
            <Campo etiqueta="Encienden a las" ayuda="Vacías las dos, las horas de la luz del perfil." error={error(CAMPOS_LUCES.encender)}>
              <input id={`${sufijo}-luces-encender`} name={CAMPOS_LUCES.encender} type="time" step={60} defaultValue={v[CAMPOS_LUCES.encender] ?? ""} />
            </Campo>
            <Campo etiqueta="Apagan a las" error={error(CAMPOS_LUCES.apagar)}>
              <input id={`${sufijo}-luces-apagar`} name={CAMPOS_LUCES.apagar} type="time" step={60} defaultValue={v[CAMPOS_LUCES.apagar] ?? ""} />
            </Campo>
          </div>
        </fieldset>

        <fieldset data-grupo="riego">
          <legend>Riego</legend>
          <div className="campos">
            <Campo etiqueta="Riega por debajo de" unidad="%" ayuda={AYUDA_UMBRAL_RIEGO} error={error(CAMPO_UMBRAL_RIEGO)}>
              <input
                id={`${sufijo}-riego-umbral`}
                name={CAMPO_UMBRAL_RIEGO}
                inputMode="numeric"
                autoComplete="off"
                defaultValue={v[CAMPO_UMBRAL_RIEGO] ?? ""}
              />
            </Campo>
          </div>
        </fieldset>

        <fieldset data-grupo="agua">
          <legend>Agua: pH y conductividad</legend>
          <p className="ayuda">{AYUDA_FRANJA_AGUA}</p>
          <div className="campos">
            {CAMPOS_AGUA.map((c) => (
              <Campo key={c.campo} etiqueta={c.etiqueta} unidad={c.unidad} error={error(c.campo)}>
                <input
                  id={`${sufijo}-${c.campo.replaceAll("_", "-")}`}
                  name={c.campo}
                  inputMode="decimal"
                  autoComplete="off"
                  defaultValue={v[c.campo] ?? ""}
                />
              </Campo>
            ))}
          </div>
        </fieldset>

        <Plegable
          className="variante-noche"
          abierto={conNoche || errorDeNoche}
          data-variante-noche={conNoche ? "activa" : "desactivada"}
          resumen={
            <>
              Variante de noche
              <span className="ayuda">
                {conNoche
                  ? ` · de noche desde las ${v["noche.noche_desde"]} hasta las ${v["noche.dia_desde"]}`
                  : " · desactivada"}
              </span>
            </>
          }
        >
          <p className="ayuda">
            <AyudaTermino clave="ciclo-dia-noche" /> Otras consignas para la noche, p. ej. unos grados menos. La web pone cada
            juego a su hora (zona horaria de la web) en la caja cuyo cultivo manda, al aplicar el perfil en un cambio de fase. Desactivada, los valores se guardan pero no se usan.
          </p>
          <Aviso tono="aviso" como="p">
            {AVISO_LIMITE_CICLO}
          </Aviso>
          <CampoCasilla etiqueta="Usar la variante de noche">
            <input id={`${sufijo}-noche-activa`} type="checkbox" name="noche_activa" value="si" defaultChecked={conNoche} />
          </CampoCasilla>
          <div className="campos">
            <Campo etiqueta="Empieza el día" error={error("noche.dia_desde")}>
              <input
                id={`${sufijo}-noche-dia-desde`}
                name="noche.dia_desde"
                type="time"
                defaultValue={v["noche.dia_desde"] ?? ""}
              />
            </Campo>
            <Campo etiqueta="Empieza la noche" error={error("noche.noche_desde")}>
              <input
                id={`${sufijo}-noche-noche-desde`}
                name="noche.noche_desde"
                type="time"
                defaultValue={v["noche.noche_desde"] ?? ""}
              />
            </Campo>
            {GRUPOS_DEL_PERFIL.flatMap((g) => camposDe(g.grupo, "noche."))}
          </div>
          <div className="campos">
            {LAZOS_DEL_PERFIL.map((lazo) => casillaDe(lazo, "noche."))}
            {casillaVpd("noche.")}
          </div>
          <Plegable
            className="variante-noche"
            forma="titulo"
            abierto={tramosPuestos > 0 || errorDeTramos}
            data-mas-tramos={tramosPuestos}
            resumen={
              <>
                Más tramos al día
                <span className="ayuda">{tramosPuestos > 0 ? ` · ${tramosPuestos} de ${MAX_TRAMOS_EXTRA}` : " · ninguno"}</span>
              </>
            }
          >
            <p className="ayuda">
              Hasta {MAX_TRAMOS_EXTRA} tramos además del día y la noche, cada uno con su hora de empezar y sus consignas: una niebla de
              madrugada, el bajón del mediodía. Cada tramo dura hasta que empieza el siguiente, y entre dos inicios tiene que haber
              {" "}{TRAMO_MINIMO_MIN} minutos como poco. Un tramo sin hora no se guarda; para quitar uno, borra su hora. Solo cuentan con
              la variante de noche activada, y la caja necesita el firmware 0.52.0 o posterior: con uno anterior se queda con el día y
              la noche, y la web lo dice al aplicar el perfil.
            </p>
            {error("noche.tramos") ? (
              <p className="error" role="alert">
                {error("noche.tramos")}
              </p>
            ) : null}
            {RANURAS_TRAMOS.map((n) => {
              const prefijo = campoTramo(n, "");
              return (
                <fieldset key={n} data-tramo-de-mas={n}>
                  <legend>Tramo {n + 1}</legend>
                  <div className="campos">
                    <Campo etiqueta="Empieza a las" ayuda={n === 0 ? "Vacío, el tramo no se usa." : undefined} error={error(campoTramo(n, "desde"))}>
                      <input
                        id={`${sufijo}-noche-tramos-${n}-desde`}
                        name={campoTramo(n, "desde")}
                        type="time"
                        defaultValue={v[campoTramo(n, "desde")] ?? ""}
                      />
                    </Campo>
                    {GRUPOS_DEL_PERFIL.flatMap((g) => camposDe(g.grupo, prefijo))}
                  </div>
                  <div className="campos">
                    {LAZOS_DEL_PERFIL.map((lazo) => casillaDe(lazo, prefijo))}
                    {casillaVpd(prefijo)}
                  </div>
                </fieldset>
              );
            })}
          </Plegable>
        </Plegable>
      </div>

      <p className="ayuda">Los tiempos máximos y la ráfaga y el reposo de la niebla no van en un perfil: son de cada caja.</p>
      <p className="ayuda">
        Dejar algo sin regular, y los valores para plantas (menos del 60 % de humedad o de 10 °C, o renovar cada más de dos horas),
        necesitan el firmware 0.32.0 o posterior: una caja con uno anterior no admite ese perfil. Una HR o una
        temperatura máxima, el 0.33.0 o posterior.
      </p>
      <MensajeResultado resultado={estado} enviando={enviando} />
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : id === undefined ? "Crear el perfil" : "Guardar los cambios"}
        </Boton>
      </div>
    </form>
  );
}
