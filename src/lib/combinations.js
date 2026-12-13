// Un cartón es una combinación de CARD_SIZE canciones. Su número es la posición
// de esa combinación en orden lexicográfico (empezando en 0), el mismo orden que
// usaba la versión anterior al generar todas las combinaciones en memoria, así
// que los números de cartón ya impresos siguen siendo válidos.

export const CARD_SIZE = 10;

export function binomial(n, k) {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= k; i++) {
    result = (result * (n - k + i)) / i;
  }
  return Math.round(result);
}

export function countCards(totalSongs, size = CARD_SIZE) {
  return binomial(totalSongs, size);
}

// Devuelve los elementos de `items` que forman el cartón número `index`,
// sin generar el resto de combinaciones.
export function cardAt(items, index, size = CARD_SIZE) {
  const n = items.length;
  if (!Number.isInteger(index) || index < 0 || index >= binomial(n, size)) {
    return null;
  }
  const card = [];
  let remaining = index;
  let start = 0;
  for (let slot = size; slot > 0; slot--) {
    for (let i = start; i < n; i++) {
      const withThis = binomial(n - i - 1, slot - 1);
      if (remaining < withThis) {
        card.push(items[i]);
        start = i + 1;
        break;
      }
      remaining -= withThis;
    }
  }
  return card;
}

// Los números de cartón se reparten en dos mitades que nunca se pisan:
//  - la primera mitad, [0, printableCards), es para los cartones impresos;
//  - la segunda, [printableCards, total), para los cartones del móvil.
// Así un cartón del móvil nunca puede coincidir con uno impreso desde la app.
export function printableCards(totalSongs) {
  return Math.floor(countCards(totalSongs) / 2);
}

export function isMobileCard(totalSongs, number) {
  return number >= printableCards(totalSongs) && number < countCards(totalSongs);
}

export function randomMobileCard(totalSongs) {
  const first = printableCards(totalSongs);
  const span = countCards(totalSongs) - first;
  const random = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  return first + Math.floor(random * span);
}
