import { describe, it, expect, vi, afterEach } from 'vitest';
import RoomManager from '../RoomManager';
import { GameRegistry, createDefaultRegistry } from '../../games/GameRegistry';

/**
 * Motor mock/dummy independiente de Idiota para demostrar OCP y DIP en platform/.
 */
class DummyEngine {
  constructor({ turnTimeoutMs = 10_000 } = {}) {
    this.turnTimeoutMs = turnTimeoutMs;
    this.status = 'IDLE';
    this.players = [];
    this.score = {};
    this.loserId = null;
  }

  start(players) {
    this.players = players.map((p) => ({
      id: p.playerId,
      username: p.username,
      isConnected: true,
    }));
    for (const p of this.players) {
      this.score[p.id] = 0;
    }
    this.status = 'PLAYING';
    return {
      ok: true,
      events: [{ type: 'DUMMY_STARTED', payload: { count: players.length } }],
      nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
    };
  }

  handleCommand(playerId, command) {
    if (this.status === 'FINISHED') return { ok: false, error: 'Partida terminada.' };
    if (!command || typeof command.type !== 'string') {
      return { ok: false, error: 'Comando inválido.' };
    }
    if (command.type === 'PING') {
      this.score[playerId] = (this.score[playerId] ?? 0) + 1;
      return {
        ok: true,
        events: [{ type: 'PINGED', payload: { playerId, score: this.score[playerId] } }],
        nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
      };
    }
    if (command.type === 'FINISH') {
      this.status = 'FINISHED';
      this.loserId = playerId;
      return {
        ok: true,
        events: [{ type: 'GAME_OVER', payload: { loserId: playerId } }],
        nextTimer: null,
      };
    }
    return { ok: false, error: `Comando no soportado: ${command.type}` };
  }

  onTimerExpired() {
    this.score.__timeouts = (this.score.__timeouts ?? 0) + 1;
    return {
      ok: true,
      events: [{ type: 'DUMMY_TIMEOUT', payload: {} }],
      nextTimer: { type: 'TURN', durationMs: this.turnTimeoutMs },
    };
  }

  onPlayerConnectivityChanged(playerId, isConnected) {
    const p = this.players.find((item) => item.id === playerId);
    if (p) p.isConnected = isConnected;
    return { advanceTurn: false, nextTimer: null };
  }

  onPlayerRemoved(playerId) {
    this.players = this.players.filter((item) => item.id !== playerId);
    return { advanceTurn: false, events: [], nextTimer: null };
  }

  getPublicView() {
    return {
      status: this.status,
      score: { ...this.score },
      loserId: this.loserId,
      players: this.players.map((p) => ({ ...p })),
    };
  }

  getPrivateView(playerId) {
    return {
      ...this.getPublicView(),
      secretFor: playerId,
    };
  }

  toSnapshot() {
    return {
      turnTimeoutMs: this.turnTimeoutMs,
      status: this.status,
      players: this.players.map((p) => ({ ...p })),
      score: { ...this.score },
      loserId: this.loserId,
    };
  }

  static fromSnapshot(snapshot) {
    const eng = new DummyEngine({ turnTimeoutMs: snapshot.turnTimeoutMs });
    eng.status = snapshot.status;
    eng.players = snapshot.players.map((p) => ({ ...p }));
    eng.score = { ...snapshot.score };
    eng.loserId = snapshot.loserId;
    return eng;
  }
}

function createDummyRegistry() {
  const registry = createDefaultRegistry();
  registry.register({
    id: 'dummy-game',
    name: 'Dummy Game',
    minPlayers: 2,
    maxPlayers: 4,
    turnTimeoutMs: 10_000,
    createEngine: (opts) => new DummyEngine(opts),
    fromSnapshot: (snap) => DummyEngine.fromSnapshot(snap),
  });
  return registry;
}

describe('RoomManager & Room (plataforma multi-juego desacoplada)', () => {
  const managers = [];

  function track(manager) {
    managers.push(manager);
    return manager;
  }

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop().destroyAll();
    }
    vi.useRealTimers();
  });

  it('RF-01, RF-02, RF-03: crea sala con playerId UUID distinto de socketId y valida gameType/username', () => {
    const manager = track(new RoomManager({ gameRegistry: createDummyRegistry() }));

    expect(manager.createRoom('sock-1', 'Pablo', { gameType: 'no-existe' }).success).toBe(false);
    expect(manager.createRoom('sock-1', '   ', { gameType: 'dummy-game' }).success).toBe(false);
    expect(manager.createRoom('sock-1', 'puto123', { gameType: 'dummy-game' }).success).toBe(false);

    const created = manager.createRoom('sock-1', 'Pablo', {
      gameType: 'dummy-game',
      isPublic: true,
    });

    expect(created.success).toBe(true);
    expect(created.room.gameType).toBe('dummy-game');
    expect(created.playerId).toBeTruthy();
    expect(created.playerId).not.toBe('sock-1');
    expect(created.sessionToken).toBeTruthy();
    expect(manager.getActiveRoomsCount()).toBe(1);
    expect(manager.listPublicLobbies()).toHaveLength(1);
    expect(manager.listPublicLobbies()[0]).toMatchObject({
      id: created.roomId,
      gameType: 'dummy-game',
      playerCount: 1,
      maxPlayers: 4,
    });
  });

  it('RF-04, RF-08, RF-10: ejecuta un juego dummy sin tocar platform/ y respeta límites de jugadores', () => {
    const manager = track(new RoomManager({ gameRegistry: createDummyRegistry() }));
    const { roomId, playerId: p1Id } = manager.createRoom('s1', 'Ana', { gameType: 'dummy-game' });

    const j2 = manager.joinRoom(roomId, 's2', 'Beto');
    expect(j2.success).toBe(true);
    expect(manager.joinRoom(roomId, 's3', 'Cris').success).toBe(true);
    expect(manager.joinRoom(roomId, 's4', 'Dani').success).toBe(true);
    // Tope de dummy-game es 4
    expect(manager.joinRoom(roomId, 's5', 'Elena').success).toBe(false);

    // Solo host puede iniciar
    expect(manager.startGame(roomId, 's2').success).toBe(false);
    const started = manager.startGame(roomId, 's1');
    expect(started.success).toBe(true);
    expect(started.room.status).toBe('PLAYING');

    // No se puede unir después de empezar
    expect(manager.joinRoom(roomId, 's6', 'Tarde').success).toBe(false);

    // Enruta comandos al motor dummy usando playerId de dominio
    const cmdRes = manager.handleGameCommand(roomId, 's2', { type: 'PING' });
    expect(cmdRes.success).toBe(true);
    expect(cmdRes.room.getPublicState().engine.score[j2.playerId]).toBe(1);

    // Comando inválido o socket ajeno rechazados
    expect(manager.handleGameCommand(roomId, 's2', { type: 'UNKNOWN' }).success).toBe(false);
    expect(manager.handleGameCommand(roomId, 'sock-ajeno', { type: 'PING' }).success).toBe(false);

    // Finaliza juego desde dummy
    const finRes = manager.handleGameCommand(roomId, 's1', { type: 'FINISH' });
    expect(finRes.success).toBe(true);
    expect(finRes.room.status).toBe('FINISHED');
    expect(finRes.room.getPublicState().engine.loserId).toBe(p1Id);
  });

  it('RF-05, RF-06: mantiene playerId inmutable tras desconexión y reconexión con nuevo socketId', () => {
    vi.useFakeTimers();
    const onGraceExpired = vi.fn();
    const manager = track(
      new RoomManager({
        gameRegistry: createDummyRegistry(),
        disconnectGraceMs: 45_000,
        onGraceExpired,
      })
    );

    const c1 = manager.createRoom('sock-1', 'Pablo', { gameType: 'dummy-game' });
    const j2 = manager.joinRoom(c1.roomId, 'sock-2', 'Luis');
    manager.startGame(c1.roomId, 'sock-1');

    // Desconexión de sock-2 inicia gracia de 45s sin cambiar playerId
    const disc = manager.beginDisconnectGrace('sock-2');
    expect(disc.success).toBe(true);
    expect(disc.playerId).toBe(j2.playerId);

    vi.advanceTimersByTime(20_000);

    // Reconexión antes de 45s con nuevo socketId conserva el mismo playerId
    const rejoin = manager.rejoinSession(j2.sessionToken, 'sock-2-reconnected');
    expect(rejoin.success).toBe(true);
    expect(rejoin.playerId).toBe(j2.playerId);
    expect(rejoin.privateState.engine.secretFor).toBe(j2.playerId);

    // Avanzar más allá de los 45s originales NO debe expulsar al jugador ya reconectado
    vi.advanceTimersByTime(30_000);
    expect(onGraceExpired).not.toHaveBeenCalled();

    // Segunda desconexión sin rejoin sí expira a los 45s y expulsa
    manager.beginDisconnectGrace('sock-2-reconnected');
    vi.advanceTimersByTime(45_000);
    expect(onGraceExpired).toHaveBeenCalledTimes(1);
    expect(onGraceExpired.mock.calls[0][0]).toMatchObject({
      success: true,
      playerId: j2.playerId,
    });
  });

  it('RF-07: playAgain reinicia la sala a LOBBY tras FINISHED conservando jugadores y sesiones', () => {
    const manager = track(new RoomManager({ gameRegistry: createDummyRegistry() }));
    const c1 = manager.createRoom('s1', 'Host', { gameType: 'dummy-game' });
    const j2 = manager.joinRoom(c1.roomId, 's2', 'Invitado');
    manager.startGame(c1.roomId, 's1');
    manager.handleGameCommand(c1.roomId, 's1', { type: 'FINISH' });

    expect(manager.playAgain(c1.roomId, 's2').success).toBe(false);

    const resetRes = manager.playAgain(c1.roomId, 's1');
    expect(resetRes.success).toBe(true);
    expect(resetRes.room.status).toBe('LOBBY');
    expect(resetRes.room.players.map((p) => p.playerId)).toEqual([c1.playerId, j2.playerId]);

    // Pueden iniciar nueva partida sin recargar ni recrear sala
    expect(manager.startGame(c1.roomId, 's1').success).toBe(true);
  });

  it('RF-13, RF-14: TurnTimer desbloquea SETUP y PLAYING automáticamente en IdiotaEngine', () => {
    vi.useFakeTimers();
    const onTurnTimerExpired = vi.fn();
    const manager = track(
      new RoomManager({
        gameRegistry: createDefaultRegistry(),
        onTurnTimerExpired,
      })
    );

    const c1 = manager.createRoom('s1', 'A', { gameType: 'idiota' });
    manager.joinRoom(c1.roomId, 's2', 'B');
    manager.joinRoom(c1.roomId, 's3', 'C');
    manager.startGame(c1.roomId, 's1');

    expect(c1.room.status).toBe('SETUP');

    // Al expirar los 60s de SETUP, avanza automáticamente a PLAYING
    vi.advanceTimersByTime(60_000);
    expect(c1.room.status).toBe('PLAYING');
    expect(onTurnTimerExpired).toHaveBeenCalledTimes(1);

    // Al expirar los 60s de TURN, ejecuta jugada automática
    vi.advanceTimersByTime(60_000);
    expect(onTurnTimerExpired).toHaveBeenCalledTimes(2);
    expect(c1.room.engine.pile.length).toBeGreaterThanOrEqual(1);
  });

  it('hooks write-behind toleran errores sin romper RAM y rehydrateFromSnapshots restaura sesiones', () => {
    const onRoomChanged = vi.fn().mockRejectedValue(new Error('Mongo down'));
    const onRoomDestroyed = vi.fn().mockRejectedValue(new Error('Mongo down'));

    const manager1 = track(
      new RoomManager({
        gameRegistry: createDummyRegistry(),
        onRoomChanged,
        onRoomDestroyed,
      })
    );

    const c1 = manager1.createRoom('old-s1', 'Pablo', { gameType: 'dummy-game' });
    const j2 = manager1.joinRoom(c1.roomId, 'old-s2', 'Sofi');
    manager1.startGame(c1.roomId, 'old-s1');
    manager1.handleGameCommand(c1.roomId, 'old-s2', { type: 'PING' });

    expect(onRoomChanged).toHaveBeenCalled();

    const snapshot = c1.room.toSnapshot();

    // Simular nuevo proceso del servidor tras reinicio
    const manager2 = track(new RoomManager({ gameRegistry: createDummyRegistry() }));
    const restoredCount = manager2.rehydrateFromSnapshots([snapshot]);
    expect(restoredCount).toBe(1);

    const rejoined1 = manager2.rejoinSession(c1.sessionToken, 'new-s1');
    const rejoined2 = manager2.rejoinSession(j2.sessionToken, 'new-s2');
    expect(rejoined1.success).toBe(true);
    expect(rejoined2.success).toBe(true);
    expect(rejoined1.playerId).toBe(c1.playerId);
    expect(rejoined2.privateState.engine.score[j2.playerId]).toBe(1);

    // Salir ambos destruye la sala sin lanzar error aunque onRoomDestroyed rechace
    manager2.leaveRoom('new-s1');
    manager2.leaveRoom('new-s2');
    expect(manager2.getActiveRoomsCount()).toBe(0);
  });
});
