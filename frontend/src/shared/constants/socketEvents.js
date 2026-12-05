/**
 * Nombres canónicos de eventos del protocolo multi-juego (Baraja Maestra).
 */

export const CLIENT_EVENTS = Object.freeze({
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_REJOIN: 'room:rejoin',
  ROOM_LEAVE: 'room:leave',
  ROOM_START: 'room:start',
  ROOM_PLAY_AGAIN: 'room:play_again',
  ROOM_LIST_PUBLIC: 'room:list_public',
  GAME_COMMAND: 'game:command',
});

export const SERVER_EVENTS = Object.freeze({
  ROOM_JOINED: 'room:joined',
  ROOM_STATE: 'room:state',
  GAME_PRIVATE_STATE: 'game:private_state',
  GAME_EVENT: 'game:event',
  ROOM_PUBLIC_LIST: 'room:public_list',
  SERVER_ERROR: 'server:error',
});
