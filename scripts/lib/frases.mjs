// Localiza una frase dentro de la transcripción de un vídeo de YouTube
// (subtítulos json3 de YouTube, manuales o automáticos) para las temáticas de
// frases célebres: el fragmento es el momento en que se dice la frase.

import { normalizar } from "./fragmento.mjs";

const NUMEROS = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"];

// Palabras normalizadas, con las cifras sueltas escritas en letra («por 0» y
// «por cero» deben coincidir).
export const palabras = (texto) =>
  normalizar(texto)
    .split(" ")
    .filter(Boolean)
    .map((p) => (/^\d+$/.test(p) && Number(p) <= 10 ? NUMEROS[Number(p)] : p));

// json3 → [{ t: segundos, p: palabra }]. Los subtítulos automáticos traen el
// tiempo de cada palabra; los manuales, solo el de cada línea, así que ahí se
// reparte la duración de la línea entre sus palabras.
export function palabrasJson3(json3) {
  const lista = [];
  for (const ev of json3.events || []) {
    if (!ev.segs) continue;
    const t0 = (ev.tStartMs || 0) / 1000;
    const dur = (ev.dDurationMs || 0) / 1000;
    const conTiempo = ev.segs.some((s) => s.tOffsetMs);
    const trozos = ev.segs.flatMap((s) =>
      palabras(s.utf8 || "").map((p) => ({ p, off: (s.tOffsetMs || 0) / 1000 }))
    );
    trozos.forEach((w, i) => {
      const t = conTiempo ? t0 + w.off : t0 + (dur * i) / Math.max(trozos.length, 1);
      lista.push({ t, p: w.p });
    });
  }
  return lista.sort((a, b) => a.t - b.t);
}

function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

// Igualdad tolerante a las erratas típicas de los subtítulos automáticos.
const parecidas = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && distancia(a, b) <= 1);

// Busca la frase en la transcripción. Devuelve { score, inicio, fin } con el
// tramo donde se dice (score = parte de las palabras de la frase que aparecen
// en orden) o null.
export function localizarFrase(original, frase) {
  // Las palabras pegadas («porfavor») se comparan también separadas, tanto en
  // la frase como en la transcripción.
  const objetivo = palabras(frase);
  if (!objetivo.length || !original.length) return null;
  const pares = new Map(objetivo.slice(1).map((p, i) => [objetivo[i] + p, [objetivo[i], p]]));
  const transcripcion = original.flatMap((w) => (pares.has(w.p) ? pares.get(w.p).map((p) => ({ t: w.t, p })) : [w]));
  const pegado = (i) => (i + 1 < transcripcion.length ? transcripcion[i].p + transcripcion[i + 1].p : "");
  const ventana = objetivo.length * 2 + 3;
  let mejor = null;
  for (let i = 0; i < transcripcion.length; i++) {
    if (!objetivo.some((o) => parecidas(o, transcripcion[i].p) || parecidas(o, pegado(i)))) continue;
    let j = i;
    let encontrados = 0;
    let primero = null;
    let ultimo = null;
    for (const o of objetivo) {
      for (let k = j; k < Math.min(transcripcion.length, i + ventana); k++) {
        const doble = parecidas(o, pegado(k));
        if (parecidas(o, transcripcion[k].p) || doble) {
          encontrados++;
          primero ??= k;
          ultimo = doble ? k + 1 : k;
          j = ultimo + 1;
          break;
        }
      }
    }
    if (primero === null) continue;
    const score = encontrados / objetivo.length;
    // A igualdad de palabras, el tramo más compacto.
    const largo = ultimo - primero;
    if (!mejor || score > mejor.score || (score === mejor.score && largo < mejor.largo)) {
      mejor = { score, largo, desde: primero, hasta: ultimo };
    }
  }
  if (!mejor) return null;
  const finPalabra = transcripcion[mejor.hasta + 1]?.t ?? transcripcion[mejor.hasta].t + 1;
  return {
    score: Number(mejor.score.toFixed(2)),
    inicio: transcripcion[mejor.desde].t,
    fin: Math.min(finPalabra, transcripcion[mejor.hasta].t + 1.5),
    texto: transcripcion
      .slice(Math.max(0, mejor.desde - 8), mejor.hasta + 6)
      .map((w) => w.p)
      .join(" "),
  };
}
