// Glosario de la web: la única fuente de los términos que se explican. La ayuda contextual
// (el botón «?» de `AyudaTermino`, src/app/componentes/ayuda-termino.tsx) y la página
// /referencia/ayuda leen de aquí, así que no pueden decir cosas distintas. Un término nuevo se
// añade a `TERMINOS` y se usa con su clave: `tests/glosario.test.ts` comprueba que cada
// `<AyudaTermino clave="…">` del código tiene su entrada.
//
// Textos en el vocabulario de la interfaz (ver «Textos» en web/README.md): estación es lo que
// la web vigila y caja el recinto físico; consigna es lo que se le pide, objetivo su centro.

import { rutaInicio } from "./demo";
import { explicacionTipos, fraseOtrosNombres, fraseSoloEn } from "./tipo-cultivo";

/** Dirección de la guía de problemas, en el repositorio. */
export const URL_PROBLEMAS = "https://github.com/devenirmovimiento/setops/blob/main/docs/problemas.md";

/** Dónde sale un término en la web. */
export interface LugarTermino {
  texto: string;
  href: string;
}

export interface Termino {
  /** Ancla en /referencia/ayuda y clave de `AyudaTermino`. Minúsculas, sin acentos, con guiones. */
  clave: string;
  /** Cómo se escribe en la interfaz. */
  termino: string;
  /** Una o dos frases: lo que despliega el «?». Como mucho 200 caracteres. */
  breve: string;
  /** Lo que añade el glosario: por qué importa, qué hacer con ello. */
  explicacion: string;
  /** Dónde se usa, con su enlace. */
  usos: readonly LugarTermino[];
}

export const TERMINOS = [
  {
    clave: "estacion",
    termino: "Estación y caja",
    breve:
      "La estación es lo que la web vigila: la placa con su nombre, su conexión, sus consignas y su firmware. La caja es el recinto físico en el que va montada.",
    explicacion:
      "Casi siempre son lo mismo visto desde dos lados: se da de alta una estación, y se monta, se abre o se limpia una caja. Cada caja lleva su placa con el firmware de setops, que la regula sola aunque la web esté apagada.",
    usos: [
      { texto: "Estaciones", href: "/estaciones" },
      { texto: "Cómo empezar", href: "/referencia/empezar" },
      { texto: "Construir una estación", href: "/referencia/construir" },
    ],
  },
  {
    clave: "consigna",
    termino: "Consigna",
    breve:
      "Lo que se le pide a la estación: un objetivo con su banda para la humedad y la temperatura, un máximo para el CO₂ y cada cuánto renovar el aire.",
    explicacion:
      "Las consignas viven en la placa: la estación las cumple aunque la web esté apagada. Se cambian a mano en «Consignas» o solas, al cambiar de fase un cultivo con receta que manda en la caja. Desde el firmware 0.32.0 cada una se puede dejar sin regular: la caja la mide, pero no actúa ni avisa por ella.",
    usos: [
      { texto: "Consignas de una estación", href: "/estaciones" },
      { texto: "Panel de inicio, «Cambiar consignas»", href: rutaInicio() },
    ],
  },
  {
    clave: "banda",
    termino: "Banda de consigna",
    breve:
      "El margen alrededor del objetivo. Con objetivo 90 ± 5 %, los atomizadores encienden por debajo de 85 % y apagan al llegar a 95 %.",
    explicacion:
      "La banda evita que un actuador encienda y apague cada pocos segundos. Más estrecha, el clima se parece más al objetivo pero los actuadores trabajan más; más ancha, al revés. En las tarjetas, una medida «en consigna» está dentro de la banda.",
    usos: [
      { texto: "Formulario de consignas", href: "/estaciones" },
      { texto: "Recetas, consignas de cada fase", href: "/recetas" },
    ],
  },
  {
    clave: "rafagas",
    termino: "Ráfagas de niebla",
    breve:
      "Con reposo, los atomizadores nebulizan a golpes: una ráfaga, una pausa sin mirar la humedad y vuelta a decidir.",
    explicacion:
      "Sirven cuando la niebla seguida satura el sensor o se pasa del objetivo. Si el reposo es largo para lo que nebuliza cada ráfaga, la humedad no llega al objetivo. Son de la caja: los perfiles y las recetas no las cambian. Desde el firmware 0.29.0 son ajustes de la caja, iguales de día y de noche (de fábrica, 30 s de ráfaga y 90 s de reposo); en uno anterior van en las consignas. Con el autoajuste de la ráfaga (firmware 0.23.0), la ráfaga es el máximo de cada una y siempre hay reposo: un reposo de 0 cuenta como 60 s.",
    usos: [
      { texto: "Configuración de cada estación, «Ajustes de la instalación» (firmware 0.29.0)", href: "/estaciones" },
      { texto: "Formulario de consignas, grupo Humedad (firmware anterior)", href: "/estaciones" },
    ],
  },
  {
    clave: "autoajuste-rafaga",
    termino: "Autoajuste de la ráfaga",
    breve:
      "La caja calcula cada ráfaga de niebla para llegar a la humedad objetivo sin pasarse, y aprende cuánto sube la humedad por segundo de niebla.",
    explicacion:
      "La niebla tarda en llegar al sensor: con ráfagas fijas, la caja se pasa del objetivo varios puntos después de apagar los atomizadores. Con el autoajuste, cada ráfaga dura lo que falta hasta el objetivo dividido por lo aprendido, entre 2 s y la ráfaga de la caja, que pasa a ser el máximo; después reposa siempre (60 s si el reposo es 0) y los atomizadores paran al llegar al objetivo, no a objetivo + banda. Lo aprendido vive en la placa y se olvida al reiniciarla: lo vuelve a aprender en unas pocas ráfagas. Los tiempos máximos y demás salvaguardas siguen igual.",
    usos: [{ texto: "Configuración de cada estación, «Ajustes de la instalación»", href: "/estaciones" }],
  },
  {
    clave: "renovacion",
    termino: "Renovación del aire",
    breve: "Cada cuánto y durante cuánto enciende el ventilador para cambiar el aire, aunque el CO₂ esté bien.",
    explicacion:
      "Además de la renovación, el ventilador enciende si el CO₂ pasa de su máximo. Renovar seca el aire: si la humedad cae mucho tras cada renovación, alarga el periodo o acorta la duración.",
    usos: [{ texto: "Formulario de consignas, grupo Renovación", href: "/estaciones" }],
  },
  {
    clave: "maximo-que-ventila",
    termino: "Máximo de humedad y de temperatura",
    breve:
      "Un tope aparte del objetivo: si la medida lo pasa, la extracción enciende hasta que baja una banda. Sin él, la caja solo sube la humedad y la temperatura.",
    explicacion:
      "Mientras ventila por humedad no nebuliza, y mientras ventila por calor no calienta; por eso el máximo va siempre por encima de objetivo + banda (2 puntos de humedad o 1 °C, como poco). Solo sirve si el aire de fuera es más seco o más fresco que el de la caja: si tras varios ciclos la medida no baja, la caja deja de insistir media hora y avisa. Desde el firmware 0.33.0.",
    usos: [
      { texto: "Formulario de consignas, grupos Humedad y Temperatura", href: "/estaciones" },
      { texto: "Perfiles de consignas, de día y de noche", href: "/perfiles" },
    ],
  },
  {
    clave: "vpd",
    termino: "VPD",
    breve:
      "Déficit de presión de vapor, en kPa: cuánto le falta al aire para saturarse. Cuanto más bajo, menos seca el aire lo que hay en la caja.",
    explicacion:
      "Junta temperatura y humedad en un solo número, que es lo que nota el cultivo: con la misma humedad, el aire más caliente seca más. La web lo calcula a partir de lo que mide el SHT45. Una estación con firmware 0.47.0 o posterior puede regular la humedad por él («Regular por VPD», en sus consignas y en los perfiles): cada poco traduce el VPD pedido a una humedad relativa con la temperatura de ese momento, dentro de los rangos de siempre. Es el VPD del aire: la hoja suele estar a otra temperatura, y su VPD es otro. Por debajo de unos 0,3 kPa no es fiable, porque cerca de la saturación el error del sensor de humedad lo mueve mucho.",
    usos: [
      { texto: "Diagnóstico de cada estación", href: "/estaciones" },
      { texto: "Explorador de gráficas", href: "/graficas" },
    ],
  },
  {
    clave: "vpd-plantas",
    termino: "VPD para plantas",
    breve:
      "Qué VPD pedirle al aire según la etapa de la planta: bajo al enraizar y germinar, y más alto cuando ya hay hojas y raíz que muevan el agua.",
    explicacion:
      "La planta bebe porque el aire tira del agua de sus hojas. Con el VPD muy bajo apenas transpira, crece blanda y las hojas mojadas enferman; con el VPD muy alto cierra los estomas y se marchita aunque la tierra esté húmeda. Como orientación: por debajo de 0,8 kPa en esquejes, germinación y plantel; de 0,8 a 1,2 en vegetativo; de 1,2 a 1,6 en floración y fruto. Se ajusta con la humedad y la temperatura de las consignas: la estación no regula por VPD. En setas la referencia es otra: casi saturado.",
    usos: [
      { texto: "Diagnóstico de cada estación", href: "/estaciones" },
      { texto: "Explorador de gráficas", href: "/graficas" },
      { texto: "Perfiles de consignas de plantas", href: "/perfiles" },
    ],
  },
  {
    clave: "punto-de-rocio",
    termino: "Punto de rocío",
    breve:
      "La temperatura a la que el aire de la caja empezaría a condensar. Si queda a menos de 1 °C de la de dentro, se condensa agua en las paredes.",
    explicacion:
      "Lo calcula la web con la temperatura y la humedad. Cuando el punto de rocío se acerca a la temperatura, el aire está casi saturado: aparecen gotas en las paredes y en el sensor, que puede marcar 100 %.",
    usos: [{ texto: "Diagnóstico de cada estación", href: "/estaciones" }],
  },
  {
    clave: "segundo-sensor",
    termino: "Segundo sensor de clima",
    breve:
      "Otro sensor de temperatura y humedad, opcional. Dentro de la caja delata al principal si miente y, si no coinciden, frena la niebla y el calor; fuera, evita ventilar cuando el aire de fuera no ayuda.",
    explicacion:
      "Un sensor de humedad no avisa cuando empieza a mentir: sigue dando cifras verosímiles. Por encima del 80 % se desvía con las horas (la hoja de datos del SHT45 admite hasta +3 % tras 60 h seguidas): lee de más, y la caja cree que hay más humedad de la que hay. Con dos sensores juntos eso se ve. La web avisa si se separan más de lo que admite la exactitud de los dos modelos sumada (SHT45 ±2, SHT31 ±2,5 y BME280 ±3 puntos de humedad; con los dos por encima del 80 % se suman los 3 puntos de ese desvío) durante casi toda la última media hora y siempre hacia el mismo lado: un momento de diferencia al nebulizar no cuenta. En temperatura, la exactitud de los dos (0,2, 0,3 y 1 °C) más medio grado por no estar en el mismo punto. El aviso dice que no coinciden, no cuál de los dos miente: eso lo dice la prueba de la sal, que conviene hacer cada seis meses también en las cajas con un solo sensor («Mantenimiento»). Desde el firmware 0.50.0 la caja, además, frena: si la humedad (o la temperatura) de los dos lleva diez minutos seguidos sin coincidir, los atomizadores (o el calentador) solo encienden si el principal lo pide como siempre y el segundo también está por debajo del objetivo, y se apagan en cuanto cualquiera de los dos da por alcanzado su punto de apagado («sensores en desacuerdo»). Cada variable va por separado, el segundo nunca enciende nada ni sustituye al principal, y la ventilación, el frío, el deshumidificador, el CO₂ y el riego siguen decidiendo solo con el principal. En esas cajas la alerta es grave y dice las dos lecturas y qué se está frenando; el modo manual y la prueba de salidas no se frenan, porque los pide una persona. Puesto fuera de la caja (a la sombra y lejos del aire que sale de ella) hace otra cosa: antes de ventilar porque la humedad o la temperatura pasan de su máximo, la caja mira si el aire de fuera es más seco o más fresco. La humedad se compara en gramos de agua por metro cúbico (humedad absoluta), no en tanto por ciento: un aire a 30 °C y 55 % lleva más agua que uno a 22 °C y 80 %, y meterlo mojaría más. Si no ayuda, no ventila por ese máximo y lo dice («el aire de fuera no ayuda»); con deshumidificador o aparato de frío, pasa directamente a él. La renovación del aire y la ventilación por CO₂ siguen igual, y con ese sensor caído la caja ventila a ciegas como siempre.",
    usos: [
      { texto: "Panel de cada estación, «Ahora» e «Histórico»", href: "/estaciones" },
      { texto: "Placa y composición, «Modelo de los sensores»", href: "/placas" },
    ],
  },
  {
    clave: "tiempo-maximo",
    termino: "Tiempo máximo",
    breve:
      "Lo más que puede estar encendido seguido un actuador que calienta o moja. Al llegar, la estación lo apaga aunque la consigna no se cumpla.",
    explicacion:
      "Es una salvaguarda de la placa, no de la web. Si un actuador llega a su tiempo máximo una y otra vez, algo falla: depósito vacío, atomizador sucio o caja abierta. Ver «Los atomizadores llegan a tiempo máximo» en la guía de problemas.",
    usos: [{ texto: "Formulario de consignas, salvaguardas", href: "/estaciones" }],
  },
  {
    clave: "sin-efecto",
    termino: "Actuador sin efecto",
    breve: "Un actuador lleva un rato encendido y la medida que debería mover no se mueve. La estación lo apaga y avisa.",
    explicacion:
      "Suele ser un atomizador sin agua o con el disco gastado, un ventilador parado o un calentador desconectado. Se comprueba con la prueba de salidas de la estación.",
    usos: [{ texto: "Avisos de cada estación", href: "/estaciones" }],
  },
  {
    clave: "pausa",
    termino: "Pausa de mantenimiento",
    breve:
      "Apaga atomizadores, ventilador y calentador unos minutos (10, 20 o 30) para abrir la caja, y después vuelve a regular sola.",
    explicacion:
      "Es para cosechar o limpiar sin que nebulice con la tapa abierta. Termina sola aunque cierres la página. Para dejar una caja parada días, usa «Fuera de servicio».",
    usos: [
      { texto: "Panel de una estación, «Pausar la caja»", href: "/estaciones" },
      { texto: "Acciones rápidas, «Pausar la caja»", href: "/rapido" },
    ],
  },
  {
    clave: "fuera-de-servicio",
    termino: "Fuera de servicio",
    breve:
      "La caja deja de regular hasta que la reactives, también tras un reinicio. Los sensores siguen midiendo. A diferencia de la pausa, no termina sola.",
    explicacion:
      "Para una caja montada que no usas. Mientras está fuera de servicio no saltan alertas de clima ni de actuadores; las de conexión, fallo de sensor y reinicio, sí. La prueba de salidas sigue disponible, para comprobar el cableado.",
    usos: [{ texto: "Panel de una estación, «Servicio»", href: "/estaciones" }],
  },
  {
    clave: "modo-manual",
    termino: "Modo manual",
    breve:
      "Encender o apagar a mano los atomizadores, el ventilador o el calentador. Encendido a mano no se apaga solo por tiempo: hay que volverlo a «Auto».",
    explicacion:
      "Solo lo paran el SHT45 caído (atomizadores y calentador), el depósito sin agua (atomizadores) y la pausa de mantenimiento. Vive en la memoria de la placa: un reinicio, un corte de luz o una actualización lo devuelven todo a automático. Pide la contraseña de actualización.",
    usos: [{ texto: "Panel de una estación: toca una salida en «Ahora» o en «Placa y composición»", href: "/estaciones" }],
  },
  {
    clave: "luces-a-mano",
    termino: "Luces a mano",
    breve: "Encender o apagar cualquier luz el tiempo que elijas, para revisar el cultivo o fotografiarlo. Después vuelve sola a su horario.",
    explicacion:
      "Vale a cualquier hora, también con la caja en pausa o fuera de servicio, y 20 h como mucho. La temperatura alta la apaga igual, y a una luz que calienta, también el SHT45 caído. Un reinicio de la placa la devuelve a su horario. Pide la contraseña de actualización y el firmware 0.46.0.",
    usos: [{ texto: "Panel de una estación, «Ahora», «Luces a mano»", href: "/estaciones" }],
  },
  {
    clave: "autocalibracion-co2",
    termino: "Autocalibración del CO₂",
    breve:
      "El sensor de CO₂ se corrige solo suponiendo que alguna vez a la semana respira aire de fuera (unos 420 ppm). En una caja cerrada no pasa: déjala apagada.",
    explicacion:
      "Con la autocalibración apagada, calibra el sensor a mano: saca la caja o abre la tapa unos minutos al aire libre y usa «Calibrar el sensor de CO₂» en la configuración de la estación. La altitud de la caja también corrige la lectura: ponla antes.",
    usos: [{ texto: "Configuración de una estación, «Ajustes de la instalación»", href: "/estaciones" }],
  },
  {
    clave: "altitud",
    termino: "Altitud",
    breve: "Los metros sobre el nivel del mar a los que está la caja. El sensor de CO₂ la usa para corregir su lectura.",
    explicacion:
      "A más altitud el aire pesa menos y el sensor de CO₂ marcaría de menos si no la sabe. Se pone una vez, al instalar la caja, en «Ajustes de la instalación».",
    usos: [{ texto: "Configuración de una estación, «Ajustes de la instalación»", href: "/estaciones" }],
  },
  {
    clave: "fase",
    termino: "Fase",
    breve: "Cada etapa de un cultivo (incubación y fructificación en setas; germinación, vegetativo y cortes en plantas), con sus propias consignas y su duración.",
    explicacion:
      "Las fases salen de la receta del cultivo. Cada una tiene además una clase (arranque, crecimiento, producción, reposo o final), que decide su columna en el tablero. Un cambio de fase se programa para una fecha o espera una condición; al aplicarse, cambia las consignas de la caja si el cultivo manda en ella. Sin receta, las fases se anotan a mano.",
    usos: [
      { texto: "Flujo de fases", href: "/flujo" },
      { texto: "Página de cada cultivo, «Cambios de fase»", href: "/cultivos" },
    ],
  },
  {
    clave: "receta",
    termino: "Receta",
    breve: "La lista de fases de un cultivo con las consignas y la duración de cada una. Al empezar un cultivo con receta, sus cambios de fase se programan solos.",
    explicacion:
      "Hay recetas predefinidas para cada especie y se pueden crear propias, con ramas y vueltas atrás. Cambiar una receta no cambia los cultivos que ya la usan: sus cambios de fase ya están programados.",
    usos: [{ texto: "Especies y recetas", href: "/recetas" }],
  },
  {
    clave: "manda",
    termino: "Manda en la caja",
    breve:
      "Con varios cultivos en la misma caja, solo uno pone las consignas: el que manda. Los cambios de fase de los demás solo se anotan.",
    explicacion:
      "Al empezar el primer cultivo de una caja, ese manda. Si se cierra o se traslada, pasa a mandar el más antiguo de los que quedan. Al trasladar un cultivo puedes elegir que mande en la caja nueva y llevarse sus consignas.",
    usos: [
      { texto: "Panel de inicio", href: rutaInicio() },
      { texto: "Página de cada cultivo, «Caja»", href: "/cultivos" },
    ],
  },
  {
    clave: "tipo-cultivo",
    termino: "Tipo de cultivo",
    breve: "Qué clase de cultivo es: seta, planta, brotes o propagación. De él salen las palabras que usa la web y lo que enseña de cada cultivo.",
    // Los nombres, el vocabulario y los módulos de cada tipo salen de src/lib/tipo-cultivo.ts.
    explicacion: explicacionTipos(),
    usos: [
      { texto: "Al empezar un cultivo", href: "/cultivos/nuevo" },
      { texto: "Ajustes de cada cultivo, «Editar»", href: "/cultivos" },
    ],
  },
  {
    clave: "oleada",
    termino: "Oleada",
    breve: "Cada tanda de setas que da un mismo bloque de sustrato. Tras cosechar una, el micelio descansa y puede dar otra.",
    explicacion: `Las cosechas se anotan con su número de oleada. Así se ve cuánto da cada una (la primera suele ser la mayor) y cuántos días pasan entre ellas. ${fraseOtrosNombres("tanda")}`,
    usos: [
      { texto: "Diario de cada cultivo, al anotar una cosecha", href: "/cultivos" },
      { texto: "Rendimiento", href: "/rendimiento" },
    ],
  },
  {
    clave: "eficiencia-biologica",
    termino: "Eficiencia biológica",
    breve: "Gramos de setas cosechados por cada 100 g de sustrato. Necesita el peso del sustrato del cultivo.",
    explicacion: `Sirve para comparar cultivos de distinto tamaño. Se calcula con el peso del sustrato tal como lo apuntas al empezar el cultivo; si no lo apuntas, no sale. ${fraseSoloEn("eficiencia")}`,
    usos: [
      { texto: "Panel de inicio y página de cada cultivo", href: rutaInicio() },
      { texto: "Rendimiento", href: "/rendimiento" },
    ],
  },
  {
    clave: "actividad-micelio",
    termino: "Actividad del micelio",
    breve: "Cuánto CO₂ suelta el cultivo, estimado en los ratos en que el ventilador está parado. Más CO₂, micelio más activo.",
    explicacion: `Es una estimación: se calcula cada hora con los tramos de lecturas guardadas en los que la caja está cerrada y sin ventilar. Si el ventilador enciende muy a menudo, no hay tramos útiles. ${fraseSoloEn("micelio")}`,
    usos: [{ texto: "Página de cada cultivo, «Clima del cultivo»", href: "/cultivos" }],
  },
  {
    clave: "ciclo-dia-noche",
    termino: "Ciclo día y noche",
    breve: "Una segunda tanda de consignas para la noche. La estación pasa de una a otra a las horas elegidas.",
    explicacion:
      "Desde el firmware 0.27.0 el horario lo lleva la placa y cambia de tramo aunque la web esté parada. Con un firmware anterior vive en la web: si la web está parada, la estación se queda con las consignas del último tramo hasta que vuelva.",
    usos: [{ texto: "Formulario de consignas", href: "/estaciones" }],
  },
  {
    clave: "aclimatacion",
    termino: "Aclimatación",
    breve: "Pasar de un perfil a otro, o a otras consignas, poco a poco, por pasos, en varios días: la humedad, la temperatura, el CO₂ máximo y el brillo de las luces.",
    explicacion:
      "Se pide en una fase de receta («Aclimatar en N días») o con «Aplicar poco a poco», al programar un perfil a mano o al cambiar las consignas de una estación que no alterna día y noche. Hay un paso al día, o cada pocas horas si se elige. Los horarios, el riego y lo que es sí o no cambian al empezar. Los pasos los pone la web: si está parada, la caja sigue regulando, segura, con el último paso que recibió, y al volver se pone directamente el que toque ese día. Un cambio a mano se respeta hasta el paso siguiente. Desde la estación se puede saltar al final o parar.",
    usos: [
      { texto: "Página de cada cultivo, «Fases»", href: "/cultivos" },
      { texto: "Fases de una receta", href: "/recetas" },
      { texto: "Formulario de consignas de una estación", href: "/estaciones" },
    ],
  },
  {
    clave: "fotoperiodo",
    termino: "Fotoperiodo",
    breve: "Las horas de luz al día. En plantas decide cuánto crecen y, en muchas especies, cuándo florecen.",
    explicacion:
      "Se pone en el horario de luz de la caja (hora de encendido y horas al día) o en un perfil, y lo lleva la placa aunque la web esté apagada. Como orientación, de 14 a 18 horas en vegetativo y en brotes ya destapados; las especies de día corto necesitan unas 12 para florecer. Más horas no arreglan una luz floja o lejana. En setas basta la luz difusa de la habitación. El horario de luz es aparte del ciclo día y noche, que cambia las consignas.",
    usos: [
      { texto: "Perfiles de consignas, «Luz»", href: "/perfiles" },
      { texto: "Configuración de una estación con luz", href: "/estaciones" },
    ],
  },
  {
    clave: "dli",
    termino: "Luz diaria (DLI)",
    breve: "La luz útil para la planta que recibe en todo el día, en mol·m⁻²·día⁻¹. Junta la intensidad y las horas: la web la estima, no la mide.",
    explicacion:
      "El PPFD es la luz que llega en cada momento (µmol·m⁻²·s⁻¹) y la DLI, su suma del día: 200 µmol·m⁻²·s⁻¹ durante 12 horas dan 8,64 mol. La web la estima con los lux del sensor, si dices a cuánto equivalen con esa lámpara, o con las horas encendida y su brillo, si dices el PPFD que da al 100 %. Los lux miden la luz como la ve el ojo y no como la usa la planta: con luces rojas o azules engañan, y solo vale lo medido con un medidor PAR. Un día con huecos se marca como incompleto. Solo informa: no cambia el horario de la luz.",
    usos: [{ texto: "Placa y composición de una estación, «Luz que da cada lámpara»", href: "/estaciones" }],
  },
  {
    clave: "endurecimiento",
    termino: "Endurecimiento",
    breve: "Acostumbrar poco a poco los esquejes o el plantel al aire de fuera antes de trasplantarlos: menos humedad, más aire y más fresco.",
    explicacion:
      "Una planta recién enraizada en aire húmedo tiene hojas tiernas que pierden agua deprisa: si sale de golpe, se marchita. Se hace en una o dos semanas, abriendo la cúpula un poco más cada día o con una fase propia en la receta que baja la humedad y sube la renovación. Las recetas de esquejes y de plantel ya la traen.",
    usos: [
      { texto: "Especies y recetas", href: "/recetas" },
      { texto: "Perfiles de plantel y esquejes", href: "/perfiles" },
    ],
  },
] as const satisfies readonly Termino[];

export type ClaveGlosario = (typeof TERMINOS)[number]["clave"];

/** El término de una clave. */
export function terminoDe(clave: ClaveGlosario): Termino {
  return TERMINOS.find((t) => t.clave === clave)!;
}

/** Enlace a un término en el glosario. */
export function enlaceGlosario(clave: ClaveGlosario): string {
  return `/referencia/ayuda#${clave}`;
}

/** Una tarea frecuente, paso a paso. */
export interface ComoSeHace {
  id: string;
  titulo: string;
  pasos: readonly string[];
  /** A dónde ir para hacerlo. */
  enlace: LugarTermino;
}

export const COMO_SE_HACE: readonly ComoSeHace[] = [
  {
    id: "empezar-un-cultivo",
    titulo: "Empezar un cultivo",
    pasos: [
      "Pulsa «Empezar un cultivo» en Cultivos (o en el panel de inicio).",
      "Elige la especie, la receta y la caja con plazas libres; el asistente avisa si las consignas de la receta no casan con las de la caja.",
      "Apunta en qué crece (el sustrato o el medio de cultivo) y su peso, que en setas hace falta para la eficiencia biológica, y revisa el resumen antes de crearlo.",
    ],
    enlace: { texto: "Empezar un cultivo", href: "/cultivos/nuevo" },
  },
  {
    id: "trasladar-un-cultivo",
    titulo: "Trasladar un cultivo a otra caja",
    pasos: [
      "En el panel de inicio, arrástralo a otra caja con sitio; o abre el cultivo y, en «Ajustes», usa la sección «Caja y traslado».",
      "Elige si debe mandar en la caja nueva: si manda, se lleva sus consignas.",
      "El cultivo conserva su diario, sus cosechas y el clima que vivió en cada caja.",
    ],
    enlace: { texto: "Panel de inicio", href: rutaInicio() },
  },
  {
    id: "cambiar-de-fase",
    titulo: "Cambiar de fase",
    pasos: [
      "Con receta, los cambios se programan solos. Para adelantar uno, abre el cultivo, pestaña «Fases», y aplícalo o programa otro.",
      "En el flujo de fases, cada tarjeta ofrece las salidas a mano de la fase en la que está.",
      "Si el cultivo no manda en su caja, el cambio solo se anota: las consignas no cambian.",
    ],
    enlace: { texto: "Flujo de fases", href: "/flujo" },
  },
  {
    id: "actualizar-el-firmware",
    titulo: "Actualizar el firmware de una estación",
    pasos: [
      "Abre la estación, pestaña «Mantenimiento»: sección «Firmware».",
      "Si la web tiene una carpeta de firmware configurada, sale el botón para actualizar con un clic; si no, sube el archivo .bin a mano.",
      "La estación se reinicia y vuelve sola con sus consignas. Mira en «Registro» que el arranque fue bien.",
    ],
    enlace: { texto: "Estaciones", href: "/estaciones" },
  },
  {
    id: "probar-las-salidas",
    titulo: "Probar las salidas",
    pasos: [
      "Abre la estación y toca el nombre de la salida, en «Ahora» o en la tabla «Salidas» de «Placa y composición»: se despliega su menú, con «Encender 5 s» y «Parpadear 3 veces».",
      "Elige un actuador y escribe la contraseña de actualización: se enciende unos segundos (5 como mucho los que calientan o mojan), uno cada vez.",
      "Sirve también con la caja fuera de servicio, para comprobar el cableado; no en pausa.",
    ],
    enlace: { texto: "Estaciones", href: "/estaciones" },
  },
];
