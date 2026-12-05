/**
 * StandardDeck.js — Generador puro y agnóstico de barajas estándar con IDs opacos.
 *
 * No conoce reglas de ningún juego específico (no asigna poderes, resets ni burns).
 * Cada carta posee únicamente { id, value, suit }, usando UUID v4 opaco para
 * impedir que el cliente deduzca cartas ocultas a partir de su identificador.
 */

const crypto = require('crypto');

/** Palos estándar de la baraja francesa */
const SUITS = Object.freeze(['♠', '♥', '♦', '♣']);

/** Valores estándar de la baraja francesa en orden canónico */
const VALUES = Object.freeze(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);

/** Valor y palo canónicos para los comodines */
const JOKER_VALUE = 'JOKER';
const JOKER_SUIT = '🃏';

/**
 * Construye una carta agnóstica con identificador opaco.
 * @param {string} value
 * @param {string} suit
 * @returns {{ id: string, value: string, suit: string }}
 */
function createOpaqueCard(value, suit) {
  return {
    id: crypto.randomUUID(),
    value,
    suit,
  };
}

class StandardDeck {
  /**
   * @param {object} [options]
   * @param {number} [options.deckCount=1] - Cantidad de barajas de 52 cartas (>= 1)
   * @param {number} [options.jokersPerDeck=2] - Comodines añadidos por baraja (>= 0)
   * @param {boolean} [options.shuffle=true] - Si mezcla automáticamente al construir
   * @param {() => number} [options.rng=Math.random] - Generador pseudoaleatorio [0, 1)
   * @param {Array<{ id: string, value: string, suit: string }> | null} [options.cards=null] - Cartas preexistentes (para rehidratación)
   */
  constructor({
    deckCount = 1,
    jokersPerDeck = 2,
    shuffle = true,
    rng = Math.random,
    cards = null,
  } = {}) {
    if (typeof rng !== 'function') {
      throw new TypeError('rng debe ser una función que retorne números en [0, 1).');
    }
    this._rng = rng;

    if (cards !== null) {
      if (!Array.isArray(cards)) {
        throw new TypeError('cards debe ser un arreglo válido.');
      }
      this.cards = cards.map((c) => ({
        id: String(c.id),
        value: String(c.value),
        suit: String(c.suit),
      }));
      if (shuffle) {
        this.shuffle();
      }
      return;
    }

    if (!Number.isInteger(deckCount) || deckCount < 1) {
      throw new RangeError('deckCount debe ser un entero mayor o igual a 1.');
    }
    if (!Number.isInteger(jokersPerDeck) || jokersPerDeck < 0) {
      throw new RangeError('jokersPerDeck debe ser un entero mayor o igual a 0.');
    }

    this.cards = this._buildDeck(deckCount, jokersPerDeck);
    if (shuffle) {
      this.shuffle();
    }
  }

  /**
   * Construye las cartas en memoria sin mezclar.
   * @param {number} deckCount
   * @param {number} jokersPerDeck
   * @returns {Array<{ id: string, value: string, suit: string }>}
   * @private
   */
  _buildDeck(deckCount, jokersPerDeck) {
    const deck = [];
    for (let d = 0; d < deckCount; d += 1) {
      for (const suit of SUITS) {
        for (const value of VALUES) {
          deck.push(createOpaqueCard(value, suit));
        }
      }
      for (let j = 0; j < jokersPerDeck; j += 1) {
        deck.push(createOpaqueCard(JOKER_VALUE, JOKER_SUIT));
      }
    }
    return deck;
  }

  /**
   * Mezcla el mazo in-place mediante Fisher-Yates (Knuth Shuffle).
   * @returns {this}
   */
  shuffle() {
    for (let i = this.cards.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this._rng() * (i + 1));
      [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    }
    return this;
  }

  /**
   * Extrae `count` cartas desde el tope del mazo.
   * @param {number} [count=1]
   * @returns {Array<{ id: string, value: string, suit: string }>}
   */
  draw(count = 1) {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError('count debe ser un entero mayor o igual a 0.');
    }
    if (count > this.cards.length) {
      throw new Error(
        `No hay suficientes cartas en el mazo. Disponibles: ${this.cards.length}, solicitadas: ${count}.`
      );
    }
    if (count === 0) return [];
    return this.cards.splice(this.cards.length - count, count);
  }

  /** Cantidad de cartas restantes en el mazo. */
  get remaining() {
    return this.cards.length;
  }

  /** Indica si el mazo está vacío. */
  get isEmpty() {
    return this.cards.length === 0;
  }

  /**
   * Genera una copia serializable del estado actual del mazo para snapshots.
   * @returns {{ cards: Array<{ id: string, value: string, suit: string }> }}
   */
  toSnapshot() {
    return {
      cards: this.cards.map((c) => ({ ...c })),
    };
  }

  /**
   * Rehidrata un mazo desde un snapshot preservando exactamente el orden y los IDs.
   * @param {{ cards: Array<{ id: string, value: string, suit: string }> }} snapshot
   * @returns {StandardDeck}
   */
  static fromSnapshot(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.cards)) {
      throw new TypeError('Snapshot inválido: se requiere snapshot.cards como arreglo.');
    }
    return new StandardDeck({ cards: snapshot.cards, shuffle: false });
  }
}

module.exports = {
  StandardDeck,
  SUITS,
  VALUES,
  JOKER_VALUE,
  JOKER_SUIT,
};
