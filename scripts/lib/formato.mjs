// Formato de los ficheros de canciones, compartido entre el generador
// (scripts/generar-tematicas.mjs) y el área de administración de la web.

// Subir este número hace que el generador rehaga todas las canciones con la
// lógica nueva.
export const VERSION_GENERADOR = 2;

export const urlEmbed = (video, inicio, fin) =>
  `https://www.youtube.com/embed/${video}?start=${Math.floor(inicio)}&end=${Math.ceil(fin)}&autoplay=1`;

// «Artista - Título» → «TÍTULO - ARTISTA», el formato de las temáticas originales.
// En las temáticas de frases («Autor (Obra) - Frase») el cartón no puede
// mostrar la frase: sale solo quién la dice, «AUTOR - OBRA».
// En las de series, y en cualquier entrada «Serie - Sintonía», el cartón muestra
// solo la serie.
export const esSintonia = (cancion) => / - sintonía$/i.test(cancion.trim());

export function nombreCsv(cancion, tipo) {
  const [artista, ...titulo] = cancion.split(" - ");
  if (tipo === "series" || esSintonia(cancion)) return artista.trim().toUpperCase();
  if (tipo === "frases") {
    const [, autor, obra] = artista.trim().match(/^(.*?)\s*(?:\(([^)]*)\))?$/);
    return (obra ? `${autor} - ${obra}` : autor).toUpperCase();
  }
  if (!titulo.length) return cancion.trim().toUpperCase();
  return `${titulo.join(" - ")} - ${artista}`.toUpperCase();
}

// Lo que sale en el cartón para una entrada del JSON: su `nombre` si se ha
// escrito a mano (texto libre) o, si no, el que se deduce de `cancion`.
export const nombreEntrada = (entrada, tipo) =>
  entrada?.nombre?.trim().toUpperCase() || nombreCsv(typeof entrada === "string" ? entrada : entrada.cancion, tipo);

export const csvCampo = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

// filas: [{ id, nombre, url }]
export const construirCsv = (filas) =>
  ["ID,NOMBRE,URL", ...filas.map((f) => [f.id, csvCampo(f.nombre), f.url].join(","))].join("\n") + "\n";

// ¿Sirve la entrada del .lock.json tal cual para esta canción del JSON?
export const lockVigente = (previo, entrada) =>
  Boolean(previo && previo.entrada === entrada && previo.version === VERSION_GENERADOR && !previo.error);
