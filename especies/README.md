# Especies compartidas

Cómo cultiva alguien una especie, en un solo archivo: la especie, sus recetas con sus tareas y los
perfiles que usan (de día, de noche, luz, riego y agua). La web no descarga nada de aquí: se baja el
archivo y se trae a mano.

| Archivo | Qué es |
|---|---|
| [`phalaenopsis-de-ejemplo.json`](phalaenopsis-de-ejemplo.json) | Un ejemplo del formato, con una receta que sigue el año. Sus fuentes van dentro; nadie lo ha probado en una caja |
| [`esquema.json`](esquema.json) | El formato, como [JSON Schema](https://json-schema.org/) (borrador 7) |

## Usar una

En la web, **Cultivos → Especies y recetas → Importar especies**, y elige el archivo. Antes de guardar
enseña qué trae y qué pasará con cada cosa: lo nuevo se crea, lo que ya tienes igual no se toca y, si
algo se llama como algo tuyo, eliges entre guardarlo con otro nombre u omitirlo. Nada de lo tuyo se
sustituye. Si algo no vale, no se guarda nada y se dice qué es.

Son valores de otra persona, con otra caja y otra variedad: revísalos antes de fiarte de ellos.

## Proponer la tuya

1. En la ficha de tu especie, **Compartir**. Mira lo que lleva: no van tus cajas, cultivos, inventario,
   red ni fotos, pero los nombres, las notas y las tareas van como los escribiste.
2. Escribe en «Fuentes o notas» de dónde salen los valores: una guía, un artículo, tu experiencia (di
   con qué variedad y en qué caja). Una cifra sin fuente se dice que no la tiene.
3. Descarga el archivo, llámalo como la especie, en minúsculas y con guiones
   (`hierbabuena-de-maceta.json`), y ponlo en esta carpeta.
4. Comprueba que vale, en `web/`: `npx vitest run tests/especie-completa.test.ts`. Valida todo lo que
   haya aquí con el esquema y con el mismo código que lo importa.
5. Abre un PR ([CONTRIBUTING.md](../CONTRIBUTING.md)). Al enviarlo aceptas que se publique con la
   licencia del proyecto: no copies textos de otros, cítalos.

## El formato

`formato` es siempre `setops-especie` y `version`, `1`. Lo demás:

- `fuentes`: texto libre, opcional. La web lo enseña al importar y no lo guarda.
- `especie`: su nombre, su tipo, sus notas (y si pide agua de pocas sales) y sus fases, con el rango ideal y lo que la daña.
- `perfiles`: las consignas de cada perfil propio que usan la especie o sus recetas.
- `recetas`: sus fases, con sus tareas, y cómo se pasa de una a otra.

Una fase dice su perfil de dos maneras: `"perfil": "predefinido:girgola"`, uno de los que trae la web,
o `"perfil": null` y en `perfil_nombre` el de uno que venga en `perfiles`. No puede nombrar uno que
no esté en el archivo. No se admite HTML en ningún texto, y el archivo ocupa 512 KB como mucho.

Los archivos sueltos (`especies.json`, `perfiles.json` y el de cada receta) siguen existiendo y se
importan igual que siempre.
