// Las temáticas están en themes.json. Las nuevas las añade automáticamente
// scripts/generar-tematicas.mjs a partir de los ficheros de temas/.
import THEMES from "./themes.json";

export { THEMES };
export const themeById = (id) => THEMES.find((t) => t.id === id);
