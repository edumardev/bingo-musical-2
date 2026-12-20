import { useCallback, useEffect, useMemo, useState } from "react";
import PlayersPanel from "./PlayersPanel";
import { useLedgerGame } from "./lib/useLedgerGame";
import { deleteGame, formatMoney, listGames, pendingSummary, playersOf, pot, setPaid, statusOf } from "./lib/ledger";

// Histórico de partidas con apuesta y resumen de lo que se debe cada uno.

const FILTERS = [
  { id: "todas", label: "Todas" },
  { id: "pendiente", label: "Sin saldar" },
  { id: "saldada", label: "Saldadas" },
  { id: "en-juego", label: "Sin cerrar" },
];

const STATUS_LABEL = { "en-juego": "Sin cerrar", pendiente: "Sin saldar", saldada: "Saldada" };

const dateFormat = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" });
const formatDate = (iso) => (iso ? dateFormat.format(new Date(iso)) : "Sin fecha");

export default function LedgerScreen({ onBack }) {
  const [games, setGames] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("todas");
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setGames((await listGames()).filter((g) => Object.keys(g.jugadores).length));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const summary = useMemo(() => (games ? pendingSummary(games) : null), [games]);
  const shown = useMemo(
    () => (games || []).filter((g) => filter === "todas" || statusOf(g) === filter),
    [games, filter]
  );
  const counts = useMemo(() => {
    const c = { todas: games?.length || 0 };
    for (const g of games || []) c[statusOf(g)] = (c[statusOf(g)] || 0) + 1;
    return c;
  }, [games]);

  const updateGame = (g) => setGames((list) => list.map((x) => (x.code === g.code ? g : x)));

  const settle = async (line) => {
    if (!window.confirm(`¿Marcar como pagado lo que ${line.de} debe a ${line.a} (${formatMoney(line.importe)})?`)) return;
    setBusy(true);
    try {
      const byGame = {};
      for (const d of line.deudas) (byGame[d.code] = byGame[d.code] || []).push(d.key);
      for (const [code, keys] of Object.entries(byGame)) updateGame(await setPaid(code, keys, true));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (g) => {
    if (!window.confirm(`¿Borrar la partida del ${formatDate(g.fecha)} del histórico? No se puede deshacer.`)) return;
    try {
      await deleteGame(g.code);
      setGames((list) => list.filter((x) => x.code !== g.code));
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <main className="screen ledger">
      <header className="topbar">
        <h2>💰 Apuestas y deudas</h2>
        <button onClick={load}>↻ Actualizar</button>
        <button onClick={onBack}>Volver</button>
      </header>

      {error && <p className="error">{error}</p>}
      {!games && !error && <p className="muted">Cargando partidas…</p>}

      {summary && (
        <section className="panel">
          <h3>Deudas sin saldar</h3>
          {summary.lines.length === 0 ? (
            <p className="muted">Nadie debe nada. 🎉</p>
          ) : (
            <>
              <ul className="debt-list">
                {summary.lines.map((l) => (
                  <li key={l.id}>
                    <span>
                      <strong>{l.de}</strong> debe <strong>{formatMoney(l.importe)}</strong> a <strong>{l.a}</strong>
                      <small className="muted">
                        {" "}
                        · {l.partidas} {l.partidas === 1 ? "partida" : "partidas"}
                      </small>
                    </span>
                    <button onClick={() => settle(l)} disabled={busy}>
                      ✓ Saldar
                    </button>
                  </li>
                ))}
              </ul>
              <div className="balances">
                {summary.people.map((p) => (
                  <span key={p.nombre} className={`balance ${p.saldo < 0 ? "neg" : "pos"}`}>
                    {p.nombre} {p.saldo > 0 ? "+" : ""}
                    {formatMoney(p.saldo)}
                  </span>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {games && (
        <section className="panel">
          <h3>Histórico</h3>
          <div className="theme-tabs">
            {FILTERS.map((f) => (
              <button key={f.id} className={filter === f.id ? "selected" : ""} onClick={() => setFilter(f.id)}>
                {f.label} ({counts[f.id] || 0})
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="muted">No hay partidas aquí.</p>
          ) : (
            <ul className="game-list">
              {shown.map((g) => {
                const status = statusOf(g);
                const players = playersOf(g);
                const winners = g.ganadores.map((id) => g.jugadores[id].nombre);
                return (
                  <li key={g.code} className={open === g.code ? "open" : ""}>
                    <button className="game-summary" onClick={() => setOpen(open === g.code ? null : g.code)}>
                      <span className="game-main">
                        <span>
                          <strong>{formatDate(g.fecha)}</strong> · {g.temaNombre}
                        </span>
                        <small className="muted">
                          {players.length} jugadores · {formatMoney(g.apuesta)} cada uno · bote {formatMoney(pot(g))}
                          {winners.length > 0 && ` · 🏆 ${winners.join(", ")}`}
                        </small>
                      </span>
                      <span className={`badge status-${status}`}>{STATUS_LABEL[status]}</span>
                    </button>
                    {open === g.code && (
                      <div className="game-detail">
                        <HistoryGame game={g} onChange={updateGame} />
                        <div className="actions">
                          <button className="danger" onClick={() => remove(g)}>
                            🗑 Borrar partida
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}

function HistoryGame({ game, onChange }) {
  const ledger = useLedgerGame(game.code, { initial: game });
  return <PlayersPanel code={game.code} ledger={ledger} onChange={onChange} />;
}
