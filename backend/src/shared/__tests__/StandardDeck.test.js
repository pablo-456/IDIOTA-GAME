import { describe, it, expect } from 'vitest';
import {
  StandardDeck,
  SUITS,
  VALUES,
  JOKER_VALUE,
  JOKER_SUIT,
} from '../StandardDeck';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('StandardDeck (agnóstico y con IDs opacos)', () => {
  it('expone constantes de palos y valores inmutables', () => {
    expect(Object.isFrozen(SUITS)).toBe(true);
    expect(Object.isFrozen(VALUES)).toBe(true);
    expect(SUITS).toEqual(['♠', '♥', '♦', '♣']);
    expect(VALUES).toEqual(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);
    expect(JOKER_VALUE).toBe('JOKER');
    expect(JOKER_SUIT).toBe('🃏');
  });

  it('genera 52 cartas estándar sin comodines cuando deckCount=1 y jokersPerDeck=0', () => {
    const deck = new StandardDeck({ deckCount: 1, jokersPerDeck: 0, shuffle: false });

    expect(deck.remaining).toBe(52);
    expect(deck.isEmpty).toBe(false);

    const cards = deck.draw(52);
    expect(cards).toHaveLength(52);
    expect(deck.remaining).toBe(0);
    expect(deck.isEmpty).toBe(true);
    expect(cards.some((c) => c.value === JOKER_VALUE)).toBe(false);

    // Cada combinación (value, suit) aparece exactamente una vez
    const combos = new Set(cards.map((c) => `${c.value}|${c.suit}`));
    expect(combos.size).toBe(52);
  });

  it('genera 54 cartas por defecto y 108 cartas con doble baraja y 2 jokers por baraja', () => {
    const singleDeck = new StandardDeck();
    expect(singleDeck.remaining).toBe(54);

    const doubleDeck = new StandardDeck({ deckCount: 2, jokersPerDeck: 2, shuffle: false });
    expect(doubleDeck.remaining).toBe(108);

    const allCards = doubleDeck.draw(108);
    const jokers = allCards.filter((c) => c.value === JOKER_VALUE && c.suit === JOKER_SUIT);
    expect(jokers).toHaveLength(4);

    // Cada carta no joker aparece exactamente 2 veces en doble baraja
    const counts = new Map();
    for (const card of allCards) {
      const key = `${card.value}|${card.suit}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.get(`${JOKER_VALUE}|${JOKER_SUIT}`)).toBe(4);
    for (const suit of SUITS) {
      for (const value of VALUES) {
        expect(counts.get(`${value}|${suit}`)).toBe(2);
      }
    }
  });

  it('mantiene propiedades puramente agnósticas { id, value, suit } sin reglas de juego', () => {
    const deck = new StandardDeck({ deckCount: 1, jokersPerDeck: 2, shuffle: false });
    const cards = deck.draw(54);

    for (const card of cards) {
      expect(Object.keys(card).sort()).toEqual(['id', 'suit', 'value']);
      expect(card).not.toHaveProperty('power');
      expect(card).not.toHaveProperty('type');
      expect(card).not.toHaveProperty('isWild');
    }
  });

  it('RF-09: genera IDs UUID v4 completamente opacos y únicos que no filtran rango ni palo', () => {
    const deck = new StandardDeck({ deckCount: 2, jokersPerDeck: 2 });
    const cards = deck.draw(108);

    const ids = cards.map((c) => c.id);
    expect(new Set(ids).size).toBe(108);

    for (const card of cards) {
      expect(typeof card.id).toBe('string');
      expect(card.id).toMatch(UUID_V4_REGEX);
      expect(card.id).not.toContain(card.suit);
      expect(card.id).not.toContain(JOKER_VALUE);
      expect(card.id.toLowerCase()).not.toContain('joker');
    }
  });

  it('mezcla con Fisher-Yates preservando el multiconjunto y respetando rng inyectado', () => {
    const unshuffled = new StandardDeck({ deckCount: 1, jokersPerDeck: 2, shuffle: false });
    const seq = [0.17, 0.83, 0.42, 0.91, 0.05, 0.64];
    let idx = 0;
    const deterministicRng = () => {
      const val = seq[idx % seq.length];
      idx += 1;
      return val;
    };

    const shuffledA = new StandardDeck({
      deckCount: 1,
      jokersPerDeck: 2,
      shuffle: true,
      rng: deterministicRng,
    });

    idx = 0;
    const shuffledB = new StandardDeck({
      deckCount: 1,
      jokersPerDeck: 2,
      shuffle: true,
      rng: deterministicRng,
    });

    const cardsUnshuffled = unshuffled.draw(54);
    const cardsA = shuffledA.draw(54);
    const cardsB = shuffledB.draw(54);

    // Mismo orden entre dos ejecuciones con el mismo rng determinista
    expect(cardsA.map((c) => `${c.value}|${c.suit}`)).toEqual(
      cardsB.map((c) => `${c.value}|${c.suit}`)
    );

    // Orden distinto al mazo sin mezclar
    expect(cardsA.map((c) => `${c.value}|${c.suit}`)).not.toEqual(
      cardsUnshuffled.map((c) => `${c.value}|${c.suit}`)
    );

    // Mismo multiconjunto sin pérdidas ni duplicados
    const sortedA = cardsA.map((c) => `${c.value}|${c.suit}`).sort();
    const sortedUnshuffled = cardsUnshuffled.map((c) => `${c.value}|${c.suit}`).sort();
    expect(sortedA).toEqual(sortedUnshuffled);
  });

  it('extrae cartas desde el tope con draw(count) y valida límites', () => {
    const deck = new StandardDeck({ deckCount: 1, jokersPerDeck: 0, shuffle: false });
    const lastThreeExpected = deck.toSnapshot().cards.slice(-3);

    const drawn = deck.draw(3);
    expect(drawn).toEqual(lastThreeExpected);
    expect(deck.remaining).toBe(49);

    const defaultSingle = deck.draw();
    expect(defaultSingle).toHaveLength(1);
    expect(deck.remaining).toBe(48);

    expect(deck.draw(0)).toEqual([]);
    expect(deck.remaining).toBe(48);

    expect(() => deck.draw(49)).toThrow();
    expect(() => deck.draw(-1)).toThrow(RangeError);
    expect(() => deck.draw(1.5)).toThrow(RangeError);
  });

  it('valida parámetros del constructor lanzando RangeError ante valores inválidos', () => {
    expect(() => new StandardDeck({ deckCount: 0 })).toThrow(RangeError);
    expect(() => new StandardDeck({ deckCount: -2 })).toThrow(RangeError);
    expect(() => new StandardDeck({ deckCount: 1.5 })).toThrow(RangeError);
    expect(() => new StandardDeck({ jokersPerDeck: -1 })).toThrow(RangeError);
    expect(() => new StandardDeck({ jokersPerDeck: 0.5 })).toThrow(RangeError);
  });

  it('serializa y rehidrata con toSnapshot / fromSnapshot preservando orden e IDs sin mutación compartida', () => {
    const original = new StandardDeck({ deckCount: 1, jokersPerDeck: 2 });
    original.draw(10);

    const snapshot = original.toSnapshot();
    expect(snapshot.cards).toHaveLength(44);

    // Mutar el snapshot externamente no debe afectar al mazo original ni al restaurado
    const restored = StandardDeck.fromSnapshot(snapshot);
    snapshot.cards[0].value = 'MUTATED';
    snapshot.cards.pop();

    expect(original.remaining).toBe(44);
    expect(restored.remaining).toBe(44);

    const originalRest = original.draw(44);
    const restoredRest = restored.draw(44);
    expect(restoredRest).toEqual(originalRest);
    expect(restoredRest[0].value).not.toBe('MUTATED');

    expect(() => StandardDeck.fromSnapshot(null)).toThrow();
    expect(() => StandardDeck.fromSnapshot({})).toThrow();
  });
});
