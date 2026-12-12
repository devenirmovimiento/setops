"use client";

// Campo de fotos de una anotación del diario. Al elegirlas, el navegador reduce cada una con
// un <canvas> (1600 px de lado mayor, JPEG de calidad 0,8) y cambia los archivos del campo
// por los reducidos, de modo que el formulario envía ya las fotos pequeñas. Sin JavaScript
// es un <input type="file"> normal y se envía el original; el servidor valida igual
// (src/lib/fotos.ts).
//
// Con cada foto reducida hace también su miniatura (360 px de lado mayor) y la pone, en el
// mismo orden, en un campo oculto `miniaturas`: la galería del diario carga esas y no las
// originales. Si alguna no sale, o no caben en el envío, no se manda ninguna.

import { useRef, useState, type ChangeEvent } from "react";
import { Campo } from "./campo";
import {
  CALIDAD_JPEG,
  CALIDAD_MINIATURA,
  LADO_MAXIMO_PX,
  LADO_MINIATURA_GALERIA_PX,
  MAX_BYTES_ENVIO,
  MAX_BYTES_MINIATURA,
  MAX_BYTES_FOTO,
  MAX_FOTOS_POR_ANOTACION,
  TIPOS_FOTO,
  esTipoFoto,
  tamanoLegible,
} from "@/lib/fotos-formato";

/** Si a 0,8 una foto no cabe en el máximo, se prueba una vez más con menos calidad. */
const CALIDADES = [CALIDAD_JPEG, 0.6];

function aJpeg(lienzo: HTMLCanvasElement, calidad: number): Promise<Blob | null> {
  return new Promise((resolver) => lienzo.toBlob(resolver, "image/jpeg", calidad));
}

/**
 * La foto reducida, o la original si el navegador no sabe abrirla (el servidor dirá si
 * vale) o si ya era pequeña y recodificarla la engorda.
 */
export async function reducir(archivo: File): Promise<File> {
  if (!esTipoFoto(archivo.type)) return archivo;
  try {
    // from-image: se dibuja ya girada según su EXIF, que el JPEG nuevo no conserva.
    const mapa = await createImageBitmap(archivo, { imageOrientation: "from-image" });
    const escala = Math.min(1, LADO_MAXIMO_PX / Math.max(mapa.width, mapa.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(mapa.width * escala));
    lienzo.height = Math.max(1, Math.round(mapa.height * escala));
    const dibujo = lienzo.getContext("2d");
    if (!dibujo) return archivo;
    // Un PNG o un WebP con transparencia quedaría con el fondo negro al pasar a JPEG.
    dibujo.fillStyle = "white";
    dibujo.fillRect(0, 0, lienzo.width, lienzo.height);
    dibujo.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
    mapa.close();
    let reducida: Blob | null = null;
    for (const calidad of CALIDADES) {
      reducida = await aJpeg(lienzo, calidad);
      if (reducida && reducida.size <= MAX_BYTES_FOTO) break;
    }
    if (!reducida || reducida.type !== "image/jpeg") return archivo;
    if (escala === 1 && reducida.size >= archivo.size) return archivo;
    const nombre = archivo.name.replace(/\.[^.]*$/, "") || "foto";
    return new File([reducida], `${nombre}.jpg`, { type: "image/jpeg", lastModified: archivo.lastModified });
  } catch {
    return archivo;
  }
}

/** La miniatura de una foto para la galería, o `null` si el navegador no sabe hacerla. */
export async function miniatura(archivo: File): Promise<File | null> {
  try {
    const mapa = await createImageBitmap(archivo, { imageOrientation: "from-image" });
    const escala = Math.min(1, LADO_MINIATURA_GALERIA_PX / Math.max(mapa.width, mapa.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(mapa.width * escala));
    lienzo.height = Math.max(1, Math.round(mapa.height * escala));
    const dibujo = lienzo.getContext("2d");
    if (!dibujo) return null;
    dibujo.fillStyle = "white";
    dibujo.fillRect(0, 0, lienzo.width, lienzo.height);
    dibujo.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
    mapa.close();
    const blob = await aJpeg(lienzo, CALIDAD_MINIATURA);
    if (!blob || blob.type !== "image/jpeg" || blob.size > MAX_BYTES_MINIATURA) return null;
    return new File([blob], "miniatura.jpg", { type: "image/jpeg" });
  } catch {
    return null;
  }
}

/**
 * Por qué no se puede enviar esta selección, o `null` si vale. `yaHay`: las fotos que tiene
 * ya la anotación que se edita.
 */
export function problemaDeSeleccion(tamanos: number[], yaHay = 0): string | null {
  if (yaHay + tamanos.length > MAX_FOTOS_POR_ANOTACION) {
    const caben = Math.max(0, MAX_FOTOS_POR_ANOTACION - yaHay);
    return yaHay > 0
      ? `Una anotación lleva como mucho ${MAX_FOTOS_POR_ANOTACION} fotos y esta ya tiene ${yaHay}: ${
          caben === 1 ? "cabe 1 más" : `caben ${caben} más`
        } y has elegido ${tamanos.length}.`
      : `Una anotación lleva como mucho ${MAX_FOTOS_POR_ANOTACION} fotos: has elegido ${tamanos.length}.`;
  }
  if (tamanos.some((t) => t > MAX_BYTES_FOTO)) {
    return `Alguna foto pesa más de ${tamanoLegible(MAX_BYTES_FOTO)} incluso reducida. Quítala o elige otra.`;
  }
  const total = tamanos.reduce((s, t) => s + t, 0);
  if (total > MAX_BYTES_ENVIO) {
    return `Las fotos suman ${tamanoLegible(total)} y en un envío caben ${tamanoLegible(MAX_BYTES_ENVIO)}. Quita alguna.`;
  }
  return null;
}

export function CampoFotos({
  alOcupado,
  camara = false,
  opcional = false,
  yaHay = 0,
}: {
  alOcupado?: (ocupado: boolean) => void;
  /**
   * Para la foto de las acciones rápidas (/rapido): en el móvil abre la cámara directamente
   * (`capture`) en vez de la galería, y la foto es obligatoria.
   */
  camara?: boolean;
  /** Con `camara`, la foto no es obligatoria (la anotación en un toque del panel). */
  opcional?: boolean;
  /**
   * Al editar una anotación, las fotos que ya tiene: solo se eligen las que caben hasta el
   * máximo y, si no cabe ninguna, el campo lo dice en vez de enseñarse.
   */
  yaHay?: number;
}) {
  const caben = Math.max(0, MAX_FOTOS_POR_ANOTACION - yaHay);
  const [resumen, setResumen] = useState("");
  const [problema, setProblema] = useState("");
  const [reduciendo, setReduciendo] = useState(false);
  // Si se vuelve a elegir mientras se reducen las anteriores, solo cuenta la última elección.
  const turno = useRef(0);
  const campoMiniaturas = useRef<HTMLInputElement>(null);

  /** Pone las miniaturas en su campo oculto, o lo vacía. */
  function ponerMiniaturas(archivos: File[]) {
    const oculto = campoMiniaturas.current;
    if (!oculto) return;
    try {
      const lote = new DataTransfer();
      for (const f of archivos) lote.items.add(f);
      oculto.files = lote.files;
    } catch {
      // Sin DataTransfer no hay miniaturas: la galería usará las originales.
    }
  }

  async function alElegir(e: ChangeEvent<HTMLInputElement>) {
    const campo = e.currentTarget;
    const mio = ++turno.current;
    const elegidas = Array.from(campo.files ?? []);
    const fallo = (mensaje: string) => {
      // Con un mensaje de validez el navegador no deja enviar el formulario.
      campo.setCustomValidity(mensaje);
      setProblema(mensaje);
    };
    campo.setCustomValidity("");
    setProblema("");
    setResumen("");
    ponerMiniaturas([]);
    if (elegidas.length === 0) return;
    if (elegidas.length > caben) {
      fallo(problemaDeSeleccion(elegidas.map((f) => f.size), yaHay)!);
      return;
    }
    setReduciendo(true);
    alOcupado?.(true);
    try {
      const reducidas = await Promise.all(elegidas.map(reducir));
      if (mio !== turno.current) return;
      try {
        const lote = new DataTransfer();
        for (const f of reducidas) lote.items.add(f);
        campo.files = lote.files;
      } catch {
        // Un navegador que no deja cambiar los archivos del campo envía los originales.
      }
      const enviadas = Array.from(campo.files ?? []);
      const tamanos = enviadas.map((f) => f.size);
      const mal = problemaDeSeleccion(tamanos, yaHay);
      if (!mal) {
        const minis = await Promise.all(enviadas.map(miniatura));
        if (mio !== turno.current) return;
        const total = [...tamanos, ...minis.map((m) => m?.size ?? 0)].reduce((s, t) => s + t, 0);
        // Todas o ninguna: el servidor las empareja con las fotos por orden.
        if (minis.every((m): m is File => m !== null) && total <= MAX_BYTES_ENVIO) ponerMiniaturas(minis);
      }
      if (mal) fallo(mal);
      else {
        const total = tamanoLegible(tamanos.reduce((s, t) => s + t, 0));
        setResumen(tamanos.length === 1 ? `1 foto lista (${total}).` : `${tamanos.length} fotos listas (${total}).`);
      }
    } finally {
      if (mio === turno.current) {
        setReduciendo(false);
        alOcupado?.(false);
      }
    }
  }

  if (caben === 0) {
    return (
      <p className="meta" data-campo-fotos="lleno">
        Ya tiene {yaHay} fotos, el máximo: para añadir otra, borra antes alguna de las suyas en el diario.
      </p>
    );
  }
  return (
    <Campo
      etiqueta={camara ? (opcional ? "Foto" : "Hacer la foto") : yaHay > 0 ? "Añadir fotos" : "Fotos"}
      className="campo-fotos"
      ayuda={
        yaHay > 0 ? (
          <>
            Opcional. Ya tiene {yaHay === 1 ? "1 foto" : `${yaHay} fotos`}: {caben === 1 ? "cabe 1 más" : `caben ${caben} más`}, en JPEG,
            PNG o WebP. Se reducen a {LADO_MAXIMO_PX} px antes de enviarlas.
          </>
        ) : (
          <>
            {camara && !opcional ? "" : "Opcional. "}Hasta {MAX_FOTOS_POR_ANOTACION}, en JPEG, PNG o WebP. Se reducen a {LADO_MAXIMO_PX} px
            antes de enviarlas.
          </>
        )
      }
      extra={
        <>
          {/* Las miniaturas para la galería, que rellena el navegador; nadie las elige a mano. */}
          <input ref={campoMiniaturas} name="miniaturas" type="file" multiple hidden tabIndex={-1} aria-hidden="true" />
          {/* Siempre en la página (región status): el estado de la reducción o el problema de lo elegido. */}
          <small
            className={problema ? "ayuda error-campo" : "ayuda"}
            id="estado-fotos-anotacion"
            role="status"
            data-estado-fotos={problema ? "mal" : reduciendo ? "reduciendo" : resumen ? "listas" : "vacio"}
          >
            {problema || (reduciendo ? "Reduciendo las fotos…" : resumen)}
          </small>
        </>
      }
    >
      <input
        id="fotos-anotacion"
        name="fotos"
        type="file"
        accept={TIPOS_FOTO.join(",")}
        multiple
        capture={camara ? "environment" : undefined}
        required={camara && !opcional}
        onChange={alElegir}
        aria-describedby="estado-fotos-anotacion"
        aria-invalid={problema ? true : undefined}
      />
    </Campo>
  );
}
