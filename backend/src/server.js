/**
 * server.js — Punto de entrada de la plataforma Baraja Maestra.
 *
 * Orquesta Express HTTP, Socket.IO, GameRegistry, RoomManager, RateLimiter
 * y persistencia write-behind / rehidratación en MongoDB.
 */

const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const { loadEnv } = require('./config/env');
const { createDefaultRegistry } = require('./games/GameRegistry');
const RoomManager = require('./platform/RoomManager');
const RateLimiter = require('./platform/RateLimiter');
const { registerSocketRouter } = require('./platform/socketRouter');
const { MongoConnection } = require('./infrastructure/mongo/mongoClient');
const {
  RoomSnapshotRepository,
  COLLECTION_NAME,
} = require('./infrastructure/mongo/RoomSnapshotRepository');

function buildCorsOriginChecker(allowedOrigins) {
  return (origin, callback) => {
    if (!origin) return callback(null, true);
    const allowed = allowedOrigins.includes(origin) || origin.endsWith('.devtunnels.ms');
    if (allowed) return callback(null, true);
    return callback(new Error('Bloqueado por CORS'));
  };
}

function createAppServer(overrides = {}) {
  const config = { ...loadEnv(), ...overrides };

  const mongoConnection = new MongoConnection({
    uri: config.mongoUri,
    dbName: config.mongoDbName,
  });

  const snapshotRepository = new RoomSnapshotRepository({
    getCollection: () => mongoConnection.getCollection(COLLECTION_NAME),
    ttlMs: config.snapshotTtlMs,
  });

  const gameRegistry = createDefaultRegistry();

  const roomManager = new RoomManager({
    gameRegistry,
    disconnectGraceMs: config.disconnectGraceMs,
    onRoomChanged: (snapshot) => snapshotRepository.saveSnapshot(snapshot),
    onRoomDestroyed: (roomId) => snapshotRepository.deleteSnapshot(roomId),
  });

  const rateLimiter = new RateLimiter({
    maxRequests: config.rateLimitMax,
    windowMs: config.rateLimitWindowMs,
  });

  const app = express();
  const originChecker = buildCorsOriginChecker(config.allowedOrigins);

  app.use(cors({ origin: originChecker, credentials: true }));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      activeRoomsCount: roomManager.getActiveRoomsCount(),
      mongoConnected: mongoConnection.isConnected(),
    });
  });

  app.get('/api/games', (_req, res) => {
    res.json({ games: gameRegistry.list() });
  });

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: originChecker,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  registerSocketRouter({
    io,
    roomManager,
    rateLimiter,
    publicRoomsEnabled: config.publicRoomsEnabled,
  });

  async function initialize() {
    const connected = await mongoConnection.connect();
    if (connected) {
      await snapshotRepository.ensureIndexes();
      const snapshots = await snapshotRepository.loadActiveSnapshots();
      const restored = roomManager.rehydrateFromSnapshots(snapshots);
      if (restored > 0) {
        console.log(`[Server] Rehidratadas ${restored} sala(s) desde MongoDB.`);
      }
    }
  }

  async function close() {
    roomManager.destroyAll();
    await new Promise((resolve) => {
      if (server.listening) {
        io.close(() => resolve());
      } else {
        io.close();
        resolve();
      }
    });
    await mongoConnection.close();
  }

  return {
    config,
    app,
    server,
    io,
    gameRegistry,
    roomManager,
    mongoConnection,
    snapshotRepository,
    initialize,
    close,
  };
}

if (require.main === module) {
  const appServer = createAppServer();

  appServer
    .initialize()
    .then(() => {
      const { port, publicRoomsEnabled } = appServer.config;
      appServer.server.listen(port, () => {
        console.log(`\n╔══════════════════════════════════════════╗`);
        console.log(`║  🃏 Baraja Maestra — Backend en :${port}    ║`);
        console.log(`║  Salas públicas: ${publicRoomsEnabled ? 'ON ' : 'OFF'}                     ║`);
        console.log(`║  MongoDB: ${appServer.mongoConnection.isConnected() ? 'CONECTADO' : 'MODO RAM '}                    ║`);
        console.log(`╚══════════════════════════════════════════╝\n`);
      });
    })
    .catch((err) => {
      console.error('[Server] Error fatal al inicializar:', err);
      process.exit(1);
    });

  const shutdown = async () => {
    await appServer.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createAppServer };
