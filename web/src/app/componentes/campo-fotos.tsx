"use client";

// Campo de fotos de una anotación del diario. Al elegirlas, el navegador reduce cada una con
// un <canvas> (1600 px de lado mayor, JPEG de calidad 0,8) y cambia los archivos del campo
// por los reducidos, de modo que el formulario envía ya las fotos pequeñas. Sin JavaScript
// es un <input type="file"> normal y se envía el original; el servidor valida igual
// (src/lib/fotos.ts).

import { useRef, useState, type ChangeEvent } from "react";
import {
  CALIDAD_JPEG,
  LADO_MAXIMO_PX,
  MAX_BYTES_ENVIO,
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
async function reducir(archivo: File): Promise<File> {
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

/** Por qué no se puede enviar esta selección, o `null` si vale. */
export function problemaDeSeleccion(tamanos: number[]): string | null {
  if (tamanos.length > MAX_FOTOS_POR_ANOTACION) {
    return `Una anotación lleva como mucho ${MAX_FOTOS_POR_ANOTACION} fotos: has elegido ${tamanos.length}.`;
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

export function CampoFotos({ alOcupado }: { alOcupado?: (ocupado: boolean) => void }) {
  const [resumen, setResumen] = useState("");
  const [problema, setProblema] = useState("");
  const [reduciendo, setReduciendo] = useState(false);
  // Si se vuelve a elegir mientras se reducen las anteriores, solo cuenta la última elección.
  const turno = useRef(0);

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
    if (elegidas.length === 0) return;
    if (elegidas.length > MAX_FOTOS_POR_ANOTACION) {
      fallo(problemaDeSeleccion(elegidas.map((f) => f.size))!);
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
      const tamanos = Array.from(campo.files ?? []).map((f) => f.size);
      const mal = problemaDeSeleccion(tamanos);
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

  return (
    <div className="campo campo-fotos">
      <label htmlFor="fotos-anotacion">Fotos</label>
      <input
        id="fotos-anotacion"
        name="fotos"
        type="file"
        accept={TIPOS_FOTO.join(",")}
        multiple
        onChange={alElegir}
        aria-describedby="ayuda-fotos-anotacion estado-fotos-anotacion"
      />
      <small className="ayuda" id="ayuda-fotos-anotacion">
        Opcional. Hasta {MAX_FOTOS_POR_ANOTACION}, en JPEG, PNG o WebP. Se reducen a {LADO_MAXIMO_PX} px antes de
        enviarlas.
      </small>
      <small
        className={problema ? "ayuda error-campo" : "ayuda"}
        id="estado-fotos-anotacion"
        role="status"
        data-estado-fotos={problema ? "mal" : reduciendo ? "reduciendo" : resumen ? "listas" : "vacio"}
      >
        {problema || (reduciendo ? "Reduciendo las fotos…" : resumen)}
      </small>
    </div>
  );
}
