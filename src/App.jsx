import { useEffect, useMemo, useState } from "react";
import { PLAYABLE_THEMES, THEMES, themeById } from "./themes";
import { loadSongs } from "./lib/songs";
import { cardAt, countCards, isMobileCard, CARD_SIZE } from "./lib/combinations";
import PrintScreen from "./PrintScreen";
import AdminScreen from "./AdminScreen";
import MobileCard from "./MobileCard";
import SharePanel from "./SharePanel";

const STORAGE_KEY = "bingo-musical:partida";

// Código corto de cada partida: va en el enlace de los cartones del móvil para
// que una partida nueva reparta cartones nuevos.
const newGameCode = () => Math.random().toString(36).slice(2, 8);

// …/#jugar/<temática>/<partida> abre el cartón del móvil.
function mobileRoute() {
  const match = window.location.hash.match(/^#jugar\/([\w-]+)\/([\w-]+)$/);
  return match ? { themeId: match[1], gameCode: match[2] } : null;
}

function loadSavedGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && themeById(saved.themeId) && Array.isArray(saved.drawn)) {
      return { code: newGameCode(), ...saved };
    }
  } catch {
    // Partida guardada corrupta: se ignora.
  }
  return null;
}

export default function App() {
  const [game, setGame] = useState(loadSavedGame); // { themeId, drawn: [ids] }
  const [songs, setSongs] = useState(null);
  const [error, setError] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [admin, setAdmin] = useState(() => window.location.hash === "#admin");
  const [mobile, setMobile] = useState(mobileRoute);

  // El área de administración tiene su propia dirección (…/#admin) para
  // poder guardarla en favoritos.
  useEffect(() => {
    const onHash = () => {
      setAdmin(window.location.hash === "#admin");
      setMobile(mobileRoute());
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const openAdmin = (on) => {
    window.location.hash = on ? "admin" : "";
    setAdmin(on);
  };

  useEffect(() => {
    if (game) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(game));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [game]);

  const themeId = game?.themeId;
  useEffect(() => {
    if (!themeId) return;
    let cancelled = false;
    setSongs(null);
    setError(null);
    loadSongs(themeById(themeId).songs)
      .then((list) => !cancelled && setSongs(list))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [themeId]);

  const start = (id) => setGame({ themeId: id, drawn: [], code: newGameCode() });
  const exit = () => {
    if (window.confirm("¿Terminar la partida actual?")) setGame(null);
  };

  if (mobile) return <MobileCard key={`${mobile.themeId}/${mobile.gameCode}`} {...mobile} />;
  if (admin) return <AdminScreen onBack={() => openAdmin(false)} />;
  if (!game && printing) return <PrintScreen onBack={() => setPrinting(false)} />;
  if (!game) return <StartScreen onStart={start} onPrint={() => setPrinting(true)} onAdmin={() => openAdmin(true)} />;
  if (error) {
    return (
      <main className="screen center">
        <p className="error">{error}</p>
        <button onClick={() => setGame(null)}>Volver</button>
      </main>
    );
  }
  if (!songs) {
    return (
      <main className="screen center">
        <p>Cargando canciones…</p>
      </main>
    );
  }
  return (
    <GameScreen
      theme={themeById(game.themeId)}
      songs={songs}
      gameCode={game.code}
      drawn={game.drawn}
      setDrawn={(drawn) => setGame((g) => ({ ...g, drawn }))}
      onExit={exit}
    />
  );
}

function StartScreen({ onStart, onPrint, onAdmin }) {
  const [selected, setSelected] = useState(PLAYABLE_THEMES[0].id);
  return (
    <main className="screen center">
      <h1 className="title">🎵 Bingo Musical</h1>
      <p className="subtitle">Elige la temática y empieza a jugar</p>
      <div className="theme-grid">
        {THEMES.map((t) => (
          <button
            key={t.id}
            className={`theme-card ${selected === t.id ? "selected" : ""}`}
            onClick={() => setSelected(t.id)}
            aria-pressed={selected === t.id}
            disabled={t.incompleta}
            title={t.incompleta ? "Necesita al menos 10 elementos para poder jugar" : undefined}
          >
            <span className="theme-emoji">{t.emoji}</span>
            {t.name}
            {t.incompleta && <small className="muted">Próximamente</small>}
          </button>
        ))}
      </div>
      <button className="primary big" onClick={() => onStart(selected)}>
        Jugar
      </button>
      <div className="actions">
        <button onClick={onPrint}>🖨️ Imprimir cartones</button>
        <button onClick={onAdmin}>⚙️ Canciones</button>
      </div>
    </main>
  );
}

function GameScreen({ theme, songs, gameCode, drawn, setDrawn, onExit }) {
  const songById = useMemo(
    () => Object.fromEntries(songs.map((s) => [s.id, s])),
    [songs]
  );
  const current = drawn.length ? songById[drawn[drawn.length - 1]] : null;
  const finished = drawn.length >= songs.length;
  const [reloadKey, setReloadKey] = useState(0);
  const [sharing, setSharing] = useState(false);

  const next = () => {
    const pending = songs.filter((s) => !drawn.includes(s.id));
    if (!pending.length) return;
    const pick = pending[Math.floor(Math.random() * pending.length)];
    setDrawn([...drawn, pick.id]);
  };

  const undo = () => {
    if (drawn.length && window.confirm("¿Deshacer la última canción?")) {
      setDrawn(drawn.slice(0, -1));
    }
  };

  return (
    <main className="screen game">
      <header className="topbar">
        <h2>
          {theme.emoji} {theme.name}
        </h2>
        <span className="progress">
          {drawn.length} / {songs.length} canciones
        </span>
        <button onClick={() => setSharing(true)}>📱 Cartones en el móvil</button>
        <button onClick={onExit}>Terminar partida</button>
      </header>
      {sharing && <SharePanel theme={theme} gameCode={gameCode} onClose={() => setSharing(false)} />}

      <section className="panel player">
        {current ? (
          <>
            <h3>
              #{drawn.length} · {current.name}
            </h3>
            <div className="video">
              <iframe
                key={`${current.id}-${reloadKey}`}
                src={current.url}
                title={current.name}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
          </>
        ) : (
          <div className="video placeholder">Pulsa «Siguiente» para sacar la primera canción</div>
        )}
        <div className="actions">
          <button onClick={() => setReloadKey((k) => k + 1)} disabled={!current}>
            ↻ Repetir
          </button>
          <button onClick={undo} disabled={!drawn.length}>
            ↶ Deshacer
          </button>
          <button className="primary" onClick={next} disabled={finished}>
            {finished ? "No quedan canciones" : "Siguiente ▶"}
          </button>
        </div>
        <CardChecker songs={songs} drawn={drawn} />
      </section>

      <section className="panel list">
        <h3>Canciones sorteadas</h3>
        {drawn.length === 0 ? (
          <p className="muted">Todavía no ha sonado ninguna.</p>
        ) : (
          <ol reversed>
            {[...drawn].reverse().map((id) => (
              <li key={id}>
                <span className="song-id">{id}</span> {songById[id].name}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}

function CardChecker({ songs, drawn }) {
  const [value, setValue] = useState("");
  const [checked, setChecked] = useState(null); // número de cartón comprobado
  const total = countCards(songs.length);
  const ids = useMemo(() => songs.map((s) => s.id), [songs]);
  const names = useMemo(
    () => Object.fromEntries(songs.map((s) => [s.id, s.name])),
    [songs]
  );

  const check = (e) => {
    e.preventDefault();
    setChecked(value.trim() === "" ? null : Number(value));
  };

  let result = null;
  if (checked !== null) {
    const card = cardAt(ids, checked);
    if (!card) {
      result = (
        <p className="error">
          Número de cartón no válido. Debe estar entre 0 y {(total - 1).toLocaleString("es-ES")}.
        </p>
      );
    } else {
      const missing = card.filter((id) => !drawn.includes(id));
      result = (
        <div className={`card-result ${missing.length ? "" : "winner"}`}>
          <p className="verdict">
            {missing.length
              ? `Cartón ${checked}: faltan ${missing.length} de ${CARD_SIZE}`
              : `🎉 ¡Cartón ${checked} ganador!`}
            {isMobileCard(songs.length, checked) && " 📱"}
          </p>
          <ul className="card-songs">
            {card.map((id) => (
              <li key={id} className={drawn.includes(id) ? "hit" : "miss"}>
                <span className="song-id">{id}</span> {names[id]}
              </li>
            ))}
          </ul>
        </div>
      );
    }
  }

  return (
    <div className="checker">
      <form onSubmit={check}>
        <input
          type="number"
          inputMode="numeric"
          placeholder="Nº de cartón"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="primary">
          Comprobar
        </button>
        <button
          type="button"
          onClick={() => {
            setValue("");
            setChecked(null);
          }}
        >
          Limpiar
        </button>
      </form>
      {result}
    </div>
  );
}
