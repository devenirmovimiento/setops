// Una sola forma de escribir una duración en toda la web: la tarjeta de estado, la pausa,
// la prueba de salidas, la explicación de cada salida y la tabla del clima de un cultivo.

/**
 * «40 s», «12 min 5 s», «29 min», «3 h 20 min», «2 d 4 h». Dos unidades como mucho y sin
 * la segunda si es cero. Hasta 48 h se cuenta en horas; desde ahí, en días. Redondea a
 * segundos enteros y trata lo negativo como cero.
 */
export function duracion(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const dos = (a: number, ua: string, b: number, ub: string) => (b === 0 ? `${a} ${ua}` : `${a} ${ua} ${b} ${ub}`);
  if (s < 60) return `${s} s`;
  if (s < 3600) return dos(Math.floor(s / 60), "min", s % 60, "s");
  const h = Math.floor(s / 3600);
  if (h < 48) return dos(h, "h", Math.floor((s % 3600) / 60), "min");
  return dos(Math.floor(h / 24), "d", h % 24, "h");
}
