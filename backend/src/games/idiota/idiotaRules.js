/**
 * idiotaRules.js — Reglas puras y sin estado del juego IDIOTA.
 *
 * Jerarquía ordinaria: 3 < 4 < 5 < 6 < 7 < 9 < 10 < J(11) < Q(12) < K(13) < A(14).
 * Cartas especiales:
 *   - '2'     : reset (se juega sobre cualquier carta y baja el poder requerido a 0).
 *   - '8'     : burn  (quema la pila y otorga turno extra).
 *   - 'JOKER' : burn  (quema la pila y otorga turno extra).
 * Nota: No existe regla de quemar por cuatro cartas iguales consecutivas.
 */

const { JOKER_VALUE } = require('../../shared/StandardDeck');

const ORDINARY_POWER = Object.freeze({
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
});

/** @param {string} value */
function isResetCard(value) {
  return value === '2';
}

/** @param {string} value */
function isBurnCard(value) {
  return value === '8' || value === JOKER_VALUE;
}

/**
 * Poder numérico de comparación para cartas ordinarias (0 para comodines/desconocidas).
 * @param {string} value
 * @returns {number}
 */
function getCardPower(value) {
  return ORDINARY_POWER[value] ?? 0;
}

/**
 * Poder mínimo requerido por la carta superior actual de la pila.
 * @param {Array<{ value: string }>} pile
 * @returns {number}
 */
function getPileTopPower(pile) {
  if (!Array.isArray(pile) || pile.length === 0) return 0;
  const top = pile[pile.length - 1];
  if (isResetCard(top.value) || isBurnCard(top.value)) return 0;
  return getCardPower(top.value);
}

/**
 * Valida si un conjunto de cartas puede jugarse contra `pileTopPower`.
 * @param {Array<{ value: string }>} cards
 * @param {number} pileTopPower
 * @returns {{ valid: boolean, error?: string, isBurn?: boolean, isReset?: boolean }}
 */
function canPlayCards(cards, pileTopPower) {
  if (!Array.isArray(cards) || cards.length === 0) {
    return { valid: false, error: 'Debes jugar al menos una carta.' };
  }

  const playValue = cards[0].value;
  if (cards.some((c) => c.value !== playValue)) {
    return { valid: false, error: 'Todas las cartas jugadas deben tener el mismo valor.' };
  }

  const burn = isBurnCard(playValue);
  const reset = isResetCard(playValue);

  if (!burn && !reset) {
    const power = getCardPower(playValue);
    if (power < pileTopPower) {
      return {
        valid: false,
        error: `No puedes jugar ${playValue} sobre una pila con poder ${pileTopPower}.`,
      };
    }
  }

  return { valid: true, isBurn: burn, isReset: reset };
}

/**
 * Selecciona la carta válida de menor impacto para desbloquear turnos AFK.
 * Prioriza ordinarias válidas de menor poder; si no hay, '2', luego '8' y al final 'JOKER'.
 * @param {Array<{ id: string, value: string }>} cards
 * @param {number} pileTopPower
 * @returns {{ id: string, value: string } | null}
 */
function pickLowestValidCard(cards, pileTopPower) {
  if (!Array.isArray(cards) || cards.length === 0) return null;

  const validOrdinary = cards
    .filter((c) => !isResetCard(c.value) && !isBurnCard(c.value))
    .filter((c) => getCardPower(c.value) >= pileTopPower)
    .sort((a, b) => getCardPower(a.value) - getCardPower(b.value));

  if (validOrdinary.length > 0) return validOrdinary[0];

  const resetCard = cards.find((c) => isResetCard(c.value));
  if (resetCard) return resetCard;

  const eightCard = cards.find((c) => c.value === '8');
  if (eightCard) return eightCard;

  return cards.find((c) => c.value === JOKER_VALUE) ?? null;
}

module.exports = {
  ORDINARY_POWER,
  isResetCard,
  isBurnCard,
  getCardPower,
  getPileTopPower,
  canPlayCards,
  pickLowestValidCard,
};
