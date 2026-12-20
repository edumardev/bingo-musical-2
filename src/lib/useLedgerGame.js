import { useCallback, useEffect, useState } from "react";
import { getGame, playersOf } from "./ledger";

const KNOWN_NAMES_KEY = "bingo-musical:nombres-conocidos";

export function knownNames() {
  try {
    const list = JSON.parse(localStorage.getItem(KNOWN_NAMES_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function rememberNames(names) {
  const list = [...new Set([...names.map((n) => n.trim()).filter(Boolean), ...knownNames()])].slice(0, 100);
  localStorage.setItem(KNOWN_NAMES_KEY, JSON.stringify(list));
}

// Carga una partida del registro y la mantiene al día. `poll` (ms) la vuelve
// a leer cada cierto tiempo para ver a los que se apuntan desde el móvil.
export function useLedgerGame(code, { poll = 0, initial = null } = {}) {
  const [game, setGame] = useState(initial);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const g = await getGame(code);
      setGame(g);
      setError(null);
      if (g) rememberNames(playersOf(g).map((p) => p.nombre));
    } catch (e) {
      setError(e.message);
    }
  }, [code]);

  useEffect(() => {
    if (!initial) reload();
    if (!poll) return;
    const t = setInterval(reload, poll);
    return () => clearInterval(t);
  }, [reload, poll, initial]);

  // Ejecuta un cambio y se queda con la partida que devuelve el registro.
  const run = useCallback(async (change) => {
    setBusy(true);
    try {
      const g = await change();
      if (g) setGame(g);
      setError(null);
      return g;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  return { game, error, busy, reload, run, setGame };
}

