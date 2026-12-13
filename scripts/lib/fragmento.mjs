// Elige el fragmento de una canción a partir de su letra sincronizada (LRC):
// un tramo de `duracion` segundos que no diga el título ni otras palabras que
// delaten la canción y que sea lo más reconocible posible (frases que se
// repiten, normalmente el estribillo).

const STOPWORDS = new Set(
  `a al and are be de del el en es for i im in is it la las le lo los me mi my
  no o of oh on or que se si so su te the to tu un una uno y yo you your with
  ya ay yeah baby nos por con sin mas pa para`.split(/\s+/)
);

export function normalizar(texto) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function palabrasClave(titulo, artista, extra = []) {
  // Se quita lo que no es parte del título real («feat.», «Remastered»…), pero
  // no el resto de paréntesis: en «Blue (Da Ba Dee)» lo de dentro delata.
  const limpio = titulo
    .replace(/[([][^)\]]*(feat|ft\.|remaster|version|versión|remix|edit|live|directo|mono|stereo)[^)\]]*[)\]]/gi, "")
    .replace(/\b(feat|ft)\..*$/gi, "");
  const palabras = normalizar(`${limpio} ${artista}`)
    .split(" ")
    .filter((p) => p.length >= 3 && !STOPWORDS.has(p));
  return [...new Set([...palabras, ...extra.map(normalizar)])];
}

export function parsearLrc(lrc) {
  const lineas = [];
  for (const fila of lrc.split("\n")) {
    const marcas = [...fila.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const texto = fila.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of marcas) {
      lineas.push({ t: parseInt(m[1], 10) * 60 + parseFloat(m[2]), texto });
    }
  }
  return lineas.sort((a, b) => a.t - b.t);
}

const contiene = (texto, clave) =>
  new RegExp(`(^| )${clave.replace(/ /g, " ")}( |$)`).test(texto);

// Devuelve { inicio, fin, letra, motivo } o null si no hay letra útil.
export function elegirFragmento({ lrc, duracionCancion, claves, duracion = 20, titulo }) {
  const lineas = parsearLrc(lrc);
  if (lineas.filter((l) => l.texto).length < 4) return null;

  const repeticiones = new Map();
  for (const l of lineas) {
    const n = normalizar(l.texto);
    if (n) repeticiones.set(n, (repeticiones.get(n) || 0) + 1);
  }
  const tituloNorm = normalizar(titulo);

  const candidatos = [];
  for (const l of lineas) {
    const inicio = Math.max(3, Math.floor(l.t - 0.5));
    const fin = inicio + duracion;
    if (fin > duracionCancion - 3) continue;
    // Líneas que suenan dentro del tramo (con un margen por si la letra va
    // algo desfasada respecto al vídeo).
    const dentro = lineas.filter((x, i) => {
      const finLinea = lineas[i + 1]?.t ?? x.t + 5;
      return finLinea > inicio - 1.5 && x.t < fin + 1.5 && x.texto;
    });
    if (dentro.length < 2) continue;
    const textos = dentro.map((x) => normalizar(x.texto));
    const conClave = textos.some((t) => claves.some((c) => contiene(t, c)));
    const conTitulo = tituloNorm && textos.some((t) => t.includes(tituloNorm));
    // Las frases repetidas (estribillo) puntúan más; las vocalizaciones tipo
    // «oh oh yeah» casi nada, porque no ayudan a reconocer la canción.
    const peso = (t) => (new Set(t.split(" ").filter((p) => p.length >= 3)).size >= 2 ? 1 : 0.3);
    const reconocible = textos.reduce((s, t) => s + (repeticiones.get(t) || 1) * peso(t), 0);
    const posicion = inicio / duracionCancion;
    const puntos = reconocible + (posicion > 0.15 && posicion < 0.75 ? 2 : 0) - (posicion > 0.85 ? 3 : 0);
    candidatos.push({ inicio, fin, conClave, conTitulo, puntos, letra: dentro.map((x) => x.texto) });
  }

  const mejor = (lista) => lista.sort((a, b) => b.puntos - a.puntos || a.inicio - b.inicio)[0];
  const limpio = mejor(candidatos.filter((c) => !c.conClave));
  if (limpio) return { ...limpio, motivo: "ok" };
  const sinTitulo = mejor(candidatos.filter((c) => !c.conTitulo));
  if (sinTitulo) return { ...sinTitulo, motivo: "contiene alguna palabra clave suelta" };
  return null;
}

export function aSegundos(valor) {
  if (typeof valor === "number") return valor;
  const [m, s] = String(valor).split(":").map(Number);
  return s === undefined ? m : m * 60 + s;
}

export const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
