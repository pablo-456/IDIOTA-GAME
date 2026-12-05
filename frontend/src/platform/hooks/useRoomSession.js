import { useState, useEffect, useCallback, useRef } from 'react';
import { useSocket } from './useSocket';
import { SERVER_EVENTS, CLIENT_EVENTS } from '../../shared/constants/socketEvents';
import {
  loadRoomSession,
  saveRoomSession,
  clearRoomSession,
} from '../../shared/utils/roomSession';

function isInGameStatus(status) {
  return (
    status === 'SETUP' ||
    status === 'PLAYING' ||
    status === 'RESOLVING_REVEAL' ||
    status === 'FINISHED'
  );
}

/**
 * Estado unificado de sesión de sala y navegación multi-juego.
 * Usa playerId inmutable de dominio y soporta retorno al LOBBY sin reload.
 */
export function useRoomSession() {
  const { on, socket, emit, wakeServer } = useSocket();

  const [screen, setScreen] = useState('HOME');
  const [roomId, setRoomId] = useState(null);
  const [myPlayerId, setMyPlayerId] = useState(null);
  const [gameType, setGameType] = useState('idiota');
  const [roomState, setRoomState] = useState(null);
  const [serverError, setServerError] = useState(null);
  const [firstPlayer, setFirstPlayer] = useState(null);
  const [pendingUsername, setPendingUsername] = useState('');
  const rejoinAttempted = useRef(false);

  useEffect(() => {
    wakeServer();
  }, [wakeServer]);

  useEffect(() => {
    const handleConnect = () => {
      const saved = loadRoomSession();
      if (saved?.token && !rejoinAttempted.current) {
        rejoinAttempted.current = true;
        emit(CLIENT_EVENTS.ROOM_REJOIN, { sessionToken: saved.token });
      }
    };

    socket.on('connect', handleConnect);
    if (socket.connected) {
      handleConnect();
    }
    return () => socket.off('connect', handleConnect);
  }, [socket, emit]);

  useEffect(() => {
    const onDisc = () => {
      rejoinAttempted.current = false;
    };
    socket.on('disconnect', onDisc);
    return () => socket.off('disconnect', onDisc);
  }, [socket]);

  useEffect(() => {
    const offJoined = on(
      SERVER_EVENTS.ROOM_JOINED,
      ({ roomId: id, playerId, sessionToken, gameType: joinedGameType, state }) => {
        const resolvedGameType = joinedGameType || state?.gameType || 'idiota';
        const resolvedName =
          state?.players?.find((p) => p.id === playerId)?.username ||
          loadRoomSession()?.username ||
          '';

        setServerError(null);
        setRoomId(id);
        setMyPlayerId(playerId);
        setGameType(resolvedGameType);
        setRoomState(state);

        if (sessionToken) {
          saveRoomSession({
            token: sessionToken,
            roomId: id,
            username: resolvedName,
            gameType: resolvedGameType,
          });
        }

        setScreen(isInGameStatus(state?.status) ? 'GAME' : 'LOBBY');
      }
    );

    const offRoomState = on(SERVER_EVENTS.ROOM_STATE, ({ state } = {}) => {
      if (!state) return;
      setRoomState((prev) => ({
        ...state,
        // Preservar engine privado previo únicamente si seguimos en partida activa y sin nuevo engine
        engine:
          state.status === 'LOBBY'
            ? null
            : prev?.myPlayerId && prev?.engine?.myHand
              ? { ...state.engine, myHand: prev.engine.myHand }
              : state.engine,
      }));
      if (state.gameType) setGameType(state.gameType);

      if (state.status === 'LOBBY') {
        setFirstPlayer(null);
        setScreen('LOBBY');
      } else if (isInGameStatus(state.status)) {
        setScreen('GAME');
      }
    });

    const offPrivateState = on(SERVER_EVENTS.GAME_PRIVATE_STATE, ({ state } = {}) => {
      if (!state) return;
      setRoomState(state);
      if (state.myPlayerId) setMyPlayerId(state.myPlayerId);
      if (state.gameType) setGameType(state.gameType);
      setScreen(isInGameStatus(state.status) ? 'GAME' : 'LOBBY');
    });

    const offGameEvent = on(SERVER_EVENTS.GAME_EVENT, ({ type, payload } = {}) => {
      if (type === 'FIRST_PLAYER' && payload?.playerId) {
        setFirstPlayer({ id: payload.playerId, name: payload.username ?? 'Alguien' });
      }
      if (type === 'GAME_OVER') {
        clearRoomSession();
      }
    });

    const offError = on(SERVER_EVENTS.SERVER_ERROR, ({ code, message } = {}) => {
      setServerError(message || 'Ocurrió un error en el servidor.');
      if (
        code === 'SESSION_INVALID' ||
        (message && /sesión|token|sala ya no|no estás en la partida/i.test(message))
      ) {
        clearRoomSession();
        rejoinAttempted.current = true;
      }
    });

    return () => {
      offJoined();
      offRoomState();
      offPrivateState();
      offGameEvent();
      offError();
    };
  }, [on]);

  const goHome = useCallback(() => {
    const saved = loadRoomSession();
    if (saved?.roomId || roomId) {
      emit(CLIENT_EVENTS.ROOM_LEAVE, { roomId: roomId || saved?.roomId });
    }
    clearRoomSession();
    rejoinAttempted.current = true;
    setScreen('HOME');
    setRoomId(null);
    setMyPlayerId(null);
    setRoomState(null);
    setFirstPlayer(null);
  }, [emit, roomId]);

  const goToPublicLobbies = useCallback((username) => {
    if (username?.trim()) setPendingUsername(username.trim());
    setScreen('PUBLIC_LOBBIES');
  }, []);

  const goToBlog = useCallback(() => {
    setScreen('BLOG');
  }, []);

  return {
    screen,
    roomId,
    myPlayerId,
    gameType,
    roomState,
    serverError,
    firstPlayer,
    pendingUsername,
    goHome,
    goToPublicLobbies,
    goToBlog,
    clearFirstPlayer: () => setFirstPlayer(null),
    clearServerError: () => setServerError(null),
  };
}
