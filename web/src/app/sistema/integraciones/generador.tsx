"use client";

// Generador de /sistema/integraciones: la dirección base editable y, con ella, el paquete de
// Home Assistant, el `scrape_config` de Prometheus y la tarjeta de Lovelace, cada uno con
// «Copiar» y «Descargar». Todo se genera aquí (src/lib/home-assistant.ts): no se guarda nada
// ni se llama a ningún servicio.

import { useId, useMemo, useState } from "react";
import {
  normalizarBase,
  paqueteHomeAssistant,
  scrapePrometheus,
  secretosHomeAssistant,
  tarjetaLovelace,
  type EquipoEstacion,
} from "@/lib/home-assistant";
import { Boton } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { Plegable } from "@/app/componentes/plegable";

/** Un bloque de texto generado, con su título y sus botones. */
function BloqueGenerado({ titulo, archivo, texto, children }: { titulo: string; archivo: string; texto: string; children?: React.ReactNode }) {
  const [copiado, setCopiado] = useState<boolean | null>(null);
  const id = useId();
  const descargar = () => {
    const url = URL.createObjectURL(new Blob([texto], { type: "text/yaml;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = archivo;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="integracion-bloque" data-bloque-generado={archivo}>
      <div className="integracion-cabecera fila fila-extremos">
        <h3 id={id}>{titulo}</h3>
        <div className="fila">
          <Boton
            type="button"
            variante="secundario"
            tamano="pequeno"
            data-copiar={archivo}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(texto);
                setCopiado(true);
              } catch {
                setCopiado(false);
              }
            }}
          >
            Copiar
          </Boton>
          <Boton type="button" variante="secundario" tamano="pequeno" data-descargar={archivo} onClick={descargar}>
            Descargar
          </Boton>
          <span role="status" className="meta">
            {copiado === true ? "Copiado." : copiado === false ? "No se pudo copiar: selecciona el texto a mano." : ""}
          </span>
        </div>
      </div>
      {children}
      {/* El texto entero, plegado: con «Copiar» y «Descargar» casi nunca hace falta leerlo aquí. */}
      <Plegable resumen={`Ver el texto (${texto.split("\n").length} líneas)`}>
        <pre className="integracion-codigo" tabIndex={0} aria-labelledby={id}>
          <code>{texto}</code>
        </pre>
      </Plegable>
    </div>
  );
}

export function GeneradorIntegraciones({
  equipos,
  baseInicial,
  conToken,
}: {
  equipos: EquipoEstacion[];
  baseInicial: string;
  conToken: boolean;
}) {
  const [texto, setTexto] = useState(baseInicial);
  const [elegida, setElegida] = useState(equipos[0]?.id ?? 0);
  const base = normalizarBase(texto);
  // Con una dirección que no vale, se sigue enseñando lo generado con la última buena.
  const [ultimaBuena, setUltimaBuena] = useState(normalizarBase(baseInicial) ?? "http://setops.local:3000");
  const usada = base ?? ultimaBuena;
  const paquete = useMemo(() => paqueteHomeAssistant(equipos, { base: usada, conToken }), [equipos, usada, conToken]);
  const prometheus = useMemo(() => scrapePrometheus(usada, conToken), [usada, conToken]);
  const estacion = equipos.find((e) => e.id === elegida) ?? equipos[0];

  return (
    <>
      <Campo
        etiqueta="Dirección de la web vista desde Home Assistant"
        error={base === null ? `No es una dirección http(s) válida: lo de abajo sigue con ${ultimaBuena}.` : undefined}
        ayuda={
          base === null
            ? undefined
            : "Cámbiala si Home Assistant alcanza la web por otra (la IP de la red local, su nombre en Tailscale). No se guarda."
        }
      >
        <input
          id="direccion-base"
          type="url"
          inputMode="url"
          value={texto}
          onChange={(ev) => {
            setTexto(ev.target.value);
            const nueva = normalizarBase(ev.target.value);
            if (nueva !== null) setUltimaBuena(nueva);
          }}
          autoComplete="off"
          className="campo-ancho"
        />
      </Campo>

      <h3 className="integracion-subtitulo">Home Assistant</h3>
      {equipos.length === 0 ? (
        <p className="ayuda-seccion" data-ayuda-seccion data-sin-estaciones>
          Todavía no hay estaciones dadas de alta: el paquete solo lleva los sensores generales (resumen, alertas y
          tareas). Vuelve cuando des de alta alguna.
        </p>
      ) : null}
      <ol className="integracion-pasos">
        <li>
          En <code>configuration.yaml</code>, si no está ya:{" "}
          <code>homeassistant: packages: !include_dir_named packages</code>.
        </li>
        <li>
          Guarda el paquete como <code>packages/setops.yaml</code>, junto a <code>configuration.yaml</code>.
        </li>
        {conToken ? (
          <li>
            Añade a <code>secrets.yaml</code> la línea de abajo, con el valor de <code>SETOPS_API_TOKEN</code> (no se
            enseña aquí).
          </li>
        ) : null}
        <li>Comprueba la configuración en Home Assistant (Herramientas para desarrolladores, YAML) y reinícialo.</li>
      </ol>
      <BloqueGenerado titulo="Paquete de Home Assistant" archivo="setops.yaml" texto={paquete} />
      {conToken ? <BloqueGenerado titulo="Línea de secrets.yaml" archivo="secrets-setops.yaml" texto={secretosHomeAssistant()} /> : null}

      {estacion ? (
        <BloqueGenerado titulo="Tarjeta de Lovelace de ejemplo" archivo={`tarjeta-${estacion.id}.yaml`} texto={tarjetaLovelace(estacion)}>
          <Campo
            etiqueta="Estación de la tarjeta"
            ayuda={
              <>
                Pégala en un panel con «Editar panel», «Añadir tarjeta», «Manual». Usa los nombres de entidad que Home
                Assistant pone por defecto: si renombras alguna, cámbiala también aquí.
              </>
            }
          >
            <select id="tarjeta-estacion" value={estacion.id} onChange={(ev) => setElegida(Number(ev.target.value))}>
              {equipos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
        </BloqueGenerado>
      ) : null}

      <h3 className="integracion-subtitulo">Prometheus</h3>
      <p className="ayuda-seccion" data-ayuda-seccion>
        En <code>prometheus.yml</code>.
        {conToken ? (
          <>
            {" "}
            El token (sin «Bearer») va en <code>/etc/prometheus/setops_token</code>, un archivo que solo lea Prometheus.
          </>
        ) : null}
      </p>
      <BloqueGenerado titulo="scrape_config de Prometheus" archivo="prometheus-setops.yml" texto={prometheus} />
    </>
  );
}
