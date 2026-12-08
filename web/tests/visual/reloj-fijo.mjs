// Reloj parado para el servidor de las capturas (`npm run test:visual`): se carga con
// `NODE_OPTIONS=--import` en `next start` y hace que `Date.now()` y `new Date()` den siempre el
// instante de `SETOPS_RELOJ_FIJO_MS`. Así la siembra de la demo, los «hace 3 min», las tareas
// «para hoy» y los ejes de las gráficas salen iguales en cada ejecución. Los temporizadores
// (`setTimeout`, `setInterval`) y `performance.now()` siguen con el tiempo real: solo se para
// la fecha. Sin la variable no hace nada.

const fijo = Number(process.env.SETOPS_RELOJ_FIJO_MS);

if (Number.isFinite(fijo) && fijo > 0) {
  const DateReal = globalThis.Date;
  // Una función y no una subclase: Next envuelve `Date` copiando sus propiedades propias, y
  // con una subclase `Date.UTC` y `Date.parse` (heredadas) se perderían.
  function DateParado(...args) {
    // `Date()` llamado sin `new` devuelve el texto de ahora.
    if (!new.target) return new DateReal(fijo).toString();
    return Reflect.construct(DateReal, args.length === 0 ? [fijo] : args, new.target);
  }
  DateParado.prototype = DateReal.prototype;
  DateParado.now = () => fijo;
  DateParado.UTC = DateReal.UTC;
  DateParado.parse = DateReal.parse;
  globalThis.Date = DateParado;
}
