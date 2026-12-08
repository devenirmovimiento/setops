// Página de promoción: la portada (`/`) en modo demo (src/lib/demo.ts). Qué es setops, una
// vista en vivo de la propia demo (la primera caja simulada, con sus minigráficas de 24 h),
// cómo instalarlo y el botón «Ver la demo», que lleva al panel (`/inicio`). Se pinta sin la
// barra lateral (src/app/layout.tsx); estilos en src/app/estilos/componentes/promocion.css.
//
// «Ver la demo» y los enlaces a la web son `<a>` normales: el layout decide si hay barra y
// solo se vuelve a pintar con una carga completa.

import { RUTA_PANEL_DEMO, URL_INSTALAR, URL_RELEASES, URL_REPOSITORIO } from "@/lib/demo";
import { listarEstaciones } from "@/lib/estaciones";
import { historicoEnCache } from "@/lib/historico";
import { VERSION_WEB } from "@/lib/novedades";
import { recolector } from "@/lib/recolector";
import { EstadoConexion } from "./avisos";
import { NoDisponible } from "./compartidos";
import { TarjetaEstado } from "./tarjeta-estado";
import { BotonEnlace } from "./boton";
import { Tarjeta } from "./tarjeta";

/** Lo que hace setops, en pocas líneas. */
const QUE_HACE: readonly { titulo: string; texto: string; ruta: string }[] = [
  {
    titulo: "Clima en vivo",
    texto: "Humedad, temperatura, CO₂ y lo que hace cada salida, de todas las cajas, al momento.",
    ruta: RUTA_PANEL_DEMO,
  },
  {
    titulo: "Histórico y gráficas",
    texto: "Una lectura por minuto, guardada aunque nadie tenga la web abierta; gráficas por días, semanas o meses.",
    ruta: "/graficas",
  },
  {
    titulo: "Cultivos y recetas",
    texto: "Cada lote con su diario, fotos y cosechas; recetas por fases que cambian solas las consignas de la caja.",
    ruta: "/cultivos",
  },
  {
    titulo: "Alertas y reglas",
    texto: "Avisos por ntfy, Telegram o webhook cuando algo se sale de rango, y reglas propias que crean tareas.",
    ruta: "/reglas",
  },
  {
    titulo: "Tareas e inventario",
    texto: "Lo que toca hoy, un calendario y las existencias de sustrato, grano y repuestos con su lista de la compra.",
    ruta: "/tareas",
  },
  {
    titulo: "Firmware por WiFi",
    texto: "Cada caja es un ESP32 que regula solo, aunque la web esté apagada; se actualiza desde el panel.",
    ruta: "/estaciones",
  },
];

/** La vista en vivo: la primera caja de la demo, como en el panel. */
async function VistaEnVivo() {
  const estacion = listarEstaciones()[0];
  if (!estacion) return <NoDisponible>Las estaciones simuladas aún no están listas: vuelve en un momento.</NoDisponible>;
  const { vivo, conexion, ahora } = await recolector().instantanea(estacion);
  const ahora_s = Math.floor(ahora / 1000);
  const conDatos = conexion === "conectada" && vivo.estado;
  return (
    <Tarjeta
      como="section"
      className="promocion-vivo"
      idTitulo="titulo-promocion-vivo"
      data-promocion-vivo={estacion.nombre}
      titulo={
        <>
          <a href={`/estaciones/${estacion.id}`}>{estacion.nombre}</a>, ahora mismo
        </>
      }
      junto={<EstadoConexion conexion={conexion} />}
    >
      {conDatos && vivo.estado ? (
        <TarjetaEstado
          estado={vivo.estado}
          consignas={vivo.consignas}
          historico={{ puntos: historicoEnCache(estacion.id, "24h"), desde_s: ahora_s - 86_400, hasta_s: ahora_s }}
          vista="diario"
          tamano="compacta"
        />
      ) : (
        <NoDisponible>La caja simulada está arrancando: en unos segundos se ven sus datos.</NoDisponible>
      )}
      <p className="meta">Una estación simulada dentro de esta demo, con el mismo contrato que el firmware de verdad.</p>
    </Tarjeta>
  );
}

/** La portada de la demo. */
export async function Promocion() {
  return (
    <div className="promocion" data-promocion>
      <header className="promocion-cabecera">
        <p className="promocion-marca">setops</p>
        <h1>Estaciones de cultivo de setas, en tu red y sin cuenta</h1>
        <p className="promocion-lema">
          Firmware para cajas de fructificación con un ESP32 y una web para seguirlas: clima, histórico, cultivos,
          recetas y alertas. Todo corre en tu casa o en tu servidor, sin nube. Libre, con licencia MIT.
        </p>
        <p className="fila hueco-2">
          <BotonEnlace nativo href={RUTA_PANEL_DEMO} data-ver-demo>
            Ver la demo
          </BotonEnlace>
          <BotonEnlace nativo href="#instalar" variante="secundario">
            Cómo instalarlo
          </BotonEnlace>
        </p>
      </header>

      <section aria-labelledby="titulo-que-hace">
        <h2 id="titulo-que-hace">Qué hace</h2>
        <ul className="promocion-rasgos">
          {QUE_HACE.map((r) => (
            <Tarjeta como="li" key={r.titulo}>
              <h3>
                <a href={r.ruta}>{r.titulo}</a>
              </h3>
              <p>{r.texto}</p>
            </Tarjeta>
          ))}
        </ul>
      </section>

      <VistaEnVivo />

      <section id="instalar" aria-labelledby="titulo-instalar" data-instalar>
        <h2 id="titulo-instalar">Cómo instalarlo</h2>
        <p>
          Necesitas un ordenador o servidor siempre encendido con Docker, en la misma red que las cajas. Baja el
          instalador, léelo y ejecútalo: pregunta lo justo, deja la web en marcha y te dice su dirección.
        </p>
        {/* Se desplaza de lado en el móvil: con el foco, también con el teclado. */}
        <pre className="promocion-ordenes" tabIndex={0} aria-label="Órdenes para instalar">
          <code>{`curl -fsSLO ${URL_INSTALAR}\nless instalar.sh\nsh instalar.sh`}</code>
        </pre>
        <p>
          Si prefieres hacerlo a mano, cada versión publicada trae su <code>docker-compose.yml</code> y su{" "}
          <code>.env.ejemplo</code> en las <a href={URL_RELEASES}>versiones del repositorio</a>, y el firmware para la
          primera vez de cada caja. Una vez instalada, la web avisa cuando hay una versión nueva.
        </p>
        <p className="meta">
          Esta demo es la versión <strong data-version-web>{VERSION_WEB}</strong> de la web. Código, documentación y
          cableado en <a href={URL_REPOSITORIO}>github.com/devenirmovimiento/setops</a>.
        </p>
      </section>

      <p className="promocion-pie">
        <BotonEnlace nativo href={RUTA_PANEL_DEMO}>
          Ver la demo
        </BotonEnlace>
      </p>
    </div>
  );
}
