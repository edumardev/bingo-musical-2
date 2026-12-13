// Lectura y escritura de ficheros del repositorio con la API de GitHub, para
// que el área de administración pueda guardar cambios desde el móvil. Cada
// guardado es un commit en la rama desde la que se desplegó la web, y GitHub
// Actions vuelve a desplegar en unos minutos.

export const REPO = "edumardev/bingo-musical-2";
export const BRANCH = import.meta.env.VITE_GIT_BRANCH || "main";
const API = "https://api.github.com";
const TOKEN_KEY = "bingo-musical:github-token";

export const getToken = () => localStorage.getItem(TOKEN_KEY) || "";
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

// Enlace para crear un token con el permiso justo (Contents: read and write).
export const NEW_TOKEN_URL =
  "https://github.com/settings/personal-access-tokens/new?" +
  new URLSearchParams({
    name: "Bingo musical admin",
    description: "Editar canciones desde la web del bingo",
    target_name: REPO.split("/")[0],
    expires_in: "366",
    contents: "write",
  });

export class ConflictError extends Error {}

async function gh(path, { token, method = "GET", body } = {}) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body && JSON.stringify(body),
    cache: "no-store",
  });
  if (res.status === 404 && method === "GET") return null;
  if (!res.ok) {
    let msg = "";
    try {
      msg = (await res.json()).message;
    } catch {
      // sin cuerpo
    }
    if (res.status === 401) throw new Error("GitHub no acepta el token: revisa que esté bien copiado y no haya caducado.");
    if (res.status === 403 || (res.status === 404 && method !== "GET")) {
      throw new Error(`El token no tiene permiso para escribir en ${REPO} (Contents: Read and write). ${msg}`);
    }
    if (res.status === 422 && path.includes("/git/refs/")) throw new ConflictError(msg);
    throw new Error(`GitHub respondió ${res.status}: ${msg}`);
  }
  return res.status === 204 ? null : res.json();
}

const decode = (b64) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)));

const headSha = async (token) => {
  const ref = await gh(`/repos/${REPO}/git/ref/heads/${BRANCH}`, { token });
  if (!ref) throw new Error(`No existe la rama ${BRANCH} en ${REPO}.`);
  return ref.object.sha;
};

async function fileAt(path, ref, token) {
  const file = await gh(`/repos/${REPO}/contents/${path}?ref=${ref}`, { token });
  return file ? { sha: file.sha, text: decode(file.content) } : null;
}

// Lee varios ficheros de la misma versión de la rama. Devuelve el commit y,
// por cada ruta, { sha, text } o null si no existe.
export async function readFiles(paths, token) {
  const commit = await headSha(token);
  const files = {};
  await Promise.all(paths.map(async (p) => (files[p] = await fileAt(p, commit, token))));
  return { commit, files };
}

// Guarda `changes` ({ ruta: texto }) en un único commit. `base` es lo que
// devolvió readFiles: si alguno de esos ficheros ha cambiado desde entonces
// (otra persona editando a la vez), lanza ConflictError en vez de pisarlo.
export async function commitFiles(changes, base, message, token) {
  const head = await headSha(token);
  if (head !== base.commit) {
    for (const path of Object.keys(base.files)) {
      const now = await fileAt(path, head, token);
      if ((now?.sha || null) !== (base.files[path]?.sha || null)) {
        throw new ConflictError(`${path} ha cambiado desde que lo abriste.`);
      }
    }
  }
  const headCommit = await gh(`/repos/${REPO}/git/commits/${head}`, { token });
  const tree = await gh(`/repos/${REPO}/git/trees`, {
    token,
    method: "POST",
    body: {
      base_tree: headCommit.tree.sha,
      tree: Object.entries(changes).map(([path, content]) => ({ path, mode: "100644", type: "blob", content })),
    },
  });
  const commit = await gh(`/repos/${REPO}/git/commits`, {
    token,
    method: "POST",
    body: { message, tree: tree.sha, parents: [head] },
  });
  await gh(`/repos/${REPO}/git/refs/heads/${BRANCH}`, {
    token,
    method: "PATCH",
    body: { sha: commit.sha, force: false },
  });
  return commit;
}
