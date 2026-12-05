/**
 * useSocket.js — Conexión Socket.IO compartida para Baraja Maestra.
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';

export const getSocketUrl = () => {
  if (import.meta.env.VITE_SERVER_URL) {
    return import.meta.env.VITE_SERVER_URL;
  }

  if (import.meta.env.DEV) {
    if (typeof window !== 'undefined' && window.location.hostname.includes('devtunnels.ms')) {
      const currentHost = window.location.hostname;
      return `https://${currentHost.replace('-5173', '-3000')}`;
    }
    return 'http://localhost:3000';
  }

  return 'https://idiota-backend.onrender.com';
};

const SERVER_URL = getSocketUrl();

export async function wakeServer(timeoutMs = 60000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    await fetch(`${SERVER_URL}/health`, {
      method: 'GET',
      signal: ctrl.signal,
      cache: 'no-store',
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let socketInstance = null;

function getSocket() {
  if (!socketInstance) {
    socketInstance = io(SERVER_URL, {
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 20000,
    });
  }
  return socketInstance;
}

export function useSocket() {
  const socket = useRef(getSocket());
  const [connected, setConnected] = useState(socket.current.connected);
  const [connectionPhase, setConnectionPhase] = useState(
    socket.current.connected ? 'connected' : 'connecting'
  );

  useEffect(() => {
    const s = socket.current;

    const onConnect = () => {
      setConnected(true);
      setConnectionPhase('connected');
    };
    const onDisconnect = () => {
      setConnected(false);
      setConnectionPhase('reconnecting');
    };
    const onReconnectAttempt = () => {
      setConnected(false);
      setConnectionPhase('reconnecting');
    };
    const onReconnectFailed = () => {
      setConnected(false);
      setConnectionPhase('failed');
    };
    const onConnectError = () => {
      if (!s.connected) {
        setConnectionPhase((prev) =>
          prev === 'connected' ? 'reconnecting' : prev === 'failed' ? 'failed' : 'connecting'
        );
      }
    };

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('reconnect_attempt', onReconnectAttempt);
    s.on('reconnect_failed', onReconnectFailed);
    s.on('connect_error', onConnectError);

    setConnected(s.connected);
    setConnectionPhase(s.connected ? 'connected' : 'connecting');

    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('reconnect_attempt', onReconnectAttempt);
      s.off('reconnect_failed', onReconnectFailed);
      s.off('connect_error', onConnectError);
    };
  }, []);

  const emit = useCallback((event, payload) => {
    socket.current.emit(event, payload);
  }, []);

  const on = useCallback((event, handler) => {
    socket.current.on(event, handler);
    return () => socket.current.off(event, handler);
  }, []);

  const off = useCallback((event, handler) => {
    socket.current.off(event, handler);
  }, []);

  const reconnect = useCallback(() => {
    setConnectionPhase('connecting');
    wakeServer();
    if (socket.current.disconnected) {
      socket.current.connect();
    }
  }, []);

  return {
    socket: socket.current,
    connected,
    connectionPhase,
    serverUrl: SERVER_URL,
    emit,
    on,
    off,
    reconnect,
    wakeServer,
  };
}
