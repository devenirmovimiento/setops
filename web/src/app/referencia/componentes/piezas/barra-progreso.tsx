import { BarraProgreso } from "@/app/componentes/barra-progreso";
import { Ejemplo, Pieza } from "../pieza";

export function CatalogoBarraProgreso() {
  return (
    <Pieza
      id="barra-progreso"
      origen={
        <>
          <code>BarraProgreso</code> (<code>barra-progreso.tsx</code>): cuánto se ha andado de algo con final, con la
          cifra o el estado en palabras al lado (<code>texto</code>) y lo que dice el lector de pantalla
          (<code>textoValor</code>, con <code>role=&quot;progressbar&quot;</code> y sus <code>aria-value*</code>). El
          tono pinta el relleno y el texto: <code>normal</code>, <code>aviso</code> y <code>peligro</code>. En las
          tarjetas de «Mantenimiento» de una estación dice tres estados: lejos (normal, con la cifra), cerca (aviso,
          «pronto», desde el 80 %) y vencido (aviso, llena y «toca ya»); sin recordatorio no hay barra.
        </>
      }
    >
      <div className="ejemplos" data-ejemplo-barras>
        <Ejemplo nombre={<>Lejos: <code>tono=&quot;normal&quot;</code></>}>
          <BarraProgreso porcentaje={4} etiqueta="Filtro HEPA: uso hasta el aviso" />
        </Ejemplo>
        <Ejemplo nombre={<>Cerca: <code>tono=&quot;aviso&quot;</code></>}>
          <BarraProgreso porcentaje={84} etiqueta="Discos: uso hasta el aviso" tono="aviso" texto="84 % · pronto" textoValor="84 %, pronto" />
        </Ejemplo>
        <Ejemplo nombre={<>Vencido: <code>tono=&quot;aviso&quot;</code>, llena</>}>
          <BarraProgreso porcentaje={100} etiqueta="Limpieza: uso hasta el aviso" tono="aviso" texto="toca ya" textoValor="100 %, toca ya" />
        </Ejemplo>
        <Ejemplo nombre={<code>tono=&quot;peligro&quot;</code>}>
          <BarraProgreso porcentaje={62} etiqueta="Ejemplo en tono de peligro" tono="peligro" />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
