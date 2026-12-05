import { describe, it, expect, vi, afterEach } from 'vitest';
import { registerSocketRouter } from '../socketRouter';
import RoomManager from '../RoomManager';
import RateLimiter from '../RateLimiter';
import { GameRegistry, createDefaultRegistry } from '../../games/GameRegistry';

function createFakeIo() {
  const handlers = new Map();
  const sockets = new Map();
  const roomMembers = new Map();
  const emitted = [];

  function pushRecord(target, event, payload) {
    emitted.push({ target, event, payload });
  }

  const io = {
    emitted,
    sockets,
    on(event, fn) {
      handlers.set(event, fn);
    },
    emit(event, payload) {
      pushRecord('__ALL__', event, payload);
      for (const s of sockets.values()) {
        s.inbox.push({ event, payload });
      }
    },
    to(target) {
      return {
        emit(event, payload) {
          pushRecord(target, event, payload);
          if (sockets.has(target)) {
            sockets.get(target).inbox.push({ event, payload });
            return;
          }
          const members = roomMembers.get(target);
          if (members) {
            for (const sid of members) {
              sockets.get(sid)?.inbox.push({ event, payload });
            }
          }
        },
      };
    },
    connectSocket(id) {
      const listeners = new Map();
      const inbox = [];
      const socket = {
        id,
        inbox,
        on(event, fn) {
          listeners.set(event, fn);
        },
        emit(event, payload) {
          inbox.push({ event, payload });
        },
        join(roomId) {
          if (!roomMembers.has(roomId)) roomMembers.set(roomId, new Set());
          roomMembers.get(roomId).add(id);
        },
        leave(roomId) {
          roomMembers.get(roomId)?.delete(id);
        },
        trigger(event, payload) {
          const fn = listeners.get(event);
          if (fn) fn(payload);
        },
      };
      sockets.set(id, socket);
      handlers.get('connection')?.(socket);
      return socket;
    },
  };

  return io;
}

class MiniEngine {
  start(players) {
    this.status = 'PLAYING';
    this.players = players.map((p) => ({ id: p.playerId, username: p.username }));
    this.ticks = 0;
    return {
      ok: true,
      events: [{ type: 'MINI_START', payload: { count: players.length } }],
      nextTimer: { type: 'TURN', durationMs: 30_000 },
    };
  }
  handleCommand(playerId, cmd) {
    if (cmd.type === 'TICK') {
      this.ticks += 1;
      return {
        ok: true,
        events: [{ type: 'TICKED', payload: { by: playerId, ticks: this.ticks } }],
        nextTimer: { type: 'TURN', durationMs: 30_000 },
      };
    }
    if (cmd.type === 'END') {
      this.status = 'FINISHED';
      return {
        ok: true,
        events: [{ type: 'GAME_OVER', payload: { loserId: playerId } }],
        nextTimer: null,
      };
    }
    return { ok: false, error: 'Comando inválido.' };
  }
  onTimerExpired() {
    return { ok: true, events: [], nextTimer: null };
  }
  onPlayerConnectivityChanged() {
    return { advanceTurn: false, nextTimer: null };
  }
  onPlayerRemoved() {
    return { advanceTurn: false, events: [], nextTimer: null };
  }
  getPublicView() {
    return { status: this.status, ticks: this.ticks };
  }
  getPrivateView(playerId) {
    return { ...this.getPublicView(), onlyFor: playerId };
  }
  toSnapshot() {
    return { status: this.status, players: this.players, ticks: this.ticks };
  }
  static fromSnapshot(s) {
    const e = new MiniEngine();
    e.status = s.status;
    e.players = s.players;
    e.ticks = s.ticks;
    return e;
  }
}

describe('socketRouter (transporte WebSocket desacoplado)', () => {
  const managers = [];

  function setup({ maxRequests = 25 } = {}) {
    const registry = createDefaultRegistry().register({
      id: 'mini',
      name: 'Mini',
      minPlayers: 2,
      maxPlayers: 4,
      createEngine: () => new MiniEngine(),
      fromSnapshot: (s) => MiniEngine.fromSnapshot(s),
    });
    const roomManager = new RoomManager({ gameRegistry: registry });
    managers.push(roomManager);
    const rateLimiter = new RateLimiter({ maxRequests, windowMs: 5_000 });
    const io = createFakeIo();
    registerSocketRouter({ io, roomManager, rateLimiter, publicRoomsEnabled: true });
    return { io, roomManager, rateLimiter };
  }

  afterEach(() => {
    while (managers.length > 0) managers.pop().destroyAll();
    vi.useRealTimers();
  });

  it('RF-02, RF-04, RF-08: crea sala, une jugador, inicia y enruta game:command con vistas privadas aisladas', () => {
    const { io } = setup();
    const s1 = io.connectSocket('sock-1');
    const s2 = io.connectSocket('sock-2');

    s1.trigger('room:create', { username: 'Pablo', gameType: 'mini', isPublic: true });
    const joined1 = s1.inbox.find((m) => m.event === 'room:joined');
    expect(joined1).toBeTruthy();
    expect(joined1.payload.playerId).not.toBe('sock-1');
    expect(joined1.payload.gameType).toBe('mini');

    const roomId = joined1.payload.roomId;
    s2.trigger('room:join', { roomId, username: 'Ana' });
    const joined2 = s2.inbox.find((m) => m.event === 'room:joined');
    expect(joined2.payload.roomId).toBe(roomId);

    s1.inbox.length = 0;
    s2.inbox.length = 0;

    s1.trigger('room:start', { roomId });
    const priv1 = s1.inbox.find((m) => m.event === 'game:private_state');
    const priv2 = s2.inbox.find((m) => m.event === 'game:private_state');
    expect(priv1.payload.state.engine.onlyFor).toBe(joined1.payload.playerId);
    expect(priv2.payload.state.engine.onlyFor).toBe(joined2.payload.playerId);

    // RF-08: game:command actualiza ticks y difunde game:event
    s1.inbox.length = 0;
    s2.trigger('game:command', { roomId, command: { type: 'TICK' } });
    expect(s1.inbox.some((m) => m.event === 'game:event' && m.payload.type === 'TICKED')).toBe(
      true
    );
    const updatedPriv1 = s1.inbox.find((m) => m.event === 'game:private_state');
    expect(updatedPriv1.payload.state.engine.ticks).toBe(1);
  });

  it('RF-06 & RF-07: maneja disconnect + room:rejoin y room:play_again', () => {
    vi.useFakeTimers();
    const { io } = setup();
    const s1 = io.connectSocket('s1');
    const s2 = io.connectSocket('s2');

    s1.trigger('room:create', { username: 'Host', gameType: 'mini' });
    const j1 = s1.inbox.find((m) => m.event === 'room:joined').payload;
    s2.trigger('room:join', { roomId: j1.roomId, username: 'Guest' });
    const j2 = s2.inbox.find((m) => m.event === 'room:joined').payload;

    s1.trigger('room:start', { roomId: j1.roomId });
    s2.trigger('disconnect', 'transport close');

    const s2New = io.connectSocket('s2-reconnected');
    s2New.trigger('room:rejoin', { sessionToken: j2.sessionToken });
    const restored = s2New.inbox.find((m) => m.event === 'room:joined');
    expect(restored).toBeTruthy();
    expect(restored.payload.playerId).toBe(j2.playerId);

    // Terminar partida y volver al lobby sin reload
    s1.trigger('game:command', { roomId: j1.roomId, command: { type: 'END' } });
    s1.inbox.length = 0;
    s1.trigger('room:play_again', { roomId: j1.roomId });
    const stateMsg = s1.inbox.find((m) => m.event === 'room:state');
    expect(stateMsg.payload.state.status).toBe('LOBBY');
  });

  it('RF-15: bloquea ráfagas excedentes emitiendo server:error con code RATE_LIMITED', () => {
    const { io } = setup({ maxRequests: 2 });
    const s1 = io.connectSocket('spammer');

    s1.trigger('room:list_public');
    s1.trigger('room:list_public');
    s1.trigger('room:list_public');

    const err = s1.inbox.find((m) => m.event === 'server:error');
    expect(err).toBeTruthy();
    expect(err.payload.code).toBe('RATE_LIMITED');
  });
});
