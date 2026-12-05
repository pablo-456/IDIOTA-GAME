/**
 * socketRouter.js — Capa de transporte Socket.IO desacoplada de reglas de juego.
 *
 * Enruta eventos de plataforma y canal único `game:command` hacia `RoomManager`,
 * aplicando `RateLimiter` y manteniendo sincronizadas vistas públicas y privadas.
 */

function emitServerError(socket, code, message) {
  socket.emit('server:error', { code, message });
}

function syncRoom(io, room) {
  if (!room) return;
  io.to(room.id).emit('room:state', { state: room.getPublicState() });

  for (const player of room.players) {
    if (player.socketId && player.isConnected) {
      io.to(player.socketId).emit('game:private_state', {
        state: room.getPrivateState(player.playerId),
      });
    }
  }
}

function emitGameEvents(io, room, events = []) {
  if (!room || !Array.isArray(events) || events.length === 0) return;

  for (const evt of events) {
    if (!evt || !evt.type) continue;
    const body = { type: evt.type, payload: evt.payload ?? {} };

    if (evt.targetPlayerId) {
      const target = room.findPlayerById(evt.targetPlayerId);
      if (target?.socketId) {
        io.to(target.socketId).emit('game:event', body);
      }
      continue;
    }

    io.to(room.id).emit('game:event', body);
  }
}

function broadcastPublicRooms(io, roomManager, publicRoomsEnabled) {
  if (!publicRoomsEnabled) return;
  io.emit('room:public_list', {
    rooms: roomManager.listPublicLobbies(),
  });
}

/**
 * Registra los listeners de Socket.IO sobre la instancia de servidor.
 * @param {object} deps
 */
function registerSocketRouter({
  io,
  roomManager,
  rateLimiter,
  publicRoomsEnabled = false,
}) {
  const withRateLimit = (socket, handler) => (payload) => {
    if (rateLimiter) {
      const check = rateLimiter.consume(socket.id);
      if (!check.allowed) {
        return emitServerError(
          socket,
          'RATE_LIMITED',
          `Demasiadas solicitudes. Intenta de nuevo en ${Math.ceil(check.retryAfterMs / 1000)}s.`
        );
      }
    }
    return handler(payload);
  };

  roomManager.onGraceExpired = (result) => {
    if (!result?.success) return;

    if (result.gameDestroyed) {
      broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
      return;
    }

    if (!result.room) return;
    emitGameEvents(io, result.room, [
      {
        type: 'PLAYER_DISCONNECTED',
        payload: {
          playerId: result.playerId,
          advanceTurn: Boolean(result.advanceTurn),
          message: 'Un jugador no se reconectó a tiempo.',
        },
      },
      ...(result.events ?? []),
    ]);
    syncRoom(io, result.room);

    if (result.room.isPublic && result.room.status === 'LOBBY') {
      broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
    }
  };

  roomManager.onTurnTimerExpired = ({ room, events }) => {
    if (!room) return;
    emitGameEvents(io, room, events);
    syncRoom(io, room);
  };

  io.on('connection', (socket) => {
    socket.on(
      'room:create',
      withRateLimit(socket, ({ username, gameType = 'idiota', isPublic = false } = {}) => {
        const makePublic = publicRoomsEnabled && Boolean(isPublic);
        const res = roomManager.createRoom(socket.id, username, {
          gameType,
          isPublic: makePublic,
        });

        if (!res.success) {
          return emitServerError(socket, 'ROOM_CREATE_FAILED', res.error);
        }

        socket.join(res.roomId);
        socket.emit('room:joined', {
          roomId: res.roomId,
          playerId: res.playerId,
          sessionToken: res.sessionToken,
          gameType: res.room.gameType,
          state: res.room.getPrivateState(res.playerId),
        });
        syncRoom(io, res.room);
        if (makePublic) broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
      })
    );

    socket.on(
      'room:join',
      withRateLimit(socket, ({ roomId, username } = {}) => {
        const res = roomManager.joinRoom(roomId, socket.id, username);
        if (!res.success) {
          return emitServerError(socket, 'ROOM_JOIN_FAILED', res.error);
        }

        socket.join(res.roomId);
        socket.emit('room:joined', {
          roomId: res.roomId,
          playerId: res.playerId,
          sessionToken: res.sessionToken,
          gameType: res.room.gameType,
          state: res.room.getPrivateState(res.playerId),
        });
        syncRoom(io, res.room);
        if (res.room.isPublic) broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
      })
    );

    socket.on(
      'room:rejoin',
      withRateLimit(socket, ({ sessionToken } = {}) => {
        const res = roomManager.rejoinSession(sessionToken, socket.id);
        if (!res.success) {
          return emitServerError(socket, 'SESSION_INVALID', res.error);
        }

        socket.join(res.roomId);
        socket.emit('room:joined', {
          roomId: res.roomId,
          playerId: res.playerId,
          sessionToken: res.sessionToken,
          gameType: res.room.gameType,
          state: res.privateState,
          restored: true,
        });
        syncRoom(io, res.room);
      })
    );

    socket.on(
      'room:start',
      withRateLimit(socket, ({ roomId } = {}) => {
        const res = roomManager.startGame(roomId, socket.id);
        if (!res.success) {
          return emitServerError(socket, 'ROOM_START_FAILED', res.error);
        }

        emitGameEvents(io, res.room, res.events);
        syncRoom(io, res.room);
        if (res.room.isPublic) broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
      })
    );

    socket.on(
      'game:command',
      withRateLimit(socket, ({ roomId, command } = {}) => {
        const res = roomManager.handleGameCommand(roomId, socket.id, command);
        if (!res.success) {
          return emitServerError(socket, 'GAME_COMMAND_FAILED', res.error);
        }

        emitGameEvents(io, res.room, res.events);
        syncRoom(io, res.room);
      })
    );

    socket.on(
      'room:play_again',
      withRateLimit(socket, ({ roomId } = {}) => {
        const res = roomManager.playAgain(roomId, socket.id);
        if (!res.success) {
          return emitServerError(socket, 'PLAY_AGAIN_FAILED', res.error);
        }

        syncRoom(io, res.room);
        if (res.room.isPublic) broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
      })
    );

    socket.on(
      'room:list_public',
      withRateLimit(socket, ({ gameType } = {}) => {
        if (!publicRoomsEnabled) {
          return emitServerError(socket, 'FEATURE_DISABLED', 'Las salas públicas están deshabilitadas.');
        }
        socket.emit('room:public_list', {
          rooms: roomManager.listPublicLobbies(gameType ?? null),
        });
      })
    );

    socket.on(
      'room:leave',
      withRateLimit(socket, () => {
        const res = roomManager.leaveRoom(socket.id);
        if (!res.success) return;

        socket.leave(res.roomId);

        if (res.gameDestroyed) {
          broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
          return;
        }

        emitGameEvents(io, res.room, [
          {
            type: 'PLAYER_DISCONNECTED',
            payload: {
              playerId: res.playerId,
              advanceTurn: Boolean(res.advanceTurn),
              message: 'Un jugador ha salido de la sala.',
            },
          },
          ...(res.events ?? []),
        ]);
        syncRoom(io, res.room);
        if (res.room.isPublic && res.room.status === 'LOBBY') {
          broadcastPublicRooms(io, roomManager, publicRoomsEnabled);
        }
      })
    );

    socket.on('disconnect', () => {
      rateLimiter?.reset(socket.id);
      const res = roomManager.beginDisconnectGrace(socket.id);
      if (!res.success || res.alreadyPending || !res.room) return;

      emitGameEvents(io, res.room, [
        {
          type: 'PLAYER_PENDING_DISCONNECT',
          payload: {
            playerId: res.playerId,
            username: res.username,
            graceMs: roomManager.disconnectGraceMs,
            message: `${res.username} se desconectó. Tiene 45s para volver.`,
          },
        },
      ]);
      syncRoom(io, res.room);
    });
  });
}

module.exports = {
  registerSocketRouter,
  syncRoom,
  emitGameEvents,
};
