// Los tipos de luz que la web sabe distinguir en una caja: azul, roja, blanca cálida y blanca fría.
// Los dice el id de la salida (`luz_azul`, `luz_roja`, `luz_calida`, `luz_fria`, con `_2` si hay más
// de una igual), que se elige al añadirla en «Placa y composición»: así se distinguen igual en el
// esquema de la caja, en el histórico, en el uso y en Home Assistant, sin guardar nada más.
//
// De aquí salen el nombre, lo que emite cada una y qué luces de una caja son de cada tipo, para que
// un perfil (src/lib/luces-perfil.ts) les ponga a cada una su brillo. Sus colores, `luz-*` en
// src/lib/paleta.ts. Lógica pura.

export const TIPOS_LUZ = ["azul", "roja", "calida", "fria"] as const;
export type TipoLuz = (typeof TIPOS_LUZ)[number];

/** `corto`, para donde ya se sabe que es una luz; `emite`, la longitud de onda o la temperatura de color habitual. */
export const DATOS_TIPO_LUZ: Record<TipoLuz, { nombre: string; corto: string; emite: string }> = {
  azul: { nombre: "Luz azul", corto: "Azul", emite: "460 nm" },
  roja: { nombre: "Luz roja", corto: "Roja", emite: "620–660 nm" },
  calida: { nombre: "Luz cálida", corto: "Cálida", emite: "blanco de 3000 K" },
  fria: { nombre: "Luz fría", corto: "Fría", emite: "blanco de 6500 K" },
};

const ID_TIPADO = /^luz_(azul|roja|calida|fria)(?:_(\d+))?$/;

/** El tipo de una luz por su id, o `null` si no lo dice (`luz`, `luz_2`, `ventilador`). */
export function tipoDeLuz(id: string): TipoLuz | null {
  return (ID_TIPADO.exec(id)?.[1] as TipoLuz | undefined) ?? null;
}

/** «Azul», «Cálida 2»: el nombre de una luz con tipo donde no cabe «Luz»; `null` si no lo tiene. */
export function nombreCortoLuz(id: string): string | null {
  const tipo = tipoDeLuz(id);
  if (tipo === null) return null;
  return [DATOS_TIPO_LUZ[tipo].corto, ID_TIPADO.exec(id)?.[2]].filter(Boolean).join(" ");
}

/** El id de una luz nueva de ese tipo (`null`, sin distinguir): `luz_azul`, `luz_azul_2`, `luz`… el primero libre. */
export function idDeTipoLuz(tipo: TipoLuz | null, usados: readonly string[]): string {
  const base = tipo ? `luz_${tipo}` : "luz";
  let id = base;
  for (let n = 2; usados.includes(id); n++) id = `${base}_${n}`;
  return id;
}
