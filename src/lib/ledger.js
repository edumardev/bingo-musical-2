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
async function patchDoc(path, fields) {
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
  const doc = await request(`${path}?${mask}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: toFields(body) }),
  });
  return fromFields(doc.fields || {});
}

async function patch(code, fields) {
  return normalizeGame(code, await patchDoc(`partidas/${encodeURIComponent(code)}`, fields));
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

// ---------- Pagos simplificados ----------
//
// «Deudas sin saldar» no muestra deuda a deuda, sino los mínimos pagos que
// dejan a todos a cero: se calcula el saldo neto de cada persona (lo que le
// deben menos lo que debe, sumando todas las partidas sin saldar) y los que
// deben pagan a los que les deben.
//
// Cuando alguien hace uno de esos pagos se apunta en liquidaciones/<id>
// (de, a, importe, fecha, aplicada). Ese pago cuenta en los saldos hasta que
// todo un grupo de personas que se deben entre sí queda a cero: entonces sus
// deudas de cada partida se marcan como pagadas y los pagos como aplicados,
// así el histórico de cada partida también pasa a «saldada».

const cents = (n) => Math.round(n * 100);

export async function listSettlements() {
  const data = await request("liquidaciones?pageSize=300");
  return (data?.documents || [])
    .map((doc) => ({ id: docCode(doc.name), ...fromFields(doc.fields || {}) }))
    .filter((s) => !s.aplicada)
    .sort((x, y) => (x.fecha || "").localeCompare(y.fecha || ""));
}

export async function deleteSettlement(id) {
  await request(`liquidaciones/${encodeURIComponent(id)}`, { method: "DELETE" });
}

async function addSettlement({ de, a, importe }) {
  const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const fields = await patchDoc(`liquidaciones/${id}`, { de, a, importe, fecha: new Date().toISOString(), aplicada: false });
  return { id, ...fields };
}

// Saldos netos y pagos mínimos a partir de las deudas sin pagar y los pagos
// ya hechos a cuenta. Las personas se identifican por su nombre (sin
// mayúsculas ni tildes). Devuelve también, para cada grupo de personas
// conectadas por deudas, si ya está a cero (`closedGroups`).
export function pendingSummary(games, settlements = []) {
  const names = {};
  const balance = {}; // en céntimos
  const parent = {};
  const find = (k) => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  const join = (x, y) => {
    for (const k of [x, y]) if (!(k in parent)) parent[k] = k;
    parent[find(x)] = find(y);
  };
  const debts = []; // { from, to, code, key }
  const addMove = (fromName, toName, amount) => {
    const from = personKey(fromName);
    const to = personKey(toName);
    names[from] = names[from] || fromName.trim();
    names[to] = names[to] || toName.trim();
    balance[from] = (balance[from] || 0) - amount;
    balance[to] = (balance[to] || 0) + amount;
    join(from, to);
    return { from, to };
  };
  for (const game of games) {
    for (const d of debtsOf(game)) {
      if (d.pagado) continue;
      debts.push({ ...addMove(d.deNombre, d.aNombre, d.importe), code: game.code, key: d.key });
    }
  }
  // Un pago hecho de X a Y deja a X con menos deuda y a Y con menos crédito.
  for (const st of settlements) addMove(st.a, st.de, st.importe);

  const people = Object.keys(balance).map((k) => ({ key: k, nombre: names[k], saldo: cents(balance[k]) }));
  // Al redondear a céntimos (1 € entre 3 ganadores) un grupo puede no sumar
  // cero: el céntimo que sobra o falta se le ajusta a quien más saldo tiene.
  const groups = {};
  for (const p of people) (groups[find(p.key)] = groups[find(p.key)] || []).push(p);
  for (const members of Object.values(groups)) {
    const rest = members.reduce((sum, p) => sum + p.saldo, 0);
    if (rest) members.sort((x, y) => Math.abs(y.saldo) - Math.abs(x.saldo))[0].saldo -= rest;
  }

  // Pagos mínimos: el que más debe paga al que más le deben, y así sucesivamente.
  const debtors = people.filter((p) => p.saldo < 0).map((p) => ({ ...p, left: -p.saldo }));
  const creditors = people.filter((p) => p.saldo > 0).map((p) => ({ ...p, left: p.saldo }));
  const transfers = [];
  debtors.sort((x, y) => y.left - x.left);
  creditors.sort((x, y) => y.left - x.left);
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].left, creditors[j].left);
    if (amount > 0) {
      transfers.push({
        id: `${debtors[i].key}>${creditors[j].key}`,
        de: debtors[i].nombre,
        a: creditors[j].nombre,
        importe: amount / 100,
      });
    }
    debtors[i].left -= amount;
    creditors[j].left -= amount;
    if (!debtors[i].left) i++;
    if (!creditors[j].left) j++;
  }

  // Grupos ya a cero: sus deudas y pagos pueden darse por saldados.
  const groupOpen = {};
  for (const p of people) if (p.saldo !== 0) groupOpen[find(p.key)] = true;
  const settledDebts = debts.filter((d) => !groupOpen[find(d.from)]);
  const settledPayments = settlements.filter((st) => !groupOpen[find(personKey(st.de))]);

  return {
    transfers,
    people: people
      .filter((p) => p.saldo !== 0)
      .map((p) => ({ nombre: p.nombre, saldo: p.saldo / 100 }))
      .sort((x, y) => x.saldo - y.saldo),
    settledDebts,
    settledPayments,
  };
}

// Marca como pagadas las deudas de los grupos que ya están a cero y aplica
// los pagos a cuenta que las saldaron. Devuelve las partidas cambiadas.
export async function applySettled(games, settlements) {
  const { settledDebts, settledPayments } = pendingSummary(games, settlements);
  const byGame = {};
  for (const d of settledDebts) (byGame[d.code] = byGame[d.code] || []).push(d.key);
  const changed = [];
  for (const [code, keys] of Object.entries(byGame)) changed.push(await setPaid(code, keys, true));
  for (const st of settledPayments) {
    await patchDoc(`liquidaciones/${encodeURIComponent(st.id)}`, { aplicada: true });
  }
  return changed;
}

// Apunta que `transfer.de` ha pagado a `transfer.a` y salda lo que quede a cero.
export async function payTransfer(games, settlements, transfer) {
  const settlement = await addSettlement(transfer);
  return applySettled(games, [...settlements, settlement]);
}

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
export const formatMoney = (n) => money.format(n);
