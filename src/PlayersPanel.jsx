import { useEffect, useRef, useState } from "react";
import { knownNames, rememberNames } from "./lib/useLedgerGame";
import {
  addPlayer,
  debtsOf,
  formatMoney,
  getGame,
  newPlayerId,
  playersOf,
  pot,
  removePlayer,
  setBet,
  setPaid,
  setState,
  setWinners,
  statusOf,
} from "./lib/ledger";

// Jugadores, apuesta, ganadores y deudas de una partida. Se usa durante la
// partida (presentador) y en el histórico.
export default function PlayersPanel({ code, ledger, onChange }) {
  const { game, error, busy, run } = ledger;
  const [name, setName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [bet, setBetText] = useState("");
  const nameInput = useRef(null);

  const apuesta = game?.apuesta;
  useEffect(() => {
    if (apuesta !== undefined) setBetText(String(apuesta).replace(".", ","));
  }, [apuesta]);

  const change = async (fn) => {
    const g = await run(fn);
    if (g && onChange) onChange(g);
  };

  if (!game) {
    return error ? <p className="error">{error}</p> : <p className="muted">Cargando jugadores…</p>;
  }

  const players = playersOf(game);
  const closed = game.estado === "cerrada";
  const debts = debtsOf(game);
  const status = statusOf(game);

  const add = (e) => {
    e.preventDefault();
    const nombre = name.trim();
    if (!nombre) return;
    const carton = cardNumber.trim() === "" ? null : Number(cardNumber);
    if (players.some((p) => p.nombre.trim().toLowerCase() === nombre.toLowerCase()) &&
        !window.confirm(`Ya hay alguien llamado «${nombre}». ¿Añadirlo otra vez?`)) {
      return;
    }
    rememberNames([nombre]);
    setName("");
    setCardNumber("");
    nameInput.current?.focus();
    change(() => addPlayer(code, newPlayerId(), { nombre, origen: "manual", carton }));
  };

  const saveBet = () => {
    const value = Number(bet.replace(",", "."));
    if (!Number.isFinite(value) || value < 0) {
      setBetText(String(game.apuesta).replace(".", ","));
      return;
    }
    if (value !== game.apuesta) {
      localStorage.setItem("bingo-musical:apuesta", String(value));
      change(() => setBet(code, Math.round(value * 100) / 100));
    }
  };

  // Se parte de la partida recién leída para no perder un ganador marcado
  // justo antes (dos toques seguidos o desde otro dispositivo).
  const toggleWinner = (id) =>
    change(async () => {
      const fresh = (await getGame(code)) || game;
      const ganadores = fresh.ganadores.includes(id) ? fresh.ganadores.filter((g) => g !== id) : [...fresh.ganadores, id];
      return setWinners(code, ganadores);
    });

  const remove = (p) => {
    if (window.confirm(`¿Quitar a ${p.nombre} de la partida?`)) change(() => removePlayer(code, p.id));
  };

  return (
    <div className="players">
      <div className="bet-row">
        <label>
          Apuesta por jugador
          <span className="money-input">
            <input
              inputMode="decimal"
              value={bet}
              onChange={(e) => setBetText(e.target.value)}
              onBlur={saveBet}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              disabled={closed}
            />
            €
          </span>
        </label>
        <span className="pot">
          Bote: <strong>{formatMoney(pot(game))}</strong>
        </span>
      </div>

      {players.length === 0 ? (
        <p className="muted">Aún no hay nadie. Los que abren el QR en el móvil aparecen solos; a los de cartón de papel añádelos aquí.</p>
      ) : (
        <ul className="player-list">
          {players.map((p) => {
            const winner = game.ganadores.includes(p.id);
            return (
              <li key={p.id} className={winner ? "winner" : ""}>
                <span className="player-name">
                  {p.origen === "movil" ? "📱" : "🎟️"} {p.nombre}
                  {p.carton !== null && p.carton !== undefined && (
                    <small className="muted"> · nº {Number(p.carton).toLocaleString("es-ES")}</small>
                  )}
                </span>
                <button
                  className={winner ? "primary" : ""}
                  onClick={() => toggleWinner(p.id)}
                  disabled={busy || closed}
                  aria-pressed={winner}
                  title="Marcar como ganador"
                >
                  🏆{winner ? " Ganador" : ""}
                </button>
                {!closed && (
                  <button className="danger" onClick={() => remove(p)} disabled={busy} title="Quitar">
                    ✕
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!closed && (
        <form className="add-player" onSubmit={add}>
          <input
            ref={nameInput}
            placeholder="Nombre (cartón de papel)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            list="nombres-conocidos"
            autoComplete="off"
          />
          <input
            type="number"
            inputMode="numeric"
            placeholder="Nº cartón (opcional)"
            value={cardNumber}
            onChange={(e) => setCardNumber(e.target.value)}
          />
          <button type="submit" disabled={!name.trim()}>
            ➕ Añadir
          </button>
          <datalist id="nombres-conocidos">
            {knownNames().map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </form>
      )}

      {!closed && (
        <div className="actions">
          <button
            className="primary"
            disabled={busy || !game.ganadores.length}
            onClick={() => change(() => setState(code, "cerrada"))}
            title={game.ganadores.length ? "" : "Marca primero al ganador o ganadores con 🏆"}
          >
            💰 Cerrar y repartir el bote
          </button>
        </div>
      )}

      {closed && (
        <div className="debts">
          <h3>
            Deudas{" "}
            <span className={`badge status-${status}`}>{status === "saldada" ? "Saldada" : "Pendiente"}</span>
          </h3>
          {debts.length === 0 ? (
            <p className="muted">Nadie debe nada en esta partida.</p>
          ) : (
            <ul className="debt-list">
              {debts.map((d) => (
                <li key={d.key} className={d.pagado ? "paid" : ""}>
                  <label>
                    <input
                      type="checkbox"
                      checked={d.pagado}
                      disabled={busy}
                      onChange={(e) => change(() => setPaid(code, [d.key], e.target.checked))}
                    />
                    <span>
                      <strong>{d.deNombre}</strong> debe <strong>{formatMoney(d.importe)}</strong> a <strong>{d.aNombre}</strong>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="actions">
            {debts.some((d) => !d.pagado) && (
              <button disabled={busy} onClick={() => change(() => setPaid(code, debts.map((d) => d.key), true))}>
                ✓ Marcar todo pagado
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => {
                if (window.confirm("¿Reabrir la partida para cambiar jugadores, apuesta o ganadores?")) {
                  change(() => setState(code, "abierta"));
                }
              }}
            >
              ✎ Reabrir
            </button>
          </div>
        </div>
      )}

      {error && <p className="error">{error}</p>}
    </div>
  );
}
