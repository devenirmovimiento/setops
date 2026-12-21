"use client";

// Los ejemplos del catálogo que necesitan estado en el navegador: el modal de confirmación
// (con `useConfirmacion()` y con `DialogoConfirmar` a pelo),
// el aviso temporal y la paleta de búsqueda.

import { useState } from "react";
import { AvisoTemporal, RegionAvisos } from "@/app/componentes/aviso-temporal";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { DialogoConfirmar, useConfirmacion } from "@/app/componentes/dialogo-confirmar";
import { DialogoPaleta } from "@/app/componentes/paleta";
import { accionDeEjemplo } from "./acciones";
import { Boton } from "@/app/componentes/boton";
import { BarraAplicar } from "@/app/componentes/barra-aplicar";
import { Campo } from "@/app/componentes/campo";

/** `useConfirmacion()`: el modal dentro de un manejador, y lo que se respondió. */
export function EjemploConfirmacion() {
  const { confirmar, dialogo } = useConfirmacion();
  const [respuesta, setRespuesta] = useState<string | null>(null);
  const preguntar = async (peligro: boolean) => {
    const si = await confirmar(
      peligro
        ? {
            titulo: "¿Cerrar el cultivo «Gírgola de ejemplo»?",
            texto: "Es un ejemplo: no se cierra nada. Un cultivo cerrado no se vuelve a abrir.",
            confirmar: "Sí, cerrar",
            cancelar: "No, volver",
            peligro: true,
          }
        : {
            titulo: "¿Pasar «Gírgola de ejemplo» a la caja 2?",
            texto: "Es un ejemplo: no se mueve nada.",
            confirmar: "Sí, pasar",
          },
    );
    setRespuesta(si ? "Se confirmó." : "Se canceló.");
  };
  return (
    <>
      <div className="fila">
        <Boton type="button" variante="secundario" onClick={() => preguntar(false)} data-ejemplo-confirmar="normal">
          Abrir el modal
        </Boton>
        <Boton type="button" variante="secundario" onClick={() => preguntar(true)} data-ejemplo-confirmar="peligro">
          Abrir el modal de algo que no se deshace
        </Boton>
      </div>
      <p className="meta" role="status" data-ejemplo-respuesta>
        {respuesta}
      </p>
      {dialogo}
    </>
  );
}

/** `DialogoConfirmar` a pelo: quien lo usa lleva su propio estado de abierto. */
export function EjemploDialogoConfirmar() {
  const [abierto, setAbierto] = useState(false);
  const [respuesta, setRespuesta] = useState<string | null>(null);
  const cerrar = (texto: string) => {
    setAbierto(false);
    setRespuesta(texto);
  };
  return (
    <>
      <div className="fila">
        <Boton type="button" variante="secundario" onClick={() => setAbierto(true)} data-ejemplo-dialogo>
          Abrir DialogoConfirmar
        </Boton>
      </div>
      <p className="meta" role="status" data-ejemplo-respuesta-dialogo>
        {respuesta}
      </p>
      {abierto ? (
        <DialogoConfirmar
          titulo="¿Quitar la anotación de ejemplo?"
          confirmar="Sí, quitar"
          peligro
          alConfirmar={() => cerrar("Se confirmó.")}
          alCancelar={() => cerrar("Se canceló.")}
        >
          <p>Es un ejemplo: no se quita nada.</p>
        </DialogoConfirmar>
      ) : null}
    </>
  );
}

/** `BotonConfirmar`: pregunta y envía un formulario (aquí, a una acción que no hace nada). */
export function EjemploBotonConfirmar() {
  return (
    <BotonConfirmar
      accion={accionDeEjemplo}
      campos={{ id: 0 }}
      objeto="la anotación de ejemplo"
      aviso="Es un ejemplo: no se borra nada. Aquí se dice lo que se pierde."
    />
  );
}

/**
 * `BarraAplicar`: cambia la cifra y la barra se activa, cuenta el cambio y se queda pegada abajo
 * mientras se ve el formulario. «Aplicar» no envía nada: es un ejemplo.
 */
export function EjemploBarraAplicar() {
  const BASE = "85";
  const [base, setBase] = useState(BASE);
  const [valor, setValor] = useState(BASE);
  const modificado = valor.trim() !== base;
  const numero = Number(valor.replace(",", "."));
  const errores = modificado && !(Number.isFinite(numero) && numero >= 50 && numero <= 100);
  return (
    <form
      className="formulario-consignas"
      data-ejemplo-barra-aplicar
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setBase(valor.trim());
      }}
    >
      <div className="campos">
        <Campo
          etiqueta="Humedad mínima"
          unidad="%"
          estado={modificado ? "cambiado" : undefined}
          error={errores ? "Entre 50 y 100 %." : undefined}
          ayuda={errores ? undefined : "De 50 a 100 %."}
        >
          <input id="ejemplo-barra-aplicar" name="humedad" inputMode="decimal" autoComplete="off" value={valor} onChange={(e) => setValor(e.target.value)} />
        </Campo>
      </div>
      <BarraAplicar enviando={false} modificado={modificado} cambios={modificado ? 1 : 0} errores={errores} deshacer={() => setValor(base)} />
    </form>
  );
}

/**
 * `AvisoTemporal`: sale al pulsar, se va solo a los 8 segundos y su «Deshacer» no toca nada.
 * Aquí la región va en su sitio (`en-linea`); en la web está fija abajo, en el layout.
 */
export function EjemploAvisoTemporal() {
  const [aviso, setAviso] = useState<{ clave: number; texto: string; error: boolean; deshacer: boolean } | null>(null);
  const [veces, setVeces] = useState(0);
  const mostrar = (texto: string, error: boolean, deshacer: boolean) => {
    setVeces(veces + 1);
    setAviso({ clave: veces + 1, texto, error, deshacer });
  };
  return (
    <>
      <div className="fila">
        <Boton type="button" variante="secundario" onClick={() => mostrar("Tarea borrada.", false, true)} data-ejemplo-aviso="deshacer">
          Borrar algo que se puede recuperar
        </Boton>
        <Boton type="button" variante="secundario" onClick={() => mostrar("Tarea recuperada.", false, false)} data-ejemplo-aviso="normal">
          Un aviso sin botón
        </Boton>
        <Boton
          type="button"
          variante="secundario"
          onClick={() => mostrar("No se ha recuperado. El cultivo está cerrado.", true, false)}
          data-ejemplo-aviso="error"
        >
          Uno de error
        </Boton>
      </div>
      <RegionAvisos enLinea>
        {aviso ? (
          <AvisoTemporal clave={aviso.clave} texto={aviso.texto} error={aviso.error}>
            {aviso.deshacer ? (
              <Boton type="button" variante="secundario" tamano="pequeno" onClick={() => mostrar("Deshecho (es un ejemplo).", false, false)}>
                Deshacer
              </Boton>
            ) : null}
          </AvisoTemporal>
        ) : null}
      </RegionAvisos>
    </>
  );
}

/** `DialogoPaleta`: la paleta de búsqueda, la misma que abre Ctrl+K (busca de verdad). */
export function EjemploPaleta() {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <div className="fila">
        <Boton type="button" variante="secundario" onClick={() => setAbierta(true)} data-ejemplo-paleta>
          Abrir la paleta
        </Boton>
      </div>
      {abierta ? <DialogoPaleta alCerrar={() => setAbierta(false)} /> : null}
    </>
  );
}
