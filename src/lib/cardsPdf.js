import { cardAt, countCards } from "./combinations";

// A4 en milímetros
const PAGE_W = 210;
const PAGE_H = 297;
const CARDS_PER_PAGE = 4;

// Diseño genérico para temáticas sin plantilla: imita las plantillas
// originales (rejilla de 4×5 en damero, 10 casillas con canción y 10 con
// icono, «BINGO» con la misma tipografía y colores).
const GRID = { x: 0.024, y: 0.217, w: 0.952, h: 0.757, gap: 0.006 };
const SONG_CELLS = [0, 2, 4, 7, 9, 10, 12, 14, 17, 19];
const COLORS = {
  cells: [
    [240, 186, 128],
    [136, 195, 179],
  ],
  frame: [247, 235, 220],
  title: [123, 150, 179],
  subtitle: [198, 106, 97],
  icon: [33, 37, 61],
};

const gridCell = (index) => {
  const r = Math.floor(index / 4);
  const c = index % 4;
  const w = (GRID.w - GRID.gap * 5) / 4;
  const h = (GRID.h - GRID.gap * 6) / 5;
  return [GRID.x + GRID.gap + c * (w + GRID.gap), GRID.y + GRID.gap + r * (h + GRID.gap), w, h];
};

const GENERIC_LAYOUT = {
  cards: [
    [0.0129, 0.016, 0.4782, 0.4732],
    [0.5048, 0.016, 0.4782, 0.4732],
    [0.0129, 0.5063, 0.4782, 0.4726],
    [0.5048, 0.5063, 0.4782, 0.4726],
  ],
  cells: SONG_CELLS.map(gridCell),
};

let titleFontLoaded = false;
async function loadTitleFont(doc) {
  try {
    if (!titleFontLoaded) {
      const buffer = await (await fetch("/fonts/TitanOne-Regular.ttf")).arrayBuffer();
      let binary = "";
      new Uint8Array(buffer).forEach((b) => (binary += String.fromCharCode(b)));
      loadTitleFont.data = btoa(binary);
      titleFontLoaded = true;
    }
    doc.addFileToVFS("TitanOne-Regular.ttf", loadTitleFont.data);
    doc.addFont("TitanOne-Regular.ttf", "TitanOne", "normal");
    return "TitanOne";
  } catch {
    return "helvetica";
  }
}

function drawNote(doc, x, y, size, color) {
  doc.setFillColor(...color);
  doc.setDrawColor(...color);
  doc.setLineWidth(size * 0.12);
  doc.ellipse(x, y, size * 0.32, size * 0.24, "F");
  doc.ellipse(x + size * 0.75, y - size * 0.15, size * 0.32, size * 0.24, "F");
  doc.line(x + size * 0.28, y, x + size * 0.28, y - size);
  doc.line(x + size * 1.03, y - size * 0.15, x + size * 1.03, y - size * 1.15);
  doc.line(x + size * 0.28, y - size, x + size * 1.03, y - size * 1.15);
}

function drawIcon(doc, x, y, w, h) {
  const cx = x + w / 2;
  const cy = y + h * 0.42;
  const r = Math.min(w, h) * 0.15;
  doc.setFillColor(255, 255, 255);
  doc.circle(cx, cy, r, "F");
  doc.setFillColor(...COLORS.icon);
  doc.triangle(cx - r * 0.35, cy - r * 0.5, cx - r * 0.35, cy + r * 0.5, cx + r * 0.55, cy, "F");
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.3);
  doc.line(cx - r * 1.3, cy + r * 1.9, cx + r * 1.3, cy + r * 1.9);
  doc.setFillColor(...COLORS.icon);
  doc.circle(cx + r * 0.6, cy + r * 1.9, r * 0.18, "F");
}

function drawGenericCard(doc, theme, cx, cy, cw, ch, titleFont) {
  const colors = theme.cardColors || COLORS.cells;
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.3);
  doc.rect(cx, cy, cw, ch);

  drawNote(doc, cx + cw * 0.06, cy + ch * 0.11, ch * 0.05, colors[1]);
  drawNote(doc, cx + cw * 0.82, cy + ch * 0.15, ch * 0.05, colors[0]);

  doc.setFont(titleFont, "normal");
  doc.setTextColor(...COLORS.title);
  doc.setFontSize(46);
  doc.text("BINGO", cx + cw / 2, cy + ch * 0.12, { align: "center" });
  doc.setTextColor(...COLORS.subtitle);
  let size = 20;
  const subtitle = theme.name.replace(/^Bingo\s+/i, "");
  doc.setFontSize(size);
  // Entre las dos notas musicales (la de la derecha empieza en el 82 %).
  while (doc.getTextWidth(subtitle) > cw * 0.56 && size > 10) doc.setFontSize((size -= 1));
  doc.text(subtitle, cx + cw / 2, cy + ch * 0.175, { align: "center" });

  doc.setFillColor(...COLORS.frame);
  doc.rect(cx + GRID.x * cw, cy + GRID.y * ch, GRID.w * cw, GRID.h * ch, "F");
  for (let i = 0; i < 20; i++) {
    const [fx, fy, fw, fh] = gridCell(i);
    const x = cx + fx * cw;
    const y = cy + fy * ch;
    const w = fw * cw;
    const h = fh * ch;
    doc.setFillColor(...colors[(Math.floor(i / 4) + (i % 4)) % 2]);
    doc.rect(x, y, w, h, "F");
    if (!SONG_CELLS.includes(i)) drawIcon(doc, x, y, w, h);
  }
}

// Generador pseudoaleatorio con semilla para que el mismo cartón salga
// siempre con las canciones en las mismas casillas.
function seeded(seed) {
  let s = (seed + 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, seed) {
  const rnd = seeded(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function randomCardNumbers(total, count) {
  const chosen = new Set();
  while (chosen.size < Math.min(count, total)) {
    chosen.add(Math.floor(Math.random() * total));
  }
  return [...chosen].sort((a, b) => a - b);
}

async function loadImage(url) {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Parte las palabras más anchas que la casilla (con la letra ya puesta en doc):
// primero por sus guiones (BIBIDI-BABIDI-BU) y, si aún no caben, en trozos
// terminados en guion (SUPERCALIFRAGILÍSTICO…).
function partirPalabras(doc, text, maxW) {
  const cabe = (t) => doc.getTextWidth(t) <= maxW;
  // Trozos de tamaño parecido para no dejar una letra sola en la última línea.
  const trozos = (word) => {
    const letras = [...word];
    for (let n = 2; n < letras.length; n++) {
      const largo = Math.ceil(letras.length / n);
      const partes = Array.from({ length: n }, (_, i) => letras.slice(i * largo, (i + 1) * largo).join("")).filter(Boolean);
      const conGuion = partes.map((p, i) => (i < partes.length - 1 ? p + "-" : p));
      if (conGuion.every(cabe)) return conGuion;
    }
    return letras;
  };
  // Junta las partes de una palabra con guiones mientras quepan en una línea.
  const juntar = (partes) =>
    partes.reduce((out, p) => {
      if (out.length && cabe(out[out.length - 1] + p)) out[out.length - 1] += p;
      else out.push(p);
      return out;
    }, []);
  return text
    .split(/\s+/)
    .flatMap((word) => (cabe(word) ? [word] : juntar(word.split(/(?<=-)/)).flatMap((p) => (cabe(p) ? [p] : trozos(p)))))
    .join(" ");
}

// Escribe el título (negrita) y el artista centrados en la casilla, bajando
// la letra hasta que quepan sin partir ninguna palabra; por debajo de 8 pt se
// parten las palabras demasiado largas en vez de seguir encogiendo.
const PARTIR_DESDE = 8;

function fitText(doc, [title, artist], x, y, w, h) {
  const maxW = w - 3;
  const setTitle = (size) => (doc.setFont("helvetica", "bold"), doc.setFontSize(size));
  const setArtist = (size) => (doc.setFont("helvetica", "normal"), doc.setFontSize(size * 0.8));
  const widest = (text) => Math.max(...text.split(/\s+/).map((word) => doc.getTextWidth(word)));

  let size = 11;
  let titleLines, artistLines, lh, total;
  for (; size >= 5; size -= 0.5) {
    const partir = size <= PARTIR_DESDE;
    setTitle(size);
    const t = partir ? partirPalabras(doc, title, maxW) : title;
    const titleFits = widest(t) <= maxW;
    titleLines = doc.splitTextToSize(t, maxW);
    setArtist(size);
    const a = artist && partir ? partirPalabras(doc, artist, maxW) : artist;
    const artistFits = !a || widest(a) <= maxW;
    artistLines = a ? doc.splitTextToSize(a, maxW) : [];
    lh = size * 0.3528 * 1.15; // pt → mm con interlineado
    total = titleLines.length * lh + artistLines.length * lh * 0.8;
    if (titleFits && artistFits && total <= h - 2) break;
  }

  let cy = y + (h - total) / 2 + lh * 0.8;
  setTitle(size);
  for (const line of titleLines) {
    doc.text(line, x + w / 2, cy, { align: "center" });
    cy += lh;
  }
  setArtist(size);
  for (const line of artistLines) {
    doc.text(line, x + w / 2, cy, { align: "center" });
    cy += lh * 0.8;
  }
}

const splitName = (name) => {
  const [title, ...rest] = name.split(" - ");
  return [title.trim(), rest.join(" - ").trim()];
};

export async function buildCardsPdf({ theme, songs, numbers, onProgress }) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const layout = theme.cardTemplate && theme.cardLayout ? theme.cardLayout : GENERIC_LAYOUT;
  const template = theme.cardTemplate && theme.cardLayout ? await loadImage(theme.cardTemplate) : null;
  const titleFont = template ? null : await loadTitleFont(doc);
  const ids = songs.map((s) => s.id);
  const names = Object.fromEntries(songs.map((s) => [s.id, s.name]));
  const total = countCards(songs.length);

  for (let i = 0; i < numbers.length; i++) {
    const slot = i % CARDS_PER_PAGE;
    if (slot === 0) {
      if (i > 0) doc.addPage();
      if (template) doc.addImage(template, "PNG", 0, 0, PAGE_W, PAGE_H, "plantilla", "FAST");
    }
    const number = numbers[i];
    const card = cardAt(ids, number);
    if (!card) throw new Error(`El cartón ${number} no existe (máximo ${total - 1})`);
    const [cx, cy, cw, ch] = layout.cards[slot].map((v, k) => v * (k % 2 === 0 ? PAGE_W : PAGE_H));

    if (!template) drawGenericCard(doc, theme, cx, cy, cw, ch, titleFont);

    shuffle(card, number).forEach((songId, k) => {
      const [fx, fy, fw, fh] = layout.cells[k];
      const x = cx + fx * cw;
      const y = cy + fy * ch;
      const w = fw * cw;
      const h = fh * ch;
      doc.setTextColor(35, 30, 50);
      fitText(doc, splitName(names[songId]), x, y, w, h);
    });

    doc.setTextColor(70, 70, 70);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(`Cartón nº ${number}`, cx + cw / 2, cy + ch - 1.2, { align: "center" });

    onProgress?.(i + 1);
    if (i % 20 === 19) await new Promise((r) => setTimeout(r)); // no bloquear la pantalla
  }
  return doc;
}
