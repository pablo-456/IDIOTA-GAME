/**
 * env.js — Configuración centralizada del backend a partir de variables de entorno.
 */

const DEFAULT_ALLOWED_ORIGINS = [
  'https://idiota-game.vercel.app',
  'http://localhost:5173',
  'http://localhost:8080',
  'http://localhost:3000',
];

function loadEnv(env = process.env) {
  const frontendUrl = typeof env.FRONTEND_URL === 'string' ? env.FRONTEND_URL.trim() : '';
  const allowedOrigins = Array.from(
    new Set([frontendUrl, ...DEFAULT_ALLOWED_ORIGINS].filter(Boolean))
  );

  return {
    port: Number(env.PORT) || 3000,
    frontendUrl,
    mongoUri: typeof env.MONGO_URI === 'string' ? env.MONGO_URI.trim() : '',
    mongoDbName: typeof env.MONGO_DB_NAME === 'string' && env.MONGO_DB_NAME.trim()
      ? env.MONGO_DB_NAME.trim()
      : 'baraja_maestra',
    publicRoomsEnabled: env.PUBLIC_ROOMS_ENABLED === 'true',
    disconnectGraceMs: Number(env.DISCONNECT_GRACE_MS) || 45_000,
    snapshotTtlMs: Number(env.SNAPSHOT_TTL_MS) || 2 * 60 * 60 * 1000,
    rateLimitMax: Number(env.RATE_LIMIT_MAX) || 25,
    rateLimitWindowMs: Number(env.RATE_LIMIT_WINDOW_MS) || 5_000,
    allowedOrigins,
  };
}

module.exports = { loadEnv };
