// Entrar al área de administración con usuario y contraseña en vez de pegar
// el token de GitHub en cada móvil.
//
// El token se guarda cifrado (AES-GCM) en public/acceso-admin.json, que se
// publica con la web. La clave sale de usuario + contraseña con PBKDF2, así
// que sin la contraseña el fichero no sirve para nada. Al entrar se descifra
// el token y se guarda en el navegador como si se hubiera pegado a mano.
//
// Ojo: el fichero es público, de modo que alguien podría intentar adivinar la
// contraseña probando sin límite en su ordenador. Por eso se exige una
// contraseña larga y PBKDF2 hace cada intento lento a propósito.

export const ACCESS_PATH = "public/acceso-admin.json";
export const MIN_PASSWORD = 12;
const ITERATIONS = 600000;

const enc = new TextEncoder();
const toB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const normUser = (u) => u.trim().toLowerCase();

async function deriveKey(user, password, salt, iterations) {
  const material = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array([...salt, ...enc.encode(normUser(user))]), iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// Lee la lista publicada en la web ([] si todavía no hay ninguna).
export async function loadAccess() {
  const res = await fetch(`${import.meta.env.BASE_URL}acceso-admin.json`, { cache: "no-store" });
  if (!res.ok) return [];
  try {
    return (await res.json()).usuarios || [];
  } catch {
    return [];
  }
}

// Devuelve el token si usuario y contraseña son correctos; si no, null.
export async function login(users, user, password) {
  const entry = users.find((u) => u.usuario === normUser(user));
  if (!entry) return null;
  try {
    const key = await deriveKey(user, password, fromB64(entry.sal), entry.iteraciones);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(entry.iv) }, key, fromB64(entry.cifrado));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

// Cifra `token` con usuario + contraseña y devuelve la lista nueva (sustituye
// a ese usuario si ya existía).
export async function addUser(users, user, password, token) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(user, password, salt, ITERATIONS);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(token));
  const entry = {
    usuario: normUser(user),
    sal: toB64(salt),
    iv: toB64(iv),
    iteraciones: ITERATIONS,
    cifrado: toB64(cipher),
  };
  return [...users.filter((u) => u.usuario !== entry.usuario), entry];
}

export const serializeAccess = (users) => JSON.stringify({ usuarios: users }, null, 2) + "\n";
