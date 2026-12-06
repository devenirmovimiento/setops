import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { NoDisponible } from "@/app/componentes/compartidos";
import { datosCorreccion } from "@/lib/correccion-sht45";
import { buscarEstacion } from "@/lib/estaciones";
import { leerPlaca } from "@/lib/placas";
import { DIAS_SALUD, saludDeLaPlaca } from "@/lib/salud";
import { rutaPagina } from "@/lib/secciones-estacion";
import { comoVista, enlaceVista } from "@/lib/vista";
import { vistaDePagina } from "@/lib/vista-servidor";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "../../componentes/auto-refresco";
import { EstadoConexion } from "../../componentes/avisos";
import { Migas } from "../../componentes/migas";
import { FranjaVista, PieProfundidad } from "../../componentes/vista";
import { FormularioCorreccion } from "../correccion";
import { BloqueEsquema } from "../esquema";
import { BloqueSalud } from "../salud";
import { AvisosPlaca, BloquePlaca, BloqueSalidas, BloqueSensores, NotaSinFicha, OMITIDO_FICHA, rutaPlaca } from "../piezas";

export const dynamic = "force-dynamic";

type Parametros = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

export async function generateMetadata({ params }: Pick<Parametros, "params">): Promise<Metadata> {
  const estacion = estacionPedida((await params).id);
  return { title: estacion ? `${estacion.nombre} · Placas` : "Placa no encontrada" };
}

/**
 * La ficha de una placa en cinco bloques: la placa (chip, red y diagnóstico), sus sensores
 * (con la corrección de calibración del SHT45), sus salidas, su esquema de conexión, dibujado de su configuración, y su salud en los
 * últimos 30 días (sensores, señal WiFi, reinicios y comparación con las otras cajas). Con la estación desconectada o con un firmware sin la capacidad `placa`
 * enseña lo que la web ya sabe y dice qué falta y por qué.
 */
export default async function FichaDePlaca({ params, searchParams }: Parametros) {
  const estacion = estacionPedida((await params).id);
  if (!estacion) notFound();
  const parametros = await searchParams;
  const vista = await vistaDePagina(parametros);
  const vistaPedida = comoVista(parametros.vista) ?? undefined;
  const datos = await leerPlaca(estacion);
  const zona = zonaHoraria();
  const salud = saludDeLaPlaca(estacion.id, {
    sustratoInstalado: datos.sensores.find((s) => s.id === "sustrato")?.instalado ?? null,
  });
  const ruta = rutaPlaca(estacion.id);
  // La corrección del SHT45: los ajustes salen de la caché del panel (una petición por
  // minuto como mucho) y la ayuda, de la comparación que ya calcula «Salud».
  const correccion = datosCorreccion(
    estacion,
    datos.enVivo ? datos.vivo.estado : null,
    await ajustesDelPanel(estacion, datos.conexion),
    salud.comparaciones,
  );

  return (
    <>
      <Migas niveles={[{ texto: "Placas", href: "/placas" }, { texto: estacion.nombre }]} />
      <FranjaVista vista={vista} ruta={ruta} />

      <header className="cabecera-estacion titulo-seccion" data-placa={estacion.nombre}>
        <div className="tarjeta-cabecera">
          <h1>Placa de {estacion.nombre}</h1>
          <EstadoConexion conexion={datos.conexion} />
        </div>
        <AutoRefresco segundos={5} datos={datos.ahora} zona={zona} />
      </header>

      <AvisosPlaca avisos={datos.avisos} />
      <NotaSinFicha datos={datos} zona={zona} />

      <p className="acciones-fila enlaces-placa">
        <Link href={enlaceVista(rutaPagina(estacion.id, "ahora"), {}, vistaPedida)}>Cómo está ahora la caja</Link>
        <Link href={enlaceVista(rutaPagina(estacion.id, "mantenimiento"), {}, vistaPedida)}>Mantenimiento</Link>
        <Link href={enlaceVista(rutaPagina(estacion.id, "configuracion"), {}, "profundo")}>Configuración</Link>
        <a href="#correccion">Corregir el SHT45</a>
        <a href="#esquema">Su esquema de conexión</a>
        <a href="#salud">Su salud en el último mes</a>
        <Link href="/cableado">Cableado de una caja</Link>
      </p>

      <BloquePlaca datos={datos} vista={vista.vista} zona={zona} />
      <BloqueSensores datos={datos} vista={vista.vista} zona={zona}>
        <h3 id="correccion">Corrección de calibración del SHT45</h3>
        {correccion.disponible ? (
          <FormularioCorreccion
            estacionId={estacion.id}
            nombre={estacion.nombre}
            ajustes={correccion.ajustes}
            medido={correccion.medido}
            corregido={correccion.corregido}
            ayudas={correccion.ayudas}
            dias={DIAS_SALUD}
          />
        ) : (
          <NoDisponible data-sin-correccion={correccion.motivo}>{correccion.texto}</NoDisponible>
        )}
      </BloqueSensores>
      <BloqueSalidas datos={datos} vista={vista.vista} zona={zona} />
      <BloqueEsquema datos={datos} vista={vista.vista} zona={zona} />
      <BloqueSalud salud={salud} nombre={estacion.nombre} vista={vista.vista} zona={zona} />

      <PieProfundidad vista={vista.vista} omitido={OMITIDO_FICHA} ruta={ruta} />
    </>
  );
}
