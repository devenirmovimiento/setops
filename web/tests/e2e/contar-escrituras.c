// Cuenta las escrituras y las sincronizaciones a disco (fsync, fdatasync) que hace un proceso
// en los archivos de una carpeta. Lo compila y lo carga tests/e2e/medir-escrituras.ts con
// LD_PRELOAD, para no depender de strace ni de permisos de administrador. No forma parte de la web.
//
//   SETOPS_CONTAR_CARPETA    solo cuentan los archivos de esta carpeta
//   SETOPS_CONTAR_ARCHIVO    archivo con las cuentas (CUENTAS enteros de 64 bits, compartido)
//   SETOPS_CONTAR_RETARDO    si existe el archivo que dice, cada sincronización tarda además
//                            los milisegundos que lleva escritos: simula un disco saturado

#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

// Por clase de archivo (0 el WAL, 1 la base, 2 lo demás): sincronizaciones, escrituras y bytes.
#define CUENTAS 9
static _Atomic long long *cuentas = NULL;
static const char *carpeta = NULL;

__attribute__((constructor)) static void empezar(void) {
  carpeta = getenv("SETOPS_CONTAR_CARPETA");
  const char *archivo = getenv("SETOPS_CONTAR_ARCHIVO");
  if (!carpeta || !archivo) return;
  int fd = open(archivo, O_RDWR);
  if (fd < 0) return;
  void *m = mmap(NULL, CUENTAS * sizeof(long long), PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  close(fd);
  if (m != MAP_FAILED) cuentas = m;
}

static int termina(const char *s, const char *fin) {
  size_t a = strlen(s), b = strlen(fin);
  return a >= b && strcmp(s + a - b, fin) == 0;
}

static int clase(int fd) {
  if (!cuentas) return -1;
  char enlace[64], ruta[4096];
  snprintf(enlace, sizeof enlace, "/proc/self/fd/%d", fd);
  ssize_t n = readlink(enlace, ruta, sizeof ruta - 1);
  if (n <= 0) return -1;
  ruta[n] = 0;
  if (strncmp(ruta, carpeta, strlen(carpeta)) != 0) return -1;
  return termina(ruta, "-wal") ? 0 : termina(ruta, ".db") ? 1 : 2;
}

static void escrito(int fd, ssize_t n) {
  int c = n > 0 ? clase(fd) : -1;
  if (c < 0) return;
  atomic_fetch_add(&cuentas[c * 3 + 1], 1);
  atomic_fetch_add(&cuentas[c * 3 + 2], n);
}

static void sincronizado(int fd) {
  int c = clase(fd);
  if (c < 0) return;
  atomic_fetch_add(&cuentas[c * 3], 1);
  const char *retardo = getenv("SETOPS_CONTAR_RETARDO");
  FILE *f = retardo ? fopen(retardo, "r") : NULL;
  if (!f) return;
  long ms = 0;
  if (fscanf(f, "%ld", &ms) != 1) ms = 0;
  fclose(f);
  struct timespec t = {ms / 1000, (ms % 1000) * 1000000L};
  if (ms > 0) nanosleep(&t, NULL);
}

#define REAL(nombre) \
  static __typeof__(&nombre) real = NULL; \
  if (!real) real = (__typeof__(&nombre))dlsym(RTLD_NEXT, #nombre)

int fsync(int fd) { REAL(fsync); sincronizado(fd); return real(fd); }
int fdatasync(int fd) { REAL(fdatasync); sincronizado(fd); return real(fd); }
ssize_t write(int fd, const void *b, size_t n) { REAL(write); ssize_t r = real(fd, b, n); escrito(fd, r); return r; }
ssize_t pwrite(int fd, const void *b, size_t n, off_t o) { REAL(pwrite); ssize_t r = real(fd, b, n, o); escrito(fd, r); return r; }
ssize_t pwrite64(int fd, const void *b, size_t n, off64_t o) { REAL(pwrite64); ssize_t r = real(fd, b, n, o); escrito(fd, r); return r; }
