import { describe, it, expect } from 'vitest';
import { sortIdiotaCards, orderOpponentsByTurn } from '../idiotaRules';

describe('idiotaRules — sortIdiotaCards', () => {
  it('ordena cartas de menor a mayor según el poder en Idiota (3..A < 2 < 8 < JOKER)', () => {
    const input = [
      { id: 'c8', value: '8', suit: '♠' },
      { id: 'cj', value: 'JOKER', suit: '🃏' },
      { id: 'ca', value: 'A', suit: '♥' },
      { id: 'c3', value: '3', suit: '♦' },
      { id: 'c2', value: '2', suit: '♣' },
      { id: 'ck', value: 'K', suit: '♠' },
      { id: 'c10', value: '10', suit: '♥' },
      { id: 'cq', value: 'Q', suit: '♦' },
      { id: 'c7', value: '7', suit: '♣' },
      { id: 'cjoker2', value: '🃏', suit: '🃏' },
      { id: 'c4', value: '4', suit: '♠' },
      { id: 'c9', value: '9', suit: '♥' },
      { id: 'cjval', value: 'J', suit: '♦' },
      { id: 'c6', value: '6', suit: '♣' },
      { id: 'c5', value: '5', suit: '♠' },
    ];

    const sorted = sortIdiotaCards(input);
    expect(sorted.map((c) => c.value)).toEqual([
      '3',
      '4',
      '5',
      '6',
      '7',
      '9',
      '10',
      'J',
      'Q',
      'K',
      'A',
      '2',
      '8',
      'JOKER',
      '🃏',
    ]);
  });

  it('agrupa cartas del mismo valor juntas con desempate determinista por suit e id', () => {
    const input = [
      { id: 'k2', value: 'K', suit: '♥' },
      { id: '7b', value: '7', suit: '♠' },
      { id: '7a', value: '7', suit: '♣' },
      { id: 'k1', value: 'K', suit: '♣' },
    ];

    const sorted = sortIdiotaCards(input);
    expect(sorted.map((c) => c.value)).toEqual(['7', '7', 'K', 'K']);
    expect(sorted[0].id).toBe(
      String('♣').localeCompare('♠') <= 0 ? '7a' : '7b'
    );
  });

  it('no muta el arreglo original recibido', () => {
    const original = [
      { id: 'c2', value: '2', suit: '♠' },
      { id: 'c3', value: '3', suit: '♦' },
    ];
    const snapshot = [...original];

    const sorted = sortIdiotaCards(original);
    expect(sorted).not.toBe(original);
    expect(original).toEqual(snapshot);
    expect(sorted.map((c) => c.id)).toEqual(['c3', 'c2']);
  });

  it('maneja entradas vacías, null o undefined devolviendo []', () => {
    expect(sortIdiotaCards([])).toEqual([]);
    expect(sortIdiotaCards(null)).toEqual([]);
    expect(sortIdiotaCards(undefined)).toEqual([]);
  });
});

describe('idiotaRules — orderOpponentsByTurn', () => {
  const players = [
    { id: 'A', username: 'Ana', isSaved: false },
    { id: 'B', username: 'Beto', isSaved: false },
    { id: 'C', username: 'Carlos', isSaved: false },
    { id: 'D', username: 'Diana', isSaved: false },
    { id: 'E', username: 'Elena', isSaved: false },
    { id: 'F', username: 'Fabián', isSaved: false },
  ];

  it('rota los rivales desde el jugador siguiente al local hasta el anterior al local', () => {
    const ordered = orderOpponentsByTurn(players, 'C');
    expect(ordered.map((p) => p.id)).toEqual(['D', 'E', 'F', 'A', 'B']);
  });

  it('excluye jugadores salvados preservando el orden circular del resto', () => {
    const withSaved = players.map((p) =>
      p.id === 'E' || p.id === 'A' ? { ...p, isSaved: true } : p
    );
    const ordered = orderOpponentsByTurn(withSaved, 'C');
    expect(ordered.map((p) => p.id)).toEqual(['D', 'F', 'B']);
  });

  it('funciona cuando el jugador local es el primero (índice 0)', () => {
    const ordered = orderOpponentsByTurn(players, 'A');
    expect(ordered.map((p) => p.id)).toEqual(['B', 'C', 'D', 'E', 'F']);
  });

  it('funciona cuando el jugador local es el último de la mesa', () => {
    const ordered = orderOpponentsByTurn(players, 'F');
    expect(ordered.map((p) => p.id)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('maneja myId no encontrado y entradas vacías o inválidas', () => {
    expect(orderOpponentsByTurn(players, 'Z').map((p) => p.id)).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
    ]);
    expect(orderOpponentsByTurn([], 'A')).toEqual([]);
    expect(orderOpponentsByTurn(null, 'A')).toEqual([]);
  });
});
