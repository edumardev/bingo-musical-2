import { useEffect, useMemo, useState } from "react";
import { themeById } from "./themes";
import { loadSongs } from "./lib/songs";
import { cardAt, isMobileCard, randomMobileCard, CARD_SIZE } from "./lib/combinations";

// Cartón para jugar en el móvil. Se abre con el enlace que comparte el
// presentador (…/#jugar/<temática>/<partida>): la primera vez se reparte un
// cartón al azar de la mitad reservada al móvil y se guarda en el teléfono,
// junto con las canciones marcadas, para esa partida.

const storageKey = (themeId, gameCode) => `bingo-musical:carton:${themeId}:${gameCode}`;

function loadCard(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && Number.isInteger(saved.number) && Array.isArray(saved.marked)) return saved;
  } catch {
    // Cartón guardado corrupto: se reparte otro.
  }
  return null;
}

export default function MobileCard({ themeId, gameCode }) {
  const theme = themeById(themeId);
  const key = storageKey(themeId, gameCode);
  const [songs, setSongs] = useState(null);
  const [error, setError] = useState(theme ? null : "Este enlace no es válido. Pide otro al presentador.");
  const [card, setCard] = useState(() => loadCard(key)); // { number, marked: [ids] }

  useEffect(() => {
    if (!theme) return;
    let cancelled = false;
    loadSongs(theme.songs)
      .then((list) => !cancelled && setSongs(list))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [theme]);

  // Reparte el cartón la primera vez (o si el guardado ya no vale porque
  // cambiaron las canciones de la temática).
  useEffect(() => {
    if (!songs) return;
    if (!card || !isMobileCard(songs.length, card.number)) {
      setCard({ number: randomMobileCard(songs.length), marked: [] });
    }
  }, [songs, card]);

  useEffect(() => {
    if (card) localStorage.setItem(key, JSON.stringify(card));
  }, [key, card]);

  const cardSongs = useMemo(() => {
    if (!songs || !card) return null;
    const ids = cardAt(
      songs.map((s) => s.id),
      card.number
    );
    if (!ids) return null;
    const byId = Object.fromEntries(songs.map((s) => [s.id, s]));
    return ids.map((id) => byId[id]);
  }, [songs, card]);

  if (error) {
    return (
      <main className="screen center mobile-card">
        <p className="error">{error}</p>
      </main>
    );
  }
  if (!cardSongs) {
    return (
      <main className="screen center mobile-card">
        <p>Preparando tu cartón…</p>
      </main>
    );
  }

  const toggle = (id) =>
    setCard((c) => ({
      ...c,
      marked: c.marked.includes(id) ? c.marked.filter((m) => m !== id) : [...c.marked, id],
    }));
  const markedCount = cardSongs.filter((s) => card.marked.includes(s.id)).length;
  const bingo = markedCount === CARD_SIZE;

  return (
    <main className="screen mobile-card">
      <header className="mobile-header">
        <h1>
          {theme.emoji} {theme.name}
        </h1>
        <p className="card-number">
          Cartón nº <strong>{card.number}</strong>
        </p>
      </header>

      {bingo ? (
        <div className="bingo-banner">
          🎉 ¡BINGO! 🎉
          <span>Grita «¡Bingo!» y dile al presentador tu nº {card.number}</span>
        </div>
      ) : (
        <p className="muted hint">
          Toca una canción cuando suene para marcarla ({markedCount}/{CARD_SIZE})
        </p>
      )}

      <ul className="mobile-grid">
        {cardSongs.map((song) => {
          const marked = card.marked.includes(song.id);
          return (
            <li key={song.id}>
              <button
                className={marked ? "marked" : ""}
                aria-pressed={marked}
                onClick={() => toggle(song.id)}
              >
                {song.name}
              </button>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
