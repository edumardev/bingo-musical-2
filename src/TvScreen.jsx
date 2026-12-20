import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { mobileLink } from "./lib/links";
import CardChecker from "./CardChecker";
import { videoId } from "./lib/youtube";

// Pantalla para la tele: el móvil o portátil del presentador va conectado por
// cable y duplica su pantalla, así que esto es lo que ven todos. La canción
// suena con el vídeo tapado y el título solo aparece al pulsar «Mostrar».

// «FLOWERS - MILEY CYRUS» → { title: "FLOWERS", artist: "MILEY CYRUS" }
function splitName(name) {
  const i = name.indexOf(" - ");
  return i < 0 ? { title: name, artist: "" } : { title: name.slice(0, i), artist: name.slice(i + 3) };
}

function withAutoplay(url) {
  try {
    const u = new URL(url);
    u.searchParams.set("autoplay", "1");
    return u.toString();
  } catch {
    return url;
  }
}

const CONFETTI = Array.from({ length: 60 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  delay: `${(i % 12) * 0.25}s`,
  duration: `${2.5 + (i % 5) * 0.4}s`,
  color: ["#ff4f8b", "#7c5cff", "#3ccf91", "#ffc861", "#4fc3ff"][i % 5],
}));

export default function TvScreen({ theme, songs, gameCode, drawn, current, position, reviewing, finished, reloadKey, onNext, onPrevious, onGoTo, onLatest, onRepeat, onExit, onBingo, playersPanel, onPlayersOpen }) {
  const [revealed, setRevealed] = useState(false);
  const [showVideo, setShowVideo] = useState(false); // por si la canción no arranca sola
  const [showQr, setShowQr] = useState(true);
  const [qr, setQr] = useState(null);
  const [checking, setChecking] = useState(false);
  const [winner, setWinner] = useState(null); // nº de cartón ganador
  const [winnerName, setWinnerName] = useState(null);
  const [players, setPlayersOpen] = useState(false);
  const showPlayers = (on) => {
    setPlayersOpen(on);
    onPlayersOpen?.(on);
  };
  const enteredFullscreen = useRef(false);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  const link = mobileLink(theme.id, gameCode);
  useEffect(() => {
    QRCode.toDataURL(link, { width: 480, margin: 2 }).then(setQr);
  }, [link]);

  // Cada canción nueva empieza oculta.
  const currentId = current?.id;
  useEffect(() => {
    setRevealed(false);
    setShowVideo(false);
  }, [currentId]);

  // Pantalla completa al entrar; si se sale de ella (Esc), se vuelve a la
  // pantalla normal del presentador.
  useEffect(() => {
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen()
        .then(() => (enteredFullscreen.current = true))
        .catch(() => {});
    }
    const onChange = () => {
      if (!document.fullscreenElement && enteredFullscreen.current) exitRef.current();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  const canNext = reviewing || !finished;
  const next = () => {
    if (canNext) onNext();
  };

  // Atajos de teclado para el portátil.
  const keys = useRef({});
  keys.current = { next, onPrevious, onRepeat, onExit, current, checking: checking || players, winner };
  useEffect(() => {
    const onKey = (e) => {
      const k = keys.current;
      if (k.checking || e.target.tagName === "INPUT") return;
      if (k.winner !== null) {
        if (e.key === "Escape" || e.key === " " || e.key === "Enter") {
          e.preventDefault();
          setWinner(null);
        }
        return;
      }
      if (e.key === " " || e.key === "ArrowRight") {
        e.preventDefault();
        k.next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        k.onPrevious();
      } else if (e.key === "m" || e.key === "M") {
        if (k.current) setRevealed((r) => !r);
      } else if (e.key === "r" || e.key === "R") {
        if (k.current) k.onRepeat();
      } else if (e.key === "q" || e.key === "Q") {
        setShowQr((s) => !s);
      } else if (e.key === "Escape") {
        k.onExit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const name = current ? splitName(current.name) : null;
  const vid = current ? videoId(current.url) : null;

  return (
    <main className="tv">
      <header className="tv-top">
        <span className="tv-theme">
          {theme.emoji} {theme.name}
        </span>
        <span className="tv-count">
          {current ? (
            <>
              Canción <strong>{position + 1}</strong> de {songs.length}
              {reviewing && <span className="tv-reviewing"> · repitiendo (van {drawn.length})</span>}
            </>
          ) : (
            `${songs.length} canciones`
          )}
        </span>
      </header>

      <section className="tv-stage">
        {!current && (
          <div className="tv-message">
            <div className="tv-big">¡Preparados!</div>
            <p>Que cada uno tenga su cartón a mano</p>
          </div>
        )}

        {current && (
          <div className={`tv-video ${showVideo ? "visible" : ""}`}>
            <iframe
              key={`${current.id}-${reloadKey}`}
              src={withAutoplay(current.url)}
              title="Canción"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        )}

        {current && !showVideo && !revealed && (
          <div className="tv-message">
            <div className="tv-eq" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
            <div className="tv-big">¿Qué canción es?</div>
          </div>
        )}

        {current && !showVideo && revealed && (
          <div className="tv-reveal">
            {vid && <img src={`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`} alt="" onError={(e) => (e.currentTarget.hidden = true)} />}
            <div>
              <div className="tv-title">{name.title}</div>
              {name.artist && <div className="tv-artist">{name.artist}</div>}
            </div>
          </div>
        )}
      </section>

      {drawn.length > 0 && (
        <ol className="tv-drawn" aria-label="Canciones que ya han salido">
          {drawn.map((id, i) => (
            <li key={id} className={i === position ? "last" : ""}>
              <button onClick={() => onGoTo(i)} title="Volver a poner esta canción">
                {id}
              </button>
            </li>
          ))}
        </ol>
      )}

      {showQr && qr && (
        <button className="tv-qr" onClick={() => setShowQr(false)} title="Ocultar QR (Q)">
          <img src={qr} alt="QR para jugar desde el móvil" />
          <span>Juega con el móvil</span>
        </button>
      )}

      <nav className="tv-controls">
        <button onClick={onPrevious} disabled={position <= 0} title="Canción anterior (←)">
          ◀ Anterior
        </button>
        <button className="primary" onClick={next} disabled={!canNext}>
          {canNext ? "Siguiente ▶" : "Fin"}
        </button>
        {reviewing && <button onClick={onLatest}>⏭ Volver a la última</button>}
        <button onClick={onRepeat} disabled={!current}>
          ↻ Repetir
        </button>
        <button onClick={() => setRevealed((r) => !r)} disabled={!current}>
          {revealed ? "🙈 Ocultar" : "👀 Mostrar"}
        </button>
        <button onClick={() => setChecking(true)} disabled={!drawn.length}>
          🎟️ Comprobar
        </button>
        {current && (
          <button onClick={() => setShowVideo((v) => !v)} title="Si no suena, enseña el vídeo para darle al play">
            {showVideo ? "Tapar vídeo" : "▶ No suena"}
          </button>
        )}
        {playersPanel && <button onClick={() => showPlayers(true)}>👥 Jugadores</button>}
        {!showQr && <button onClick={() => setShowQr(true)}>QR</button>}
        <button onClick={onExit}>Salir</button>
      </nav>

      {checking && (
        <div className="overlay" onClick={() => setChecking(false)}>
          <div className="panel tv-check" onClick={(e) => e.stopPropagation()}>
            <h2>🎟️ Comprobar cartón</h2>
            <CardChecker
              songs={songs}
              drawn={drawn}
              onWinner={(n) => {
                setChecking(false);
                setWinner(n);
                setWinnerName(null);
                onBingo?.(n).then(setWinnerName).catch(() => {});
              }}
            />
            <div className="actions">
              <button onClick={() => setChecking(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {players && (
        <div className="overlay" onClick={() => showPlayers(false)}>
          <div className="panel tv-check players-panel" onClick={(e) => e.stopPropagation()}>
            <h2>👥 Jugadores y apuesta</h2>
            {playersPanel}
            <div className="actions">
              <button onClick={() => showPlayers(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {winner !== null && (
        <div className="tv-winner" onClick={() => setWinner(null)}>
          {CONFETTI.map((c, i) => (
            <i
              key={i}
              style={{ left: c.left, animationDelay: c.delay, animationDuration: c.duration, background: c.color }}
            />
          ))}
          <div className="tv-winner-text">
            🎉 ¡BINGO! 🎉
            {winnerName && <span className="tv-winner-name">🏆 {winnerName}</span>}
            <span>Cartón {winner.toLocaleString("es-ES")}</span>
          </div>
        </div>
      )}
    </main>
  );
}
