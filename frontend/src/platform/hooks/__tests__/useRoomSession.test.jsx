import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const listeners = new Map();
const emitMock = vi.fn();
const wakeServerMock = vi.fn();
const socketListeners = new Map();

const mockSocket = {
  id: 'sock-1',
  connected: true,
  on: vi.fn((event, handler) => {
    if (!socketListeners.has(event)) socketListeners.set(event, new Set());
    socketListeners.get(event).add(handler);
  }),
  off: vi.fn((event, handler) => {
    socketListeners.get(event)?.delete(handler);
  }),
};

function triggerServerEvent(event, payload) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of set) fn(payload);
}

vi.mock('../useSocket', () => ({
  useSocket: () => ({
    socket: mockSocket,
    connected: true,
    connectionPhase: 'connected',
    emit: emitMock,
    on: (event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return () => listeners.get(event)?.delete(handler);
    },
    wakeServer: wakeServerMock,
    reconnect: vi.fn(),
  }),
}));

import { useRoomSession } from '../useRoomSession';

describe('useRoomSession (protocolo multi-juego y reconexión)', () => {
  beforeEach(() => {
    listeners.clear();
    socketListeners.clear();
    emitMock.mockClear();
    wakeServerMock.mockClear();
    localStorage.clear();
  });

  it('RF-01 & RF-02: guarda sesión al recibir room:joined, usa playerId UUID y entra en LOBBY', () => {
    const { result } = renderHook(() => useRoomSession());

    act(() => {
      triggerServerEvent('room:joined', {
        roomId: 'AB12CD',
        playerId: 'uuid-player-1',
        sessionToken: 'tok-xyz',
        gameType: 'idiota',
        state: {
          roomId: 'AB12CD',
          gameType: 'idiota',
          status: 'LOBBY',
          players: [{ id: 'uuid-player-1', username: 'Pablo', isConnected: true }],
        },
      });
    });

    expect(result.current.screen).toBe('LOBBY');
    expect(result.current.roomId).toBe('AB12CD');
    expect(result.current.myPlayerId).toBe('uuid-player-1');
    expect(result.current.gameType).toBe('idiota');

    const stored = JSON.parse(localStorage.getItem('baraja_maestra_session'));
    expect(stored).toEqual({
      token: 'tok-xyz',
      roomId: 'AB12CD',
      username: 'Pablo',
      gameType: 'idiota',
    });
  });

  it('RF-07: transiciona a GAME en game:private_state y regresa a LOBBY sin reload en revancha', () => {
    const { result } = renderHook(() => useRoomSession());

    act(() => {
      triggerServerEvent('room:joined', {
        roomId: 'R1',
        playerId: 'uuid-1',
        sessionToken: 'tok-1',
        gameType: 'idiota',
        state: { roomId: 'R1', gameType: 'idiota', status: 'LOBBY', players: [] },
      });
    });
    expect(result.current.screen).toBe('LOBBY');

    act(() => {
      triggerServerEvent('game:private_state', {
        state: {
          roomId: 'R1',
          gameType: 'idiota',
          status: 'PLAYING',
          players: [],
          engine: { status: 'PLAYING', myHand: { manoPrivada: [], cartasVisibles: [], hiddenSlotsCount: 4 } },
        },
      });
    });
    expect(result.current.screen).toBe('GAME');

    // Al hacer room:play_again, el servidor emite room:state con status LOBBY
    act(() => {
      triggerServerEvent('room:state', {
        state: {
          roomId: 'R1',
          gameType: 'idiota',
          status: 'LOBBY',
          players: [{ id: 'uuid-1', username: 'Pablo' }],
          engine: null,
        },
      });
    });

    expect(result.current.screen).toBe('LOBBY');
    expect(result.current.roomId).toBe('R1');
    expect(result.current.myPlayerId).toBe('uuid-1');
  });

  it('RF-06: emite room:rejoin al conectar si existe sesión previa y limpia localStorage si falla', () => {
    localStorage.setItem(
      'baraja_maestra_session',
      JSON.stringify({ token: 'saved-tok', roomId: 'R2', username: 'Ana', gameType: 'idiota' })
    );

    const { result } = renderHook(() => useRoomSession());

    expect(emitMock).toHaveBeenCalledWith('room:rejoin', { sessionToken: 'saved-tok' });

    act(() => {
      triggerServerEvent('server:error', {
        code: 'SESSION_INVALID',
        message: 'Sesión inválida o expirada.',
      });
    });

    expect(result.current.serverError).toBe('Sesión inválida o expirada.');
    expect(localStorage.getItem('baraja_maestra_session')).toBeNull();
  });
});
