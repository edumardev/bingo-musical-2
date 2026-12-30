import { useCallback, useEffect, useMemo, useState } from "react";
import PlayersPanel from "./PlayersPanel";
import { useLedgerGame } from "./lib/useLedgerGame";
import {
  applySettled,
  deleteGame,
  deleteSettlement,
  formatMoney,
  listGames,
  listSettlements,
  payTransfer,
  pendingSummary,
  playersOf,
  pot,
  statusOf,
} from "./lib/ledger";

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
  const [settlements, setSettlements] = useState([]);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("todas");
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      let list = (await listGames()).filter((g) => Object.keys(g.jugadores).length);
      let paid = await listSettlements();
      // Deudas que ya se compensan entre sí (o con pagos hechos) se saldan solas.
      if (pendingSummary(list, paid).settledDebts.length) {
        await applySettled(list, paid);
        list = (await listGames()).filter((g) => Object.keys(g.jugadores).length);
        paid = await listSettlements();
      }
      setGames(list);
      setSettlements(paid);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const summary = useMemo(() => (games ? pendingSummary(games, settlements) : null), [games, settlements]);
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

  const pay = async (t) => {
    if (!window.confirm(`¿${t.de} ya ha pagado ${formatMoney(t.importe)} a ${t.a}?`)) return;
    setBusy(true);
    try {
      await payTransfer(games, settlements, t);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const undoPayment = async (st) => {
    if (!window.confirm(`¿Quitar el pago de ${formatMoney(st.importe)} de ${st.de} a ${st.a}?`)) return;
    setBusy(true);
    try {
      await deleteSettlement(st.id);
      await load();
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
          {summary.transfers.length === 0 ? (
            <p className="muted">Nadie debe nada. 🎉</p>
          ) : (
            <>
              <p className="muted small">Lo mínimo que hay que pagar para quedar todos en paz, sumando todas las partidas sin saldar.</p>
              <ul className="debt-list">
                {summary.transfers.map((t) => (
                  <li key={t.id}>
                    <span>
                      <strong>{t.de}</strong> paga <strong>{formatMoney(t.importe)}</strong> a <strong>{t.a}</strong>
                    </span>
                    <button onClick={() => pay(t)} disabled={busy}>
                      ✓ Pagado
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
          {settlements.length > 0 && (
            <div className="payments">
              <h4>Pagos ya hechos</h4>
              <ul className="debt-list">
                {settlements.map((st) => (
                  <li key={st.id} className="paid-payment">
                    <span>
                      {st.de} pagó {formatMoney(st.importe)} a {st.a}
                    </span>
                    <button className="link" onClick={() => undoPayment(st)} disabled={busy}>
                      Deshacer
                    </button>
                  </li>
                ))}
              </ul>
              <p className="muted small">Las partidas pasan a «saldadas» cuando todos los que se deben entre sí quedan a cero.</p>
            </div>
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
