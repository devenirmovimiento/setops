import { Convivencia, TextoConvivencia } from "@/app/componentes/convivencia";
import { convivencia, type Companero } from "@/lib/companeros";
import type { FaseEspecie } from "@/lib/especies";
import { Ejemplo, Pieza } from "../pieza";

const companero = (nombre: string, fase: Partial<FaseEspecie>): Companero => ({
  nombre,
  especie: nombre,
  fase: { nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, ...fase },
  falta: null,
});

/** Especies inventadas para el ejemplo: sus cifras no son de ninguna ficha. */
const ORQUIDEA = companero("Orquídea", {
  temperatura: { min: 18, max: 26 },
  humedad: { min: 60, max: 70 },
  criticos: { temperatura: { min: 13, max: 32, aguante_min: null }, humedad: { min: 40, max: 85, aguante_min: null } },
});
const HELECHO = companero("Helecho", {
  temperatura: { min: 16, max: 24 },
  humedad: { min: 75, max: 90 },
  criticos: { temperatura: { min: 10, max: 30, aguante_min: null }, humedad: { min: 60, max: 98, aguante_min: null } },
});
const CACTUS = companero("Cactus", { humedad: { min: 20, max: 40 }, criticos: { humedad: { min: null, max: 55, aguante_min: null } } });
const SIN_FICHA: Companero = { nombre: "Musgo", especie: "", fase: null, falta: "su especie no está en el catálogo" };

export function CatalogoConvivencia() {
  return (
    <Pieza
      id="convivencia"
      origen={
        <>
          <code>Convivencia</code> y <code>TextoConvivencia</code> (<code>convivencia.tsx</code>, con las cuentas de{" "}
          <code>src/lib/companeros.ts</code>): si los cultivos que comparten caja pueden vivir con el mismo clima, con la
          variable y las cifras que lo deciden. El bloque va en «Cultivo» de la caja, en el traslado y en el resumen del
          asistente; la frase, en las opciones de caja del asistente.
        </>
      }
    >
      <Ejemplo nombre="Conviven, forzando una variable">
        <Convivencia c={convivencia([ORQUIDEA, HELECHO])} propuesta="/perfiles" />
      </Ejemplo>
      <Ejemplo nombre="No conviven">
        <Convivencia c={convivencia([HELECHO, CACTUS])} />
      </Ejemplo>
      <Ejemplo nombre="Falta la ficha de una especie">
        <Convivencia c={convivencia([HELECHO, SIN_FICHA])} />
      </Ejemplo>
      <Ejemplo nombre="TextoConvivencia">
        <p>
          <TextoConvivencia c={convivencia([HELECHO, CACTUS])} />
        </p>
      </Ejemplo>
    </Pieza>
  );
}
