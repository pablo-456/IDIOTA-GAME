/**
 * RoomManager.js — Gestor agnóstico de salas, sesiones, gracia y rehidratación.
 *
 * Mantiene el estado activo en memoria RAM (Hot-State) e invoca hooks
 * asíncronos (Write-Behind) hacia infraestructura sin bloquear nunca la partida.
 */

const Room = require('./Room');
const { validateUsername } = require('../shared/usernameModeration');

const DEFAULT_DISCONNECT_GRACE_MS = 45_000;
const DEFAULT_MAX_ROOMS = 500;

class RoomManager {
  /**
   * @param {object} options
   * @param {import('../games/GameRegistry').GameRegistry} options.gameRegistry
   * @param {number} [options.disconnectGraceMs=45000]
   * @param {number} [options.maxRooms=500]
   * @param {(snapshot: object) => (void|Promise<void>)} [options.onRoomChanged]
   * @param {(roomId: string) => (void|Promise<void>)} [options.onRoomDestroyed]
   * @param {(result: object) => void} [options.onGraceExpired]
   * @param {(result: object) => void} [options.onTurnTimerExpired]
   */
  constructor({
    gameRegistry,
    disconnectGraceMs = DEFAULT_DISCONNECT_GRACE_MS,
    maxRooms = DEFAULT_MAX_ROOMS,
    onRoomChanged = null,
    onRoomDestroyed = null,
    onGraceExpired = null,
    onTurnTimerExpired = null,
  }) {
    if (!gameRegistry) {
      throw new TypeError('RoomManager requiere una instancia de GameRegistry.');
    }
    this.gameRegistry = gameRegistry;
    this.disconnectGraceMs = disconnectGraceMs;
    this.maxRooms = maxRooms;

    this.onRoomChanged = onRoomChanged;
    this.onRoomDestroyed = onRoomDestroyed;
    this.onGraceExpired = onGraceExpired;
    this.onTurnTimerExpired = onTurnTimerExpired;

    /** @type {Map<string, Room>} */
    this.rooms = new Map();
    /** @type {Map<string, { roomId: string, playerId: string }>} */
    this.socketToSession = new Map();
    /** @type {Map<string, { roomId: string, playerId: string }>} */
    this.tokenToSession = new Map();
    /** @type {Map<string, { timer: NodeJS.Timeout, roomId: string, playerId: string }>} */
    this.pendingDisconnects = new Map();
  }

  createRoom(socketId, username, { gameType = 'idiota', isPublic = false } = {}) {
    const nameCheck = validateUsername(username);
    if (!nameCheck.valid) {
      return { success: false, error: nameCheck.error };
    }

    const gameDefinition = this.gameRegistry.get(gameType);
    if (!gameDefinition) {
      return { success: false, error: `El juego '${gameType}' no está disponible.` };
    }

    if (this.rooms.size >= this.maxRooms) {
      return { success: false, error: 'El servidor alcanzó el límite máximo de salas activas.' };
    }

    const roomId = this._generateUniqueRoomCode();
    const room = new Room({
      roomId,
      gameDefinition,
      isPublic: Boolean(isPublic),
    });

    const addRes = room.addPlayer(socketId, nameCheck.username);
    if (!addRes.success) {
      return { success: false, error: addRes.error };
    }

    const { player } = addRes;
    this.rooms.set(roomId, room);
    this._bindPlayerIndexes(roomId, player);
    this._notifyChanged(room);

    return {
      success: true,
      roomId,
      room,
      playerId: player.playerId,
      sessionToken: player.sessionToken,
    };
  }

  joinRoom(roomId, socketId, username) {
    const code = typeof roomId === 'string' ? roomId.trim().toUpperCase() : '';
    const room = this.rooms.get(code);
    if (!room) {
      return { success: false, error: `La sala '${code}' no existe.` };
    }

    const nameCheck = validateUsername(username);
    if (!nameCheck.valid) {
      return { success: false, error: nameCheck.error };
    }

    const addRes = room.addPlayer(socketId, nameCheck.username);
    if (!addRes.success) {
      return { success: false, error: addRes.error };
    }

    const { player } = addRes;
    this._bindPlayerIndexes(code, player);
    this._notifyChanged(room);

    return {
      success: true,
      roomId: code,
      room,
      playerId: player.playerId,
      sessionToken: player.sessionToken,
    };
  }

  startGame(roomId, socketId) {
    const ctx = this._resolveRoomAndPlayer(roomId, socketId);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const { room, player } = ctx;
    const res = room.startGame(player.playerId, (timerType) =>
      this._handleRoomTimerExpired(room.id, timerType)
    );

    if (!res.success) {
      return { success: false, error: res.error };
    }

    this._notifyChanged(room);
    return {
      success: true,
      roomId: room.id,
      room,
      events: res.events,
    };
  }

  handleGameCommand(roomId, socketId, command) {
    const ctx = this._resolveRoomAndPlayer(roomId, socketId);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const { room, player } = ctx;
    const res = room.handleCommand(player.playerId, command, (timerType) =>
      this._handleRoomTimerExpired(room.id, timerType)
    );

    if (!res.success) {
      return { success: false, error: res.error };
    }

    this._notifyChanged(room);
    return {
      success: true,
      roomId: room.id,
      room,
      playerId: player.playerId,
      events: res.events,
    };
  }

  playAgain(roomId, socketId) {
    const ctx = this._resolveRoomAndPlayer(roomId, socketId);
    if (!ctx.ok) return { success: false, error: ctx.error };

    const { room, player } = ctx;
    const res = room.playAgain(player.playerId);
    if (!res.success) {
      return { success: false, error: res.error };
    }

    this._notifyChanged(room);
    return {
      success: true,
      roomId: room.id,
      room,
    };
  }

  beginDisconnectGrace(socketId) {
    const session = this.socketToSession.get(socketId);
    if (!session) {
      return { success: false, roomId: null, room: null };
    }

    const room = this.rooms.get(session.roomId);
    if (!room) {
      this.socketToSession.delete(socketId);
      return { success: false, roomId: session.roomId, room: null };
    }

    const player = room.findPlayerById(session.playerId);
    if (!player) {
      this.socketToSession.delete(socketId);
      return { success: false, roomId: room.id, room: null };
    }

    this.socketToSession.delete(socketId);

    if (this.pendingDisconnects.has(player.playerId)) {
      return {
        success: true,
        alreadyPending: true,
        roomId: room.id,
        room,
        playerId: player.playerId,
        username: player.username,
        advanceTurn: false,
      };
    }

    const disc = room.markDisconnected(player.playerId);
    if (disc.nextTimer) {
      room.syncTimer(disc.nextTimer, (timerType) =>
        this._handleRoomTimerExpired(room.id, timerType)
      );
    }

    const timer = setTimeout(() => {
      const result = this.finalizeDisconnect(player.playerId);
      if (typeof this.onGraceExpired === 'function') {
        this.onGraceExpired(result);
      }
    }, this.disconnectGraceMs);

    this.pendingDisconnects.set(player.playerId, {
      timer,
      roomId: room.id,
      playerId: player.playerId,
    });

    this._notifyChanged(room);

    return {
      success: true,
      alreadyPending: false,
      roomId: room.id,
      room,
      playerId: player.playerId,
      username: player.username,
      advanceTurn: disc.advanceTurn,
    };
  }

  finalizeDisconnect(playerId) {
    const pending = this.pendingDisconnects.get(playerId);
    this._clearPending(playerId);

    const roomId = pending?.roomId ?? this._findRoomIdByPlayerId(playerId);
    if (!roomId) {
      return { success: false, roomId: null, room: null, gameDestroyed: false };
    }

    return this._removePlayerFromRoom(roomId, playerId);
  }

  rejoinSession(sessionToken, newSocketId) {
    if (!sessionToken) {
      return { success: false, error: 'Token de sesión requerido.' };
    }

    const session = this.tokenToSession.get(sessionToken);
    if (!session) {
      return { success: false, error: 'Sesión inválida o expirada.' };
    }

    const room = this.rooms.get(session.roomId);
    if (!room) {
      this.tokenToSession.delete(sessionToken);
      return { success: false, error: 'La sala ya no existe.' };
    }

    const player = room.findPlayerById(session.playerId);
    if (!player) {
      this.tokenToSession.delete(sessionToken);
      return { success: false, error: 'Ya no estás en la partida.' };
    }

    this._clearPending(player.playerId);

    if (player.socketId && player.socketId !== newSocketId) {
      this.socketToSession.delete(player.socketId);
    }

    const reattach = room.reattachSocket(player.playerId, newSocketId);
    if (!reattach.success) {
      return { success: false, error: reattach.error };
    }

    this.socketToSession.set(newSocketId, { roomId: room.id, playerId: player.playerId });
    this._notifyChanged(room);

    return {
      success: true,
      roomId: room.id,
      room,
      playerId: player.playerId,
      sessionToken,
      username: player.username,
      privateState: room.getPrivateState(player.playerId),
    };
  }

  leaveRoom(socketId) {
    const session = this.socketToSession.get(socketId);
    if (!session) {
      return { success: false, roomId: null, room: null, gameDestroyed: false };
    }

    this.socketToSession.delete(socketId);
    this._clearPending(session.playerId);

    return this._removePlayerFromRoom(session.roomId, session.playerId);
  }

  /**
   * Rehidrata salas activas desde snapshots persistidos (p. ej. al arrancar el servidor).
   * @param {Array<object>} snapshots
   * @returns {number} Cantidad de salas restauradas
   */
  rehydrateFromSnapshots(snapshots) {
    if (!Array.isArray(snapshots)) return 0;

    let restored = 0;
    for (const snap of snapshots) {
      try {
        if (!snap?.roomId || this.rooms.has(snap.roomId)) continue;
        const room = Room.fromSnapshot(snap, this.gameRegistry);
        this.rooms.set(room.id, room);

        for (const player of room.players) {
          this.tokenToSession.set(player.sessionToken, {
            roomId: room.id,
            playerId: player.playerId,
          });
        }

        if (room.status === 'RESOLVING_REVEAL' && room.engine?.pendingResolution) {
          const delay = room.engine.pendingResolution.isLastHiddenCard
            ? room.engine.lastHiddenDelayMs
            : room.engine.revealDelayMs;
          room.syncTimer(
            { type: 'REVEAL_RESOLVE', durationMs: delay },
            (timerType) => this._handleRoomTimerExpired(room.id, timerType)
          );
        } else if (room.status === 'SETUP' || room.status === 'PLAYING') {
          const durationMs =
            room.status === 'SETUP'
              ? room.engine.setupTimeoutMs
              : room.engine.turnTimeoutMs;
          room.syncTimer({ type: room.status === 'SETUP' ? 'SETUP' : 'TURN', durationMs }, (t) =>
            this._handleRoomTimerExpired(room.id, t)
          );
        }

        restored += 1;
      } catch (err) {
        console.error('[RoomManager] Error rehidratando snapshot de sala:', err.message);
      }
    }

    return restored;
  }

  getRoom(roomId) {
    if (typeof roomId !== 'string') return null;
    return this.rooms.get(roomId.trim().toUpperCase()) ?? null;
  }

  getRoomBySocket(socketId) {
    const session = this.socketToSession.get(socketId);
    if (!session) return null;
    return this.rooms.get(session.roomId) ?? null;
  }

  getSessionBySocket(socketId) {
    return this.socketToSession.get(socketId) ?? null;
  }

  getActiveRoomsCount() {
    return this.rooms.size;
  }

  listPublicLobbies(gameType = null) {
    const list = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic || room.status !== 'LOBBY') continue;
      if (gameType && room.gameType !== gameType) continue;
      list.push({
        id: room.id,
        gameType: room.gameType,
        gameName: room.gameDefinition.name,
        playerCount: room.players.length,
        maxPlayers: room.gameDefinition.maxPlayers,
        players: room.players.map((p) => p.username),
      });
    }
    return list;
  }

  destroyAll() {
    for (const pending of this.pendingDisconnects.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingDisconnects.clear();

    for (const room of this.rooms.values()) {
      room.destroy();
    }
    this.rooms.clear();
    this.socketToSession.clear();
    this.tokenToSession.clear();
  }

  // ─── Helpers internos ─────────────────────────────────────────────────────

  _resolveRoomAndPlayer(roomId, socketId) {
    const code = typeof roomId === 'string' ? roomId.trim().toUpperCase() : '';
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Sala no encontrada.' };
    }
    const player = room.findPlayerBySocket(socketId);
    if (!player) {
      return { ok: false, error: 'No perteneces a esta sala.' };
    }
    return { ok: true, room, player };
  }

  _removePlayerFromRoom(roomId, playerId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { success: false, roomId, room: null, gameDestroyed: false };
    }

    const player = room.findPlayerById(playerId);
    if (player) {
      if (player.socketId) this.socketToSession.delete(player.socketId);
      if (player.sessionToken) this.tokenToSession.delete(player.sessionToken);
    }

    const outcome = room.removePlayer(playerId);
    if (outcome.nextTimer) {
      room.syncTimer(outcome.nextTimer, (timerType) =>
        this._handleRoomTimerExpired(room.id, timerType)
      );
    }

    if (room.players.length === 0) {
      this._destroyRoom(roomId);
      return {
        success: true,
        roomId,
        room: null,
        playerId,
        advanceTurn: false,
        events: outcome.events ?? [],
        gameDestroyed: true,
      };
    }

    this._notifyChanged(room);
    return {
      success: true,
      roomId,
      room,
      playerId,
      advanceTurn: outcome.advanceTurn,
      events: outcome.events ?? [],
      gameDestroyed: false,
    };
  }

  _handleRoomTimerExpired(roomId, timerType) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    const res = room.handleTimerExpired(timerType, (nextType) =>
      this._handleRoomTimerExpired(room.id, nextType)
    );
    if (!res.success) return;

    this._notifyChanged(room);

    if (typeof this.onTurnTimerExpired === 'function') {
      this.onTurnTimerExpired({
        roomId: room.id,
        room,
        timerType,
        events: res.events ?? [],
      });
    }
  }

  _bindPlayerIndexes(roomId, player) {
    if (player.socketId) {
      this.socketToSession.set(player.socketId, { roomId, playerId: player.playerId });
    }
    this.tokenToSession.set(player.sessionToken, { roomId, playerId: player.playerId });
  }

  _clearPending(playerId) {
    const pending = this.pendingDisconnects.get(playerId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingDisconnects.delete(playerId);
  }

  _destroyRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    room.destroy();
    for (const p of room.players) {
      this._clearPending(p.playerId);
      if (p.socketId) this.socketToSession.delete(p.socketId);
      if (p.sessionToken) this.tokenToSession.delete(p.sessionToken);
    }
    this.rooms.delete(roomId);
    this._notifyDestroyed(roomId);
  }

  _findRoomIdByPlayerId(playerId) {
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.findPlayerById(playerId)) return roomId;
    }
    return null;
  }

  _generateUniqueRoomCode() {
    let code;
    do {
      code = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, 'X');
    } while (this.rooms.has(code));
    return code;
  }

  _notifyChanged(room) {
    if (typeof this.onRoomChanged !== 'function') return;
    try {
      Promise.resolve(this.onRoomChanged(room.toSnapshot())).catch((err) => {
        console.error('[RoomManager] Error en hook onRoomChanged:', err.message);
      });
    } catch (err) {
      console.error('[RoomManager] Error síncrono en onRoomChanged:', err.message);
    }
  }

  _notifyDestroyed(roomId) {
    if (typeof this.onRoomDestroyed !== 'function') return;
    try {
      Promise.resolve(this.onRoomDestroyed(roomId)).catch((err) => {
        console.error('[RoomManager] Error en hook onRoomDestroyed:', err.message);
      });
    } catch (err) {
      console.error('[RoomManager] Error síncrono en onRoomDestroyed:', err.message);
    }
  }
}

module.exports = RoomManager;
