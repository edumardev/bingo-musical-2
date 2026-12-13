import { useMemo, useState } from "react";
import { cardAt, countCards, isMobileCard, CARD_SIZE } from "./lib/combinations";

// Comprueba un cartón por su número. onWinner(número) avisa si ha ganado.
export default function CardChecker({ songs, drawn, onWinner }) {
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
    const number = value.trim() === "" ? null : Number(value);
    setChecked(number);
    const card = number === null ? null : cardAt(ids, number);
    if (card && onWinner && card.every((id) => drawn.includes(id))) onWinner(number);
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
