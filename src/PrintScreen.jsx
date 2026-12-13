import { useEffect, useState } from "react";
import { PLAYABLE_THEMES as THEMES, themeById } from "./themes";
import { loadSongs } from "./lib/songs";
import { printableCards } from "./lib/combinations";
import { buildCardsPdf, randomCardNumbers } from "./lib/cardsPdf";

const MAX_CARDS = 400;

export default function PrintScreen({ onBack }) {
  const [themeId, setThemeId] = useState(THEMES[0].id);
  const [songs, setSongs] = useState(null);
  const [count, setCount] = useState(40);
  const [mode, setMode] = useState("random");
  const [from, setFrom] = useState(0);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [lastRun, setLastRun] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setSongs(null);
    loadSongs(themeById(themeId).songs)
      .then((s) => !cancelled && setSongs(s))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [themeId]);

  const theme = themeById(themeId);
  // Solo la primera mitad de números: la otra es para los cartones del móvil.
  const total = songs ? printableCards(songs.length) : 0;
  const n = Math.max(1, Math.min(MAX_CARDS, Number(count) || 0));
  const start = Math.max(0, Number(from) || 0);
  const invalidRange = mode === "range" && start + n > total;

  const generate = async () => {
    setError(null);
    setLastRun(null);
    const numbers =
      mode === "random" ? randomCardNumbers(total, n) : Array.from({ length: n }, (_, i) => start + i);
    try {
      setProgress(0);
      const doc = await buildCardsPdf({ theme, songs, numbers, onProgress: setProgress });
      doc.save(`cartones-${theme.id}.pdf`);
      setLastRun(numbers);
    } catch (e) {
      setError(e.message);
    } finally {
      setProgress(null);
    }
  };

  return (
    <main className="screen center">
      <h1 className="title small">🖨️ Imprimir cartones</h1>
      <div className="panel print-form">
        <label>
          Temática
          <select value={themeId} onChange={(e) => setThemeId(e.target.value)}>
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.emoji} {t.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          {songs
            ? `${songs.length} canciones · ${total.toLocaleString("es-ES")} cartones imprimibles · ${
                theme.cardTemplate ? "plantilla propia" : "diseño genérico"
              }`
            : "Cargando canciones…"}
        </p>
        <label>
          Número de cartones (4 por hoja)
          <input type="number" min="1" max={MAX_CARDS} value={count} onChange={(e) => setCount(e.target.value)} />
        </label>
        <fieldset>
          <label className="radio">
            <input type="radio" checked={mode === "random"} onChange={() => setMode("random")} />
            Números al azar (recomendado)
          </label>
          <label className="radio">
            <input type="radio" checked={mode === "range"} onChange={() => setMode("range")} />
            Consecutivos desde el nº
            <input
              type="number"
              min="0"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              disabled={mode !== "range"}
            />
          </label>
        </fieldset>
        {invalidRange && <p className="error">El último cartón posible es el {(total - 1).toLocaleString("es-ES")}.</p>}
        {error && <p className="error">{error}</p>}
        <button className="primary big" onClick={generate} disabled={!songs || progress !== null || invalidRange}>
          {progress !== null ? `Generando… ${progress}/${n}` : "Descargar PDF"}
        </button>
        {lastRun && (
          <p className="muted">
            PDF listo con {lastRun.length} cartones (del nº {lastRun[0]} al {lastRun[lastRun.length - 1]}).
          </p>
        )}
      </div>
      <button onClick={onBack}>← Volver</button>
    </main>
  );
}
