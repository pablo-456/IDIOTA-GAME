/**
 * idiotaRules.js — Reglas de presentación en cliente para el juego IDIOTA.
 * Normaliza 'JOKER' y '🃏' de forma uniforme.
 */

export const IDIOTA_POWER_MAP = Object.freeze({
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
  '2': 99,
  '8': 100,
  JOKER: 101,
  '🃏': 101,
});

export function isIdiotaBurn(value) {
  return value === '8' || value === 'JOKER' || value === '🃏';
}

export function isIdiotaSpecial(value) {
  return value === '2' || isIdiotaBurn(value);
}

export function getPileTopPower(pile) {
  if (!Array.isArray(pile) || pile.length === 0) return 0;
  const top = pile[pile.length - 1];
  if (top.value === '2' || isIdiotaBurn(top.value)) return 0;
  return IDIOTA_POWER_MAP[top.value] ?? 0;
}

export function canPlayAgainstPile(card, pileTopPower, isMyTurn) {
  if (!isMyTurn || !card) return false;
  if (isIdiotaSpecial(card.value)) return true;
  const power = IDIOTA_POWER_MAP[card.value] ?? 0;
  return power >= pileTopPower;
}

/**
 * Ordena cartas de menor a mayor según su poder en Idiota sin mutar el arreglo original.
 * Desempata de forma determinista por palo (`suit`) e identificador (`id`).
 */
export function sortIdiotaCards(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return [];
  return [...cards].sort((a, b) => {
    const powerDiff = (IDIOTA_POWER_MAP[a?.value] ?? 0) - (IDIOTA_POWER_MAP[b?.value] ?? 0);
    if (powerDiff !== 0) return powerDiff;
    const suitDiff = String(a?.suit ?? '').localeCompare(String(b?.suit ?? ''));
    if (suitDiff !== 0) return suitDiff;
    return String(a?.id ?? '').localeCompare(String(b?.id ?? ''));
  });
}

/**
 * Rota la lista de rivales en orden circular de turno empezando por quien juega
 * inmediatamente después de `myId` y excluyendo al jugador local y a los salvados.
 */
export function orderOpponentsByTurn(players, myId) {
  if (!Array.isArray(players) || players.length === 0) return [];
  const myIndex = players.findIndex((p) => p.id === myId);
  const rotated =
    myIndex === -1
      ? players
      : [...players.slice(myIndex + 1), ...players.slice(0, myIndex)];
  return rotated.filter((p) => p.id !== myId && !p.isSaved);
}
