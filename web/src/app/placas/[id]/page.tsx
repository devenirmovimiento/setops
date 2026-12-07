import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { Ayuda, NoDisponible, Seccion } from "@/app/componentes/compartidos";
import { FormularioConsumo } from "@/app/componentes/formulario-consumo";
import { leerConsumo } from "@/lib/actividad-datos";
import { fotoVista } from "@/lib/composicion";
import { datosCorreccion } from "@/lib/correccion-sht45";
import { buscarEstacion } from "@/lib/estaciones";
import { leerPlaca } from "@/lib/placas";
import { DIAS_SALUD, saludDeLaPlaca } from "@/lib/salud";
import { pestanasEstacion, rutaPagina } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "../../componentes/auto-refresco";
import { EstadoConexion } from "../../componentes/avisos";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { Migas } from "../../componentes/migas";
import { FormularioCorreccion } from "../correccion";
import { BloqueEsquema } from "../esquema";
import { BloqueSalud } from "../salud";
import { AvisosPlaca, BloquePlaca, BloqueSalidas, BloqueSensores, NotaSinFicha } from "../piezas";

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
  return { title: estacion ? `Placa · ${estacion.nombre} · Estaciones` : "Placa no encontrada" };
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
  await searchParams;
  // La ficha es una subsección de la estación (la última de sus pestañas): va todo.
  const vista = "profundo" as const;
  const datos = await leerPlaca(estacion);
  // Las salidas a las que poner consumo: las de la ficha y el estado y, si la placa no
  // responde, las añadidas de la última composición vista (src/lib/composicion.ts).
  const salidasConsumo = [
    ...datos.salidas.map((s) => ({ id: s.id, funcion: s.funcion })),
    ...Object.entries(fotoVista(estacion.id) ?? {})
      .filter(([id, f]) => typeof f.funcion === "string" && !datos.salidas.some((s) => s.id === id))
      .map(([id, f]) => ({ id, funcion: f.funcion as string })),
  ];
  const zona = zonaHoraria();
  const salud = saludDeLaPlaca(estacion.id, {
    sustratoInstalado: datos.sensores.find((s) => s.id === "sustrato")?.instalado ?? null,
  });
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
      <Migas
        niveles={[
          { texto: "Estaciones", href: "/estaciones" },
          { texto: estacion.nombre, href: rutaPagina(estacion.id, "ahora") },
          { texto: "Placa" },
        ]}
      />

      <CabeceraSeccion
        className="cabecera-estacion"
        data-placa={estacion.nombre}
        titulo={estacion.nombre}
        junto={
          <>
            <EstadoConexion conexion={datos.conexion} />
            <AutoRefresco segundos={5} datos={datos.ahora} zona={zona} ambito={{ estaciones: [estacion.id] }} />
          </>
        }
        pestanas={pestanasEstacion(estacion.id)}
        actual="placa"
        etiqueta="Subsecciones de la estación"
      />

      <AvisosPlaca avisos={datos.avisos} />
      <NotaSinFicha datos={datos} zona={zona} />

      <p className="acciones-fila enlaces-placa">
        <a href="#correccion">Corregir el SHT45</a>
        <a href="#consumo">Consumo de las salidas</a>
        <a href="#esquema">Su esquema de conexión</a>
        <a href="#salud">Su salud en el último mes</a>
        <Link href="/cableado">Cableado de una caja</Link>
      </p>

      <BloquePlaca datos={datos} vista={vista} zona={zona} />
      <BloqueSensores datos={datos} vista={vista} zona={zona}>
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
      <BloqueSalidas datos={datos} vista={vista} zona={zona} />
      <Seccion
        id="consumo"
        titulo="Consumo de las salidas"
        className="bloque-placa"
        acciones={
          <Link href={enlaceCon(rutaPagina(estacion.id, "historico"), { rango: "30d" }, "actividad")} data-enlace-actividad>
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
          salidas={salidasConsumo}
        />
      </Seccion>
      <BloqueEsquema datos={datos} vista={vista} zona={zona} />
      <BloqueSalud salud={salud} nombre={estacion.nombre} vista={vista} zona={zona} />
    </>
  );
}
