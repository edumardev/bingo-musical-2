// Registro de partidas, apuestas y deudas, guardado en Cloud Firestore del
// proyecto de Firebase para que lo compartan el presentador y los móviles.
// Se usa la API REST directamente (sin el SDK) para no engordar la app.
//
// partidas/<código de partida>:
//   tema, temaNombre, fecha (ISO), apuesta (€ por jugador), estado
//   ("abierta" | "cerrada"), ganadores: [id de jugador],
//   jugadores: { <id>: { nombre, origen: "movil" | "manual", carton, orden } },
//   pagos: { "<deudor>_<ganador>": true }
//
// Los jugadores y los pagos se escriben campo a campo (updateMask), así que
// varios móviles pueden apuntarse a la vez sin pisarse.

const PROJECT = "bingo-musical-premo";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

// ---------- Conversión de/a los valores tipados de Firestore ----------

function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: toFields(v) } };
}

function toFields(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toValue(v)]));
}

function fromValue(v) {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromValue);
  if ("mapValue" in v) return fromFields(v.mapValue.fields || {});
  return null;
}

function fromFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, fromValue(v)]));
}

// ---------- Peticiones ----------

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE}/${path}`, {
      ...options,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    throw new Error("Sin conexión con el registro de partidas.");
  }
  if (res.status === 404 && options.method !== "PATCH") return null;
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json()).error?.message || "";
    } catch {
      // sin detalle
    }
    throw new Error(`El registro de partidas no responde (${res.status}). ${detail}`.trim());
  }
  return res.status === 204 ? null : res.json();
}

function normalizeGame(code, data) {
  const jugadores = data.jugadores || {};
  return {
    code,
    tema: data.tema || "",
    temaNombre: data.temaNombre || data.tema || "",
    fecha: data.fecha || null,
    apuesta: Number(data.apuesta) || 0,
    estado: data.estado === "cerrada" ? "cerrada" : "abierta",
    ganadores: (data.ganadores || []).filter((id) => jugadores[id]),
    jugadores,
    pagos: data.pagos || {},
  };
}

const docCode = (name) => name.split("/").pop();

// Escribe solo los campos indicados (los demás se conservan). `fields` puede
// usar rutas con punto («jugadores.j123»); un valor undefined borra el campo.
async function patch(code, fields) {
  const paths = Object.keys(fields);
  const body = {};
  for (const [path, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const parts = path.split(".");
    let target = body;
    for (const p of parts.slice(0, -1)) {
      target[p] = target[p] || {};
      target = target[p];
    }
    target[parts.at(-1)] = value;
  }
  const mask = paths.map((p) => `updateMask.fieldPaths=${encodeURIComponent(p)}`).join("&");
  const doc = await request(`partidas/${encodeURIComponent(code)}?${mask}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: toFields(body) }),
  });
  return normalizeGame(code, fromFields(doc.fields || {}));
}

export async function getGame(code) {
  const doc = await request(`partidas/${encodeURIComponent(code)}`);
  return doc ? normalizeGame(code, fromFields(doc.fields || {})) : null;
}

export async function listGames() {
  const games = [];
  let pageToken = "";
  do {
    const data = await request(`partidas?pageSize=300${pageToken ? `&pageToken=${pageToken}` : ""}`);
    for (const doc of data?.documents || []) {
      games.push(normalizeGame(docCode(doc.name), fromFields(doc.fields || {})));
    }
    pageToken = data?.nextPageToken || "";
  } while (pageToken);
  return games.sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
}

// Da de alta (o actualiza) los datos generales de una partida.
export function saveGameInfo(code, { tema, temaNombre, fecha, apuesta }) {
  return patch(code, { tema, temaNombre, fecha, apuesta });
}

export function setBet(code, apuesta) {
  return patch(code, { apuesta });
}

export const newPlayerId = () => `j${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function addPlayer(code, id, { nombre, origen, carton = null }) {
  return patch(code, { [`jugadores.${id}`]: { nombre: nombre.trim(), origen, carton, orden: Date.now() } });
}

export function removePlayer(code, id) {
  return patch(code, { [`jugadores.${id}`]: undefined });
}

export function setWinners(code, ganadores) {
  return patch(code, { ganadores });
}

export function setState(code, estado) {
  return patch(code, { estado });
}

// Marca como pagadas (o no) varias deudas a la vez: claves «deudor_ganador».
export function setPaid(code, keys, paid) {
  return patch(code, Object.fromEntries(keys.map((k) => [`pagos.${k}`, paid ? true : undefined])));
}

export async function deleteGame(code) {
  await request(`partidas/${encodeURIComponent(code)}`, { method: "DELETE" });
}

// ---------- Cuentas ----------

export const playersOf = (game) =>
  Object.entries(game.jugadores)
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => (a.orden || 0) - (b.orden || 0));

export const pot = (game) => game.apuesta * Object.keys(game.jugadores).length;

// Cada perdedor paga su apuesta, repartida a partes iguales entre los
// ganadores. Con 2 ganadores y 1 € de apuesta, cada perdedor debe 0,50 € a
// cada ganador. Solo hay deudas en las partidas cerradas.
export function debtsOf(game) {
  if (game.estado !== "cerrada" || !game.ganadores.length || !game.apuesta) return [];
  const share = game.apuesta / game.ganadores.length;
  const debts = [];
  for (const loser of playersOf(game)) {
    if (game.ganadores.includes(loser.id)) continue;
    for (const winnerId of game.ganadores) {
      const key = `${loser.id}_${winnerId}`;
      debts.push({
        key,
        de: loser.id,
        deNombre: loser.nombre,
        a: winnerId,
        aNombre: game.jugadores[winnerId].nombre,
        importe: share,
        pagado: !!game.pagos[key],
      });
    }
  }
  return debts;
}

// «en juego» (sin cerrar), «pendiente» (alguna deuda sin pagar) o «saldada».
export function statusOf(game) {
  if (game.estado !== "cerrada") return "en-juego";
  return debtsOf(game).some((d) => !d.pagado) ? "pendiente" : "saldada";
}

// Misma persona en distintas partidas: se compara el nombre sin mayúsculas,
// tildes ni espacios de más.
export const personKey = (name) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

// Junta las deudas sin pagar de todas las partidas. Para cada pareja de
// personas compensa lo que se deben entre sí y devuelve quién debe a quién.
export function pendingSummary(games) {
  const names = {};
  const pairs = {}; // "a|b" con a < b → { neto (lo que a debe a b), deudas: [{code, key}] }
  const balance = {};
  for (const game of games) {
    for (const d of debtsOf(game)) {
      if (d.pagado) continue;
      const from = personKey(d.deNombre);
      const to = personKey(d.aNombre);
      names[from] = names[from] || d.deNombre.trim();
      names[to] = names[to] || d.aNombre.trim();
      balance[from] = (balance[from] || 0) - d.importe;
      balance[to] = (balance[to] || 0) + d.importe;
      if (from === to) continue;
      const [a, b] = from < to ? [from, to] : [to, from];
      const pair = (pairs[`${a}|${b}`] = pairs[`${a}|${b}`] || { a, b, neto: 0, deudas: [] });
      pair.neto += from === a ? d.importe : -d.importe;
      pair.deudas.push({ code: game.code, key: d.key });
    }
  }
  const lines = Object.values(pairs)
    .map((p) => {
      const forward = p.neto >= 0;
      return {
        id: `${p.a}|${p.b}`,
        de: names[forward ? p.a : p.b],
        a: names[forward ? p.b : p.a],
        importe: Math.abs(p.neto),
        deudas: p.deudas,
        partidas: new Set(p.deudas.map((d) => d.code)).size,
      };
    })
    .sort((x, y) => y.importe - x.importe);
  const people = Object.entries(balance)
    .map(([k, v]) => ({ nombre: names[k], saldo: v }))
    .filter((p) => Math.abs(p.saldo) > 0.004)
    .sort((x, y) => x.saldo - y.saldo);
  return { lines, people };
}

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
export const formatMoney = (n) => money.format(n);
