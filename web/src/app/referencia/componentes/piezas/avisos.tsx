import { Avisos } from "@/app/componentes/avisos";
import { AlertasActivas } from "@/app/componentes/alertas";
import type { Alerta } from "@/lib/alertas";
import type { Aviso as AvisoEstacion } from "@/lib/recolector";
import { AHORA_S } from "../datos";
import { Ejemplo, Pieza } from "../pieza";
import { EjemploAvisoCo2 } from "./aviso-co2";
import { Aviso, ListaAvisos } from "@/app/componentes/aviso";
import { Boton } from "@/app/componentes/boton";

/** Un aviso de cada tono: uno normal y uno grave. Sin avisos, la lista no se pinta. */
const AVISOS: AvisoEstacion[] = [
  { tipo: "sin_lectura", mensaje: "SCD40: sin lectura válida (desde hace 40 s)" },
  { tipo: "fallo_sensor", mensaje: "Atomizador A: apagado por tiempo máximo encendido", grave: true },
];

const alerta = (id: number, datos: Pick<Alerta, "regla" | "gravedad" | "titulo" | "mensaje" | "desde">): Alerta => ({
  id,
  estacion_id: 1,
  clave: "",
  estado: "activa",
  activada_en: datos.desde,
  resuelta_en: null,
  notificada_en: null,
  aviso_pendiente: null,
  aviso_desde: null,
  canales_hechos: null,
  vista_en: null,
  pospuesta_hasta: null,
  pospuesta_en: null,
  silenciada: 0,
  ...datos,
});

/** Una alerta de aviso y otra grave, con el «desde hace…» contado desde el ahora fijo. */
const ALERTAS: Alerta[] = [
  alerta(-1, { regla: "humedad", gravedad: "aviso", titulo: "Humedad baja", mensaje: "78 % durante 20 min", desde: AHORA_S - 25 * 60 }),
  alerta(-2, { regla: "desconectada", gravedad: "grave", titulo: "Sin conexión", mensaje: "La estación no responde", desde: AHORA_S - 2 * 3_600 }),
  // Ya vista: va con las demás vistas, en una línea.
  { ...alerta(-3, { regla: "co2", gravedad: "aviso", titulo: "CO₂ alto", mensaje: "1.200 ppm durante 30 min", desde: AHORA_S - 5 * 3_600 }), vista_en: AHORA_S - 3_600 },
];

export function CatalogoAvisos() {
  return (
    <Pieza
      id="avisos"
      origen={
        <>
          <code>Aviso</code> (<code>aviso.tsx</code>): todo mensaje a la persona que no es un aviso temporal. Cuatro tonos
          (<code>info</code>, <code>exito</code>, <code>aviso</code> y <code>peligro</code>, los mismos de las insignias) que
          se leen por el icono, el fondo y el borde completo; en bloque (con <code>titulo</code> y <code>acciones</code> si
          las hay) o <code>enLinea</code>. <code>ListaAvisos</code> los pone en lista (<code>como=&quot;li&quot;</code>): así
          salen los avisos de una estación (<code>Avisos</code>, <code>avisos.tsx</code>) y sus alertas activas (
          <code>AlertasActivas</code>, <code>alertas.tsx</code>). <code>AvisoSeguridadCo2</code> (
          <code>aviso-co2.tsx</code>) es el que hay que aceptar para activar el CO₂ para plantas. <code>.error</code> es el texto de
          un campo que no vale.
        </>
      }
    >
      <div className="ejemplos">
        <Ejemplo nombre={<code>Aviso tono</code>}>
          <div className="pila">
            <Aviso tono="info">La web pone cada juego de consignas a su hora.</Aviso>
            <Aviso tono="exito">Consignas aplicadas a la estación.</Aviso>
            <Aviso tono="aviso">La semana «2026-W60» no existe: se enseña la última.</Aviso>
            <Aviso tono="peligro">La estación no responde desde hace 2 h.</Aviso>
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>Aviso titulo acciones</code>}>
          <Aviso
            tono="aviso"
            titulo="Hay 3 salidas sin probar"
            acciones={
              <Boton type="button" variante="secundario" tamano="pequeno">
                Probar las salidas
              </Boton>
            }
          >
            <p>Comprueba cada una unos segundos antes de dejar la caja sola.</p>
          </Aviso>
        </Ejemplo>
        <Ejemplo nombre={<code>Aviso enLinea</code>}>
          <Aviso
            tono="info"
            enLinea
            acciones={
              <Boton type="button" variante="secundario" tamano="pequeno">
                Ver
              </Boton>
            }
          >
            <span>Hay una versión nueva de setops (0.9.0).</span>
          </Aviso>
        </Ejemplo>
        <Ejemplo nombre={<code>ListaAvisos</code>}>
          <ListaAvisos etiqueta="Ejemplo de avisos">
            <Aviso como="li" tono="aviso">
              SCD40: sin lectura válida (desde hace 40 s)
            </Aviso>
            <Aviso como="li" tono="peligro">
              Atomizador A: apagado por tiempo máximo encendido
            </Aviso>
          </ListaAvisos>
        </Ejemplo>
        <Ejemplo nombre={<code>Avisos</code>}>
          <Avisos avisos={AVISOS} />
        </Ejemplo>
        <Ejemplo nombre={<code>AlertasActivas</code>}>
          <AlertasActivas alertas={ALERTAS} ahora={AHORA_S * 1000} marcar />
        </Ejemplo>
        <Ejemplo nombre={<code>AvisoSeguridadCo2</code>}>
          <EjemploAvisoCo2 />
        </Ejemplo>
        <Ejemplo nombre={<code>p.error</code>}>
          <p className="error">La última copia automática falló: no hay sitio en el disco.</p>
        </Ejemplo>
      </div>
    </Pieza>
  );
}
