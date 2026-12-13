// Convierte los ficheros de una temática en una lista de canciones editable y
// de vuelta en ficheros. Hay dos tipos de temática:
//  - "manual": solo existe public/songs*.csv (Películas, Actual, Antiguo).
//  - "generada": temas/<id>.json + temas/<id>.lock.json; el CSV lo escribe
//    scripts/generar-tematicas.mjs. Aquí se actualizan los tres a la vez para
//    que el generador no deshaga los cambios.
import Papa from "papaparse";
import { construirCsv, lockVigente, nombreCsv, urlEmbed, VERSION_GENERADOR } from "../../scripts/lib/formato.mjs";
import { parseEmbedUrl } from "./youtube";

export const themePaths = (theme) => {
  const csv = `public${theme.songs}`;
  return {
    csv,
    json: `temas/${theme.id}.json`,
    lock: `temas/${theme.id}.lock.json`,
  };
};

let nextKey = 0;
const newKey = () => `k${nextKey++}`;

const decodeEntities = (text) => text.replace(/&amp;/g, "&");

export function parseTheme(theme, files) {
  const paths = themePaths(theme);
  const jsonFile = files[paths.json];
  if (jsonFile) {
    const tema = JSON.parse(jsonFile.text);
    const lock = files[paths.lock] ? JSON.parse(files[paths.lock].text) : {};
    const songs = tema.canciones.map((entry) => {
      const cancion = typeof entry === "string" ? entry : entry.cancion;
      const previo = lock[cancion];
      const ok = lockVigente(previo, JSON.stringify(entry));
      const song = {
        key: newKey(),
        name: cancion,
        video: ok ? previo.video : (entry.video ?? null),
        start: ok ? previo.inicio : null,
        end: ok ? previo.fin : null,
        status: ok ? "ok" : previo?.error ? "error" : "pending",
        error: previo?.error || null,
        entry,
        lock: ok ? previo : null,
      };
      song.original = { name: song.name, video: song.video, start: song.start, end: song.end };
      return song;
    });
    return { kind: "generated", tema, songs };
  }

  const csvFile = files[paths.csv];
  if (!csvFile) throw new Error(`No se encuentra ${paths.csv}`);
  const { data } = Papa.parse(csvFile.text, { header: true, skipEmptyLines: true });
  const songs = data
    .filter((row) => row.ID && row.ID.trim())
    .sort((a, b) => parseInt(a.ID, 10) - parseInt(b.ID, 10))
    .map((row) => {
      const url = row.URL.trim();
      const { video, start, end } = parseEmbedUrl(decodeEntities(url));
      const song = { key: newKey(), name: row.NOMBRE.trim(), video, start, end, url, status: "ok" };
      song.original = { name: song.name, video, start, end };
      return song;
    });
  return { kind: "manual", songs };
}

const sameMedia = (s) => s.original && s.video === s.original.video && s.start === s.original.start && s.end === s.original.end;
export const isEdited = (s) => !s.original || s.name !== s.original.name || !sameMedia(s);

// Cambios respecto a lo cargado. `structural` = cambia la lista de canciones,
// y con ella las canciones de cada número de cartón.
export function diff(original, songs) {
  const keys = new Set(songs.map((s) => s.key));
  const removed = original.filter((s) => !keys.has(s.key));
  const added = songs.filter((s) => !s.original);
  const renamed = songs.filter((s) => s.original && s.name !== s.original.name);
  const media = songs.filter((s) => s.original && !sameMedia(s));
  return {
    added,
    removed,
    renamed,
    media,
    structural: added.length > 0 || removed.length > 0,
    any: added.length + removed.length + renamed.length + media.length > 0,
  };
}

// Problemas que impiden guardar.
export function validate(kind, songs) {
  const problems = [];
  if (songs.length < 10) problems.push("Hacen falta al menos 10 canciones.");
  const names = new Set();
  songs.forEach((s, i) => {
    const label = `Canción ${i + 1}`;
    if (!s.name.trim()) problems.push(`${label}: falta el nombre.`);
    if (kind === "generated" && !s.name.includes(" - ")) problems.push(`${label}: escribe el nombre como «Artista - Título».`);
    const key = s.name.trim().toLowerCase();
    if (key && names.has(key)) problems.push(`${label}: «${s.name}» está repetida.`);
    names.add(key);
    // En las temáticas generadas se puede dejar vacío: lo busca el generador.
    if (kind === "manual" && !s.video) problems.push(`${label}: falta el vídeo de YouTube.`);
    if (kind === "manual" && (s.start === null || s.end === null)) problems.push(`${label}: falta el inicio o el fin.`);
    if (s.video && s.start !== null && s.end !== null && s.end <= s.start) {
      problems.push(`${label}: el fin debe ser posterior al inicio.`);
    }
  });
  return problems;
}

// Ficheros a guardar ({ ruta: texto }).
export function serialize(theme, kind, tema, songs) {
  const paths = themePaths(theme);
  if (kind === "manual") {
    const filas = songs.map((s, i) => ({
      id: i + 1,
      nombre: s.name.trim().toUpperCase(),
      url: s.url && sameMedia(s) ? s.url : urlEmbed(s.video, s.start, s.end),
    }));
    return { [paths.csv]: construirCsv(filas) };
  }

  const canciones = [];
  const lock = {};
  const filas = [];
  songs.forEach((s, i) => {
    const cancion = s.name.trim();
    let entry = s.entry;
    let resolved = s.lock;
    if (isEdited(s)) {
      if (!s.video || s.start === null || s.end === null) {
        // Falta vídeo o tramo: lo completa el generador en GitHub Actions.
        entry = s.video ? { cancion, video: s.video } : cancion;
        resolved = null;
      } else {
        const extra = s.entry && typeof s.entry === "object" ? s.entry : {};
        entry = { ...extra, cancion, video: s.video, inicio: s.start, fin: s.end };
        const keepLyrics = s.lock && s.lock.video === s.video && s.lock.inicio === s.start;
        resolved = {
          ...(s.lock || {}),
          cancion,
          video: s.video,
          inicio: s.start,
          fin: s.end,
          letra: keepLyrics ? s.lock.letra : [],
          aviso: "editado a mano",
          entrada: JSON.stringify(entry),
          version: VERSION_GENERADOR,
        };
        delete resolved.error;
      }
    }
    canciones.push(entry);
    if (resolved) {
      lock[cancion] = resolved;
      filas.push({ id: i + 1, nombre: nombreCsv(cancion, tema.tipo), url: urlEmbed(resolved.video, resolved.inicio, resolved.fin) });
    }
  });
  const json = (data) => JSON.stringify(data, null, 2) + "\n";
  return {
    [paths.json]: json({ ...tema, canciones }),
    [paths.lock]: json(lock),
    [paths.csv]: construirCsv(filas),
  };
}

export const previewUrl = (s) =>
  s.url && sameMedia(s) ? decodeEntities(s.url) : s.video && s.start !== null && s.end !== null ? urlEmbed(s.video, s.start, s.end) : null;
