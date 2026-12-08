import { salir } from "../entrar/acciones";
import { claveConfigurada } from "@/lib/sesion";
import { haySesion } from "@/lib/sesion-servidor";
import { Boton } from "./boton";

/** «Salir» en la cabecera, solo si la web tiene contraseña y hay una sesión abierta. */
export async function BotonSalir() {
  if (!claveConfigurada() || !(await haySesion())) return null;
  return (
    <form action={salir} className="salir">
      <Boton type="submit" variante="secundario" tamano="pequeno">
        Salir
      </Boton>
    </form>
  );
}
