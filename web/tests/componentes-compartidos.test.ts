// Piezas compartidas de la interfaz (src/app/componentes/compartidos.tsx), las insignias
// que se construyen con ellas y la lógica de base / valores / marca vista de los
// formularios de la estación (src/app/componentes/usar-base-editable.ts).
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Ayuda, MensajeResultado, NoDisponible, Seccion, EstadoVacio } from "@/app/componentes/compartidos";

import { EstadoConexion } from "@/app/componentes/avisos";
import { InsigniaGravedad } from "@/app/componentes/lista-eventos";
import { InsigniaCultivo } from "@/app/componentes/lista-cultivos";
import { InsigniaFueraDeServicio } from "@/app/componentes/seccion-servicio";
import { estadoInicial, ponerAlDia } from "@/app/componentes/usar-base-editable";
import { Chip } from "@/app/componentes/chip";

const pintar = (nodo: ReactNode) => renderToStaticMarkup(nodo);

describe("MensajeResultado", () => {
  it("deja la región status en la página aunque no haya resultado", () => {
    expect(pintar(createElement(MensajeResultado, { resultado: null }))).toMatch(/^<div role="status"[^>]*><\/div>$/);
  });

  it("pinta la variante bien con su mensaje", () => {
    const html = pintar(createElement(MensajeResultado, { resultado: { ok: true, mensaje: "Consignas aplicadas." } }));
    expect(html).toMatch(/^<div role="status"[^>]*><div[^>]*data-tono="exito"[^>]*data-resultado="bien"><svg[^>]*aria-hidden="true"[^>]*>.*<\/svg><div[^>]*><p>Consignas aplicadas\.<\/p><\/div><\/div><\/div>$/);
  });

  it("pinta la variante mal con la lista de errores", () => {
    const html = pintar(
      createElement(MensajeResultado, {
        resultado: {
          ok: false,
          mensaje: "Revisa los campos marcados.",
          errores: [
            { campo: "humedad", mensaje: "La humedad va de 50 a 100 %." },
            { campo: "co2", mensaje: "El CO₂ va de 400 a 5000 ppm." },
          ],
        },
        id: "error-x",
      }),
    );
    expect(html).toContain('data-resultado="mal"');
    expect(html).toContain('<p id="error-x">Revisa los campos marcados.</p>');
    expect(html).toContain("<ul><li>La humedad va de 50 a 100 %.</li><li>El CO₂ va de 400 a 5000 ppm.</li></ul>");
  });

  it("mientras se envía no enseña el resultado anterior, y sí lo que se espera", () => {
    const anterior = { ok: true, mensaje: "Hecho." };
    expect(pintar(createElement(MensajeResultado, { resultado: anterior, enviando: true }))).not.toContain("Hecho.");
    const html = pintar(
      createElement(MensajeResultado, { resultado: anterior, enviando: true, esperando: createElement("p", null, "Enviando…") }),
    );
    expect(html).toContain('data-resultado="esperando"');
    expect(html).toContain("<p>Enviando…</p>");
    expect(html).not.toContain("Hecho.");
  });

  it("lo que acompaña al resultado va dentro de la región, detrás del mensaje", () => {
    const html = pintar(
      createElement(MensajeResultado, { resultado: { ok: true, mensaje: "Renombrada." } }, createElement("p", null, "Ojo")),
    );
    expect(html).toMatch(/Renombrada\.<\/p><\/div><\/div><p>Ojo<\/p><\/div>$/);
  });
});

describe("Ayuda, EstadoVacio y NoDisponible", () => {
  it("cada una se distingue de las otras por su atributo", () => {
    expect(pintar(createElement(Ayuda, null, "Para qué sirve"))).toMatch(/^<p[^>]*data-ayuda-seccion="true">Para qué sirve<\/p>$/);
    const vacio = pintar(createElement(EstadoVacio, null, "No hay nada"));
    // El `Empty` de shadcn (un <div>, sin título) con la frase en un párrafo.
    expect(vacio).toMatch(/^<div (?=[^>]*data-slot="empty")[^>]*data-vacio="todavia"><p>No hay nada<\/p><\/div>$/);
    expect(vacio).not.toMatch(/<h\d/);
    expect(vacio).not.toMatch(/data-ayuda-seccion|data-no-disponible/);
    const noDisponible = pintar(createElement(NoDisponible, { "data-sin-capacidad": "nombre" }, "No se puede"));
    expect(noDisponible).toMatch(/^<p[^>]*data-no-disponible="true"[^>]*data-sin-capacidad="nombre">No se puede<\/p>$/);
    expect(noDisponible).not.toMatch(/data-ayuda-seccion|data-vacio/);
  });

  it("el estado vacío distingue «todavía» de «con este filtro» y lleva para qué sirve y la primera acción", () => {
    expect(pintar(createElement(EstadoVacio, { motivo: "filtro" }, "Nada coincide"))).toMatch(/^<div[^>]*data-vacio="filtro"><p>Nada coincide<\/p><\/div>$/);
    const completo = pintar(createElement(EstadoVacio, { para: "Para qué sirve.", accion: createElement("a", { href: "/x" }, "Hacer") }, "Por qué."));
    // El dibujo (por defecto, «sin datos») y al lado: para qué sirve, el porqué y la acción.
    expect(completo).toMatch(
      /^<div[^>]*data-vacio="todavia"><div (?=[^>]*data-slot="empty-icon")[^>]*><svg[^>]*data-ilustracion="sin-datos"[^>]*>.*<\/svg><\/div><div (?=[^>]*data-slot="empty-header")[^>]*><p[^>]*>Para qué sirve\.<\/p><p>Por qué\.<\/p><p[^>]*><a href="\/x">Hacer<\/a><\/p><\/div><\/div>$/,
    );
    // Con otro dibujo, ese; con el filtro o `dibujo={null}`, ninguno.
    expect(pintar(createElement(EstadoVacio, { dibujo: "sin-cultivos" }, "Nada"))).toMatch(/data-ilustracion="sin-cultivos"/);
    expect(pintar(createElement(EstadoVacio, { motivo: "filtro", accion: "Quitar" }, "Nada"))).not.toMatch(/<svg/);
    expect(pintar(createElement(EstadoVacio, { dibujo: null, accion: "Hacer" }, "Nada"))).not.toMatch(/<svg/);
  });

  it("la ayuda larga solo sale en profundidad, y sin modo sale siempre", () => {
    expect(pintar(createElement(Ayuda, { larga: true, vista: "diario" }, "x"))).toBe("");
    expect(pintar(createElement(Ayuda, { larga: true, vista: "profundo" }, "x"))).toContain("x");
    expect(pintar(createElement(Ayuda, { larga: true }, "x"))).toContain("x");
    expect(pintar(createElement(Ayuda, { vista: "diario" }, "corta"))).toContain("corta");
  });
});

describe("Seccion", () => {
  it("lleva id, título y ayuda; sin acciones el título va solo", () => {
    const html = pintar(
      createElement(Seccion, { id: "token", titulo: "Token", ayuda: createElement(Ayuda, null, "Qué es") }, "contenido"),
    );
    expect(html).toMatch(/^<section id="token"><h2>Token<\/h2><p[^>]*data-ayuda-seccion="true">Qué es<\/p>contenido<\/section>$/);
  });

  it("con acciones, el título y las acciones van juntos, y pasa los data-* a la sección", () => {
    const html = pintar(
      createElement(Seccion, {
        id: "eventos",
        titulo: "Eventos",
        acciones: createElement("a", { href: "/x" }, "Ver todos"),
        "data-seccion": "eventos",
      }),
    );
    expect(html).toMatch(/^<section id="eventos"[^>]*data-seccion="eventos"><div[^>]*><h2>Eventos<\/h2><a href="\/x">Ver todos<\/a><\/div><\/section>$/);
  });

  it("admite otro nivel de título", () => {
    expect(pintar(createElement(Seccion, { titulo: "Panel", nivel: 1 }))).toBe("<section><h1>Panel</h1></section>");
  });
});

describe("insignias", () => {
  it("Chip lleva su texto, su tono en data-tono y los data-* que se le pasen", () => {
    expect(pintar(createElement(Chip, { tono: "peligro", "data-x": "1" }, "sin conexión"))).toMatch(
      /^<span[^>]*data-tono="peligro"[^>]*data-x="1">sin conexión<\/span>$/,
    );
  });

  it("conexión: data-conexion igual que antes y texto además del color", () => {
    // Conectada, con el punto lleno (el `StatusDot` de Bardioc, decorativo); comprobando, hueco; desconectada, sin punto.
    const punto = (variante: string) => `<span (?=[^>]*data-slot="status-dot")(?=[^>]*data-variant="${variante}")[^>]*aria-hidden="true"></span>`;
    expect(pintar(createElement(EstadoConexion, { conexion: "conectada" }))).toMatch(new RegExp(`^<span[^>]*data-conexion="conectada">${punto("filled")}conectada</span>$`));
    expect(pintar(createElement(EstadoConexion, { conexion: "desconectada" }))).toMatch(/^<span[^>]*data-conexion="desconectada">desconectada<\/span>$/);
    expect(pintar(createElement(EstadoConexion, { conexion: "comprobando" }))).toMatch(new RegExp(`data-conexion="comprobando">${punto("hollow")}[^<]+</span>$`));
  });

  it("gravedad de un evento, estado del cultivo y fuera de servicio", () => {
    expect(pintar(createElement(InsigniaGravedad, { gravedad: "aviso" }))).toMatch(/^<span[^>]*>aviso<\/span>$/);
    expect(pintar(createElement(InsigniaGravedad, { gravedad: "info" }))).toMatch(/^<span[^>]*>info<\/span>$/);
    expect(pintar(createElement(InsigniaCultivo, { enCurso: true }))).toMatch(/^<span[^>]*data-estado-cultivo="en-curso"[^>]*>en curso<\/span>$/);
    expect(pintar(createElement(InsigniaCultivo, { enCurso: false }))).toContain(">cerrado<");
    expect(pintar(createElement(InsigniaFueraDeServicio))).toMatch(/^<span[^>]*data-servicio="fuera">Fuera de servicio<\/span>$/);
  });
});

describe("sin formas viejas de dar un resultado", () => {
  const raiz = new URL("../src/app/", import.meta.url);
  const archivos = (dir: URL): URL[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? archivos(new URL(`${e.name}/`, dir)) : /\.tsx$/.test(e.name) ? [new URL(e.name, dir)] : [],
    );
  const fuentes = archivos(raiz).map((u) => ({ ruta: u.pathname, codigo: readFileSync(u, "utf8") }));

  it("ningún «aviso» / «error» elegido según ok, ni «resultado ok|mal»", () => {
    for (const { ruta, codigo } of fuentes) {
      expect(codigo, ruta).not.toMatch(/\?\s*"aviso"\s*:\s*"error"/);
      expect(codigo, ruta).not.toMatch(/resultado (ok|mal)|"ok" : "mal"/);
    }
  });

  it("ningún componente Resultado local en los formularios", () => {
    for (const { ruta, codigo } of fuentes) {
      expect(codigo, ruta).not.toMatch(/function Resultado\b/);
    }
  });
});

describe("base editable (consignas y ajustes)", () => {
  type T = { a: number };
  type V = { a: string };
  const opciones = { valoresDe: (t: T): V => ({ a: String(t.a) }), iguales: (x: V, y: V) => x.a.trim() === y.a.trim() };

  it("empieza con la base y sus valores", () => {
    expect(estadoInicial({ a: 1 }, opciones)).toEqual({ base: { a: 1 }, valores: { a: "1" }, marcaVista: null, actualVisto: '{"a":1}' });
  });

  it("sin nada nuevo devuelve el mismo objeto", () => {
    const e = estadoInicial({ a: 1 }, opciones);
    expect(ponerAlDia(e, { a: 1 }, null, opciones)).toEqual({ estado: e, confirmado: false });
    expect(ponerAlDia(e, { a: 1 }, null, opciones).estado).toBe(e);
  });

  it("lo confirmado por la estación pasa a ser la base, una sola vez por marca", () => {
    const e = { ...estadoInicial({ a: 1 }, opciones), valores: { a: "5" } };
    const r = ponerAlDia(e, { a: 1 }, { marca: 10, ok: true, valor: { a: 5 } }, opciones);
    expect(r.confirmado).toBe(true);
    expect(r.estado).toMatchObject({ base: { a: 5 }, valores: { a: "5" }, marcaVista: 10 });
    const otra = ponerAlDia(r.estado, { a: 1 }, { marca: 10, ok: true, valor: { a: 5 } }, opciones);
    expect(otra.estado).toBe(r.estado);
    expect(otra.confirmado).toBe(false);
  });

  it("un fallo no cambia la base ni lo que se está editando", () => {
    const e = { ...estadoInicial({ a: 1 }, opciones), valores: { a: "7" } };
    const r = ponerAlDia(e, { a: 1 }, { marca: 3, ok: false }, opciones);
    expect(r.confirmado).toBe(false);
    expect(r.estado).toMatchObject({ base: { a: 1 }, valores: { a: "7" }, marcaVista: 3 });
  });

  it("si la estación cambia por otro lado, se pone al día solo si no hay nada a medio editar", () => {
    const limpio = estadoInicial({ a: 1 }, opciones);
    expect(ponerAlDia(limpio, { a: 2 }, null, opciones).estado).toMatchObject({ base: { a: 2 }, valores: { a: "2" } });
    const editando = { ...limpio, valores: { a: "9" } };
    expect(ponerAlDia(editando, { a: 2 }, null, opciones).estado).toMatchObject({
      base: { a: 1 },
      valores: { a: "9" },
      actualVisto: '{"a":2}',
    });
  });
});
