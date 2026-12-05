import { describe, it, expect } from 'vitest';
import {
  ORDINARY_POWER,
  isResetCard,
  isBurnCard,
  getCardPower,
  getPileTopPower,
  canPlayCards,
  pickLowestValidCard,
} from '../idiotaRules';

describe('idiotaRules (reglas puras de Idiota)', () => {
  it('define jerarquía ordinaria exacta sin 2 ni 8', () => {
    expect(ORDINARY_POWER).toEqual({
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
    expect(Object.isFrozen(ORDINARY_POWER)).toBe(true);
    expect(getCardPower('3')).toBeLessThan(getCardPower('4'));
    expect(getCardPower('7')).toBeLessThan(getCardPower('9'));
    expect(getCardPower('K')).toBeLessThan(getCardPower('A'));
    expect(getCardPower('2')).toBe(0);
    expect(getCardPower('8')).toBe(0);
    expect(getCardPower('JOKER')).toBe(0);
  });

  it('identifica correctamente cartas especiales de reset (2) y burn (8 y JOKER)', () => {
    expect(isResetCard('2')).toBe(true);
    expect(isResetCard('8')).toBe(false);
    expect(isResetCard('3')).toBe(false);

    expect(isBurnCard('8')).toBe(true);
    expect(isBurnCard('JOKER')).toBe(true);
    expect(isBurnCard('2')).toBe(false);
    expect(isBurnCard('A')).toBe(false);
  });

  it('calcula getPileTopPower correctamente para pila vacía, tope 2 y tope ordinario', () => {
    expect(getPileTopPower([])).toBe(0);
    expect(getPileTopPower([{ value: 'A' }, { value: '2' }])).toBe(0);
    expect(getPileTopPower([{ value: '4' }, { value: 'K' }])).toBe(13);
    expect(getPileTopPower([{ value: 'A' }])).toBe(14);
  });

  it('valida jugadas simples, múltiples del mismo valor, comodines y rechazos', () => {
    // Vacío o no array
    expect(canPlayCards([], 0).valid).toBe(false);

    // Múltiples del mismo valor >= tope
    const pairTens = [
      { id: '1', value: '10', suit: '♠' },
      { id: '2', value: '10', suit: '♥' },
    ];
    expect(canPlayCards(pairTens, 10)).toEqual({
      valid: true,
      isBurn: false,
      isReset: false,
    });

    // Valores mezclados rechazados
    const mixed = [
      { id: '1', value: '10', suit: '♠' },
      { id: '2', value: 'J', suit: '♥' },
    ];
    expect(canPlayCards(mixed, 3).valid).toBe(false);

    // Ordinaria menor al tope rechazada
    expect(canPlayCards([{ id: '1', value: '9', suit: '♣' }], 11).valid).toBe(false);

    // Comodines 2, 8 y JOKER válidos sobre un As (power 14)
    expect(canPlayCards([{ id: '1', value: '2', suit: '♦' }], 14)).toEqual({
      valid: true,
      isBurn: false,
      isReset: true,
    });
    expect(canPlayCards([{ id: '1', value: '8', suit: '♣' }], 14)).toEqual({
      valid: true,
      isBurn: true,
      isReset: false,
    });
    expect(canPlayCards([{ id: '1', value: 'JOKER', suit: '🃏' }], 14)).toEqual({
      valid: true,
      isBurn: true,
      isReset: false,
    });
  });

  it('pickLowestValidCard prefiere la carta ordinaria válida más baja antes que comodines', () => {
    const hand = [
      { id: 'j', value: 'JOKER', suit: '🃏' },
      { id: '2', value: '2', suit: '♠' },
      { id: '8', value: '8', suit: '♥' },
      { id: 'a', value: 'A', suit: '♣' },
      { id: '6', value: '6', suit: '♦' },
      { id: '9', value: '9', suit: '♠' },
    ];

    // Con tope 7, la menor ordinaria válida es 9 (no el 6, ni el 2/8/JOKER)
    expect(pickLowestValidCard(hand, 7)?.id).toBe('9');

    // Con tope K (13), elige A antes que comodines
    expect(pickLowestValidCard(hand, 13)?.id).toBe('a');

    // Si solo hay comodines y una carta ordinaria inválida (6 vs tope K), prefiere '2' antes que '8' o 'JOKER'
    const onlySpecialsAndLow = [
      { id: 'j', value: 'JOKER', suit: '🃏' },
      { id: '8', value: '8', suit: '♥' },
      { id: '2', value: '2', suit: '♠' },
      { id: '6', value: '6', suit: '♦' },
    ];
    expect(pickLowestValidCard(onlySpecialsAndLow, 13)?.id).toBe('2');

    // Si solo hay '8' y 'JOKER' sobre tope alto, elige '8' antes que 'JOKER'
    const burnOnly = [
      { id: 'j', value: 'JOKER', suit: '🃏' },
      { id: '8', value: '8', suit: '♥' },
    ];
    expect(pickLowestValidCard(burnOnly, 14)?.id).toBe('8');

    // Sin cartas jugables devuelve null
    expect(pickLowestValidCard([{ id: '3', value: '3', suit: '♠' }], 14)).toBeNull();
  });
});
