/**
 * Room.js — Entidad agnóstica de sala para la plataforma multi-juego.
 *
 * Gestiona la identidad de dominio inmutable (playerId != socketId),
 * el ciclo LOBBY → ENGINE → FINISHED, el TurnTimer y la serialización a snapshots.
 * No importa ni conoce reglas concretas de ningún juego.
 */

const crypto = require('crypto');
const TurnTimer = require('./TurnTimer');

class Room {
  /**
   * @param {object} params
   * @param {string} params.roomId
   * @param {object} params.gameDefinition
   * @param {boolean} [params.isPublic=false]
   * @param {number} [params.createdAt]
   * @param {number} [params.updatedAt]
   */
  constructor({
    roomId,
    gameDefinition,
    isPublic = false,
    createdAt = Date.now(),
    updatedAt = Date.now(),
  }) {
    this.id = roomId;
    this.gameDefinition = gameDefinition;
    this.gameType = gameDefinition.id;
    this.isPublic = Boolean(isPublic);
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;

    /** @type {Array<{ playerId: string, username: string, sessionToken: string, socketId: string|null, isConnected: boolean }>} */
    this.players = [];
    this.engine = null;
    this.timer = new TurnTimer();
  }

  get status() {
    return this.engine ? this.engine.status : 'LOBBY';
  }

  get hostPlayer() {
    return this.players[0] ?? null;
  }

  /**
   * Añade un jugador nuevo en estado LOBBY asignando playerId y sessionToken inmutables.
   * @param {string} socketId
   * @param {string} username
   */
  addPlayer(socketId, username) {
    if (this.status !== 'LOBBY') {
      return { success: false, error: 'La partida ya ha comenzado; no puedes unirte.' };
    }
    if (this.players.length >= this.gameDefinition.maxPlayers) {
      return {
        success: false,
        error: `La sala está llena (máximo ${this.gameDefinition.maxPlayers} jugadores).`,
      };
    }
    if (socketId && this.players.some((p) => p.socketId === socketId)) {
      return { success: false, error: 'Ya estás conectado en esta sala.' };
    }

    const player = {
      playerId: crypto.randomUUID(),
      username,
      sessionToken: crypto.randomUUID(),
      socketId,
      isConnected: Boolean(socketId),
    };
    this.players.push(player);
    this.updatedAt = Date.now();

    return { success: true, player };
  }

  findPlayerById(playerId) {
    return this.players.find((p) => p.playerId === playerId) ?? null;
  }

  findPlayerBySocket(socketId) {
    if (!socketId) return null;
    return this.players.find((p) => p.socketId === socketId) ?? null;
  }

  findPlayerByToken(sessionToken) {
    if (!sessionToken) return null;
    return this.players.find((p) => p.sessionToken === sessionToken) ?? null;
  }

  markDisconnected(playerId) {
    const player = this.findPlayerById(playerId);
    if (!player) return { success: false, advanceTurn: false, nextTimer: null };

    player.isConnected = false;
    player.socketId = null;
    this.updatedAt = Date.now();

    if (this.engine) {
      const outcome = this.engine.onPlayerConnectivityChanged(playerId, false);
      return {
        success: true,
        advanceTurn: Boolean(outcome?.advanceTurn),
        nextTimer: outcome?.nextTimer ?? null,
      };
    }

    return { success: true, advanceTurn: false, nextTimer: null };
  }

  reattachSocket(playerId, newSocketId) {
    const player = this.findPlayerById(playerId);
    if (!player) {
      return { success: false, error: 'Jugador no encontrado en la sala.' };
    }
    if (this.players.some((p) => p.socketId === newSocketId && p !== player)) {
      return { success: false, error: 'Conflicto de identidad de socket.' };
    }

    player.socketId = newSocketId;
    player.isConnected = true;
    this.updatedAt = Date.now();

    if (this.engine) {
      this.engine.onPlayerConnectivityChanged(playerId, true);
    }

    return { success: true, player };
  }

  removePlayer(playerId) {
    const idx = this.players.findIndex((p) => p.playerId === playerId);
    if (idx === -1) return { success: false, advanceTurn: false, events: [], nextTimer: null };

    this.players.splice(idx, 1);
    this.updatedAt = Date.now();

    if (this.players.length === 0) {
      this.timer.cancel();
      return { success: true, advanceTurn: false, events: [], nextTimer: null };
    }

    if (this.engine) {
      const outcome = this.engine.onPlayerRemoved(playerId);
      if (this.engine.status === 'FINISHED') {
        this.timer.cancel();
      }
      return {
        success: true,
        advanceTurn: Boolean(outcome?.advanceTurn),
        events: outcome?.events ?? [],
        nextTimer: outcome?.nextTimer ?? null,
      };
    }

    return { success: true, advanceTurn: false, events: [], nextTimer: null };
  }

  /**
   * Inicia la partida creando una instancia fresca del GameEngine correspondiente.
   * @param {string} actorPlayerId
   * @param {(timerType: string) => void} [onTimerExpire]
   */
  startGame(actorPlayerId, onTimerExpire) {
    if (this.status !== 'LOBBY') {
      return { success: false, error: 'La sala no está en estado LOBBY.' };
    }
    if (this.hostPlayer?.playerId !== actorPlayerId) {
      return { success: false, error: 'Solo el anfitrión puede iniciar la partida.' };
    }
    if (this.players.length < this.gameDefinition.minPlayers) {
      return {
        success: false,
        error: `Se necesitan al menos ${this.gameDefinition.minPlayers} jugadores. Hay ${this.players.length}.`,
      };
    }

    const engine = this.gameDefinition.createEngine();
    const startRes = engine.start(
      this.players.map((p) => ({ playerId: p.playerId, username: p.username }))
    );

    if (!startRes.ok) {
      return { success: false, error: startRes.error };
    }

    this.engine = engine;
    this.updatedAt = Date.now();
    this._syncTimer(startRes.nextTimer, onTimerExpire);

    return {
      success: true,
      events: startRes.events ?? [],
    };
  }

  /**
   * Enruta un comando de juego hacia el GameEngine activo.
   * @param {string} playerId
   * @param {object} command
   * @param {(timerType: string) => void} [onTimerExpire]
   */
  handleCommand(playerId, command, onTimerExpire) {
    if (!this.engine) {
      return { success: false, error: 'La partida aún no ha comenzado.' };
    }
    if (!this.findPlayerById(playerId)) {
      return { success: false, error: 'No perteneces a esta sala.' };
    }

    const result = this.engine.handleCommand(playerId, command);
    if (!result.ok) {
      return { success: false, error: result.error };
    }

    this.updatedAt = Date.now();
    this._syncTimer(result.nextTimer, onTimerExpire);

    return {
      success: true,
      events: result.events ?? [],
    };
  }

  /**
   * Ejecuta el desbloqueo del motor cuando expira un temporizador.
   * @param {string} timerType
   * @param {(timerType: string) => void} [onTimerExpire]
   */
  handleTimerExpired(timerType, onTimerExpire) {
    if (!this.engine) {
      return { success: false, error: 'No hay motor activo en la sala.' };
    }

    const result = this.engine.onTimerExpired(timerType);
    if (!result.ok) {
      return { success: false, error: result.error };
    }

    this.updatedAt = Date.now();
    this._syncTimer(result.nextTimer, onTimerExpire);

    return {
      success: true,
      events: result.events ?? [],
    };
  }

  /**
   * Reinicia una partida finalizada al estado LOBBY conservando a los jugadores (revancha).
   * @param {string} actorPlayerId
   */
  playAgain(actorPlayerId) {
    if (this.status !== 'FINISHED') {
      return { success: false, error: 'La partida aún no ha terminado.' };
    }
    if (this.hostPlayer?.playerId !== actorPlayerId) {
      return { success: false, error: 'Solo el anfitrión puede reiniciar la sala.' };
    }

    this.timer.cancel();
    this.engine = null;
    this.updatedAt = Date.now();

    return { success: true };
  }

  /**
   * Sincroniza el TurnTimer según el descriptor `nextTimer` devuelto por el motor.
   * @param {{ type: string, durationMs: number } | null | undefined} nextTimer
   * @param {(timerType: string) => void} [onTimerExpire]
   */
  syncTimer(nextTimer, onTimerExpire) {
    this._syncTimer(nextTimer, onTimerExpire);
  }

  _syncTimer(nextTimer, onTimerExpire) {
    if (this.status === 'FINISHED' || this.status === 'LOBBY') {
      this.timer.cancel();
      return;
    }
    if (nextTimer && typeof nextTimer.type === 'string' && nextTimer.durationMs > 0) {
      this.timer.schedule(nextTimer.type, nextTimer.durationMs, onTimerExpire);
    }
  }

  getPublicState() {
    const hostId = this.hostPlayer?.playerId ?? null;
    return {
      roomId: this.id,
      gameType: this.gameType,
      gameName: this.gameDefinition.name,
      minPlayers: this.gameDefinition.minPlayers,
      maxPlayers: this.gameDefinition.maxPlayers,
      isPublic: this.isPublic,
      status: this.status,
      hostPlayerId: hostId,
      timer: this.timer.getState(),
      players: this.players.map((p) => ({
        id: p.playerId,
        username: p.username,
        isConnected: p.isConnected,
        isHost: p.playerId === hostId,
      })),
      engine: this.engine ? this.engine.getPublicView() : null,
    };
  }

  getPrivateState(playerId) {
    return {
      ...this.getPublicState(),
      myPlayerId: playerId,
      engine: this.engine ? this.engine.getPrivateView(playerId) : null,
    };
  }

  toSnapshot() {
    return {
      roomId: this.id,
      gameType: this.gameType,
      isPublic: this.isPublic,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      players: this.players.map((p) => ({
        playerId: p.playerId,
        username: p.username,
        sessionToken: p.sessionToken,
        isConnected: p.isConnected,
      })),
      engineState: this.engine ? this.engine.toSnapshot() : null,
    };
  }

  static fromSnapshot(snapshot, gameRegistry) {
    if (!snapshot || !snapshot.roomId || !snapshot.gameType) {
      throw new TypeError('Snapshot de sala inválido.');
    }

    const gameDefinition = gameRegistry.get(snapshot.gameType);
    if (!gameDefinition) {
      throw new Error(`Juego '${snapshot.gameType}' no registrado para rehidratar sala.`);
    }

    const room = new Room({
      roomId: snapshot.roomId,
      gameDefinition,
      isPublic: Boolean(snapshot.isPublic),
      createdAt: snapshot.createdAt ?? Date.now(),
      updatedAt: snapshot.updatedAt ?? Date.now(),
    });

    room.players = (snapshot.players ?? []).map((p) => ({
      playerId: p.playerId,
      username: p.username,
      sessionToken: p.sessionToken,
      socketId: null,
      isConnected: false,
    }));

    if (snapshot.engineState) {
      room.engine = gameDefinition.fromSnapshot(snapshot.engineState);
    }

    return room;
  }

  destroy() {
    this.timer.cancel();
  }
}

module.exports = Room;
