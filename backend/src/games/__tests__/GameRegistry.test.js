import { describe, it, expect } from 'vitest';
import { GameRegistry, createDefaultRegistry } from '../GameRegistry';

describe('GameRegistry (fábrica polimórfica de juegos)', () => {
  it('registra, consulta y lista definiciones de juegos válidos', () => {
    const registry = new GameRegistry();
    const mockDef = {
      id: 'terna-cuarta',
      name: 'Terna y Cuarta',
      minPlayers: 2,
      maxPlayers: 6,
      createEngine: () => ({}),
      fromSnapshot: () => ({}),
    };

    registry.register(mockDef);

    expect(registry.has('terna-cuarta')).toBe(true);
    expect(registry.has('inexistente')).toBe(false);
    expect(registry.get('terna-cuarta')).toBe(mockDef);
    expect(registry.list()).toHaveLength(1);

    expect(() => registry.register(mockDef)).toThrow();
    expect(() => registry.register({ id: 'roto' })).toThrow();
  });

  it('createDefaultRegistry incluye idiota con límites 3..7 y crea motores funcionales', () => {
    const registry = createDefaultRegistry();

    expect(registry.has('idiota')).toBe(true);
    const idiota = registry.get('idiota');
    expect(idiota.name).toBe('Idiota');
    expect(idiota.minPlayers).toBe(3);
    expect(idiota.maxPlayers).toBe(7);

    const engine = idiota.createEngine();
    expect(typeof engine.start).toBe('function');
    expect(typeof engine.handleCommand).toBe('function');
    expect(typeof engine.getPublicView).toBe('function');
    expect(typeof engine.getPrivateView).toBe('function');
    expect(typeof engine.toSnapshot).toBe('function');
    expect(typeof idiota.fromSnapshot).toBe('function');
  });
});
