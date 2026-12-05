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
