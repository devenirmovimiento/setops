// La cámara de una estación (src/lib/camara.ts): lo que ve, en «Ahora», y conectarla y programar
// sus fotos, en «Configuración», con las instrucciones para montar una.

import Link from "@/app/componentes/enlace";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { configCamara } from "@/lib/camara";
import { proximaCaptura } from "@/lib/camara-horario";
import { ultimoFallo } from "@/lib/capturas";
import { resumenDeEstacion } from "@/lib/capturas-cultivo";
import { tamanoLegible } from "@/lib/fotos-formato";
import { rutaSeccionCultivo } from "@/lib/secciones-cultivo";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { Aviso } from "../../../componentes/aviso";
import { Ayuda, Explicacion, Seccion } from "../../../componentes/compartidos";
import { FotoCamara } from "../../../componentes/foto-camara";
import { FormularioCamara } from "../../../componentes/formulario-camara";
import { VistaCamara } from "../../../componentes/vista-camara";
import { regulablesDeLaCaja } from "./ahora";
import type { ContextoPanel, Pintores } from "./contexto";

export function SeccionCamara({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, cultivo, cultivos } = ctx;
  return (
    <Seccion id="camara" titulo="Cámara">
      <VistaCamara estacionId={estacion.id} nombre={estacion.nombre} />
      {cultivos.length > 0 ? (
        <FotoCamara cultivos={cultivos.map(({ id, nombre }) => ({ id, nombre }))} conEnlace />
      ) : (
        <p className="meta">Con un cultivo en la caja podrás guardar aquí una foto en su diario.</p>
      )}
      <p className="meta">
        {cultivo ? (
          <>
            Sus fotos automáticas y el timelapse, en{" "}
            <Link href={`${rutaSeccionCultivo(cultivo.id, "timelapse")}#timelapse`}>Fotos de «{cultivo.nombre}»</Link>.{" "}
          </>
        ) : null}
        Se programan en <Link href={enlaceCon(rutaSeccion(estacion.id, "conectar-camara"), {}, "conectar-camara")}>Configuración</Link>.
      </p>
    </Seccion>
  );
}

export function SeccionConectarCamara({ ctx, regulables = {} }: { ctx: ContextoPanel; regulables?: Record<string, boolean | undefined> }) {
  const { estacion, zona, fechaHora, hasta_s, cultivo } = ctx;
  const c = configCamara(estacion.id);
  const hechas = resumenDeEstacion(estacion.id);
  const fallo = ultimoFallo(estacion.id);
  const proxima = c?.horario ? proximaCaptura(c.horario, hasta_s, zona) : null;
  const luz = c?.luz ?? null;
  // La elegida sale siempre, también con la caja desconectada o si ya no la lleva: así se puede quitar.
  const luces = new Set([...Object.keys(ctx.vivo.estado?.luces_a_mano ?? {}), ...(luz ? [luz.id] : [])]);
  const fecha = (s: number) => fechaHora.format(new Date(s * 1000));
  return (
    <Seccion
      id="conectar-camara"
      titulo="Cámara"
      ayuda={
        <Ayuda>
          Para ver la caja desde la web y hacer el timelapse de sus cultivos. La placa no interviene: la cámara va en
          cualquier equipo de tu red, y la web le pide las fotos.
        </Ayuda>
      }
    >
      <FormularioCamara
        estacionId={estacion.id}
        url={c?.url ?? null}
        periodo_min={c?.horario?.periodo_min ?? null}
        desde_min={c?.desde_min ?? 720}
        hasta_min={c?.hasta_min ?? null}
        zona={zona}
        luces={[...luces].map((id) => ({ id, nombre: nombreSalida(id), regulable: regulables[id] }))}
        luz={luz}
      />
      {luz && !estacion.tiene_clave_ota ? (
        <Aviso tono="aviso" como="p" data-foto-sin-luz>
          Las fotos se hacen sin la luz: la web no recuerda la contraseña de actualización de la caja. Guárdala en{" "}
          <Link href={enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware")}>Mantenimiento › Firmware</Link>, en
          «Actualizaciones automáticas».
        </Aviso>
      ) : luz && c?.luz_fallo ? (
        <Aviso tono="aviso" como="p" data-foto-sin-luz>
          La última foto se hizo sin la luz: {c.luz_fallo}.
        </Aviso>
      ) : null}
      {fallo ? (
        <Aviso tono="aviso" como="p" data-camara-fallo>
          La foto automática del {fecha(fallo.ts)} no salió: {fallo.error}
        </Aviso>
      ) : null}
      {proxima !== null || hechas.fotos > 0 ? (
        <p className="meta" data-capturas={hechas.fotos}>
          {proxima === null ? "" : cultivo ? `Próxima foto: ${fecha(proxima)}. ` : "Sin cultivo en la caja: no hace fotos hasta que empiece uno. "}
          {hechas.fotos > 0
            ? `Guardadas: ${hechas.fotos.toLocaleString("es-ES")} (${tamanoLegible(hechas.bytes)}), la última del ${fecha(hechas.ultima!)}.`
            : ""}
        </p>
      ) : null}
      <Explicacion resumen="Cómo montar una cámara">
        <ol>
          <li>
            <strong>Una cámara USB</strong> en un equipo Linux con Docker que esté siempre encendido y cerca de la caja. No hace
            falta que sea el de la web.
          </li>
          <li>
            En ese equipo, copia la carpeta <code>instalacion/camara</code> del repositorio, pon tu cámara en el{" "}
            <code>.env</code> y arráncala con <code>docker compose up -d --build</code>.
          </li>
          <li>
            Escribe aquí la dirección de la foto: <code>http://IP-del-equipo:8095/snapshot</code>. Al guardar, la web prueba a
            pedir una.
          </li>
        </ol>
        <p>
          Vale también cualquier cámara que dé una foto por HTTP: una cámara IP, un go2rtc o una ESP32-CAM. Los pasos
          completos, con las órdenes, en{" "}
          <Link href="/referencia/construir#camara-opcional">Referencia › Construir, «Cámara»</Link>.
        </p>
      </Explicacion>
    </Seccion>
  );
}

export const PINTORES_CAMARA: Pintores<"camara" | "conectar-camara"> = {
  camara: (ctx) => <SeccionCamara ctx={ctx} />,
  "conectar-camara": async (ctx) => <SeccionConectarCamara ctx={ctx} regulables={await regulablesDeLaCaja(ctx)} />,
};
