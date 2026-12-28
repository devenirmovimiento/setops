// «Timelapse» de un cultivo, en su pestaña «Fotos»: los vídeos hechos con las fotos automáticas
// de la cámara de su caja, crear otro y las últimas fotos.

import Link from "@/app/componentes/enlace";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { EstadoVacio, Seccion } from "@/app/componentes/compartidos";
import { AutoRefresco } from "@/app/componentes/auto-refresco";
import { Aviso } from "@/app/componentes/aviso";
import { FormularioTimelapse } from "@/app/componentes/formulario-timelapse";
import { borrarTimelapse } from "@/app/acciones-camara";
import { capturasDeCultivo } from "@/lib/capturas-cultivo";
import { medidasMiniatura, tamanoLegible } from "@/lib/fotos-formato";
import { conRutaBase } from "@/lib/ruta-base";
import { rutaSeccion } from "@/lib/secciones-estacion";
import { timelapsesDeCultivo, type Timelapse } from "@/lib/timelapse";
import { MIN_FOTOS_TIMELAPSE } from "@/lib/timelapse-opciones";
import { enlaceCon } from "@/lib/vista";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";

/** Las fotos automáticas que se enseñan: las últimas. */
const ULTIMAS = 8;

function Video({ t, fecha }: { t: Timelapse; fecha: string }) {
  const url = `/cultivos/timelapses/${t.id}`;
  const objeto = `el timelapse del ${fecha}`;
  return (
    <li className="timelapse" data-timelapse={t.estado}>
      {t.estado === "listo" ? (
        <video src={conRutaBase(url)} controls muted playsInline preload="metadata" aria-label={`Timelapse creado el ${fecha}`} />
      ) : t.estado === "error" ? (
        <Aviso tono="peligro" como="p">
          No ha salido: {t.error}
        </Aviso>
      ) : (
        <Aviso tono="info" como="p">
          {t.estado === "haciendo" ? "Se está armando" : "En cola"}. Puedes salir de esta página.
        </Aviso>
      )}
      <div className="fila hueco-3">
        <span className="meta">
          {fecha}
          {t.estado === "listo" ? ` · ${t.fotos} fotos · ${t.fps} por segundo · ${tamanoLegible(t.bytes)}` : ""}
        </span>
        {t.estado === "listo" ? (
          <a href={conRutaBase(`${url}?descargar=1`)} download>
            Descargar
          </a>
        ) : null}
        {t.estado === "haciendo" ? null : (
          <BotonConfirmar
            accion={borrarTimelapse}
            campos={{ id: t.id }}
            objeto={objeto}
            aviso="Se borra el vídeo. Las fotos se quedan, así que se puede volver a crear."
          />
        )}
      </div>
    </li>
  );
}

export function SeccionTimelapse({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, fechaHora, enCurso, ahora_s, zona } = ctx;
  const fotos = capturasDeCultivo(cultivo.id);
  const videos = timelapsesDeCultivo(cultivo.id);
  const fecha = (s: number) => fechaHora.format(new Date(s * 1000));
  const enMarcha = videos.some((t) => t.estado === "pendiente" || t.estado === "haciendo");
  const programar = (
    <Link href={enlaceCon(rutaSeccion(cultivo.estacion_id, "conectar-camara"), {}, "conectar-camara")}>Cámara, en la configuración de su caja</Link>
  );
  const bytes = fotos.reduce((a, f) => a + f.bytes, 0);
  return (
    <Seccion id="timelapse" titulo="Timelapse">
      {fotos.length === 0 ? (
        <EstadoVacio data-sin-capturas>
          La cámara todavía no ha hecho ninguna foto automática de este cultivo.{enCurso ? <> Se programan en {programar}.</> : null}
        </EstadoVacio>
      ) : (
        <>
          <p data-capturas={fotos.length}>
            {fotos.length === 1 ? "1 foto automática" : `${fotos.length.toLocaleString("es-ES")} fotos automáticas`} (
            {tamanoLegible(bytes)}), del {fecha(fotos[0].ts)} al {fecha(fotos.at(-1)!.ts)}.
            {enCurso ? <> Al cerrar el cultivo, el vídeo entero se crea solo. Cada cuánto se hacen, en {programar}.</> : null}
          </p>
          {fotos.length >= MIN_FOTOS_TIMELAPSE ? (
            <FormularioTimelapse cultivoId={cultivo.id} fotos={fotos.length} />
          ) : (
            <p className="meta">Con {MIN_FOTOS_TIMELAPSE} fotos ya se puede crear el vídeo.</p>
          )}
        </>
      )}
      {/* Solo mientras se arma uno: esta pestaña no se renueva sola. */}
      {enMarcha ? <AutoRefresco segundos={5} datos={ahora_s * 1000} zona={zona} ambito={{ cultivos: [cultivo.id] }} /> : null}
      {videos.length > 0 ? (
        <ul className="lista-limpia timelapses">
          {videos.map((t) => (
            <Video key={t.id} t={t} fecha={fecha(t.creado_en)} />
          ))}
        </ul>
      ) : null}
      {fotos.length > 0 ? (
        <>
          <h3 className="titulo-capturas">Últimas fotos automáticas</h3>
          <ul className="lista-limpia capturas">
            {fotos
              .slice(-ULTIMAS)
              .reverse()
              .map((f) => {
                const m = medidasMiniatura(f.ancho, f.alto, 360);
                const src = `/cultivos/capturas/${f.id}`;
                return (
                  <li key={f.id}>
                    <a href={conRutaBase(src)} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- foto servida por la propia web, con sesión */}
                      <img src={conRutaBase(`${src}?tam=miniatura`)} width={m.ancho} height={m.alto} alt={`Foto automática del ${fecha(f.ts)}`} loading="lazy" decoding="async" />
                    </a>
                    <span className="meta">{fecha(f.ts)}</span>
                  </li>
                );
              })}
          </ul>
        </>
      ) : null}
    </Seccion>
  );
}

export const PINTORES_TIMELAPSE: PintoresCultivo<"timelapse"> = {
  timelapse: (ctx) => <SeccionTimelapse ctx={ctx} />,
};
