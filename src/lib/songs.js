import Papa from "papaparse";

// Los CSV guardan las URL de YouTube con "&amp;" (copiadas del código de
// inserción). En el atributo src de React eso llega literal y YouTube no
// reconoce los parámetros del clip, así que lo decodificamos.
const decodeEntities = (text) => text.replace(/&amp;/g, "&");

export async function loadSongs(csvPath) {
  const response = await fetch(csvPath);
  if (!response.ok) {
    throw new Error(`No se pudo cargar ${csvPath} (${response.status})`);
  }
  const text = await response.text();
  const { data } = Papa.parse(text, { header: true, skipEmptyLines: true });
  return data
    .filter((row) => row.ID && row.ID.trim())
    .map((row) => ({
      id: parseInt(row.ID, 10),
      name: row.NOMBRE.trim(),
      url: decodeEntities(row.URL.trim()),
    }))
    .sort((a, b) => a.id - b.id);
}
