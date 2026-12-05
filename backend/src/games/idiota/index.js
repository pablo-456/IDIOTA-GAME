/**
 * Definición del módulo de juego IDIOTA para el registro multi-juego.
 */

const IdiotaEngine = require('./IdiotaEngine');

const idiotaGameDefinition = Object.freeze({
  id: 'idiota',
  name: 'Idiota',
  minPlayers: 3,
  maxPlayers: 7,
  turnTimeoutMs: 60_000,
  setupTimeoutMs: 60_000,
  createEngine(options = {}) {
    return new IdiotaEngine({
      turnTimeoutMs: 60_000,
      setupTimeoutMs: 60_000,
      ...options,
    });
  },
  fromSnapshot(snapshot, options = {}) {
    return IdiotaEngine.fromSnapshot(snapshot, options);
  },
});

module.exports = { idiotaGameDefinition, IdiotaEngine };
