#!/usr/bin/env node
// Genera las temáticas descritas en temas/*.json:
//  1. Busca cada canción en YouTube (yt-dlp, solo metadatos, sin descargar).
//  2. Busca su letra sincronizada en LRCLIB y se queda con la versión cuya
//     duración coincide con la del vídeo, para que los tiempos cuadren.
//  3. Elige un fragmento que no diga el título (ver lib/fragmento.mjs).
//  4. Escribe public/songs-<id>.csv, temas/<id>.lock.json, temas/<id>.informe.md
//     y registra la temática en src/themes.json.
// Las temáticas con "tipo": "frases" (frases célebres) usan en lugar de la
// letra la transcripción del vídeo (subtítulos de YouTube) para encontrar el
// momento en que se dice la frase; ver resolverFrase.
// Las de "tipo": "series" («Serie - Sintonía») buscan la cabecera de la serie,
// prefieren vídeos cortos (solo la cabecera) y suenan desde el principio, sin
// buscar letra; en el cartón sale solo el nombre de la serie.
// Las canciones ya resueltas en el .lock.json no se vuelven a buscar; para
// rehacer una, bórrala del lock o cambia su entrada en el JSON.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aSegundos, elegirFragmento, mmss, palabrasClave } from "./lib/fragmento.mjs";
import { localizarFrase, palabrasJson3 } from "./lib/frases.mjs";
import { VERSION_GENERADOR as VERSION, construirCsv, esSintonia, lockVigente, nombreEntrada, urlEmbed } from "./lib/formato.mjs";

const RAIZ = new URL("..", import.meta.url).pathname;
const UA = "bingo-musical-generator/1.0";
const leerJson = (p, defecto) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : defecto);
const escribirJson = (p, datos) => writeFileSync(p, JSON.stringify(datos, null, 2) + "\n");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// «Artista - Título» da mejores resultados con la letra, pero también vale un
// texto cualquiera: entonces se busca tal cual.
function entradaCancion(e) {
  const obj = typeof e === "string" ? { cancion: e } : e;
  const [artista, ...resto] = obj.cancion.split(" - ");
  if (!resto.length) return { ...obj, artista: "", titulo: obj.cancion.trim() };
  return { ...obj, artista: artista.trim(), titulo: resto.join(" - ").trim() };
}

function buscarYoutube(consulta, n = 8) {
  const salida = execFileSync(
    "yt-dlp",
    ["--flat-playlist", "--dump-json", "--no-warnings", `ytsearch${n}:${consulta}`],
    { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }
  );
  return salida
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((v) => v.id && v.duration)
    .map((v) => ({ id: v.id, titulo: v.title, canal: v.channel || v.uploader || "", duracion: v.duration }));
}

async function buscarLetras(artista, titulo) {
  const url = new URL("https://lrclib.net/api/search");
  if (artista) {
    url.searchParams.set("artist_name", artista);
    url.searchParams.set("track_name", titulo);
  } else {
    url.searchParams.set("q", titulo);
  }
  for (let intento = 0; intento < 3; intento++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA } });
      if (r.ok) return (await r.json()).filter((x) => x.syncedLyrics || x.instrumental);
    } catch {
      // reintento
    }
    await esperar(1500 * (intento + 1));
  }
  return [];
}

function infoVideo(id) {
  try {
    const v = JSON.parse(
      execFileSync("yt-dlp", ["--dump-json", "--skip-download", "--no-warnings", `https://www.youtube.com/watch?v=${id}`], {
        encoding: "utf8",
        maxBuffer: 20 * 1024 * 1024,
      })
    );
    return [{ id, titulo: v.title, canal: v.channel || "", duracion: v.duration }];
  } catch {
    return [{ id, titulo: "", canal: "", duracion: 0 }];
  }
}

// YouTube responde 401/403 en oEmbed cuando el vídeo no se puede insertar en
// otras webs, que es justo lo que necesita el bingo.
async function sePuedeInsertar(id) {
  const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    return r.ok;
  } catch {
    return true; // ante la duda, no descartar
  }
}

// opciones del tema: `busqueda` sustituye a «audio» al final de la consulta de
// YouTube (p. ej. «castellano») y `preferir` es una expresión regular que deben
// cumplir el título o el canal del vídeo (p. ej. para quedarse con el doblaje
// de España); los que no la cumplen solo se usan si no queda otro.
async function resolver(c, duracionFragmento, opcionesTema = {}) {
  // Una entrada «Serie - Sintonía» se trata como cabecera en cualquier tema, y
  // cada canción puede llevar su propio `preferir`.
  const opciones = {
    ...opcionesTema,
    preferir: c.preferir ?? opcionesTema.preferir,
    series: opcionesTema.series || esSintonia(c.cancion),
  };
  const letras = opciones.series ? [] : await buscarLetras(c.artista, c.titulo);
  const consulta = c.busqueda || `${c.artista} ${c.titulo} ${opciones.busqueda || "audio"}`.trim();
  const preferido = opciones.preferir ? new RegExp(opciones.preferir, "i") : null;
  const cumple = (v) => !preferido || preferido.test(`${v.titulo} ${v.canal}`);
  // `evitar` (expresión regular) descarta vídeos por su título: versiones, finales...
  const evitar = c.evitar ? new RegExp(c.evitar, "i") : null;
  const videos = c.video
    ? infoVideo(c.video)
    : buscarYoutube(consulta, preferido ? 15 : 8).filter((v) => !evitar?.test(v.titulo));
  for (const v of videos) console.log(`  ${v.id} ${v.duracion}s ${v.titulo} [${v.canal}]`);
  if (!videos.length) return { cancion: c.cancion, error: "no se encontró en YouTube", entrada: c.original };

  // Parejas vídeo/letra ordenadas: duraciones casi iguales (para que los
  // tiempos de la letra cuadren), preferencia por los canales «- Topic»
  // (audio oficial, misma versión que el disco) y sin directos, versiones ni
  // vídeos con letra (mostrarían el título en pantalla).
  const penal = (v) =>
    (opciones.series ? (v.duracion > 150 ? 8 : 0) : 0) +
    (/ - topic$/i.test(v.canal) ? 0 : 1.5) + (cumple(v) ? 0 : 10) + (/live|directo|en vivo|cover|karaoke|remix|demo|lyric|letra|instrumental|8d|sped up|slowed/i.test(v.titulo) ? 5 : 0);
  const parejas = [];
  for (const v of videos) {
    for (const l of letras) {
      const dif = Math.abs(v.duracion - l.duration);
      if (dif <= 2.5 || c.video) parejas.push({ v, l, dif, coste: dif + penal(v) });
    }
  }
  parejas.sort((a, b) => a.coste - b.coste);
  for (const v of [...videos].sort((a, b) => penal(a) - penal(b))) {
    parejas.push({ v, l: null, dif: null, coste: Infinity });
  }

  let elegida = null;
  for (const o of parejas) {
    if (c.video || (await sePuedeInsertar(o.v.id))) {
      elegida = o;
      break;
    }
  }
  if (!elegida) return { cancion: c.cancion, error: "ningún vídeo permite insertarse en otras webs", entrada: c.original };
  const video = elegida.v;
  const letra = elegida.l;
  const mejor = elegida.l ? elegida : null;

  let fragmento = null;
  let aviso = null;
  if (c.inicio !== undefined) {
    const inicio = aSegundos(c.inicio);
    const fin = c.fin !== undefined ? aSegundos(c.fin) : inicio + duracionFragmento;
    fragmento = { inicio, fin, letra: [] };
    aviso = "inicio fijado a mano";
  } else if (letra?.syncedLyrics) {
    fragmento = elegirFragmento({
      lrc: letra.syncedLyrics,
      duracionCancion: video.duracion,
      claves: palabrasClave(c.titulo, c.artista, c.claves || []),
      titulo: c.titulo,
      duracion: duracionFragmento,
    });
    if (fragmento?.motivo !== "ok") aviso = fragmento ? fragmento.motivo : "no hay tramo sin el título";
  } else if (opciones.series) {
    // La cabecera se reconoce mejor desde el arranque; en vídeos largos
    // (capítulo, canción entera) se avisa para revisarlo.
    const inicio = video.duracion <= 150 ? 0 : Math.round(video.duracion * 0.3);
    fragmento = { inicio, fin: Math.min(inicio + duracionFragmento, video.duracion || Infinity), letra: [] };
    if (video.duracion > 150) aviso = "vídeo largo, puede no ser la cabecera";
  } else {
    aviso = letra?.instrumental ? "instrumental: tramo por defecto" : "sin letra sincronizada: tramo por defecto";
  }
  if (!c.video && !cumple(video)) aviso = [`el vídeo no indica «${opciones.busqueda || opciones.preferir}»`, aviso].filter(Boolean).join("; ");
  if (!fragmento) {
    const inicio = Math.round((video.duracion || 180) * 0.3);
    fragmento = { inicio, fin: inicio + duracionFragmento, letra: [] };
  }

  return {
    cancion: c.cancion,
    video: video.id,
    videoTitulo: video.titulo,
    canal: video.canal,
    duracionVideo: video.duracion,
    desfaseLetra: mejor ? Number(mejor.dif.toFixed(1)) : null,
    inicio: fragmento.inicio,
    fin: fragmento.fin,
    letra: fragmento.letra,
    aviso,
    entrada: c.original,
  };
}


// ---------- Frases célebres ----------

const TMP = mkdtempSync(join(tmpdir(), "frases-"));

// Subtítulos en español del vídeo, como lista de palabras con su segundo.
// Prioriza los subtítulos manuales y, si no hay, los automáticos del idioma
// original (no las traducciones automáticas, que no cuadran con el audio).
function transcripcion(id) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const info = JSON.parse(
    execFileSync("yt-dlp", ["-J", "--skip-download", "--no-warnings", url], { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 })
  );
  const esEspanol = (k) => /^es(-|$)/.test(k);
  const manuales = Object.keys(info.subtitles || {}).filter(esEspanol);
  const automaticos = Object.entries(info.automatic_captions || {})
    .filter(([k, formatos]) => esEspanol(k) && formatos.some((f) => f.ext === "json3" && !/[?&]tlang=/.test(f.url)))
    .map(([k]) => k);
  const claves = [...manuales.map((k) => [k, "--write-subs"]), ...automaticos.map((k) => [k, "--write-auto-subs"])];
  const meta = { titulo: info.title, canal: info.channel || info.uploader || "", duracion: info.duration };
  for (const [clave, opcion] of claves) {
    try {
      execFileSync(
        "yt-dlp",
        ["--skip-download", opcion, "--sub-langs", clave, "--sub-format", "json3", "--no-warnings", "-o", join(TMP, "%(id)s"), url],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
      );
      const fichero = join(TMP, `${id}.${clave}.json3`);
      if (!existsSync(fichero)) continue;
      const lista = palabrasJson3(JSON.parse(readFileSync(fichero, "utf8")));
      if (lista.length) return { ...meta, palabras: lista, subtitulos: `${clave}${opcion === "--write-subs" ? "" : " (automáticos)"}` };
    } catch (e) {
      console.log(`  subtítulos ${clave} de ${id}: ${e.message.split("\n")[0]}`);
    }
  }
  return { ...meta, palabras: [], subtitulos: null };
}

// La entrada «Autor - Frase» se guarda como { artista: autor, titulo: frase }.
// Lo que va entre paréntesis en la frase no se busca en la transcripción.
async function resolverFrase(c, tema) {
  const antes = tema.antes ?? 6;
  const despues = tema.despues ?? 3;
  const frase = (c.texto || c.titulo).replace(/\([^)]*\)/g, " ");
  const base = { cancion: c.cancion, entrada: c.original };

  if (c.video && c.inicio !== undefined) {
    const inicio = aSegundos(c.inicio);
    const fin = c.fin !== undefined ? aSegundos(c.fin) : inicio + antes + despues + 4;
    return { ...base, video: c.video, inicio, fin, letra: [], aviso: "tramo fijado a mano" };
  }

  const ids = c.video ? [c.video] : buscarYoutube(c.busqueda || `${frase} ${c.artista}`, 10).filter((v) => v.duracion <= 1800).map((v) => v.id);
  if (!ids.length) return { ...base, error: "no se encontró en YouTube" };

  const probados = [];
  let mejor = null;
  for (const id of ids.slice(0, 8)) {
    let t;
    try {
      t = transcripcion(id);
    } catch (e) {
      probados.push(`${id}: ${e.message.split("\n")[0].slice(0, 120)}`);
      continue;
    }
    const encontrado = localizarFrase(t.palabras, frase);
    probados.push(`${id}: ${t.subtitulos ? `${Math.round((encontrado?.score || 0) * 100)}%` : "sin subtítulos"}`);
    if (!encontrado || encontrado.score < 0.6) continue;
    // A igualdad de coincidencia, mejor un vídeo corto (el clip del momento).
    const coste = -encontrado.score + (t.duracion > 600 ? 0.05 : 0);
    if (!mejor || coste < mejor.coste) {
      if (c.video || (await sePuedeInsertar(id))) mejor = { id, t, encontrado, coste };
      else probados.push(`${id}: no se puede insertar`);
    }
    if (mejor && mejor.encontrado.score === 1) break;
    await esperar(800);
  }
  console.log(`  ${probados.join(" · ")}`);
  if (!mejor) return { ...base, error: "no se encontró la frase en los subtítulos de ningún vídeo", probados };

  const { id, t, encontrado } = mejor;
  const inicio = c.inicio !== undefined ? aSegundos(c.inicio) : Math.max(0, Math.floor(encontrado.inicio - antes));
  const fin = c.fin !== undefined ? aSegundos(c.fin) : Math.min(t.duracion || Infinity, Math.ceil(encontrado.fin + despues));
  return {
    ...base,
    video: id,
    videoTitulo: t.titulo,
    canal: t.canal,
    duracionVideo: t.duracion,
    subtitulos: t.subtitulos,
    coincidencia: encontrado.score,
    momento: Number(encontrado.inicio.toFixed(1)),
    inicio,
    fin,
    letra: [encontrado.texto],
    aviso: encontrado.score < 1 ? `la transcripción solo coincide en un ${Math.round(encontrado.score * 100)}%` : null,
    probados,
  };
}

async function generarTematica(fichero) {
  const ruta = join(RAIZ, "temas", fichero);
  const tema = leerJson(ruta);
  const id = tema.id || fichero.replace(/\.json$/, "");
  const duracion = tema.fragmento || 20;
  const rutaLock = join(RAIZ, "temas", `${id}.lock.json`);
  const lock = leerJson(rutaLock, {});
  const esFrases = tema.tipo === "frases";
  const canciones = tema.canciones.map((e) => ({ ...entradaCancion(e), original: JSON.stringify(e) }));
  // Una temática de frases se puede ir completando poco a poco: con menos de
  // 10 se genera igual pero queda marcada como incompleta (no se puede jugar).
  if (canciones.length < 10 && !esFrases) throw new Error(`${id}: hacen falta al menos 10 canciones`);

  const resultado = [];
  let cambios = false;
  for (const c of canciones) {
    const previo = lock[c.cancion];
    if (lockVigente(previo, c.original)) {
      resultado.push(previo);
      continue;
    }
    console.log(`→ ${c.cancion}`);
    let r;
    try {
      r = esFrases
        ? await resolverFrase(c, tema)
        : await resolver(c, duracion, { busqueda: tema.busqueda, preferir: tema.preferir, series: tema.tipo === "series" });
    } catch (e) {
      r = { cancion: c.cancion, error: e.message.split("\n")[0], entrada: c.original };
    }
    resultado.push({ ...r, version: VERSION });
    cambios = true;
    await esperar(500);
  }
  const nuevoLock = Object.fromEntries(resultado.map((r) => [r.cancion, r]));
  if (cambios || Object.keys(nuevoLock).length !== Object.keys(lock).length) {
    escribirJson(rutaLock, nuevoLock);
  }

  const filas = resultado
    .map((r, i) => ({ r, id: i + 1, nombre: nombreEntrada(tema.canciones[i], tema.tipo) }))
    .filter(({ r }) => !r.error)
    .map(({ r, id, nombre }) => ({ id, nombre, url: urlEmbed(r.video, r.inicio, r.fin) }));
  writeFileSync(join(RAIZ, "public", `songs-${id}.csv`), construirCsv(filas));

  const validas = filas.length;
  const repetidos = [...new Set(filas.map((f) => f.nombre).filter((n, i, a) => a.indexOf(n) !== i))];
  const informe = [
    `# Informe de ${tema.name}`,
    "",
    esFrases
      ? `Cada fragmento empieza unos segundos antes de la frase y acaba justo después. La columna «Transcripción» es lo que dicen los subtítulos alrededor de la frase. Revisa sobre todo las filas con aviso.${validas < 10 ? `\n\n**Faltan ${10 - validas} frases para poder jugar** (cada cartón lleva 10). Con 20 o más hay cartones de sobra para una partida.` : ""}${repetidos.length ? `\n\n⚠️ En el cartón solo sale quién dice la frase, y estas aparecen más de una vez (no se distinguirían): ${repetidos.join(", ")}. Añade la obra entre paréntesis para diferenciarlas.` : ""}`
      : `Fragmentos de ${duracion} s. Revisa sobre todo las filas con aviso.`,
    "",
    esFrases ? "| # | Frase | Vídeo | Tramo | Transcripción | Aviso |" : "| # | Canción | Vídeo | Tramo | Letra del tramo | Aviso |",
    "|---|---|---|---|---|---|",
    ...resultado.map((r, i) =>
      r.error
        ? `| ${i + 1} | ${r.cancion} | — | — | ${(r.probados || []).join(" · ") || "—"} | ❌ ${r.error} |`
        : `| ${i + 1} | ${r.cancion} | [${(r.videoTitulo || r.video).replace(/\|/g, "/")}](https://www.youtube.com/watch?v=${r.video}&t=${r.inicio}) | ${mmss(r.inicio)}–${mmss(r.fin)} | ${(r.letra || []).join(" / ").replace(/\|/g, "/") || "—"} | ${r.aviso ? "⚠️ " + r.aviso : ""} |`
    ),
    "",
  ].join("\n");
  writeFileSync(join(RAIZ, "temas", `${id}.informe.md`), informe);

  const rutaTemas = join(RAIZ, "src", "themes.json");
  const temas = leerJson(rutaTemas, []);
  const entrada = {
    id,
    name: tema.name,
    emoji: tema.emoji || "🎵",
    songs: `/songs-${id}.csv`,
    ...(tema.cardTemplate ? { cardTemplate: tema.cardTemplate } : {}),
    ...(tema.tipo ? { tipo: tema.tipo } : {}),
    ...(validas < 10 ? { incompleta: true } : {}),
  };
  const i = temas.findIndex((t) => t.id === id);
  if (i >= 0) temas[i] = entrada;
  else temas.push(entrada);
  escribirJson(rutaTemas, temas);

  const errores = resultado.filter((r) => r.error).length;
  const avisos = resultado.filter((r) => r.aviso).length;
  console.log(`${id}: ${resultado.length - errores} ${esFrases ? "frases" : "canciones"}, ${avisos} avisos, ${errores} errores`);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, informe + "\n", { flag: "a" });
}

const ficheros = readdirSync(join(RAIZ, "temas")).filter((f) => f.endsWith(".json") && !f.endsWith(".lock.json"));
for (const f of ficheros) await generarTematica(f);
