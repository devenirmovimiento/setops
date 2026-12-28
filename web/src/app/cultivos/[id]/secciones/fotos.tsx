// «Fotos» de un cultivo: hacer una foto en un toque, la portada, la comparación de dos fotos
// (`?comparar=a,b`) y la galería por fases con su visor y su pase por días.

import Link from "@/app/componentes/enlace";
import { Boton } from "@/app/componentes/boton";
import { TIPOS_ANOTACION } from "@/lib/cultivos";
import { buscarEstacion } from "@/lib/estaciones";
import { galeriaDeCultivo, textoClima, type FotoGaleria } from "@/lib/diario";
import { alternarComparacion, leerComparacion } from "@/lib/diario-filtro";
import { portadaDeCultivo } from "@/lib/fotos";
import { medidasMiniatura, srcsetFoto, urlFoto } from "@/lib/fotos-formato";
import { enlaceAnotacion } from "@/lib/secciones-cultivo";
import { ponerPortada } from "../../acciones";
import { CompararFotos } from "../../../componentes/comparar-fotos";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { FotoCamara } from "../../../componentes/foto-camara";
import { FotoRapida } from "../../../componentes/foto-rapida";
import { GaleriaDiario, type FotoVista } from "../../../componentes/galeria-diario";
import { EnlacePanel } from "../../../componentes/panel-derecho";
import { ilustracionDeEspecie } from "../../../componentes/ilustracion";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";
import { conRutaBase } from "@/lib/ruta-base";

/** Lado mayor de cada foto en la rejilla, en píxeles CSS (el `width`/`height` de la etiqueta). */
const LADO_EN_REJILLA = 360;

export function SeccionGaleria({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, zona, ahora_s, fechaHora, ruta, parametros, enCurso } = ctx;
  const galeria = galeriaDeCultivo(cultivo, zona, ahora_s);
  const portada = portadaDeCultivo(cultivo.id);
  const elegidas = leerComparacion(parametros.comparar).filter((id) => galeria.fotos.some((f) => f.id === id));
  /** La URL de esta página con el `?comparar=` cambiado. */
  const conComparar = (ids: number[]) => `${ruta}${ids.length > 0 ? `?comparar=${ids.join(",")}` : ""}#galeria`;
  const aVista = (f: FotoGaleria): FotoVista => {
    const mini = medidasMiniatura(f.ancho, f.alto, LADO_EN_REJILLA);
    return {
      id: f.id,
      ancho: f.ancho,
      alto: f.alto,
      miniAncho: mini.ancho,
      miniAlto: mini.alto,
      mini: urlFoto(f.id, "miniatura"),
      original: urlFoto(f.id),
      srcset: srcsetFoto(f.id, f.ancho, f.alto),
      portada: portada?.id === f.id ? (portada.elegida ? "elegida" : "reciente") : null,
      ts: f.ts,
      dia: f.dia,
      fase: f.fase,
      fecha: fechaHora.format(new Date(f.ts * 1000)),
      fechaIso: new Date(f.ts * 1000).toISOString(),
      tipo: TIPOS_ANOTACION[f.tipo],
      texto: f.texto,
      etiquetas: f.etiquetas,
      clima: textoClima(f.clima),
      climaAproximado: f.clima?.media_hora ?? false,
      anotacion: enlaceAnotacion(cultivo.id, f.anotacion_id),
      comparar: conComparar(alternarComparacion(elegidas, f.id)),
      elegida: elegidas.includes(f.id),
    };
  };
  const fotos = galeria.fotos.map(aVista);
  const comparadas = elegidas.length === 2 ? elegidas.map((id) => fotos.find((f) => f.id === id)!) : null;
  const dePortada = portada ? fotos.find((f) => f.id === portada.id) : undefined;
  return (
    <Seccion id="galeria" titulo="Fotos" tituloSoloLector>
      <div className="cabecera-fotos">
        {enCurso ? (
          <div className="fila hueco-3">
            <FotoRapida cultivoId={cultivo.id} />
            {buscarEstacion(cultivo.estacion_id)?.tiene_camara ? (
              <FotoCamara cultivos={[{ id: cultivo.id, nombre: cultivo.nombre }]} etiqueta="Hacer una foto con la cámara de la caja" />
            ) : null}
          </div>
        ) : null}
        {portada && dePortada ? (
          <figure className="portada-cultivo" data-portada={portada.elegida ? "elegida" : "reciente"}>
            {/* eslint-disable-next-line @next/next/no-img-element -- foto servida por la propia web, con sesión */}
            <img
              src={conRutaBase(urlFoto(portada.id, "miniatura"))}
              width={medidasMiniatura(portada.ancho, portada.alto, 96).ancho}
              height={medidasMiniatura(portada.ancho, portada.alto, 96).alto}
              alt=""
              decoding="async"
            />
            <figcaption>
              <strong>Portada</strong>: la foto del día {dePortada.dia}
              {portada.elegida ? "" : ", la más reciente"}.{" "}
              <span className="meta">
                Sale en su tarjeta, en su resumen y en el informe.{" "}
                {portada.elegida ? null : "Para fijar otra, «Portada» en cualquier foto."}
              </span>
              {portada.elegida ? (
                <form action={ponerPortada} className="quitar-portada">
                  <input type="hidden" name="cultivo" value={cultivo.id} />
                  <input type="hidden" name="foto" value="" />
                  <Boton type="submit" variante="discreto" tamano="pequeno" data-quitar-portada>
                    Volver a la más reciente
                  </Boton>
                </form>
              ) : null}
            </figcaption>
          </figure>
        ) : null}
      </div>
      {comparadas ? (
        <CompararFotos a={comparadas[0]} b={comparadas[1]} quitar={conComparar([])} />
      ) : elegidas.length === 1 ? (
        <p className="meta" data-comparar-falta>
          Elegida la foto del día {fotos.find((f) => f.id === elegidas[0])?.dia}: elige otra con «Comparar» para verlas una
          frente a otra. <Link href={conComparar([])} scroll={false}>Cancelar</Link>
        </p>
      ) : null}
      {fotos.length === 0 ? (
        <EstadoVacio
          data-sin-fotos
          dibujo={ilustracionDeEspecie(cultivo.especie)}
          accion={
            enCurso ? (
              <EnlacePanel ruta={ruta} parametros={parametros} panel="anotar" variante="secundario" tamano="normal">
                Anotar con una foto
              </EnlacePanel>
            ) : null
          }
        >
          Todavía no hay fotos. Se añaden con «Hacer una foto» o al anotar en el diario, y aquí se ordenan por día y fase.
        </EstadoVacio>
      ) : (
        <GaleriaDiario
          fotos={fotos}
          portada={{ cultivoId: cultivo.id }}
          tramos={galeria.grupos.reduce<{ fase: string; desde: number; hasta: number }[]>((tramos, g) => {
            const desde = tramos.at(-1)?.hasta ?? 0;
            tramos.push({ fase: g.fase, desde, hasta: desde + g.fotos.length });
            return tramos;
          }, [])}
        />
      )}
    </Seccion>
  );
}

export const PINTORES_FOTOS: PintoresCultivo<"galeria"> = {
  galeria: (ctx) => <SeccionGaleria ctx={ctx} />,
};
