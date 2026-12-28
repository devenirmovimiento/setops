// Lo que se puede elegir al crear un timelapse. Sin base ni Node: lo usa también el formulario.

/** Con menos fotos no hay vídeo. */
export const MIN_FOTOS_TIMELAPSE = 10;
/** Fotos por segundo. */
export const FPS_TIMELAPSE = [5, 10, 15, 24, 30] as const;
export const FPS_POR_DEFECTO = 15;
/** Alto del vídeo, en píxeles. Nunca se amplía la foto. */
export const ALTOS_TIMELAPSE = [720, 1080, 2160] as const;
export const ALTO_POR_DEFECTO = 1080;
