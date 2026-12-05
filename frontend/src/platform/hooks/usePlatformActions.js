import { useCallback } from 'react';
import { useSocket } from './useSocket';
import { CLIENT_EVENTS } from '../../shared/constants/socketEvents';

/**
 * Acciones de plataforma agnósticas al juego + canal único game:command.
 */
export function usePlatformActions() {
  const { emit } = useSocket();

  const createRoom = useCallback(
    (username, { gameType = 'idiota', isPublic = false } = {}) => {
      emit(CLIENT_EVENTS.ROOM_CREATE, { username, gameType, isPublic });
    },
    [emit]
  );

  const joinRoom = useCallback(
    (username, roomId) => {
      emit(CLIENT_EVENTS.ROOM_JOIN, { roomId, username });
    },
    [emit]
  );

  const startGame = useCallback(
    (roomId) => {
      emit(CLIENT_EVENTS.ROOM_START, { roomId });
    },
    [emit]
  );

  const sendGameCommand = useCallback(
    (roomId, command) => {
      emit(CLIENT_EVENTS.GAME_COMMAND, { roomId, command });
    },
    [emit]
  );

  const playAgain = useCallback(
    (roomId) => {
      emit(CLIENT_EVENTS.ROOM_PLAY_AGAIN, { roomId });
    },
    [emit]
  );

  const listPublicRooms = useCallback(
    (gameType = null) => {
      emit(CLIENT_EVENTS.ROOM_LIST_PUBLIC, { gameType });
    },
    [emit]
  );

  const rejoinSession = useCallback(
    (sessionToken) => {
      emit(CLIENT_EVENTS.ROOM_REJOIN, { sessionToken });
    },
    [emit]
  );

  const leaveRoom = useCallback(
    (roomId) => {
      emit(CLIENT_EVENTS.ROOM_LEAVE, { roomId });
    },
    [emit]
  );

  return {
    createRoom,
    joinRoom,
    startGame,
    sendGameCommand,
    playAgain,
    listPublicRooms,
    rejoinSession,
    leaveRoom,
  };
}
