// «Marcar como vista» en las alertas activas de la estación y del cultivo
// (AlertasActivas, src/app/componentes/alertas.tsx).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Alerta } from "@/lib/alertas";
import { AlertasActivas } from "@/app/componentes/alertas";

const AHORA = 1_800_000_000;
const alerta = (id: number, titulo: string, vista_en: number | null): Alerta => ({
  id,
  estacion_id: 1,
  clave: "",
  regla: "humedad",
  gravedad: "aviso",
  titulo,
  mensaje: "algo",
  desde: AHORA - 3_600,
  estado: "activa",
  activada_en: AHORA - 3_600,
  resuelta_en: null,
  notificada_en: null,
  aviso_pendiente: null,
  aviso_desde: null,
  canales_hechos: null,
  vista_en,
  pospuesta_hasta: null,
  pospuesta_en: null,
  silenciada: 0,
});
const html = (alertas: Alerta[], marcar?: boolean) =>
  renderToStaticMarkup(createElement(AlertasActivas, { alertas, ahora: AHORA * 1000, marcar }));

describe("AlertasActivas: marcar como vista", () => {
  it("con `marcar`, cada alerta nueva lleva su botón y las vistas van juntas en una línea", () => {
    const m = html([alerta(1, "Humedad baja", null), alerta(2, "CO₂ alto", AHORA - 60), alerta(3, "Sin conexión", AHORA - 60)], true);
    expect(m).toContain('data-marcar-vista="1"');
    expect(m).not.toContain('data-marcar-vista="2"');
    expect(m).toContain("Alerta: Humedad baja");
    expect(m).not.toContain("Alerta: CO₂ alto");
    expect(m).toContain('data-alertas-vistas="2"');
    expect(m).toContain("2 vistas, siguen activas");
    expect(m).toContain('href="/actividad/alertas"');
  });

  it("sin `marcar` no hay botones, y sin alertas no se pinta nada", () => {
    expect(html([alerta(1, "Humedad baja", null)])).not.toContain("data-marcar-vista");
    expect(html([], true)).not.toContain("Alertas activas");
  });
});

describe("AlertasActivas: el título, con mayúscula inicial", () => {
  it("la nueva y la vista se enseñan con mayúscula aunque se guarden en minúscula", () => {
    const m = html([alerta(1, "humedad fuera de consigna", null), alerta(2, "toca rellenar el depósito", AHORA - 60)]);
    expect(m).toContain("Alerta: Humedad fuera de consigna");
    expect(m).toContain("Toca rellenar el depósito (desde hace");
    expect(m).not.toContain("humedad fuera de consigna");
  });
});
