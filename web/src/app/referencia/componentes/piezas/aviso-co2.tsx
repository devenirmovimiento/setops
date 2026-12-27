"use client";

// El aviso de seguridad del CO₂ con su casilla, que necesita estado: por eso no va en `avisos.tsx`.

import { useState } from "react";
import { AvisoSeguridadCo2 } from "@/app/componentes/aviso-co2";

export function EjemploAvisoCo2() {
  const [aceptado, setAceptado] = useState(false);
  return <AvisoSeguridadCo2 id="catalogo-acepta-co2" aceptado={aceptado} cambiar={setAceptado} />;
}
