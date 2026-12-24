import { useEffect, useMemo, useState } from "react";
import { PLAYABLE_THEMES, THEMES, themeById } from "./themes";
import { loadSongs } from "./lib/songs";
import PrintScreen from "./PrintScreen";
import AdminScreen from "./AdminScreen";
import MobileCard from "./MobileCard";
import SharePanel from "./SharePanel";
import TvScreen from "./TvScreen";
import CardChecker from "./CardChecker";
import LedgerScreen from "./LedgerScreen";
import PlayersPanel from "./PlayersPanel";
import { useLedgerGame } from "./lib/useLedgerGame";
import { getGame, playersOf, saveGameInfo, setWinners } from "./lib/ledger";

const STORAGE_KEY = "bingo-musical:partida";
const BET_KEY = "bingo-musical:apuesta";
const lastBet = () => {
  const n = Number(localStorage.getItem(BET_KEY));
  return Number.isFinite(n) && n >= 0 && localStorage.getItem(BET_KEY) !== null ? n : 1;
};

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
  const [ledger, setLedger] = useState(() => window.location.hash === "#apuestas");
  const [mobile, setMobile] = useState(mobileRoute);

  // El área de administración tiene su propia dirección (…/#admin) para
  // poder guardarla en favoritos.
  useEffect(() => {
    const onHash = () => {
      setAdmin(window.location.hash === "#admin");
      setLedger(window.location.hash === "#apuestas");
      setMobile(mobileRoute());
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const openAdmin = (on) => {
    window.location.hash = on ? "admin" : "";
    setAdmin(on);
  };
  const openLedger = (on) => {
    window.location.hash = on ? "apuestas" : "";
    setLedger(on);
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

  const start = (id, apuesta) => {
    localStorage.setItem(BET_KEY, String(apuesta));
    setGame({ themeId: id, drawn: [], code: newGameCode(), apuesta, fecha: new Date().toISOString() });
  };
  const exit = async () => {
    let warning = "";
    try {
      const g = await getGame(game.code);
      if (g && playersOf(g).length && g.estado !== "cerrada") {
        warning = g.ganadores.length
          ? "\n\nNo has pulsado «Cerrar y repartir el bote»: la partida queda sin cerrar en el histórico de apuestas."
          : "\n\nNo has marcado ganador: la partida queda sin cerrar en el histórico de apuestas y podrás cerrarla desde allí.";
      }
    } catch {
      // Sin conexión: se termina igual.
    }
    if (window.confirm(`¿Terminar la partida actual?${warning}`)) setGame(null);
  };

  if (mobile) return <MobileCard key={`${mobile.themeId}/${mobile.gameCode}`} {...mobile} />;
  if (admin) return <AdminScreen onBack={() => openAdmin(false)} />;
  if (ledger) return <LedgerScreen onBack={() => openLedger(false)} />;
  if (!game && printing) return <PrintScreen onBack={() => setPrinting(false)} />;
  if (!game) {
    return (
      <StartScreen
        onStart={start}
        onPrint={() => setPrinting(true)}
        onAdmin={() => openAdmin(true)}
        onLedger={() => openLedger(true)}
      />
    );
  }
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
      gameInfo={game}
      drawn={game.drawn}
      setDrawn={(drawn) => setGame((g) => ({ ...g, drawn }))}
      onExit={exit}
    />
  );
}

function StartScreen({ onStart, onPrint, onAdmin, onLedger }) {
  const [selected, setSelected] = useState(PLAYABLE_THEMES[0].id);
  const [bet, setBet] = useState(() => String(lastBet()).replace(".", ","));
  const betValue = Number(bet.replace(",", "."));
  const validBet = bet.trim() !== "" && Number.isFinite(betValue) && betValue >= 0;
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
      <label className="bet-start">
        Apuesta por jugador
        <span className="money-input">
          <input inputMode="decimal" value={bet} onChange={(e) => setBet(e.target.value)} aria-invalid={!validBet} />€
        </span>
      </label>
      <button
        className="primary big"
        onClick={() => onStart(selected, Math.round(betValue * 100) / 100)}
        disabled={!validBet}
      >
        Jugar
      </button>
      <div className="actions">
        <button onClick={onPrint}>🖨️ Imprimir cartones</button>
        <button onClick={onLedger}>💰 Apuestas y deudas</button>
        <button onClick={onAdmin}>⚙️ Canciones</button>
      </div>
    </main>
  );
}

function GameScreen({ theme, songs, gameCode, gameInfo, drawn, setDrawn, onExit }) {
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
  const [showPlayers, setShowPlayers] = useState(false);
  const [winnerNotice, setWinnerNotice] = useState(null);
  const ledger = useLedgerGame(gameCode, { poll: showPlayers ? 4000 : 0 });
  const { run: runLedger } = ledger;

  // Da de alta la partida en el registro de apuestas (una vez; si ya existe
  // se respeta lo que tenga, por si se cambió la apuesta durante la partida).
  // Si falló por falta de conexión, se reintenta al abrir «Jugadores».
  useEffect(() => {
    runLedger(async () => {
      const existing = await getGame(gameCode);
      if (existing?.fecha) return existing;
      return saveGameInfo(gameCode, {
        tema: theme.id,
        temaNombre: theme.name,
        fecha: gameInfo.fecha || new Date().toISOString(),
        apuesta: existing?.apuesta ?? gameInfo.apuesta ?? lastBet(),
      });
    });
  }, [gameCode, theme, gameInfo.fecha, gameInfo.apuesta, runLedger, showPlayers]);

  // Un cartón ganador que pertenece a un jugador apuntado (móvil o papel con
  // número) se marca como ganador automáticamente. Devuelve su nombre.
  const onBingo = async (number) => {
    const g = await runLedger(() => getGame(gameCode));
    const player = g && playersOf(g).find((p) => p.carton === number);
    if (!player) return null;
    if (!g.ganadores.includes(player.id) && g.estado !== "cerrada") {
      await runLedger(() => setWinners(gameCode, [...g.ganadores, player.id]));
    }
    return player.nombre;
  };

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
        onBingo={onBingo}
        playersPanel={<PlayersPanel code={gameCode} ledger={ledger} />}
        onPlayersOpen={setShowPlayers}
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
        <button onClick={() => setShowPlayers(true)}>
          👥 Jugadores{ledger.game ? ` (${playersOf(ledger.game).length})` : ""}
        </button>
        <button onClick={onExit}>Terminar partida</button>
      </header>
      {sharing && <SharePanel theme={theme} gameCode={gameCode} onClose={() => setSharing(false)} />}
      {showPlayers && (
        <div className="overlay" onClick={() => setShowPlayers(false)}>
          <div className="panel players-panel" onClick={(e) => e.stopPropagation()}>
            <h2>👥 Jugadores y apuesta</h2>
            <PlayersPanel code={gameCode} ledger={ledger} />
            <div className="actions">
              <button onClick={() => setShowPlayers(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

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
        <CardChecker
          songs={songs}
          drawn={drawn}
          onWinner={async (n) => {
            const nombre = await onBingo(n);
            setWinnerNotice(nombre ? `🏆 ${nombre} apuntado como ganador.` : null);
          }}
        />
        {winnerNotice && <p className="notice center-text">{winnerNotice}</p>}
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
