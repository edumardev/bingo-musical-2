#!/usr/bin/env node
// Genera las temáticas descritas en temas/*.json:
//  1. Busca cada canción en YouTube (yt-dlp, solo metadatos, sin descargar).
//  2. Busca su letra sincronizada en LRCLIB y se queda con la versión cuya
//     duración coincide con la del vídeo, para que los tiempos cuadren.
//  3. Elige un fragmento que no diga el título (ver lib/fragmento.mjs).
//  4. Escribe public/songs-<id>.csv, temas/<id>.lock.json, temas/<id>.informe.md
//     y registra la temática en src/themes.json.
// Las canciones ya resueltas en el .lock.json no se vuelven a buscar; para
// rehacer una, bórrala del lock o cambia su entrada en el JSON.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { aSegundos, elegirFragmento, mmss, palabrasClave } from "./lib/fragmento.mjs";

const RAIZ = new URL("..", import.meta.url).pathname;
const UA = "bingo-musical-generator/1.0";
// Subir este número hace que se regeneren todas las canciones con la lógica nueva.
const VERSION = 2;
const leerJson = (p, defecto) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : defecto);
const escribirJson = (p, datos) => writeFileSync(p, JSON.stringify(datos, null, 2) + "\n");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function entradaCancion(e) {
  const obj = typeof e === "string" ? { cancion: e } : e;
  const [artista, ...resto] = obj.cancion.split(" - ");
  if (!resto.length) throw new Error(`Formato «Artista - Título» esperado: ${obj.cancion}`);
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
  url.searchParams.set("artist_name", artista);
  url.searchParams.set("track_name", titulo);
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

async function resolver(c, duracionFragmento) {
  const letras = await buscarLetras(c.artista, c.titulo);
  const videos = c.video ? infoVideo(c.video) : buscarYoutube(`${c.artista} ${c.titulo} audio`);
  if (!videos.length) return { cancion: c.cancion, error: "no se encontró en YouTube", entrada: c.original };

  // Parejas vídeo/letra ordenadas: duraciones casi iguales (para que los
  // tiempos de la letra cuadren), preferencia por los canales «- Topic»
  // (audio oficial, misma versión que el disco) y sin directos, versiones ni
  // vídeos con letra (mostrarían el título en pantalla).
  const penal = (v) =>
    (/ - topic$/i.test(v.canal) ? 0 : 1.5) + (/live|directo|en vivo|cover|karaoke|remix|demo|lyric|letra|instrumental|8d|sped up|slowed/i.test(v.titulo) ? 5 : 0);
  const opciones = [];
  for (const v of videos) {
    for (const l of letras) {
      const dif = Math.abs(v.duracion - l.duration);
      if (dif <= 2.5 || c.video) opciones.push({ v, l, dif, coste: dif + penal(v) });
    }
  }
  opciones.sort((a, b) => a.coste - b.coste);
  for (const v of [...videos].sort((a, b) => penal(a) - penal(b))) {
    opciones.push({ v, l: null, dif: null, coste: Infinity });
  }

  let elegida = null;
  for (const o of opciones) {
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
    fragmento = { inicio, fin: inicio + duracionFragmento, letra: [] };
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
  } else {
    aviso = letra?.instrumental ? "instrumental: tramo por defecto" : "sin letra sincronizada: tramo por defecto";
  }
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

const csvCampo = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

async function generarTematica(fichero) {
  const ruta = join(RAIZ, "temas", fichero);
  const tema = leerJson(ruta);
  const id = tema.id || fichero.replace(/\.json$/, "");
  const duracion = tema.fragmento || 20;
  const rutaLock = join(RAIZ, "temas", `${id}.lock.json`);
  const lock = leerJson(rutaLock, {});
  const canciones = tema.canciones.map((e) => ({ ...entradaCancion(e), original: JSON.stringify(e) }));
  if (canciones.length < 10) throw new Error(`${id}: hacen falta al menos 10 canciones`);

  const resultado = [];
  let cambios = false;
  for (const c of canciones) {
    const previo = lock[c.cancion];
    if (previo && previo.entrada === c.original && previo.version === VERSION && !previo.error) {
      resultado.push(previo);
      continue;
    }
    console.log(`→ ${c.cancion}`);
    let r;
    try {
      r = await resolver(c, duracion);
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

  const filas = ["ID,NOMBRE,URL"];
  resultado.forEach((r, i) => {
    if (r.error) return;
    const url = `https://www.youtube.com/embed/${r.video}?start=${r.inicio}&end=${r.fin}&autoplay=1`;
    // Mismo formato que las temáticas originales: «TÍTULO - ARTISTA».
    const [artista, ...titulo] = r.cancion.split(" - ");
    const nombre = `${titulo.join(" - ")} - ${artista}`.toUpperCase();
    filas.push([i + 1, csvCampo(nombre), url].join(","));
  });
  writeFileSync(join(RAIZ, "public", `songs-${id}.csv`), filas.join("\n") + "\n");

  const informe = [
    `# Informe de ${tema.name}`,
    "",
    `Fragmentos de ${duracion} s. Revisa sobre todo las filas con aviso.`,
    "",
    "| # | Canción | Vídeo | Tramo | Letra del tramo | Aviso |",
    "|---|---|---|---|---|---|",
    ...resultado.map((r, i) =>
      r.error
        ? `| ${i + 1} | ${r.cancion} | — | — | — | ❌ ${r.error} |`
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
  };
  const i = temas.findIndex((t) => t.id === id);
  if (i >= 0) temas[i] = entrada;
  else temas.push(entrada);
  escribirJson(rutaTemas, temas);

  const errores = resultado.filter((r) => r.error).length;
  const avisos = resultado.filter((r) => r.aviso).length;
  console.log(`${id}: ${resultado.length - errores} canciones, ${avisos} avisos, ${errores} errores`);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, informe + "\n", { flag: "a" });
}

const ficheros = readdirSync(join(RAIZ, "temas")).filter((f) => f.endsWith(".json") && !f.endsWith(".lock.json"));
for (const f of ficheros) await generarTematica(f);
