import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { Ayuda, NoDisponible, Seccion } from "@/app/componentes/compartidos";
import { FormularioConsumo } from "@/app/componentes/formulario-consumo";
import { leerConsumo } from "@/lib/actividad-datos";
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
        <AutoRefresco segundos={5} datos={datos.ahora} zona={zona} ambito={{ estaciones: [estacion.id] }} />
      </header>

      <AvisosPlaca avisos={datos.avisos} />
      <NotaSinFicha datos={datos} zona={zona} />

      <p className="acciones-fila enlaces-placa">
        <Link href={enlaceVista(rutaPagina(estacion.id, "ahora"), {}, vistaPedida)}>Cómo está ahora la caja</Link>
        <Link href={enlaceVista(rutaPagina(estacion.id, "mantenimiento"), {}, vistaPedida)}>Mantenimiento</Link>
        <Link href={enlaceVista(rutaPagina(estacion.id, "configuracion"), {}, "profundo")}>Configuración</Link>
        <a href="#correccion">Corregir el SHT45</a>
        <a href="#consumo">Consumo de las salidas</a>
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
      <Seccion
        id="consumo"
        titulo="Consumo de las salidas"
        className="bloque-placa"
        acciones={
          <Link href={enlaceVista(rutaPagina(estacion.id, "historico"), { rango: "30d" }, "profundo", "actividad")} data-enlace-actividad>
            Ver la actividad
          </Link>
        }
        ayuda={
          <Ayuda>
            Lo que gasta cada salida encendida, para estimar la energía y el agua en la actividad de la caja (histórico,
            explorador de gráficas e informe semanal). Mira la etiqueta o la hoja del fabricante; el caudal de un
            atomizador se mide con lo que baja el depósito en una hora encendido. El ventilador, a plena potencia: con
            PWM se cuenta la parte que gira. Vacío: sin estimar. Lo guarda la web, no la placa.
          </Ayuda>
        }
      >
        <FormularioConsumo
          estacionId={estacion.id}
          consumo={leerConsumo(estacion.id)}
          instaladas={Object.fromEntries(datos.salidas.map((s) => [s.id, s.instalada]))}
        />
      </Seccion>
      <BloqueEsquema datos={datos} vista={vista.vista} zona={zona} />
      <BloqueSalud salud={salud} nombre={estacion.nombre} vista={vista.vista} zona={zona} />

      <PieProfundidad vista={vista.vista} omitido={OMITIDO_FICHA} ruta={ruta} />
    </>
  );
}
