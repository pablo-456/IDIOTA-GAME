/**
 * mongoClient.js — Conexión resiliente a MongoDB con driver oficial nativo.
 *
 * Implementa degradación elegante: si no hay URI o MongoDB no responde,
 * el servidor continúa operando en memoria RAM sin lanzar excepciones fatales.
 */

const { MongoClient } = require('mongodb');

class MongoConnection {
  /**
   * @param {object} [options]
   * @param {string} [options.uri='']
   * @param {string} [options.dbName='baraja_maestra']
   * @param {number} [options.serverSelectionTimeoutMS=3000]
   * @param {(uri: string, opts: object) => MongoClient} [options.clientFactory=null]
   * @param {Console} [options.logger=console]
   */
  constructor({
    uri = '',
    dbName = 'baraja_maestra',
    serverSelectionTimeoutMS = 3000,
    clientFactory = null,
    logger = console,
  } = {}) {
    this.uri = typeof uri === 'string' ? uri.trim() : '';
    this.dbName = dbName;
    this.serverSelectionTimeoutMS = serverSelectionTimeoutMS;
    this._clientFactory = clientFactory;
    this._logger = logger;

    this._client = null;
    this._db = null;
    this._connected = false;
  }

  /**
   * Intenta conectar con MongoDB; retorna true si conectó o false si falló/no hay URI.
   * @returns {Promise<boolean>}
   */
  async connect() {
    if (!this.uri) {
      this._logger.warn('[Mongo] MONGO_URI no configurada; operando solo en memoria RAM.');
      return false;
    }

    try {
      const options = { serverSelectionTimeoutMS: this.serverSelectionTimeoutMS };
      this._client = this._clientFactory
        ? this._clientFactory(this.uri, options)
        : new MongoClient(this.uri, options);

      await this._client.connect();
      this._db = this._client.db(this.dbName);
      this._connected = true;
      this._logger.info(`[Mongo] Conectado a base de datos '${this.dbName}'.`);
      return true;
    } catch (err) {
      this._logger.error('[Mongo] Error conectando a MongoDB:', err.message);
      this._client = null;
      this._db = null;
      this._connected = false;
      return false;
    }
  }

  isConnected() {
    return this._connected;
  }

  getDb() {
    return this._connected ? this._db : null;
  }

  getCollection(name) {
    const db = this.getDb();
    return db ? db.collection(name) : null;
  }

  async ping() {
    if (!this._db || !this._connected) return false;
    try {
      await this._db.command({ ping: 1 });
      return true;
    } catch (err) {
      this._logger.warn('[Mongo] Ping fallido:', err.message);
      this._connected = false;
      return false;
    }
  }

  async close() {
    if (!this._client) {
      this._db = null;
      this._connected = false;
      return;
    }
    try {
      await this._client.close();
    } catch (err) {
      this._logger.warn('[Mongo] Error cerrando conexión:', err.message);
    } finally {
      this._client = null;
      this._db = null;
      this._connected = false;
    }
  }
}

module.exports = { MongoConnection };
