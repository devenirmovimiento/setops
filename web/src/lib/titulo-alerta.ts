// El título de una alerta tal como se enseña en la web. Las reglas lo guardan en minúscula
// («toca rellenar el depósito», «humedad fuera de consigna») porque también se encadena en
// frases («Caja 1: toca rellenar el depósito», src/lib/canales-alerta.ts); al pintarlo como
// título, con mayúscula inicial y igual en todas partes: centro de alertas, avisos del panel,
// «Lo último» y el centro de actividad, la vista de pared y «Mantenimiento». No cambia lo
// guardado ni lo que se manda por los canales de aviso.

/** «toca rellenar el depósito» → «Toca rellenar el depósito». Vacío, vacío; «pH…» se queda: «PH» está mal escrito. */
export function tituloAlerta(titulo: string): string {
  if (!titulo || /^pH(?![\p{L}\p{N}])/u.test(titulo)) return titulo;
  const [primera] = titulo;
  return primera.toLocaleUpperCase("es-ES") + titulo.slice(primera.length);
}

/**
 * Los comienzos de mensaje que vuelven a decir el título, con lo que queda en su lugar. Los
 * mensajes se escriben enteros porque también salen solos (canales de aviso, CSV, API); debajo
 * de su título, en pantalla, sobra esa parte. Lo que no encaja con ninguno se deja como está.
 */
const REPETICIONES: readonly (readonly [RegExp, string])[] = [
  // «Calentador en tiempo máximo una y otra vez» · «3 veces en 1 h: no consigue llegar a la consigna».
  [/^.+? ha llegado a su tiempo máximo encendido (?=\d)/, ""],
  // «Se reinicia una y otra vez» · «6 veces en 24 h: revisa la fuente…».
  [/^La estación ha arrancado (?=\d)/, ""],
  // «Reinicio por perro guardián» · «El firmware se colgó».
  [/^La estación se ha reiniciado por [^(]+\((.+)\)$/, "$1"],
  // «Sin conexión» · «Sin respuesta».
  [/^La estación no responde(?:: |$)/, ""],
  // «Humedad por encima del máximo» · «95,0 %, con el máximo en 92,0 %».
  [/^(?:Humedad|Temperatura|CO₂) (-?[\d.,]+ \S+), por encima del máximo de /, "$1, con el máximo en "],
  // «Humedad fuera de consigna» · «72,0 %, por debajo de 85,0 %…».
  [/^(?:Humedad|Temperatura|CO₂|VPD) (?=-?\d)/, ""],
  // «Señal WiFi débil» · «-82 dBm, por debajo de…».
  [/^La señal WiFi es de /, ""],
  // «Humedad congelada: el sensor repite el mismo valor» · «Lleva 1 h en 85,00 % exactos…».
  [/^La (?:humedad|temperatura) lleva /, "lleva "],
  // «Bomba de rellenado bloqueada», «Riego bloqueado», «Válvula de CO₂ bloqueada».
  [/^(?:La bomba de rellenado|El riego|La válvula de CO₂) está bloquead[ao] y /, ""],
  // «Riego en su tope diario», «CO₂ en su tope diario» · «Hoy, 20 min de 20 min: no riega hasta mañana…».
  [/^La (?:bomba de riego|válvula de CO₂) ha llegado a su tope de hoy \((.+?)\) y /, "hoy, $1: "],
  [/^La (?:bomba de riego|válvula de CO₂) ha llegado a su tope de hoy y /, ""],
  // «La estación no tiene hora: luz apagada» · «La web se la pone tras cada sondeo…».
  [/^La placa no tiene hora de pared: [^.]+\. /, ""],
  // «Luz apagada por temperatura alta» · «La caja ha pasado de 32 °C…».
  [/^.+? está apagada dentro de su horario porque /, ""],
  // «pH del agua fuera de su franja» · «7,20, por encima de la franja de «Lechuga» (5,5 a 6,5)».
  [/^[^:]+: (?=-?\d.* de la franja de «)/, ""],
];

/**
 * Lo que el mensaje de una alerta añade a su título (la cifra, el motivo), para ponerlo debajo
 * sin decir dos veces lo mismo; `null` si no añade nada. Solo para la pantalla: no cambia lo
 * guardado ni lo que sale por los canales, el CSV o la API.
 */
export function detalleAlerta(titulo: string, mensaje: string): string | null {
  let resto = mensaje.trim();
  for (const [patron, queda] of REPETICIONES) {
    if (!patron.test(resto)) continue;
    resto = resto.replace(patron, queda);
    break;
  }
  const t = titulo.trim().toLocaleLowerCase("es-ES");
  // «Fallo del sensor SCD40» · «SCD40: El SCD40 no responde…»: el origen, ya dicho en el título.
  const origen = /^([^:]+): /.exec(resto);
  if (origen && t.includes(origen[1].toLocaleLowerCase("es-ES"))) resto = resto.slice(origen[0].length);
  // Un mensaje que empieza por el propio título.
  if (t && resto.toLocaleLowerCase("es-ES").startsWith(t) && !/^[\p{L}\p{N}]/u.test(resto.slice(t.length))) {
    resto = resto.slice(t.length).replace(/^[\s:.,;·—-]+/, "");
  }
  return resto ? tituloAlerta(resto) : null;
}

/**
 * Un aviso de una estación (`avisosDe`, src/lib/recolector.ts) en un renglón: qué pasa y, si lo
 * dice, desde cuándo («No responde desde hace 5 min (fetch failed)» → «No responde» y «hace
 * 5 min»). Lo que va detrás de los dos puntos en «Incompatible: …» y «Riesgo de condensación: …»
 * es el detalle; en un fallo («SHT45: no responde…») es lo que pasa, y se queda.
 */
export function avisoBreve(mensaje: string): { titulo: string; desde: string | null } {
  const cuando = /^(.+) \(desde (hace [^()]+)\)$/.exec(mensaje) ?? /^(No responde) desde (hace [^()]+?)(?: \(.*\))?$/.exec(mensaje);
  if (cuando) return { titulo: cuando[1], desde: cuando[2] };
  const detallado = /^(Incompatible|Riesgo de condensación|No responde): /.exec(mensaje);
  return { titulo: detallado ? detallado[1] : mensaje, desde: null };
}
