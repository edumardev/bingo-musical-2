import { useCallback, useEffect, useMemo, useState } from "react";
import { THEMES as BUILT_THEMES } from "./themes";
import { countCards } from "./lib/combinations";
import { BRANCH, ConflictError, NEW_TOKEN_URL, REPO, commitFiles, getToken, readFiles, setToken } from "./lib/github";
import { diff, isEdited, parseTheme, previewUrl, serialize, themePaths, validate } from "./lib/adminSongs";
import { ACCESS_PATH, MIN_PASSWORD, addUser, loadAccess, login, serializeAccess } from "./lib/adminAccess";
import { mmss, parseTime, startFromUrl, videoId } from "./lib/youtube";

const fmt = (n) => n.toLocaleString("es-ES");

export default function AdminScreen({ onBack }) {
  const [token, setTokenState] = useState(getToken);
  const [themes, setThemes] = useState(BUILT_THEMES);
  const [themeId, setThemeId] = useState(BUILT_THEMES[0].id);
  const [data, setData] = useState(null); // { kind, tema, songs, base }
  const [songs, setSongs] = useState([]);
  const [open, setOpen] = useState(null); // key de la canción desplegada
  const [loadError, setLoadError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState(null);

  const theme = themes.find((t) => t.id === themeId) || themes[0];

  // Lista de temáticas tal y como está ahora en el repositorio.
  useEffect(() => {
    readFiles(["src/themes.json"], token)
      .then(({ files }) => files["src/themes.json"] && setThemes(JSON.parse(files["src/themes.json"].text)))
      .catch(() => {
        // Sin conexión con GitHub: nos quedamos con las de la web.
      });
  }, [token]);

  const songsPath = theme.songs;
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setLoadError(null);
    setOpen(null);
    const t = { id: themeId, songs: songsPath };
    const p = themePaths(t);
    readFiles([p.csv, p.json, p.lock], token)
      .catch(async (e) => {
        // Sin token, GitHub limita las consultas: en ese caso enseñamos las
        // canciones publicadas en la web, solo para verlas.
        if (token) throw e;
        const res = await fetch(songsPath);
        if (!res.ok) throw e;
        return { readOnly: true, files: { [p.csv]: { text: await res.text() } } };
      })
      .then((base) => {
        if (cancelled) return;
        const parsed = parseTheme(t, base.files);
        setData({ ...parsed, base, readOnly: Boolean(base.readOnly) });
        setSongs(parsed.songs);
      })
      .catch((e) => !cancelled && setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, [themeId, songsPath, token, reloadKey]);

  const changes = useMemo(() => (data ? diff(data.songs, songs) : null), [data, songs]);
  const problems = useMemo(() => (data ? validate(data.kind, songs) : []), [data, songs]);

  const update = useCallback((key, patch) => {
    setSongs((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }, []);

  const changeTheme = (id) => {
    if (changes?.any && !window.confirm("Tienes cambios sin guardar en esta temática. ¿Descartarlos?")) return;
    setNotice(null);
    setThemeId(id);
  };

  const addSong = () => {
    const key = `nueva-${Date.now()}`;
    setSongs((list) => [...list, { key, name: "", video: null, start: null, end: null, status: "ok" }]);
    setOpen(key);
  };

  const removeSong = (song) => {
    if (window.confirm(`¿Quitar «${song.name || "canción nueva"}» de la temática?`)) {
      setSongs((list) => list.filter((s) => s.key !== song.key));
    }
  };

  const discard = () => {
    if (window.confirm("¿Descartar todos los cambios sin guardar?")) {
      setSongs(data.songs);
      setOpen(null);
    }
  };

  const onSaved = (message) => {
    setNotice(message);
    setReloadKey((k) => k + 1);
  };

  const onTokenChange = (t) => {
    setToken(t);
    setTokenState(t);
  };

  return (
    <main className="screen admin">
      <header className="topbar">
        <h2>⚙️ Canciones</h2>
        <button onClick={() => (!changes?.any || window.confirm("Tienes cambios sin guardar. ¿Salir igualmente?")) && onBack()}>
          ← Volver
        </button>
      </header>

      <TokenPanel token={token} onChange={onTokenChange} />

      <section className="panel">
        <div className="theme-tabs">
          {themes.map((t) => (
            <button key={t.id} className={t.id === theme.id ? "selected" : ""} onClick={() => changeTheme(t.id)}>
              {t.emoji} {t.name.replace(/^Bingo /, "")}
            </button>
          ))}
        </div>

        {notice && <p className="notice">{notice}</p>}
        {loadError && <p className="error">{loadError}</p>}
        {!data && !loadError && <p className="muted">Cargando canciones…</p>}

        {data && (
          <>
            {data.readOnly && (
              <p className="warn small">
                GitHub no responde ahora mismo: se muestran las canciones publicadas, solo para verlas. Entra con tu usuario
                para poder editarlas.
              </p>
            )}
            <p className="muted">
              {songs.length} canciones · {fmt(countCards(songs.length))} cartones posibles
              {data.kind === "generated" ? " · temática generada automáticamente" : ""}
            </p>
            <ol className="song-admin-list">
              {songs.map((s, i) => (
                <SongRow
                  key={s.key}
                  index={i}
                  song={s}
                  kind={data.kind}
                  tipo={data.tema?.tipo}
                  open={open === s.key}
                  onToggle={() => setOpen(open === s.key ? null : s.key)}
                  onChange={(patch) => update(s.key, patch)}
                  onRemove={() => removeSong(s)}
                />
              ))}
            </ol>
            {!data.readOnly && <button onClick={addSong}>＋ Añadir canción</button>}
          </>
        )}
      </section>

      {data && changes.any && !data.readOnly && (
        <SaveBar
          theme={theme}
          data={data}
          songs={songs}
          changes={changes}
          problems={problems}
          token={token}
          onDiscard={discard}
          onSaved={onSaved}
          onReload={() => setReloadKey((k) => k + 1)}
        />
      )}
    </main>
  );
}

function TokenPanel({ token, onChange }) {
  const [mode, setMode] = useState(token ? "status" : "login"); // status | login | token | user

  if (token && mode === "status") {
    return (
      <div className="token-status">
        ✅ Sesión iniciada: los cambios se guardan en la rama <code>{BRANCH}</code>.{" "}
        <button className="link" onClick={() => setMode("user")}>
          Crear usuario y contraseña
        </button>{" "}
        ·{" "}
        <button className="link" onClick={() => setMode("token")}>
          Cambiar token
        </button>{" "}
        ·{" "}
        <button className="link" onClick={() => (onChange(""), setMode("login"))}>
          Cerrar sesión
        </button>
      </div>
    );
  }
  const back = token ? () => setMode("status") : () => setMode("login");
  if (mode === "user" && token) return <NewUserForm token={token} onDone={back} />;
  if (mode === "token") return <TokenForm token={token} onChange={(t) => (onChange(t), setMode("status"))} onCancel={back} />;
  return <LoginForm onLogin={(t) => (onChange(t), setMode("status"))} onUseToken={() => setMode("token")} />;
}

function LoginForm({ onLogin, onUseToken }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const users = await loadAccess();
      if (!users.length) {
        setError("Todavía no hay ningún usuario creado. Entra una vez con el token de GitHub y crea uno.");
        return;
      }
      const t = await login(users, user, password);
      if (t) onLogin(t);
      else setError("Usuario o contraseña incorrectos.");
    } catch (err) {
      setError(`No se pudo comprobar: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel token-panel">
      <h3>🔑 Entrar para guardar cambios</h3>
      <p className="muted">Puedes ver las canciones sin entrar. Para guardar, entra con tu usuario y contraseña.</p>
      <form onSubmit={submit}>
        <input placeholder="Usuario" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" />
        <input
          type="password"
          placeholder="Contraseña"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
        <button className="primary" type="submit" disabled={busy || !user.trim() || !password}>
          {busy ? "Comprobando…" : "Entrar"}
        </button>
      </form>
      {error && <p className="error small">{error}</p>}
      <p className="muted small">
        <button className="link" onClick={onUseToken}>
          Entrar con un token de GitHub
        </button>
      </p>
    </section>
  );
}

function NewUserForm({ token, onDone }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const problem = !user.trim()
    ? null
    : password.length < MIN_PASSWORD
      ? `La contraseña necesita al menos ${MIN_PASSWORD} caracteres.`
      : repeat && repeat !== password
        ? "Las dos contraseñas no coinciden."
        : null;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const base = await readFiles([ACCESS_PATH], token);
      const current = base.files[ACCESS_PATH] ? JSON.parse(base.files[ACCESS_PATH].text).usuarios || [] : [];
      const users = await addUser(current, user, password, token);
      await commitFiles(
        { [ACCESS_PATH]: serializeAccess(users) },
        base,
        `Acceso admin: usuario ${user.trim().toLowerCase()}`,
        token,
      );
      setDone(true);
    } catch (err) {
      setError(err instanceof ConflictError ? "Alguien ha cambiado los usuarios a la vez. Vuelve a intentarlo." : err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <section className="panel token-panel">
        <p className="notice">
          ✅ Usuario creado. En unos minutos, cuando se publique la web, podrás entrar con él desde cualquier móvil u
          ordenador.
        </p>
        <button onClick={onDone}>Vale</button>
      </section>
    );
  }
  return (
    <section className="panel token-panel">
      <h3>👤 Crear usuario y contraseña</h3>
      <p className="muted">
        Con ellos podrás entrar en cualquier móvil u ordenador sin pegar el token. Si el usuario ya existe, se le cambia
        la contraseña.
      </p>
      <form onSubmit={submit}>
        <input placeholder="Usuario" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" />
        <input
          type="password"
          placeholder={`Contraseña (mín. ${MIN_PASSWORD})`}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
        />
        <input
          type="password"
          placeholder="Repite la contraseña"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          autoComplete="new-password"
        />
        <button className="primary" type="submit" disabled={busy || !user.trim() || !!problem || repeat !== password}>
          {busy ? "Guardando…" : "Crear"}
        </button>
        <button type="button" onClick={onDone}>
          Cancelar
        </button>
      </form>
      {problem && <p className="warn small">{problem}</p>}
      {error && <p className="error small">{error}</p>}
      <p className="muted small">
        Elige una contraseña larga que no uses en otro sitio: el acceso caduca cuando caduque el token de GitHub y
        entonces habrá que volver a crearlo.
      </p>
    </section>
  );
}

function TokenForm({ token, onChange, onCancel }) {
  const [value, setValue] = useState("");
  return (
    <section className="panel token-panel">
      <h3>🔑 Entrar con un token de GitHub</h3>
      <ol>
        <li>
          Abre{" "}
          <a href={NEW_TOKEN_URL} target="_blank" rel="noreferrer">
            este enlace
          </a>{" "}
          con tu cuenta de GitHub.
        </li>
        <li>
          En <b>Repository access</b> elige <b>Only select repositories</b> y marca <code>{REPO.split("/")[1]}</code>.
          El permiso <b>Contents: Read and write</b> ya viene puesto.
        </li>
        <li>
          Pulsa <b>Generate token</b>, cópialo y pégalo aquí.
        </li>
      </ol>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onChange(value.trim());
        }}
      >
        <input
          type="password"
          placeholder="github_pat_…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
        />
        <button className="primary" type="submit" disabled={!value.trim()}>
          Guardar token
        </button>
        <button type="button" onClick={onCancel}>
          {token ? "Cancelar" : "Volver"}
        </button>
      </form>
      <p className="muted small">El token solo se guarda en este navegador.</p>
    </section>
  );
}

function SongRow({ index, song, kind, tipo, open, onToggle, onChange, onRemove }) {
  const isNew = !song.original;
  const edited = isEdited(song);
  const range = song.start !== null && song.end !== null ? `${mmss(song.start)}–${mmss(song.end)}` : null;
  let badge = null;
  if (isNew) badge = <span className="badge new">nueva</span>;
  else if (edited) badge = <span className="badge edited">editada</span>;
  else if (song.status === "pending") badge = <span className="badge">pendiente</span>;
  else if (song.status === "error") badge = <span className="badge error">error</span>;

  return (
    <li className={`song-admin ${open ? "open" : ""}`}>
      <button className="song-summary" onClick={onToggle} aria-expanded={open}>
        <span className="song-id">{index + 1}</span>
        <span className="song-name">{song.name || <i>Canción nueva</i>}</span>
        {badge}
        <span className="muted">{range || "sin fragmento"}</span>
      </button>
      {open && <SongEditor song={song} kind={kind} tipo={tipo} onChange={onChange} onRemove={onRemove} />}
    </li>
  );
}

function TimeField({ label, value, onChange }) {
  const [text, setText] = useState(value === null ? "" : mmss(value));
  useEffect(() => setText(value === null ? "" : mmss(value)), [value]);
  const step = (d) => onChange(Math.max(0, Math.round(value ?? 0) + d));
  return (
    <label className="time-field">
      {label}
      <span className="time-input">
        <button type="button" onClick={() => step(-1)} aria-label={`${label} −1 s`}>
          −1
        </button>
        <input
          inputMode="numeric"
          placeholder="m:ss"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            const t = parseTime(text);
            if (t !== null) onChange(t);
            else setText(value === null ? "" : mmss(value));
          }}
        />
        <button type="button" onClick={() => step(1)} aria-label={`${label} +1 s`}>
          +1
        </button>
      </span>
    </label>
  );
}

function SongEditor({ song, kind, tipo, onChange, onRemove }) {
  const [videoText, setVideoText] = useState(song.video ? `https://youtu.be/${song.video}` : "");
  const [playing, setPlaying] = useState(0);
  const [videoError, setVideoError] = useState(null);
  const url = previewUrl(song);
  const nameChanged = song.original && song.name !== song.original.name;

  const applyVideo = () => {
    const text = videoText.trim();
    if (!text) {
      onChange({ video: null });
      setVideoError(null);
      return;
    }
    const id = videoId(text);
    if (!id) {
      setVideoError("No reconozco ese enlace de YouTube.");
      return;
    }
    setVideoError(null);
    if (id === song.video) return;
    const start = startFromUrl(text) ?? song.start ?? 60;
    const length = song.start !== null && song.end !== null ? song.end - song.start : 20;
    onChange({ video: id, start, end: start + length });
  };

  return (
    <div className="song-editor">
      <label>
        Título (como sale en el cartón)
        <input
          className="card-name"
          value={song.name}
          placeholder="Escribe lo que quieras"
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </label>
      {song.cancion && song.cancion.toUpperCase() !== song.name.toUpperCase() && (
        <p className="muted small">Canción original: {song.cancion}</p>
      )}
      {nameChanged && (
        <p className="warn small">
          Si solo corriges una errata no pasa nada. Si pones otra canción, los cartones ya impresos seguirán mostrando
          «{song.original.name}».
        </p>
      )}
      <label>
        Vídeo de YouTube (enlace o ID)
        <input
          value={videoText}
          placeholder="https://youtu.be/…"
          onChange={(e) => setVideoText(e.target.value)}
          onBlur={applyVideo}
        />
      </label>
      {videoError && <p className="error small">{videoError}</p>}
      {kind === "generated" && !song.video && (
        <>
          <p className="muted small">Déjalo vacío y se buscará solo (vídeo y fragmento) al guardar, en unos minutos.</p>
          <label>
            Qué buscar en YouTube (opcional, no sale en el cartón)
            <input
              value={song.search || ""}
              placeholder={
                tipo === "frases" ? "Autor - Frase que dice" : "Artista - Título. Si lo dejas vacío, se busca el título"
              }
              onChange={(e) => onChange({ search: e.target.value })}
            />
          </label>
        </>
      )}
      {song.video && (
        <div className="time-row">
          <TimeField label="Inicio" value={song.start} onChange={(start) => onChange({ start })} />
          <TimeField label="Fin" value={song.end} onChange={(end) => onChange({ end })} />
          {song.start !== null && song.end !== null && (
            <span className="muted">{Math.round(song.end - song.start)} s</span>
          )}
        </div>
      )}
      {url && playing > 0 && (
        <div className="video">
          <iframe
            key={`${url}-${playing}`}
            src={url}
            title={song.name}
            allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      )}
      <div className="actions">
        <button className="primary" onClick={() => setPlaying((n) => n + 1)} disabled={!url}>
          ▶ Probar fragmento
        </button>
        {song.video && (
          <a className="button" href={`https://www.youtube.com/watch?v=${song.video}&t=${song.start ?? 0}s`} target="_blank" rel="noreferrer">
            Abrir en YouTube
          </a>
        )}
        {song.original && isEdited(song) && (
          <button onClick={() => onChange({ ...song.original })}>↶ Deshacer cambios</button>
        )}
        <button className="danger" onClick={onRemove}>
          🗑 Quitar
        </button>
      </div>
      {song.error && <p className="error small">El generador no pudo resolverla: {song.error}</p>}
    </div>
  );
}

function SaveBar({ theme, data, songs, changes, problems, token, onDiscard, onSaved, onReload }) {
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(false);
  const before = countCards(data.songs.length);
  const after = countCards(songs.length);

  const parts = [];
  if (changes.media.length) parts.push(`${changes.media.length} fragmento(s) o vídeo(s)`);
  if (changes.renamed.length) parts.push(`${changes.renamed.length} nombre(s)`);
  if (changes.added.length) parts.push(`${changes.added.length} canción(es) nueva(s)`);
  if (changes.removed.length) parts.push(`${changes.removed.length} canción(es) quitada(s)`);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const files = serialize(theme, data.kind, data.tema, songs);
      const message = `Admin: editar canciones de ${theme.name} (${parts.join(", ")})`;
      await commitFiles(files, data.base, message, token);
      const pending = data.kind === "generated" && songs.some((s) => isEdited(s) && (!s.video || s.start === null));
      onSaved(
        `✅ Guardado. La web se actualizará sola en 2 o 3 minutos${
          pending ? " (las canciones sin vídeo se buscan automáticamente y pueden tardar algo más)" : ""
        }.`
      );
    } catch (e) {
      setConflict(e instanceof ConflictError);
      setError(
        e instanceof ConflictError
          ? "Estas canciones han cambiado en GitHub mientras editabas (otra persona o la búsqueda automática). Pulsa «Recargar» y vuelve a hacer tus cambios."
          : e.message
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="save-bar">
      <p>
        <b>Cambios sin guardar:</b> {parts.join(", ")}.
      </p>
      {changes.structural ? (
        <div className="warn-box">
          <p>
            ⚠️ <b>Los cartones ya impresos de esta temática dejarán de valer.</b> Al añadir o quitar canciones cambia qué
            canciones tiene cada número de cartón ({fmt(before)} → {fmt(after)} cartones posibles). Tendrás que volver a
            imprimirlos.
          </p>
          <label className="radio">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            Entendido, volveré a imprimir los cartones
          </label>
        </div>
      ) : (
        <p className="muted small">
          {changes.renamed.length
            ? "Los números de cartón no cambian. Revisa los avisos de los nombres cambiados."
            : "Cambiar fragmentos o vídeos es seguro: los cartones impresos siguen valiendo."}
        </p>
      )}
      {problems.length > 0 && (
        <ul className="error small">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {!token && <p className="warn small">Para guardar, entra arriba con tu usuario y contraseña.</p>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {conflict && <button onClick={onReload}>↻ Recargar</button>}
        <button onClick={onDiscard} disabled={saving}>
          Descartar
        </button>
        <button
          className="primary"
          onClick={save}
          disabled={saving || !token || problems.length > 0 || (changes.structural && !accepted)}
        >
          {saving ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>
    </div>
  );
}
