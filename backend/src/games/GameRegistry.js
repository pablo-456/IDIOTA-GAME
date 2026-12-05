/**
 * GameRegistry.js — Fábrica y registro polimórfico de juegos disponibles.
 *
 * Permite registrar e instanciar juegos de forma desacoplada (OCP + DIP),
 * de modo que la plataforma (`Room` / `RoomManager`) nunca conozca implementaciones concretas.
 */

const { idiotaGameDefinition } = require('./idiota');

class GameRegistry {
  constructor() {
    this._games = new Map();
  }

  /**
   * Registra la definición de un juego.
   * @param {object} definition
   */
  register(definition) {
    if (
      !definition ||
      typeof definition.id !== 'string' ||
      !definition.id.trim() ||
      typeof definition.name !== 'string' ||
      !Number.isInteger(definition.minPlayers) ||
      !Number.isInteger(definition.maxPlayers) ||
      typeof definition.createEngine !== 'function' ||
      typeof definition.fromSnapshot !== 'function'
    ) {
      throw new TypeError('Definición de juego inválida para GameRegistry.');
    }

    if (this._games.has(definition.id)) {
      throw new Error(`El juego '${definition.id}' ya está registrado.`);
    }

    this._games.set(definition.id, definition);
    return this;
  }

  has(gameType) {
    return this._games.has(gameType);
  }

  get(gameType) {
    return this._games.get(gameType) ?? null;
  }

  list() {
    return Array.from(this._games.values()).map((g) => ({
      id: g.id,
      name: g.name,
      minPlayers: g.minPlayers,
      maxPlayers: g.maxPlayers,
    }));
  }
}

function createDefaultRegistry() {
  return new GameRegistry().register(idiotaGameDefinition);
}

module.exports = {
  GameRegistry,
  createDefaultRegistry,
};
