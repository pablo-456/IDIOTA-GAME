/**
 * RoomSnapshotRepository.js — Repositorio write-behind para snapshots de salas.
 *
 * Persiste el estado serializado de salas activas con expiración automática (TTL)
 * y degrada elegantemente si MongoDB no está disponible temporalmente.
 */

const COLLECTION_NAME = 'room_snapshots';
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas

class RoomSnapshotRepository {
  /**
   * @param {object} options
   * @param {() => import('mongodb').Collection | null} options.getCollection
   * @param {number} [options.ttlMs=7200000]
   * @param {() => number} [options.nowFn=Date.now]
   * @param {Console} [options.logger=console]
   */
  constructor({
    getCollection,
    ttlMs = DEFAULT_TTL_MS,
    nowFn = Date.now,
    logger = console,
  }) {
    if (typeof getCollection !== 'function') {
      throw new TypeError('RoomSnapshotRepository requiere una función getCollection.');
    }
    this._getCollection = getCollection;
    this.ttlMs = ttlMs;
    this._now = nowFn;
    this._logger = logger;
    this._queues = new Map();
  }

  _enqueue(roomId, task) {
    const prev = this._queues.get(roomId) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(task);
    const tracked = run.finally(() => {
      if (this._queues.get(roomId) === tracked) {
        this._queues.delete(roomId);
      }
    });
    this._queues.set(roomId, tracked);
    return tracked;
  }

  async ensureIndexes() {
    const collection = this._safeCollection();
    if (!collection) return false;

    try {
      await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await collection.createIndex({ roomId: 1 }, { unique: true });
      return true;
    } catch (err) {
      this._logger.error('[RoomSnapshotRepo] Error creando índices:', err.message);
      return false;
    }
  }

  /**
   * Guarda o actualiza de forma idempotente el snapshot de una sala.
   * @param {object} snapshot
   * @returns {Promise<boolean>}
   */
  async saveSnapshot(snapshot) {
    if (!snapshot?.roomId) return false;
    return this._enqueue(snapshot.roomId, async () => {
      const collection = this._safeCollection();
      if (!collection) return false;

      const nowMs = this._now();
      const doc = {
        ...snapshot,
        _id: snapshot.roomId,
        updatedAt: snapshot.updatedAt ?? nowMs,
        expiresAt: new Date(nowMs + this.ttlMs),
      };

      try {
        await collection.replaceOne({ _id: snapshot.roomId }, doc, { upsert: true });
        return true;
      } catch (err) {
        this._logger.error(
          `[RoomSnapshotRepo] Error guardando snapshot ${snapshot.roomId}:`,
          err.message
        );
        return false;
      }
    });
  }

  /**
   * Elimina el snapshot de una sala destruida.
   * @param {string} roomId
   * @returns {Promise<boolean>}
   */
  async deleteSnapshot(roomId) {
    if (!roomId) return false;
    return this._enqueue(roomId, async () => {
      const collection = this._safeCollection();
      if (!collection) return false;

      try {
        await collection.deleteOne({ _id: roomId });
        return true;
      } catch (err) {
        this._logger.error(
          `[RoomSnapshotRepo] Error eliminando snapshot ${roomId}:`,
          err.message
        );
        return false;
      }
    });
  }

  /**
   * Carga los snapshots vigentes no expirados para rehidratar la memoria RAM al iniciar.
   * @returns {Promise<Array<object>>}
   */
  async loadActiveSnapshots() {
    const collection = this._safeCollection();
    if (!collection) return [];

    try {
      const now = new Date(this._now());
      const docs = await collection.find({ expiresAt: { $gt: now } }).toArray();
      return docs.map(({ _id, expiresAt, ...snapshot }) => snapshot);
    } catch (err) {
      this._logger.error('[RoomSnapshotRepo] Error cargando snapshots activos:', err.message);
      return [];
    }
  }

  _safeCollection() {
    try {
      return this._getCollection() ?? null;
    } catch (err) {
      this._logger.error('[RoomSnapshotRepo] Error obteniendo colección:', err.message);
      return null;
    }
  }
}

module.exports = {
  RoomSnapshotRepository,
  COLLECTION_NAME,
  DEFAULT_TTL_MS,
};
