import { cardAt, countCards } from "./combinations";

// A4 en milímetros
const PAGE_W = 210;
const PAGE_H = 297;
const CARDS_PER_PAGE = 4;

// Diseño genérico para temáticas sin plantilla: 4 cartones por página con
// 10 casillas (2 columnas × 5 filas).
const GENERIC_LAYOUT = (() => {
  const margin = 0.02;
  const cardW = 0.5 - margin * 1.5;
  const cardH = 0.5 - margin * 1.5;
  const cards = [
    [margin, margin, cardW, cardH],
    [0.5 + margin / 2, margin, cardW, cardH],
    [margin, 0.5 + margin / 2, cardW, cardH],
    [0.5 + margin / 2, 0.5 + margin / 2, cardW, cardH],
  ];
  const cells = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 2; c++) {
      cells.push([0.05 + c * 0.455, 0.17 + r * 0.155, 0.445, 0.145]);
    }
  }
  return { cards, cells };
})();

const PALETTE = [
  [255, 214, 224],
  [214, 228, 255],
];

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

// Escribe el título (negrita) y el artista centrados en la casilla, bajando
// la letra hasta que quepan sin partir ninguna palabra.
function fitText(doc, [title, artist], x, y, w, h) {
  const maxW = w - 3;
  const setTitle = (size) => (doc.setFont("helvetica", "bold"), doc.setFontSize(size));
  const setArtist = (size) => (doc.setFont("helvetica", "normal"), doc.setFontSize(size * 0.8));
  const widest = (text) => Math.max(...text.split(/\s+/).map((word) => doc.getTextWidth(word)));

  let size = 11;
  let titleLines, artistLines, lh, total;
  for (; size >= 5; size -= 0.5) {
    setTitle(size);
    const titleFits = widest(title) <= maxW;
    titleLines = doc.splitTextToSize(title, maxW);
    setArtist(size);
    const artistFits = !artist || widest(artist) <= maxW;
    artistLines = artist ? doc.splitTextToSize(artist, maxW) : [];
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

    if (!template) {
      doc.setDrawColor(60, 50, 90);
      doc.setLineWidth(0.4);
      doc.roundedRect(cx, cy, cw, ch, 3, 3);
      doc.setTextColor(60, 50, 90);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(20);
      doc.text("BINGO", cx + cw / 2, cy + ch * 0.08, { align: "center" });
      doc.setFontSize(11);
      doc.text(theme.name.replace(/^Bingo\s+/i, ""), cx + cw / 2, cy + ch * 0.13, { align: "center" });
    }

    shuffle(card, number).forEach((songId, k) => {
      const [fx, fy, fw, fh] = layout.cells[k];
      const x = cx + fx * cw;
      const y = cy + fy * ch;
      const w = fw * cw;
      const h = fh * ch;
      if (!template) {
        doc.setFillColor(...PALETTE[(k + Math.floor(k / 2)) % 2]);
        doc.roundedRect(x, y, w, h, 2, 2, "F");
      }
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
