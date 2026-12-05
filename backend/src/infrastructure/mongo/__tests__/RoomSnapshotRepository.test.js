import { describe, it, expect, vi } from 'vitest';
import { MongoConnection } from '../mongoClient';
import {
  RoomSnapshotRepository,
  COLLECTION_NAME,
  DEFAULT_TTL_MS,
} from '../RoomSnapshotRepository';
import RoomManager from '../../../platform/RoomManager';
import { createDefaultRegistry } from '../../../games/GameRegistry';

function createInMemoryCollection() {
  const docs = new Map();
  const indexes = [];

  return {
    docs,
    indexes,
    async createIndex(spec, options = {}) {
      indexes.push({ spec, options });
      return `${Object.keys(spec).join('_')}_1`;
    },
    async replaceOne(filter, doc, options = {}) {
      const key = filter._id;
      if (!docs.has(key) && !options.upsert) {
        return { matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
      }
      const existed = docs.has(key);
      docs.set(key, structuredClone(doc));
      return {
        matchedCount: existed ? 1 : 0,
        modifiedCount: existed ? 1 : 0,
        upsertedCount: existed ? 0 : 1,
      };
    },
    async deleteOne(filter) {
      const deleted = docs.delete(filter._id) ? 1 : 0;
      return { deletedCount: deleted };
    },
    find(filter = {}) {
      return {
        async toArray() {
          const all = Array.from(docs.values()).map((d) => structuredClone(d));
          if (filter.expiresAt?.$gt instanceof Date) {
            const threshold = filter.expiresAt.$gt.getTime();
            return all.filter((d) => new Date(d.expiresAt).getTime() > threshold);
          }
          return all;
        },
      };
    },
  };
}

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

describe('MongoConnection (mongoClient.js)', () => {
  it('sin URI configurada no falla y reporta desconectado', async () => {
    const logger = makeLogger();
    const conn = new MongoConnection({ uri: '', logger });

    const ok = await conn.connect();
    expect(ok).toBe(false);
    expect(conn.isConnected()).toBe(false);
    expect(conn.getDb()).toBeNull();
    expect(await conn.ping()).toBe(false);
    expect(logger.warn).toHaveBeenCalled();
  });

  it('conecta, responde ping y cierra limpiamente con clientFactory', async () => {
    const logger = makeLogger();
    const command = vi.fn().mockResolvedValue({ ok: 1 });
    const close = vi.fn().mockResolvedValue(undefined);
    const db = { command, collection: vi.fn() };
    const client = {
      connect: vi.fn().mockResolvedValue(undefined),
      db: vi.fn().mockReturnValue(db),
      close,
    };

    const conn = new MongoConnection({
      uri: 'mongodb://localhost:27018',
      dbName: 'baraja_maestra',
      clientFactory: () => client,
      logger,
    });

    expect(await conn.connect()).toBe(true);
    expect(conn.isConnected()).toBe(true);
    expect(conn.getDb()).toBe(db);
    expect(await conn.ping()).toBe(true);
    expect(command).toHaveBeenCalledWith({ ping: 1 });

    await conn.close();
    expect(close).toHaveBeenCalledTimes(1);
    expect(conn.isConnected()).toBe(false);
    expect(conn.getDb()).toBeNull();
  });

  it('RF-26: captura errores de conexión sin lanzar excepción fatal', async () => {
    const logger = makeLogger();
    const client = {
      connect: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      db: vi.fn(),
      close: vi.fn(),
    };

    const conn = new MongoConnection({
      uri: 'mongodb://localhost:27018',
      clientFactory: () => client,
      logger,
    });

    expect(await conn.connect()).toBe(false);
    expect(conn.isConnected()).toBe(false);
    expect(conn.getDb()).toBeNull();
    expect(logger.error).toHaveBeenCalled();
  });
});

describe('RoomSnapshotRepository (write-behind, TTL y rehidratación)', () => {
  it('ensureIndexes crea índice TTL (expiresAt) e índice único (roomId)', async () => {
    const col = createInMemoryCollection();
    const repo = new RoomSnapshotRepository({
      getCollection: () => col,
      logger: makeLogger(),
    });

    expect(COLLECTION_NAME).toBe('room_snapshots');
    expect(DEFAULT_TTL_MS).toBe(2 * 60 * 60 * 1000);

    const ok = await repo.ensureIndexes();
    expect(ok).toBe(true);
    expect(col.indexes).toContainEqual({
      spec: { expiresAt: 1 },
      options: { expireAfterSeconds: 0 },
    });
    expect(col.indexes).toContainEqual({
      spec: { roomId: 1 },
      options: { unique: true },
    });
  });

  it('RF-23 & RF-24: guarda con upsert/TTL sin duplicar y elimina snapshot al destruir sala', async () => {
    let now = 1_700_000_000_000;
    const col = createInMemoryCollection();
    const repo = new RoomSnapshotRepository({
      getCollection: () => col,
      ttlMs: 60_000,
      nowFn: () => now,
      logger: makeLogger(),
    });

    const snap = {
      roomId: 'ABC123',
      gameType: 'idiota',
      isPublic: false,
      players: [{ playerId: 'p1', username: 'Pablo', sessionToken: 'tok-1' }],
      engineState: null,
    };

    expect(await repo.saveSnapshot(snap)).toBe(true);
    expect(col.docs.size).toBe(1);
    expect(col.docs.get('ABC123').expiresAt).toEqual(new Date(now + 60_000));

    // Guardar de nuevo actualiza sin duplicar
    now += 10_000;
    expect(await repo.saveSnapshot({ ...snap, isPublic: true })).toBe(true);
    expect(col.docs.size).toBe(1);
    expect(col.docs.get('ABC123').isPublic).toBe(true);
    expect(col.docs.get('ABC123').expiresAt).toEqual(new Date(now + 60_000));

    // Eliminar snapshot
    expect(await repo.deleteSnapshot('ABC123')).toBe(true);
    expect(col.docs.size).toBe(0);
  });

  it('RF-25: persiste partida Idiota vía RoomManager, filtra expirados y rehidrata tras reinicio', async () => {
    let now = 1_700_000_000_000;
    const col = createInMemoryCollection();
    const repo = new RoomSnapshotRepository({
      getCollection: () => col,
      ttlMs: 120_000,
      nowFn: () => now,
      logger: makeLogger(),
    });

    const pendingWrites = [];
    const manager1 = new RoomManager({
      gameRegistry: createDefaultRegistry(),
      onRoomChanged: (snap) => {
        const p = repo.saveSnapshot(snap);
        pendingWrites.push(p);
        return p;
      },
      onRoomDestroyed: (id) => {
        const p = repo.deleteSnapshot(id);
        pendingWrites.push(p);
        return p;
      },
    });

    const c1 = manager1.createRoom('s1', 'Pablo', { gameType: 'idiota' });
    const j2 = manager1.joinRoom(c1.roomId, 's2', 'Ana');
    const j3 = manager1.joinRoom(c1.roomId, 's3', 'Luis');
    manager1.startGame(c1.roomId, 's1');

    // Confirmar setup de Pablo para modificar estado de partida
    const p1Cards = c1.room.getPrivateState(c1.playerId).engine.myHand.manoPrivada;
    manager1.handleGameCommand(c1.roomId, 's1', {
      type: 'CONFIRM_SETUP',
      visibleIds: p1Cards.slice(0, 4).map((c) => c.id),
    });

    await Promise.all(pendingWrites);

    // Insertamos también un snapshot expirado en la colección para comprobar el filtro
    col.docs.set('EXPIRED', {
      _id: 'EXPIRED',
      roomId: 'EXPIRED',
      gameType: 'idiota',
      players: [],
      engineState: null,
      expiresAt: new Date(now - 1000),
    });

    const activeSnapshots = await repo.loadActiveSnapshots();
    expect(activeSnapshots).toHaveLength(1);
    expect(activeSnapshots[0].roomId).toBe(c1.roomId);
    expect(activeSnapshots[0]).not.toHaveProperty('_id');

    // Simular nuevo proceso del servidor
    manager1.destroyAll();
    const manager2 = new RoomManager({ gameRegistry: createDefaultRegistry() });
    const restored = manager2.rehydrateFromSnapshots(activeSnapshots);
    expect(restored).toBe(1);

    const rejoinPablo = manager2.rejoinSession(c1.sessionToken, 'new-s1');
    expect(rejoinPablo.success).toBe(true);
    expect(rejoinPablo.playerId).toBe(c1.playerId);
    expect(rejoinPablo.privateState.engine.myHand.cartasVisibles).toHaveLength(4);

    const rejoinAna = manager2.rejoinSession(j2.sessionToken, 'new-s2');
    const rejoinLuis = manager2.rejoinSession(j3.sessionToken, 'new-s3');
    expect(rejoinAna.success).toBe(true);
    expect(rejoinLuis.success).toBe(true);

    manager2.destroyAll();
  });

  it('RF-26: degradación elegante cuando MongoDB no está disponible o lanza error', async () => {
    const logger = makeLogger();

    const repoNoDb = new RoomSnapshotRepository({
      getCollection: () => null,
      logger,
    });

    expect(await repoNoDb.ensureIndexes()).toBe(false);
    expect(await repoNoDb.saveSnapshot({ roomId: 'R1' })).toBe(false);
    expect(await repoNoDb.deleteSnapshot('R1')).toBe(false);
    expect(await repoNoDb.loadActiveSnapshots()).toEqual([]);

    const brokenCollection = {
      createIndex: vi.fn().mockRejectedValue(new Error('MongoNetworkError')),
      replaceOne: vi.fn().mockRejectedValue(new Error('MongoNetworkError')),
      deleteOne: vi.fn().mockRejectedValue(new Error('MongoNetworkError')),
      find: () => ({
        toArray: vi.fn().mockRejectedValue(new Error('MongoNetworkError')),
      }),
    };

    const repoBroken = new RoomSnapshotRepository({
      getCollection: () => brokenCollection,
      logger,
    });

    expect(await repoBroken.ensureIndexes()).toBe(false);
    expect(await repoBroken.saveSnapshot({ roomId: 'R1' })).toBe(false);
    expect(await repoBroken.deleteSnapshot('R1')).toBe(false);
    expect(await repoBroken.loadActiveSnapshots()).toEqual([]);
    expect(logger.error).toHaveBeenCalled();
  });

  it('RF-24: serializa operaciones por roomId para evitar que un save lento resucite una sala eliminada', async () => {
    const col = createInMemoryCollection();
    const originalReplace = col.replaceOne.bind(col);
    col.replaceOne = async (filter, doc, opts) => {
      await new Promise((r) => setTimeout(r, 25));
      return originalReplace(filter, doc, opts);
    };

    const repo = new RoomSnapshotRepository({
      getCollection: () => col,
      logger: makeLogger(),
    });

    await Promise.all([
      repo.saveSnapshot({ roomId: 'RACE1', gameType: 'idiota', players: [] }),
      repo.deleteSnapshot('RACE1'),
    ]);

    expect(col.docs.has('RACE1')).toBe(false);
  });
});
