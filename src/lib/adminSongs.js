// Convierte los ficheros de una temática en una lista de canciones editable y
// de vuelta en ficheros. Hay dos tipos de temática:
//  - "manual": solo existe public/songs*.csv (Películas, Actual, Antiguo).
//  - "generada": temas/<id>.json + temas/<id>.lock.json; el CSV lo escribe
//    scripts/generar-tematicas.mjs. Aquí se actualizan los tres a la vez para
//    que el generador no deshaga los cambios.
import Papa from "papaparse";
import { construirCsv, lockVigente, nombreCsv, nombreEntrada, urlEmbed, VERSION_GENERADOR } from "../../scripts/lib/formato.mjs";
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
        name: nombreEntrada(entry, tema.tipo), // tal y como sale en el cartón
        cancion, // con qué se busca (y clave en el lock)
        search: "",
        video: ok ? previo.video : (entry.video ?? null),
        start: ok ? previo.inicio : null,
        end: ok ? previo.fin : null,
        status: ok ? "ok" : previo?.error ? "error" : "pending",
        error: previo?.error || null,
        entry,
        lock: ok ? previo : null,
      };
      song.original = { name: song.name, search: "", video: song.video, start: song.start, end: song.end };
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

const sameMedia = (s) => s.original && (s.video || !s.search) && s.video === s.original.video && s.start === s.original.start && s.end === s.original.end;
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

// Texto con el que se identifica y se busca una canción en temas/<id>.json. El
// título del cartón es libre y no lo cambia, salvo que se esté poniendo otra
// canción (título nuevo y vídeo nuevo o sin vídeo).
function claveBusqueda(s) {
  if (!s.video && s.search?.trim()) return s.search.trim();
  const otra = !s.original || (s.name !== s.original.name && (!s.video || s.video !== s.original.video));
  return otra ? s.name.trim() : s.cancion;
}

// Problemas que impiden guardar.
export function validate(kind, songs) {
  const problems = [];
  if (songs.length < 10) problems.push("Hacen falta al menos 10 canciones.");
  const names = new Set();
  const claves = new Set();
  songs.forEach((s, i) => {
    const label = `Canción ${i + 1}`;
    if (!s.name.trim()) problems.push(`${label}: falta el nombre.`);
    const key = s.name.trim().toLowerCase();
    const repetida = key && names.has(key);
    if (repetida) problems.push(`${label}: «${s.name}» está repetida.`);
    names.add(key);
    if (kind === "generated" && key) {
      const clave = claveBusqueda(s);
      if (!repetida && claves.has(clave)) problems.push(`${label}: «${clave}» ya está en la temática con otro título.`);
      claves.add(clave);
    }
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
    const cancion = claveBusqueda(s);
    let entry = s.entry;
    let resolved = s.lock;
    if (isEdited(s)) {
      // Los ajustes de búsqueda (preferir, evitar…) solo valen para la misma canción.
      const previa = typeof s.entry === "object" ? s.entry : {};
      const base = { ...(cancion === s.cancion ? previa : {}), cancion };
      delete base.nombre;
      const nombre = s.name.trim();
      if (nombre.toUpperCase() !== nombreCsv(cancion, tema.tipo)) base.nombre = nombre;

      if (s.lock && sameMedia(s)) {
        // Solo cambia el título: vídeo, tramo y letra siguen igual.
        entry = base;
        resolved = { ...s.lock, entrada: JSON.stringify(entry) };
      } else if (!s.video || s.start === null || s.end === null) {
        // Falta vídeo o tramo: lo completa el generador en GitHub Actions.
        delete base.video;
        delete base.inicio;
        delete base.fin;
        entry = s.video ? { ...base, video: s.video } : base;
        if (Object.keys(entry).length === 1) entry = cancion;
        resolved = null;
      } else {
        entry = { ...base, video: s.video, inicio: s.start, fin: s.end };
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
      filas.push({ id: i + 1, nombre: nombreEntrada(entry, tema.tipo), url: urlEmbed(resolved.video, resolved.inicio, resolved.fin) });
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
