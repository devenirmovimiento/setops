"use client";

import { useState } from "react";
import { LAZOS, avisoSinVpd, minimoCo2, objetivoPorVpd, regula, tieneLazos, tieneVpd, type Lazo } from "@/lib/api-estacion/consignas";
import type { Consignas } from "@/lib/api-estacion/tipos";
import { CAMPO_BRILLO_LUZ, textoBrilloLuz } from "@/lib/brillo-luz";
import { camposDeLuz, textoHorarioLuz, type HorarioLuz } from "@/lib/horario-luz";
import { camposDeLuces, textoLucesPerfil, type LucesPerfil } from "@/lib/luces-perfil";
import { AYUDA_POCO_A_POCO_SUELTA, DIAS_ACLIMATAR, HORAS_DE_FABRICA, HORAS_ENTRE_PASOS, leerPlan, textoCadaHoras, textoPlan } from "@/lib/aclimatacion-pasos";
import type { TipoLuz } from "@/lib/tipos-luz";
import { camposDeFranja, type FranjaAgua } from "@/lib/franja-agua";
import { CAMPO_UMBRAL_RIEGO, extrasDePerfil, textoUmbralRiego } from "@/lib/umbral-riego";
import type { VarianteNoche } from "@/lib/perfiles";
import {
  AVISO_LIMITE_CICLO,
  CAMPOS,
  CONMUTADORES,
  GRUPOS,
  GRUPOS_PERFIL,
  CONMUTADOR_VPD,
  RUTA_CO2_MINIMO,
  RUTA_POR_VPD,
  RUTA_VPD_OBJETIVO,
  RUTAS_CASILLAS,
  avisoVpdBajo,
  camposDe,
  camposDeTramosDeMas,
  cambiosPendientes,
  formatearValor,
  esDePerfil,
  mensajeDeDetalle,
  rutaNoRegular,
  textoHumedad,
  textoRango,
  textosMaximo,
  validarFormulario,
  valoresConLazos,
  valoresDesde,
  type ConsignasPerfil,
  type ValoresFormulario,
} from "@/lib/consignas-formulario";
import {
  borrarPerfilPropio,
  cambiarConsignas,
  guardarPerfilPropio,
  type EstadoAccionConsignas,
} from "../estaciones/[id]/acciones";
import { BotonConfirmar } from "./boton-confirmar";
import { Explicacion, MensajeResultado } from "./compartidos";
import { useBaseEditable } from "./usar-base-editable";
import { useErroresEstacion } from "./usar-errores-estacion";
import { AyudaTermino } from "./ayuda-termino";
import { BotonAyudaBloque, TextoAyudaBloque, type TerminoBloque } from "./ayuda-bloque";
import { Boton } from "./boton";
import { BarraAplicar } from "./barra-aplicar";
import { Campo, CampoCasilla } from "./campo";
import { Plegable } from "./plegable";
import { Aviso } from "./aviso";
import { avisoSinTramos } from "@/lib/tramos";
import { AvisoSeguridadCo2 } from "./aviso-co2";
import Link from "./enlace";
import { useAccionFormulario } from "./usar-accion-formulario";

/** Lo que necesita el navegador de un perfil (sin nada del servidor). */
export interface PerfilFormulario {
  id: string;
  nombre: string;
  descripcion: string;
  propio: boolean;
  consignas: ConsignasPerfil;
  /** Variante de noche del perfil; sin ella, como si no tuviera. */
  noche?: VarianteNoche | null;
  /** Horario de luz del perfil: se pone en la caja al aplicarlo. Sin él, no la toca. */
  luz?: HorarioLuz | null;
  /** El brillo de la luz común, igual: en una caja que la regule. */
  luz_brillo_pct?: number | null;
  /** El brillo de cada tipo de luz, igual: en una caja con luces de esos tipos. */
  luces?: LucesPerfil | null;
  /** Su umbral de riego, igual: se pone al aplicarlo; sin él, no toca el riego. */
  riego_umbral_pct?: number | null;
  /** Su franja de pH y EC del agua: no se pone en la caja, solo avisa. Va aquí para guardarla con una copia. */
  agua?: FranjaAgua | null;
}

/** Variante de noche tal como está en el formulario del perfil (textos sin validar). */
interface NocheFormulario {
  activa: boolean;
  dia_desde: string;
  noche_desde: string;
  valores: ValoresFormulario;
}

/** «08:00» para un `<input type="time">`. */
function hora(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** La noche de un perfil, o una de partida con sus mismas consignas y de 8:00 a 20:00, desactivada. */
function nocheDe(consignas: ConsignasPerfil, noche: VarianteNoche | null): NocheFormulario {
  return {
    activa: noche?.activa ?? false,
    dia_desde: hora(noche?.dia_desde_min ?? 8 * 60),
    noche_desde: hora(noche?.noche_desde_min ?? 20 * 60),
    valores: valoresConLazos(noche?.consignas ?? consignas),
  };
}

/** Temperaturas con las que se enseña a cuánta humedad equivale un VPD. */
const TEMPERATURAS_EJEMPLO_C = [18, 22, 27];

/**
 * Lo que acompaña al campo del VPD objetivo: el aviso de que por debajo de 0,3 kPa no es fiable y
 * a qué humedad equivale a varias temperaturas, ya con los recortes que hará la caja.
 */
function NotasVpd({ valor, banda, maxima }: { valor: string | undefined; banda: string | undefined; maxima: string | undefined }) {
  const numero = (texto: string | undefined) => {
    const limpio = (texto ?? "").trim().replace(",", ".");
    return limpio !== "" && /^\d+(\.\d+)?$/.test(limpio) ? Number(limpio) : null;
  };
  const vpd = numero(valor);
  const bajo = avisoVpdBajo(valor);
  const b = numero(banda);
  const equivalencias =
    vpd !== null && b !== null
      ? TEMPERATURAS_EJEMPLO_C.flatMap((t) => {
          const o = objetivoPorVpd(
            {
              humedad: {
                objetivo_pct: 0,
                banda_pct: b,
                maxima_pct: numero(maxima),
                modo: "vpd",
                vpd_objetivo_kpa: vpd,
              },
            },
            t,
          );
          return o ? [`${formatearValor(Math.round(o.objetivo_pct))} % a ${t} °C${o.motivo === "vpd" ? "" : " (recortada)"}`] : [];
        })
      : [];
  if (!bajo && equivalencias.length === 0) return null;
  return (
    <>
      {bajo ? (
        <Aviso tono="aviso" como="p" data-vpd-bajo>
          {bajo}
        </Aviso>
      ) : null}
      {equivalencias.length > 0 ? (
        <p className="ayuda" data-vpd-equivale>
          Equivale a una humedad del {equivalencias.join(", ")}. Es el VPD del aire: la hoja suele estar a otra temperatura.
        </p>
      ) : null}
    </>
  );
}

/** Grupo de los tiempos máximos: salvaguardas de la caja, plegadas. */
const GRUPO_SALVAGUARDAS = "tiempos_maximos";

/** Las consignas de un perfil en una línea; lo que no se regula, dicho así. */
function resumenPerfil(c: ConsignasPerfil): string {
  const n = (v: number) => String(v).replace(".", ",");
  return [
    textoHumedad(c),
    ...textosMaximo(c, "humedad"),
    regula(c, "co2") ? `CO₂ máx. ${c.co2.maximo_ppm} ppm` : "CO₂ sin límite",
    regula(c, "temperatura") ? `${n(c.temperatura.objetivo_c)} ± ${n(c.temperatura.banda_c)} °C` : "temperatura sin regular",
    ...textosMaximo(c, "temperatura"),
  ].join(" · ");
}

function iguales(a: ValoresFormulario, b: ValoresFormulario): boolean {
  return (
    CAMPOS.every((c) => (a[c.ruta] ?? "").trim() === (b[c.ruta] ?? "").trim()) && RUTAS_CASILLAS.every((ruta) => (a[ruta] === "si") === (b[ruta] === "si"))
  );
}

export function FormularioConsignas({
  estacionId,
  consignas,
  perfiles,
  conValvulaCo2 = false,
  tiposLuz = [],
  conCiclo = false,
  luzRegulable = false,
  conTramos = true,
}: {
  estacionId: number;
  consignas: Consignas;
  perfiles: PerfilFormulario[];
  /** La caja lleva una válvula de CO₂ montada: se enseña el «CO₂ mínimo». */
  conValvulaCo2?: boolean;
  /** Los tipos de luz de la caja que se programan por separado: el perfil le pone a cada uno su brillo. */
  tiposLuz?: readonly TipoLuz[];
  /** La caja alterna consignas de día y de noche: no se ofrece «Aplicar poco a poco». */
  conCiclo?: boolean;
  /** La caja lleva luz y su firmware la regula: el brillo del perfil cuenta. */
  luzRegulable?: boolean;
  /** El firmware de la caja lleva los tramos de más de un perfil (capacidad `tramos`); si no, solo su día y su noche. */
  conTramos?: boolean;
}) {
  const [perfilElegido, setPerfilElegido] = useState("");
  const [nota, setNota] = useState<string | null>(null);
  const [noche, setNoche] = useState<NocheFormulario>(() => nocheDe(consignas, null));
  // El perfil cargado, si lleva horario de luz o umbral de riego: va con las consignas hasta que se aplica o se deshace.
  const [perfilLuz, setPerfilLuz] = useState<string | null>(null);
  const [aceptaCo2, setAceptaCo2] = useState(false);
  // «Aplicar poco a poco» (src/lib/aclimatacion.ts): en blanco o 0, de golpe.
  const [diasPoco, setDiasPoco] = useState("");
  const [cadaPoco, setCadaPoco] = useState(String(HORAS_DE_FABRICA));
  const planPoco = conCiclo ? null : leerPlan(diasPoco.trim(), cadaPoco);

  const [cambio, accionCambiar, cambiando] = useAccionFormulario<EstadoAccionConsignas>(cambiarConsignas, { casillasControladas: true });
  const [guardado, accionGuardar, guardando] = useAccionFormulario<EstadoAccionConsignas>(guardarPerfilPropio, { casillasControladas: true });

  // Lo confirmado por la estación pasa a ser la base; si sus consignas cambian por otro
  // lado y no hay nada a medio editar, el formulario se pone al día (usar-base-editable.ts).
  const { base, valores, setValores, valoresBase, modificado } = useBaseEditable(
    consignas,
    cambio ? { marca: cambio.marca, ok: cambio.ok, valor: cambio.consignas } : null,
    {
      valoresDe: valoresDesde,
      iguales,
      alConfirmar: () => {
        setNota(null);
        setPerfilLuz(null);
        setAceptaCo2(false);
        setDiasPoco("");
      },
    },
  );
  // Los campos de la caja que el firmware de esta estación no trae (ráfaga y reposo en
  // uno anterior) no se muestran, y así tampoco se envían.
  const campos = camposDe(base, valores, conValvulaCo2);
  // Empezar a enriquecer con CO₂: hay que aceptar el aviso de seguridad.
  const conAvisoCo2 = minimoCo2(base) === null && (valores[RUTA_CO2_MINIMO] ?? "").trim() !== "";
  // Con un firmware que no apaga lazos (capacidad `lazos_apagables`), los rangos de antes y sin
  // casillas «no regular», salvo la de un perfil cargado que apaga uno: con su error, para quitarla.
  const lazos = tieneLazos(base);
  const conCasilla = (lazo: Lazo, v: ValoresFormulario) => lazos || v[rutaNoRegular(lazo)] === "si";
  // Regular por VPD, solo si la caja lo sabe hacer (capacidad `humedad_vpd`).
  const conVpd = tieneVpd(base);

  const [salvaguardasAbiertas, setSalvaguardasAbiertas] = useState<boolean | null>(null);
  const validacion = validarFormulario(base, valores);
  const erroresPorCampo = new Map<string, string[]>();
  if (!validacion.ok) {
    for (const d of validacion.detalles) {
      const lista = erroresPorCampo.get(d.campo) ?? [];
      lista.push(mensajeDeDetalle(d));
      erroresPorCampo.set(d.campo, lista);
    }
  }
  // Lo que rechazó la estación (p. ej. una pausa que no pasa del reposo de la niebla de la caja),
  // en su campo mientras siga con lo que se envió y la web no tenga ya su propio error.
  const erroresEstacion = useErroresEstacion(cambio, valores);
  for (const [ruta, mensajes] of erroresEstacion) {
    if (!erroresPorCampo.has(ruta)) erroresPorCampo.set(ruta, mensajes);
  }
  // Lo mismo que marca cada campo en ámbar, en una lista junto al botón de aplicar.
  const pendientes = cambiosPendientes(valoresBase, valores, campos);
  const rutasCambiadas = new Set(pendientes.map((p) => p.ruta));

  // Las salvaguardas casi nunca se tocan: van plegadas, y se abren solas si alguna tiene un
  // error (de la web o de la estación) o un cambio sin aplicar, para que no quede oculto.
  const camposSalvaguarda = campos.filter((c) => c.grupo === GRUPO_SALVAGUARDAS);
  const salvaguardasConAlgo =
    erroresPorCampo.has(GRUPO_SALVAGUARDAS) ||
    camposSalvaguarda.some((c) => erroresPorCampo.has(c.ruta) || rutasCambiadas.has(c.ruta)) ||
    (cambio?.errores ?? []).some((e) => e.campo.startsWith(GRUPO_SALVAGUARDAS));
  const salvaguardasConError =
    erroresPorCampo.has(GRUPO_SALVAGUARDAS) || camposSalvaguarda.some((c) => erroresPorCampo.has(c.ruta));
  const salvaguardasCambiadas = camposSalvaguarda.filter((c) => rutasCambiadas.has(c.ruta)).length;
  // Se abre al aparecer el error o el cambio; luego se puede plegar a mano, y el resumen
  // plegado sigue diciendo que hay algo.
  const [conAlgoAntes, setConAlgoAntes] = useState(salvaguardasConAlgo);
  if (salvaguardasConAlgo !== conAlgoAntes) {
    setConAlgoAntes(salvaguardasConAlgo);
    if (salvaguardasConAlgo) setSalvaguardasAbiertas(true);
  }

  function cambiarValor(ruta: string, texto: string) {
    setValores((v) => ({ ...v, [ruta]: texto }));
  }

  function cargarPerfil(id: string) {
    setPerfilElegido(id);
    const perfil = perfiles.find((p) => p.id === id);
    if (!perfil) return;
    const delPerfil = valoresConLazos(perfil.consignas);
    // A una caja que no regula por VPD no se le manda: va la humedad del perfil, y se dice.
    if (!conVpd) {
      delete delPerfil[RUTA_POR_VPD];
      delete delPerfil[RUTA_VPD_OBJETIVO];
    }
    setValores((v) => ({ ...v, ...delPerfil }));
    setNoche(nocheDe(perfil.consignas, perfil.noche ?? null));
    setPerfilLuz(perfil.luz || (perfil.luz_brillo_pct != null && luzRegulable) || (perfil.luces && tiposLuz.length > 0) || perfil.riego_umbral_pct != null ? perfil.id : null);
    const sinVpd = avisoSinVpd(base, perfil.consignas);
    setNota(`Perfil «${perfil.nombre}» cargado en el formulario. Revísalo y pulsa «Aplicar a la estación».${sinVpd ? ` ${sinVpd}` : ""}`);
  }

  function deshacer() {
    setValores(valoresBase);
    setPerfilElegido("");
    setPerfilLuz(null);
    setNota(null);
    setDiasPoco("");
  }

  /** La casilla «no regular» de un grupo con lazo (los tiempos máximos no tienen). */
  function casillaLazo(grupo: string) {
    const lazo = LAZOS.find((l) => l === grupo);
    if (!lazo || !conCasilla(lazo, valores)) return null;
    const ruta = rutaNoRegular(lazo);
    return (
      <CampoCasilla
        etiqueta={CONMUTADORES[lazo].etiqueta}
        ayuda={CONMUTADORES[lazo].ayuda}
        error={erroresPorCampo.get(`${lazo}.regular`)?.join(" · ")}
        estado={rutasCambiadas.has(ruta) ? "cambiado" : undefined}
      >
        <input
          id={`consigna-${lazo}-no-regular`}
          type="checkbox"
          name={ruta}
          value="si"
          checked={valores[ruta] === "si"}
          onChange={(e) => cambiarValor(ruta, e.target.checked ? "si" : "")}
        />
      </CampoCasilla>
    );
  }

  /** La casilla «Regular por VPD» del grupo de la humedad, con a cuánto equivale ahora. */
  function casillaVpd(grupo: string) {
    if (grupo !== "humedad" || !conVpd) return null;
    return (
      <CampoCasilla
        etiqueta={CONMUTADOR_VPD.etiqueta}
        ayuda={CONMUTADOR_VPD.ayuda}
        error={erroresPorCampo.get("humedad.modo")?.join(" · ")}
        estado={rutasCambiadas.has(RUTA_POR_VPD) ? "cambiado" : undefined}
      >
        <input
          id="consigna-humedad-por-vpd"
          type="checkbox"
          name={RUTA_POR_VPD}
          value="si"
          checked={valores[RUTA_POR_VPD] === "si"}
          onChange={(e) => cambiarValor(RUTA_POR_VPD, e.target.checked ? "si" : "")}
        />
      </CampoCasilla>
    );
  }

  const predefinidos = perfiles.filter((p) => !p.propio);
  const propios = perfiles.filter((p) => p.propio);
  const perfilActual = perfiles.find((p) => p.id === perfilElegido);
  const conExtras = perfiles.find((p) => p.id === perfilLuz);
  /** Los tramos de más del perfil cargado: este formulario no los edita, los conserva al guardar. */
  const tramosDeMas = perfilActual?.noche?.activa ? (perfilActual.noche.tramos ?? []) : [];
  const luzPendiente = conExtras?.luz ?? null;
  const brilloPendiente = luzRegulable ? (conExtras?.luz_brillo_pct ?? null) : null;
  const lucesPendientes = tiposLuz.length > 0 ? (conExtras?.luces ?? null) : null;
  const riegoPendiente = conExtras?.riego_umbral_pct ?? null;
  const cuantos = pendientes.length + (luzPendiente ? 1 : 0) + (brilloPendiente !== null ? 1 : 0) + (lucesPendientes ? 1 : 0) + (riegoPendiente !== null ? 1 : 0);

  function grupo(g: (typeof GRUPOS)[number]) {
    const erroresGrupo = erroresPorCampo.get(g.grupo) ?? [];
    // Una sola ayuda por grupo: cómo regula y los términos que le tocan. Las salvaguardas ya van
    // dentro de su plegable y enseñan su texto a la vista al abrirlo: su «?» es el del término.
    const idAyuda = `ayuda-grupo-${g.grupo}`;
    const salvaguardas = g.grupo === GRUPO_SALVAGUARDAS;
    const deLaCaja = campos.some((c) => c.grupo === g.grupo && c.deLaCaja);
    const terminos: TerminoBloque[] = [];
    if (g.grupo === "humedad" || g.grupo === "temperatura") terminos.push({ clave: "banda" });
    // Lo que son las ráfagas y la renovación ya lo dice el texto del grupo: solo su enlace.
    if (g.grupo === "humedad" && deLaCaja) terminos.push({ clave: "rafagas", sinBreve: true });
    if (g.grupo === "renovacion") terminos.push({ clave: "renovacion", sinBreve: true });
    return (
      <fieldset key={g.grupo} data-grupo={g.grupo}>
        <legend>
          {g.titulo}
          {salvaguardas ? (
            <AyudaTermino clave="tiempo-maximo" />
          ) : (
            <BotonAyudaBloque id={idAyuda} nombre={`Cómo regula: ${g.titulo}`} />
          )}
          {(GRUPOS_PERFIL as readonly string[]).includes(g.grupo) ? null : (
            <span className="ayuda"> · no lo cambian los perfiles</span>
          )}
        </legend>
        {salvaguardas ? (
          <p className="ayuda">{g.ayuda}</p>
        ) : (
          <TextoAyudaBloque id={idAyuda} titulo={g.titulo} terminos={terminos}>
            <p>{g.ayuda}</p>
            {g.ayudaDeLaCaja && deLaCaja ? <p>{g.ayudaDeLaCaja}</p> : null}
          </TextoAyudaBloque>
        )}
        {casillaLazo(g.grupo)}
        {casillaVpd(g.grupo)}
        <div className="campos">
          {campos
            .filter((c) => c.grupo === g.grupo)
            .map((c) => {
              const errs = erroresPorCampo.get(c.ruta) ?? [];
              const idInput = `consigna-${c.ruta.replace(".", "-")}`;
              const cambiado = rutasCambiadas.has(c.ruta);
              return (
                <Campo
                  key={c.ruta}
                  etiqueta={c.etiqueta}
                  unidad={c.unidad}
                  estado={cambiado ? "cambiado" : undefined}
                  // Con su explicación larga (ráfaga y reposo): en el móvil, debajo a todo el
                  // ancho y no junto a la cifra (campos.css).
                  className={c.ayuda ? "campo-explicado" : undefined}
                  error={errs.length ? errs.join(" · ") : undefined}
                  ayuda={errs.length ? undefined : c.ayuda ? `${textoRango(c.ruta, lazos)}. ${c.ayuda}` : textoRango(c.ruta, lazos)}
                  extra={
                    c.ruta === RUTA_VPD_OBJETIVO ? (
                      <NotasVpd valor={valores[c.ruta]} banda={valores["humedad.banda_pct"]} maxima={valores["humedad.maxima_pct"]} />
                    ) : undefined
                  }
                >
                  <input
                    id={idInput}
                    name={c.ruta}
                    inputMode="decimal"
                    autoComplete="off"
                    value={valores[c.ruta] ?? ""}
                    onChange={(e) => cambiarValor(c.ruta, e.target.value)}
                  />
                </Campo>
              );
            })}
        </div>
        {erroresGrupo.length ? (
          <p className="error" role="alert">
            {erroresGrupo.join(" · ")}
          </p>
        ) : null}
      </fieldset>
    );
  }

  const gruposCultivo = GRUPOS.filter((g) => g.grupo !== GRUPO_SALVAGUARDAS);
  const grupoSalvaguardas = GRUPOS.find((g) => g.grupo === GRUPO_SALVAGUARDAS)!;

  return (
    // `campos-en-fila`: en el móvil y en el panel derecho, cada campo en una fila con la cifra a
    // la derecha (campos.css); los demás formularios con `.formulario-consignas`, como siempre.
    <div className="consignas campos-en-fila">
      <form {...accionCambiar} className="formulario-consignas" data-formulario="aplicar" noValidate>
        <input type="hidden" name="estacion_id" value={estacionId} />
        <input type="hidden" name="original" value={JSON.stringify(base)} />
        {perfilLuz && conExtras ? <input type="hidden" name="perfil_luz" value={perfilLuz} /> : null}

        <div className="fila">
          <label htmlFor="perfil">Perfil de cultivo</label>
          <select id="perfil" value={perfilElegido} onChange={(e) => cargarPerfil(e.target.value)}>
            <option value="">Elige un perfil para rellenar las consignas…</option>
            <optgroup label="Predefinidos">
              {predefinidos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </optgroup>
            {propios.length > 0 ? (
              <optgroup label="Propios">
                {propios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </div>
        {perfilActual ? <p className="ayuda">{perfilActual.descripcion || "Perfil propio."}</p> : null}
        {nota ? <p className="nota-perfil">{nota}</p> : null}

        {/* En un monitor ancho, los grupos van de dos en dos o de tres en tres (utilidades.css). */}
        <div className="rejilla-secciones hueco-5" data-grupos-consignas>
          {gruposCultivo.map(grupo)}
        </div>

        <Plegable
          className="salvaguardas"
          data-salvaguardas
          abierto={salvaguardasAbiertas ?? salvaguardasConAlgo}
          onToggle={(e) => setSalvaguardasAbiertas(e.currentTarget.open)}
          resumen={
            <>
              Salvaguardas: tiempos máximos
              <span className="ayuda">
              {salvaguardasConError
                ? " · revisa los errores"
                : salvaguardasCambiadas === 1
                  ? " · un cambio sin aplicar"
                  : salvaguardasCambiadas > 1
                    ? ` · ${salvaguardasCambiadas} cambios sin aplicar`
                    : " · casi nunca hace falta tocarlas"}
              </span>
            </>
          }
        >
          {grupo(grupoSalvaguardas)}
        </Plegable>

        <div className="pendientes-consignas" data-pendientes={cuantos}>
          {cuantos ? (
            <>
              <p className="ayuda">
                {cuantos === 1 ? "Un cambio sin aplicar:" : `${cuantos} cambios sin aplicar:`}
              </p>
              <ul>
                {pendientes.map((p) => (
                  <li key={p.ruta}>{p.texto}</li>
                ))}
                {luzPendiente ? <li data-luz-pendiente>Horario del perfil: {textoHorarioLuz(luzPendiente)}, si la caja tiene luz</li> : null}
                {brilloPendiente !== null ? <li data-brillo-pendiente>Brillo del perfil: {textoBrilloLuz(brilloPendiente)}</li> : null}
                {lucesPendientes ? <li data-luces-pendientes>Luces del perfil: {textoLucesPerfil(lucesPendientes, tiposLuz)}</li> : null}
                {riegoPendiente !== null ? <li data-riego-pendiente>Umbral del perfil: {textoUmbralRiego(riegoPendiente)}, si la caja tiene riego</li> : null}
              </ul>
            </>
          ) : (
            <p className="ayuda">El formulario muestra las consignas en uso.</p>
          )}
        </div>

        {conCiclo ? null : (
          <div className="campos" data-poco-a-poco>
            <Campo
              etiqueta="Aplicar poco a poco, en"
              unidad="días"
              ayuda={AYUDA_POCO_A_POCO_SUELTA}
              className="campo-explicado"
              error={planPoco === undefined ? `De ${DIAS_ACLIMATAR.min} a ${DIAS_ACLIMATAR.max} días enteros.` : undefined}
            >
              <input
                id="consigna-aclimatar-dias"
                name="aclimatar_dias"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                value={diasPoco}
                onChange={(e) => setDiasPoco(e.target.value)}
              />
            </Campo>
            <Campo etiqueta="Un paso">
              <select id="consigna-aclimatar-cada" name="aclimatar_cada_h" value={cadaPoco} onChange={(e) => setCadaPoco(e.target.value)}>
                {HORAS_ENTRE_PASOS.map((h) => (
                  <option key={h} value={h}>
                    {textoCadaHoras(h)}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
        )}

        {conAvisoCo2 ? <AvisoSeguridadCo2 id="consigna-acepta-co2" aceptado={aceptaCo2} cambiar={setAceptaCo2} /> : null}

        <BarraAplicar
          enviando={cambiando}
          bloqueado={guardando || (conAvisoCo2 && !aceptaCo2)}
          motivo={conAvisoCo2 && !aceptaCo2 ? "Acepta el aviso de seguridad del CO₂ para poder aplicarlo." : planPoco ? `Va poco a poco, ${textoPlan(planPoco)}: al aplicar se pone el primero.` : undefined}
          modificado={modificado || cuantos > 0}
          cambios={cuantos}
          errores={!validacion.ok || planPoco === undefined}
          deshacer={deshacer}
        />

        <MensajeResultado resultado={cambio} />
      </form>

      {/* Plegado: se usa menos que aplicar, y abierto alargaba el grupo a más de dos pantallas
          del móvil. Se abre solo con el resultado de «Guardar», para que no quede oculto. */}
      <Plegable
        className="bloque-perfiles-propios"
        data-perfiles-propios={propios.length}
        abierto={guardado !== null}
        resumen={
          <>
            Perfiles propios
            <span className="ayuda">
              {propios.length === 0
                ? " · ninguno guardado"
                : propios.length === 1
                  ? " · uno guardado"
                  : ` · ${propios.length} guardados`}
            </span>
          </>
        }
      >
        <form {...accionGuardar} className="guardar-perfil" data-formulario="perfil" noValidate>
          {/* El perfil se guarda con lo que hay ahora en el formulario de arriba, aplicado o no. */}
          {CAMPOS.filter(esDePerfil).map((c) => (
            <input key={c.ruta} type="hidden" name={c.ruta} value={valores[c.ruta] ?? ""} />
          ))}
          {RUTAS_CASILLAS.map((ruta) => (
            <input key={ruta} type="hidden" name={ruta} value={valores[ruta] ?? ""} />
          ))}
          {/* El horario de luz del perfil cargado, si lleva: se guarda con el nuevo. */}
          {perfilActual?.luz
            ? Object.entries(camposDeLuz(perfilActual.luz)).map(([campo, valor]) => <input key={campo} type="hidden" name={campo} value={valor} />)
            : null}
          {perfilActual?.luz_brillo_pct != null ? <input type="hidden" name={CAMPO_BRILLO_LUZ} value={perfilActual.luz_brillo_pct} /> : null}
          {perfilActual?.luces
            ? Object.entries(camposDeLuces(perfilActual.luces)).map(([campo, valor]) => <input key={campo} type="hidden" name={campo} value={valor} />)
            : null}
          {perfilActual?.riego_umbral_pct != null ? <input type="hidden" name={CAMPO_UMBRAL_RIEGO} value={perfilActual.riego_umbral_pct} /> : null}
          {perfilActual?.agua
            ? Object.entries(camposDeFranja(perfilActual.agua)).map(([campo, valor]) => <input key={campo} type="hidden" name={campo} value={valor} />)
            : null}
          {/* Los tramos de más del perfil cargado (o del propio que se sustituye, si no se carga otro): aquí no
              se editan, pero se guardan con el nuevo mientras la variante de noche siga activada. */}
          {Object.entries(camposDeTramosDeMas(tramosDeMas)).map(([campo, valor]) => (
            <input key={campo} type="hidden" name={campo} value={valor} />
          ))}
          <Plegable
            className="variante-noche"
            data-variante-noche={noche.activa ? "activa" : "desactivada"}
            resumen={
              <>
                Variante de noche
                <span className="ayuda">
                  {noche.activa ? ` · de noche desde las ${noche.noche_desde} hasta las ${noche.dia_desde}` : " · desactivada"}
                </span>
              </>
            }
          >
            <p className="ayuda">
              <AyudaTermino clave="ciclo-dia-noche" /> Otras consignas para la noche, p. ej. unos grados menos. La web pone cada
              juego a su hora (zona horaria de la web) en la caja cuyo cultivo manda, al aplicar el perfil en un cambio
              de fase. Los perfiles predefinidos traen una noche prudente desactivada: márcala y guarda el perfil como
              propio para usarla.
            </p>
            <Aviso tono="aviso" como="p" data-aviso-ciclo>
              {AVISO_LIMITE_CICLO}
            </Aviso>
            {tramosDeMas.length > 0 ? (
              <p className="ayuda" data-tramos-conservados={tramosDeMas.length}>
                «{perfilActual?.nombre}» lleva además {tramosDeMas.length === 1 ? "1 tramo más" : `${tramosDeMas.length} tramos más`} al día
                (desde {tramosDeMas.map((t) => `las ${hora(t.desde_min).replace(/^0/, "")}`).join(", ")}): se guardan con el perfil tal como
                están, si la variante de noche sigue activada. Se cambian en la página «Perfiles».
              </p>
            ) : null}
            {tramosDeMas.length > 0 && !conTramos ? (
              <Aviso tono="aviso" como="p" data-aviso-sin-tramos>
                {avisoSinTramos(tramosDeMas.length)}
              </Aviso>
            ) : null}
            <CampoCasilla etiqueta="Usar la variante de noche">
              <input
                type="checkbox"
                name="noche_activa"
                value="si"
                checked={noche.activa}
                onChange={(e) => setNoche((n) => ({ ...n, activa: e.target.checked }))}
              />
            </CampoCasilla>
            <div className="campos">
              <Campo etiqueta="Empieza el día">
                <input
                  id="noche-dia-desde"
                  name="noche.dia_desde"
                  type="time"
                  value={noche.dia_desde}
                  onChange={(e) => setNoche((n) => ({ ...n, dia_desde: e.target.value }))}
                />
              </Campo>
              <Campo etiqueta="Empieza la noche">
                <input
                  id="noche-noche-desde"
                  name="noche.noche_desde"
                  type="time"
                  value={noche.noche_desde}
                  onChange={(e) => setNoche((n) => ({ ...n, noche_desde: e.target.value }))}
                />
              </Campo>
              {CAMPOS.filter((c) => esDePerfil(c) && (conVpd || c.ruta !== RUTA_VPD_OBJETIVO)).map((c) => {
                const idInput = `noche-${c.ruta.replace(".", "-")}`;
                return (
                  <Campo
                    key={c.ruta}
                    etiqueta={
                      <>
                        {c.etiqueta}
                        <span className="solo-lector"> de noche</span>
                      </>
                    }
                    unidad={c.unidad}
                    ayuda={c.ayuda ? `${textoRango(c.ruta, lazos)}. ${c.ayuda}` : textoRango(c.ruta, lazos)}
                    extra={
                      c.ruta === RUTA_VPD_OBJETIVO ? (
                        <NotasVpd valor={noche.valores[c.ruta]} banda={noche.valores["humedad.banda_pct"]} maxima={noche.valores["humedad.maxima_pct"]} />
                      ) : undefined
                    }
                  >
                    <input
                      id={idInput}
                      name={`noche.${c.ruta}`}
                      inputMode="decimal"
                      autoComplete="off"
                      value={noche.valores[c.ruta] ?? ""}
                      onChange={(e) => {
                        const texto = e.target.value;
                        setNoche((n) => ({ ...n, valores: { ...n.valores, [c.ruta]: texto } }));
                      }}
                    />
                  </Campo>
                );
              })}
            </div>
            {conVpd ? (
              <CampoCasilla
                etiqueta={
                  <>
                    {CONMUTADOR_VPD.etiqueta}
                    <span className="solo-lector"> de noche</span>
                  </>
                }
                ayuda="De noche puede ir por VPD aunque de día vaya por humedad relativa, y al revés. Necesita el VPD objetivo de noche."
              >
                <input
                  id="noche-humedad-por-vpd"
                  type="checkbox"
                  name={`noche.${RUTA_POR_VPD}`}
                  value="si"
                  checked={noche.valores[RUTA_POR_VPD] === "si"}
                  onChange={(e) => {
                    const marcada = e.target.checked ? "si" : "";
                    setNoche((n) => ({
                      ...n,
                      valores: { ...n.valores, [RUTA_POR_VPD]: marcada },
                    }));
                  }}
                />
              </CampoCasilla>
            ) : null}
            <div className="campos">
              {LAZOS.filter((lazo) => conCasilla(lazo, noche.valores)).map((lazo) => {
                const ruta = rutaNoRegular(lazo);
                return (
                  <CampoCasilla
                    key={lazo}
                    etiqueta={
                      <>
                        {CONMUTADORES[lazo].etiqueta}
                        <span className="solo-lector"> de noche</span>
                      </>
                    }
                  >
                    <input
                      id={`noche-${lazo}-no-regular`}
                      type="checkbox"
                      name={`noche.${ruta}`}
                      value="si"
                      checked={noche.valores[ruta] === "si"}
                      onChange={(e) => {
                        const marcada = e.target.checked ? "si" : "";
                        setNoche((n) => ({ ...n, valores: { ...n.valores, [ruta]: marcada } }));
                      }}
                    />
                  </CampoCasilla>
                );
              })}
            </div>
          </Plegable>
          <div className="fila">
            <label htmlFor="nombre_perfil">Guardar como perfil propio</label>
            <input
              id="nombre_perfil"
              name="nombre_perfil"
              placeholder="Nombre, p. ej. Verano, más aire"
              maxLength={60}
            />
            <Boton type="submit" variante="secundario" disabled={cambiando || guardando}>
              {guardando ? "Guardando…" : "Guardar"}
            </Boton>
          </div>
          <Explicacion resumen="Qué guarda">
            <p className="ayuda">
              Se queda en la web, no se manda a la estación. Guarda humedad, CO₂, temperatura y renovación tal como
              están en el formulario de arriba, la variante de noche si la rellenas y el horario de luz del perfil cargado, si lleva; las salvaguardas y la ráfaga y el
              reposo de la niebla son de cada caja y no entran.
            </p>
          </Explicacion>
          <MensajeResultado resultado={guardado} />
        </form>

        {propios.length > 0 ? (
          <Plegable className="perfiles-propios" resumen={`Tus perfiles (${propios.length})`}>
            <ul>
              {propios.map((p) => (
                <li key={p.id}>
                  <span>
                    {p.nombre}: {resumenPerfil(p.consignas)}
                    {p.noche?.activa ? (
                      <span data-con-noche>
                        {" "}
                        · de noche{" "}
                        {regula(p.noche.consignas, "temperatura")
                          ? `${String(p.noche.consignas.temperatura.objetivo_c).replace(".", ",")} °C`
                          : "temperatura sin regular"}{" "}
                        desde las{" "}
                        {hora(p.noche.noche_desde_min)} hasta las {hora(p.noche.dia_desde_min)}
                      </span>
                    ) : null}
                    {extrasDePerfil(p) ? ` · ${extrasDePerfil(p)}` : null}
                  </span>
                  <BotonConfirmar
                    accion={borrarPerfilPropio}
                    campos={{ perfil_id: p.id.replace("propio:", "") }}
                    objeto={`el perfil «${p.nombre}»`}
                    aviso="Se borra el perfil de la lista. Las estaciones siguen con las consignas que tienen puestas. Si lo usa una receta o un cultivo en curso, no se borra. No se puede deshacer."
                  />
                </li>
              ))}
            </ul>
          </Plegable>
        ) : (
          <p className="ayuda">Todavía no hay perfiles propios.</p>
        )}
        <p className="ayuda" data-enlace-perfiles>
          Para crear uno desde cero, cambiarle el nombre o la descripción, duplicar uno predefinido o ver dónde se usa
          cada uno: <Link href="/perfiles">Perfiles</Link>.
        </p>
      </Plegable>
    </div>
  );
}
