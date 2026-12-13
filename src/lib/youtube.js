// Utilidades para las URL de YouTube que guardan los CSV de canciones.

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

// Acepta un ID suelto o cualquier URL de YouTube (watch, youtu.be, embed, shorts).
export function videoId(text) {
  const value = (text || "").trim();
  if (ID_RE.test(value)) return value;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    let id = null;
    if (host === "youtu.be") id = url.pathname.slice(1);
    else if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
      id = url.searchParams.get("v") || url.pathname.match(/\/(?:embed|shorts|live|v)\/([^/?]+)/)?.[1];
    }
    return id && ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

// Segundo de inicio indicado en una URL normal (?t=1m5s, ?t=65, &start=65).
export function startFromUrl(text) {
  try {
    const url = new URL(text.trim());
    const t = url.searchParams.get("t") || url.searchParams.get("start");
    if (!t) return null;
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (!m) return null;
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  } catch {
    return null;
  }
}

function readVarint(bytes, pos) {
  let value = 0;
  let shift = 0;
  while (pos < bytes.length) {
    const b = bytes[pos++];
    value += (b & 0x7f) * 2 ** shift;
    shift += 7;
    if (!(b & 0x80)) break;
  }
  return [value, pos];
}

// Los clips de YouTube guardan el tramo en «clipt»: base64url de un mensaje
// protobuf con el inicio (campo 2) y el fin (campo 3) en milisegundos.
export function decodeClipt(clipt) {
  try {
    const b64 = clipt.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const fields = {};
    let pos = 0;
    while (pos < bytes.length) {
      const tag = bytes[pos++];
      if ((tag & 7) !== 0) break; // solo esperamos varints
      let value;
      [value, pos] = readVarint(bytes, pos);
      fields[tag >> 3] = value;
    }
    if (fields[3] === undefined) return null;
    return { start: (fields[2] || 0) / 1000, end: fields[3] / 1000 };
  } catch {
    return null;
  }
}

// Vídeo y tramo de una URL de inserción de las que hay en los CSV.
export function parseEmbedUrl(text) {
  const id = videoId(text);
  let start = null;
  let end = null;
  try {
    const url = new URL(text.trim());
    const clip = url.searchParams.get("clipt") && decodeClipt(url.searchParams.get("clipt"));
    if (clip) ({ start, end } = clip);
    if (url.searchParams.get("start")) start = Number(url.searchParams.get("start"));
    if (url.searchParams.get("end")) end = Number(url.searchParams.get("end"));
  } catch {
    // URL no válida: solo nos quedamos con lo que se pueda
  }
  return { video: id, start, end };
}

export const mmss = (s) => {
  if (s === null || s === undefined || Number.isNaN(s)) return "–";
  const total = Math.round(s);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

// «1:05», «65» o «1:05.5» → segundos. Devuelve null si no se entiende.
export function parseTime(text) {
  const value = String(text).trim();
  const m = value.match(/^(?:(\d+):)?(\d+(?:[.,]\d+)?)$/);
  if (!m) return null;
  return Math.round(Number(m[1] || 0) * 60 + Number(m[2].replace(",", ".")));
}
