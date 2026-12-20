import { useEffect, useMemo, useState } from "react";
import { PLAYABLE_THEMES, THEMES, themeById } from "./themes";
import { loadSongs } from "./lib/songs";
import PrintScreen from "./PrintScreen";
import AdminScreen from "./AdminScreen";
import MobileCard from "./MobileCard";
import SharePanel from "./SharePanel";
import TvScreen from "./TvScreen";
import CardChecker from "./CardChecker";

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
  // Posición de la canción que está sonando. Normalmente es la última
  // sorteada (null), pero se puede volver atrás a una anterior para
  // repetirla sin perder el orden del sorteo.
  const [viewIndex, setViewIndex] = useState(null);
  const position = viewIndex ?? drawn.length - 1;
  const current = drawn.length ? songById[drawn[position]] : null;
  const reviewing = viewIndex !== null;
  const finished = drawn.length >= songs.length;
  const [reloadKey, setReloadKey] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [tv, setTv] = useState(false);

  // Ir a una canción ya sorteada; la última vuelve al modo normal.
  const goTo = (i) => {
    setViewIndex(i >= drawn.length - 1 ? null : Math.max(0, i));
    setReloadKey((k) => k + 1);
  };
  const previous = () => {
    if (position > 0) goTo(position - 1);
  };
  // Si se está repasando una anterior, «Siguiente» avanza por las ya
  // sorteadas; desde la última, saca una nueva.
  const next = () => {
    if (reviewing) {
      goTo(position + 1);
      return;
    }
    const pending = songs.filter((s) => !drawn.includes(s.id));
    if (!pending.length) return;
    const pick = pending[Math.floor(Math.random() * pending.length)];
    setDrawn([...drawn, pick.id]);
  };
  const backToLatest = () => goTo(drawn.length - 1);
  const repeat = () => setReloadKey((k) => k + 1);

  const undo = () => {
    if (drawn.length && window.confirm("¿Deshacer la última canción?")) {
      setViewIndex(null);
      setDrawn(drawn.slice(0, -1));
    }
  };

  if (tv) {
    return (
      <TvScreen
        theme={theme}
        songs={songs}
        gameCode={gameCode}
        drawn={drawn}
        current={current}
        position={position}
        reviewing={reviewing}
        finished={finished}
        reloadKey={reloadKey}
        onNext={next}
        onPrevious={previous}
        onGoTo={goTo}
        onLatest={backToLatest}
        onRepeat={repeat}
        onExit={() => setTv(false)}
      />
    );
  }

  return (
    <main className="screen game">
      <header className="topbar">
        <h2>
          {theme.emoji} {theme.name}
        </h2>
        <span className="progress">
          {drawn.length} / {songs.length} canciones
        </span>
        <button className="primary" onClick={() => setTv(true)}>📺 Modo tele</button>
        <button onClick={() => setSharing(true)}>📱 Cartones en el móvil</button>
        <button onClick={onExit}>Terminar partida</button>
      </header>
      {sharing && <SharePanel theme={theme} gameCode={gameCode} onClose={() => setSharing(false)} />}

      <section className="panel player">
        {current ? (
          <>
            <h3>
              #{position + 1} · {current.name}
            </h3>
            {reviewing && (
              <p className="reviewing">
                Repasando una canción anterior (la última es la nº {drawn.length}).{" "}
                <button className="link" onClick={backToLatest}>
                  Volver a la última
                </button>
              </p>
            )}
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
          <button onClick={previous} disabled={position <= 0} title="Volver a la canción anterior">
            ◀ Anterior
          </button>
          <button onClick={repeat} disabled={!current}>
            ↻ Repetir
          </button>
          <button onClick={undo} disabled={!drawn.length || reviewing}>
            ↶ Deshacer
          </button>
          <button className="primary" onClick={next} disabled={finished && !reviewing}>
            {finished && !reviewing ? "No quedan canciones" : "Siguiente ▶"}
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
            {drawn.map((id, i) => ({ id, i })).reverse().map(({ id, i }) => (
              <li key={id} className={i === position ? "playing" : ""}>
                <button className="song-row" onClick={() => goTo(i)} title="Volver a poner esta canción">
                  <span className="song-id">{id}</span> {songById[id].name}
                  {i === position && <span className="now"> ♪ sonando</span>}
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
