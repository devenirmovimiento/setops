import type { CSSProperties } from "react";

// Maqueta estática del panel de inicio como cuadro de mandos (auditoría visual, «Panel de
// inicio como cuadro de mandos»): una tesela por caja con sus tres medidas dentro de su franja,
// sus salidas y la fase del cultivo; y una sola cola «Qué toca ahora» con alertas y tareas.
// Sirve para juzgar el carácter de cada dirección, no es el panel de verdad (paso 3.2): los
// datos son fijos y nada se pulsa. Estilos en estilos/paginas/direcciones.css.

type Magnitud = "hr" | "co2" | "temp";

interface MedidaMaqueta {
  magnitud: Magnitud;
  nombre: string;
  valor: string;
  unidad: string;
  /** Escala que se dibuja, y la franja de consigna dentro de ella. */
  escala: [number, number];
  franja: [number, number];
  actual: number;
  consigna: string;
  /** Cómo está frente a la consigna. */
  estado: "en-consigna" | "bajo" | "alto";
}

interface CajaMaqueta {
  nombre: string;
  cultivo: string;
  fase: string;
  dia: number;
  dias: number;
  medidas: MedidaMaqueta[];
  salidas: { nombre: string; encendida: boolean; detalle?: string }[];
  pie: string;
}

const CAJAS: CajaMaqueta[] = [
  {
    nombre: "caja1",
    cultivo: "Gírgola en paja",
    fase: "Fructificación",
    dia: 10,
    dias: 14,
    medidas: [
      { magnitud: "hr", nombre: "Humedad", valor: "85,4", unidad: "%", escala: [70, 100], franja: [87, 93], actual: 85.4, consigna: "87–93 %", estado: "bajo" },
      { magnitud: "co2", nombre: "CO₂", valor: "720", unidad: "ppm", escala: [400, 1200], franja: [400, 800], actual: 720, consigna: "hasta 800 ppm", estado: "en-consigna" },
      { magnitud: "temp", nombre: "Temperatura", valor: "19,6", unidad: "°C", escala: [15, 25], franja: [19, 21], actual: 19.6, consigna: "19–21 °C", estado: "en-consigna" },
    ],
    salidas: [
      { nombre: "Atomizador A", encendida: true, detalle: "40 s" },
      { nombre: "Ventilador", encendida: true, detalle: "60 %" },
      { nombre: "Calentador", encendida: false },
    ],
    pie: "Depósito para 3 días · próxima oleada hacia el jueves",
  },
  {
    nombre: "caja2",
    cultivo: "Shiitake en serrín",
    fase: "Incubación",
    dia: 21,
    dias: 60,
    medidas: [
      { magnitud: "hr", nombre: "Humedad", valor: "91,2", unidad: "%", escala: [70, 100], franja: [85, 95], actual: 91.2, consigna: "85–95 %", estado: "en-consigna" },
      { magnitud: "co2", nombre: "CO₂", valor: "1\u00a0450", unidad: "ppm", escala: [400, 2400], franja: [400, 2000], actual: 1450, consigna: "hasta 2\u00a0000 ppm", estado: "en-consigna" },
      { magnitud: "temp", nombre: "Temperatura", valor: "22,8", unidad: "°C", escala: [15, 30], franja: [22, 24], actual: 22.8, consigna: "22–24 °C", estado: "en-consigna" },
    ],
    salidas: [
      { nombre: "Atomizador A", encendida: false },
      { nombre: "Ventilador", encendida: false },
      { nombre: "Calentador", encendida: false },
    ],
    pie: "Depósito para 9 días · cambia de fase dentro de 39 días",
  },
];

/** La cola «Qué toca ahora»: alertas y tareas juntas, de lo más urgente a lo que espera. */
const COLA: { tipo: "alerta" | "vencida" | "hoy" | "proxima"; etiqueta: string; texto: string; donde: string }[] = [
  { tipo: "alerta", etiqueta: "Alerta", texto: "Humedad bajo consigna desde hace 25 min", donde: "caja1" },
  { tipo: "vencida", etiqueta: "Vencida", texto: "Cambiar el filtro HEPA", donde: "hace 2 días · caja1" },
  { tipo: "hoy", etiqueta: "Hoy", texto: "Rellenar el depósito", donde: "caja1" },
  { tipo: "proxima", etiqueta: "Jueves", texto: "Pasar la gírgola a reposo", donde: "Gírgola en paja" },
];

const ULTIMO: { hora: string; texto: string }[] = [
  { hora: "11:42", texto: "Cosecha de 420 g · Gírgola en paja" },
  { hora: "09:15", texto: "Atomizador A, 12 min seguidos" },
  { hora: "Ayer", texto: "Nota: segunda tanda de primordios" },
];

/** Porcentaje de `v` en la escala `[a, b]`, recortado a 0–100. */
const pos = (v: number, [a, b]: [number, number]) => `${Math.min(100, Math.max(0, ((v - a) / (b - a)) * 100)).toFixed(1)}%`;

const TEXTO_ESTADO = { "en-consigna": "en consigna", bajo: "por debajo", alto: "por encima" } as const;

function Medida({ m }: { m: MedidaMaqueta }) {
  const franja = { "--desde": pos(m.franja[0], m.escala), "--hasta": pos(m.franja[1], m.escala), "--valor": pos(m.actual, m.escala) } as CSSProperties;
  return (
    <div className="cuadro-medida" data-magnitud={m.magnitud} data-estado={m.estado}>
      <dt>{m.nombre}</dt>
      <dd>
        <span className="cuadro-cifra">{m.valor}</span> <span className="cuadro-unidad">{m.unidad}</span>
      </dd>
      <dd className="cuadro-franja" style={franja} aria-hidden="true">
        <span className="cuadro-franja-banda" />
        <span className="cuadro-franja-valor" />
      </dd>
      <dd className="cuadro-consigna">
        {TEXTO_ESTADO[m.estado]} · {m.consigna}
      </dd>
    </div>
  );
}

export function CuadroDeMandos() {
  return (
    <div className="cuadro" data-maqueta="cuadro-de-mandos">
      <header className="cuadro-cabecera">
        <p className="cuadro-rotulo">Sábado, 5 de diciembre · 12:00</p>
        <p className="cuadro-titular">Todo en su sitio salvo la humedad de caja1.</p>
        <p className="cuadro-resumen">Hoy: 2 tareas · la gírgola pasa a reposo el jueves · caja2 estuvo fría 3 h esta noche</p>
      </header>

      <div className="cuadro-cajas">
        {CAJAS.map((c) => (
          <article key={c.nombre} className="cuadro-caja" aria-label={`Caja ${c.nombre}`}>
            <header className="cuadro-caja-cabecera">
              <h3>{c.nombre}</h3>
              <span className="cuadro-conexion">conectada</span>
            </header>
            <p className="cuadro-cultivo">
              <strong>{c.cultivo}</strong> · {c.fase}, día {c.dia} de ~{c.dias}
            </p>
            <div
              className="cuadro-progreso"
              role="img"
              aria-label={`Día ${c.dia} de unos ${c.dias}`}
              style={{ "--progreso": `${Math.round((c.dia / c.dias) * 100)}%` } as CSSProperties}
            >
              <span />
            </div>
            <dl className="cuadro-medidas">
              {c.medidas.map((m) => (
                <Medida key={m.magnitud} m={m} />
              ))}
            </dl>
            <ul className="cuadro-salidas" aria-label="Salidas">
              {c.salidas.map((s) => (
                <li key={s.nombre} data-encendida={s.encendida ? "si" : "no"}>
                  {s.nombre}
                  <span className="cuadro-salida-estado">{s.encendida ? (s.detalle ?? "encendido") : "apagado"}</span>
                </li>
              ))}
            </ul>
            <p className="cuadro-pie">{c.pie}</p>
          </article>
        ))}
      </div>

      <div className="cuadro-lateral">
        <section className="cuadro-cola" aria-labelledby="cuadro-cola-titulo">
          <h3 id="cuadro-cola-titulo">Qué toca ahora</h3>
          <ol>
            {COLA.map((t) => (
              <li key={t.texto} data-tipo={t.tipo}>
                <span className="cuadro-cola-etiqueta">{t.etiqueta}</span>
                <span className="cuadro-cola-texto">{t.texto}</span>
                <span className="cuadro-cola-donde">{t.donde}</span>
              </li>
            ))}
          </ol>
        </section>
        <section className="cuadro-ultimo" aria-labelledby="cuadro-ultimo-titulo">
          <h3 id="cuadro-ultimo-titulo">Lo último</h3>
          <ol>
            {ULTIMO.map((u) => (
              <li key={u.texto}>
                <span className="cuadro-ultimo-hora">{u.hora}</span> {u.texto}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
