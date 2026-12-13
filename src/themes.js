// Las temáticas están en themes.json. Las nuevas las añade automáticamente
// scripts/generar-tematicas.mjs a partir de los ficheros de temas/.
// Las marcadas como «incompleta» (menos de 10 elementos) aún no se pueden
// jugar ni imprimir, pero sí ver y editar en el área de administración.
import THEMES from "./themes.json";

export { THEMES };
export const PLAYABLE_THEMES = THEMES.filter((t) => !t.incompleta);
export const themeById = (id) => THEMES.find((t) => t.id === id);
