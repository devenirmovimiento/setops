// La cabecera de un cultivo (`FocoCultivo`): su especie con su ilustración, la fase en la que
// va con su avance, lo siguiente que toca y su foto de portada. Y el avance de una fase
// (`ProgresoFase`), que también llevan las listas de cultivos.

import type { ReactNode } from "react";
import { BarraProgreso } from "./barra-progreso";
import Link from "./enlace";
import { IlustracionEspecie } from "./ilustracion";
import { progresoFase } from "@/lib/panel-cultivos";
import { conRutaBase, conRutaBaseSrcset } from "@/lib/ruta-base";

/** «día 3 de 7», «día 3 de ~7» si la duración es orientativa, o «día 3». */
export function textoDiaFase(dia: number, de: number | null, aproximado = false): string {
  return `día ${dia}${de !== null ? ` de ${aproximado ? "~" : ""}${de}` : ""}`;
}

/**
 * El avance de una fase con duración, en una barra (`BarraProgreso`, sin cifra al
 * lado) o en un anillo. Sin duración no pinta nada.
 */
export function ProgresoFase({
  dia,
  de,
  fase,
  forma = "barra",
}: {
  dia: number;
  de: number | null;
  /** Nombre de la fase, para la etiqueta accesible. */
  fase: string;
  forma?: "barra" | "anillo";
}) {
  const avance = progresoFase(dia, de);
  if (avance === null) return null;
  const etiqueta = `Avance de ${fase}: ${avance} %`;
  if (forma === "barra") {
    return (
      <div className="progreso-fase" data-progreso-fase={avance}>
        <BarraProgreso porcentaje={avance} etiqueta={`Avance de ${fase}`} sinTexto />
      </div>
    );
  }
  // Un anillo de radio 16 (perímetro ≈ 100,5): el trazo lleno es la parte hecha.
  const perimetro = 2 * Math.PI * 16;
  return (
    <svg className="anillo-fase" viewBox="0 0 40 40" role="img" aria-label={etiqueta} data-progreso-fase={avance}>
      <circle className="anillo-fase-pista" cx="20" cy="20" r="16" />
      <circle
        className="anillo-fase-hecho"
        cx="20"
        cy="20"
        r="16"
        strokeDasharray={`${((avance / 100) * perimetro).toFixed(2)} ${perimetro.toFixed(2)}`}
        transform="rotate(-90 20 20)"
      />
      <text x="20" y="23.5" textAnchor="middle" fontSize="10" aria-hidden="true">
        {avance}%
      </text>
    </svg>
  );
}

export interface FaseFoco {
  nombre: string;
  dia: number | null;
  de: number | null;
  /** La duración es orientativa: la fase sale por un hito o a mano. */
  aproximado: boolean;
  /** «sus consignas aún no se han aplicado», si hay algo que decir. */
  aviso: string | null;
}

export interface FotoFoco {
  src: string;
  /** Sus tamaños (`srcsetFoto`), para que en una pantalla densa no salga borrosa. */
  srcset?: string;
  href: string;
  /** «12 nov., 10:00». */
  cuando: string;
  fechaIso: string;
  texto: string;
  /** La eligió la persona como portada; si no, es la más reciente. */
  elegida?: boolean;
}

/**
 * Cabecera de la página de un cultivo: lo primero que se mira. A la izquierda la ilustración
 * de su especie; en medio la especie y dónde está, la fase con su anillo de avance y lo
 * siguiente; a la derecha su foto de portada (la elegida o, si no, la última), si tiene.
 */
export function FocoCultivo({
  especie,
  donde,
  fase,
  siguiente,
  foto,
  anotar,
}: {
  especie: string | null;
  /** «En caja1 · paja · receta «Gírgola»». */
  donde: ReactNode;
  /** `null` en un cultivo cerrado o sin fase que decir. */
  fase: FaseFoco | null;
  /** Lo siguiente que toca, ya en frase; `null` si nada. */
  siguiente: ReactNode;
  foto: FotoFoco | null;
  /** Enlace a anotar, para cuando no hay fotos; `null` si no se puede (cultivo cerrado). */
  anotar: string | null;
}) {
  return (
    <div className="foco-cultivo" data-foco-cultivo>
      <IlustracionEspecie especie={especie} tamano="grande" className="foco-cultivo-ilustracion" />
      <div className="foco-cultivo-datos">
        <p className="foco-cultivo-especie">
          <strong>{especie || "Sin especie"}</strong>
        </p>
        <p className="meta">{donde}</p>
        {fase ? (
          <div className="foco-cultivo-fase" data-fase={fase.nombre}>
            {fase.dia !== null ? <ProgresoFase dia={fase.dia} de={fase.de} fase={fase.nombre} forma="anillo" /> : null}
            <p>
              <span className="meta foco-cultivo-rotulo">Fase</span>
              <strong>{fase.nombre}</strong>
              {fase.dia !== null ? <span> · {textoDiaFase(fase.dia, fase.de, fase.aproximado)}</span> : null}
              {fase.aviso ? <span className="meta"> ({fase.aviso})</span> : null}
            </p>
          </div>
        ) : null}
        {siguiente ? (
          <p className="foco-cultivo-siguiente" data-foco-siguiente>
            <span className="meta foco-cultivo-rotulo">Lo siguiente</span>
            {siguiente}
          </p>
        ) : null}
      </div>
      {foto ? (
        <figure className="foco-cultivo-foto" data-foco-foto>
          <Link
            href={foto.href}
            aria-label={`${foto.elegida ? "Foto de portada" : "Última foto"}, del ${foto.cuando}${foto.texto ? `: ${foto.texto}` : ""}. Ver las fotos`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- miniatura servida por la propia web */}
            <img src={conRutaBase(foto.src)} srcSet={conRutaBaseSrcset(foto.srcset)} sizes={foto.srcset ? "16rem" : undefined} alt="" decoding="async" />
          </Link>
          <figcaption className="meta" data-foco-portada={foto.elegida ? "elegida" : "reciente"}>
            {foto.elegida ? "Portada" : "Última foto"}, <time dateTime={foto.fechaIso}>{foto.cuando}</time>
          </figcaption>
        </figure>
      ) : (
        <p className="foco-cultivo-foto foco-cultivo-sin-foto meta" data-foco-foto="ninguna">
          Sin fotos todavía.{anotar ? <> <Link href={anotar}>Anotar con una foto</Link></> : null}
        </p>
      )}
    </div>
  );
}
