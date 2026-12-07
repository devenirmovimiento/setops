// Tipos de logica.mjs, para importarla desde los tests de la web (web/tests/actualizador.test.ts).

export declare const PATRON_VERSION: RegExp;
export declare const PATRON_COPIA: RegExp;
export declare const TOKEN_MINIMO: number;
export declare const FALLOS_ANTES_DE_BLOQUEAR: number;
export declare const BLOQUEO_MS: number;
export declare const ESPERA_SALUD_MS: number;
export declare const INTERVALO_SALUD_MS: number;
export declare const CUERPO_MAXIMO: number;

export declare function validarVersion(v: unknown): v is string;
export declare function compararVersiones(a: unknown, b: unknown): number | null;
export declare function leerEnv(texto: string): Record<string, string>;
export declare function reescribirEnv(texto: string, cambios: Record<string, string>): string;

export interface ConfigActualizador {
  token: string;
  directorio: string;
  archivoCompose: string;
  servicio: string;
  servicioActualizador: string;
  imagen: string;
  imagenActualizador: string;
  proyecto: string | null;
  urlWeb: string;
  version: string;
  esperaSaludMs: number;
}
export declare function leerConfig(env: Record<string, string | undefined>): ConfigActualizador;

export interface ControlAcceso {
  comprobar(cabecera: string | undefined): "ok" | "no" | "bloqueado";
}
export declare function crearControlAcceso(
  token: string,
  compararSecreto: (a: string, b: string) => boolean,
  ahora: () => number,
): ControlAcceso;

export interface ResultadoDocker {
  codigo: number;
  salida: string;
}
export interface DepsActualizador {
  docker(args: string[]): Promise<ResultadoDocker>;
  leerEnv(): Promise<string>;
  escribirEnv(texto: string): Promise<void>;
  leerEstado(): Promise<Record<string, unknown> | null>;
  guardarEstado(estado: Record<string, unknown>): Promise<void>;
  salud(): Promise<{ ok: boolean; version: string | null } | null>;
  proyectoPropio?(): Promise<string | null>;
  dormir(ms: number): Promise<void>;
  ahora(): number;
  registrar?(mensaje: string): void;
}
export interface Respuesta {
  estado: number;
  cuerpo: Record<string, unknown>;
}
export interface Actualizador {
  readonly enCurso: Promise<unknown> | null;
  estado(): Promise<Record<string, unknown>>;
  actualizar(peticion: unknown): Promise<Respuesta>;
  volver(peticion: unknown): Promise<Respuesta>;
  relevo(): Promise<void>;
}
export declare function crearActualizador(config: ConfigActualizador, deps: DepsActualizador): Actualizador;

export declare function atender(
  actualizador: Actualizador,
  acceso: ControlAcceso,
  peticion: { metodo: string | undefined; ruta: string; autorizacion: string | undefined; cuerpo: string },
): Promise<Respuesta>;
